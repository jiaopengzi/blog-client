<!--
 * FilePath    : blog-client\src\components\player\components\panel\index.vue
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2026 by jiaopengzi, All Rights Reserved.
 * Description : 播放器面板, 统一主题色、圆角、标题、滚动区域和小屏安全边距
-->

<template>
    <section class="player-panel" role="group" :aria-label="title">
        <div class="panel-heading">
            <span class="panel-title">{{ title }}</span>
            <slot name="summary" />
            <button type="button" class="panel-close" :aria-label="'关闭' + title" @click="emit('close')">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">
                    <path d="m6 6 12 12M18 6 6 18" />
                </svg>
            </button>
        </div>
        <slot />
    </section>
</template>

<script setup lang="ts">
defineOptions({ name: "PlayerPanel" })

defineProps<{ title: string }>()
const emit = defineEmits<{ close: [] }>()
</script>

<style scoped lang="scss">
.player-panel {
    --panel-pad: 16px;
    --panel-inset: clamp(8px, 2.5cqh, 16px);
    --panel-muted: #d1d6e0;
    --panel-rule: var(--player-border);
    --panel-selected: var(--player-accent, #bdc8f5);
    display: flex;
    flex-direction: column;
    min-width: 0;
    box-sizing: border-box;
    border: 1px solid var(--player-border);
    border-radius: var(--player-radius);
    color: #f5f6f9;
    background: var(--player-surface);
    backdrop-filter: blur(20px);
    box-shadow: 0 10px 34px #0004;
    overflow: hidden;
    color-scheme: dark;
    font:
        400 14px/1.45 "roboto",
        "PingFang SC",
        "Microsoft YaHei",
        Arial,
        sans-serif;
    text-align: left;
    letter-spacing: normal;
    -webkit-tap-highlight-color: transparent;
    :deep(button) {
        box-sizing: border-box;
        margin: 0;
        padding: 0;
        border: 0;
        background: none;
        font: inherit;
        color: inherit;
        cursor: pointer;
        touch-action: manipulation;
        &:focus-visible {
            outline: 2px solid var(--panel-selected);
            outline-offset: -2px;
        }
    }
    :deep(.panel-scroll) {
        min-height: 0;
        overflow: auto;
        overscroll-behavior: contain;
        scrollbar-width: thin;
        scrollbar-color: #ffffff52 transparent;
    }
}
.panel-heading {
    display: flex;
    align-items: center;
    gap: 10px;
    flex: none;
    margin-inline: var(--panel-pad);
    min-height: 48px;
    border-bottom: 1px solid var(--panel-rule);
}
.panel-title {
    font-size: 16px;
    font-weight: 600;
    line-height: 1.3;
}
.player-panel .panel-close {
    display: grid;
    place-items: center;
    margin-left: auto;
    margin-right: -8px;
    width: 34px;
    height: 34px;
    border-radius: var(--player-radius);
    color: var(--panel-muted);
    svg {
        width: 19px;
        height: 19px;
    }
    &:hover {
        color: white;
        background: var(--player-highlight);
    }
}
@container (height < 310px) or (width < 400px) {
    .player-panel {
        --panel-pad: 12px;
        --panel-inset: 5px;
    }
    .panel-heading {
        min-height: 36px;
    }
    .panel-title {
        font-size: 14px;
    }
}
</style>
