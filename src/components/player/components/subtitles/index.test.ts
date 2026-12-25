/**
 * FilePath    : blog-client\src\components\player\components\subtitles\index.test.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2026 by jiaopengzi, All Rights Reserved.
 * Description : 验证字幕适配层的媒体同步和纯展示组件的安全渲染与布局
 */

import { flushPromises, mount } from "@vue/test-utils"
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { defineComponent, h, nextTick, toRef } from "vue"

import { getSubtitleCueStyle, useSubtitles } from "../../hooks/subtitles"
import type { LanguageKey, Subtitles } from "../../types"
import VideoSubtitles from "./index.vue"

// jsdom 没有 WebVTT 时钟和 Blob URL, 以可控的轨道和字幕响应驱动真实 DOM 事件.
class MockTrack extends EventTarget {
    mode: TextTrackMode = "disabled"
    activeCues: VTTCue[] = []
}

const originalTrack = Object.getOwnPropertyDescriptor(HTMLTrackElement.prototype, "track")
beforeAll(() => {
    Object.defineProperty(HTMLTrackElement.prototype, "track", {
        configurable: true,
        get() {
            const track = new MockTrack()
            Object.defineProperty(this, "track", { value: track })
            return track
        },
    })
})
afterAll(() => {
    if (originalTrack) Object.defineProperty(HTMLTrackElement.prototype, "track", originalTrack)
    else Reflect.deleteProperty(HTMLTrackElement.prototype, "track")
})

const mockFetch = vi.fn<typeof fetch>()
const createObjectURL = vi.fn((_blob: Blob) => "blob:converted")
const revokeObjectURL = vi.fn()
const subtitleResponse = (text: string) => new Response(text, { headers: { "Content-Type": "text/vtt" } })
beforeEach(() => {
    vi.stubGlobal(
        "fetch",
        mockFetch.mockReset().mockImplementation(async () => subtitleResponse("WEBVTT\n\n00:01.000 --> 00:02.000\n字幕")),
    )
    vi.stubGlobal("URL", Object.assign(class extends URL {}, { createObjectURL: createObjectURL.mockClear(), revokeObjectURL: revokeObjectURL.mockClear() }))
})
afterEach(() => {
    vi.unstubAllGlobals()
})

const subtitles = (selectedSubtitlesLanguage: LanguageKey = "zh-CN", src = "blob:zh"): Subtitles => ({
    selectedSubtitlesLanguage,
    availableSubtitles: {
        "zh-CN": { label: "简体中文", src },
        "en-US": { label: "English", src: "blob:en" },
    },
})

// 与播放器相同, 仅在父级同步媒体时钟. 展示层只能接收可序列化的字幕数据.
const TestPlayer = defineComponent(
    (props: {
        video: HTMLVideoElement
        subtitles: Subtitles
        isPictureInPicture: boolean
        controlsVisible: boolean
        scale: number
        position: "top" | "bottom"
    }) => {
        const { lines, failed } = useSubtitles(toRef(props, "video"), props)
        return () =>
            h(VideoSubtitles, {
                lines: lines.value,
                failed: failed.value,
                controlsVisible: props.controlsVisible,
                scale: props.scale,
                position: props.position,
            })
    },
    { props: ["video", "subtitles", "isPictureInPicture", "controlsVisible", "scale", "position"] },
)

const mountPlayer = (language?: LanguageKey) => {
    const video = document.createElement("video")
    const wrapper = mount(TestPlayer, {
        props: { video, subtitles: subtitles(language), isPictureInPicture: false, controlsVisible: true, scale: 1, position: "bottom" },
    })
    return { wrapper, video }
}

const cue = (text: string, settings: Partial<VTTCue> = {}) =>
    ({
        startTime: 0,
        endTime: 3,
        text,
        align: "center",
        position: "auto",
        line: "auto",
        size: 100,
        vertical: "",
        snapToLines: true,
        ...settings,
    }) as VTTCue

const updateCues = async (node: HTMLTrackElement, cues: VTTCue[]) => {
    const track = node.track as unknown as MockTrack
    track.activeCues = cues
    track.dispatchEvent(new Event("cuechange"))
    await nextTick()
}

describe("VideoSubtitles", () => {
    it("单独挂载展示组件仅依赖普通数据, 文本转义且只允许白名单排版", async () => {
        const wrapper = mount(VideoSubtitles, {
            props: {
                lines: [
                    { key: "a", language: "zh-CN", content: ["<img src=x>", { tag: "i", children: [{ tag: "b", children: ["加粗斜体"] }] }] },
                    { key: "b", language: "en-US", content: [{ tag: "script", children: ["Text"] }], style: { left: "30%" } },
                ],
                failed: false,
                controlsVisible: true,
                scale: 1,
                position: "bottom",
            },
        })
        expect(wrapper.find("img,script,video,track").exists()).toBe(false)
        expect(wrapper.get("i b").text()).toBe("加粗斜体")
        expect(wrapper.get('[lang="zh-CN"]').text()).toContain("<img src=x>")
        expect(wrapper.get('[lang="en-US"]').attributes("style")).toContain("left: 30%")
        expect(wrapper.get('[lang="en-US"]').text()).toBe("Text")
        await wrapper.setProps({ lines: [] })
        expect(wrapper.text()).toBe("")
        expect(mockFetch).not.toHaveBeenCalled()
        wrapper.unmount()
    })

    it("禁用和缺少资源时不挂空轨道, 语言就绪后同时显示多句并响应跳转", async () => {
        const { wrapper, video } = mountPlayer("disabled")
        expect(video.querySelector("track")).toBeNull()
        await wrapper.setProps({ subtitles: subtitles("ja-JP") })
        expect(video.querySelector("track")).toBeNull()
        expect(mockFetch).not.toHaveBeenCalled()
        await wrapper.setProps({ subtitles: subtitles() })
        await flushPromises()
        const track = video.querySelector("track")!
        expect(track.track.mode).toBe("hidden")
        expect(track.srclang).toBe("zh-CN")
        expect(track.label).toBe("简体中文")
        await updateCues(track, [cue("甲"), cue("乙", { snapToLines: false, line: 88, position: 50 })])
        const lines = wrapper.findAll(".custom-subtitle-cue")
        expect(lines.map((line) => line.text())).toEqual(["甲", "乙"])
        expect(lines.every((line) => !line.attributes("style"))).toBe(true)
        expect(wrapper.classes()).toContain("with-controls")
        await wrapper.setProps({ scale: 1.25, position: "top", controlsVisible: false })
        expect(wrapper.classes()).toContain("at-top")
        expect(wrapper.classes()).not.toContain("with-controls")
        expect(wrapper.attributes("style")).toContain("--cue-scale: 1.25")
        await updateCues(track, [])
        expect(wrapper.find(".custom-subtitles").exists()).toBe(false)
        wrapper.unmount()
    })

    it("同一种语言换源, 切换语言, 更换视频和卸载均清理旧监听", async () => {
        const { wrapper, video } = mountPlayer()
        await flushPromises()
        const old = video.querySelector("track")!
        await updateCues(old, [cue("旧")])
        await wrapper.setProps({ subtitles: subtitles("zh-CN", "blob:updated") })
        await flushPromises()
        expect(old.track.mode).toBe("disabled")
        expect(video.querySelector("track")?.src).toBe("blob:updated")
        expect(wrapper.text()).toBe("")
        await wrapper.setProps({ subtitles: subtitles("en-US") })
        await flushPromises()
        expect(video.querySelectorAll("track")).toHaveLength(1)
        const current = video.querySelector("track")!
        expect(current.srclang).toBe("en-US")
        await updateCues(current, [cue("New")])
        old.dispatchEvent(new Event("error"))
        old.dispatchEvent(new Event("load"))
        await updateCues(old, [cue("过期")])
        expect(wrapper.text()).toBe("New")
        const replacement = document.createElement("video")
        await wrapper.setProps({ video: replacement })
        await flushPromises()
        expect(video.querySelector("track")).toBeNull()
        expect(replacement.querySelector("track")?.src).toBe("blob:en")
        wrapper.unmount()
        expect(replacement.querySelector("track")).toBeNull()
        expect(revokeObjectURL).not.toHaveBeenCalled()
    })

    it("识别标成 text/vtt 的 SRT 内容, 仅回收自己的临时地址", async () => {
        mockFetch.mockResolvedValueOnce(subtitleResponse("1\n00:00:00,040 --> 00:00:02,000\n测试"))
        const { wrapper, video } = mountPlayer()
        await flushPromises()
        expect(video.querySelector("track")?.src).toBe("blob:converted")
        const blob = createObjectURL.mock.calls[0][0]
        expect(blob.type).toBe("text/vtt")
        const reader = new FileReader()
        const read = new Promise((resolve) => reader.addEventListener("load", () => resolve(reader.result)))
        reader.readAsText(blob)
        expect(await read).toBe("WEBVTT\n\n1\n00:00:00.040 --> 00:00:02.000\n测试\n")
        await wrapper.setProps({ subtitles: subtitles("disabled") })
        expect(revokeObjectURL).toHaveBeenCalledExactlyOnceWith("blob:converted")
        wrapper.unmount()
    })

    it("换语言后旧请求即使完成也不创建轨道, 卸载取消在途读取", async () => {
        const pending = Promise.withResolvers<Response>()
        mockFetch.mockReturnValueOnce(pending.promise)
        const { wrapper, video } = mountPlayer()
        await wrapper.setProps({ subtitles: subtitles("en-US") })
        expect(mockFetch.mock.calls[0][1]?.signal?.aborted).toBe(true)
        pending.resolve(subtitleResponse("1\n00:00:00,000 --> 00:00:02,000\n延迟"))
        await flushPromises()
        expect(video.querySelectorAll("track")).toHaveLength(1)
        expect(video.querySelector("track")?.src).toBe("blob:en")
        expect(createObjectURL).not.toHaveBeenCalled()
        mockFetch.mockReturnValueOnce(new Promise(() => {}))
        await wrapper.setProps({ subtitles: subtitles() })
        wrapper.unmount()
        expect(mockFetch.mock.calls[2][1]?.signal?.aborted).toBe(true)
    })

    it("画中画和 iPhone 原生视频全屏复用同一轨道, 退出时恢复自绘字幕", async () => {
        const { wrapper, video } = mountPlayer()
        await flushPromises()
        const track = video.querySelector("track")!
        await updateCues(track, [cue("内嵌")])
        await wrapper.setProps({ isPictureInPicture: true })
        expect(track.track.mode).toBe("showing")
        expect(wrapper.text()).toBe("")
        await updateCues(track, [cue("继续")])
        await wrapper.setProps({ isPictureInPicture: false })
        expect(wrapper.text()).toBe("继续")
        video.dispatchEvent(new Event("webkitbeginfullscreen"))
        await nextTick()
        expect(track.track.mode).toBe("showing")
        expect(wrapper.text()).toBe("")
        video.dispatchEvent(new Event("webkitendfullscreen"))
        await nextTick()
        expect(track.track.mode).toBe("hidden")
        expect(wrapper.text()).toBe("继续")
        wrapper.unmount()
    })

    it("文本按字面显示, 保留 WebVTT 排版且不复制外部属性或非排版元素", async () => {
        const { wrapper, video } = mountPlayer()
        await flushPromises()
        const formatted = document.createDocumentFragment()
        const bold = document.createElement("b")
        bold.className = "from-file"
        bold.textContent = "重点"
        formatted.append(bold, document.createElement("img"))
        await updateCues(video.querySelector("track")!, [cue("<img src=x>"), cue("重点", { getCueAsHTML: () => formatted })])
        const lines = wrapper.getComponent(VideoSubtitles).props("lines")
        expect(lines).toEqual([
            { key: "0-0-3", language: "zh-CN", content: ["<img src=x>"] },
            {
                key: "1-0-3",
                language: "zh-CN",
                content: [
                    { tag: "b", children: ["重点"] },
                    { tag: "img", children: [] },
                ],
            },
        ])
        expect(JSON.parse(JSON.stringify(lines))).toEqual(lines)
        expect(wrapper.text()).toContain("<img src=x>")
        expect(wrapper.find("img").exists()).toBe(false)
        expect(wrapper.get("b").text()).toBe("重点")
        expect(wrapper.get("b").classes()).not.toContain("from-file")
        wrapper.unmount()
    })

    it("加载失败时只显示字幕提示, 关闭字幕后清除", async () => {
        const { wrapper, video } = mountPlayer()
        await flushPromises()
        video.querySelector("track")!.dispatchEvent(new Event("error"))
        await nextTick()
        expect(wrapper.get('[role="status"]').text()).toContain("字幕加载失败")
        await wrapper.setProps({ subtitles: subtitles("disabled") })
        expect(wrapper.text()).toBe("")
        expect(video.querySelector("track")).toBeNull()
        wrapper.unmount()
    })

    it("保留指定的百分比, 对齐, 竖排和从末尾计数的行号", () => {
        const explicit = cue("自定义", { line: 23, position: 15, size: 40, align: "start", snapToLines: false, lineAlign: "start" })
        expect(getSubtitleCueStyle(explicit)).toMatchObject({
            position: "absolute",
            top: "23%",
            left: "15%",
            maxInlineSize: "40%",
            textAlign: "start",
            transform: "translate(0%, 0%)",
        })
        expect(getSubtitleCueStyle(cue("竖排", { vertical: "rl", line: -2 }))).toMatchObject({ writingMode: "vertical-rl", left: "1lh" })
        expect(getSubtitleCueStyle(cue("倒数第二行", { line: -2 }))).toMatchObject({ bottom: "1lh" })
        expect(getSubtitleCueStyle(cue("贴边", { position: 100 }))).toMatchObject({ maxInlineSize: "100%", transform: "translate(-100%, 0%)" })
    })
})
