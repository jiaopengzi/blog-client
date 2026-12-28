/**
 * FilePath    : blog-client\src\components\common\refund-list\summary.test.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2026 by jiaopengzi, All Rights Reserved.
 * Description : 退款金额、在途额度及历史状态回归
 */
import { describe, expect, it } from "vitest"

import { RefundStatus } from "@/api/pay/common"
import { fenToYuan, yuanToFen } from "@/utils/amount"

import { summarizeRefunds } from "./summary"

describe("退款与分值换算", () => {
    it("仅成功计入已退, 关闭和无渠道编号的失败不占额度", () => {
        const items = [RefundStatus.Success, RefundStatus.Closed, RefundStatus.Failed].map((status) => ({ status, refund_amount: 30 }))
        expect(summarizeRefunds(100, items)).toEqual({ pending: false, refunded: 30, available: 70 })
    })
    it.each([RefundStatus.Pending, RefundStatus.Processing])("在途状态 %s 禁用新退款", (status) => {
        expect(summarizeRefunds(100, [{ status, refund_amount: 30 }])).toEqual({ pending: true, refunded: 0, available: 0 })
    })
    it("有渠道退款号的失败记录在核对前继续阻止重退", () => {
        const abnormal = { status: RefundStatus.Failed, refund_amount: 30, refund_transaction_id: "wx-1" }
        expect(summarizeRefunds(100, [abnormal])).toEqual({ pending: true, refunded: 0, available: 0 })
        expect(summarizeRefunds(100, [{ ...abnormal, status: RefundStatus.Closed }])).toEqual({ pending: false, refunded: 0, available: 100 })
    })
    it("回查仍是旧快照时暂停退款, 补齐部分退款后恢复剩余额度", () => {
        const item = { status: RefundStatus.Success, refund_amount: 30 }
        expect(summarizeRefunds(100, [item], 2)).toEqual({ pending: true, refunded: 30, available: 0 })
        expect(summarizeRefunds(100, [item, item], 2)).toEqual({ pending: false, refunded: 60, available: 40 })
    })
    it("元分换算从 1 分至 200 元不丢失金额", () => {
        for (let i = 1; i <= 20000; i++) {
            if (yuanToFen(fenToYuan(i), true) !== String(i)) throw new Error(String(i))
        }
        expect(yuanToFen(0.29, true)).toBe("29")
    })
})
