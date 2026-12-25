/**
 * FilePath    : blog-client\src\components\views\admin\component\main\app-nav\index.test.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2026 by jiaopengzi, All Rights Reserved.
 * Description : 后台导航删除、行内开关、保存期间交互与布局回归
 */

import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils"
import { createPinia } from "pinia"
import { afterEach, expect, it, vi } from "vitest"
import { VueDraggable } from "vue-draggable-plus"

import { OptionType } from "@/api/common"
import { ResponseCode } from "@/api/response"
import { getAPPOptionAPI } from "@/api/setting/getAPPOption"
import { updateAPPOptionAPI } from "@/api/setting/updateAPPOption"
import { IconKeys } from "@/components/common/icons"
import { LocalStorageKey } from "@/stores/local"
import { useOptionsStore } from "@/stores/options"
import { MessageUtil } from "@/utils/message"
import { invalidateSsrRenderCache } from "@/utils/ssrCache"

import AppNav from "./index.vue"
import type { NavItemProps } from "./nav-item"

vi.mock("#app/composables/head", () => ({ useHead: vi.fn() }))
vi.mock("@/api/setting/getAPPOption", () => ({ getAPPOptionAPI: vi.fn() }))
vi.mock("@/api/setting/updateAPPOption", () => ({ updateAPPOptionAPI: vi.fn(async () => ({ data: { code: ResponseCode.UpdateAPPOptionSuccess } })) }))
vi.mock("@/utils/ssrCache", () => ({ invalidateSsrRenderCache: vi.fn() }))
vi.mock("@/utils/message", () => ({ MessageUtil: { info: vi.fn(), success: vi.fn(), error: vi.fn() } }))

enableAutoUnmount(afterEach)
afterEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
})

function item(index: string, text: string, parentIndex = ""): NavItemProps {
    return { index, text, parentIndex, href: "/", icon: { name: IconKeys.Home, src: "" }, is_enabled: true }
}

function renderNav(list = [item("1", "首页"), item("2", "文档"), item("3", "工具")]) {
    const pinia = createPinia()
    const store = useOptionsStore(pinia)
    store.setNavigation(JSON.stringify(list))
    const wrapper = mount(AppNav, {
        global: { plugins: [pinia], stubs: { JIcon: true, IconInput: true, ImageInput: true, ElMenu: true } },
    })
    const action = (text: string) =>
        wrapper
            .findAll("button")
            .find((btn) => btn.text() === text)!
            .trigger("click")
    const toggle = (i: number) => wrapper.findAll(".el-collapse-item__header")[i]!.trigger("click")
    const remove = (i: number) => wrapper.findAll(".delete-btn")[i]!.trigger("click")
    const expanded = () => wrapper.findAll(".el-collapse-item.is-active .collapse-title").map((title) => title.text())
    const save = async () => {
        await action("保存")
        await flushPromises()
    }
    return { wrapper, store, action, toggle, remove, expanded, save }
}

it("删除已展开的末项后只校验剩余表单, 保存时保留部分展开状态", async () => {
    const { store, toggle, remove, expanded, save } = renderNav()
    await toggle(0)
    await toggle(2)
    await remove(2)
    expect(expanded()).toEqual(["首页"])
    await save()
    expect(expanded()).toEqual(["首页"])
    const remaining = [item("1", "首页"), item("2", "文档")]
    expect(updateAPPOptionAPI).toHaveBeenCalledExactlyOnceWith({ options: [{ key: "nav", value: JSON.stringify(remaining), type: OptionType.JSON }] })
    expect(store.navList).toEqual(remaining)
    expect(store.navObj).not.toHaveProperty("3")
    expect(invalidateSsrRenderCache).toHaveBeenCalledTimes(1)
})

it("开关内只显示展开或折叠, 跟随手动切换状态并控制全部导航", async () => {
    const { wrapper, toggle, expanded } = renderNav()
    const control = wrapper.get(".el-switch")
    expect(control.get(".el-switch__core").text()).toBe("折叠")
    expect(control.find(".el-switch__label").exists()).toBe(false)
    await control.trigger("click")
    expect(expanded()).toEqual(["首页", "文档", "工具"])
    expect(control.get(".el-switch__core").text()).toBe("展开")
    await toggle(1)
    expect(control.get('[role="switch"]').attributes("aria-checked")).toBe("false")
    await toggle(1)
    expect(control.get('[role="switch"]').attributes("aria-checked")).toBe("true")
    await control.trigger("click")
    expect(expanded()).toEqual([])
    expect(control.get(".el-switch__core").text()).toBe("折叠")
})

it("保存期间不插入加载图标或切换表单灰态, 阻止重复提交并在结束后解锁", async () => {
    const pending = Promise.withResolvers<void>()
    vi.mocked(updateAPPOptionAPI).mockImplementationOnce(async () => {
        await pending.promise
        throw new Error("网络中断")
    })
    const { wrapper, toggle, expanded, save } = renderNav()
    await toggle(0)
    const header = wrapper.get(".head")
    const disabledCount = wrapper.findAll(".nav-form :disabled").length
    await save()
    await save()
    expect(updateAPPOptionAPI).toHaveBeenCalledTimes(1)
    expect(header.find(".is-loading").exists()).toBe(false)
    expect(header.find(".is-disabled").exists()).toBe(false)
    expect(wrapper.findAll(".nav-form :disabled")).toHaveLength(disabledCount)
    expect(wrapper.find(".nav-form .el-input__validateIcon").exists()).toBe(false)
    expect(header.get("button:nth-child(2)").attributes("inert")).toBeDefined()
    expect(wrapper.get(".el-collapse").attributes("inert")).toBeDefined()
    pending.resolve()
    await flushPromises()
    expect(header.get("button:nth-child(2)").attributes("inert")).toBeUndefined()
    expect(wrapper.get(".el-collapse").attributes("inert")).toBeUndefined()
    expect(expanded()).toEqual(["首页"])
})

it("拖拽后展开状态与编辑目标跟随原导航, 子项指向重排后的父级", async () => {
    const { wrapper, store, toggle, expanded, save } = renderNav([item("1", "首页"), item("2", "文档"), item("3", "工具", "2")])
    await toggle(1)
    const draggable = wrapper.getComponent(VueDraggable)
    const [home, docs, tools] = draggable.props("modelValue")
    draggable.vm.$emit("update:modelValue", [docs, home, tools])
    await flushPromises()
    expect(expanded()).toEqual(["文档"])
    await wrapper.get('.is-active input[placeholder^="导航按钮显示文字"]').setValue("教程")
    await save()
    expect(expanded()).toEqual(["教程"])
    expect(store.navList).toEqual([item("1", "教程"), item("2", "首页"), item("3", "工具", "1")])
})

it("删除中间层并增加导航后, 子项仍有父项且新旧索引不冲突", async () => {
    const { store, toggle, remove, action, save } = renderNav([item("1", "首页"), item("2", "文档", "1"), item("3", "工具", "2")])
    await toggle(1)
    await remove(1)
    await action("增加")
    await save()
    expect(store.navList.map((row) => row.text)).toEqual(["首页", "工具", "新增"])
    expect(store.navList[1]!.parentIndex).toBe("1")
    expect(new Set(store.navList.map((row) => row.index)).size).toBe(3)
    expect(updateAPPOptionAPI).toHaveBeenCalledTimes(1)
})

it("删除全部时提交空数组并同步清空两份本地缓存", async () => {
    const { toggle, remove, save } = renderNav([item("1", "首页")])
    await toggle(0)
    await remove(0)
    await save()
    expect(updateAPPOptionAPI).toHaveBeenCalledExactlyOnceWith({ options: [{ key: "nav", type: OptionType.JSON, value: "[]" }] })
    expect(localStorage.getItem(LocalStorageKey.OptionsNavList)).toBe("[]")
    expect(localStorage.getItem(LocalStorageKey.OptionsNavObj)).toBe("{}")
})

it("折叠项校验失败时保留展开状态和滚动位置并提示, 修正后可连续保存当前输入", async () => {
    const { wrapper, store, toggle, expanded, save } = renderNav()
    await toggle(0)
    await toggle(1)
    const form = wrapper.findAll(".nav-form")[1]!
    const target = form.get('input[placeholder^="target"]')
    const scrollIntoView = vi.fn()
    target.element.closest(".el-form-item")!.scrollIntoView = scrollIntoView
    const text = form.get('input[placeholder^="导航按钮显示文字"]')
    await target.setValue("invalid")
    await toggle(1)
    await save()
    expect(expanded()).toEqual(["首页"])
    expect(updateAPPOptionAPI).not.toHaveBeenCalled()
    expect(MessageUtil.error).toHaveBeenCalled()
    expect(scrollIntoView).not.toHaveBeenCalled()
    await toggle(1)
    await target.setValue("")
    await text.setValue("教程")
    await save()
    expect(store.navList[1]!.text).toBe("教程")
    await text.setValue("进阶教程")
    expect(store.navList[1]!.text).toBe("教程")
    await save()
    expect(updateAPPOptionAPI).toHaveBeenCalledTimes(2)
    expect(store.navList[1]!.text).toBe("进阶教程")
})

it("加载失败时禁止保存空列表覆盖服务端", async () => {
    vi.mocked(getAPPOptionAPI).mockRejectedValueOnce(new Error("网络中断"))
    const { wrapper, save } = renderNav([])
    await flushPromises()
    expect(MessageUtil.error).toHaveBeenCalled()
    expect(wrapper.get(".el-switch input").attributes("disabled")).toBeDefined()
    await save()
    expect(updateAPPOptionAPI).not.toHaveBeenCalled()
})

it("保存失败保留草稿, 重试成功后才更新菜单和缓存", async () => {
    vi.mocked(updateAPPOptionAPI).mockRejectedValueOnce(new Error("网络中断"))
    const { store, toggle, remove, expanded, save } = renderNav()
    await toggle(0)
    await toggle(1)
    await remove(1)
    await save()
    expect(expanded()).toEqual(["首页"])
    expect(MessageUtil.error).toHaveBeenCalled()
    expect(store.navObj).toHaveProperty("2")
    expect(invalidateSsrRenderCache).not.toHaveBeenCalled()
    await save()
    expect(store.navObj).not.toHaveProperty("2")
    expect(invalidateSsrRenderCache).toHaveBeenCalledTimes(1)
})
