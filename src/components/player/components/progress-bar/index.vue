<!--
 * FilePath    : blog-client\src\components\player\components\progress-bar\index.vue
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2025 by jiaopengzi, All Rights Reserved.
 * Description : 播放进度条和主题时间提示, 支持键盘与指针预览并在松开后跳转
-->

<template>
    <div class="progress-bar" :class="{ dragging: dragId !== null }">
        <input
            aria-label="播放进度"
            type="range"
            min="0"
            :max="duration"
            step="any"
            :disabled="!duration"
            :value="displayTime"
            :aria-valuetext="`${formatDurationTime(displayTime)}，共 ${formatDurationTime(duration)}`"
            @pointerdown="beginDrag"
            @pointermove="preview"
            @pointerleave="leave"
            @pointerup="finishDrag"
            @pointercancel="cancelDrag"
            @lostpointercapture="cancelDrag"
            @keydown="onKeydown"
            @input="onInput"
        />
        <div class="rail" aria-hidden="true">
            <div class="buffered" :style="{ width: percent(playProgress.buffered) }"></div>
            <div class="played" :style="{ width: percent(displayTime) }"></div>
        </div>
        <span v-if="previewTime !== null" class="time-tip" aria-hidden="true" :style="{ '--anchor': percent(previewTime) }">
            {{ formatDurationTime(previewTime) }}
        </span>
    </div>
</template>

<script lang="ts" setup>
import { computed, onBeforeUnmount, ref, watch } from "vue"

import type { PlayProgress } from "@/components/player/types"
import { formatDurationTime } from "@/utils/dateTime"

defineOptions({ name: "VideoProgressBar" })

const { playProgress } = defineProps<{
    playProgress: PlayProgress
}>()

const emit = defineEmits<{
    (e: "seek", time: number): void
    (e: "is-dragging", status: boolean): void
}>()

const dragId = ref<number | null>(null)
const previewTime = ref<number | null>(null)

// metadata 尚未到达或直播时长为 Infinity 时没有可定位区间, 禁止跳转和百分比除零.
const duration = computed(() => (Number.isFinite(playProgress.duration) && playProgress.duration > 0 ? playProgress.duration : 0))
const clampTime = (value: number) => (Number.isFinite(value) ? Math.max(0, Math.min(duration.value, value)) : 0)
const percent = (value = 0) => (duration.value ? `${(clampTime(value) / duration.value) * 100}%` : "0%")
const displayTime = computed(() => (dragId.value !== null && previewTime.value !== null ? previewTime.value : clampTime(playProgress.currentTime)))

const seek = (time: number) => {
    const target = clampTime(time)
    if (duration.value && target !== playProgress.currentTime) emit("seek", target)
}

// 全宽都是热区, 指针捕获后即使拖出播放器也按当前横坐标裁剪到首尾.
const pointerTime = (event: PointerEvent) => {
    const { left, width } = (event.currentTarget as HTMLInputElement).getBoundingClientRect()
    return width > 0 && duration.value ? clampTime(((event.clientX - left) / width) * duration.value) : null
}

const beginDrag = (event: PointerEvent) => {
    if (!event.isPrimary || event.button !== 0 || dragId.value !== null) return
    const time = pointerTime(event)
    if (time === null) return

    // 鼠标和触控共用预览逻辑, 阻止原生拖拽在移动过程中不断提交 seek.
    event.preventDefault()
    const input = event.currentTarget as HTMLInputElement
    input.setPointerCapture(event.pointerId)
    dragId.value = event.pointerId
    previewTime.value = time
    emit("is-dragging", true)
}

const preview = (event: PointerEvent) => {
    if (dragId.value === null ? event.pointerType !== "mouse" : dragId.value !== event.pointerId) return
    previewTime.value = pointerTime(event)
}

const leave = () => {
    if (dragId.value === null) previewTime.value = null
}

const resetDrag = () => {
    previewTime.value = null
    if (dragId.value === null) return
    dragId.value = null
    emit("is-dragging", false)
}

const finishDrag = (event: PointerEvent) => {
    if (dragId.value !== event.pointerId) return
    const time = pointerTime(event)
    resetDrag()
    if (time !== null) seek(time)
}

const cancelDrag = (event: PointerEvent) => {
    if (dragId.value === event.pointerId) resetDrag()
}

// 原生 range 保留辅助技术输入和 Home/End 等操作. step=any 支持跳至非整秒末尾,
// 方向键使用固定时间步长, 避免不同长度的视频按百分比跳转时跨度过大.
const onInput = (event: Event) => {
    if (dragId.value === null) seek((event.currentTarget as HTMLInputElement).valueAsNumber)
}

const onKeydown = (event: KeyboardEvent) => {
    if (event.key === "ArrowLeft" || event.key === "ArrowDown" || event.key === "ArrowRight" || event.key === "ArrowUp") {
        event.preventDefault()
        if (dragId.value === null) seek(displayTime.value + (event.key === "ArrowLeft" || event.key === "ArrowDown" ? -10 : 10))
    }
}

watch(duration, resetDrag)
onBeforeUnmount(resetDrag)
</script>

<style lang="scss" scoped>
.progress-bar {
    position: relative;
    width: 100%;
    height: 24px;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    user-select: none;

    input {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
        margin: 0;
        opacity: 0;
        cursor: pointer;
        touch-action: none;

        &:disabled {
            cursor: default;
        }

        &:focus-visible + .rail {
            outline: 2px solid white;
            outline-offset: 5px;
        }
    }

    .rail {
        width: 100%;
        height: 4px;
        background: #ffffff42;
        border-radius: var(--player-radius);
        position: relative;
        pointer-events: none;
    }

    .buffered,
    .played {
        position: absolute;
        inset: 0 auto 0 0;
        border-radius: inherit;
    }

    .buffered {
        background: #ffffff63;
    }

    .played {
        background: var(--player-accent);

        &::after {
            content: "";
            position: absolute;
            top: 50%;
            left: 100%;
            width: 10px;
            height: 10px;
            border-radius: 50%;
            background: white;
            box-shadow: 0 1px 4px #0006;
            transform: translate(-50%, -50%);

            @media (prefers-reduced-motion: no-preference) {
                transition: transform 120ms ease;
            }
        }
    }

    input:disabled + .rail .played::after {
        display: none;
    }

    &.dragging .played::after,
    input:focus-visible + .rail .played::after {
        transform: translate(-50%, -50%) scale(1.4);
    }

    .time-tip {
        position: absolute;
        bottom: 100%;
        left: clamp(4em, var(--anchor), 100% - 4em);
        transform: translateX(-50%);
        pointer-events: none;
        padding: 5px 9px;
        border-radius: var(--player-radius);
        font:
            500 12px/1.4 "JBMonoWOFF2",
            monospace;
        white-space: nowrap;
        color: white;
        background: var(--player-surface);
        box-shadow: 0 2px 8px #0003;
    }
}
</style>
