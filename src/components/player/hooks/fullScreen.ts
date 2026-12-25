/**
 * FilePath    : blog-client\src\components\player\hooks\fullScreen.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2025 by jiaopengzi, All Rights Reserved.
 * Description : 控制容器全屏、iPhone 原生全屏和网页全屏回退
 */

import { useEventListener, useScrollLock } from "@vueuse/core"
import screenfull from "screenfull"
import { onBeforeUnmount, onMounted, type Ref, watch } from "vue"

import type { PlayerStateManager } from "../state"

/**
 * 全屏仅操作当前实例. 原生全屏不可用时保留网页全屏和独立字幕.
 * @param root - 包含字幕与控件的容器.
 * @param video - iPhone 原生全屏使用的视频节点.
 * @param manager - 播放状态管理器.
 * @returns 无返回值. 系统拒绝全屏请求时恢复实际状态.
 */
export function useFullscreen(root: Ref<HTMLElement | null>, video: Ref<HTMLVideoElement | null>, manager: PlayerStateManager) {
    const state = manager.getState()
    const locked = useScrollLock(() => root.value?.ownerDocument.body)
    watch(
        () => state.isWebFullScreen,
        (enabled) => {
            locked.value = enabled
        },
    )

    const syncFullscreen = () => manager.setIsFullScreen(!!root.value && screenfull.element === root.value)
    onMounted(() => {
        if (screenfull.isEnabled) screenfull.on("change", syncFullscreen)
    })
    onBeforeUnmount(() => {
        if (screenfull.isEnabled) screenfull.off("change", syncFullscreen)
    })

    // 仅在移动端播放时跟随横竖屏, 避免窗口缩放误触发或抢占其他播放器的全屏.
    const landscape = typeof window !== "undefined" && window.matchMedia?.("(orientation: landscape)")
    if (landscape) {
        useEventListener(landscape, "change", () => {
            if (!state.isMobile || !screenfull.isEnabled || state.isWebFullScreen) return
            if (landscape.matches && manager.isPlaying && !screenfull.isFullscreen) manager.setIsFullScreen(true)
            if (!landscape.matches && screenfull.element === root.value) manager.setIsFullScreen(false)
        })
    }

    watch(
        () => state.isFullScreen,
        async (enabled) => {
            const container = root.value
            if (!container) return
            try {
                if (!enabled) {
                    if (screenfull.isEnabled && screenfull.element === container) await screenfull.exit()
                    return
                }
                if (screenfull.isEnabled) {
                    if (screenfull.element !== container) await screenfull.request(container)
                    return
                }

                // iPhone 原生播放器独占画面, 由系统提供退出按钮, 网页内不保留全屏标志.
                const element = video.value as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null
                manager.setIsFullScreen(false)
                if (state.isIphone && element?.webkitEnterFullscreen) element.webkitEnterFullscreen()
                else manager.setIsWebFullScreen(true)
            } catch {
                syncFullscreen()
            }
        },
    )
}
