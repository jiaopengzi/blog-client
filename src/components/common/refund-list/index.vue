<!--
 * FilePath    : blog-client\src\components\common\refund-list\index.vue
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2025 by jiaopengzi, All Rights Reserved.
 * Description : 显示每笔退款状态与已结算金额
-->

<template>
    <div class="refund-details">
        <h4 class="title">退款</h4>
        <el-table :data="items" style="width: 100%" border stripe max-height="420" row-class-name="refund-details-row">
            <el-table-column prop="refund_transaction_id" label="退款交易ID" />
            <el-table-column prop="reason" label="退款原因" />
            <el-table-column prop="status" label="状态">
                <template #default="{ row }">{{ refundLabel(row.status) }}</template>
            </el-table-column>
            <el-table-column prop="refund_amount" label="申请金额" align="center">
                <template #default="{ row }">{{ fenToYuan(row.refund_amount, true) }}</template>
            </el-table-column>
        </el-table>
        <p class="amount-info">
            支付总金额：<span class="amount">{{ fenToYuan(totalPaidAmount, true) }}</span>，已退款金额：<span class="refund">{{
                fenToYuan(summary.refunded, true)
            }}</span>。
            <template v-if="summary.pending">退款状态待确认，请稍后刷新，勿重复提交。</template>
            <template v-else-if="summary.available === 0">已全部退款。</template>
            <template v-else>剩余可退款金额：<span class="final-amount">{{ fenToYuan(summary.available, true) }}</span>。</template>
        </p>
    </div>
</template>

<script lang="ts" setup>
import { computed } from "vue"

import type { RefundRes } from "@/api/order/common"
import { RefundStatusDisplay } from "@/api/pay/common"
import { fenToYuan } from "@/utils/amount"

import { summarizeRefunds } from "./summary"

defineOptions({ name: "RefundList" })

const {
    totalPaidAmount,
    items,
    expectedCount = 0,
} = defineProps<{
    totalPaidAmount: number // 订单总金额
    items: RefundRes[]
    expectedCount?: number
}>()

const summary = computed(() => summarizeRefunds(totalPaidAmount, items, expectedCount))
const refundLabel = (status: RefundRes["status"]) => RefundStatusDisplay[status] ?? "状态待确认"
</script>

<style lang="scss" scoped>
h4 {
    font-size: 16px;
    font-weight: 600;
    margin-bottom: 10px;
}

.title {
    color: var(--jpz-text-color-primary);
}

.refund-details {
    margin-bottom: 20px;
}

:deep(.el-table .el-table__cell) {
    vertical-align: top;
}

.amount-info {
    font-size: 14px;
    color: var(--jpz-text-color-secondary);
    line-height: 1.5;
    margin-top: 10px;

    .amount,
    .refund,
    .final-amount {
        margin: 0 5px;
        font-weight: 700;
    }
}

@include respond-to("phone") {
    :deep(.refund-details-row) {
        font-size: 13px;
    }
}
</style>
