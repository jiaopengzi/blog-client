/**
 * FilePath    : blog-client\src\components\common\refund-list\summary.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2026 by jiaopengzi, All Rights Reserved.
 * Description : 按渠道终态统计退款, 在途退款暂停再次提交
 */

import type { RefundRes } from "@/api/order/common"
import { RefundStatus } from "@/api/pay/common"

/**
 * 汇总已退金额, 未知状态按在途处理, 防止重复退款.
 * @param paid - 实付金额, 单位为分.
 * @param items - 当前订单的退款明细.
 * @param expectedCount - 本次提交后的最少退款行数, 避免使用尚未同步的订单快照再次退款.
 * @returns 已成功退款的分值、在途标志和允许提交的可退分值.
 */
export function summarizeRefunds(
    paid: number,
    items: (Pick<RefundRes, "status" | "refund_amount"> & Partial<Pick<RefundRes, "refund_transaction_id">>)[],
    expectedCount = 0,
) {
    let refunded = 0
    let pending = items.length < expectedCount
    for (const item of items) {
        if (item.status === RefundStatus.Success) refunded += Number(item.refund_amount)
        else if (item.status !== RefundStatus.Closed && (item.status !== RefundStatus.Failed || item.refund_transaction_id)) {
            // 微信异常退款可能标记为 failed, 已有渠道退款号时仍需等待渠道核对.
            pending = true
        }
    }
    return { refunded, pending, available: pending ? 0 : Math.max(0, paid - refunded) }
}
