/**
 * FilePath    : blog-client\src\components\editor\components\file-transfer\authorized-directory.test.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2026 by jiaopengzi, All Rights Reserved.
 * Description : 文档与配图目录的身份绑定, 共同目录授权恢复, 祖先层级及持久化隔离测试.
 */

import { afterEach, describe, expect, it, vi } from "vitest"

const documentFile = { kind: "file", name: "文章.md" } as FileSystemFileHandle
const current = () => true

/** 模拟每次打开原生选择器时取得的句柄, 默认同名的不同文件不会匹配. */
function markdownFile() {
    const file: FileSystemFileHandle = {
        name: documentFile.name,
        kind: "file",
        isSameEntry: vi.fn(async (other: FileSystemHandle) => other === file),
        getFile: vi.fn(),
        createWritable: vi.fn(),
    }
    return vi.mocked(file)
}

/** 仅匹配同一文件句柄, 另一个文件即使同名也不匹配. */
function directory(file = documentFile, permission: PermissionState = "granted") {
    const handle: FileSystemDirectoryHandle = {
        name: "文章",
        kind: "directory",
        isSameEntry: vi.fn(async (other: FileSystemHandle) => other === handle),
        resolve: vi.fn(async (other: FileSystemHandle) => (other === file ? [file.name] : null)),
        getDirectoryHandle: vi.fn(),
        getFileHandle: vi.fn(),
        removeEntry: vi.fn(),
        keys: vi.fn(),
        entries: vi.fn(),
        values: vi.fn(),
        [Symbol.asyncIterator]: vi.fn(),
    }
    return Object.assign(handle, {
        queryPermission: vi.fn().mockResolvedValue(permission),
        requestPermission: vi.fn().mockResolvedValue("granted"),
    })
}

/** jsdom 无原生文件系统句柄. 模拟跨模块的 IDB 读写, 保留句柄方法和对象身份. */
function storage() {
    const records = new Map<string, unknown[]>()
    const put = vi.fn((entries: unknown[], key: string) => {
        records.set(key, [...entries])
        return { result: key }
    })
    const db = {
        transaction() {
            const tx = Object.assign(new EventTarget(), {
                objectStore: () => ({ get: (key: string) => ({ result: records.get(key) }), put }),
            })
            queueMicrotask(() => tx.dispatchEvent(new Event("complete")))
            return tx
        },
        close: vi.fn(),
    }
    vi.stubGlobal("indexedDB", {
        open() {
            const request = Object.assign(new EventTarget(), { result: db })
            queueMicrotask(() => request.dispatchEvent(new Event("success")))
            return request
        },
    })
    return { put, saved: (key = "recent") => records.get(key) ?? [] }
}

afterEach(() => {
    vi.unstubAllGlobals()
    vi.resetModules()
})

describe("复用授权目录", () => {
    it("按文件身份定位文档, 跳过同名异处, 不枚举文件", async () => {
        const { rememberDirectory, findAuthorizedDirectory } = await import("./authorized-directory")
        const parent = directory()
        const sibling = directory({ ...documentFile })
        await rememberDirectory(parent)
        await rememberDirectory(sibling)
        expect(await findAuthorizedDirectory(documentFile, "read")).toEqual({ directory: parent, documentPath: [documentFile.name] })
        expect(await findAuthorizedDirectory({ ...documentFile }, "read")).toBeUndefined()
        expect(parent.queryPermission).toHaveBeenCalledWith({ mode: "read" })
        for (const handle of [parent, sibling]) {
            expect(handle.getFileHandle).not.toHaveBeenCalled()
            expect(handle.entries).not.toHaveBeenCalled()
            expect(handle.requestPermission).not.toHaveBeenCalled()
        }
    })

    it("逐级跳过覆盖范围不足的目录, 返回最近适用的祖先与完整文档路径", async () => {
        const { rememberDirectory, findAuthorizedDirectory } = await import("./authorized-directory")
        const root = directory()
        const parent = directory()
        const current = directory()
        const path = ["教程", "第 1 章", documentFile.name]
        vi.mocked(root.resolve).mockResolvedValue(path)
        vi.mocked(parent.resolve).mockResolvedValue(path.slice(1))
        await rememberDirectory(root)
        await rememberDirectory(parent)
        await rememberDirectory(current)
        expect(await findAuthorizedDirectory(documentFile, "read", 1)).toEqual({ directory: parent, documentPath: path.slice(1) })
        expect(root.queryPermission).not.toHaveBeenCalled()
        expect(await findAuthorizedDirectory(documentFile, "read", 2)).toEqual({ directory: root, documentPath: path })
        expect(await findAuthorizedDirectory(documentFile, "read", 3)).toBeUndefined()
        await rememberDirectory(root)
        expect(await findAuthorizedDirectory(documentFile, "read")).toEqual({ directory: root, documentPath: path })
    })

    it.each(["", " ", ".", "..", ".. ", "C:", "../外部", "子\\目录", "子/目录", "\0", "a\nb"])("拒绝非法路径段 %j", async (segment) => {
        const { resolveDocumentPath } = await import("./authorized-directory")
        const folder = directory()
        vi.mocked(folder.resolve).mockResolvedValue([segment, documentFile.name])
        expect(await resolveDocumentPath(folder, documentFile)).toBeUndefined()
    })

    it("拒绝空路径, 错误文件名及失效句柄, 仍能继续匹配其他授权目录", async () => {
        const { resolveDocumentPath, rememberDirectory, findAuthorizedDirectory } = await import("./authorized-directory")
        const broken = directory()
        vi.mocked(broken.resolve).mockResolvedValueOnce([]).mockResolvedValueOnce(["同目录另一篇.md"]).mockRejectedValue(new Error("句柄失效"))
        expect(await resolveDocumentPath(broken, documentFile)).toBeUndefined()
        expect(await resolveDocumentPath(broken, documentFile)).toBeUndefined()
        const valid = directory()
        await rememberDirectory(valid)
        await rememberDirectory(broken)
        expect((await findAuthorizedDirectory(documentFile, "read"))?.directory).toBe(valid)
    })

    it.each(["denied", "prompt"] as const)("权限变更为 %s 后不解析文件也不弹出授权", async (state) => {
        const { rememberDirectory, findAuthorizedDirectory, lastWritableDirectory } = await import("./authorized-directory")
        const folder = directory()
        await rememberDirectory(folder)
        folder.queryPermission.mockResolvedValue(state)
        expect(await findAuthorizedDirectory(documentFile, "read")).toBeUndefined()
        expect(await lastWritableDirectory()).toBeUndefined()
        expect(folder.resolve).not.toHaveBeenCalled()
        expect(folder.requestPermission).not.toHaveBeenCalled()
    })

    it("导出跳过失效和只读目录, 导入仍可复用只读目录", async () => {
        const { rememberDirectory, findAuthorizedDirectory, lastWritableDirectory } = await import("./authorized-directory")
        const writable = directory({ ...documentFile })
        const readOnly = directory()
        readOnly.queryPermission.mockImplementation(async ({ mode }) => (mode === "read" ? "granted" : "prompt"))
        const missing = directory()
        missing.queryPermission.mockRejectedValue(new Error("目录已移动"))
        await rememberDirectory(writable)
        await rememberDirectory(readOnly)
        await rememberDirectory(missing)
        expect(await lastWritableDirectory()).toBe(writable)
        expect(writable.queryPermission).toHaveBeenCalledExactlyOnceWith({ mode: "readwrite" })
        expect(writable.resolve).not.toHaveBeenCalled()
        expect(await findAuthorizedDirectory(documentFile, "read")).toEqual({ directory: readOnly, documentPath: [documentFile.name] })
        expect(await findAuthorizedDirectory(documentFile, "readwrite")).toBeUndefined()
    })

    it("跨页面恢复最近目录, 按身份去重并限制保留数量", async () => {
        const db = storage()
        const { rememberDirectory } = await import("./authorized-directory")
        const folders = Array.from({ length: 9 }, () => directory())
        for (const folder of folders) {
            // oxlint-disable-next-line eslint/no-await-in-loop -- 按用户先后选择的顺序记录.
            await rememberDirectory(folder)
        }
        const alias = directory()
        vi.mocked(folders[1].isSameEntry).mockResolvedValue(true)
        await rememberDirectory(alias)
        expect(db.saved()).toEqual([alias, ...folders.slice(2).toReversed()])
        vi.resetModules()
        const { lastWritableDirectory } = await import("./authorized-directory")
        expect(await lastWritableDirectory()).toBe(alias)
    })

    it("浏览器拒绝持久化句柄时仍可在当前页面复用", async () => {
        const db = storage()
        db.put.mockImplementation(() => {
            throw new DOMException("浏览器不支持持久化句柄", "DataCloneError")
        })
        const { rememberDirectory, findAuthorizedDirectory } = await import("./authorized-directory")
        const folder = directory()
        await rememberDirectory(folder)
        expect(db.saved()).toHaveLength(0)
        expect(await findAuthorizedDirectory(documentFile, "read")).toEqual({ directory: folder, documentPath: [documentFile.name] })
    })
})

describe("文档单独绑定的配图目录", () => {
    const folders = new Set(["images"])

    it("同名文档不共享配图, 重新选择同一份文档时按文件身份复用", async () => {
        const { rememberImageDirectory, findImageDirectory } = await import("./authorized-directory")
        const file = markdownFile()
        const other = markdownFile()
        const images = Object.assign(directory(), { name: "images" })
        await rememberImageDirectory(file, images)
        expect(await findImageDirectory(other, folders)).toBeUndefined()
        expect(other.isSameEntry).toHaveBeenCalledExactlyOnceWith(file)
        expect(await findImageDirectory(file, new Set(["Images", "其他"]))).toBeUndefined()
        expect(images.queryPermission).not.toHaveBeenCalled()

        const reopened = markdownFile()
        reopened.isSameEntry.mockResolvedValue(true)
        expect(await findImageDirectory(reopened, folders)).toBe(images)
        expect(reopened.isSameEntry).toHaveBeenCalledExactlyOnceWith(file)
        expect(images.queryPermission).toHaveBeenCalledExactlyOnceWith({ mode: "read" })
        expect(images.requestPermission).not.toHaveBeenCalled()
        expect(images.entries).not.toHaveBeenCalled()
    })

    it("同一文档改选同名配图目录后, 新位置失效也不会回退旧位置", async () => {
        const { rememberImageDirectory, findImageDirectory } = await import("./authorized-directory")
        const file = markdownFile()
        const previous = Object.assign(directory(), { name: "images" })
        const latest = Object.assign(directory(), { name: "images" })
        await rememberImageDirectory(file, previous)
        await rememberImageDirectory(file, latest)
        expect(await findImageDirectory(file, folders)).toBe(latest)
        latest.queryPermission.mockResolvedValue("prompt")
        expect(await findImageDirectory(file, folders)).toBeUndefined()
        expect(previous.queryPermission).not.toHaveBeenCalled()
        expect(latest.requestPermission).not.toHaveBeenCalled()
    })

    it("即便是原句柄, 身份校验异常或读取权限已撤回时也不复用", async () => {
        const { rememberImageDirectory, findImageDirectory } = await import("./authorized-directory")
        const file = markdownFile()
        const images = Object.assign(directory(), { name: "images" })
        await rememberImageDirectory(file, images)
        file.isSameEntry.mockRejectedValueOnce(new Error("无法定位文件"))
        expect(await findImageDirectory(file, folders)).toBeUndefined()
        expect(images.queryPermission).not.toHaveBeenCalled()
        images.queryPermission.mockResolvedValue("denied")
        expect(await findImageDirectory(file, folders)).toBeUndefined()
        expect(images.requestPermission).not.toHaveBeenCalled()
    })

    it("配图目录独立保留最近八条, 跨页面恢复后不参与文档根匹配和导出位置选择", async () => {
        const db = storage()
        const { rememberDirectory, rememberImageDirectory } = await import("./authorized-directory")
        const root = directory()
        await rememberDirectory(root)
        const files = Array.from({ length: 9 }, () => markdownFile())
        const images = Object.assign(directory(files[8]), { name: "images" })
        for (const file of files) {
            // oxlint-disable-next-line eslint/no-await-in-loop -- 按用户选择顺序逐次记住绑定.
            await rememberImageDirectory(file, images)
        }
        expect(db.saved()).toEqual([root])
        expect(db.saved("imageFolders")).toHaveLength(8)
        vi.resetModules()
        const { findImageDirectory, findAuthorizedDirectory, lastWritableDirectory } = await import("./authorized-directory")
        expect(await findImageDirectory(files[0], folders)).toBeUndefined()
        expect(await findImageDirectory(files[8], folders)).toBe(images)
        expect(await findAuthorizedDirectory(files[8], "read")).toBeUndefined()
        expect(await lastWritableDirectory()).toBe(root)
        expect(images.resolve).not.toHaveBeenCalled()
    })

    it("配图绑定不支持持久化时仍可在本页使用", async () => {
        const db = storage()
        db.put.mockImplementation(() => {
            throw new DOMException("无法保存", "DataCloneError")
        })
        const { rememberImageDirectory, findImageDirectory } = await import("./authorized-directory")
        const file = markdownFile()
        const images = Object.assign(directory(), { name: "images" })
        await rememberImageDirectory(file, images)
        expect(db.saved("imageFolders")).toHaveLength(0)
        expect(await findImageDirectory(file, folders)).toBe(images)
    })
})

describe("恢复已匹配目录的读取权限", () => {
    const folders = new Set(["images"])

    it("只恢复共同目录时跳过浅层和独立配图目录, 等待覆盖上级图片的位置", async () => {
        const { rememberDirectory, rememberImageDirectory, restoreReadAccess } = await import("./authorized-directory")
        const file = markdownFile()
        const shallow = directory(file, "prompt")
        const images = Object.assign(directory(file, "prompt"), { name: "images" })
        await rememberDirectory(shallow)
        await rememberImageDirectory(file, images)
        expect(await restoreReadAccess(file, 1, folders, current, true)).toBeUndefined()
        expect(shallow.requestPermission).not.toHaveBeenCalled()
        expect(images.queryPermission).not.toHaveBeenCalled()
        expect(images.requestPermission).not.toHaveBeenCalled()
    })

    it("已有浅层授权时仍可恢复覆盖全部层级的祖先, 未能确认身份的目录不发起请求", async () => {
        const { rememberDirectory, restoreReadAccess } = await import("./authorized-directory")
        const root = directory(documentFile, "prompt")
        const path = ["文章", "教程", documentFile.name]
        vi.mocked(root.resolve).mockResolvedValue(path)
        const unknown = directory(documentFile, "prompt")
        vi.mocked(unknown.resolve).mockRejectedValue(new DOMException("无法确认路径", "NotAllowedError"))
        const shallow = directory(documentFile, "granted")
        await rememberDirectory(root)
        await rememberDirectory(unknown)
        await rememberDirectory(shallow)
        expect(await restoreReadAccess(documentFile, 2, folders, current, true)).toEqual({ directory: root, documentPath: path })
        expect(root.requestPermission).toHaveBeenCalledExactlyOnceWith({ mode: "read" })
        expect(unknown.requestPermission).not.toHaveBeenCalled()
        expect(shallow.requestPermission).not.toHaveBeenCalled()
    })

    it.each([2, 3])("所需层数为 %i 时只申请覆盖范围最合适的文档根, 不弹第二次", async (parents) => {
        const { rememberDirectory, rememberImageDirectory, restoreReadAccess } = await import("./authorized-directory")
        const file = markdownFile()
        const root = directory(file, "prompt")
        const documentPath = ["教程", "示例", file.name]
        vi.mocked(root.resolve).mockResolvedValue(documentPath)
        const shallow = directory(file, "prompt")
        const images = Object.assign(directory(file, "prompt"), { name: "images" })
        await rememberDirectory(root)
        await rememberDirectory(shallow)
        await rememberImageDirectory(file, images)
        expect(await restoreReadAccess(file, parents, folders, current)).toEqual({ directory: root, documentPath })
        expect(root.requestPermission).toHaveBeenCalledExactlyOnceWith({ mode: "read" })
        expect(shallow.requestPermission).not.toHaveBeenCalled()
        expect(images.requestPermission).not.toHaveBeenCalled()
    })

    it("同名文档与错误的配图目录名均不能触发授权, 仅同一文档可恢复配图目录", async () => {
        const { rememberDirectory, rememberImageDirectory, restoreReadAccess } = await import("./authorized-directory")
        const file = markdownFile()
        const sibling = directory(markdownFile(), "prompt")
        const images = Object.assign(directory(file, "prompt"), { name: "images" })
        await rememberDirectory(sibling)
        await rememberImageDirectory(file, images)
        expect(await restoreReadAccess(markdownFile(), 0, folders, current)).toBeUndefined()
        expect(await restoreReadAccess(file, 0, new Set(["Images"]), current)).toBeUndefined()
        expect(images.requestPermission).not.toHaveBeenCalled()
        expect(await restoreReadAccess(file, 0, folders, current)).toEqual({ directory: images, imageFolder: "images" })
        expect(images.requestPermission).toHaveBeenCalledExactlyOnceWith({ mode: "read" })
        expect(sibling.requestPermission).not.toHaveBeenCalled()
    })

    it.each(["granted", "denied"] as const)("已处于 %s 状态的记录不重复请求权限", async (state) => {
        const { rememberDirectory, rememberImageDirectory, restoreReadAccess } = await import("./authorized-directory")
        const file = markdownFile()
        const root = directory(file, state)
        const images = Object.assign(directory(file, state), { name: "images" })
        await rememberDirectory(root)
        await rememberImageDirectory(file, images)
        expect(await restoreReadAccess(file, 0, folders, current)).toBeUndefined()
        expect(root.requestPermission).not.toHaveBeenCalled()
        expect(images.requestPermission).not.toHaveBeenCalled()
    })

    it.each(["denied", "prompt", "error"])("浏览器返回 %s 后终止导入, 不向其他目录重试", async (state) => {
        const { rememberDirectory, restoreReadAccess } = await import("./authorized-directory")
        const first = directory(documentFile, "prompt")
        const latest = directory(documentFile, "prompt")
        await rememberDirectory(first)
        await rememberDirectory(latest)
        if (state === "error") latest.requestPermission.mockRejectedValueOnce(new DOMException("权限失效", "SecurityError"))
        else latest.requestPermission.mockResolvedValueOnce(state)
        await expect(restoreReadAccess(documentFile, 0, folders, current)).rejects.toMatchObject({ name: "AbortError" })
        expect(latest.requestPermission).toHaveBeenCalledOnce()
        expect(first.requestPermission).not.toHaveBeenCalled()
    })

    it("异步验证文件身份期间原稿变化, 不再触发浏览器授权", async () => {
        const { rememberDirectory, restoreReadAccess } = await import("./authorized-directory")
        const root = directory(documentFile, "prompt")
        await rememberDirectory(root)
        let valid = true
        vi.mocked(root.resolve).mockImplementationOnce(async () => {
            valid = false
            return [documentFile.name]
        })
        expect(await restoreReadAccess(documentFile, 0, folders, () => valid)).toBeUndefined()
        expect(root.requestPermission).not.toHaveBeenCalled()
    })

    it("路径核验失败或目录段缺失时不因同名文档请求权限", async () => {
        const { rememberDirectory, restoreReadAccess } = await import("./authorized-directory")
        const root = directory(documentFile, "prompt")
        await rememberDirectory(root)
        const sparse: string[] = []
        sparse[1] = documentFile.name
        vi.mocked(root.resolve).mockResolvedValueOnce(sparse).mockRejectedValueOnce(new Error("无法确认文件身份"))
        expect(await restoreReadAccess(documentFile, 1, folders, current)).toBeUndefined()
        expect(await restoreReadAccess(documentFile, 1, folders, current)).toBeUndefined()
        expect(root.requestPermission).not.toHaveBeenCalled()
    })
})
