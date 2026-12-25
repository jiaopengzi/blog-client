/**
 * FilePath    : blog-client\src\components\player\components\volume-bar\index.test.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2026 by jiaopengzi, All Rights Reserved.
 * Description : 检查原生音量滑杆与播放器共享音量的一致性
 */

import { mount } from "@vue/test-utils"
import { describe, expect, it, vi } from "vitest"

import VideoVolumeBar from "./index.vue"

describe("VideoVolumeBar", () => {
    it("响应输入, 静音和外部音量调整, 外部同步不重复提交", async () => {
        const wrapper = mount(VideoVolumeBar, { props: { volume: 50 } })
        const range = wrapper.get("input")
        await range.setValue("80")
        await wrapper.setProps({ volume: 0 })
        expect(range.element.valueAsNumber).toBe(0)
        expect(range.attributes("aria-valuetext")).toBe("0%")
        await wrapper.setProps({ volume: 65 })
        expect(range.element.valueAsNumber).toBe(65)
        expect(range.attributes("aria-valuetext")).toBe("65%")
        expect(wrapper.emitted("update-volume")).toEqual([[80]])
        wrapper.unmount()
    })

    it("取消和卸载时结束拖动, 一次操作只通知一次结束", () => {
        const onIsDragging = vi.fn()
        const wrapper = mount(VideoVolumeBar, { props: { volume: 50, onIsDragging } })
        const input = wrapper.get("input").element
        input.setPointerCapture = vi.fn()
        for (const type of ["pointerdown", "pointercancel", "lostpointercapture", "pointerdown"]) {
            input.dispatchEvent(new PointerEvent(type, { isPrimary: true, pointerId: 1 }))
        }
        wrapper.unmount()
        expect(onIsDragging.mock.calls).toEqual([[true], [false], [true], [false]])
    })
})
