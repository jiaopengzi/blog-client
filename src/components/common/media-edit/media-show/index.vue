<!--
 * FilePath    : blog-client\src\components\common\media-edit\media-show\index.vue
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2025 by jiaopengzi, All Rights Reserved.
 * Description : 媒体编辑预览, 按实际播放源隔离视频进度和错误提示
-->

<template>
    <!-- 参考: https://github.com/element-plus/element-plus/blob/dev/packages/components/image/src/image.vue -->
    <el-image-viewer v-if="isShowElImageViewer" @close="closeElImageViewer" :url-list="imgUrls" />
    <div class="show">
        <div class="not-video" @click="handleDelegateClick">
            <img class="view-img" v-if="data.img?.url && !isVideoFile" :src="data.img.url" />
            <j-icon custom-class="view-icon" v-else-if="data.img?.iconKeyName && !isVideoFile" :name="data.img?.iconKeyName" />
        </div>
        <VideoPlayer v-if="isVideoFile" :player-state="playerState" />
    </div>
</template>

<script lang="ts" setup>
import { computed, ref, watch } from "vue"

import { useVideoWatermark } from "@/components/hooks/useVideoWatermark"
import VideoPlayer from "@/components/player"
import { MediaTypes, type PlayerState, PlayerStateManager } from "@/components/player"
import { isVideo } from "@/utils/isVideo"

import type { MediaShowProps } from "./types"

defineOptions({ name: "EditMedia" })

const { hashId, data, updateSubtitlesTimestamp } = defineProps<{
    hashId: string
    data: MediaShowProps // 编辑媒体数据
    updateSubtitlesTimestamp: number // 更新字幕时间戳
}>()

const playerStateManager = new PlayerStateManager()

// 设置播放器状态
playerStateManager.setShortcutKey(false) // 禁用快捷键
playerStateManager.setIsAdmin(true) // 管理员模式
useVideoWatermark(playerStateManager) // 使用视频水印 hooks

let playerState: PlayerState = playerStateManager.getState()

// 是否是视频文件, 需随 data.file_type 响应式更新, 否则切换媒体时无法从视频切回图片显示
const isVideoFile = computed(() => isVideo(data.file_type))

// 视频宽度
const videoWidth = ref(480)

// 编辑弹窗连续切换视频时 isVideoFile 恒为 true. HLS 由 hashId 加载, 直链地址变化也需换源.
const mediaType = computed(() => (data.is_generate_hls ? MediaTypes.HLS : MediaTypes.MP4))
const directSrc = computed(() => (data.is_generate_hls ? "" : data.file_url))
watch(
    [isVideoFile, () => hashId, mediaType, directSrc],
    ([video, id, type, src]) => {
        if (!video) return
        // 中途切到图片会卸载播放器, 但此处仍持有上个视频的状态. 只清除已换源的错误.
        const hasSource = playerState.videoID || playerState.src
        if (hasSource && (playerState.videoID !== id || playerState.mediaType !== type || playerState.src !== src)) {
            playerStateManager.setShowError(false)
            playerStateManager.setErrMsg("")
        }
        // 新媒体不继承上一条视频的播放中状态与播放位置.
        playerStateManager.stop()
        playerStateManager.setCurrentTime(0)
        playerStateManager.setSize(videoWidth.value, (videoWidth.value * 9) / 16)
        playerStateManager.setVideoID(id)
        playerStateManager.setMediaType(type)
        playerStateManager.setSrc(src)
        playerState = playerStateManager.getState()
    },
    { immediate: true },
)

// 监听字幕更新
watch(
    () => updateSubtitlesTimestamp,
    () => {
        if (isVideoFile.value) {
            playerStateManager.setSubtitlesByVideoHashIdAuto() // 更新字幕
            playerState = playerStateManager.getState()
        }
    },
)

// 图片预览
const isShowElImageViewer = ref(false)
const imgUrls = ref<string[]>([])

const closeElImageViewer = () => {
    isShowElImageViewer.value = false
    document.body.style.overflow = "auto"
}

// 点击事件委托, 图片预览
const handleDelegateClick = (event: MouseEvent) => {
    const target = event.target as HTMLElement
    if (target.tagName.toLowerCase() === "img" && "src" in target) {
        const imgElement = target as HTMLImageElement // 断言 img 元素
        isShowElImageViewer.value = true // 显示图片预览
        imgUrls.value = [imgElement.src] // 图片地址
        document.body.style.overflow = "hidden" // 隐藏滚动条
    }
}
</script>

<style lang="scss" scoped>
.show {
    display: flex;
    justify-content: center;
    align-items: center;

    .not-video {
        cursor: pointer;

        .view-img {
            width: 100%;
            height: 100%;
            object-fit: contain;
        }

        .view-icon {
            font-size: 15em;
            fill: var(--jpz-color-primary);
        }
    }
}
</style>
