/**
 * FilePath    : blog-client\src\components\editor\components\file-transfer\save-dialog.test.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2026 by jiaopengzi, All Rights Reserved.
 * Description : Markdown 文件名确认, 位置选择, 弹窗关闭与保存期间保护.
 */

import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils"
import { afterEach, describe, expect, it, vi } from "vitest"

import SaveDialog from "./save-dialog.vue"

enableAutoUnmount(afterEach)

/** 使用真实 Element Plus 表单和弹窗, 仅将传送的内容保留在组件树中便于定位. */
async function openDialog(props: Partial<InstanceType<typeof SaveDialog>["$props"]> = {}) {
    const wrapper = mount(SaveDialog, {
        attachTo: document.body,
        props: { filename: "我的文章.v1.md", hasImages: false, saving: false, ...props },
        global: { stubs: { teleport: true } },
    })
    await flushPromises()
    return wrapper
}

describe("Markdown 保存确认", () => {
    it("立即打开并选中文件名主干, 无图时不询问保存位置", async () => {
        const wrapper = await openDialog({ directoryName: "旧目录" })
        expect(wrapper.get('[role="dialog"]').isVisible()).toBe(true)
        // Vue Test Utils 默认替代过渡动画, 手动发出动画结束事件.
        wrapper.getComponent({ name: "ElDialog" }).vm.$emit("opened")
        const input = wrapper.get<HTMLInputElement>('input[aria-label="文件名"]').element
        expect(document.activeElement).toBe(input)
        expect(input.value.slice(input.selectionStart!, input.selectionEnd!)).toBe("我的文章.v1")
        expect(wrapper.text()).not.toContain("旧目录")
        expect(wrapper.text()).not.toContain("images/")
        expect(wrapper.find('input[type="checkbox"]').exists()).toBe(false)
        await wrapper.get(".el-button--primary").trigger("click")
        expect(wrapper.emitted("save")).toEqual([["我的文章.v1.md", false]])
    })

    it.each([
        ["  草稿  ", "草稿.md"],
        ["2026.12.24", "2026.12.24.md"],
        ["中文 (1).MD", "中文 (1).MD"],
        ["笔记.markdown", "笔记.markdown"],
    ])("表单提交 %s 时保留合法扩展名或补齐 .md", async (name, expected) => {
        const wrapper = await openDialog()
        await wrapper.get("input").setValue(name)
        await wrapper.get("form").trigger("submit")
        expect(wrapper.emitted("save")).toEqual([[expected, false]])
    })

    it.each(["", "  ", ".md", ".MARKDOWN", "../图.md", "x\\a", "错误?.md", "con.md", "LPT1.data.md", "文章".repeat(50)])(
        "非法文件名 %j 不能通过按钮或回车提交",
        async (name) => {
            const wrapper = await openDialog()
            await wrapper.get("input").setValue(name)
            expect(wrapper.get(".el-button--primary").attributes("disabled")).toBeDefined()
            await wrapper.get("form").trigger("submit")
            expect(wrapper.emitted("save")).toBeUndefined()
        },
    )

    it("显示文件名错误提示, 修正后可保存", async () => {
        const wrapper = await openDialog()
        const input = wrapper.get("input")
        await input.setValue("")
        // Element Plus 对校验文案做了防抖, 等待实际渲染的提示而非仅检查状态.
        await vi.waitFor(() => expect(wrapper.get('[role="alert"]').text()).toContain("请输入文件名"))
        await input.setValue("新名称")
        await wrapper.get(".el-button--primary").trigger("click")
        expect(wrapper.emitted("save")).toEqual([["新名称.md", false]])
    })

    it("首次保存配图文档时提示同级目录, 不显示更换位置选项", async () => {
        const wrapper = await openDialog({ hasImages: true })
        expect(wrapper.text()).toContain("images/")
        expect(wrapper.text()).not.toContain("更换位置")
        await wrapper.get(".el-button--primary").trigger("click")
        expect(wrapper.emitted("save")).toEqual([["我的文章.v1.md", false]])
    })

    it.each([false, true])("显示已授权目录, 更换位置 = %s", async (change) => {
        const wrapper = await openDialog({ hasImages: true, directoryName: "我的笔记" })
        expect(wrapper.text()).toContain("我的笔记")
        const checkbox = wrapper.get<HTMLInputElement>('input[type="checkbox"]')
        expect(checkbox.element.checked).toBe(false)
        if (change) await checkbox.setValue(true)
        await wrapper.get(".el-button--primary").trigger("click")
        expect(wrapper.emitted("save")).toEqual([["我的文章.v1.md", change]])
    })

    it.each(["取消", "关闭", "遮罩", "Escape"])("%s 只通知取消", async (action) => {
        const wrapper = await openDialog()
        if (action === "取消") await wrapper.get(".el-dialog__footer .el-button").trigger("click")
        if (action === "关闭") await wrapper.get(".el-dialog__headerbtn").trigger("click")
        if (action === "遮罩") {
            const overlay = wrapper.get(".el-overlay-dialog")
            await overlay.trigger("mousedown")
            await overlay.trigger("mouseup")
            await overlay.trigger("click")
        }
        if (action === "Escape") await wrapper.get("input").trigger("keydown", { code: "Escape", key: "Escape" })
        expect(wrapper.emitted("cancel")).toHaveLength(1)
        expect(wrapper.emitted("save")).toBeUndefined()
    })

    it("保存中锁定表单和关闭入口, 不能重复确认, 失败后仍可重试", async () => {
        const wrapper = await openDialog({ hasImages: true, directoryName: "我的笔记" })
        await wrapper.get(".el-button--primary").trigger("click")
        await wrapper.setProps({ saving: true })
        expect(wrapper.find(".el-dialog__headerbtn").exists()).toBe(false)
        for (const control of wrapper.findAll("input, .el-button")) expect(control.attributes("disabled")).toBeDefined()
        await wrapper.get("form").trigger("submit")
        const overlay = wrapper.get(".el-overlay-dialog")
        await overlay.trigger("keydown", { code: "Escape", key: "Escape" })
        await overlay.trigger("mousedown")
        await overlay.trigger("mouseup")
        await overlay.trigger("click")
        expect(wrapper.emitted("save")).toHaveLength(1)
        expect(wrapper.emitted("cancel")).toBeUndefined()
        await wrapper.setProps({ saving: false })
        await wrapper.get(".el-button--primary").trigger("click")
        expect(wrapper.emitted("save")).toHaveLength(2)
    })
})
