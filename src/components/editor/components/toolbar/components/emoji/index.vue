<!--
 * FilePath    : blog-client\src\components\editor\components\toolbar\components\emoji\index.vue
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2025 by jiaopengzi, All Rights Reserved.
 * Description : 编辑器工具栏的原生表情选择器
-->

<template>
    <!-- emoji 表情 -->
    <el-popover
        placement="bottom"
        width="310"
        trigger="hover"
        popper-class="popper-class"
        popper-style="background-color: transparent; border: none; box-shadow: none;"
        :show-arrow="false"
        :offset="0"
    >
        <template #reference>
            <j-icon :name="icon" custom-class="iconfont" />
        </template>

        <EmojiPicker set="native" @select="onSelectEmoji" />
    </el-popover>
</template>

<script lang="ts" setup>
import EmojiPicker, { type EmojiExt } from "vue3-emoji-picker"

import type { IconKeys } from "@/components/common/icons"

defineOptions({ name: "BarEmoji" })

const { icon } = defineProps<{
    icon: IconKeys // 图标名称
}>()

const emit = defineEmits<{
    (e: "emoji-picker-selected", emoji: EmojiExt): void
}>()

// emoji 选择
const onSelectEmoji = (emoji: EmojiExt) => {
    emit("emoji-picker-selected", emoji)
}
</script>

<style scoped lang="scss">
.iconfont {
    width: 28px;
    height: 28px;
    font-size: 20px;
    fill: var(--jpz-text-color-primary);
    transition: fill 0.3s ease;
    border-radius: 4px;
}

.iconfont:hover {
    background-color: var(--jpz-text-color-secondary);
}

.popper-class {
    background: transparent;
    border: none;
    box-shadow: none;
}
</style>
