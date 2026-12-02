/**
 * FilePath    : blog-client\src\components\editor\utils\previewResize.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2026 by jiaopengzi, All Rights Reserved.
 * Description : 预览表格和代码块的滚动条角落手柄、高度调节与复制清理
 */

import type { ObjectDirective } from "vue"

const BLOCK_SELECTOR = ".jpz-marked-table-container:has(> table), pre:has(> code)"
const ANCHOR_ATTRIBUTE = "data-preview-resize-anchor"
const HANDLE_ATTRIBUTE = "data-preview-resize-handle"
const OVERFLOW_ATTRIBUTE = "data-preview-resize-overflow"
const DRAGGING_ATTRIBUTE = "data-preview-resize-dragging"
const EXPANDED_ATTRIBUTE = "data-preview-resize-expanded"
const RESIZED_ATTRIBUTE = "data-preview-resized"
const MAX_HEIGHT_PROPERTY = "--jpz-preview-block-max-height"
const TRACK_END_PROPERTY = "--jpz-preview-resize-track-end"
const MIN_BLOCK_HEIGHT = 64
const KEYBOARD_RESIZE_STEP = 40
const cleanupByFragment = new WeakMap<HTMLElement, () => void>()

/** 将预览块恢复到样式表定义的高度. */
function resetBlockHeight(viewport: HTMLElement): void {
    viewport.removeAttribute(RESIZED_ATTRIBUTE)
    viewport.style.removeProperty(MAX_HEIGHT_PROPERTY)
    if (viewport.getAttribute("style") === "") {
        viewport.removeAttribute("style")
    }
}

/** 清理预览交互附加的尺寸, 还原原生滚动轨道和默认高度. */
function resetResizeBlock(viewport: HTMLElement): void {
    viewport.style.removeProperty(TRACK_END_PROPERTY)
    resetBlockHeight(viewport)
}

/** 计算容纳全部内容的外框高度, 以及写入 max-height 时需扣除的边框和内边距. */
function getHeightBounds(viewport: HTMLElement) {
    const style = getComputedStyle(viewport)
    const insets =
        style.boxSizing === "border-box"
            ? 0
            : [style.borderTopWidth, style.borderBottomWidth, style.paddingTop, style.paddingBottom].reduce(
                  (total, value) => total + (parseFloat(value) || 0),
                  0,
              )

    return { fullHeight: viewport.offsetHeight + viewport.scrollHeight - viewport.clientHeight, insets }
}

/** 为预览块添加高度手柄, 并返回移除手柄和观察器的函数. */
function addResizeHandle(viewport: HTMLElement): () => void {
    const anchor = document.createElement("span")
    const handle = document.createElement("button")
    const glyph = document.createElement("span")
    const blockName = viewport.tagName === "PRE" ? "代码块" : "表格"
    anchor.setAttribute(ANCHOR_ATTRIBUTE, "")
    handle.type = "button"
    handle.setAttribute(HANDLE_ATTRIBUTE, "")
    handle.setAttribute("aria-label", `调整${blockName}高度`)
    handle.title = `拖拽或按上下键调整${blockName}高度，双击恢复`
    glyph.setAttribute("data-preview-resize-glyph", "")
    glyph.setAttribute("aria-hidden", "true")
    handle.append(glyph)
    anchor.append(handle)
    viewport.after(anchor)

    type HeightBounds = ReturnType<typeof getHeightBounds>
    let drag: { pointerId: number; startY: number; startHeight: number; bounds: HeightBounds } | undefined
    let defaultHeight: number | undefined

    /** 恢复本块高度, 并退出编辑器预览的展开状态. */
    const restoreHeight = () => {
        defaultHeight = undefined
        anchor.removeAttribute(EXPANDED_ATTRIBUTE)
        resetBlockHeight(viewport)
    }

    /** 将手柄对准右下角, 并为单轴经典滚动条留出斜纹所需的拐角. */
    const updateHandle = () => {
        // 使用同一视口坐标, 避免表格单元格等场景中相邻节点的 offsetParent 不同.
        const anchorRect = anchor.getBoundingClientRect()
        const viewportRect = viewport.getBoundingClientRect()
        const scale = anchorRect.width && anchor.offsetWidth ? anchorRect.width / anchor.offsetWidth : 1
        // 将缩放后的坐标差转回 CSS 像素, 再避开原有滚动条和边框.
        const rightInset = viewport.offsetWidth - viewport.clientLeft - viewport.clientWidth
        const bottomInset = viewport.offsetHeight - viewport.clientTop - viewport.clientHeight
        const right = (anchorRect.right - viewportRect.right) / scale + rightInset
        const bottom = (anchorRect.top - viewportRect.bottom) / scale + bottomInset
        const { overflowX, overflowY, borderRightWidth, borderBottomWidth } = getComputedStyle(viewport)
        const horizontal = overflowX === "scroll" || (overflowX === "auto" && viewport.scrollWidth > viewport.clientWidth)
        const vertical = overflowY === "scroll" || (overflowY === "auto" && viewport.scrollHeight > viewport.clientHeight)
        const verticalGutter = rightInset - Math.round(parseFloat(borderRightWidth) || 0)
        const horizontalGutter = bottomInset - Math.round(parseFloat(borderBottomWidth) || 0)
        // 忽略整数布局指标的 1px 舍入差, 只对实际占用空间的右侧、底部滚动条移动斜纹.
        const rightScrollbar = vertical && verticalGutter > 1 ? verticalGutter : 0
        const bottomScrollbar = horizontal && horizontalGutter > 1 ? horizontalGutter : 0
        handle.style.right = `${right}px`
        handle.style.bottom = `${bottom}px`
        handle.style.setProperty("--jpz-preview-resize-scrollbar-right", `${rightScrollbar}px`)
        handle.style.setProperty("--jpz-preview-resize-scrollbar-bottom", `${bottomScrollbar}px`)
        handle.style.setProperty("--jpz-preview-resize-corner-width", `${rightScrollbar || bottomScrollbar}px`)
        handle.style.setProperty("--jpz-preview-resize-corner-height", `${bottomScrollbar || rightScrollbar}px`)

        if (viewport.clientHeight > 0 && (horizontal || vertical)) {
            handle.setAttribute(OVERFLOW_ATTRIBUTE, rightScrollbar || bottomScrollbar ? "corner" : "")
        } else {
            handle.removeAttribute(OVERFLOW_ATTRIBUTE)
        }

        const singleTrack = rightScrollbar && !bottomScrollbar ? "vertical" : bottomScrollbar && !rightScrollbar ? "horizontal" : ""
        anchor.setAttribute(ANCHOR_ATTRIBUTE, singleTrack)
        if (singleTrack) {
            viewport.style.setProperty(TRACK_END_PROPERTY, `${rightScrollbar || bottomScrollbar}px`)
        } else {
            viewport.style.removeProperty(TRACK_END_PROPERTY)
        }
    }

    /** 在最小操作高度和完整内容高度之间调整预览块. */
    const resize = (height: number, { fullHeight, insets }: HeightBounds) => {
        defaultHeight ??= viewport.offsetHeight
        const nextHeight = Math.max(MIN_BLOCK_HEIGHT, Math.round(height))
        // 展开到末尾时解除上限, 让浏览器按自然高度排版, 避免整数尺寸换算留下小数像素溢出.
        const maxHeight = nextHeight >= fullHeight ? "none" : `${Math.max(0, nextHeight - insets)}px`
        viewport.style.setProperty(MAX_HEIGHT_PROPERTY, maxHeight)
        viewport.setAttribute(RESIZED_ATTRIBUTE, "")
        anchor.toggleAttribute(EXPANDED_ATTRIBUTE, Math.min(nextHeight, fullHeight) > defaultHeight)
    }

    handle.addEventListener("pointerdown", (event) => {
        if (!event.isPrimary || event.button !== 0) return

        drag = { pointerId: event.pointerId, startY: event.clientY, startHeight: viewport.offsetHeight, bounds: getHeightBounds(viewport) }
        handle.setPointerCapture(event.pointerId)
        handle.setAttribute(DRAGGING_ATTRIBUTE, "")
    })
    handle.addEventListener("pointermove", (event) => {
        if (drag?.pointerId === event.pointerId) {
            resize(drag.startHeight + event.clientY - drag.startY, drag.bounds)
        }
    })
    handle.addEventListener("lostpointercapture", () => {
        drag = undefined
        handle.removeAttribute(DRAGGING_ATTRIBUTE)
    })
    handle.addEventListener("dblclick", restoreHeight)
    handle.addEventListener("click", (event) => {
        // 键盘或辅助技术激活按钮时, 在默认高度和完整高度之间切换.
        if (event.detail !== 0) return

        const bounds = getHeightBounds(viewport)
        if (viewport.offsetHeight === bounds.fullHeight) {
            restoreHeight()
        } else {
            resize(bounds.fullHeight, bounds)
        }
    })
    handle.addEventListener("keydown", (event) => {
        switch (event.key) {
            case "ArrowDown":
                resize(viewport.offsetHeight + KEYBOARD_RESIZE_STEP, getHeightBounds(viewport))
                break
            case "ArrowUp":
                resize(viewport.offsetHeight - KEYBOARD_RESIZE_STEP, getHeightBounds(viewport))
                break
            case "End": {
                const bounds = getHeightBounds(viewport)
                resize(bounds.fullHeight, bounds)
                break
            }
            case "Home":
                restoreHeight()
                break
            default:
                return
        }
        event.preventDefault()
    })

    const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(updateHandle)
    if (observer) {
        observer.observe(viewport)
        observer.observe(anchor)
        if (viewport.firstElementChild) observer.observe(viewport.firstElementChild)
    } else {
        updateHandle()
    }
    // 字体加载会改变长代码行的横向滚动范围, 即使容器尺寸保持不变.
    void document.fonts?.ready.then(() => {
        if (handle.isConnected) updateHandle()
    })

    return () => {
        observer?.disconnect()
        anchor.remove()
        resetResizeBlock(viewport)
    }
}

/** 在 HTML 写入后为当前片段中的表格和代码块注册手柄. */
function setupResizers(fragment: HTMLElement): void {
    const cleanups = Array.from(fragment.querySelectorAll<HTMLElement>(BLOCK_SELECTOR), addResizeHandle)
    if (cleanups.length) {
        cleanupByFragment.set(fragment, () => cleanups.forEach((cleanup) => cleanup()))
    }
}

/** 清理当前片段旧 HTML 或隐藏的微信预览上的手柄. */
function cleanupResizers(fragment: HTMLElement): void {
    cleanupByFragment.get(fragment)?.()
    cleanupByFragment.delete(fragment)
}

// 与 v-stable-html 按顺序绑定, 值为 null 时停用离屏微信预览上的交互.
export const vResizePreviewBlocks: ObjectDirective<HTMLElement, string | null> = {
    mounted(fragment, { value }) {
        if (value) setupResizers(fragment)
    },
    updated(fragment, { value, oldValue }) {
        if (value === oldValue) return

        cleanupResizers(fragment)
        if (value) setupResizers(fragment)
    },
    beforeUnmount: cleanupResizers,
}

/** 从复制快照移除高度手柄和临时高度, 保留表格和代码块及其原有样式. */
export function removePreviewResizeControls(fragment: HTMLElement): void {
    for (const anchor of fragment.querySelectorAll(`[${ANCHOR_ATTRIBUTE}]`)) {
        const viewport = anchor.previousElementSibling
        if (viewport instanceof HTMLElement && viewport.matches(BLOCK_SELECTOR)) {
            resetResizeBlock(viewport)
        }
        anchor.remove()
    }
}
