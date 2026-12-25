<!--
 * FilePath    : blog-client\src\components\player\components\setting\radio-group\index.vue
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2025 by jiaopengzi, All Rights Reserved.
 * Description : 播放器主题分段选项与多轨列表, 支持异步更新和键盘切换
-->

<template>
    <div class="radio-group" :class="[layout, { 'single-column': singleColumn }]">
        <span class="group-title">{{ title }}</span>
        <div class="options" role="radiogroup" :aria-label="title">
            <button
                v-for="(opt, idx) in options"
                :key="String(opt.value)"
                type="button"
                role="radio"
                :aria-checked="idx === selectedIndex"
                :aria-label="layout === 'rates' ? opt.label + ' 倍速' : undefined"
                :tabindex="idx === Math.max(selectedIndex, 0) ? 0 : -1"
                @click="select(opt)"
                @keydown="onKeydown($event, idx)"
            >
                <span dir="auto">{{ opt.label }}</span>
                <svg
                    v-if="layout === 'list' && idx === selectedIndex"
                    viewBox="0 0 16 16"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.7"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    aria-hidden="true"
                >
                    <path d="m3 8 3 3 7-7" />
                </svg>
            </button>
        </div>
    </div>
</template>

<script setup lang="ts" generic="T">
import { computed } from "vue"

import type { RadioGroupProps, RadioOption } from "./types"

defineOptions({ name: "RadioGroup" })

const { title, options, modelValue, layout = "row" } = defineProps<RadioGroupProps<T>>()
const emit = defineEmits<{
    (event: "update:modelValue", value: T): void
    (event: "change", value: T): void
}>()

// 字幕和清晰度异步填充, 选项列表或播放状态任一变化都要重新匹配.
const selectedIndex = computed(() => options.findIndex((opt) => opt.value === modelValue))
// 导入字幕的文件名可能远长于语言名, 此时改用整行展示, 方向键随实际列数移动.
const singleColumn = computed(() => layout === "list" && options.some(({ label }) => (label?.length ?? 0) > 32))

const select = (opt: RadioOption<T>) => {
    emit("update:modelValue", opt.value)
    emit("change", opt.value)
}

const onKeydown = (event: KeyboardEvent, index: number) => {
    const step = layout === "list" && !singleColumn.value ? 2 : 1
    const offset = { ArrowRight: 1, ArrowDown: step, ArrowLeft: -1, ArrowUp: -step }[event.key]
    if (!offset) return
    event.preventDefault()
    event.stopPropagation()
    const next = (index + offset + options.length) % options.length
    select(options[next])
    // 同组仅当前选项可 Tab 聚焦, 方向键同时移动焦点. 空格和回车交给原生按钮.
    const group = (event.currentTarget as HTMLElement).parentElement
    group?.querySelectorAll("button")[next]?.focus()
}
</script>

<style scoped lang="scss">
.radio-group {
    display: grid;
    grid-template-columns: 3em minmax(0, 1fr);
    align-items: center;
    gap: 12px;
}
.group-title {
    font-size: 14px;
    color: #e3e6ec;
}
.options {
    display: grid;
    grid-auto-flow: column;
    grid-auto-columns: minmax(0, 1fr);
    gap: 2px;
    border-radius: var(--player-radius);
    padding: 3px;
    background: #ffffff12;
    button {
        min-width: 0;
        min-height: 32px;
        padding: 3px;
        font-size: 13px;
        line-height: 1.3;
        color: var(--panel-muted);
        border-radius: var(--player-radius);
        overflow-wrap: anywhere;
        font-variant-numeric: tabular-nums;
        &:hover {
            background: #ffffff12;
            color: #fff;
        }
        &[aria-checked="true"] {
            background: var(--panel-selected);
            color: #161a23;
            font-weight: 600;
            &:focus-visible {
                outline-color: #11182a;
            }
        }
    }
}
.rates .options button {
    padding-inline: 0;
    white-space: nowrap;
}

.list {
    grid-template-columns: minmax(0, 1fr);
    gap: 6px;
    &.single-column .options {
        grid-template-columns: minmax(0, 1fr);
    }
    .options {
        grid-auto-flow: row;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        padding: 0;
        background: transparent;
        gap: 4px;
        button {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 4px;
            min-height: 36px;
            text-align: left;
            padding-inline: 10px;
            background: #ffffff0a;
            &:last-child:nth-child(odd) {
                grid-column: 1 / -1;
            }
            &:hover {
                background: #ffffff14;
            }
            &[aria-checked="true"] {
                color: var(--panel-selected);
                background: var(--player-highlight);
                outline-color: var(--panel-selected);
            }
            svg {
                width: 16px;
                flex: none;
            }
        }
    }
}
@media (pointer: coarse) {
    .options button {
        min-height: 38px;
    }
}
@container (height < 270px) or (width < 390px) {
    .radio-group {
        gap: 6px;
    }
    .group-title {
        font-size: 13px;
    }
    .options {
        padding: 2px;
        button {
            min-height: clamp(26px, 15cqh, 36px);
            font-size: 12px;
        }
    }
}
@container (width < 335px) {
    .rates {
        grid-template-columns: minmax(0, 1fr);
    }
}
</style>
