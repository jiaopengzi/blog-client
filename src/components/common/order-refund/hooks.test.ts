/**
 * FilePath    : blog-client\src\components\common\order-refund\hooks.test.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2026 by jiaopengzi, All Rights Reserved.
 * Description : 区分退款渠道终态和结果未知, 确保只提交一次
 */

import type { FormInstance } from "element-plus"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { ref, shallowRef } from "vue"

import { ResponseCode } from "@/api/response"

import { useOrderRefund } from "./hooks"

const mocks = vi.hoisted(() => ({ submit: vi.fn(), poll: vi.fn(), success: vi.fn(), error: vi.fn(), warning: vi.fn() }))
vi.mock("@/api/order/refund", () => ({ orderRefundAPI: mocks.submit }))
vi.mock("@/api/captcha/sendRefund", () => ({ captchaSendRefundAPI: vi.fn() }))
vi.mock("@/components/hooks/useCaptchaBtnStatus", () => ({ useCaptchaBtnStatus: () => ({}) }))
vi.mock("@/utils/getStreamIDsStatus", () => ({ pollingGetStreamIDsStatus: mocks.poll }))
vi.mock("@/utils/message", () => ({ MessageUtil: mocks }))

function setup() {
    const form = ref({ id: "r1", refund_amount: 0.29, reason: "测试", captcha: "1234" })
    const instance = shallowRef({ validate: vi.fn().mockResolvedValue(true) } as unknown as FormInstance)
    return { form, ...useOrderRefund(instance, form) }
}

describe("退款提示与回查", () => {
    beforeEach(() => vi.resetAllMocks())
    it.each([
        [ResponseCode.OrderRefundSuccess, "success", true],
        [ResponseCode.OrderRefundProcessing, "warning", true],
        [ResponseCode.OrderRefundUnsuccessful, "error", false],
    ] as const)("渠道状态 %i 仅显示相应提示", async (code, expected, refresh) => {
        mocks.submit.mockResolvedValue({ data: { code } })
        const { form, runRefund, isRefundBtnLoading } = setup()
        const first = runRefund()
        expect(await runRefund()).toBe(false)
        expect(await first).toBe(refresh)
        expect(mocks.submit).toHaveBeenCalledExactlyOnceWith({ id: "r1", refund_amount: "29", reason: "测试", captcha: "1234" })
        for (const key of ["success", "warning", "error"] as const) expect(mocks[key]).toHaveBeenCalledTimes(key === expected ? 1 : 0)
        expect(isRefundBtnLoading.value).toBe(false)
        if (refresh) expect(form.value.captcha).toBe("")
    })
    it("提交连接断开后清除验证码并通知父组件回查", async () => {
        mocks.submit.mockRejectedValue(new Error("offline"))
        const { form, runRefund } = setup()
        expect(await runRefund()).toBe(true)
        expect(mocks.submit).toHaveBeenCalledTimes(1)
        expect(mocks.success).not.toHaveBeenCalled()
        expect(mocks.warning).toHaveBeenCalledWith(expect.stringContaining("结果未确认"), 6000)
        expect(form.value.captcha).toBe("")
    })
    it("后续任务读取出错不改变已确认的退款终态", async () => {
        mocks.submit.mockResolvedValue({ data: { code: ResponseCode.OrderRefundSuccess, data: { stream_items: [{}] } } })
        mocks.poll.mockRejectedValue(new Error("timeout"))
        expect(await setup().runRefund()).toBe(true)
        expect(mocks.success).toHaveBeenCalledTimes(1)
        expect(mocks.warning).toHaveBeenCalledWith(expect.stringContaining("后续任务"))
    })
})
