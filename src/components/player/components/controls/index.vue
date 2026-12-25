<!--
 * FilePath    : blog-client\src\components\player\components\controls\index.vue
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2025 by jiaopengzi, All Rights Reserved.
 * Description : 响应式播放控制栏, 管理合集切集、面板开关与自动收起时的焦点
-->

<template>
    <div ref="controls" class="controls" role="group" aria-label="播放控制" @keydown.esc="closeOnEscape">
        <ProgressBar :play-progress="state.playProgress" @seek="seekVideo" @is-dragging="manager.setIsDragging($event)" />
        <div class="toolbar" :class="{ 'has-episodes': navigation }">
            <button v-if="navigation" type="button" aria-label="上一集" title="上一集" :disabled="!navigation.previous" @click="emit('change-episode', -1)">
                <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M5 5h2.4v14H5zm14 0L8 12l11 7z" />
                </svg>
            </button>
            <button type="button" class="play-pause" :aria-label="playLabel" :title="playLabel + ' (空格)'" @click="manager.togglePlayPause()">
                <JIcon :name="playing ? IconKeys.Pause : IconKeys.Play" />
            </button>
            <button v-if="navigation" type="button" aria-label="下一集" title="下一集" :disabled="!navigation.next" @click="emit('change-episode', 1)">
                <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M19 5h-2.4v14H19zM5 5l11 7-11 7z" />
                </svg>
            </button>
            <button type="button" class="mute" :aria-label="muteLabel" :title="muteLabel + ' (M)'" @click="manager.toggleMute()">
                <JIcon :name="state.volume.muted ? IconKeys.Mute : IconKeys.Unmute" />
            </button>
            <VolumeBar class="volume" :volume="state.volume.volume" @update-volume="manager.setVolume($event)" @is-dragging="volumeDragging = $event" />
            <span class="time-display" :class="{ long: state.playProgress.duration >= 3600 }">
                {{ formatTime(state.playProgress.currentTime) }}<span class="duration"> / {{ formatTime(state.playProgress.duration) }}</span>
            </span>
            <button
                v-if="state.hasToc"
                ref="tocButton"
                type="button"
                aria-label="视频目录"
                title="视频目录"
                :aria-expanded="state.isShowToc"
                @click="toggleToc"
            >
                <JIcon :name="IconKeys.Toc" />
            </button>
            <button
                v-if="hasSubtitles"
                type="button"
                class="captions"
                :class="{ enabled: captionsEnabled }"
                aria-label="字幕设置"
                :aria-expanded="panel === 'subtitles'"
                :title="captionsEnabled ? '字幕已开启，点击调整' : '字幕设置'"
                @click="togglePanel('subtitles', $event)"
            >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">
                    <rect x="1.75" y="4.5" width="20.5" height="15" rx="3" />
                    <path d="M10.2 10a2.6 3.1 0 1 0 0 4m8-4a2.6 3.1 0 1 0 0 4" />
                </svg>
            </button>
            <button
                type="button"
                class="settings"
                aria-label="播放设置"
                :aria-expanded="panel === 'playback'"
                title="播放速度、清晰度与播放模式"
                @click="togglePanel('playback', $event)"
            >
                <span class="rate" v-if="state.playbackRate !== 1">{{ state.playbackRate }}×</span>
                <JIcon :name="IconKeys.Setting" />
            </button>
            <button
                v-if="canPip"
                type="button"
                class="pip"
                aria-label="画中画"
                :aria-pressed="state.isPictureInPicture"
                title="画中画 (P)"
                @click="manager.togglePictureInPicture()"
            >
                <JIcon :name="IconKeys.PictureInPicture" />
            </button>
            <button
                type="button"
                class="web-fullscreen"
                aria-label="网页全屏"
                :aria-pressed="state.isWebFullScreen"
                title="网页全屏 (W)"
                @click="manager.toggleWebFullScreen()"
            >
                <JIcon :name="IconKeys.WebFullscreen" />
            </button>
            <button type="button" class="fullscreen" :aria-label="fullscreenLabel" :title="fullscreenLabel + ' (F)'" @click="toggleFullscreen">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">
                    <path v-if="state.isFullScreen || state.isWebFullScreen" d="M3 8h5V3m8 0v5h5m0 8h-5v5m-8 0v-5H3" />
                    <path v-else d="M3 8V3h5m8 0h5v5m0 8v5h-5m-8 0H3v-5" />
                </svg>
            </button>
        </div>

        <VideoSetting
            v-if="panel"
            :key="panel"
            :panel="panel"
            v-model:scale="scale"
            v-model:position="position"
            v-model:auto-next="autoNext"
            :has-episodes="!!navigation"
            :subtitles="state.subtitles"
            :play-level="state.playLevel"
            :playback-rate="state.playbackRate"
            :is-loop="state.isLoop"
            @close="closePanel"
            @selected-subtitles-language="manager.setSelectedSubtitlesLanguage($event)"
            @get-is-loop="(loop) => loop !== state.isLoop && manager.toggleLoop()"
            @get-play-level="manager.setSelectedPlayLevel($event)"
            @get-playback-rate="manager.setPlaybackRate($event)"
        />
    </div>
</template>

<script setup lang="ts">
import { computed, nextTick, useTemplateRef, watch } from "vue"

import JIcon, { IconKeys } from "@/components/common/icons"
import { formatDurationTime } from "@/utils/dateTime"

import type { PlayerStateManager } from "../../state"
import { PlayStatus } from "../../types"
import ProgressBar from "../progress-bar"
import VideoSetting from "../setting"
import VolumeBar from "../volume-bar"

defineOptions({ name: "VideoControls" })

type Panel = "playback" | "subtitles"
const { manager, canPip, navigation } = defineProps<{
    manager: PlayerStateManager
    canPip: boolean
    navigation?: { previous: boolean; next: boolean }
}>()
const emit = defineEmits<{ "change-episode": [direction: -1 | 1] }>()
const autoNext = defineModel<boolean>("autoNext", { required: true })
const panel = defineModel<Panel | null>("panel", { required: true })
const scale = defineModel<number>("scale", { required: true })
const position = defineModel<"top" | "bottom">("position", { required: true })
const volumeDragging = defineModel<boolean>("volumeDragging", { required: true })

// 复用父组件与付费目录共享的响应式状态, 无需对每次 timeupdate 进行深度监听和回传.
const state = manager.getState()
const controls = useTemplateRef("controls")
const tocButton = useTemplateRef("tocButton")
const playing = computed(() => state.playStatus === PlayStatus.PLAYING || state.playStatus === PlayStatus.BUFFERING)
const playLabel = computed(() => (playing.value ? "暂停" : state.playStatus === PlayStatus.ENDED ? "重新播放" : "播放"))
const muteLabel = computed(() => (state.volume.muted ? "取消静音" : "静音"))
const fullscreenLabel = computed(() => (state.isFullScreen || state.isWebFullScreen ? "退出全屏" : "全屏"))
const hasSubtitles = computed(() => Object.values(state.subtitles.availableSubtitles ?? {}).some((item) => item?.src))
const captionsEnabled = computed(() => !!state.subtitles.selectedSubtitlesLanguage && state.subtitles.selectedSubtitlesLanguage !== "disabled")
const formatTime = (value: number) => formatDurationTime(Number.isFinite(value) && value >= 0 ? value : 0)

const seekVideo = (currentTime: number) => {
    manager.setUserInput(true)
    manager.setCurrentTime(currentTime)
}

const toggleFullscreen = () => {
    if (state.isWebFullScreen) manager.toggleWebFullScreen()
    else manager.toggleFullScreen()
}

let trigger: HTMLButtonElement | null = null
const toggleToc = () => {
    panel.value = null
    manager.toggleIsShowToc()
}

watch(
    () => state.isShowToc,
    (open) => {
        // 目录卸载前归还焦点. 点击播放器外部时不要抢回来.
        if (!open && controls.value?.closest(".video-container")?.querySelector(".video-toc")?.contains(document.activeElement)) {
            tocButton.value?.focus({ preventScroll: true })
        }
    },
    { flush: "sync" },
)

const togglePanel = async (name: Panel, event: MouseEvent) => {
    if (state.isShowToc) manager.setIsShowToc(false)
    trigger = event.currentTarget as HTMLButtonElement
    panel.value = panel.value === name ? null : name
    // 键盘打开时将焦点送入设置面板, 鼠标和触摸保持原来的视口位置.
    if (event.detail === 0) {
        await nextTick()
        controls.value?.querySelector<HTMLButtonElement>('[role="radio"][tabindex="0"]')?.focus({ preventScroll: true })
    }
}

const closePanel = () => {
    panel.value = null
    trigger?.focus({ preventScroll: true })
}

// 键盘操作过程中面板超时收起, 焦点回到原按钮. 指针操作和焦点已移出时不抢焦点.
watch(panel, (current) => {
    if (!current && controls.value?.querySelector(".video-settings :focus-visible")) trigger?.focus({ preventScroll: true })
})

const closeOnEscape = (event: KeyboardEvent) => {
    if (!panel.value) return
    event.stopPropagation()
    event.preventDefault()
    closePanel()
}

watch(hasSubtitles, (available) => {
    if (!available && panel.value === "subtitles") panel.value = null
})
</script>

<style scoped lang="scss">
.controls {
    position: relative;
    box-sizing: border-box;
    padding: 0 var(--player-gutter);
    color: #fff;
    font:
        500 14px/1 system-ui,
        sans-serif;
    user-select: none;
}

.toolbar {
    display: flex;
    align-items: center;
    height: 42px;
    margin: 0 -9px;
    gap: 2px;
    button {
        position: relative;
        display: inline-flex;
        justify-content: center;
        align-items: center;
        flex: none;
        box-sizing: border-box;
        min-width: 40px;
        height: 40px;
        margin: 0;
        padding: 0 9px;
        border: none;
        border-radius: var(--player-radius);
        background: transparent;
        color: #fff;
        fill: currentColor;
        font-size: 19px;
        cursor: pointer;
        transition: background-color 0.15s;
        touch-action: manipulation;
        &:disabled {
            opacity: 0.4;
            cursor: default;
        }
        &:enabled:hover,
        &[aria-expanded="true"] {
            background-color: var(--player-highlight);
        }
        &:enabled:active {
            background-color: #ffffff38;
        }
        &:focus-visible {
            outline: 2px solid #fff;
            outline-offset: -2px;
        }
        &[aria-expanded="true"],
        &[aria-pressed="true"],
        &.enabled {
            color: var(--player-accent);
        }
        svg {
            width: 22px;
            height: 22px;
        }
    }

    .rate {
        font:
            600 13px/1 system-ui,
            sans-serif;
        margin-right: 7px;
    }

    .volume {
        width: 72px;
        margin: 0 8px 0 1px;
    }

    .time-display {
        flex: 1;
        min-width: 0;
        overflow: hidden;
        white-space: nowrap;
        font:
            500 13px/1.4 "JBMonoWOFF2",
            ui-monospace,
            monospace;
        font-variant-numeric: tabular-nums;
        margin: 0 6px;
        letter-spacing: -0.025em;
        text-shadow: 0 1px 3px #0009;
        .duration {
            color: #ffffffbf;
        }
    }
}

@container (width < 740px) {
    .toolbar.has-episodes .rate {
        display: none;
    }
    .toolbar.has-episodes .volume {
        width: 56px;
    }
}

@container (width < 660px) {
    .toolbar {
        .volume,
        .web-fullscreen,
        .rate {
            display: none;
        }
    }
}

// 小平板同时显示切集按钮和画中画时, 小时级视频只保留当前时间.
@container (width < 550px) {
    .toolbar.has-episodes .long .duration {
        display: none;
    }
}

@container (width < 500px) {
    .toolbar {
        gap: 0;
        height: 40px;
        .pip {
            display: none;
        }
        .time-display {
            font-size: 12px;
            margin: 0 3px;
        }
        &.has-episodes button {
            min-width: clamp(28px, 9cqw, 40px);
            padding: 0 3px;
        }
    }
}

@container (width < 410px) {
    .toolbar.has-episodes .duration {
        display: none;
    }
}

@container (width < 380px) {
    .toolbar .long .duration {
        display: none;
    }
}

@container (width < 350px) {
    .toolbar .mute {
        display: none;
    }
}

@container (width < 340px) {
    .toolbar .duration {
        display: none;
    }
}

@container (width < 290px) {
    .toolbar.has-episodes button {
        min-width: clamp(24px, 10cqw, 27px);
        padding-inline: 1px;
        font-size: 17px;
        svg {
            width: 19px;
            height: 19px;
        }
    }
}
</style>
