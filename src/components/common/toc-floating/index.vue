<!--
 * FilePath    : blog-client\src\components\common\toc-floating\index.vue
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2026 by jiaopengzi, All Rights Reserved.
 * Description : 文章与沉浸阅读的浮动目录, 标题栏收起操作与折叠偏好
-->

<template>
    <Teleport :to="topicTarget || 'body'" :disabled="!docked">
        <div
            class="toc-floating"
            :class="{ 'toc-floating--immersive': immersive, 'toc-floating--docked': docked }"
            @keydown.esc="!isCollapsed && toggleCollapsed()"
        >
            <Toc
                v-if="!isCollapsed"
                class="toc-floating-panel"
                :headings="tocHtml"
                :heading-show-current-index="tocHeadingShowCurrentIndex"
                @heading-clicked="tocHeadingClicked"
            >
                <template #action>
                    <button
                        ref="closeRef"
                        class="toc-floating-close"
                        type="button"
                        aria-label="收起目录"
                        aria-expanded="true"
                        title="收起目录"
                        @click="toggleCollapsed"
                    >
                        <Close aria-hidden="true" />
                    </button>
                </template>
            </Toc>
            <button
                v-else
                ref="triggerRef"
                class="toc-floating-trigger"
                type="button"
                aria-label="展开目录"
                aria-expanded="false"
                :aria-description="currentHeadingText"
                :title="currentHeadingText"
                @click="toggleCollapsed"
            >
                <ListIcon aria-hidden="true" />
                <span class="toc-floating-current">{{ currentHeadingText }}</span>
                <ArrowDown aria-hidden="true" />
            </button>
        </div>
    </Teleport>
</template>

<script lang="ts" setup>
import { ArrowDown, Close, List as ListIcon } from "@element-plus/icons-vue"
import { useMediaQuery } from "@vueuse/core"
import { storeToRefs } from "pinia"
import { computed, inject, nextTick, ref, useTemplateRef } from "vue"

import Toc from "@/components/editor/components/toc"
import { useTocNavigation } from "@/components/hooks/useTocNavigation"
import { TOPIC_TOC_TARGET } from "@/components/layout/aside/post-topic-nav/types"
import { LocalStorageKey } from "@/stores/local"
import { useStatusStore } from "@/stores/status"

defineOptions({ name: "TocFloating" })

// immersive: 是否沉浸阅读模式 — 决定落位 (普通详情避开 fixed header; 沉浸层已覆盖 header 可贴近视口顶)
const { immersive = false } = defineProps<{ immersive?: boolean }>()

// 居中正文 1186px, 右侧留白不足以放下 304px 面板和间隔时, 与专题上下排列.
// 只移动当前实例, 折叠偏好和高亮在调整窗口及沉浸切换时继续保留.
const topicTarget = inject(TOPIC_TOC_TARGET, null)
const compact = useMediaQuery("(max-width: 1870px)")
const docked = computed(() => !immersive && compact.value && !!topicTarget?.value)

const statusStore = useStatusStore()
const { tocHtml, tocHeadingShowCurrentIndex } = storeToRefs(statusStore)

// 目录点击导航: 与侧栏目录共用 (锚点写入 store + URL hash 更新 + 平滑滚动)
const { tocHeadingClicked } = useTocNavigation()

// 折叠态为默认 (沉浸阅读以专注为目的, 目录按需展开); 偏好经 localStorage 记忆,
// 组件随沉浸模式进出卸载/重挂载, 状态经存储延续 (仅客户端挂载, 无 SSR 差异)
const isCollapsed = ref(readCollapsedPreference())
const closeRef = useTemplateRef("closeRef")
const triggerRef = useTemplateRef("triggerRef")

/**
 * readCollapsedPreference 读取浮动目录折叠偏好.
 * @returns true 表示折叠 (默认), false 表示展开; 存储不可用或未记录时回退折叠态.
 */
function readCollapsedPreference(): boolean {
    if (typeof localStorage === "undefined") return true
    return localStorage.getItem(LocalStorageKey.TocFloatingCollapsed) !== "false"
}

/**
 * toggleCollapsed 切换折叠/展开并持久化偏好.
 * @returns 无返回值.
 */
function toggleCollapsed(): void {
    isCollapsed.value = !isCollapsed.value
    // 展开/收起会销毁原按钮, 将键盘焦点交给新按钮, 避免 Tab 跳回页首.
    void nextTick(() => (isCollapsed.value ? triggerRef : closeRef).value?.focus({ preventScroll: true }))
    try {
        localStorage.setItem(LocalStorageKey.TocFloatingCollapsed, String(isCollapsed.value))
    } catch {
        // 隐私模式等场景写入失败仅影响跨会话记忆, 不影响本次交互
    }
}

// 当前章节名: 折叠态按钮展示, 索引越界或无数据时回退"目录"
const currentHeadingText = computed(() => {
    const heading = tocHtml.value[tocHeadingShowCurrentIndex.value]
    return heading ? heading.text.trim() || "未命名标题" : "目录"
})
</script>

<style scoped lang="scss">
@use "@/assets/scss/directory" as directory;

.toc-floating {
    position: fixed;
    // 260925-05: 与侧栏顶部等高, 高于沉浸层 (1000), 低于回顶 (1002) 与弹窗.
    top: calc(#{pc.$height-header} + #{pc.$height-breadcrumb});
    right: 24px;
    z-index: 1001;
    --toc-width: 304px;

    &.toc-floating--docked {
        position: static;
        margin-bottom: 12px;
        --toc-width: 100%;
        --toc-limit: clamp(120px, calc((100dvh - #{pc.$height-header} - 80px) * 0.45), 430px);

        .toc-floating-trigger {
            width: 100%;
        }
    }

    &.toc-floating--immersive {
        top: 24px;
        --toc-limit: calc(100dvh - 120px);
    }
}

.toc-floating .toc-floating-panel {
    @include directory.frame;
    width: var(--toc-width);
    height: auto;
    // 260925-05: 常规阅读预留页脚和 UP, 极矮视口至少保留可操作的目录高度.
    max-height: var(--toc-limit, max(160px, calc(100dvh - #{pc.$height-header} - #{pc.$height-breadcrumb} - #{pc.$height-footer} - 16px)));
}

.toc-floating-close {
    @include directory.action;

    svg {
        width: 1em;
        height: 1em;
    }
}

.toc-floating-trigger {
    @include directory.surface;
    @include directory.frame;
    @include directory.interactive;
    flex-direction: row;
    align-items: center;
    gap: 10px;
    max-width: var(--toc-width);
    height: 40px;
    padding: 0 13px;
    font: inherit;
    font-size: 14px;
    color: var(--directory-ink);

    svg {
        width: 18px;
        height: 18px;
        flex: none;

        &:last-child {
            margin-left: auto;
            width: 12px;
            height: 12px;
        }
    }
}

.toc-floating-current {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
</style>
