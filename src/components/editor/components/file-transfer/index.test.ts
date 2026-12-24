/*
 * FilePath    : blog-client\src\components\editor\components\file-transfer\index.test.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2026 by jiaopengzi, All Rights Reserved.
 * Description : Markdown 配图汇总、目录授权与旧稿替换合并、配图补入和保存保护测试
 */

import { flushPromises, mount } from "@vue/test-utils"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { render } from "vue"

import { IconKeys } from "@/components/common/icons"
import type { ImageUploadHandler } from "@/pkg/codemirror/options"

import type { MarkdownExport } from "../../export/markdown"

import EditorFileTransfer from "./index.vue"

const mocks = vi.hoisted(() => ({
    confirm: vi.fn(),
    warning: vi.fn(),
    error: vi.fn(),
    success: vi.fn(),
    buildMarkdownExport: vi.fn(),
    downloadExport: vi.fn(),
    saveMarkdownDirectory: vi.fn(),
    findAuthorizedDirectory: vi.fn(),
    findImageDirectory: vi.fn(),
    lastWritableDirectory: vi.fn(),
}))

vi.mock("element-plus", async (importOriginal) => ({
    ...(await importOriginal<typeof import("element-plus")>()),
    ElMessageBox: { confirm: mocks.confirm },
    ElMessage: { warning: mocks.warning, error: mocks.error, success: mocks.success },
}))
vi.mock("../../export", () => ({
    buildMarkdownExport: mocks.buildMarkdownExport,
    downloadExport: mocks.downloadExport,
    saveMarkdownDirectory: mocks.saveMarkdownDirectory,
    normalizeExportTitle: (title: string) => title,
}))
vi.mock("./authorized-directory", () => ({
    findAuthorizedDirectory: mocks.findAuthorizedDirectory,
    findImageDirectory: mocks.findImageDirectory,
    restoreReadAccess: vi.fn(),
    resolveDocumentPath: vi.fn(async (_folder, handle) => ["文章", handle.name]),
    lastWritableDirectory: mocks.lastWritableDirectory,
    rememberDirectory: vi.fn(),
}))
vi.mock("../../utils/markdown", () => ({ getFirstLevelOneMarkdownHeadingText: () => "测试文档" }))

/** 创建工具栏组件, 简化下拉浮层以聚焦文件读取与下载交互. */
function createWrapper(markdown = "旧内容", uploadImage?: ImageUploadHandler) {
    return mount(EditorFileTransfer, {
        props: { markdown, uploadImage },
        global: {
            stubs: {
                SaveDialog: {
                    name: "SaveDialog",
                    props: ["filename", "hasImages", "directoryName", "saving"],
                    emits: ["save", "cancel"],
                    template: "<div />",
                },
                ElDropdown: { name: "ElDropdown", template: "<div><slot /><slot name='dropdown' /></div>" },
                ElDropdownMenu: { template: "<div><slot /></div>" },
                ElDropdownItem: { template: "<div><slot /></div>" },
                ElTooltip: { template: "<div><slot /></div>" },
                JIcon: { name: "JIcon", props: ["name"], template: "<span />" },
            },
        },
    })
}

/** 为文件输入框提供受控读取行为, 包含真实失败和延迟场景. */
async function selectFile(wrapper: ReturnType<typeof createWrapper>, name: string, text: () => Promise<string>) {
    const input = wrapper.get("input")
    Object.defineProperty(input.element, "files", {
        configurable: true,
        value: [{ name, arrayBuffer: async () => new TextEncoder().encode(await text()).buffer }],
    })
    await input.trigger("change")
    await flushPromises()
}

/** 从下拉菜单发送导出命令, 等待异步模块加载完成. */
async function command(wrapper: ReturnType<typeof createWrapper>, value: string) {
    wrapper.getComponent({ name: "ElDropdown" }).vm.$emit("command", value)
    await flushPromises()
}

/** 确认导出文件名, 也可切换到新位置. */
async function submit(wrapper: ReturnType<typeof createWrapper>, filename = "测试文档.md", changeDirectory = false) {
    wrapper.getComponent({ name: "SaveDialog" }).vm.$emit("save", filename, changeDirectory)
    await flushPromises()
}

/** 创建由测试控制完成时机的承诺, 用于复现读取或导出期间的编辑与卸载. */
function deferred<T>() {
    let resolve!: (value: T) => void
    let reject!: (reason: unknown) => void
    const promise = new Promise<T>((resolvePromise, rejectPromise) => {
        resolve = resolvePromise
        reject = rejectPromise
    })
    return { promise, resolve, reject }
}

beforeEach(() => {
    vi.clearAllMocks()
    mocks.confirm.mockResolvedValue("confirm")
    mocks.buildMarkdownExport.mockResolvedValue({ blob: new Blob(["旧内容"]), filename: "测试文档.md", images: new Map() })
})

afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    vi.useRealTimers()
})

describe("文件导入导出", () => {
    it("ImportExport 入口保留图标, 子菜单显示 Markdown 图标与导入导出短文字, 导入打开文件选择器", async () => {
        const wrapper = createWrapper()
        expect(wrapper.findAll("button")).toHaveLength(1)
        expect(wrapper.get("button").attributes("aria-label")).toBe("导入和导出")
        expect(wrapper.findAllComponents({ name: "JIcon" }).map((icon) => icon.props("name"))).toEqual([
            IconKeys.ImportExport,
            IconKeys.Markdown,
            IconKeys.Markdown,
        ])
        expect(wrapper.findAll("[command]").map((item) => item.text())).toEqual(["导入", "导出"])
        const click = vi.spyOn(wrapper.get("input").element, "click")
        await command(wrapper, "import")
        expect(click).toHaveBeenCalledOnce()
        expect(wrapper.findAll("input")).toHaveLength(1)
        expect(wrapper.get("input").attributes("accept")).toBe(".md,.markdown")
        expect(wrapper.get("input").attributes("multiple")).toBeUndefined()
        expect(mocks.buildMarkdownExport).not.toHaveBeenCalled()
        wrapper.unmount()
    })

    it.each(["确认", "取消", "修改"])("共同目录、上传和旧稿替换仅提示一次, 用户%s后保护当前内容", async (action) => {
        const upload = vi.fn().mockResolvedValue("https://example.org/a.png")
        const wrapper = createWrapper("旧稿", upload)
        const doc = new File(["![](images/01.png) ![](../部署教程二维码.png) ![](images/01.png)"], "测试.md")
        const handle = { name: doc.name, getFile: async () => doc }
        const open = vi.fn().mockResolvedValue([handle])
        const picture = { getFile: async () => new File(["png"], "01.png") }
        const qr = { getFile: async () => new File(["qr"], "部署教程二维码.png") }
        const directory = vi.fn().mockResolvedValue({
            name: "V12",
            resolve: async (target: unknown) => (target === picture ? ["文章", "images", "01.png"] : ["部署教程二维码.png"]),
            getDirectoryHandle: async () => ({ getDirectoryHandle: async () => ({ getFileHandle: async () => picture }) }),
            getFileHandle: async () => qr,
        })
        vi.stubGlobal("showOpenFilePicker", open)
        vi.stubGlobal("showDirectoryPicker", directory)
        vi.stubGlobal(
            "Image",
            class {
                decode = async () => {}
            },
        )
        vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:test")
        vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {})
        const confirmation = deferred<string>()
        mocks.confirm.mockReturnValueOnce(confirmation.promise)
        await command(wrapper, "import")
        await vi.waitFor(() => expect(mocks.confirm).toHaveBeenCalledOnce())
        expect(open).toHaveBeenCalledOnce()
        expect(directory).not.toHaveBeenCalled()
        expect(upload).not.toHaveBeenCalled()
        const [content, title, options] = mocks.confirm.mock.calls[0]
        expect(title).toBe("导入本地配图")
        expect(options).toMatchObject({ customClass: "md-transfer-box", confirmButtonText: "选择文件夹", cancelButtonText: "取消" })
        const notice = document.createElement("div")
        render(content, notice)
        for (const label of ["2 张", "1 张", "文档所在目录的上一级", "选择此处", doc.name, "上传到本站", "替换当前编辑内容"]) {
            expect(notice.textContent).toContain(label)
        }
        expect(notice.textContent).not.toMatch(/01\.png|部署教程二维码/)
        render(null, notice)
        if (action === "修改") await wrapper.setProps({ markdown: "新内容" })
        if (action === "取消") confirmation.reject("cancel")
        else confirmation.resolve("confirm")
        await flushPromises()
        if (action === "确认") {
            await vi.waitFor(() => expect(wrapper.emitted("import")).toHaveLength(1))
            expect(directory).toHaveBeenCalledExactlyOnceWith({ mode: "read", startIn: handle })
            expect(upload).toHaveBeenCalledTimes(2)
        } else {
            expect(directory).not.toHaveBeenCalled()
            expect(upload).not.toHaveBeenCalled()
            expect(wrapper.emitted("import")).toBeUndefined()
        }
        expect(mocks.confirm).toHaveBeenCalledOnce()
        expect(mocks.error).not.toHaveBeenCalled()
        wrapper.unmount()
    })

    it.each([
        ["images/a.png", "文档所在文件夹"],
        ["../../a.png", "从文档所在目录向上 2 级"],
    ])("公共编辑器按 %s 的层级提示位置, 不提示上传或替换", async (path, target) => {
        const wrapper = createWrapper("")
        mocks.confirm.mockRejectedValueOnce("cancel")
        await selectFile(wrapper, "新稿.md", async () => "![](" + path + ")")
        await vi.waitFor(() => expect(mocks.confirm).toHaveBeenCalledOnce())
        const notice = document.createElement("div")
        render(mocks.confirm.mock.calls[0][0], notice)
        expect(notice.querySelector(".target strong")?.textContent).toBe(target)
        expect(notice.textContent).toContain("仅保存在本机")
        expect(notice.textContent).not.toMatch(/a\.png|上传|替换/)
        render(null, notice)
        expect(wrapper.emitted("import")).toBeUndefined()
        wrapper.unmount()
    })

    it.each(["![](https://example.org/a.png)", "![](missing.png)"])("仅有网络图片或全部缺图也保护旧稿 %s", async (source) => {
        const wrapper = createWrapper("旧稿")
        const doc = new File([source], "测试.md")
        const picker = vi.fn()
        vi.stubGlobal("showOpenFilePicker", async () => [{ name: doc.name, getFile: async () => doc }])
        vi.stubGlobal("showDirectoryPicker", picker)
        if (source.includes("missing"))
            mocks.findAuthorizedDirectory.mockResolvedValueOnce({
                documentPath: [doc.name],
                directory: {
                    getFileHandle: async () => {
                        throw new DOMException("缺图", "NotFoundError")
                    },
                },
            })
        mocks.confirm.mockRejectedValueOnce("cancel")
        await command(wrapper, "import")
        await vi.waitFor(() => expect(mocks.confirm).toHaveBeenCalledOnce())
        expect(picker).not.toHaveBeenCalled()
        expect(wrapper.emitted("import")).toBeUndefined()
        wrapper.unmount()
    })

    it("后台单选 Markdown 从已授权的上级目录读取两处配图, 完成上传后再回填正文并原样导出", async () => {
        const url = "https://example.org/media/a.png"
        const qrUrl = "https://example.org/media/qr.png"
        const upload = vi.fn().mockResolvedValueOnce(url).mockResolvedValueOnce(qrUrl)
        const wrapper = createWrapper("旧稿", upload)
        const doc = new File(["![图](images/a.png)\n![二维码](../部署教程二维码.png)"], "文档.md")
        const picture = new File(["png"], "a.png")
        const qr = new File(["qr"], "部署教程二维码.png")
        const pictureHandle = { getFile: async () => picture }
        const qrHandle = { getFile: async () => qr }
        const handle = { name: doc.name, getFile: async () => doc }
        const picker = vi.fn()
        vi.stubGlobal("showOpenFilePicker", async () => [handle])
        vi.stubGlobal("showDirectoryPicker", picker)
        mocks.findAuthorizedDirectory.mockResolvedValueOnce({
            documentPath: ["文章", doc.name],
            directory: {
                resolve: async (file: unknown) => (file === pictureHandle ? ["文章", "images", picture.name] : [qr.name]),
                getDirectoryHandle: async () => ({
                    getDirectoryHandle: async () => ({ getFileHandle: async () => pictureHandle }),
                }),
                getFileHandle: async () => qrHandle,
            },
        })
        vi.stubGlobal(
            "Image",
            class {
                decode = async () => {}
            },
        )
        vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:test")
        vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {})
        await command(wrapper, "import")
        const result = "![图](" + url + ")\n![二维码](" + qrUrl + ")"
        await vi.waitFor(() => expect(wrapper.emitted("import")).toEqual([[result]]))
        expect(mocks.findAuthorizedDirectory).toHaveBeenCalledWith(handle, "read", 1)
        expect(picker).not.toHaveBeenCalled()
        expect(mocks.confirm).toHaveBeenCalledOnce()
        expect(mocks.confirm.mock.calls[0][1]).toBe("导入 Markdown")
        expect(mocks.confirm.mock.calls[0][0]).toContain("上传")
        expect(mocks.confirm).toHaveBeenCalledBefore(upload)
        expect(upload).toHaveBeenCalledTimes(2)
        expect(upload).toHaveBeenNthCalledWith(1, expect.objectContaining({ name: "a.png", type: "image/png" }), { source: "drop" })
        expect(upload).toHaveBeenNthCalledWith(2, expect.objectContaining({ name: "部署教程二维码.png", type: "image/png" }), { source: "drop" })
        await wrapper.setProps({ markdown: result })
        await command(wrapper, "markdown")
        expect(mocks.buildMarkdownExport).toHaveBeenCalledWith(result, "测试文档", false)
        wrapper.unmount()
    })

    it.each(["继续", "修改", "取消"])("上级目录未授权时先保留可用图片, 用户选择%s后不重复上传", async (action) => {
        const url = "https://example.org/a.png"
        const upload = vi.fn().mockResolvedValue(url)
        const wrapper = createWrapper("", upload)
        const source = "正文 ![](images/lost.png) ![](images/a.png) ![](../二维码.png)"
        const doc = new File([source], "测试.md")
        const open = vi.fn().mockResolvedValue([{ name: doc.name, getFile: async () => doc }])
        const folder = vi.fn().mockRejectedValueOnce(new DOMException("尚未扩大授权", "AbortError"))
        vi.stubGlobal("showOpenFilePicker", open)
        vi.stubGlobal("showDirectoryPicker", folder)
        mocks.findImageDirectory.mockResolvedValueOnce({
            name: "images",
            resolve: async () => ["a.png"],
            getFileHandle: async (name: string) => {
                if (name !== "a.png") throw new DOMException("缺图", "NotFoundError")
                return { getFile: async () => new File(["png"], name, { type: "image/png" }) }
            },
        })
        vi.stubGlobal(
            "Image",
            class {
                decode = async () => {}
            },
        )
        vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:test")
        vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {})
        await command(wrapper, "import")
        const initial = source.replace("images/a.png", url)
        await vi.waitFor(() => expect(wrapper.emitted("import")).toEqual([[initial]]))
        expect(open).toHaveBeenCalledOnce()
        expect(folder).toHaveBeenCalledOnce()
        expect(mocks.confirm).toHaveBeenCalledOnce()
        expect(upload).toHaveBeenCalledOnce()
        expect(mocks.warning).toHaveBeenCalledOnce()
        const notice = document.createElement("div")
        render(mocks.warning.mock.calls[0][0].message, notice)
        expect(notice.textContent).not.toContain("../二维码.png")
        expect(notice.textContent).toContain("文档所在目录的上一级")
        expect(notice.textContent).toContain("保留原路径")
        expect(mocks.success).not.toHaveBeenCalled()
        await wrapper.setProps({ markdown: action === "修改" ? "用户刚刚修改的正文" : initial })
        const qr = { getFile: async () => new File(["qr"], "二维码.png") }
        if (action === "取消") folder.mockRejectedValueOnce(new DOMException("取消", "AbortError"))
        else
            folder.mockResolvedValueOnce({
                name: "V12",
                resolve: async () => ["二维码.png"],
                getFileHandle: async () => qr,
            })
        const qrUrl = "https://example.org/qr.png"
        upload.mockResolvedValueOnce(qrUrl)
        notice.querySelector("button")!.click()
        if (action === "继续") {
            await vi.waitFor(() => expect(wrapper.emitted("import")).toEqual([[initial], [initial.replace("../二维码.png", qrUrl)]]))
            expect(upload).toHaveBeenCalledTimes(2)
            expect(upload).toHaveBeenLastCalledWith(expect.objectContaining({ name: "二维码.png" }), { source: "drop" })
        } else {
            await flushPromises()
            expect(wrapper.emitted("import")).toEqual([[initial]])
            expect(upload).toHaveBeenCalledOnce()
        }
        expect(folder).toHaveBeenCalledTimes(action === "修改" ? 1 : 2)
        expect(mocks.confirm).toHaveBeenCalledOnce()
        expect(open).toHaveBeenCalledOnce()
        render(null, notice)
        expect(mocks.error).not.toHaveBeenCalled()
        wrapper.unmount()
    })

    it("本地配图全部缺失仍导入原稿, 不询问配图数量或补选文件", async () => {
        const wrapper = createWrapper("")
        const source = "正文 ![示例](missing.png)"
        const doc = new File([source], "测试.md")
        vi.stubGlobal("showOpenFilePicker", async () => [{ name: doc.name, getFile: async () => doc }])
        vi.stubGlobal("showDirectoryPicker", vi.fn())
        mocks.findAuthorizedDirectory.mockResolvedValueOnce({
            documentPath: [doc.name],
            directory: {
                getFileHandle: async () => {
                    throw new DOMException("缺图", "NotFoundError")
                },
            },
        })
        await command(wrapper, "import")
        await vi.waitFor(() => expect(wrapper.emitted("import")).toEqual([[source]]))
        expect(mocks.confirm).not.toHaveBeenCalled()
        expect(mocks.warning).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/已导入.*未找到.*保留原路径/))
        expect(mocks.success).not.toHaveBeenCalled()
        expect(mocks.error).not.toHaveBeenCalled()
        wrapper.unmount()
    })

    it.each(["failure", "edit", "unmount"])("后台上传时发生 %s 不覆盖旧稿或提示成功", async (outcome) => {
        const pending = deferred<string>()
        const upload = vi.fn().mockReturnValue(pending.promise)
        const wrapper = createWrapper("原文", upload)
        vi.stubGlobal(
            "Image",
            class {
                decode = async () => {}
            },
        )
        vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:test")
        vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {})
        await selectFile(wrapper, "图文.md", async () => "![](data:image/png;base64,YQ==)")
        await vi.waitFor(() => expect(upload).toHaveBeenCalledOnce())
        if (outcome === "edit") await wrapper.setProps({ markdown: "新修改" })
        if (outcome === "unmount") wrapper.unmount()
        if (outcome === "failure") pending.reject(new Error("网络中断"))
        else pending.resolve("https://example.org/a.png")
        await flushPromises()
        expect(wrapper.emitted("import")).toBeUndefined()
        expect(mocks.success).not.toHaveBeenCalled()
        if (outcome === "failure") expect(mocks.error).toHaveBeenCalledWith(expect.stringMatching(/图片上传失败.*当前内容未修改/))
        if (outcome === "edit") expect(mocks.warning).toHaveBeenCalledOnce()
        if (outcome !== "unmount") {
            expect(wrapper.get("button").attributes("disabled")).toBeUndefined()
            wrapper.unmount()
        }
    })

    it("选中多个文档时提示重新选择, 不按文件顺序覆盖", async () => {
        const wrapper = createWrapper()
        const input = wrapper.get("input")
        Object.defineProperty(input.element, "files", { value: [new File(["a"], "a.md"), new File(["b"], "b.markdown")] })
        await input.trigger("change")
        expect(mocks.warning).toHaveBeenCalledOnce()
        expect(mocks.confirm).not.toHaveBeenCalled()
        expect(wrapper.emitted("import")).toBeUndefined()
        wrapper.unmount()
    })

    it.each(["success", "cancel", "denied"])("本地图片和正文直接写入目录, 选择结果 %s", async (outcome) => {
        const source = "![图](md-img:11111111-1111-1111-1111-111111111111)"
        const wrapper = createWrapper(source)
        const result = { filename: "测试文档.md", blob: new Blob(["![图](images/001.png)"]), images: new Map([["images/001.png", new Blob(["png"])]]) }
        mocks.buildMarkdownExport.mockResolvedValueOnce(result)
        if (outcome === "denied") mocks.saveMarkdownDirectory.mockRejectedValueOnce(new Error("拒绝写入"))
        else mocks.saveMarkdownDirectory.mockResolvedValueOnce(outcome === "success")
        const directory = { name: "工作区" }
        mocks.lastWritableDirectory.mockResolvedValueOnce(directory)
        await command(wrapper, "markdown")
        expect(mocks.buildMarkdownExport).toHaveBeenCalledWith(source, "测试文档", true)
        expect(mocks.saveMarkdownDirectory).not.toHaveBeenCalled()
        expect(wrapper.getComponent({ name: "SaveDialog" }).props()).toMatchObject({ filename: "测试文档.md", directoryName: "工作区", hasImages: true })
        await submit(wrapper, "另存.md")
        expect(mocks.saveMarkdownDirectory).toHaveBeenCalledWith({ ...result, filename: "另存.md" }, expect.any(Function), directory)
        expect(wrapper.findComponent({ name: "SaveDialog" }).exists()).toBe(outcome !== "success")
        expect(mocks.downloadExport).not.toHaveBeenCalled()
        expect(mocks.success).toHaveBeenCalledTimes(outcome === "success" ? 1 : 0)
        expect(mocks.error).toHaveBeenCalledTimes(outcome === "denied" ? 1 : 0)
        expect(wrapper.get("button").attributes("disabled")).toBeUndefined()
        wrapper.unmount()
    })

    it("取消文件名确认不下载, 更换保存位置时不向原目录写入", async () => {
        const wrapper = createWrapper()
        await command(wrapper, "markdown")
        wrapper.getComponent({ name: "SaveDialog" }).vm.$emit("cancel")
        await flushPromises()
        expect(mocks.downloadExport).not.toHaveBeenCalled()
        expect(mocks.lastWritableDirectory).not.toHaveBeenCalled()
        const result = { filename: "新文档.md", blob: new Blob(), images: new Map([["images/001.png", new Blob()]]) }
        mocks.buildMarkdownExport.mockResolvedValueOnce(result)
        mocks.lastWritableDirectory.mockResolvedValueOnce({ name: "旧位置" })
        await command(wrapper, "markdown")
        await submit(wrapper, "新文档.md", true)
        expect(mocks.saveMarkdownDirectory).toHaveBeenCalledWith(result, expect.any(Function), undefined)
        wrapper.unmount()
    })

    it("取消原生文件选择静默恢复, 后续可再次导入", async () => {
        const wrapper = createWrapper("")
        vi.stubGlobal("showDirectoryPicker", vi.fn())
        vi.stubGlobal(
            "showOpenFilePicker",
            vi
                .fn()
                .mockRejectedValueOnce(new DOMException("取消", "AbortError"))
                .mockResolvedValueOnce([{ getFile: async () => new File(["新内容"], "a.md") }]),
        )
        await command(wrapper, "import")
        expect(mocks.error).not.toHaveBeenCalled()
        expect(wrapper.get("button").attributes("disabled")).toBeUndefined()
        await command(wrapper, "import")
        expect(wrapper.emitted("import")).toEqual([["新内容"]])
        wrapper.unmount()
    })

    it("代码示例中的本地图片不要求目录权限", async () => {
        const picker = vi.fn()
        vi.stubGlobal("showDirectoryPicker", picker)
        const wrapper = createWrapper("`![](md-img:11111111-1111-1111-1111-111111111111)`")
        await command(wrapper, "markdown")
        await submit(wrapper)
        expect(picker).not.toHaveBeenCalled()
        expect(mocks.downloadExport).toHaveBeenCalledOnce()
        wrapper.unmount()
    })
    it("拒绝非 Markdown 文件而不读取或修改正文", async () => {
        const wrapper = createWrapper()
        const read = vi.fn().mockResolvedValue("错误文件")
        await selectFile(wrapper, "document.html", read)
        expect(read).not.toHaveBeenCalled()
        expect(mocks.warning).toHaveBeenCalledOnce()
        expect(wrapper.emitted("import")).toBeUndefined()
        wrapper.unmount()
    })

    it("读取成功后确认覆盖并去除 UTF-8 BOM", async () => {
        const wrapper = createWrapper()
        await selectFile(wrapper, "document.MARKDOWN", async () => "\uFEFF# 新内容")
        expect(mocks.confirm).toHaveBeenCalledOnce()
        expect(wrapper.emitted("import")).toEqual([["# 新内容"]])
        wrapper.unmount()
    })

    it.each(["", "text/plain", "text/markdown", "application/octet-stream"])("按扩展名接受 MIME 为 %s 的 UTF-8 文件, 保留换行与原文", async (type) => {
        const source = "# 中文 😀\r\n\r\n正文  \r\n![图](https://example.com/a.png)\r\n"
        const wrapper = createWrapper("")
        const input = wrapper.get("input")
        Object.defineProperty(input.element, "files", { value: [new File([source], "中文文档.MD", { type })] })
        await input.trigger("change")
        await flushPromises()
        await vi.waitFor(() => expect(wrapper.emitted("import")).toEqual([[source]]))
        expect(mocks.error).not.toHaveBeenCalled()
        wrapper.unmount()
    })

    it.each([
        ["UTF-8 BOM", [0xef, 0xbb, 0xbf, 0x23, 0x20, 0xe4, 0xb8, 0xad, 0x0d, 0x0a]],
        ["UTF-16LE BOM", [0xff, 0xfe, 0x23, 0, 0x20, 0, 0x2d, 0x4e, 0x0d, 0, 0x0a, 0]],
        ["UTF-16BE BOM", [0xfe, 0xff, 0, 0x23, 0, 0x20, 0x4e, 0x2d, 0, 0x0d, 0, 0x0a]],
    ] as const)("导入 %s 文件去除 BOM 并正确保留中文与 CRLF", async (_encoding, bytes) => {
        const wrapper = createWrapper("")
        const input = wrapper.get("input")
        Object.defineProperty(input.element, "files", { value: [new File([new Uint8Array(bytes)], "中文.md")] })
        await input.trigger("change")
        await flushPromises()
        expect(wrapper.emitted("import")).toEqual([["# 中\r\n"]])
        expect(mocks.error).not.toHaveBeenCalled()
        wrapper.unmount()
    })

    it.each([
        ["非法 UTF-8", [0xff, 0x23]],
        ["UTF-8 截断字符", [0xe4, 0xb8]],
        ["UTF-16LE 奇数字节", [0xff, 0xfe, 0x23]],
        ["UTF-16BE 非法代理项", [0xfe, 0xff, 0xd8, 0, 0, 0x23]],
    ] as const)("拒绝 %s 且不弹覆盖确认, 恢复忙态允许重试", async (_encoding, bytes) => {
        const wrapper = createWrapper()
        const input = wrapper.get("input")
        Object.defineProperty(input.element, "files", { configurable: true, value: [new File([new Uint8Array(bytes)], "非法编码.md")] })
        await input.trigger("change")
        await flushPromises()
        expect(wrapper.emitted("import")).toBeUndefined()
        expect(mocks.confirm).not.toHaveBeenCalled()
        expect(mocks.error).toHaveBeenCalledWith("文件编码无效，请使用 UTF-8 或带 BOM 的 UTF-16 文件，当前内容未修改")
        expect(wrapper.get("button").attributes("disabled")).toBeUndefined()
        await selectFile(wrapper, "重试.md", async () => "有效内容")
        expect(wrapper.emitted("import")).toEqual([["有效内容"]])
        wrapper.unmount()
    })

    it("重选同一个文件仍可导入, 每次读取前清空文件选择器", async () => {
        const wrapper = createWrapper("")
        const input = wrapper.get("input").element
        Object.defineProperty(input, "value", { configurable: true, writable: true, value: "C:\\fakepath\\same.md" })
        const read = vi.fn().mockResolvedValue("# 原文")
        await selectFile(wrapper, "same.md", read)
        expect(input.value).toBe("")
        input.value = "C:\\fakepath\\same.md"
        await selectFile(wrapper, "same.md", read)
        expect(input.value).toBe("")
        expect(read).toHaveBeenCalledTimes(2)
        expect(wrapper.emitted("import")).toEqual([["# 原文"], ["# 原文"]])
        wrapper.unmount()
    })

    it("取消文件选择不进入忙态, 后续仍可正常导入", async () => {
        const wrapper = createWrapper("")
        const input = wrapper.get("input")
        Object.defineProperty(input.element, "files", { configurable: true, value: [] })
        await input.trigger("change")
        expect(wrapper.get("button").attributes("disabled")).toBeUndefined()
        expect(mocks.confirm).not.toHaveBeenCalled()
        expect(wrapper.emitted("import")).toBeUndefined()
        await selectFile(wrapper, "document.md", async () => "新内容")
        expect(wrapper.emitted("import")).toEqual([["新内容"]])
        wrapper.unmount()
    })

    it("读取文件期间继续编辑时中止导入, 不再弹覆盖确认", async () => {
        const wrapper = createWrapper("")
        const read = deferred<string>()
        await selectFile(wrapper, "document.md", () => read.promise)
        await wrapper.setProps({ markdown: "读取期间刚写的内容" })
        read.resolve("导入正文")
        await flushPromises()
        expect(wrapper.emitted("import")).toBeUndefined()
        expect(mocks.confirm).not.toHaveBeenCalled()
        expect(mocks.warning).toHaveBeenCalledWith("当前内容已发生变化，请重新导入")
        expect(wrapper.get("button").attributes("disabled")).toBeUndefined()
        wrapper.unmount()
    })

    it("读取期间阻止再次选择文件和导出, 完成后恢复菜单", async () => {
        const wrapper = createWrapper("")
        const read = deferred<string>()
        const secondRead = vi.fn().mockResolvedValue("第二份正文")
        const click = vi.spyOn(wrapper.get("input").element, "click")
        await selectFile(wrapper, "first.md", () => read.promise)
        await selectFile(wrapper, "second.md", secondRead)
        await command(wrapper, "import")
        await command(wrapper, "markdown")
        expect(secondRead).not.toHaveBeenCalled()
        expect(click).not.toHaveBeenCalled()
        expect(mocks.buildMarkdownExport).not.toHaveBeenCalled()
        read.resolve("第一份正文")
        await flushPromises()
        expect(wrapper.emitted("import")).toEqual([["第一份正文"]])
        expect(wrapper.get("button").attributes("disabled")).toBeUndefined()
        wrapper.unmount()
    })

    it.each(["success", "failure"])("卸载后文件读取 %s 不再覆盖或弹提示", async (result) => {
        const wrapper = createWrapper()
        const read = deferred<string>()
        await selectFile(wrapper, "document.md", () => read.promise)
        wrapper.unmount()
        if (result === "success") read.resolve("新内容")
        else read.reject(new Error("读取失败"))
        await flushPromises()
        expect(wrapper.emitted("import")).toBeUndefined()
        expect(mocks.confirm).not.toHaveBeenCalled()
        expect(mocks.success).not.toHaveBeenCalled()
        expect(mocks.error).not.toHaveBeenCalled()
    })

    it("卸载后完成覆盖确认不再导入或弹成功提示", async () => {
        const wrapper = createWrapper()
        const confirmation = deferred<string>()
        mocks.confirm.mockReturnValueOnce(confirmation.promise)
        await selectFile(wrapper, "document.md", async () => "新内容")
        wrapper.unmount()
        confirmation.resolve("confirm")
        await flushPromises()
        expect(wrapper.emitted("import")).toBeUndefined()
        expect(mocks.success).not.toHaveBeenCalled()
    })

    it("取消覆盖不修改原文, 读取失败不弹覆盖确认", async () => {
        const wrapper = createWrapper()
        mocks.confirm.mockRejectedValueOnce("cancel")
        await selectFile(wrapper, "document.md", async () => "新内容")
        expect(wrapper.emitted("import")).toBeUndefined()
        mocks.confirm.mockClear()
        await selectFile(wrapper, "document.md", async () => {
            throw new Error("读取失败")
        })
        expect(mocks.confirm).not.toHaveBeenCalled()
        expect(mocks.error).toHaveBeenCalledOnce()
        expect(wrapper.emitted("import")).toBeUndefined()
        wrapper.unmount()
    })

    it("空编辑器无需覆盖确认, 允许导入空文件", async () => {
        const wrapper = createWrapper("")
        await selectFile(wrapper, "empty.md", async () => "")
        expect(mocks.confirm).not.toHaveBeenCalled()
        expect(wrapper.emitted("import")).toEqual([[""]])
        wrapper.unmount()
    })

    it("等待确认期间的编辑变化不会被覆盖", async () => {
        const wrapper = createWrapper()
        let accept!: (value: string) => void
        mocks.confirm.mockImplementationOnce(
            () =>
                new Promise((resolve) => {
                    accept = resolve
                }),
        )
        await selectFile(wrapper, "document.md", async () => "新内容")
        await wrapper.setProps({ markdown: "刚刚修改" })
        accept("confirm")
        await flushPromises()
        expect(wrapper.emitted("import")).toBeUndefined()
        expect(mocks.warning).toHaveBeenCalledOnce()
        wrapper.unmount()
    })

    it("导出忙态阻止重复操作, 完成后恢复", async () => {
        const wrapper = createWrapper()
        let finish!: (value: MarkdownExport) => void
        mocks.buildMarkdownExport.mockImplementationOnce(
            () =>
                new Promise((resolve) => {
                    finish = resolve
                }),
        )
        await command(wrapper, "markdown")
        expect(wrapper.get("button").attributes("disabled")).toBeDefined()
        await command(wrapper, "markdown")
        expect(mocks.buildMarkdownExport).toHaveBeenCalledOnce()
        expect(mocks.downloadExport).not.toHaveBeenCalled()
        finish({ blob: new Blob(["旧内容"]), filename: "测试文档.md", images: new Map() })
        await flushPromises()
        expect(wrapper.get("button").attributes("disabled")).toBeUndefined()
        wrapper.unmount()
    })

    it("离开编辑器后不发起尚未完成的 Markdown 下载", async () => {
        const wrapper = createWrapper()
        let finish!: (value: MarkdownExport) => void
        mocks.buildMarkdownExport.mockImplementationOnce(
            () =>
                new Promise((resolve) => {
                    finish = resolve
                }),
        )
        await command(wrapper, "markdown")
        wrapper.unmount()
        finish({ blob: new Blob(["旧内容"]), filename: "测试文档.md", images: new Map() })
        await flushPromises()
        expect(mocks.downloadExport).not.toHaveBeenCalled()
    })

    it("导出使用点击时的原文快照, 导出期间继续编辑不影响下载内容", async () => {
        const wrapper = createWrapper("# 原文快照")
        const exported = deferred<MarkdownExport>()
        mocks.buildMarkdownExport.mockReturnValueOnce(exported.promise)
        wrapper.getComponent({ name: "ElDropdown" }).vm.$emit("command", "markdown")
        await wrapper.setProps({ markdown: "# 刚刚更新" })
        await flushPromises()
        expect(mocks.buildMarkdownExport).toHaveBeenCalledWith("# 原文快照", "测试文档", true)
        const blob = new Blob(["# 原文快照"])
        exported.resolve({ blob, filename: "快照.md", images: new Map() })
        await flushPromises()
        expect(mocks.downloadExport).not.toHaveBeenCalled()
        expect(wrapper.getComponent({ name: "SaveDialog" }).props("filename")).toBe("快照.md")
        await submit(wrapper, "我的文档.md")
        expect(mocks.downloadExport).toHaveBeenCalledWith(blob, "我的文档.md")
        expect(mocks.success).toHaveBeenCalledWith("已开始下载 我的文档.md")
        wrapper.unmount()
    })

    it.each(["build", "download"])("导出在 %s 阶段失败后恢复忙态并可重试", async (stage) => {
        const wrapper = createWrapper()
        const error = new Error("无法导出图片")
        if (stage === "build") mocks.buildMarkdownExport.mockRejectedValueOnce(error)
        else
            mocks.downloadExport.mockImplementationOnce(() => {
                throw error
            })
        await command(wrapper, "markdown")
        if (stage === "download") await submit(wrapper)
        expect(mocks.error).toHaveBeenCalledWith(error.message)
        expect(wrapper.get("button").attributes("disabled")).toBeUndefined()
        mocks.downloadExport.mockClear()
        if (stage === "build") await command(wrapper, "markdown")
        await submit(wrapper)
        expect(mocks.downloadExport).toHaveBeenCalledOnce()
        wrapper.unmount()
    })
})
