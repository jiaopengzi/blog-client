<!--
 * FilePath    : blog-client\src\components\player\index.vue
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2025 by jiaopengzi, All Rights Reserved.
 * Description : 视频播放器, 协调媒体、字幕、账号切换与合集连播
-->

<template>
    <div
        ref="videoContainerRef"
        class="video-container"
        :class="{ 'web-full-screen': state.isWebFullScreen, 'native-full-screen': state.isFullScreen }"
        :style="videoContainerWH"
        tabindex="0"
        role="region"
        aria-label="视频播放器"
        @pointermove="onPointer"
        @pointerdown="onPointer"
        @pointerleave="onLeave"
        @focusin="onFocus"
        @focusout="onFocusOut"
    >
        <VideoWatermark :text-watermark="state.textWatermark" :logo-watermark="state.logoWatermark">
            <video
                class="my-video"
                ref="videoRef"
                :key="sourceKey"
                :src="directSrc"
                :poster="state.poster || undefined"
                preload="metadata"
                playsinline
                webkit-playsinline
                x5-video-player-type="h5"
                x5-video-player-fullscreen="true"
            >
                您的浏览器不支持 video 标签。请使用最新版本的 Chrome 浏览器观看视频。
            </video>
            <button
                type="button"
                class="player-surface"
                :class="{ idle: controlsHidden }"
                tabindex="-1"
                :aria-label="showPlay ? '播放视频' : '暂停视频'"
                @pointerdown="revealOnly = $event.pointerType === 'touch' && controlsHidden"
                @click="handleSurface"
                @dblclick="handleDblclick"
            >
                <span v-if="state.playStatus === PlayStatus.BUFFERING" class="spinner" role="status" aria-label="正在缓冲"></span>
                <span
                    v-else-if="showPlay && !panel && !state.isShowToc && subtitleLines.length < 2 && !state.showError && !mediaError"
                    class="play-button-page"
                >
                    <svg
                        v-if="state.playStatus === PlayStatus.ENDED"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="2"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        aria-hidden="true"
                    >
                        <path d="M4 10a8 8 0 1 1 1 7M4 4v6h6" />
                    </svg>
                    <JIcon v-else :name="IconKeys.Play" />
                </span>
            </button>

            <VideoSubtitles
                :class="{ 'beside-toc': state.isShowToc }"
                :lines="subtitleLines"
                :failed="subtitleFailed"
                :controls-visible="!controlsHidden"
                :scale="subtitleScale"
                :position="subtitlePosition"
            />

            <div ref="controlsContainerRef" class="controls-container" :class="{ hidden: controlsHidden }">
                <Controls
                    v-model:panel="panel"
                    v-model:scale="subtitleScale"
                    v-model:position="subtitlePosition"
                    v-model:volume-dragging="volumeDragging"
                    v-model:auto-next="autoNext"
                    :navigation="navigation"
                    @change-episode="changeEpisode"
                    :manager="manager"
                    :can-pip="canPip"
                />
            </div>
            <div v-if="state.showError || mediaError" class="show-error">
                <div class="show-error-text" role="alert">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">
                        <circle cx="12" cy="12" r="9" />
                        <path d="M12 11v5m0-9v.25" />
                    </svg>
                    <span>{{ state.showError ? state.errMsg : mediaError }}</span>
                </div>
            </div>
            <slot name="toc"></slot>
        </VideoWatermark>
    </div>
</template>

<script setup lang="ts">
import { onClickOutside, useEventListener } from "@vueuse/core"
import { computed, onBeforeUnmount, ref, useTemplateRef, watch } from "vue"

import JIcon, { IconKeys } from "@/components/common/icons"
import { useUserStore } from "@/stores/user"

import Controls from "./components/controls"
import VideoSubtitles from "./components/subtitles"
import VideoWatermark from "./components/watermark"
import { useFullscreen } from "./hooks/fullScreen"
import { useHls } from "./hooks/hls"
import { useMouse } from "./hooks/mouse"
import { useProgress } from "./hooks/progress"
import { useSubtitles } from "./hooks/subtitles"
import { PlayerStateManager } from "./state"
import { type EpisodeNavigation, MediaTypes, type PlayerState, PlayStatus } from "./types"
import { getVideoQualityLabel } from "./utils"

defineOptions({ name: "VideoPlayer" })

const { playerState, episodes } = defineProps<{ playerState: PlayerState; episodes?: EpisodeNavigation }>()
const emit = defineEmits<{
    "change-episode": [direction: -1 | 1, play: boolean, getPlaybackIntent?: () => "play" | "pause" | "cancel"]
}>()
const manager = new PlayerStateManager(playerState)
const state = manager.getState()
const userAgent = typeof navigator === "undefined" ? "" : navigator.userAgent
manager.setIsMobile(/mobile|Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(userAgent))
manager.setIsIphone(/iPhone/i.test(userAgent))

const videoContainerRef = useTemplateRef("videoContainerRef")
const videoRef = useTemplateRef("videoRef")
const { lines: subtitleLines, failed: subtitleFailed } = useSubtitles(videoRef, state)
const controlsContainerRef = useTemplateRef("controlsContainerRef")
const panel = ref<"playback" | "subtitles" | null>(null)
const subtitleScale = ref(1)
const subtitlePosition = ref<"bottom" | "top">("bottom")
const volumeDragging = ref(false)
const mediaError = ref("")
const showPlay = computed(() => !manager.isPlaying && !manager.isBuffering)
// 合集顺序和权限由上层维护. 连播只对本次观看生效, 换文章时恢复默认.
const autoNext = ref(false)
const navigation = computed(() => {
    if (!episodes || episodes.total < 2) return undefined
    const { index, total, pending } = episodes
    const ready = !pending && index >= 0 && index < total
    return { previous: ready && index > 0, next: ready && index < total - 1 }
})
watch([() => state.postId, () => !!navigation.value], () => {
    autoNext.value = false
})
// 父组件读取下一集断点期间仍可操作当前视频. 同步记录撤销, 避免开关关闭又打开后旧请求重新生效.
let pendingPlayback: { automatic: boolean } | undefined
watch(
    [() => state.playStatus, () => state.playProgress.isDragging, () => state.isUserInput, autoNext],
    ([status, dragging, seeking, enabled], [previous]) => {
        if (!pendingPlayback) return
        const replay = previous === PlayStatus.ENDED && status !== PlayStatus.ENDED
        if (status === PlayStatus.PAUSED || status === PlayStatus.STOPPED || replay || dragging || seeking || (pendingPlayback.automatic && !enabled)) {
            pendingPlayback = undefined
        }
    },
    { flush: "sync" },
)
const changeEpisode = (direction: -1 | 1, automatic = false) => {
    if (!(direction === 1 ? navigation.value?.next : navigation.value?.previous)) return
    panel.value = null
    const play = !state.showError && !mediaError.value && (!showPlay.value || state.playStatus === PlayStatus.ENDED)
    if (!play) {
        emit("change-episode", direction, false)
        return
    }
    const source = videoRef.value
    const request = { automatic }
    pendingPlayback = request
    emit("change-episode", direction, true, () => {
        if (!source || source !== videoRef.value) return "cancel"
        // 用户手选时仍切到目标集并保持暂停. 自动连播被打断时保留当前集.
        if (request !== pendingPlayback || state.showError || mediaError.value) return automatic ? "cancel" : "pause"
        return "play"
    })
}
const videoContainerWH = computed(() => ({
    "--video-container-width": state.size.width + "px",
    "--video-aspect": state.size.width + " / " + state.size.height,
}))
const closePanels = () => {
    panel.value = null
    if (state.isShowToc) manager.setIsShowToc(false)
}
const { controlsHidden, onPointer, onLeave, onFocus, onFocusOut, reveal } = useMouse(videoContainerRef, controlsContainerRef, manager, volumeDragging, {
    open: computed(() => !!panel.value || state.isShowToc),
    close: closePanels,
})
useFullscreen(videoContainerRef, videoRef, manager)
onClickOutside(videoContainerRef, closePanels)
let revealOnly = false

const handleSurface = () => {
    // 触屏首次点击唤出已隐藏的控件, 关闭设置面板也不应改变播放状态.
    if (panel.value || revealOnly) {
        panel.value = null
        revealOnly = false
        reveal()
        return
    }
    manager.togglePlayPause()
}

const handleDblclick = () => {
    if (state.isWebFullScreen) manager.toggleWebFullScreen()
    else if (state.isPictureInPicture) manager.togglePictureInPicture()
    else manager.toggleFullScreen()
}

const canPip = computed(() => !!videoRef.value?.requestPictureInPicture && !!document.pictureInPictureEnabled)
watch(
    () => state.isPictureInPicture,
    async (active) => {
        const video = videoRef.value
        if (!video) return
        try {
            if (active && canPip.value && document.pictureInPictureElement !== video) await video.requestPictureInPicture()
            else if (!active && document.pictureInPictureElement === video) await document.exitPictureInPicture()
        } catch {
            // 权限或元数据未就绪时请求可能失败, 以实际窗口为准恢复字幕层.
        } finally {
            if (video === videoRef.value) state.isPictureInPicture = document.pictureInPictureElement === video
        }
    },
)

const { queueSeekTime, syncPendingSeekTime, updateStateByVideo } = useProgress(videoRef, manager, state)
const updateDuration = () => {
    const duration = videoRef.value?.duration
    if (duration && Number.isFinite(duration)) manager.setDuration(duration)
}
const handleTimeupdate = () => {
    if (!state.isUserInput && !state.playProgress.isDragging && videoRef.value) manager.setCurrentTime(videoRef.value.currentTime)
}

const handleProgressBuffered = () => {
    const video = videoRef.value
    if (!video) return
    // 跳转后可能存在不连续的已缓冲片段, 只显示当前所在片段的终点.
    for (let i = 0; i < video.buffered.length; i++) {
        if (video.buffered.start(i) <= video.currentTime && video.currentTime <= video.buffered.end(i)) {
            manager.setBuffered(video.buffered.end(i))
            return
        }
    }
    manager.setBuffered(0)
}

watch(
    [() => state.isUserInput, () => state.playProgress.currentTime],
    ([isUserInput, time]) => {
        if (!isUserInput) return
        if (state.playStatus === PlayStatus.ENDED && time < state.playProgress.duration) manager.pause()
        queueSeekTime(time)
        if (syncPendingSeekTime()) handleProgressBuffered()
    },
    { flush: "post" },
)

const handleWaiting = () => {
    // waiting 表示正在等待分片, 此时调用 pause 会中断自动续播.
    if (manager.isPlaying && !videoRef.value?.paused) manager.buffering()
}
const handlePause = () => {
    if (videoRef.value?.paused && !videoRef.value.ended && !showPlay.value) manager.pause()
}
const handleMediaError = () => {
    // HLS 的登录, 付费和恢复提示由自定义 loader 负责.
    if (state.mediaType === MediaTypes.HLS || !directSrc.value) return
    mediaError.value = "视频加载失败，请检查视频地址或格式。"
    manager.pause()
}

// 切集时先解绑旧 video, 再让新节点接管事件. 已排队的旧 playing/ended/error
// 不能反向更新新一集的状态, 旧节点退出画中画时也不能清空新节点的字幕.
useEventListener(videoRef, "timeupdate", handleTimeupdate)
useEventListener(videoRef, "loadedmetadata", updateStateByVideo)
useEventListener(videoRef, "durationchange", updateDuration)
useEventListener(videoRef, "progress", handleProgressBuffered)
useEventListener(videoRef, "ended", () => {
    if (state.playStatus === PlayStatus.ENDED) return
    manager.end()
    // 拖动只在松手时提交跳转. 期间原进度自然抵达片尾也要保留当前视频.
    if (state.playProgress.isDragging || state.isUserInput) return
    if (autoNext.value && !state.isLoop && !state.showError && !mediaError.value) changeEpisode(1, true)
})
useEventListener(videoRef, "playing", () => {
    if (!videoRef.value?.paused) manager.play()
})
useEventListener(videoRef, "pause", handlePause)
useEventListener(videoRef, "waiting", handleWaiting)
useEventListener(videoRef, "canplay", syncPendingSeekTime)
useEventListener(videoRef, "error", handleMediaError)
useEventListener(videoRef, "enterpictureinpicture", () => {
    state.isPictureInPicture = true
})
useEventListener(videoRef, "leavepictureinpicture", () => {
    state.isPictureInPicture = false
})

const syncPlayback = async () => {
    const video = videoRef.value
    // 连播遇到登录或付费限制时停止, 禁止在已销毁的 HLS 源上继续等待播放.
    if (state.showError && !showPlay.value) {
        manager.pause()
        return
    }
    if (!video || manager.isBuffering) return
    if (!manager.isPlaying) {
        if (!video.paused) video.pause()
        return
    }
    if (!video.paused) return
    try {
        await video.play()
    } catch (error) {
        // 快速暂停或切源会取消前一个 play 请求, 旧 Promise 不得覆盖新视频的状态.
        if (video !== videoRef.value || !video.paused || !manager.isPlaying) return
        manager.pause()
        if ((error as Error).name === "NotSupportedError") handleMediaError()
    }
}
watch([() => state.playStatus, () => state.showError], syncPlayback, { flush: "post" })
watch(
    () => state.volume.volume,
    (volume) => {
        if (videoRef.value) videoRef.value.volume = volume / 100
    },
)
watch(
    () => state.volume.muted,
    (muted) => {
        if (videoRef.value) videoRef.value.muted = muted
    },
)
watch(
    () => state.playbackRate,
    (rate) => {
        if (videoRef.value) videoRef.value.playbackRate = rate
    },
)
watch(
    () => state.isLoop,
    (loop) => {
        if (videoRef.value) videoRef.value.loop = loop
    },
)

const { hls, destroyHls, loadHls } = useHls(videoRef, manager, state)
watch(
    () => state.playLevel.level,
    (level) => {
        const instance = hls.value
        if (!instance) return
        const index = instance.levels.findIndex((item) => getVideoQualityLabel(item.height) === level)
        if (index !== -1 && index !== instance.currentLevel) instance.currentLevel = index
    },
)

// 切集可能只更新 videoID 而保留上一集的 src. HLS 只允许从自定义 loader 加载.
const directSrc = computed(() => (state.mediaType === MediaTypes.HLS ? undefined : state.src || undefined))
// 内嵌播放器没有合集父组件. 换号或登出也要释放原有媒体和字幕, 令牌续期不换源.
const userStore = useUserStore()
const viewer = computed(() => (userStore.isLogin ? userStore.getUserID : null))
const sourceKey = computed(() =>
    JSON.stringify([state.postId, state.videoID, state.mediaType, directSrc.value, state.videoID ? viewer.value : null, state.isAdmin]),
)
watch(
    viewer,
    () => {
        if (!state.videoID) return
        manager.pause()
        manager.setShowError(false)
        manager.setErrMsg("")
    },
    { flush: "sync" },
)
watch(
    videoRef,
    (video, oldVideo) => {
        if (!video) return
        if (oldVideo && !oldVideo.paused) oldVideo.pause()
        destroyHls()
        panel.value = null
        mediaError.value = ""
        state.isPictureInPicture = false
        manager.setBuffered(0)
        manager.setDuration(0)
        manager.setPlayLevelAllLevels({})
        if (oldVideo && !state.isUserInput) manager.setCurrentTime(0)
        queueSeekTime(state.playProgress.currentTime)
        if (state.videoID || state.localVideoSubtitlesURLs.length) {
            manager.clearLocalVideoSubtitlesURLs()
            manager.setSubtitles({ selectedSubtitlesLanguage: "disabled" })
            manager.setSubtitlesByVideoHashIdAuto()
        }
        if (state.videoID && state.mediaType === MediaTypes.HLS) loadHls()
        if (manager.isPlaying) void syncPlayback()
    },
    { flush: "post" },
)

onBeforeUnmount(() => {
    if (videoRef.value && !videoRef.value.paused) videoRef.value.pause()
    manager.clearLocalVideoSubtitlesURLs()
    destroyHls()
})
</script>

<style lang="scss" scoped>
@use "./style.module.scss";
</style>
