<!--
 * FilePath    : blog-client\src\components\common\video-episode\index.vue
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2025 by jiaopengzi, All Rights Reserved.
 * Description : 显示集号与权限标记, 再次点击当前集撤销等待中的切集
-->

<template>
    <div class="episode-list">
        <div
            v-for="{ order, node } in episodes"
            :key="order"
            :class="[effectivePaid ? 'episode-item-paid' : 'episode-item', { 'episode-item-active': order === currentVideoOrder }]"
            :aria-current="order === currentVideoOrder ? 'true' : undefined"
            @click="handleSelect(node)"
        >
            <JIcon v-if="!effectivePaid && !node.is_free" :name="IconKeys.Lock" custom-class="icon-lock" class="icon" />
            <JIcon v-else :name="IconKeys.Play" custom-class="icon-unlock" class="icon" />
            <span class="episode-index">{{ String(order).padStart(digits, "0") }}</span>
            <EpisodeActiveAnimation v-if="order === currentVideoOrder" aria-hidden="true" />
        </div>
    </div>
</template>
<script lang="ts" setup>
import { computed } from "vue"

import type { PostVideoTocTree } from "@/api/post/common"
import JIcon, { IconKeys } from "@/components/common/icons"

import { indexVideoTree } from "../video-toc-tree-base/catalog"
import EpisodeActiveAnimation from "./active-animation.vue"
import type { VideoEpisodeProps } from "./types.ts"

defineOptions({ name: "VideoEpisode" })

const { isPaid, episodeList, currentVideoOrder = 1 } = defineProps<VideoEpisodeProps>()

const emit = defineEmits<{
    (event: "video-select", val: PostVideoTocTree): void
    (event: "reselect"): void
}>()

const episodes = computed(() => {
    const { videoOrders, mapByOrder } = indexVideoTree(episodeList)
    return videoOrders.map((order) => ({ order, node: mapByOrder[order] }))
})
const digits = computed(() => String(episodes.value.length).length)

// 仅判断实际可播放的视频, 全部免费与已付费一样不显示图标.
const effectivePaid = computed(() => isPaid || (episodes.value.length > 0 && episodes.value.every(({ node }) => node.is_free)))

// 请求进度期间父级仍在播放上一集. 等待父级确认集号, 避免重复文件或过期请求导致高亮错位.
const handleSelect = (node: PostVideoTocTree) => {
    if (node.video_order !== currentVideoOrder) emit("video-select", node)
    else emit("reselect")
}
</script>
<style scoped lang="scss">
.episode-list {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
}

// 公共样式
%common-episode-item {
    position: relative;
    align-items: center;
    border: 1px solid var(--jpz-border-color);
    border-radius: 8px;
    cursor: pointer;
    transition: all 0.3s;
    min-width: 20px;
    height: 32px;

    &:hover {
        border-color: var(--jpz-border-color-hover);
        box-shadow: var(--jpz-box-shadow-light);
    }

    .episode-index {
        font-size: 16px;
        color: var(--jpz-text-color-secondary);
        text-align: center;
        width: 100%;
    }
}

.episode-item {
    @extend %common-episode-item;
    padding: 10px 12px 0 12px;

    .icon {
        position: absolute;
        top: 3px;
        left: 2px;
    }

    .icon-lock {
        fill: #c1401f;
        font-size: 12px;
    }

    .icon-unlock {
        fill: #188838;
        font-size: 12px;
    }
}

.episode-item-paid {
    @extend %common-episode-item;
    padding: 6px 12px 2px 12px;

    display: flex;
    justify-content: center;
    align-items: center;

    .icon {
        display: none;
    }
}

.episode-item-active {
    background-color: var(--jpz-bg-color-page);
    border-color: var(--jpz-color-primary);

    .episode-index {
        color: var(--jpz-color-primary);
        font-weight: 600;
        transition: color 0.3s ease;
    }

    // 整体容器的过渡效果
    transition: all 0.3s ease;
}

.active-animation {
    position: absolute;
    top: 3px;
    right: 2px;
    color: var(--jpz-text-color-secondary);
}
</style>
