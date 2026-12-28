/**
 * FilePath    : blog-client\src\components\editor\components\toc\__tests__\index.test.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2026 by jiaopengzi, All Rights Reserved.
 * Description : 标题层级, 空白与长标题, 键盘按钮语义和目录滚动隔离测试
 */

import { mount } from "@vue/test-utils"
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest"
import { nextTick } from "vue"

import Toc from "../index.vue"
import type { Heading } from "../types"

const headings: Heading[] = [
    { index: 0, level: 1, text: "一级标题", anchor: "h-1" },
    { index: 1, level: 2, text: "二级标题", anchor: "h-2" },
    { index: 2, level: 3, text: "三级标题", anchor: "h-3" },
]

const mountToc = (headingShowCurrentIndex = 0) => {
    return mount(Toc, {
        props: { headings, headingShowCurrentIndex },
    })
}

describe("EditorToc 组件", () => {
    let scrollIntoViewSpy = vi.fn<Element["scrollIntoView"]>()

    beforeEach(() => {
        // jsdom 不实现 scrollIntoView, 统一替换为 spy;
        // 260925-04 后组件不再调用它 (原生实现会连带滚动页面级滚动容器), spy 用于断言"绝不被调用"
        scrollIntoViewSpy = vi.fn<Element["scrollIntoView"]>()
        Element.prototype.scrollIntoView = scrollIntoViewSpy
    })

    afterEach(() => {
        vi.restoreAllMocks()
    })

    it("挂载即高亮初始索引 (260917-01-feedback#2: 晚挂载场景 props 已是终态, 需 immediate 触发首帧高亮)", async () => {
        const wrapper = mountToc(1)
        await nextTick()
        await nextTick()

        const items = wrapper.findAll(".toc-item")
        expect(items[0].classes()).not.toContain("toc-active")
        expect(items[1].classes()).toContain("toc-active")
        // 260925-04: 不得调用原生 scrollIntoView, 页面级滚动容器不允许被连带拖动
        expect(scrollIntoViewSpy).not.toHaveBeenCalled()
    })

    it("渲染目录标题与全部条目, 条目以 data-index 定位且不再输出 id", () => {
        const wrapper = mountToc()
        expect(wrapper.find(".toc-nav").exists()).toBe(true)
        expect(wrapper.find(".toc-title").text()).toBe("目录")

        const items = wrapper.findAll(".toc-item")
        expect(items).toHaveLength(3)
        // 260917-01: 正文可能粘贴含 #toc-N 的内容, 组件自身不再输出 id 避免重复 id
        expect(items[0].attributes("data-index")).toBe("0")
        expect(items[0].attributes("id")).toBeUndefined()
        expect(items[1].classes()).toContain("h-level-2")
    })

    it("headingShowCurrentIndex 变化时高亮对应条目并滚入视野", async () => {
        const wrapper = mountToc(0)
        await nextTick()

        await wrapper.setProps({ headingShowCurrentIndex: 1 })
        await nextTick()
        await nextTick()

        const items = wrapper.findAll(".toc-item")
        expect(items[0].classes()).not.toContain("toc-active")
        expect(items[1].classes()).toContain("toc-active")
        // 260925-04: 滚入视野只调最近滚动容器的 scrollTop, 不调用原生 scrollIntoView
        expect(scrollIntoViewSpy).not.toHaveBeenCalled()
    })

    it("点击条目触发 heading-clicked 事件并本地高亮", async () => {
        const wrapper = mountToc(0)
        await nextTick()

        await wrapper.findAll(".toc-item")[2].trigger("click")
        await nextTick()
        await nextTick()

        expect(wrapper.emitted("heading-clicked")).toEqual([[2]])
        expect(wrapper.findAll(".toc-item")[2].classes()).toContain("toc-active")
    })

    it("从 h2 开始, 跳级和重名条目保留原索引, 空白标题提供可访问名称", async () => {
        const longText = "部署指南".repeat(40) + "https://example.com/" + "x".repeat(180)
        const items = ["序", longText, "序", "  "].map((text, index) => ({ index, level: [2, 6, 2, 4][index]!, text, anchor: String(index) }))
        const wrapper = mount(Toc, { props: { headings: items, headingShowCurrentIndex: -1 } })

        expect(wrapper.get(".toc-count").text()).toBe("4 节")
        expect(wrapper.findAll(".toc-root")).toHaveLength(2)
        expect(wrapper.find("[aria-current]").exists()).toBe(false)
        const buttons = wrapper.findAll("button.toc-item")
        expect(buttons.map((button) => button.text())).toEqual(["序", longText, "序", "未命名标题"])
        expect(buttons[1].classes()).toContain("h-level-6")
        await buttons[2].trigger("click")
        expect(wrapper.emitted("heading-clicked")).toEqual([[2]])
        expect(wrapper.get('[aria-current="location"]').attributes("data-index")).toBe("2")

        await wrapper.setProps({ headings: [], headingShowCurrentIndex: 2 })
        expect(wrapper.find(".toc-list").exists()).toBe(false)
        expect(wrapper.find(".toc-count").exists()).toBe(false)
        expect(wrapper.get(".toc-empty").text()).toContain("Markdown 标题")
        await wrapper.setProps({ headings: items, headingShowCurrentIndex: 20 })
        expect(wrapper.find(".toc-active").exists()).toBe(false)
    })

    // jsdom 无真实布局, 分别模拟列表滚动区与外层页面. 标题栏不参与滚动.
    it.each([
        { top: 380, height: 30, delta: 10, scene: "仅补滚低于底边的部分" },
        { top: 150, height: 30, delta: 0, scene: "已可见时不滚动" },
        { top: 80, height: 50, delta: -20, scene: "往上滚时露出多行标题" },
        { top: 180, height: 380, delta: 80, scene: "单项高于整个列表时优先展示开头" },
    ])("260925-04: $scene, 不触碰页面级滚动", async ({ top, height, delta }) => {
        const host = document.createElement("div")
        host.style.overflowY = "auto"
        document.body.appendChild(host)
        host.scrollTop = 50
        const wrapper = mount(Toc, { props: { headings, headingShowCurrentIndex: 0 }, attachTo: host })
        await nextTick()

        const list = wrapper.get(".toc-list").element
        Object.defineProperties(list, { scrollHeight: { value: 1000 }, clientHeight: { value: 300 } })
        list.scrollTop = 100
        vi.spyOn(list, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 100, 200, 300))
        const activeItem = wrapper.findAll(".toc-item")[1].element
        vi.spyOn(activeItem, "getBoundingClientRect").mockReturnValue(new DOMRect(0, top, 200, height))

        await wrapper.setProps({ headingShowCurrentIndex: 1 })
        await nextTick()

        expect(list.scrollTop).toBe(100 + delta)
        expect(host.scrollTop).toBe(50)
        expect(scrollIntoViewSpy).not.toHaveBeenCalled()
        wrapper.unmount()
        host.remove()
    })
})
