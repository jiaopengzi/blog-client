<!--
 * FilePath    : blog-client\src\components\player\components\setting\index.vue
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2025 by jiaopengzi, All Rights Reserved.
 * Description : 字幕与播放选项, 含普通视频模式及合集连播和单集循环的胶囊形开关
-->

<template>
    <PlayerPanel class="video-settings" :title="panel === 'subtitles' ? '字幕设置' : '播放设置'" @close="emit('close')">
        <div class="panel-scroll" ref="body">
            <template v-if="panel === 'subtitles'">
                <RadioGroup
                    title="语言"
                    :layout="manyLanguages ? 'list' : 'row'"
                    :model-value="subtitles.selectedSubtitlesLanguage ?? 'disabled'"
                    :options="subtitlesOptions"
                    @change="emit('selected-subtitles-language', $event)"
                />
                <RadioGroup v-model="scale" title="字号" :options="scaleOptions" />
                <RadioGroup v-model="position" title="位置" :options="positionOptions" />
            </template>
            <template v-else>
                <RadioGroup title="倍速" layout="rates" :model-value="playbackRate" :options="ratesOptions" @change="emit('get-playback-rate', $event)" />
                <RadioGroup
                    v-if="levelOptions.length > 1"
                    title="清晰度"
                    :layout="levelOptions.length > 4 ? 'list' : 'row'"
                    :model-value="playLevel.level"
                    :options="levelOptions"
                    @change="emit('get-play-level', $event)"
                />
                <div v-if="hasEpisodes" class="episode-options" role="group" aria-label="播放模式" aria-description="两项都关闭时仅播放一次">
                    <button type="button" role="switch" :aria-checked="nextEnabled" @click="toggleAutoNext">
                        自动播放下一集
                        <span aria-hidden="true"></span>
                    </button>
                    <button type="button" role="switch" :aria-checked="isLoop" @click="toggleLoop">
                        单集循环
                        <span aria-hidden="true"></span>
                    </button>
                </div>
                <RadioGroup v-else title="模式" :model-value="isLoop" :options="loopOptions" @change="emit('get-is-loop', $event)" />
            </template>
        </div>
    </PlayerPanel>
</template>

<script setup lang="ts">
import { computed, onMounted, useTemplateRef } from "vue"

import { type LanguageKey, PlaybackRate, type PlayLevel, type PlayLevelLabel, type Subtitles } from "../../types"
import PlayerPanel from "../panel"
import RadioGroup, { type RadioOption } from "./radio-group"

defineOptions({ name: "VideoSetting" })

const {
    panel,
    subtitles,
    playLevel,
    playbackRate,
    isLoop,
    hasEpisodes = false,
} = defineProps<{
    panel: "playback" | "subtitles"
    subtitles: Subtitles
    playLevel: PlayLevel
    playbackRate: PlaybackRate
    isLoop: boolean
    hasEpisodes?: boolean
}>()
const autoNext = defineModel<boolean>("autoNext", { default: false })
const scale = defineModel<number>("scale", { required: true })
const position = defineModel<"top" | "bottom">("position", { required: true })

const emit = defineEmits<{
    (e: "close"): void
    (e: "selected-subtitles-language", language: LanguageKey): void
    (e: "get-play-level", level: PlayLevelLabel): void
    (e: "get-playback-rate", playbackRate: PlaybackRate): void
    (e: "get-is-loop", value: boolean): void
}>()

// 单集循环时媒体不会正常触发 ended. 开启一项先关闭另一项, 两项都关即播放一次.
const nextEnabled = computed(() => autoNext.value && !isLoop)
const toggleAutoNext = () => {
    const enabled = !nextEnabled.value
    if (isLoop) emit("get-is-loop", false)
    autoNext.value = enabled
}
const toggleLoop = () => {
    if (autoNext.value) autoNext.value = false
    emit("get-is-loop", !isLoop)
}

// 直接读取共享状态, 避免切集或 HLS 切换清晰度后仍选中上一条视频的值.
const subtitlesOptions = computed<RadioOption<LanguageKey>[]>(() => [
    { label: "关闭", value: "disabled" },
    ...Object.entries(subtitles.availableSubtitles ?? {})
        .filter(([key, item]) => key !== "disabled" && item?.src)
        .map(([key, item]) => ({ label: item.label || key, value: key as LanguageKey })),
])
// 长语言名称和多轨列表共用一个滚动区, 避免内外两层滚动在触屏上相互争抢.
const manyLanguages = computed(() => subtitlesOptions.value.length > 3 || subtitlesOptions.value.some(({ label }) => (label?.length ?? 0) > 8))
const body = useTemplateRef("body")
onMounted(() => {
    const el = body.value
    const current = el?.querySelector<HTMLElement>('[role="radiogroup"] [aria-checked="true"]')
    if (panel === "subtitles" && manyLanguages.value && el && current) {
        const bottom = current.getBoundingClientRect().bottom - el.getBoundingClientRect().bottom
        if (bottom > 0) el.scrollTop = bottom + 8
    }
})
const levelOptions = computed(() => Object.keys(playLevel.allLevels).map((label) => ({ label, value: label as PlayLevelLabel })))
const ratesOptions = Object.values(PlaybackRate)
    .filter((value) => typeof value === "number")
    .map((value) => ({ label: String(value), value }))
const loopOptions = [
    { label: "播放一次", value: false },
    { label: "单集循环", value: true },
]
const scaleOptions = [
    { label: "小", value: 0.8 },
    { label: "标准", value: 1 },
    { label: "大", value: 1.25 },
]
const positionOptions: RadioOption<"top" | "bottom">[] = [
    { label: "底部", value: "bottom" },
    { label: "顶部", value: "top" },
]
</script>

<style scoped lang="scss">
.video-settings {
    position: absolute;
    right: var(--player-gutter);
    bottom: 100%;
    width: min(var(--player-panel-width), 100% - 2 * var(--player-gutter));
    max-height: calc(100cqh - var(--controls-height) - var(--panel-inset));

    .panel-scroll {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        gap: 12px;
        padding: var(--panel-pad);
    }

    .episode-options {
        display: flex;
        flex-wrap: wrap;
        justify-content: space-between;
        column-gap: 12px;

        // 整个文字和开关区域均可点击, 保留原生按钮的 Space 和 Enter 操作.
        button {
            display: flex;
            align-items: center;
            gap: 8px;
            min-height: 38px;
            color: #e3e6ec;
            border-radius: var(--player-radius, 4px);
            &:hover {
                color: #fff;
            }
        }
        span {
            display: flex;
            align-items: center;
            box-sizing: border-box;
            width: 36px;
            height: 20px;
            padding: 3px;
            border-radius: 999px;
            background: #ffffff40;
            color: #fff;
            &::before {
                content: "";
                width: 14px;
                height: 14px;
                background: currentColor;
                border-radius: 50%;
            }
        }
        [aria-checked="true"] span {
            justify-content: flex-end;
            background: var(--panel-selected);
            color: #101420;
        }
    }
}
@media (pointer: coarse) {
    .video-settings .episode-options button {
        min-height: 44px;
    }
}
@container (width < 390px) {
    .video-settings .episode-options {
        column-gap: 8px;
        button {
            gap: 4px;
            font-size: 13px;
        }
        span {
            width: 32px;
        }
    }
}
// 矮屏将设置覆盖到工具栏上方, 优先保留可操作的行高和固定的关闭入口.
@container (height < 270px) {
    .video-settings {
        right: var(--panel-inset);
        bottom: var(--panel-inset);
        width: min(var(--player-panel-width), 100% - 2 * var(--panel-inset));
        max-height: calc(100cqh - 2 * var(--panel-inset) - 3px);
        .panel-scroll {
            gap: 5px;
            padding-block: 5px;
        }
    }
}
</style>
