<!--
 * FilePath    : blog-client\src\components\common\pay-video\index.vue
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2025 by jiaopengzi, All Rights Reserved.
 * Description : 付费视频, 目录与集数栏共享进度并支持取消待切集请求
-->

<template>
    <div class="pay-video-container" v-if="hasVideo">
        <div class="pay-video-player video-player-box">
            <VideoPlayer :player-state="state" :episodes="episodes" @change-episode="changeEpisode">
                <template #toc>
                    <VideoTocTreeDisplay
                        v-if="isShowToc && state.isShowToc"
                        :tree-list="localTreeList"
                        :current-node-key="currentTreeId"
                        :is-paid="localIsPaid"
                        @close="manager.setIsShowToc(false)"
                        @video-select="handleSelect"
                        @reselect="cancelSelection"
                    />
                </template>
            </VideoPlayer>
        </div>
        <div class="pay-video-episode" v-if="isShowEpisode">
            <VideoEpisode
                :is-paid="localIsPaid"
                :episode-list="toc!"
                :current-video-order="currentVideoOrder"
                @video-select="handleSelect"
                @reselect="cancelSelection"
            />
        </div>
    </div>
</template>
<script lang="ts" setup>
import { ref, watch } from "vue"

import type { PostVideoTocTree } from "@/api/post/common"
import VideoPlayer from "@/components/player"

import VideoEpisode from "../video-episode"
import VideoTocTreeDisplay from "../video-toc-tree-display"
import { usePayVideo } from "./hooks"
import type { PayVideoProps } from "./types.ts"

defineOptions({ name: "PayVideo" })

const { postId, isAdminVideo = false, toc, isPaid } = defineProps<PayVideoProps>()
const localPostId = ref<string>(postId)
const localIsAdminVideo = ref<boolean>(isAdminVideo)
const localTreeList = ref<PostVideoTocTree[]>(toc || [])
const localIsPaid = ref<boolean>(isPaid)

const {
    isShowEpisode,
    isShowToc,
    hasVideo,
    manager,
    state,
    episodes,
    changeEpisode,
    switchVideoProgress,
    cancelSelection,
    currentVideoOrder,
    currentTreeId,
    fetchData,
    setCurrentVideoProgress,
} = usePayVideo(localTreeList, localPostId, localIsAdminVideo)

const hasInitializedVideoData = ref(false)

// 监听 props 变化
watch(
    () => isAdminVideo,
    (newVal) => {
        localIsAdminVideo.value = newVal
    },
    { immediate: true },
)

watch(
    [() => postId, () => toc],
    async ([newPostId, newToc], [oldPostId, oldToc]) => {
        localPostId.value = newPostId
        localTreeList.value = newToc || []

        const isFirstSync = !hasInitializedVideoData.value
        hasInitializedVideoData.value = true
        const isTocChanged = newToc !== oldToc

        // 首次挂载和目录树变化时统一走完整初始化, 避免 onMounted 与 toc watch 重复取数.
        if (isFirstSync || isTocChanged) {
            await fetchData()
            return
        }

        // 仅文章 ID 变化且目录树未变化时, 只同步当前文章的观看进度, 避免重复请求 is-free.
        if (newPostId !== oldPostId && localTreeList.value.length > 0) {
            await setCurrentVideoProgress(newPostId)
        }
    },
    {
        immediate: true,
    },
)

watch(
    () => isPaid,
    (newVal) => {
        localIsPaid.value = newVal
    },
    { immediate: true },
)

// 目录和下方集数仍保留手选后暂停的行为, 只有播放器可以请求连续播放.
const handleSelect = (val: PostVideoTocTree) => {
    if (val.is_chapter || !val.file_id_hash) return
    void switchVideoProgress(val)
    manager.setIsShowToc(false)
}
</script>
<style scoped lang="scss">
.pay-video-container {
    width: 100%;
    height: 100%;
    background-color: var(--jpz-bg-color);
    padding: 8px;
    box-sizing: border-box;

    .pay-video-player,
    .pay-video-episode {
        display: flex;
        width: 100%;
        justify-content: center;
        align-items: center;
    }

    .pay-video-episode {
        padding: 16px;
        box-sizing: border-box;
    }

    .pay-video-player {
        position: relative;
        width: 100%;
    }
}
</style>
