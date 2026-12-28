/**
 * FilePath    : blog-client\src\components\views\admin\component\main\billing-center\component\notify\index.test.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2026 by jiaopengzi, All Rights Reserved.
 * Description : 通知阈值启停及分值回显
 */

import { flushPromises, mount } from "@vue/test-utils"
import { ElButton, ElForm, ElFormItem, ElIcon, ElInputNumber, ElSwitch } from "element-plus"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { nextTick } from "vue"

import { Currency } from "@/api/billingCenter/common"
import { ResponseCode } from "@/api/response"

import Notify from "./index.vue"

const save = vi.hoisted(() => vi.fn())
vi.mock("@/api/billingCenter/notifyThreshold", () => ({ billingCenterNotifyThresholdAPI: save }))
vi.mock("@/utils/message", () => ({ MessageUtil: { success: vi.fn(), error: vi.fn() } }))
vi.mock("throttle-debounce", async (original) => ({
    ...(await original<typeof import("throttle-debounce")>()),
    debounce: (_delay: number, fn: () => void) => fn,
}))

async function mountNotify(enabled: boolean, threshold: number) {
    const wrapper = mount(Notify, {
        props: {
            accountInfo: {
                user_id: "1",
                currency: Currency.CNY,
                balance: 0,
                total_recharge: 0,
                total_consume: 0,
                consume_spent_numerator: 1,
                consume_spent_denominator: 1,
                consume_spent_min_amount: 0,
                notify_enabled: enabled,
                notify_threshold: threshold,
            },
        },
        global: { components: { ElButton, ElIcon, ElForm, ElFormItem, ElInputNumber, ElSwitch } },
    })
    await nextTick()
    return wrapper
}

describe("余额提醒", () => {
    beforeEach(() => save.mockReset().mockResolvedValue({ data: { code: ResponseCode.BillingCenterNotifyThresholdSuccess } }))
    it("允许零值关闭, 启用时拦截零值并提交正整数分", async () => {
        const wrapper = await mountNotify(false, 0)
        const input = wrapper.getComponent(ElInputNumber)
        const submit = wrapper.getComponent(ElButton)
        expect(input.props("disabled")).toBe(true)
        await submit.trigger("click")
        await flushPromises()
        expect(save).toHaveBeenCalledExactlyOnceWith({ notify_enabled: false, notify_threshold: "0" })
        wrapper.getComponent(ElSwitch).vm.$emit("update:modelValue", true)
        await nextTick()
        await submit.trigger("click")
        await flushPromises()
        await vi.waitFor(() => expect(wrapper.text()).toContain("至少为 0.01 元"))
        expect(save).toHaveBeenCalledTimes(1)
        input.vm.$emit("update:modelValue", 0.29)
        await nextTick()
        await submit.trigger("click")
        await flushPromises()
        expect(save).toHaveBeenLastCalledWith({ notify_enabled: true, notify_threshold: "29" })
        wrapper.unmount()
    })
    it("再次打开按元回显, 关闭时保留原阈值", async () => {
        const wrapper = await mountNotify(true, 29)
        expect(wrapper.getComponent(ElInputNumber).props("modelValue")).toBe(0.29)
        wrapper.getComponent(ElSwitch).vm.$emit("update:modelValue", false)
        await nextTick()
        await wrapper.getComponent(ElButton).trigger("click")
        await flushPromises()
        expect(save).toHaveBeenCalledExactlyOnceWith({ notify_enabled: false, notify_threshold: "29" })
        wrapper.unmount()
    })
})
