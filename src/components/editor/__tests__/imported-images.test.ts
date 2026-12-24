/**
 * FilePath    : blog-client\src\components\editor\__tests__\imported-images.test.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2026 by jiaopengzi, All Rights Reserved.
 * Description : 导入 Markdown 后预览只对网络和站内图片的加载错误提示一次.
 */

import { mount } from "@vue/test-utils"
import { ElMessage } from "element-plus"
import { createPinia } from "pinia"
import { afterEach, describe, expect, it, vi } from "vitest"
import { nextTick } from "vue"

import Editor from "../index.vue"
import { EditorStateManager } from "../state"

// 保留编辑器实际的 Markdown 渲染、净化和预览容器的错误捕获, 隔离工具栏和编辑器扩展.
vi.mock("../components/toolbar", () => ({
    default: { template: '<div><slot name="file-transfer" /></div>' },
    mergeEditorToolbarButtons: () => [],
}))
vi.mock("../components/file-transfer", () => ({ default: { name: "FileTransfer", emits: ["import"], template: "<div />" } }))
vi.mock("../components/codemirror", () => ({
    default: { name: "EditorCodemirror", methods: { replaceContent: vi.fn() }, emits: ["updateEditorDoc"], template: "<div />" },
}))
vi.mock("../components/preview/index.vue", () => ({ default: { props: ["html"], template: '<div v-html="html" />' } }))
vi.mock("../components/settings", () => ({ default: { template: "<div />" } }))
vi.mock("../hooks", () => ({
    useCodemirror: () => ({}),
    usePreview: () => ({}),
    useToolbar: () => ({ toolbarBtns: { value: [] } }),
}))

function mountEditor() {
    const warning = vi.spyOn(ElMessage, "warning").mockReturnValue({ close: vi.fn() })
    const stateManager = new EditorStateManager()
    const wrapper = mount(Editor, { props: { stateManager }, global: { plugins: [createPinia()], stubs: { EditorToc: true } } })
    const importDocument = async (markdown: string) => {
        wrapper.getComponent({ name: "FileTransfer" }).vm.$emit("import", markdown)
        await nextTick()
        return wrapper.findAll(".md-preview img")
    }
    return { wrapper, warning, importDocument, stateManager }
}

describe("导入后的网络图片提示", () => {
    afterEach(() => vi.restoreAllMocks())

    it("本地缺图的 src 属性保留原路径, 浏览器自动补全成 http 地址也不误报或吞掉真实的网络错误", async () => {
        const { wrapper, warning, importDocument, stateManager } = mountEditor()
        const markdown = '![](../部署教程二维码.png) ![](images/01.png) <img src="./图.png"> ![](https://cdn.example.com/1.png) ![](/media/2.png)'
        const images = await importDocument(markdown)
        expect(images).toHaveLength(5)
        expect(images[0].attributes("src")).toBe("../部署教程二维码.png")
        expect((images[0].element as HTMLImageElement).src).toMatch(/^https?:\/\//)
        for (const image of images.slice(0, 3)) image.element.dispatchEvent(new Event("error"))
        expect(warning).not.toHaveBeenCalled()
        images[3].element.dispatchEvent(new Event("error"))
        expect(warning).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("网络图片加载失败"))
        images[4].element.dispatchEvent(new Event("error"))
        expect(warning).toHaveBeenCalledOnce()
        expect(stateManager.getState().editorContent).toBe(markdown)
        wrapper.unmount()
    })

    it("每次导入重新启用提示, 跳过本地协议, 编辑后停止提示", async () => {
        const { wrapper, warning, importDocument } = mountEditor()
        const [image] = await importDocument("![](/media/1.png)")
        for (const src of ["md-img:1", "blob:https://example.com/uuid", "data:image/png;base64,AA==", "#anchor", "图.png", ""]) {
            image.element.setAttribute("src", src)
            image.element.dispatchEvent(new Event("error"))
        }
        expect(warning).not.toHaveBeenCalled()
        image.element.setAttribute("src", "/media/1.png")
        image.element.dispatchEvent(new Event("error"))
        expect(warning).toHaveBeenCalledOnce()
        const [cdn] = await importDocument("![](//cdn.example.com/2.png)")
        cdn.element.dispatchEvent(new Event("error"))
        expect(warning).toHaveBeenCalledTimes(2)
        const [edited] = await importDocument("![](http://example.com/3.png)")
        wrapper.getComponent({ name: "EditorCodemirror" }).vm.$emit("updateEditorDoc", "手动修改")
        edited.element.dispatchEvent(new Event("error"))
        expect(warning).toHaveBeenCalledTimes(2)
        wrapper.unmount()
    })
})
