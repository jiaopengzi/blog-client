/**
 * FilePath    : blog-client\src\components\player\hooks\subtitles.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2025 by jiaopengzi, All Rights Reserved.
 * Description : WebVTT 和 SRT 轨道生命周期, 时间同步和展示数据适配
 */

import { useEventListener } from "@vueuse/core"
import { computed, type CSSProperties, ref, type Ref, shallowRef, watch } from "vue"

import { toWebVtt } from "@/utils/subtitleFormat"

import type { SubtitleLine, SubtitlePart } from "../components/subtitles/types"
import type { PlayerState } from "../types"

/**
 * 按 WebVTT 的位置, 锚点和书写方向定位字幕. 未指定位置的字幕交给组件自动排版.
 * @param cue - 浏览器解析出的 WebVTT 字幕.
 * @returns 当前字幕的定位样式, 使用默认布局时返回 undefined.
 */
export function getSubtitleCueStyle(cue: VTTCue): CSSProperties | undefined {
    // 后台 "插入示例" 明写 88%/50%/center. 它和未指定布局的字幕一样需要避让控制栏, 支持多句堆叠.
    const defaultLine = cue.line === "auto" || (!cue.snapToLines && cue.line === 88 && cue.position === 50 && cue.align === "center")
    const vertical = Boolean(cue.vertical)
    const autoLayout = defaultLine && !vertical
    // 部分浏览器不提供 positionAlign 和 lineAlign, 分别按字幕对齐和中心锚点处理.
    const align = !cue.positionAlign || cue.positionAlign === "auto" ? cue.align : cue.positionAlign
    if (autoLayout && (cue.position === "auto" || cue.position === 50) && cue.align === "center" && align === "center" && cue.size === 100) return

    const start = align === "line-left" || align === "left" || align === "start"
    const end = align === "line-right" || align === "right" || align === "end"
    const position = typeof cue.position === "number" ? cue.position : start ? 0 : end ? 100 : 50
    // 贴边定位时从画面边缘往里排, 否则中心锚点在 0% 或 100% 处可用宽度会变成零.
    const offset = position === 0 ? 0 : position === 100 ? -100 : start ? 0 : end ? -100 : -50
    const room = offset === 0 ? 100 - position : offset === -100 ? position : Math.min(position, 100 - position) * 2
    const style: CSSProperties = {
        position: autoLayout ? "relative" : "absolute",
        alignSelf: "flex-start",
        [vertical ? "top" : "left"]: `${position}%`,
        maxInlineSize: `${Math.min(cue.size, room)}%`,
        writingMode: vertical ? (cue.vertical === "rl" ? "vertical-rl" : "vertical-lr") : "horizontal-tb",
        textAlign: cue.align,
    }

    // line 的整数从首行或末行算起, 百分比则相对画面定位. 竖排时行沿水平方向排列.
    let lineOffset = 0
    if (!autoLayout) {
        const first = vertical ? (cue.vertical === "rl" ? "right" : "left") : "top"
        const last = vertical ? (cue.vertical === "rl" ? "left" : "right") : "bottom"
        const line = typeof cue.line === "number" ? cue.line : -1
        if (cue.snapToLines) {
            style[line < 0 ? last : first] = `${line < 0 ? -line - 1 : line}lh`
        } else {
            style[first] = `${line}%`
            lineOffset = cue.lineAlign === "start" ? 0 : cue.lineAlign === "end" ? -100 : -50
            if (first === "right") lineOffset *= -1
        }
    }
    style.transform = vertical ? `translate(${lineOffset}%, ${offset}%)` : `translate(${offset}%, ${lineOffset}%)`
    return style
}

// 保留 WebVTT 的粗体, 斜体等嵌套关系, 不把文件中的类名和属性带进文章 DOM.
// 浏览器对象只在本层存在, 展示组件接收的全部是可序列化数据.
function readParts(parent: Node): SubtitlePart[] {
    const parts: SubtitlePart[] = []
    for (const node of parent.childNodes) {
        if (node.nodeType === Node.TEXT_NODE) parts.push(node.textContent ?? "")
        else if (node instanceof HTMLElement) parts.push({ tag: node.localName, children: readParts(node) })
    }
    return parts
}

/**
 * 为当前视频绑定选中的字幕源, 播放和跳转都由媒体时钟触发 cuechange, 无需逐帧轮询.
 * @param video - 播放器内的视频节点引用, 换源时可为空.
 * @param state - 播放器的响应式字幕及画中画状态.
 * @returns 当前需要网页展示的字幕数据和失败提示. 轨道错误不打断视频播放.
 */
export function useSubtitles(video: Readonly<Ref<HTMLVideoElement | null>>, state: Pick<PlayerState, "subtitles" | "isPictureInPicture">) {
    const language = computed(() => state.subtitles.selectedSubtitlesLanguage)
    const source = computed(() => {
        const key = language.value
        return key && key !== "disabled" ? state.subtitles.availableSubtitles?.[key] : undefined
    })
    const lines = shallowRef<SubtitleLine[]>([])
    const loadFailed = ref(false)
    const nativeFullscreen = ref(false)
    const nativeDisplay = computed(() => state.isPictureInPicture || nativeFullscreen.value)
    const failed = computed(() => !nativeDisplay.value && loadFailed.value)

    // iPhone 原生视频全屏和画中画都无法携带网页内的字幕层. 容器全屏仍由组件绘制.
    useEventListener(video, "webkitbeginfullscreen", () => {
        nativeFullscreen.value = true
    })
    useEventListener(video, "webkitendfullscreen", () => {
        nativeFullscreen.value = false
    })
    watch(video, () => {
        nativeFullscreen.value = false
    })

    watch(
        [video, language, () => source.value?.src],
        async ([element, lang, src], _, onCleanup) => {
            if (!element || !lang || !src) return

            const controller = new AbortController()
            let convertedUrl: string | undefined
            let timer: number | undefined
            const onError = () => {
                lines.value = []
                loadFailed.value = true
                window.clearTimeout(timer)
                timer = window.setTimeout(() => {
                    loadFailed.value = false
                }, 3500)
            }

            const trackElement = document.createElement("track")
            const track = trackElement.track
            onCleanup(() => {
                controller.abort()
                if (convertedUrl) URL.revokeObjectURL(convertedUrl)
                window.clearTimeout(timer)
                loadFailed.value = false
            })
            if (!track) {
                onError()
                return
            }
            try {
                // 后台会把字幕统一包装成 text/vtt 的 Blob, 即使原内容是 SRT. 读取一次后按内容区分.
                const response = await fetch(src, { signal: controller.signal })
                if (!response.ok) throw new Error("字幕读取失败")
                const text = await response.text()
                if (controller.signal.aborted) return
                const vtt = toWebVtt(text)
                // 原生 VTT Blob 由播放器管理. 其他来源转为临时 URL, 避免远程字幕发起二次请求.
                if (!src.startsWith("blob:") || vtt !== text || !response.headers.get("Content-Type")?.startsWith("text/vtt")) {
                    convertedUrl = URL.createObjectURL(new Blob([vtt], { type: "text/vtt" }))
                }
            } catch {
                if (!controller.signal.aborted) onError()
                return
            }
            const sync = () => {
                // 原生显示模式没有网页覆盖层, 恢复时按当前时间读取新句子.
                if (nativeDisplay.value) {
                    lines.value = []
                    return
                }
                lines.value = Array.from(track.activeCues ?? [])
                    .filter((cue): cue is VTTCue => "text" in cue)
                    .map((cue, index) => ({
                        key: `${index}-${cue.startTime}-${cue.endTime}`,
                        language: lang,
                        content: cue.getCueAsHTML ? readParts(cue.getCueAsHTML()) : [cue.text],
                        style: getSubtitleCueStyle(cue),
                    }))
            }
            trackElement.kind = "subtitles"
            trackElement.srclang = lang
            trackElement.label = source.value?.label || lang
            trackElement.src = convertedUrl ?? src
            trackElement.addEventListener("load", sync)
            trackElement.addEventListener("error", onError)
            element.append(trackElement)
            // hidden 仍解析 WebVTT 并提供 activeCues, 避免浏览器原生字幕与页面字幕叠印.
            const stopDisplay = watch(
                nativeDisplay,
                (native) => {
                    track.mode = native ? "showing" : "hidden"
                    sync()
                },
                { immediate: true },
            )
            track.addEventListener("cuechange", sync)

            // 换语言, 换同一语言的源, 更换视频节点和卸载走同一清理路径, 迟到的事件不能再写回.
            onCleanup(() => {
                stopDisplay()
                trackElement.removeEventListener("load", sync)
                trackElement.removeEventListener("error", onError)
                track.removeEventListener("cuechange", sync)
                track.mode = "disabled"
                trackElement.remove()
                lines.value = []
            })
        },
        { immediate: true },
    )

    return { lines, failed }
}
