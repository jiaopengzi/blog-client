/**
 * FilePath    : blog-client\src\components\common\order-refund\hooks.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2025 by jiaopengzi, All Rights Reserved.
 * Description : 退款申请与渠道终态提示
 */

import type { FormInstance } from "element-plus" // 需要全部安装 npm i element-plus -S
import { type Ref, ref } from "vue"

import { captchaSendRefundAPI, type CaptchaSendRefundRequest } from "@/api/captcha/sendRefund"
import { StreamStatus } from "@/api/helper/getStreamIDsStatus"
import { orderRefundAPI, type OrderRefundRequest } from "@/api/order/refund"
import { handleResErr, ResponseCode } from "@/api/response"
import { useCaptchaBtnStatus } from "@/components/hooks/useCaptchaBtnStatus"
import { yuanToFen } from "@/utils/amount"
import { pollingGetStreamIDsStatus } from "@/utils/getStreamIDsStatus"
import { MessageUtil } from "@/utils/message"

import type { OrderRefundForm } from "./types"

/** 管理退款申请, 区分受理、成功、明确失败和结果未知, 避免重复发起. */
export function useOrderRefund(formRef: Ref<FormInstance | null>, formRefund: Ref<OrderRefundForm>) {
    const isRefundBtnLoading = ref(false)

    // 验证码按钮状态
    const { captchaBtnText, isCaptchaBtnDisabled, countdown } = useCaptchaBtnStatus()

    // 发送邮箱验证码
    const sendCaptcha = async () => {
        if (!formRef.value || isCaptchaBtnDisabled.value || isRefundBtnLoading.value) {
            return
        }

        try {
            await formRef.value.validateField(["reason", "refund_amount"])
        } catch {
            return
        }

        if (isCaptchaBtnDisabled.value || isRefundBtnLoading.value) return
        isCaptchaBtnDisabled.value = true
        const req: CaptchaSendRefundRequest = {
            order_id: formRefund.value.id,
            reason: formRefund.value.reason,
            refund_amount: yuanToFen(formRefund.value.refund_amount, true) as string,
        }

        // 发送验证码
        try {
            const res = await captchaSendRefundAPI(req)
            if (res.data.code !== ResponseCode.CaptchaSendSuccess) {
                MessageUtil.error(handleResErr(res), 3000)
                return
            }
            if (res.data.data?.stream_items && (await pollingGetStreamIDsStatus(res.data.data.stream_items)) === StreamStatus.HandleFailed) {
                MessageUtil.error("发送验证码过程中出现错误，请稍后重试", 3000)
                return
            }
            MessageUtil.success("验证码已发送到邮箱。", 6000)
        } catch {
            MessageUtil.warning("验证码发送结果未确认，请先检查邮箱。")
        } finally {
            countdown()
        }
    }

    const runRefund = async (): Promise<boolean> => {
        if (!formRef.value || isRefundBtnLoading.value) return false
        isRefundBtnLoading.value = true
        try {
            if (!(await formRef.value.validate().catch(() => false))) return false
            const req: OrderRefundRequest = {
                id: formRefund.value.id,
                refund_amount: yuanToFen(formRefund.value.refund_amount, true) as string,
                reason: formRefund.value.reason,
                captcha: formRefund.value.captcha,
            }
            const { data } = await orderRefundAPI(req)
            if (data.code !== ResponseCode.OrderRefundSuccess && data.code !== ResponseCode.OrderRefundProcessing) {
                MessageUtil.error(data.code === ResponseCode.OrderRefundUnsuccessful ? "退款未成功，请核对渠道状态。" : handleResErr(data), 3000)
                return false
            }
            formRefund.value.captcha = ""
            if (data.code === ResponseCode.OrderRefundProcessing) {
                MessageUtil.warning("退款已受理，请稍后刷新，勿重复提交。", 6000)
            } else {
                MessageUtil.success("退款成功。", 3000)
            }
            if (data.data?.stream_items?.length) {
                // 后续任务读取失败不改变渠道已明确返回的退款状态.
                await pollingGetStreamIDsStatus(data.data.stream_items).catch(() => MessageUtil.warning("后续任务状态未确认，请刷新订单。"))
            }
            return true
        } catch {
            // 网络异常时不能假定请求未到达. 关闭本次提交流程并由父组件重新查询订单.
            formRefund.value.captcha = ""
            MessageUtil.warning("退款结果未确认，请核对订单，勿重复提交。", 6000)
            return true
        } finally {
            isRefundBtnLoading.value = false
        }
    }

    return {
        isCaptchaBtnDisabled,
        isRefundBtnLoading,
        captchaBtnText,
        sendCaptcha,
        runRefund,
    }
}
