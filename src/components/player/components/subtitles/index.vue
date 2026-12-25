<!--
 * FilePath    : blog-client\src\components\player\components\subtitles\index.vue
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2026 by jiaopengzi, All Rights Reserved.
 * Description : 使用播放器统一圆角的字幕展示层, 根据容器和控制栏调整多行排版
-->

<template>
    <div
        v-if="lines.length || failed"
        class="custom-subtitles"
        :class="{ 'at-top': position === 'top', 'with-controls': controlsVisible }"
        :style="{ '--cue-scale': scale }"
    >
        <span v-if="failed" class="custom-subtitle-cue" role="status">字幕加载失败，请重新选择字幕</span>
        <span v-for="line in lines" :key="line.key" class="custom-subtitle-cue" :lang="line.language" dir="auto" :style="line.style">
            <SubtitleText :content="line.content" />
        </span>
    </div>
</template>

<script setup lang="ts">
import { h, type VNodeChild } from "vue"

import type { SubtitleLine, SubtitlePart } from "./types"

defineOptions({ name: "VideoSubtitles" })

defineProps<{
    lines: readonly SubtitleLine[]
    failed: boolean
    controlsVisible: boolean
    scale: number
    position: "bottom" | "top"
}>()

// 白名单在渲染处生效, 更换上游数据源也不能带入任意元素或属性. 文本始终交给 Vue 转义.
const renderPart = (part: SubtitlePart): VNodeChild => {
    if (typeof part === "string") return part
    const children = part.children.map(renderPart)
    return ["b", "i", "u", "ruby", "rt"].includes(part.tag) ? h(part.tag, children) : children
}
const SubtitleText = ({ content }: { content: SubtitlePart[] }) => content.map(renderPart)
</script>

<style scoped lang="scss">
.custom-subtitles {
    --cue-gap: clamp(8px, 5cqh, 44px);
    --cue-bottom: var(--cue-gap);
    --cue-base-size: 16px;
    --cue-size: calc(var(--cue-base-size) * var(--cue-scale));
    position: absolute;
    inset: 0;
    z-index: 2;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    justify-content: flex-end;
    align-items: center;
    gap: 0.18em;
    padding-block: var(--cue-gap);
    pointer-events: none;
    overflow: hidden;
    user-select: none;
    font-family: "SmileySans", "Microsoft YaHei", Arial, sans-serif;
    font-size: var(--cue-size);
    font-weight: 500;
    line-height: 1.4;
    text-align: center;
    color: #fff;

    &.at-top {
        justify-content: flex-start;
    }

    &.with-controls {
        --cue-bottom: var(--controls-height, 64px);
        padding-bottom: max(var(--cue-gap), calc(var(--cue-bottom) + 0.25em));
    }
}

.custom-subtitle-cue {
    flex: none;
    box-sizing: border-box;
    max-inline-size: 92%;
    padding: 0.12em 0.5em;
    border-radius: var(--player-radius);
    background: rgb(5 9 16 / 75%);
    text-shadow: 0 1px 2px #000;
    white-space: pre-line;
    overflow-wrap: anywhere;
    text-wrap: balance;

    // 页面的 reset.css 会清除浏览器默认的粗体和斜体样式.
    :deep(b) {
        font-weight: 700;
    }
    :deep(i) {
        font-style: italic;
    }
    :deep(u) {
        text-decoration: underline;
    }
}

// 沿用旧版按视频宽度划分的标准字号, 在播放器容器内独立响应尺寸变化和用户倍率.
@container (width > 600px) {
    .custom-subtitles {
        --cue-base-size: 24px;
    }
}
@container (width > 1200px) {
    .custom-subtitles {
        --cue-base-size: 60px;
    }
}

// 矮屏或宽屏的 60px 档同时出现多句长字幕时, 为五行文字和内边距预留约 7em.
// 按控制栏是否出现计算可用高度, 只有多句同时出现才限制字号.
@container (height <= 320px) or ((width > 1200px) and (height <= 700px)) {
    .custom-subtitles {
        gap: 0.1em;
        line-height: 1.25;

        &:has(.custom-subtitle-cue + .custom-subtitle-cue) {
            font-size: min(var(--cue-size), max(12px, calc((100cqh - var(--cue-bottom) - var(--cue-gap)) / 7)));
        }

        .custom-subtitle-cue {
            max-inline-size: 96%;
            padding: 0.05em 0.3em;
        }
    }
}
</style>
