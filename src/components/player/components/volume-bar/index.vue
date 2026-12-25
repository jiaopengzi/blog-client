<!--
 * FilePath    : blog-client\src\components\player\components\volume-bar\index.vue
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2025 by jiaopengzi, All Rights Reserved.
 * Description : 主题色横向音量控制, 同步静音与快捷键调整
-->

<template>
    <input
        class="volume-bar"
        aria-label="音量"
        type="range"
        min="0"
        max="100"
        :value="volume"
        :aria-valuetext="`${volume}%`"
        :title="`音量 ${volume}%`"
        :style="{ '--volume': `${volume}%` }"
        @input="updateVolume"
        @pointerdown="beginDrag"
        @pointerup="finishDrag"
        @pointercancel="finishDrag"
        @lostpointercapture="finishDrag"
    />
</template>

<script lang="ts" setup>
import { onBeforeUnmount } from "vue"

defineOptions({ name: "VideoVolumeBar" })

const { volume } = defineProps<{
    volume: number // 0-100
}>()

const emit = defineEmits<{
    (e: "update-volume", value: number): void
    (e: "is-dragging", status: boolean): void
}>()

// 由浏览器处理指针位置与键盘增减, 从共享音量直接渲染, 防止快捷键或静音后仍显示旧值.
const updateVolume = (event: Event) => {
    emit("update-volume", (event.currentTarget as HTMLInputElement).valueAsNumber)
}

let dragId: number | null = null
const beginDrag = (event: PointerEvent) => {
    if (!event.isPrimary || event.button !== 0 || dragId !== null) return
    const input = event.currentTarget as HTMLInputElement
    input.setPointerCapture(event.pointerId)
    dragId = event.pointerId
    emit("is-dragging", true)
}

const finishDrag = (event?: PointerEvent) => {
    if (dragId === null || (event && dragId !== event.pointerId)) return
    dragId = null
    emit("is-dragging", false)
}

onBeforeUnmount(() => finishDrag())
</script>

<style lang="scss" scoped>
@mixin volume-thumb {
    appearance: none;
    width: 10px;
    height: 10px;
    border: none;
    border-radius: 50%;
    background: #fff;
    box-shadow: 0 1px 4px #0006;
}

.volume-bar {
    appearance: none;
    height: 36px;
    margin: 0;
    padding: 0;
    border: none;
    border-radius: 4px;
    cursor: pointer;
    touch-action: none;
    background: linear-gradient(to right, var(--player-accent) var(--volume), #ffffff55 var(--volume)) center / 100% 3px no-repeat;

    &:focus-visible {
        outline: 2px solid white;
        outline-offset: 2px;
    }

    &::-webkit-slider-thumb {
        @include volume-thumb;
    }

    &::-moz-range-thumb {
        @include volume-thumb;
    }
}
</style>
