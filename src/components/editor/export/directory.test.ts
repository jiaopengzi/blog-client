/**
 * FilePath    : blog-client\src\components\editor\export\directory.test.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2026 by jiaopengzi, All Rights Reserved.
 * Description : Markdown 同级配图导出, 覆盖确认, 目录权限与写入失败回归.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { saveMarkdownDirectory } from "./directory"

const mocks = vi.hoisted(() => ({ confirm: vi.fn(), remember: vi.fn() }))
vi.mock("element-plus", () => ({ ElMessageBox: { confirm: mocks.confirm } }))
vi.mock("../components/file-transfer/authorized-directory", () => ({ rememberDirectory: mocks.remember }))

const first = new Blob([new Uint8Array([0, 128, 255])], { type: "image/png" })
const second = new Blob(["第二张图"], { type: "image/jpeg" })
const result = {
    filename: "自定文件名.md",
    blob: new Blob(["![](images/原图.png) ![](images/002.jpg)"]),
    images: new Map([
        ["images/原图.png", first],
        ["images/002.jpg", second],
    ]),
}
const isDisposed = () => false

/** 模拟目录中的既有文件与可写流. 记录每次创建或写入意图, 只在 close 成功时提交内容. */
function setup(hasDocument = false, hasImages = false) {
    const old = new Blob(["原始内容"])
    const saved = new Map([["无关文档.md", old]])
    if (hasDocument) saved.set(result.filename, old)
    if (hasImages) {
        saved.set("images/原图.png", old)
        saved.set("images/其他.png", old)
    }
    const create = vi.fn()
    const remove = vi.fn()
    const write = vi.fn(async (_blob: Blob) => {})
    const close = vi.fn(async () => {})
    const abort = vi.fn(async () => {})
    const fileHandle = (prefix: string) =>
        vi.fn(async (name: string, options?: FileSystemGetFileOptions) => {
            const path = prefix + name
            if (options?.create) create(path)
            else if (!saved.has(path)) throw new DOMException("文件不存在", "NotFoundError")
            return {
                async createWritable() {
                    let pending: Blob
                    return {
                        async write(data: Blob) {
                            await write(data)
                            pending = data
                        },
                        async close() {
                            await close()
                            saved.set(path, pending)
                        },
                        abort,
                    }
                },
            }
        })
    const images = { getFileHandle: fileHandle("images/"), removeEntry: remove }
    const parent = {
        name: "保存位置",
        getFileHandle: fileHandle(""),
        getDirectoryHandle: vi.fn(async (name: string, options?: FileSystemGetDirectoryOptions) => {
            if (name !== "images") throw new Error("创建了多余的目录")
            if (options?.create) create(name)
            else if (!hasImages) throw new DOMException("目录不存在", "NotFoundError")
            return images
        }),
        removeEntry: remove,
    }
    const picker = vi.fn().mockResolvedValue(parent)
    vi.stubGlobal("showDirectoryPicker", picker)
    return { picker, parent, create, remove, write, close, abort, saved, old }
}

beforeEach(() => {
    mocks.confirm.mockResolvedValue("confirm")
})

afterEach(() => {
    vi.resetAllMocks()
    vi.unstubAllGlobals()
})

describe("Markdown 目录导出", () => {
    it("首次保存只选择一次目录, 直接写入同级 images 和用户指定的文件名, 最后提交正文", async () => {
        const { picker, parent, create, write, close, saved, remove } = setup()
        expect(await saveMarkdownDirectory(result, isDisposed)).toBe(true)
        expect(picker).toHaveBeenCalledExactlyOnceWith({ mode: "readwrite" })
        expect(mocks.confirm).not.toHaveBeenCalled()
        expect(create.mock.calls).toEqual([["images"], ["images/原图.png"], ["images/002.jpg"], [result.filename]])
        expect(write.mock.calls.map(([blob]) => blob)).toEqual([first, second, result.blob])
        expect(saved.get("images/原图.png")).toBe(first)
        expect(saved.get("images/002.jpg")).toBe(second)
        expect(saved.get(result.filename)).toBe(result.blob)
        expect(remove).not.toHaveBeenCalled()
        expect(mocks.remember).toHaveBeenCalledExactlyOnceWith(parent)
        expect(mocks.remember.mock.invocationCallOrder[0]).toBeGreaterThan(close.mock.invocationCallOrder.at(-1)!)
    })

    it.each([
        [true, false, "「自定文件名.md」"],
        [false, true, "「images」目录"],
        [true, true, "「自定文件名.md」和「images」目录"],
    ] as const)("先确认冲突再写入, 已有正文 %s, 已有目录 %s", async (hasDocument, hasImages, conflicts) => {
        const { parent, picker, saved, old, create, remove } = setup(hasDocument, hasImages)
        expect(await saveMarkdownDirectory(result, isDisposed, parent as unknown as FileSystemDirectoryHandle)).toBe(true)
        expect(picker).not.toHaveBeenCalled()
        expect(mocks.confirm).toHaveBeenCalledExactlyOnceWith(
            expect.stringContaining("已存在" + conflicts + "。"),
            "确认覆盖",
            expect.objectContaining({ confirmButtonText: "覆盖", cancelButtonText: "取消", type: "warning" }),
        )
        expect(mocks.confirm).toHaveBeenCalledBefore(create)
        expect(saved.get(result.filename)).toBe(result.blob)
        expect(saved.get("images/原图.png")).toBe(first)
        expect(saved.get("无关文档.md")).toBe(old)
        if (hasImages) {
            expect(create).not.toHaveBeenCalledWith("images")
            expect(saved.get("images/其他.png")).toBe(old)
        }
        expect(remove).not.toHaveBeenCalled()
    })

    it("拒绝覆盖不会提前创建目录、清空同名文档或写入图片", async () => {
        const { saved, old, create, write, remove } = setup(true, true)
        mocks.confirm.mockRejectedValueOnce("cancel")
        expect(await saveMarkdownDirectory(result, isDisposed)).toBe(false)
        expect(create).not.toHaveBeenCalled()
        expect(write).not.toHaveBeenCalled()
        expect(remove).not.toHaveBeenCalled()
        expect(saved.get(result.filename)).toBe(old)
        expect(saved.get("images/原图.png")).toBe(old)
        expect(mocks.remember).not.toHaveBeenCalled()
    })

    it.each(["write", "close"] as const)("图片流 %s 失败时 abort, 保留旧正文并提示写入失败", async (stage) => {
        const state = setup(true, true)
        state[stage].mockRejectedValueOnce(new DOMException("磁盘空间不足", "QuotaExceededError"))
        await expect(saveMarkdownDirectory(result, isDisposed)).rejects.toThrow("未能完成导出")
        expect(state.abort).toHaveBeenCalledOnce()
        expect(state.saved.get("images/原图.png")).toBe(state.old)
        expect(state.saved.get(result.filename)).toBe(state.old)
        expect(state.create).not.toHaveBeenCalledWith(result.filename)
        expect(mocks.remember).not.toHaveBeenCalled()
    })

    it("取消选择或选完后组件已卸载, 不再访问目录", async () => {
        const { picker, parent } = setup()
        picker.mockRejectedValueOnce(new DOMException("取消", "AbortError"))
        expect(await saveMarkdownDirectory(result, isDisposed)).toBe(false)
        expect(await saveMarkdownDirectory(result, () => true)).toBe(false)
        expect(parent.getFileHandle).not.toHaveBeenCalled()
        expect(parent.getDirectoryHandle).not.toHaveBeenCalled()
        expect(mocks.remember).not.toHaveBeenCalled()
    })

    it("确认覆盖期间组件卸载不会继续写入", async () => {
        const { create } = setup(false, true)
        let disposed = false
        mocks.confirm.mockImplementationOnce(async () => {
            disposed = true
        })
        expect(await saveMarkdownDirectory(result, () => disposed)).toBe(false)
        expect(create).not.toHaveBeenCalled()
        expect(mocks.remember).not.toHaveBeenCalled()
    })

    it.each(["NotAllowedError", "SecurityError"])("系统拒绝授权 %s 时提供重试指引", async (name) => {
        const { picker, create } = setup()
        picker.mockRejectedValueOnce(new DOMException("拒绝", name))
        await expect(saveMarkdownDirectory(result, isDisposed)).rejects.toThrow("允许写入")
        expect(create).not.toHaveBeenCalled()
    })

    it.each(["NotAllowedError", "TypeMismatchError"])("预检异常 %s 不视为目录不存在", async (name) => {
        const { parent, create } = setup()
        parent.getDirectoryHandle.mockRejectedValueOnce(new DOMException("不可用", name))
        await expect(saveMarkdownDirectory(result, isDisposed)).rejects.toThrow()
        expect(create).not.toHaveBeenCalled()
        expect(mocks.confirm).not.toHaveBeenCalled()
    })

    it("不支持目录选择时提供访问环境提示", async () => {
        vi.stubGlobal("showDirectoryPicker", undefined)
        await expect(saveMarkdownDirectory(result, isDisposed)).rejects.toThrow("HTTPS")
    })
})
