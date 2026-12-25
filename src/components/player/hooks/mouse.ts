/**
 * FilePath    : blog-client\src\components\player\hooks\mouse.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2025 by jiaopengzi, All Rights Reserved.
 * Description : 播放器指针与键盘交互, 控制栏和面板共享空闲计时
 */

import { useEventListener } from "@vueuse/core"
import { computed, onBeforeUnmount, ref, type Ref, watch } from "vue"

import { createPlayerCommands } from "../command"
import type { PlayerStateManager } from "../state"
import { PlayStatus } from "../types"

/**
 * 按播放器实例对控制栏和面板统一计时, 拖动和输入法组词期间不收起.
 * @param root - 当前播放器的容器, 多实例时限制快捷键的作用域.
 * @param controls - 控件区域, 鼠标悬停时不收起.
 * @param manager - 与上层共享状态的播放器管理器.
 * @param volumeDragging - 音量滑块正在拖动.
 * @param panels - 当前是否有面板, 以及空闲时关闭面板的操作.
 * @returns 控件可见性及交互事件处理器, 卸载后自动清理监听和计时器.
 */
export function useMouse(
    root: Ref<HTMLElement | null>,
    controls: Ref<HTMLElement | null>,
    manager: PlayerStateManager,
    volumeDragging: Ref<boolean>,
    panels: { open: Readonly<Ref<boolean>>; close: () => void },
) {
    const state = manager.getState()
    const idle = ref(false)
    const hovered = ref(false)
    const keyboardFocus = ref(false)
    const composing = ref(false)
    const interacting = computed(() => volumeDragging.value || state.playProgress.isDragging || composing.value)
    const pinned = computed(() => hovered.value || keyboardFocus.value || state.playStatus !== PlayStatus.PLAYING)
    // 暂停或鼠标停在工具栏时保留控制按钮, 已打开的面板仍在无操作后关闭.
    const canIdle = computed(() => !interacting.value && (panels.open.value || !pinned.value))
    const controlsHidden = computed(() => idle.value && !interacting.value && !pinned.value && !panels.open.value)
    let timer: ReturnType<typeof setTimeout> | undefined

    const reveal = () => {
        clearTimeout(timer)
        idle.value = false
        if (canIdle.value)
            timer = setTimeout(() => {
                if (panels.open.value) panels.close()
                idle.value = true
            }, 3000)
    }
    watch(canIdle, reveal, { immediate: true })
    watch(panels.open, (open) => {
        if (open) reveal()
        else composing.value = false
    })
    onBeforeUnmount(() => clearTimeout(timer))

    // 捕获阶段也能接收到单选项拦截的方向键和面板内部不冒泡的滚动.
    useEventListener(root, ["keydown", "click", "input", "wheel", "scroll"], reveal, { capture: true, passive: true })
    useEventListener(root, "compositionstart", () => {
        composing.value = true
    })
    useEventListener(root, "compositionend", () => {
        composing.value = false
    })

    const onPointer = (event: PointerEvent) => {
        // 仅移动或按下才唤醒. 面板消失时浏览器会在静止指针下重新派发 pointerenter.
        keyboardFocus.value = false
        const target = event.target
        hovered.value = event.pointerType === "mouse" && target instanceof Element && !!controls.value?.contains(target) && !target.closest(".player-panel")
        manager.setShortcutKey(event.pointerType === "mouse")
        reveal()
    }
    const onLeave = () => {
        hovered.value = false
        manager.setShortcutKey(false)
    }
    const onFocus = (event: FocusEvent) => {
        keyboardFocus.value = event.target instanceof HTMLElement && event.target.matches(":focus-visible")
        reveal()
    }
    const onFocusOut = (event: FocusEvent) => {
        if (!(event.relatedTarget instanceof Node) || !root.value?.contains(event.relatedTarget)) keyboardFocus.value = false
    }

    // bug01(260916-03): 交给 useEventListener 随作用域解绑, 不调用 window.stop(),
    // 避免离开文章时误中止首页资源. 使用系统按键重复事件, 松开或切走页面后不会留下定时器.
    const commands = Object.values(createPlayerCommands(manager))
    let lastRepeat = 0
    useEventListener("keydown", (event) => {
        if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
        const target = event.target
        if (!(target instanceof HTMLElement) || !root.value) return
        const focused = root.value.contains(target)
        if (!focused && !(target === document.body && (state.isShortcutKey || state.isWebFullScreen || state.isFullScreen))) return
        if (target.isContentEditable || target.closest("input, textarea, select, [role=radio], .video-toc")) return
        if (event.code === "Space" && target.closest("button")) return
        const command = commands.find(({ hotKey }) => hotKey === event.code || hotKey === event.key.toUpperCase())
        if (!command) return
        event.preventDefault()
        if (event.repeat && (!command.longPressAction || event.timeStamp - lastRepeat < 200)) return
        lastRepeat = event.timeStamp
        reveal()
        if (event.repeat) command.longPressAction?.()
        else command.action?.()
    })
    return { controlsHidden, onPointer, onLeave, onFocus, onFocusOut, reveal }
}
