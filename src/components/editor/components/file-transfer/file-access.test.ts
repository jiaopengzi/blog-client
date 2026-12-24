/**
 * FilePath    : blog-client\src\components\editor\components\file-transfer\file-access.test.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2026 by jiaopengzi, All Rights Reserved.
 * Description : Markdown 配图授权汇总, 目录权限恢复与回退, 手动重选及文件身份校验测试.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { findAuthorizedDirectory, findImageDirectory, rememberDirectory, rememberImageDirectory, restoreReadAccess } from "./authorized-directory"
import { loadDocumentImages, openMarkdownFile } from "./file-access"

const { confirm } = vi.hoisted(() => ({ confirm: vi.fn() }))
vi.mock("element-plus", () => ({ ElMessageBox: { confirm } }))
vi.mock("./authorized-directory", async (importOriginal) => ({
    ...(await importOriginal<typeof import("./authorized-directory")>()),
    findAuthorizedDirectory: vi.fn(),
    findImageDirectory: vi.fn(),
    restoreReadAccess: vi.fn(),
    rememberDirectory: vi.fn(),
    rememberImageDirectory: vi.fn(),
}))

const markdown = new File(["![](images/图.png)"], "文章.md", { lastModified: 1234 })
const handle = { kind: "file", name: markdown.name } as FileSystemFileHandle
const picker = vi.fn()
const openFile = vi.fn()
const current = () => true
const pathsAcrossLevels = ["images/01.png", "../部署教程二维码.png", "../images/01.png", "../../images/01.png"]
const imageLocations = ["教程/章节/示例/images/01.png", "教程/章节/部署教程二维码.png", "教程/章节/images/01.png", "教程/images/01.png"]
const imagePaths = new WeakMap<FileSystemHandle, string[]>()

/** 只提供逐级读取的接口. 读取未引用的文件或枚举目录会导致测试失败. */
function directory(name = "文档") {
    const folder: FileSystemDirectoryHandle = {
        name,
        kind: "directory",
        resolve: vi.fn(async (entry: FileSystemHandle) => (entry === handle ? [markdown.name] : (imagePaths.get(entry) ?? null))),
        getFileHandle: vi.fn(),
        getDirectoryHandle: vi.fn(),
        isSameEntry: vi.fn(),
        removeEntry: vi.fn(),
        entries: vi.fn(),
        values: vi.fn(),
        keys: vi.fn(),
        [Symbol.asyncIterator]: vi.fn(),
    }
    return vi.mocked(folder)
}

/** 用真实 File 验证文件身份与路径, 避免同名图片匹配错误却通过断言. */
function imageHandle(text: string, path = "图.png") {
    const parts = path.split("/")
    const name = parts.at(-1)!
    const file = {
        kind: "file",
        name,
        getFile: vi.fn(async () => new File([text], name, { type: "image/png" })),
        createWritable: vi.fn(),
        isSameEntry: vi.fn(),
    } satisfies FileSystemFileHandle
    imagePaths.set(file, parts)
    return file
}

/** 模拟逐层目录句柄, 只允许读取测试中声明的文件. 文件内容记录其真实位置以区分同名图. */
function imageTree(locations: string[], rootName = "文档") {
    const visited: string[] = []
    const read: string[] = []
    function folderAt(prefix: string) {
        const folder = directory(prefix ? undefined : rootName)
        folder.getDirectoryHandle.mockImplementation(async (name) => {
            visited.push(name)
            return folderAt(prefix + name + "/")
        })
        folder.getFileHandle.mockImplementation(async (name) => {
            const location = prefix + name
            read.push(location)
            if (!locations.includes(location)) throw new DOMException("文件不存在", "NotFoundError")
            return imageHandle(location, location)
        })
        return folder
    }
    return { root: folderAt(""), visited, read }
}

beforeEach(() => {
    vi.stubGlobal("showDirectoryPicker", picker)
    vi.stubGlobal("showOpenFilePicker", openFile)
})

afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    vi.resetAllMocks()
})

describe("Markdown 文件选择与目录授权", () => {
    it("支持原生选择器时只请求 Markdown, 不预先申请目录权限", async () => {
        const open = vi.fn().mockResolvedValue([handle])
        vi.stubGlobal("showOpenFilePicker", open)
        expect(await openMarkdownFile()).toEqual([handle])
        expect(open).toHaveBeenCalledExactlyOnceWith({
            types: [{ description: "Markdown 文档", accept: { "text/markdown": [".md", ".markdown"] } }],
        })
        expect(picker).not.toHaveBeenCalled()
        vi.stubGlobal("showDirectoryPicker", undefined)
        expect(openMarkdownFile()).toBeUndefined()
        expect(open).toHaveBeenCalledOnce()
    })

    it("已授权文档按完整相对路径逐级读取, 不枚举文件或重新授权", async () => {
        const root = directory()
        const images = directory()
        const direct = imageHandle("根目录")
        const nested = imageHandle("子目录", "images/图.png")
        root.getFileHandle.mockResolvedValue(direct)
        root.getDirectoryHandle.mockResolvedValue(images)
        images.getFileHandle.mockResolvedValue(nested)
        vi.mocked(findAuthorizedDirectory).mockResolvedValue({ directory: root, documentPath: [markdown.name] })
        const paths = ["images/图.png", "图.png"]
        const files = await loadDocumentImages(markdown, handle, paths, current)
        expect(findAuthorizedDirectory).toHaveBeenCalledExactlyOnceWith(handle, "read", 0)
        expect([...files.keys()]).toEqual(paths)
        expect(await Promise.all([...files.values()].map((file) => file.text()))).toEqual(["子目录", "根目录"])
        expect(root.getDirectoryHandle).toHaveBeenCalledExactlyOnceWith("images")
        expect(images.getFileHandle).toHaveBeenCalledExactlyOnceWith("图.png")
        expect(root.getFileHandle).toHaveBeenCalledExactlyOnceWith("图.png")
        expect(root.resolve.mock.calls).toEqual([[nested], [direct]])
        expect(root.resolve).toHaveBeenCalledBefore(nested.getFile)
        expect(nested.getFile).toHaveBeenCalledOnce()
        expect(direct.getFile).toHaveBeenCalledOnce()
        expect(root.entries).not.toHaveBeenCalled()
        expect(restoreReadAccess).not.toHaveBeenCalled()
        expect(confirm).not.toHaveBeenCalled()
        expect(picker).not.toHaveBeenCalled()
    })

    it("复用已授权的更高层目录, 从正文位置定位子目录, 上一级及上两级的同名配图", async () => {
        const { root, visited, read } = imageTree(imageLocations)
        vi.mocked(findAuthorizedDirectory).mockResolvedValue({ directory: root, documentPath: ["教程", "章节", "示例", markdown.name] })
        const files = await loadDocumentImages(markdown, handle, pathsAcrossLevels, current)
        expect(findAuthorizedDirectory).toHaveBeenCalledExactlyOnceWith(handle, "read", 2)
        expect([...files.keys()]).toEqual(pathsAcrossLevels)
        expect(await Promise.all([...files.values()].map((file) => file.text()))).toEqual(imageLocations)
        expect(read).toEqual(imageLocations)
        expect(visited).not.toContain("..")
        expect(root.entries).not.toHaveBeenCalled()
        expect(findImageDirectory).not.toHaveBeenCalled()
        expect(confirm).not.toHaveBeenCalled()
        expect(picker).not.toHaveBeenCalled()
    })

    it("用户取消扩大授权后仍读取文章目录内配图, 不借同名文件替换上级图片", async () => {
        const { root, read } = imageTree(["images/01.png", "部署教程二维码.png"])
        vi.mocked(findAuthorizedDirectory)
            .mockResolvedValueOnce(undefined)
            .mockResolvedValueOnce({ directory: root, documentPath: [markdown.name] })
        picker.mockRejectedValueOnce(new DOMException("取消选择", "AbortError"))
        const skipped = vi.fn()
        const files = await loadDocumentImages(markdown, handle, ["images/01.png", "../部署教程二维码.png"], current, skipped)
        expect(vi.mocked(findAuthorizedDirectory).mock.calls).toEqual([
            [handle, "read", 1],
            [handle, "read", 0],
        ])
        expect(findImageDirectory).not.toHaveBeenCalled()
        expect([...files.keys()]).toEqual(["images/01.png"])
        expect(skipped).toHaveBeenCalledExactlyOnceWith("../部署教程二维码.png", "outside")
        expect(read).toEqual(["images/01.png"])
        expect(confirm).not.toHaveBeenCalled()
        expect(restoreReadAccess).toHaveBeenCalledExactlyOnceWith(handle, 1, new Set(["images"]), current, true)
        expect(picker).toHaveBeenCalledExactlyOnceWith({ mode: "read", startIn: handle })
        expect(rememberDirectory).not.toHaveBeenCalled()
        expect(openFile).not.toHaveBeenCalled()
    })

    it("取消恢复上级权限时回退到绑定的配图目录, 不再打开目录选择器", async () => {
        const { root, read } = imageTree(["01.png", "部署教程二维码.png"], "images")
        vi.mocked(findImageDirectory).mockResolvedValue(root)
        vi.mocked(restoreReadAccess).mockRejectedValueOnce(new DOMException("取消授权", "AbortError"))
        const skipped = vi.fn()
        const paths = ["images/01.png", "../部署教程二维码.png", "assets/01.png", "01.png"]
        const files = await loadDocumentImages(markdown, handle, paths, current, skipped)
        expect(findAuthorizedDirectory).toHaveBeenCalledBefore(vi.mocked(findImageDirectory))
        expect(findImageDirectory).toHaveBeenCalledExactlyOnceWith(handle, new Set(["images", "assets"]))
        expect(restoreReadAccess).toHaveBeenCalledExactlyOnceWith(handle, 1, new Set(["images", "assets"]), current, true)
        expect([...files.keys()]).toEqual(["images/01.png"])
        expect(read).toEqual(["01.png"])
        expect(skipped.mock.calls).toEqual(paths.slice(1).map((path) => [path, "outside"]))
        expect(confirm).not.toHaveBeenCalled()
        expect(openFile).not.toHaveBeenCalled()
        expect(picker).not.toHaveBeenCalled()
        expect(rememberDirectory).not.toHaveBeenCalled()
        expect(rememberImageDirectory).not.toHaveBeenCalled()
    })

    it.each([
        { actual: null },
        { actual: ["其他", "图.png"] },
        { actual: ["images", "其他.png"] },
        { actual: ["上层", "images", "图.png"] },
        { actual: ["images/图.png"] },
    ])("图片句柄实际路径 $actual 与授权路径段不符时, 不读取文件内容", async ({ actual }) => {
        const root = directory()
        const images = directory()
        const image = imageHandle("不可读取", "images/图.png")
        root.getDirectoryHandle.mockResolvedValue(images)
        images.getFileHandle.mockResolvedValue(image)
        root.resolve.mockResolvedValue(actual)
        vi.mocked(findAuthorizedDirectory).mockResolvedValue({ directory: root, documentPath: [markdown.name] })
        await expect(loadDocumentImages(markdown, handle, ["images/图.png"], current)).rejects.toThrow("images/图.png")
        expect(root.resolve).toHaveBeenCalledExactlyOnceWith(image)
        expect(image.getFile).not.toHaveBeenCalled()
    })

    it("首次授权上级目录后, 读取正文旁的 images 和上级部署教程二维码", async () => {
        const locations = ["示例/images/01.png", "部署教程二维码.png"]
        const { root, visited, read } = imageTree(locations)
        root.resolve.mockResolvedValueOnce(["示例", markdown.name])
        picker.mockResolvedValue(root)
        const files = await loadDocumentImages(markdown, handle, ["images/01.png", "../部署教程二维码.png"], current)
        expect(findAuthorizedDirectory).toHaveBeenNthCalledWith(1, handle, "read", 1)
        expect(confirm).not.toHaveBeenCalled()
        expect(root.resolve).toHaveBeenNthCalledWith(1, handle)
        expect(root.resolve).toHaveBeenCalledTimes(3)
        expect(rememberDirectory).toHaveBeenCalledExactlyOnceWith(root)
        expect(visited).not.toContain("..")
        expect(read).toEqual(locations)
        expect(await files.get("images/01.png")?.text()).toBe("示例/images/01.png")
        expect(await files.get("../部署教程二维码.png")?.text()).toBe("部署教程二维码.png")
    })

    it("新选目录仅能向上一级时读取本级和上一级图片, 跳过上两级且不越界", async () => {
        const locations = ["示例/images/01.png", "部署教程二维码.png", "images/01.png"]
        const { root, read, visited } = imageTree(locations)
        root.resolve.mockResolvedValueOnce(["示例", markdown.name])
        picker.mockResolvedValue(root)
        const skipped = vi.fn()
        const files = await loadDocumentImages(markdown, handle, pathsAcrossLevels, current, skipped)
        expect([...files.keys()]).toEqual(pathsAcrossLevels.slice(0, 3))
        expect(skipped).toHaveBeenCalledExactlyOnceWith("../../images/01.png", "outside")
        expect(confirm).not.toHaveBeenCalled()
        expect(read).toEqual(locations)
        expect(visited).not.toContain("..")
        expect(rememberDirectory).toHaveBeenCalledExactlyOnceWith(root)
        expect(openFile).not.toHaveBeenCalled()
    })

    it("上级返回文档目录与直接引用指向同一图片时仅读取一次, 保留两种路径", async () => {
        const { root, visited, read } = imageTree(["文章/images/01.png"])
        vi.mocked(findAuthorizedDirectory).mockResolvedValue({ directory: root, documentPath: ["文章", markdown.name] })
        const paths = ["images/01.png", "../文章/images/01.png"]
        const files = await loadDocumentImages(markdown, handle, paths, current)
        expect([...files.keys()]).toEqual(paths)
        expect(files.get(paths[0])).toBe(files.get(paths[1]))
        expect(read).toEqual(["文章/images/01.png"])
        expect(visited).not.toContain("..")
    })

    it("按实际路径去重后超过 200 张则不开始读取", async () => {
        const root = directory()
        vi.mocked(findAuthorizedDirectory).mockResolvedValue({ directory: root, documentPath: ["文章", markdown.name] })
        const paths = Array.from({ length: 201 }, (_, index) => "../配图/" + index + ".png")
        await expect(loadDocumentImages(markdown, handle, paths, current)).rejects.toThrow("200 张")
        expect(root.getDirectoryHandle).not.toHaveBeenCalled()
        expect(root.getFileHandle).not.toHaveBeenCalled()
    })

    it("201 个引用对应 200 个不同文件时允许读取, 重复路径返回同一 File", async () => {
        const paths = Array.from({ length: 200 }, (_, index) => index + ".png")
        const { root, read } = imageTree(paths.map((name) => "文章/" + name))
        vi.mocked(findAuthorizedDirectory).mockResolvedValue({ directory: root, documentPath: ["文章", markdown.name] })
        const files = await loadDocumentImages(markdown, handle, [...paths, "../文章/0.png"], current)
        expect(files.size).toBe(201)
        expect(files.get("../文章/0.png")).toBe(files.get("0.png"))
        expect(read).toHaveLength(200)
    })

    it("上级缺图时报告原文引用路径, 不使用文档同级的同名图片", async () => {
        const { root, read } = imageTree(["文章/部署教程二维码.png"])
        vi.mocked(findAuthorizedDirectory).mockResolvedValue({ directory: root, documentPath: ["文章", markdown.name] })
        const skipped = vi.fn()
        const files = await loadDocumentImages(markdown, handle, ["../部署教程二维码.png"], current, skipped)
        expect(files.size).toBe(0)
        expect(skipped).toHaveBeenCalledExactlyOnceWith("../部署教程二维码.png", "missing")
        expect(read).toEqual(["部署教程二维码.png"])
        expect(openFile).not.toHaveBeenCalled()
    })

    it("一次恢复祖先目录授权后直接读取文档旁和上一级的图片, 不再选目录", async () => {
        const { root, read } = imageTree(["文章/images/01.png", "部署教程二维码.png"], "V12")
        vi.mocked(restoreReadAccess).mockResolvedValueOnce({ directory: root, documentPath: ["文章", markdown.name] })
        const paths = ["images/01.png", "../部署教程二维码.png"]
        const result = await loadDocumentImages(markdown, handle, paths, current)
        expect(restoreReadAccess).toHaveBeenCalledExactlyOnceWith(handle, 1, new Set(["images"]), current, true)
        expect([...result.keys()]).toEqual(paths)
        expect(read).toEqual(["文章/images/01.png", "部署教程二维码.png"])
        expect(picker).not.toHaveBeenCalled()
        expect(openFile).not.toHaveBeenCalled()
        expect(confirm).not.toHaveBeenCalled()
    })

    it("重新授权取消时不再请求选择目录", async () => {
        vi.mocked(restoreReadAccess).mockRejectedValueOnce(new DOMException("拒绝", "AbortError"))
        await expect(loadDocumentImages(markdown, handle, ["images/01.png"], current)).rejects.toMatchObject({ name: "AbortError" })
        expect(picker).not.toHaveBeenCalled()
        expect(openFile).not.toHaveBeenCalled()
    })

    it("初次授权提示选择文档所在目录, 从文档位置打开只读目录选择器并记录直属目录", async () => {
        const root = directory()
        root.getFileHandle.mockResolvedValue(imageHandle("配图"))
        picker.mockResolvedValue(root)
        const beforeChoose = vi.fn()
        const images = await loadDocumentImages(markdown, handle, ["图.png"], current, undefined, false, beforeChoose)
        expect(beforeChoose).toHaveBeenCalledExactlyOnceWith({ total: 1, above: 0, parents: 0 })
        expect(beforeChoose).toHaveBeenCalledBefore(picker)
        expect(confirm).not.toHaveBeenCalled()
        expect(restoreReadAccess).toHaveBeenCalledExactlyOnceWith(handle, 0, new Set(), current, false)
        expect(picker).toHaveBeenCalledExactlyOnceWith({ mode: "read", startIn: handle })
        expect(root.resolve).toHaveBeenNthCalledWith(1, handle)
        expect(root.resolve).toHaveBeenCalledTimes(2)
        expect(rememberDirectory).toHaveBeenCalledExactlyOnceWith(root)
        expect(images.get("图.png")?.name).toBe("图.png")
    })

    it("正文无需配图或检查授权期间被编辑时, 不提示或打开目录选择器", async () => {
        const beforeChoose = vi.fn()
        expect(await loadDocumentImages(markdown, handle, [], current, undefined, false, beforeChoose)).toEqual(new Map())
        expect(findAuthorizedDirectory).not.toHaveBeenCalled()
        let valid = true
        vi.mocked(findAuthorizedDirectory).mockImplementationOnce(async () => {
            valid = false
            return undefined
        })
        expect(await loadDocumentImages(markdown, handle, ["图.png"], () => valid, undefined, false, beforeChoose)).toEqual(new Map())
        expect(beforeChoose).not.toHaveBeenCalled()
        expect(confirm).not.toHaveBeenCalled()
        expect(picker).not.toHaveBeenCalled()
    })

    it("取消原生目录选择以 AbortError 结束, 不记录任何目录", async () => {
        picker.mockRejectedValueOnce(new DOMException("取消", "AbortError"))
        const skipped = vi.fn()
        await expect(loadDocumentImages(markdown, handle, ["../部署教程二维码.png"], current, skipped)).rejects.toMatchObject({ name: "AbortError" })
        expect(picker).toHaveBeenCalledOnce()
        expect(skipped).not.toHaveBeenCalled()
        expect(rememberDirectory).not.toHaveBeenCalled()
        expect(rememberImageDirectory).not.toHaveBeenCalled()
    })

    it("选取上级目录期间用户已经编辑正文, 不再记住目录或读取图片", async () => {
        const root = directory()
        root.resolve.mockResolvedValue(["示例", markdown.name])
        let valid = true
        picker.mockImplementationOnce(async () => {
            valid = false
            return root
        })
        expect(await loadDocumentImages(markdown, handle, ["../部署教程二维码.png"], () => valid)).toEqual(new Map())
        expect(rememberDirectory).not.toHaveBeenCalled()
        expect(root.getFileHandle).not.toHaveBeenCalled()
    })

    it("系统拒绝目录授权时提示读取权限, 与主动取消区分", async () => {
        picker.mockRejectedValueOnce(new DOMException("拒绝", "NotAllowedError"))
        await expect(loadDocumentImages(markdown, handle, ["图.png"], current)).rejects.toThrow("读取权限")
        expect(rememberDirectory).not.toHaveBeenCalled()
    })

    it.each([{ path: null }, { path: ["子目录", "其他.md"] }])("所选目录与文档位置不符时拒绝读取 $path", async ({ path }) => {
        const root = directory()
        root.resolve.mockResolvedValue(path)
        picker.mockResolvedValue(root)
        await expect(loadDocumentImages(markdown, handle, ["图.png"], current)).rejects.toThrow("保存位置不一致")
        expect(root.getFileHandle).not.toHaveBeenCalled()
        expect(rememberDirectory).not.toHaveBeenCalled()
    })

    it("子目录不存在时仍读取后面的图片, 两个别名指向同一缺图时均报告原文位置", async () => {
        const { root, read } = imageTree(["示例/图.png"])
        root.getDirectoryHandle.mockRejectedValueOnce(new DOMException("目录已移除", "NotFoundError"))
        vi.mocked(findAuthorizedDirectory).mockResolvedValue({ directory: root, documentPath: ["示例", markdown.name] })
        const skipped = vi.fn()
        const paths = ["images/图.png", "../示例/images/图.png", "图.png"]
        const files = await loadDocumentImages(markdown, handle, paths, current, skipped)
        expect([...files.keys()]).toEqual(["图.png"])
        expect(skipped.mock.calls).toEqual([
            ["images/图.png", "missing"],
            ["../示例/images/图.png", "missing"],
        ])
        expect(read).toEqual(["示例/图.png"])
        expect(confirm).not.toHaveBeenCalled()
    })

    it.each(["NotAllowedError", "NotReadableError"])("读取失败 %s 时指出配图路径, 不读取后续文件", async (name) => {
        const root = directory()
        root.getDirectoryHandle.mockRejectedValue(new DOMException("读取失败", name))
        vi.mocked(findAuthorizedDirectory).mockResolvedValue({ directory: root, documentPath: [markdown.name] })
        const skipped = vi.fn()
        const pending = loadDocumentImages(markdown, handle, ["images/图.png", "图.png"], current, skipped)
        await expect(pending).rejects.toThrow("读取权限")
        await expect(pending).rejects.toThrow("images/图.png")
        expect(skipped).not.toHaveBeenCalled()
        expect(root.getFileHandle).not.toHaveBeenCalled()
    })

    it.each(["a/../图.png", "../a/../图.png", "/图.png", "a//图.png", "C:/图.png", "a\\图.png", "a/./图.png", "文档.md", "../NUL.png", "../图\u202e.png"])(
        "申请权限前拒绝异常路径 %s",
        async (path) => {
            await expect(loadDocumentImages(markdown, handle, ["图.png", path], current)).rejects.toThrow("配图路径无效")
            expect(findAuthorizedDirectory).not.toHaveBeenCalled()
            expect(confirm).not.toHaveBeenCalled()
            expect(picker).not.toHaveBeenCalled()
        },
    )
})

describe("V12 文章配图与上级二维码", () => {
    const names = ["01.png", "02.png", "03.png", "04.png", "05.png"]
    const images = names.map((name) => "images/" + name)
    const qr = "部署教程二维码.png"
    const paths = [...images, "../" + qr]
    const locations = [...images.map((path) => "文章/" + path), qr]
    const documentPath = ["文章", markdown.name]

    /** 已有的较浅授权内也放入同名二维码, 确保只从 V12 根目录加载上级图片. */
    function cachedPartial(name: "文章" | "images") {
        const tree = imageTree([...(name === "文章" ? images : names), qr], name)
        if (name === "文章") {
            vi.mocked(findAuthorizedDirectory)
                .mockResolvedValueOnce(undefined)
                .mockResolvedValueOnce({ directory: tree.root, documentPath: [markdown.name] })
        } else vi.mocked(findImageDirectory).mockResolvedValueOnce(tree.root)
        return tree
    }

    it("已有完整授权时只检查一次共同目录, 不弹出恢复或选择窗口", async () => {
        const { root, read } = imageTree(locations, "V12")
        vi.mocked(findAuthorizedDirectory).mockResolvedValueOnce({ directory: root, documentPath })
        const beforeChoose = vi.fn()
        const files = await loadDocumentImages(markdown, handle, paths, current, undefined, false, beforeChoose)
        expect(beforeChoose).not.toHaveBeenCalled()
        expect([...files.keys()]).toEqual(paths)
        expect(read).toEqual(locations)
        expect(findAuthorizedDirectory).toHaveBeenCalledExactlyOnceWith(handle, "read", 1)
        expect(findImageDirectory).not.toHaveBeenCalled()
        expect(restoreReadAccess).not.toHaveBeenCalled()
        expect(picker).not.toHaveBeenCalled()
    })

    it.each(["文章", "images"] as const)("只有 %s 授权时按去重后的引用提示一次, 选择 V12 读取五张图及二维码", async (name) => {
        const partial = cachedPartial(name)
        const { root, read } = imageTree(locations, "V12")
        root.resolve.mockResolvedValueOnce(documentPath)
        picker.mockResolvedValueOnce(root)
        const skipped = vi.fn()
        const beforeChoose = vi.fn()
        const files = await loadDocumentImages(markdown, handle, [...paths, images[0], "../" + qr], current, skipped, false, beforeChoose)
        expect(beforeChoose).toHaveBeenCalledExactlyOnceWith({ total: 6, above: 1, parents: 1 })
        expect(restoreReadAccess).toHaveBeenCalledBefore(beforeChoose)
        expect(beforeChoose).toHaveBeenCalledBefore(picker)
        expect(restoreReadAccess).toHaveBeenCalledExactlyOnceWith(handle, 1, new Set(["images"]), current, true)
        expect(restoreReadAccess).toHaveBeenCalledBefore(picker)
        expect(picker).toHaveBeenCalledExactlyOnceWith({ mode: "read", startIn: handle })
        expect(rememberDirectory).toHaveBeenCalledExactlyOnceWith(root)
        expect(await Promise.all(paths.map((path) => files.get(path)?.text()))).toEqual(locations)
        expect(skipped).not.toHaveBeenCalled()
        expect(partial.read).toEqual([])
        expect(read).toEqual(locations)
        expect(openFile).not.toHaveBeenCalled()
    })

    it.each(["文章", "images"] as const)("已有 %s 授权仍优先恢复完整 V12, 成功后不再选择目录", async (name) => {
        const partial = cachedPartial(name)
        const { root, read } = imageTree(locations, "V12")
        vi.mocked(restoreReadAccess).mockResolvedValueOnce({ directory: root, documentPath })
        const beforeChoose = vi.fn()
        const files = await loadDocumentImages(markdown, handle, paths, current, undefined, false, beforeChoose)
        expect(beforeChoose).not.toHaveBeenCalled()
        expect(restoreReadAccess).toHaveBeenCalledExactlyOnceWith(handle, 1, new Set(["images"]), current, true)
        expect([...files.keys()]).toEqual(paths)
        expect(read).toEqual(locations)
        expect(partial.read).toEqual([])
        expect(picker).not.toHaveBeenCalled()
        expect(rememberDirectory).not.toHaveBeenCalled()
    })

    it.each(["文章", "images"] as const)("取消汇总提示即中止导入, 不打开选择器或回退读取 %s 内的配图", async (name) => {
        const partial = cachedPartial(name)
        const beforeChoose = vi.fn().mockRejectedValueOnce(new DOMException("取消导入", "AbortError"))
        const skipped = vi.fn()
        await expect(loadDocumentImages(markdown, handle, paths, current, skipped, false, beforeChoose)).rejects.toMatchObject({ name: "AbortError" })
        expect(beforeChoose).toHaveBeenCalledOnce()
        expect(picker).not.toHaveBeenCalled()
        expect(partial.read).toEqual([])
        expect(skipped).not.toHaveBeenCalled()
        expect(rememberDirectory).not.toHaveBeenCalled()
        expect(rememberImageDirectory).not.toHaveBeenCalled()
    })

    it("等待汇总提示确认期间正文发生变化, 不再选择目录或读取配图", async () => {
        const partial = cachedPartial("文章")
        let valid = true
        const beforeChoose = vi.fn(async () => {
            await Promise.resolve()
            valid = false
        })
        expect(await loadDocumentImages(markdown, handle, paths, () => valid, undefined, false, beforeChoose)).toEqual(new Map())
        expect(beforeChoose).toHaveBeenCalledOnce()
        expect(picker).not.toHaveBeenCalled()
        expect(partial.read).toEqual([])
    })

    it.each(["文章", "images"] as const)("取消选择 V12 时继续读取 %s 原有的五张图, 不提交新的目录记录", async (name) => {
        const partial = cachedPartial(name)
        picker.mockRejectedValueOnce(new DOMException("取消选择", "AbortError"))
        const skipped = vi.fn()
        const files = await loadDocumentImages(markdown, handle, paths, current, skipped)
        expect([...files.keys()]).toEqual(images)
        expect(partial.read).toEqual(name === "文章" ? images : names)
        expect(skipped).toHaveBeenCalledExactlyOnceWith("../" + qr, "outside")
        expect(picker).toHaveBeenCalledOnce()
        expect(restoreReadAccess).toHaveBeenCalledOnce()
        expect(rememberDirectory).not.toHaveBeenCalled()
        expect(rememberImageDirectory).not.toHaveBeenCalled()
    })

    it.each(["文章", "images"] as const)("用户再次只选 %s 时保留五张图, 标记二维码超出范围且不追问", async (name) => {
        const previous = cachedPartial(name)
        const selected = imageTree([...(name === "文章" ? images : names), qr], name)
        selected.root.resolve.mockResolvedValueOnce(name === "文章" ? [markdown.name] : null)
        picker.mockResolvedValueOnce(selected.root)
        const skipped = vi.fn()
        const files = await loadDocumentImages(markdown, handle, paths, current, skipped)
        expect([...files.keys()]).toEqual(images)
        expect(skipped).toHaveBeenCalledExactlyOnceWith("../" + qr, "outside")
        expect(picker).toHaveBeenCalledOnce()
        expect(restoreReadAccess).toHaveBeenCalledOnce()
        expect(selected.read).toEqual(name === "文章" ? images : names)
        expect(previous.read).toEqual([])
        expect(openFile).not.toHaveBeenCalled()
    })

    it("手动修复直接重选一次 V12, 不尝试复用或恢复原来的目录", async () => {
        const { root, read } = imageTree([qr], "V12")
        root.resolve.mockResolvedValueOnce(documentPath)
        picker.mockResolvedValueOnce(root)
        const beforeChoose = vi.fn()
        const files = await loadDocumentImages(markdown, handle, ["../" + qr], current, undefined, true, beforeChoose)
        expect(beforeChoose).not.toHaveBeenCalled()
        expect(await files.get("../" + qr)?.text()).toBe(qr)
        expect(read).toEqual([qr])
        expect(findAuthorizedDirectory).not.toHaveBeenCalled()
        expect(findImageDirectory).not.toHaveBeenCalled()
        expect(restoreReadAccess).not.toHaveBeenCalled()
        expect(picker).toHaveBeenCalledExactlyOnceWith({ mode: "read", startIn: handle })
        expect(rememberDirectory).toHaveBeenCalledExactlyOnceWith(root)
    })
})

/** jsdom 缺少系统文件对话框, 用实际 input 的 change 或 cancel 事件传递选择结果. */
function selectDirectory(paths?: (string | { path: string; content?: string; lastModified?: number })[]) {
    const input = document.createElement("input")
    Object.defineProperty(input, "webkitdirectory", { value: false, writable: true })
    const files = paths?.map((item) => {
        const { path, content, lastModified } = typeof item === "string" ? { path: item } : item
        const name = path.split("/").at(-1)!
        const file = new File([content ?? (name === markdown.name ? markdown : path)], name, { lastModified: lastModified ?? markdown.lastModified })
        Object.defineProperty(file, "webkitRelativePath", { value: path, configurable: true })
        return file
    })
    Object.defineProperty(input, "files", { value: files })
    vi.spyOn(input, "click").mockImplementation(() => {
        input.dispatchEvent(new Event(files ? "change" : "cancel"))
    })
    vi.spyOn(document, "createElement").mockReturnValueOnce(input)
    return input
}

describe.each(["原生选择器", "普通 input"])("%s 直接选中配图目录", (source) => {
    const documentHandle = source === "原生选择器" ? handle : undefined
    const qr = "../部署教程二维码.png"
    const names = ["01.png", "02.png", "03.png", "04.png", "05.png"]
    const paths = names.map((name) => "images/" + name)

    /** 模拟用户选中不包含正文的配图目录. 两种选择器都提供同样的文件层级. */
    function chooseImages(entries: string[], name = "images") {
        if (!documentHandle) {
            selectDirectory(entries.map((file) => name + "/" + file))
            return
        }
        const tree = imageTree(entries, name)
        tree.root.resolve.mockImplementation(async (entry) => imagePaths.get(entry) ?? null)
        picker.mockResolvedValue(tree.root)
        return tree
    }

    it.each(["images", "assets"])("选中 %s 后只去掉引用的首段, 嵌套同名图按剩余路径读取", async (folder) => {
        const entries = ["01.png", "子目录/01.png", folder + "/01.png"]
        const tree = chooseImages(entries, folder)
        const refs = entries.map((name) => folder + "/" + name)
        const files = await loadDocumentImages(markdown, documentHandle, refs, current)
        expect([...files.keys()]).toEqual(refs)
        expect(await Promise.all(refs.map((path) => files.get(path)?.text()))).toEqual(tree ? entries : refs)
        expect(confirm).not.toHaveBeenCalled()
        expect(openFile).not.toHaveBeenCalled()
        expect(rememberDirectory).not.toHaveBeenCalled()
        if (tree) expect(tree.root.resolve).toHaveBeenCalledTimes(1 + entries.length)
    })

    it("目录名正确但图片暂时全部缺失时只记录原生目录授权, 下次可读取新放入的文件", async () => {
        const tree = chooseImages(["未引用.png"])
        const skipped = vi.fn()
        const files = await loadDocumentImages(markdown, documentHandle, paths, current, skipped)
        expect(files.size).toBe(0)
        expect(skipped.mock.calls).toEqual(paths.map((path) => [path, "missing"]))
        expect(rememberDirectory).not.toHaveBeenCalled()
        if (tree) {
            expect(rememberImageDirectory).toHaveBeenCalledExactlyOnceWith(handle, tree.root)
            expect(tree.read).toEqual(names)
            const restored = imageTree(["01.png"], "images")
            vi.mocked(findImageDirectory).mockResolvedValue(restored.root)
            const retry = await loadDocumentImages(markdown, documentHandle, ["images/01.png"], current)
            expect(await retry.get("images/01.png")?.text()).toBe("01.png")
            expect(picker).toHaveBeenCalledOnce()
        } else expect(rememberImageDirectory).not.toHaveBeenCalled()
        expect(confirm).not.toHaveBeenCalled()
        expect(openFile).not.toHaveBeenCalled()
    })

    it("选中 images 后只读取五张配图, 跳过上级二维码且不误用目录中的同名图", async () => {
        const tree = chooseImages([...names, "部署教程二维码.png"])
        const skipped = vi.fn()
        const files = await loadDocumentImages(markdown, documentHandle, [...paths, qr], current, skipped)
        expect(skipped).toHaveBeenCalledExactlyOnceWith(qr, "outside")
        expect([...files.keys()]).toEqual(paths)
        expect(await Promise.all(paths.map((path) => files.get(path)?.text()))).toEqual(tree ? names : paths)
        expect(confirm).not.toHaveBeenCalled()
        expect(openFile).not.toHaveBeenCalled()
        expect(rememberDirectory).not.toHaveBeenCalled()
        if (tree) {
            expect(tree.read).toEqual(names)
            expect(rememberImageDirectory).toHaveBeenCalledExactlyOnceWith(handle, tree.root)
        } else {
            expect(findImageDirectory).not.toHaveBeenCalled()
            expect(rememberImageDirectory).not.toHaveBeenCalled()
        }
    })

    it("缺图和目录外引用混合时报告不同原因, 后续可用图片仍按正文顺序返回", async () => {
        const tree = chooseImages(["01.png", "03.png", "04.png"])
        const outside = ["../images/03.png", "images-old/03.png", "04.png"]
        const refs = ["images/01.png", ...outside, "images/02.png", "images/03.png"]
        const skipped = vi.fn()
        const files = await loadDocumentImages(markdown, documentHandle, refs, current, skipped)
        expect([...files.keys()]).toEqual(["images/01.png", "images/03.png"])
        expect(skipped).toHaveBeenCalledTimes(4)
        for (const path of outside) expect(skipped).toHaveBeenCalledWith(path, "outside")
        expect(skipped).toHaveBeenCalledWith("images/02.png", "missing")
        if (tree) expect(tree.read).toEqual(["01.png", "02.png", "03.png"])
        expect(confirm).not.toHaveBeenCalled()
        expect(openFile).not.toHaveBeenCalled()
        expect(rememberDirectory).not.toHaveBeenCalled()
    })

    it.each(["images-old/01.png", "../images/01.png", "配图/images/01.png"])("引用 %s 与 images 根目录无直接对应关系时拒绝读取", async (path) => {
        const tree = chooseImages(["01.png"])
        await expect(loadDocumentImages(markdown, documentHandle, [path], current)).rejects.toThrow(markdown.name)
        expect(openFile).not.toHaveBeenCalled()
        expect(rememberDirectory).not.toHaveBeenCalled()
        if (tree) expect(tree.read).toEqual([])
    })
})

describe("配图目录身份核验", () => {
    it("直接选择 images 后仍须核对每个图片句柄的实际路径", async () => {
        const root = directory("images")
        const image = imageHandle("同名图", "其他/01.png")
        root.resolve.mockResolvedValueOnce(null)
        root.getFileHandle.mockResolvedValue(image)
        picker.mockResolvedValue(root)
        await expect(loadDocumentImages(markdown, handle, ["images/01.png"], current)).rejects.toThrow("images/01.png")
        expect(root.resolve).toHaveBeenCalledWith(image)
        expect(image.getFile).not.toHaveBeenCalled()
        expect(rememberDirectory).not.toHaveBeenCalled()
        expect(rememberImageDirectory).not.toHaveBeenCalled()
    })

    it("新授权图片目录读到一半权限失效时中止, 不缓存不完整的授权", async () => {
        const root = directory("images")
        root.resolve.mockResolvedValueOnce(null)
        root.getFileHandle.mockResolvedValueOnce(imageHandle("第一张", "01.png")).mockRejectedValueOnce(new DOMException("拒绝", "NotAllowedError"))
        picker.mockResolvedValue(root)
        const skipped = vi.fn()
        await expect(loadDocumentImages(markdown, handle, ["images/01.png", "images/02.png", "images/03.png"], current, skipped)).rejects.toThrow(
            "images/02.png",
        )
        expect(root.getFileHandle).toHaveBeenCalledTimes(2)
        expect(skipped).not.toHaveBeenCalled()
        expect(rememberImageDirectory).not.toHaveBeenCalled()
        expect(rememberDirectory).not.toHaveBeenCalled()
    })

    it.each(["返回其他路径", "抛出异常"])("原生目录核验文档时%s, 不能将该目录当作配图目录", async (result) => {
        const root = directory("images")
        if (result === "返回其他路径") root.resolve.mockResolvedValueOnce(["其他.md"])
        else root.resolve.mockRejectedValueOnce(new DOMException("拒绝", "NotAllowedError"))
        picker.mockResolvedValue(root)
        await expect(loadDocumentImages(markdown, handle, ["images/01.png"], current)).rejects.toThrow()
        expect(root.getFileHandle).not.toHaveBeenCalled()
        expect(openFile).not.toHaveBeenCalled()
        expect(rememberDirectory).not.toHaveBeenCalled()
    })

    it("普通 input 发现文档正文不符时, 不允许借同名 images 目录绕过校验", async () => {
        selectDirectory([{ path: "images/文章.md", content: "![](images/错.png)" }, "images/图.png"])
        await expect(loadDocumentImages(markdown, undefined, ["images/图.png"], current)).rejects.toThrow(markdown.name)
        expect(openFile).not.toHaveBeenCalled()
        expect(rememberDirectory).not.toHaveBeenCalled()
    })
})

describe("普通 input 读取配图", () => {
    it("按 Markdown 所在目录剥离授权根名, 只选完整路径匹配的配图", async () => {
        vi.stubGlobal("showDirectoryPicker", undefined)
        expect(openMarkdownFile()).toBeUndefined()
        const input = selectDirectory(["文档/文章.md", "文档/images/图.png", "文档/其他/图.png", "文档/图.png", "文档/未引用.png"])
        const paths = ["图.png", "images/图.png"]
        const files = await loadDocumentImages(markdown, undefined, paths, current)
        expect(confirm).not.toHaveBeenCalled()
        expect(input.webkitdirectory).toBe(true)
        expect(input.multiple).toBe(true)
        expect([...files.keys()]).toEqual(paths)
        expect(await Promise.all([...files.values()].map((file) => file.text()))).toEqual(["文档/图.png", "文档/images/图.png"])
        expect(findAuthorizedDirectory).not.toHaveBeenCalled()
    })

    it("文档在授权根多层子目录中, 按文件名, 大小和时间确认唯一正文后读取各级配图", async () => {
        const locations = imageLocations.map((path) => "项目/" + path)
        const input = selectDirectory([
            { path: "项目/文章.md", content: "同名但大小不符" },
            { path: "项目/备份/文章.md", lastModified: markdown.lastModified - 1 },
            "项目/教程/章节/示例/文章.md",
            "项目/images/01.png",
            "项目/部署教程二维码.png",
            ...locations,
        ])
        const beforeChoose = vi.fn()
        const files = await loadDocumentImages(markdown, undefined, pathsAcrossLevels, current, undefined, false, beforeChoose)
        expect(beforeChoose).toHaveBeenCalledExactlyOnceWith({ total: 4, above: 3, parents: 2 })
        expect(beforeChoose).toHaveBeenCalledBefore(vi.mocked(input.click))
        expect(input.click).toHaveBeenCalledOnce()
        expect([...files.keys()]).toEqual(pathsAcrossLevels)
        expect(await Promise.all([...files.values()].map((file) => file.text()))).toEqual(locations)
        expect(findAuthorizedDirectory).not.toHaveBeenCalled()
        expect(rememberDirectory).not.toHaveBeenCalled()
    })

    it("多份文档具有相同名称, 大小和时间时拒绝猜测所在目录", async () => {
        selectDirectory(["项目/文章.md", "项目/images/01.png", "项目/备份/文章.md", "项目/备份/images/01.png"])
        await expect(loadDocumentImages(markdown, undefined, ["images/01.png"], current)).rejects.toThrow("多份同名文档")
        expect(rememberDirectory).not.toHaveBeenCalled()
    })

    it.each([0, 1024 * 1024])("同名同大小同修改时间, 前 %i 字节相同但正文不同, 不能用于定位图片", async (length) => {
        const prefix = "a".repeat(length)
        const original = new File([prefix, markdown], markdown.name, { lastModified: markdown.lastModified })
        const input = selectDirectory([{ path: "项目/文章.md", content: prefix + "![](images/错.png)" }, "项目/images/图.png"])
        const other = input.files![0]
        expect(other).toMatchObject({ name: original.name, size: original.size, lastModified: original.lastModified })
        expect(await other.text()).not.toBe(await original.text())
        await expect(loadDocumentImages(original, undefined, ["images/图.png"], current)).rejects.toThrow("文章.md")
        expect(rememberDirectory).not.toHaveBeenCalled()
    })

    it("普通 input 选择目录太浅时跳过上级引用, 不把本目录同名图视为上级图片", async () => {
        selectDirectory(["项目/文章.md", "项目/images/01.png", "项目/部署教程二维码.png"])
        const skipped = vi.fn()
        const files = await loadDocumentImages(markdown, undefined, ["images/01.png", "../部署教程二维码.png"], current, skipped)
        expect([...files.keys()]).toEqual(["images/01.png"])
        expect(skipped).toHaveBeenCalledExactlyOnceWith("../部署教程二维码.png", "outside")
        expect(rememberDirectory).not.toHaveBeenCalled()
        expect(rememberImageDirectory).not.toHaveBeenCalled()
    })

    it("上级图片不存在时报告原始相对路径, 不替换为正文同级的同名图片", async () => {
        selectDirectory(["项目/示例/文章.md", "项目/示例/部署教程二维码.png"])
        const skipped = vi.fn()
        expect(await loadDocumentImages(markdown, undefined, ["../部署教程二维码.png"], current, skipped)).toEqual(new Map())
        expect(skipped).toHaveBeenCalledExactlyOnceWith("../部署教程二维码.png", "missing")
    })

    it("缺少指定子目录中的图片时拒绝替换为其他目录下的同名图", async () => {
        selectDirectory(["文档/文章.md", "文档/图.png", "文档/其他/图.png"])
        const skipped = vi.fn()
        expect(await loadDocumentImages(markdown, undefined, ["images/图.png"], current, skipped)).toEqual(new Map())
        expect(skipped).toHaveBeenCalledExactlyOnceWith("images/图.png", "missing")
    })

    it.each([
        { path: "文档/其他.md" },
        { path: "文档/文章.md", content: "大小不同" },
        { path: "文档/子目录/文章.md", lastModified: markdown.lastModified + 1 },
    ])("授权目录中无法匹配原文档时拒绝配图, 已有文档 $path", async (candidate) => {
        selectDirectory([candidate, "文档/images/图.png"])
        await expect(loadDocumentImages(markdown, undefined, ["images/图.png"], current)).rejects.toThrow("文章.md")
    })

    it("即使授权根名与引用的子目录重名, 也不能用根目录下的图片代替缺图", async () => {
        selectDirectory(["images/文章.md", "images/图.png"])
        const skipped = vi.fn()
        expect(await loadDocumentImages(markdown, undefined, ["images/图.png"], current, skipped)).toEqual(new Map())
        expect(skipped).toHaveBeenCalledExactlyOnceWith("images/图.png", "missing")
    })

    it("取消目录选择时中止导入", async () => {
        selectDirectory()
        await expect(loadDocumentImages(markdown, undefined, ["图.png"], current)).rejects.toMatchObject({ name: "AbortError" })
        expect(rememberDirectory).not.toHaveBeenCalled()
    })
})
