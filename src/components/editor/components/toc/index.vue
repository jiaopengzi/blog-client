<!--
 * FilePath    : blog-client\src\components\editor\components\toc\index.vue
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2025 by jiaopengzi, All Rights Reserved.
 * Description : 文章与编辑器共用的分级标题目录, 仅在列表内跟随当前节
-->

<template>
    <nav class="toc-nav" aria-label="标题目录">
        <div class="toc-head">
            <ListIcon aria-hidden="true" />
            <h2 class="toc-title">目录</h2>
            <span v-if="headings.length" class="toc-count">{{ headings.length }} 节</span>
            <slot name="action" />
        </div>
        <ul v-if="headings.length" ref="listRef" class="toc-list">
            <!-- 260917-01: data-index 取代 id, 正文粘贴含 #toc-N 的内容时不再产生重复 id. -->
            <li v-for="(heading, index) in headings" :key="index">
                <button
                    type="button"
                    class="toc-item"
                    :class="[`h-level-${heading.level}`, { 'toc-root': heading.level === baseLevel, 'toc-active': index === activeIndex }]"
                    :style="{ '--depth': heading.level - baseLevel }"
                    :data-index="index"
                    :aria-current="index === activeIndex ? 'location' : undefined"
                    @click="emitHeadingClicked(index)"
                >
                    <span class="toc-label" :title="heading.text">{{ heading.text.trim() || "未命名标题" }}</span>
                </button>
            </li>
        </ul>
        <p v-else class="toc-empty">添加 Markdown 标题后，这里会显示目录。</p>
    </nav>
</template>

<script lang="ts" setup>
import { List as ListIcon } from "@element-plus/icons-vue"
import { useResizeObserver } from "@vueuse/core"
import { computed, ref, useTemplateRef, watch } from "vue"

import { revealListItem } from "@/utils/scrollTo"

import type { TocProps } from "./types"

defineOptions({ name: "EditorToc" })

const { headings, headingShowCurrentIndex } = defineProps<TocProps>()
const emit = defineEmits<{
    (e: "heading-clicked", index: number): void
}>()

const listRef = useTemplateRef("listRef")
const activeIndex = ref(-1)
// 文章常从 h2 开始, 不为缺失的上级标题占用左侧空间.
const baseLevel = computed(() => headings.reduce((level, heading) => Math.min(level, heading.level), 6))

const revealCurrent = () => revealListItem(listRef.value, ".toc-active")

function emitHeadingClicked(index: number): void {
    activeIndex.value = index
    emit("heading-clicked", index)
}

// 260917-01: 浮动目录可能在正文滚动后才挂载, 首帧就应显示当前位置.
// 点击先本地高亮, 正文回写或编辑后以新快照校准. 不按标题文本匹配, 允许重名.
watch(
    [() => headings, () => headingShowCurrentIndex],
    ([items, index]) => {
        activeIndex.value = items[index] ? index : -1
    },
    { immediate: true },
)
watch([listRef, activeIndex, () => headings], revealCurrent, { flush: "post" })
// 拖动分隔条或从隐藏恢复时, 即使索引不变, 前面的标题换行也会改变当前行的位置.
useResizeObserver(listRef, revealCurrent)
</script>

<style scoped lang="scss">
@use "@/assets/scss/directory" as directory;

.toc-nav {
    @include directory.surface;
    container-type: inline-size;
    height: 100%;
}

.toc-head {
    @include directory.header;
}

.toc-list {
    --step: 15px;
    --axis: 14px;
    padding: 10px;
    margin: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    list-style: none;

    li {
        position: relative;

        // 每段只连到相邻标题首行的圆点, 多行标题的续行始终与文字对齐.
        &::before {
            content: "";
            position: absolute;
            top: 0;
            bottom: 0;
            left: var(--axis);
            width: 1px;
            background: var(--jpz-border-color);
        }

        &:first-child::before {
            top: 18px;
        }

        &:last-child::before {
            bottom: auto;
            height: 18px;
        }

        &:only-child::before {
            display: none;
        }
    }
}

.toc-item {
    @include directory.row;
    @include directory.interactive;
    display: block;
    position: relative;
    padding-left: calc(var(--axis) + 14px + var(--depth) * var(--step));

    &.toc-root::before,
    &.toc-active::before {
        content: "";
        position: absolute;
        top: 18px;
        left: calc(var(--axis) + 0.5px);
        transform: translate(-50%, -50%);
        width: 5px;
        height: 5px;
        background: var(--jpz-border-color-hover);
        border-radius: 50%;
    }

    &.toc-root {
        color: var(--jpz-text-color-primary);
        font-weight: 500;
    }

    &:not(.toc-root) {
        font-size: 13px;
    }

    &.toc-active {
        @include directory.selected;

        &::before {
            width: 8px;
            height: 8px;
            background: var(--jpz-color-primary);
            box-shadow: 0 0 0 4px color-mix(in srgb, var(--jpz-color-primary) 13%, transparent);
        }
    }
}

.toc-label {
    @include directory.label;
}

.toc-empty {
    margin: 0;
    padding: 20px 16px;
    font-size: 13px;
    line-height: 1.7;
    text-align: center;
}

// 三栏拖窄后优先保留文字宽度, 不依赖整个浏览器的断点.
@container (width < 245px) {
    .toc-list {
        --step: 8px;
        --axis: 10px;
        padding: 6px;
    }

    .toc-item {
        padding-right: 5px;
    }
}

@container (width < 175px) {
    .toc-head {
        padding: 8px 10px;
        gap: 5px;
    }

    .toc-count {
        display: none;
    }

    .toc-list {
        --step: 5px;
    }
}
</style>
