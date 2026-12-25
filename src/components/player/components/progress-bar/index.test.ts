/**
 * FilePath    : blog-client\src\components\player\components\progress-bar\index.test.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2026 by jiaopengzi, All Rights Reserved.
 * Description : 播放进度条的时间边界, 预览, 拖动提交与取消
 */

import { mount } from "@vue/test-utils"
import { describe, expect, it, vi } from "vitest"
import { nextTick } from "vue"

import VideoProgressBar from "./index.vue"

const progress = { currentTime: 15, duration: 120, buffered: 60, isDragging: false }

const setup = (duration = progress.duration) => {
    const wrapper = mount(VideoProgressBar, { props: { playProgress: { ...progress, duration } } })
    const input = wrapper.get("input").element

    // jsdom 没有页面布局和实际的指针捕获, 固定轨道范围为 [20, 220].
    input.getBoundingClientRect = () => new DOMRect(20, 0, 200, 24)
    input.setPointerCapture = vi.fn()
    const pointer = async (type: string, clientX: number, options: PointerEventInit = {}) => {
        input.dispatchEvent(new PointerEvent(type, { clientX, pointerId: 1, isPrimary: true, pointerType: "mouse", ...options }))
        await nextTick()
    }

    return { wrapper, input, pointer }
}

describe("VideoProgressBar", () => {
    it("首次渲染已恢复进度, 悬停只预览, 清除缓冲后不残留旧值", async () => {
        const { wrapper, pointer, input } = setup()
        expect(input.getAttribute("aria-valuetext")).toBe("00:15，共 02:00")
        expect(wrapper.get<HTMLElement>(".played").element.style.width).toBe("12.5%")
        expect(wrapper.get<HTMLElement>(".buffered").element.style.width).toBe("50%")
        await pointer("pointermove", 170)
        expect(wrapper.get(".time-tip").text()).toBe("01:30")
        expect(input.valueAsNumber).toBe(15)
        await pointer("pointerleave", 230)
        expect(wrapper.find(".time-tip").exists()).toBe(false)
        expect(wrapper.emitted("seek")).toBeUndefined()
        await wrapper.setProps({ playProgress: { ...progress, buffered: 0 } })
        expect(wrapper.get<HTMLElement>(".buffered").element.style.width).toBe("0%")
        wrapper.unmount()
    })

    it("触屏拖拽只在松开时提交, 忽略其他指针并限制到非整秒末尾", async () => {
        const { wrapper, pointer, input } = setup(122.5)
        await pointer("pointerdown", 20, { pointerType: "touch" })
        expect(input.setPointerCapture).toHaveBeenCalledWith(1)
        await pointer("pointermove", 120, { pointerType: "touch" })
        await pointer("pointerup", 55, { pointerId: 2, pointerType: "touch", isPrimary: false })
        await pointer("pointerleave", 260)
        expect(input.valueAsNumber).toBe(61.25)
        expect(wrapper.get(".time-tip").text()).toBe("01:01")
        expect(wrapper.emitted("seek")).toBeUndefined()
        await pointer("pointerup", 250, { pointerType: "touch" })
        await pointer("lostpointercapture", 250)
        expect(wrapper.emitted("seek")).toEqual([[122.5]])
        expect(wrapper.emitted("is-dragging")).toEqual([[true], [false]])
        wrapper.unmount()
    })

    it.each(["pointercancel", "lostpointercapture"])("%s 放弃预览, 恢复进度且不触发跳转", async (type) => {
        const { wrapper, pointer, input } = setup()
        await pointer("pointerdown", 120)
        await pointer(type, 120)
        await pointer("pointerup", 160)
        expect(input.valueAsNumber).toBe(15)
        expect(wrapper.emitted("seek")).toBeUndefined()
        expect(wrapper.emitted("is-dragging")).toEqual([[true], [false]])
        wrapper.unmount()
    })

    it.each([0, Number.NaN, Number.POSITIVE_INFINITY])("时长 %s 不可定位, 不接受指针输入", async (duration) => {
        const { wrapper, pointer, input } = setup(duration)
        expect(input.disabled).toBe(true)
        expect(wrapper.get<HTMLElement>(".played").element.style.width).toBe("0%")
        await pointer("pointerdown", 20)
        await pointer("pointerup", 20)
        expect(wrapper.emitted("is-dragging")).toBeUndefined()
        expect(wrapper.emitted("seek")).toBeUndefined()
        wrapper.unmount()
    })

    it("方向键按十秒步长跳转, 支持辅助技术直接修改原生 range", async () => {
        const { wrapper } = setup()
        const range = wrapper.get("input")
        await range.trigger("keydown", { key: "ArrowRight" })
        await range.setValue("73.5")
        expect(wrapper.emitted("seek")).toEqual([[25], [73.5]])
        wrapper.unmount()
    })
})
