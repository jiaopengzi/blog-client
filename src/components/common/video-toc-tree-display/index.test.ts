/**
 * FilePath    : blog-client\src\components\common\video-toc-tree-display\index.test.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2026 by jiaopengzi, All Rights Reserved.
 * Description : 合集目录搜索高亮、选中动画、折叠、原始节点和切集行为回归
 */

import { mount } from "@vue/test-utils"
import { describe, expect, it, vi } from "vitest"

import type { PostVideoTocTree } from "@/api/post/common"

import VideoTocTreeDisplay from "./index.vue"

const mountToc = () => {
    const nodes: PostVideoTocTree[] = [
        {
            id: 19,
            label: "建模",
            is_chapter: true,
            children: [
                {
                    id: 20,
                    label: "入门",
                    is_chapter: true,
                    children: [
                        { id: 22, label: "DAX 基础", is_chapter: false, file_id_hash: "video-4", video_order: 4, is_free: true },
                        { id: 23, label: "模型关系", is_chapter: false, file_id_hash: "video-5", video_order: 5, is_free: false },
                    ],
                },
                { id: 27, label: "空章节", is_chapter: true },
                { id: 28, label: "未绑定视频", is_chapter: false },
            ],
        },
        { id: 35, label: "综合练习", is_chapter: false, file_id_hash: "video-8", video_order: 8 },
    ]
    const wrapper = mount(VideoTocTreeDisplay, { props: { treeList: nodes, currentNodeKey: 22 } })
    return { wrapper, nodes, input: wrapper.get("input"), results: () => wrapper.findAll(".episode").map((item) => item.text()) }
}

describe("视频合集目录", () => {
    it("窄屏搜索时若章节挤出第一条结果, 只滚动目录以显示该集, 其他宽度保留列表顶部", async () => {
        const { wrapper, input } = mountToc()
        const list = wrapper.get(".toc-list").element
        const first = wrapper.get(".episode").element
        Object.defineProperty(list, "clientHeight", { value: 40 })
        Object.defineProperty(first, "offsetHeight", { value: 32 })
        first.getBoundingClientRect = () => new DOMRect(0, 64, 140, 32)
        let width = 319
        vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(width < 320px)" && width < 320 }))
        try {
            await input.setValue("DAX")
            expect(list.scrollTop).toBe(60)
            width = 320
            await input.setValue("基础")
            expect(list.scrollTop).toBe(0)
        } finally {
            vi.unstubAllGlobals()
            wrapper.unmount()
        }
    })

    it("完整目录与搜索结果只为当前节点显示动画, 切换后仍保留锁和当前集标识", async () => {
        const { wrapper, input } = mountToc()
        const checkCurrent = (number: string) => {
            expect(wrapper.findAll(".active-animation")).toHaveLength(1)
            const current = wrapper.get('.episode[aria-current="true"]')
            expect(current.get(".number").text()).toBe(number)
            const indicator = current.get(".active-animation")
            expect(indicator.attributes("role")).toBe("img")
            expect(indicator.attributes("aria-label")).toBe("当前集")
        }

        checkCurrent("04")
        await input.setValue("DAX")
        checkCurrent("04")
        await input.setValue("第5集")
        expect(wrapper.find(".active-animation").exists()).toBe(false)
        await wrapper.setProps({ currentNodeKey: "23" })
        checkCurrent("05")
        expect(wrapper.get(".episode .lock").attributes("aria-label")).toBe("需解锁")
        await input.setValue("")
        checkCurrent("05")
        await wrapper.get(".active-animation").trigger("click")
        expect(wrapper.emitted("close")).toHaveLength(1)
        expect(wrapper.emitted("video-select")).toBeUndefined()
        wrapper.unmount()
    })

    it("标题忽略大小写和首尾空格, 按章节显示下级, 集号沿用原编号, 搜索不改业务树", async () => {
        const { wrapper, nodes, input, results } = mountToc()
        const before = structuredClone(nodes)
        expect(wrapper.get('[aria-current="true"]').text()).toBe("04DAX 基础")
        await input.setValue("  dAx  ")
        expect(results()).toEqual(["04DAX 基础"])
        expect(wrapper.get(".episode[aria-current] .name mark").text()).toBe("DAX")
        expect(wrapper.find(".chapter mark").exists()).toBe(false)
        expect(wrapper.findAll(".chapter .name").map((n) => n.text())).toEqual(["建模", "入门"])
        await input.setValue("建模")
        expect(results()).toEqual(["04DAX 基础", "05模型关系"])
        expect(wrapper.get(".chapter .name mark").text()).toBe("建模")
        expect(wrapper.find(".episode mark").exists()).toBe(false)
        await input.setValue("第 ０５ 集")
        expect(results()).toEqual(["05模型关系"])
        expect(wrapper.get("mark.number").text()).toBe("05")
        await input.setValue("没有这一集")
        expect(wrapper.get(".empty").text()).toContain("没有找到")
        await wrapper.get(".empty button").trigger("click")
        expect(results()).toHaveLength(3)
        expect(wrapper.find("mark").exists()).toBe(false)
        expect(nodes).toEqual(before)
        expect(wrapper.emitted("video-select")).toBeUndefined()
        wrapper.unmount()
    })
    it("重复匹配保留原文, 兼容合字和全角字符, 特殊符号及 HTML 按普通文本高亮", async () => {
        const { wrapper, input } = mountToc()
        const label = "ﬃ ＤＡＸ [Dax] <img> DAX"
        await wrapper.setProps({ treeList: [{ id: 1, label, is_chapter: false, file_id_hash: "f", video_order: 1 }] })
        await input.setValue("dax")
        expect(wrapper.findAll(".name mark").map((mark) => mark.text())).toEqual(["ＤＡＸ", "Dax", "DAX"])
        expect(wrapper.get(".name").text()).toBe(label)
        const checkMatch = async (term: string, expected: string) => {
            await input.setValue(term)
            expect(wrapper.get(".name mark").text()).toBe(expected)
            expect(wrapper.get(".name").text()).toBe(label)
            expect(wrapper.find("img").exists()).toBe(false)
        }
        await checkMatch("ffi", "ﬃ")
        await checkMatch("[", "[")
        await checkMatch("<img>", "<img>")
        wrapper.unmount()
    })
    it("搜索独立展开命中路径, 清空恢复原折叠, Esc 先清空再关闭, 输入法合成阶段不响应", async () => {
        const { wrapper, input, results } = mountToc()
        await wrapper.get(".chapter").trigger("click")
        expect(results()).toEqual(["08综合练习"])
        await input.setValue("模型")
        expect(results()).toEqual(["05模型关系"])
        await input.trigger("keydown", { key: "Escape", isComposing: true })
        expect(input.element.value).toBe("模型")
        await input.trigger("keydown", { key: "Escape" })
        expect(input.element.value).toBe("")
        expect(results()).toEqual(["08综合练习"])
        expect(wrapper.emitted("close")).toBeUndefined()
        await input.trigger("keydown", { key: "Escape" })
        expect(wrapper.emitted("close")).toHaveLength(1)
        expect(wrapper.emitted("video-select")).toBeUndefined()
        wrapper.unmount()
    })
    it("点击当前集仅收起目录, 其他集仍由原切集逻辑判断权限并恢复进度", async () => {
        const { wrapper, nodes, input } = mountToc()
        expect(wrapper.findAll(".lock")).toHaveLength(2)
        await wrapper.get('[aria-current="true"]').trigger("click")
        expect(wrapper.emitted("close")).toHaveLength(1)
        expect(wrapper.emitted("video-select")).toBeUndefined()
        await input.setValue("05")
        await wrapper.get("mark.number").trigger("click")
        expect(wrapper.emitted("video-select")).toEqual([[nodes[0].children![0].children![1]]])
        await wrapper.setProps({ isPaid: true, currentNodeKey: "23" })
        expect(wrapper.findAll(".lock")).toHaveLength(0)
        expect(wrapper.get('[aria-current="true"]').text()).toBe("05模型关系")
        wrapper.unmount()
    })
})
