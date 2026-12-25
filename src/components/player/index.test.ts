/**
 * FilePath    : blog-client\src\components\player\index.test.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2026 by jiaopengzi, All Rights Reserved.
 * Description : 播放器面板、切集、登录恢复与字幕文章上下文回归
 */

import { flushPromises, mount } from "@vue/test-utils"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { nextTick, reactive } from "vue"

import { ResponseCode } from "@/api/response"

import VideoSubtitles from "./components/subtitles"
import VideoPlayer from "./index.vue"
import { PlayerStateManager } from "./state"
import { MediaTypes, type PlayerState, PlayStatus } from "./types"

// 只替代登录态与网络边界, 使用实际控制栏, 字幕组件及父子共享的响应式状态.
const user = reactive({ accessToken: "", isLogin: false, getUserID: "viewer" })
const loadHls = vi.fn()
const destroyHls = vi.fn()
const getSubtitles = vi.fn()
vi.mock("@/stores/user", () => ({ useUserStore: () => user }))
vi.mock("./hooks/hls", () => ({ useHls: () => ({ hls: { value: null }, loadHls, destroyHls }) }))
vi.mock("@/api/video/getSubtitles", () => ({ getSubtitlesAPI: (id: string, postId?: string) => getSubtitles(id, postId) }))

const mountPlayer = (settings: Partial<PlayerState> = {}, attachTo?: HTMLElement) => {
    const manager = new PlayerStateManager()
    const state = manager.getState()
    Object.assign(state, { mediaType: MediaTypes.MP4, src: "/a.mp4", textWatermark: { content: "" } }, settings)
    const wrapper = mount(VideoPlayer, { attachTo, props: { playerState: state }, global: { stubs: { JIcon: true } } })
    return { wrapper, state, manager }
}

// jsdom 不解码媒体, 分开模拟元数据与可播放状态, 避免把 loadedmetadata 当作 HLS 已可跳转.
const setReady = (video: HTMLVideoElement, readyState: number, duration = 90) => {
    Object.defineProperties(video, {
        readyState: { configurable: true, value: readyState },
        duration: { configurable: true, value: duration },
    })
}

const pressM = (target: Element) => target.dispatchEvent(new KeyboardEvent("keydown", { key: "m", code: "KeyM", bubbles: true, cancelable: true }))

const subtitleResponse = {
    data: {
        code: ResponseCode.GetVideoSubtitlesSuccess,
        data: { "zh-CN": { label: "简体中文", subtitles: "WEBVTT\n\n00:00.000 --> 00:02.000\n示例" } },
    },
}
const revokeObjectURL = vi.fn()
it.each([true, false])("03 按文章加载字幕, 管理员预览=%s", async (isAdmin) => {
    const { wrapper } = mountPlayer({ postId: "post-21", videoID: "m-1", isAdmin })
    try {
        await flushPromises()
        expect(getSubtitles).toHaveBeenLastCalledWith("m-1", isAdmin ? undefined : "post-21")
    } finally {
        wrapper.unmount()
    }
})
beforeEach(() => {
    user.accessToken = ""
    user.isLogin = false
    getSubtitles.mockReset().mockResolvedValue({ data: { code: ResponseCode.GetVideoSubtitlesSuccess, data: {} } })
    let id = 0
    vi.stubGlobal("URL", Object.assign(class extends URL {}, { createObjectURL: () => "blob:" + ++id, revokeObjectURL }))
})
afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    vi.clearAllMocks()
})

describe("VideoPlayer", () => {
    it("暂停时字幕和播放面板空闲 3 秒关闭, 切换面板或键盘操作重新计时, 控制栏仍可见", async () => {
        vi.useFakeTimers()
        const { wrapper } = mountPlayer({
            subtitles: { availableSubtitles: { "zh-CN": { label: "简体中文", src: "blob:zh" } }, selectedSubtitlesLanguage: "disabled" },
        })
        await nextTick()
        await wrapper.get("button.captions").trigger("click")
        await vi.advanceTimersByTimeAsync(2999)
        expect(wrapper.find(".video-settings").exists()).toBe(true)
        await vi.advanceTimersByTimeAsync(1)
        expect(wrapper.find(".video-settings").exists()).toBe(false)
        await wrapper.get("button.captions").trigger("click")
        await vi.advanceTimersByTimeAsync(2300)
        await wrapper.get("button.settings").trigger("click")
        await vi.advanceTimersByTimeAsync(2400)
        await wrapper.get('[role="radio"]').trigger("keydown", { key: "ArrowRight" })
        await vi.advanceTimersByTimeAsync(2999)
        expect(wrapper.get(".video-settings").attributes("aria-label")).toBe("播放设置")
        await vi.advanceTimersByTimeAsync(1)
        expect(wrapper.find(".video-settings").exists()).toBe(false)
        expect(wrapper.find(".controls-container.hidden").exists()).toBe(false)
        wrapper.unmount()
    })

    it("播放中面板和控制栏同时收起, 滚动和拖动期间不提前关闭, 再次移动只唤醒控制栏", async () => {
        vi.useFakeTimers()
        vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined)
        const { wrapper, manager } = mountPlayer()
        await nextTick()
        manager.play()
        await wrapper.get("button.settings").trigger("click", { detail: 1 })
        const body = wrapper.get(".panel-scroll")
        await body.trigger("pointermove", { pointerType: "mouse" })
        await vi.advanceTimersByTimeAsync(2400)
        await body.trigger("scroll", { bubbles: false })
        await vi.advanceTimersByTimeAsync(2400)
        manager.setIsDragging(true)
        await nextTick()
        await vi.advanceTimersByTimeAsync(3500)
        expect(wrapper.find(".video-settings").exists()).toBe(true)
        manager.setIsDragging(false)
        await nextTick()
        await vi.advanceTimersByTimeAsync(3000)
        expect(wrapper.find(".video-settings").exists()).toBe(false)
        expect(wrapper.find(".controls-container.hidden").exists()).toBe(true)
        // Chrome 在指针下的面板被移除后会再次触发 pointerenter.
        await wrapper.trigger("pointerenter", { pointerType: "mouse" })
        expect(wrapper.find(".controls-container.hidden").exists()).toBe(true)
        await wrapper.trigger("pointermove", { pointerType: "mouse" })
        expect(wrapper.find(".controls-container.hidden").exists()).toBe(false)
        expect(wrapper.find(".video-settings").exists()).toBe(false)
        wrapper.unmount()
    })

    it("合集目录在中文输入期间保持打开, 输入结束重新计时, 卸载后没有遗留关闭操作", async () => {
        vi.useFakeTimers()
        const { wrapper, state } = mountPlayer({ hasToc: true })
        await nextTick()
        const toc = wrapper.get('[aria-label="视频目录"]')
        await toc.trigger("click")
        await wrapper.trigger("compositionstart")
        await vi.advanceTimersByTimeAsync(4000)
        expect(state.isShowToc).toBe(true)
        await wrapper.trigger("compositionend")
        await vi.advanceTimersByTimeAsync(2000)
        await wrapper.trigger("input")
        await vi.advanceTimersByTimeAsync(2999)
        expect(state.isShowToc).toBe(true)
        await vi.advanceTimersByTimeAsync(1)
        expect(state.isShowToc).toBe(false)
        await toc.trigger("click")
        wrapper.unmount()
        await vi.advanceTimersByTimeAsync(4000)
        expect(state.isShowToc).toBe(true)
    })

    it("独立视频隐藏切集与连播, 合集按首尾、未定位和切换中状态禁用按钮", async () => {
        const { wrapper } = mountPlayer()
        await nextTick()
        const previous = '[aria-label="上一集"]'
        const next = '[aria-label="下一集"]'
        expect(wrapper.find(previous).exists()).toBe(false)
        expect(wrapper.find(next).exists()).toBe(false)
        await wrapper.get(".settings").trigger("click")
        expect(wrapper.find('[role="switch"]').exists()).toBe(false)
        const checkButtons = async (index: number, pending: boolean, prevDisabled: boolean, nextDisabled: boolean) => {
            await wrapper.setProps({ episodes: { index, total: 3, pending } })
            expect(wrapper.get<HTMLButtonElement>(previous).element.disabled).toBe(prevDisabled)
            expect(wrapper.get<HTMLButtonElement>(next).element.disabled).toBe(nextDisabled)
        }
        await checkButtons(-1, false, true, true)
        await checkButtons(0, false, true, false)
        await checkButtons(1, true, true, true)
        await checkButtons(1, false, false, false)
        await checkButtons(2, false, false, true)
        await wrapper.get(previous).trigger("click")
        expect(wrapper.emitted("change-episode")).toEqual([[-1, false]])
        expect(wrapper.find(".video-settings").exists()).toBe(false)
        await wrapper.setProps({ episodes: { index: 0, total: 1, pending: false } })
        expect(wrapper.find(next).exists()).toBe(false)
        wrapper.unmount()
    })

    it("连播默认关闭, 开启后仅在本集结束时请求一次, 末集不绕回且换文章不沿用", async () => {
        const { wrapper, state, manager } = mountPlayer()
        const episodes = { index: 0, total: 2, pending: false }
        await wrapper.setProps({ episodes })
        const first = wrapper.get("video")
        await first.trigger("ended")
        expect(wrapper.emitted("change-episode")).toBeUndefined()
        manager.pause()
        await wrapper.get(".settings").trigger("click")
        const [auto, loop] = wrapper.findAll('[role="switch"]')
        await loop.trigger("click")
        expect(state.isLoop).toBe(true)
        await auto.trigger("click")
        expect(state.isLoop).toBe(false)
        await first.trigger("ended")
        await first.trigger("ended")
        expect(wrapper.emitted("change-episode")).toEqual([[1, true, expect.any(Function)]])
        manager.pause()
        manager.setSrc("/b.mp4")
        await wrapper.setProps({ episodes: { ...episodes, index: 1 } })
        await first.trigger("ended")
        expect(state.playStatus).toBe(PlayStatus.PAUSED)
        await wrapper.get("video").trigger("ended")
        expect(wrapper.emitted("change-episode")).toHaveLength(1)
        manager.setPostID("other")
        await wrapper.setProps({ episodes })
        await wrapper.get(".settings").trigger("click")
        expect(wrapper.get('[role="switch"]').attributes("aria-checked")).toBe("false")
        wrapper.unmount()
    })

    it("播放中手动切集请求续播, 受限时停止且不继续自动跳转", async () => {
        vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined)
        const { wrapper, state, manager } = mountPlayer()
        await wrapper.setProps({ episodes: { index: 1, total: 3, pending: false } })
        await wrapper.get(".settings").trigger("click")
        await wrapper.get('[role="switch"]').trigger("click")
        manager.play()
        await wrapper.get('[aria-label="下一集"]').trigger("click")
        expect(wrapper.emitted("change-episode")).toEqual([[1, true, expect.any(Function)]])
        manager.setShowError(true)
        await nextTick()
        expect(state.playStatus).toBe(PlayStatus.PAUSED)
        await wrapper.get("video").trigger("ended")
        await wrapper.get('[aria-label="上一集"]').trigger("click")
        expect(wrapper.emitted("change-episode")).toEqual([
            [1, true, expect.any(Function)],
            [-1, false],
        ])
        wrapper.unmount()
    })

    it("播放中手动点下一集, 进度请求返回前暂停则保留选集但不再自动播放", async () => {
        vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined)
        const { wrapper, manager } = mountPlayer()
        await wrapper.setProps({ episodes: { index: 0, total: 2, pending: false } })
        manager.play()
        await wrapper.get('[aria-label="下一集"]').trigger("click")
        const intent = wrapper.emitted<[1, boolean, () => string]>("change-episode")![0]![2]
        expect(intent()).toBe("play")
        await wrapper.get(".play-pause").trigger("click")
        expect(intent()).toBe("pause")
        wrapper.unmount()
    })

    it.each(["关闭再开启连播", "开启单集循环", "重播本集", "跳回片头", "开始拖动"])("连播等待期间%s, 旧请求不能再换源", async (action) => {
        vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined)
        const { wrapper, manager } = mountPlayer()
        await wrapper.setProps({ episodes: { index: 0, total: 2, pending: false } })
        await wrapper.get(".settings").trigger("click")
        await wrapper.get('[role="switch"]').trigger("click")
        manager.setDuration(90)
        manager.setCurrentTime(90)
        await wrapper.get("video").trigger("ended")
        const intent = wrapper.emitted<[1, boolean, () => string]>("change-episode")![0]![2]
        expect(intent()).toBe("play")
        if (action === "关闭再开启连播") {
            await wrapper.get(".settings").trigger("click")
            const toggle = wrapper.get('[role="switch"]')
            await toggle.trigger("click")
            await toggle.trigger("click")
        } else if (action === "开启单集循环") {
            await wrapper.get(".settings").trigger("click")
            await wrapper.findAll('[role="switch"]')[1]!.trigger("click")
        } else if (action === "重播本集") {
            await wrapper.get(".play-pause").trigger("click")
        } else if (action === "跳回片头") {
            await wrapper.get('input[aria-label="播放进度"]').setValue("0")
        } else {
            manager.setIsDragging(true)
            manager.setIsDragging(false)
        }
        expect(intent()).toBe("cancel")
        wrapper.unmount()
    })

    it("拖动未松手时本集自然结束, 不发起连播, 松手后仍可定位原视频", async () => {
        const { wrapper, manager, state } = mountPlayer()
        await wrapper.setProps({ episodes: { index: 0, total: 2, pending: false } })
        await wrapper.get(".settings").trigger("click")
        await wrapper.get('[role="switch"]').trigger("click")
        const video = wrapper.get("video")
        setReady(video.element, HTMLMediaElement.HAVE_METADATA)
        await video.trigger("loadedmetadata")
        manager.setCurrentTime(89)
        const rail = wrapper.get<HTMLInputElement>('input[aria-label="播放进度"]').element
        rail.getBoundingClientRect = () => new DOMRect(0, 0, 90, 24)
        rail.setPointerCapture = vi.fn()
        rail.dispatchEvent(new PointerEvent("pointerdown", { pointerId: 1, isPrimary: true, clientX: 89 }))
        expect(state.playProgress.isDragging).toBe(true)
        await video.trigger("ended")
        expect(wrapper.emitted("change-episode")).toBeUndefined()
        rail.dispatchEvent(new PointerEvent("pointerup", { pointerId: 1, isPrimary: true, clientX: 12 }))
        await nextTick()
        expect(state.playProgress.isDragging).toBe(false)
        expect(video.element.currentTime).toBe(12)
        expect(state.playStatus).toBe(PlayStatus.PAUSED)
        expect(wrapper.emitted("change-episode")).toBeUndefined()
        wrapper.unmount()
    })

    it("打开和切换字幕或播放设置不改变字幕层的布局属性", async () => {
        const { wrapper } = mountPlayer({
            subtitles: { availableSubtitles: { "zh-CN": { label: "简体中文", src: "blob:zh" } }, selectedSubtitlesLanguage: "disabled" },
        })
        // 等待首次视频绑定结束, 切换媒体时播放器会主动关闭旧设置.
        await nextTick()
        const captions = wrapper.getComponent(VideoSubtitles)
        const layout = () => ({ ...captions.props(), ...captions.vm.$attrs })
        const before = layout()
        const checkPanel = async (title: string) => {
            await wrapper.get(`button[aria-label="${title}"]`).trigger("click")
            expect(wrapper.get(".video-settings").attributes("aria-label")).toBe(title)
            expect(layout()).toEqual(before)
        }
        await checkPanel("字幕设置")
        await checkPanel("播放设置")
        await wrapper.get(".panel-close").trigger("click")
        expect(layout()).toEqual(before)
        wrapper.unmount()
    })

    it("02 HLS 忽略残留直链, 登录恢复和退出时重新鉴权, 同账号令牌轮换不重载", async () => {
        const { wrapper, state } = mountPlayer({ videoID: "m-1", mediaType: MediaTypes.HLS, showError: true, errMsg: "请登录后观看视频。" })
        await nextTick()
        expect(wrapper.get("video").attributes("src")).toBeUndefined()
        expect(loadHls).toHaveBeenCalledTimes(1)
        await wrapper.get("video").trigger("error")
        expect(wrapper.get('[role="alert"]').text()).toBe("请登录后观看视频。")
        user.accessToken = "first"
        user.isLogin = true
        await nextTick()
        expect(loadHls).toHaveBeenCalledTimes(2)
        expect(wrapper.find('[role="alert"]').exists()).toBe(false)
        user.accessToken = "rotated"
        await nextTick()
        expect(loadHls).toHaveBeenCalledTimes(2)
        const oldVideo = wrapper.get("video").element
        user.accessToken = ""
        user.isLogin = false
        await nextTick()
        expect(loadHls).toHaveBeenCalledTimes(3)
        expect(wrapper.get("video").element).not.toBe(oldVideo)
        destroyHls.mockClear()
        state.mediaType = MediaTypes.MP4
        await nextTick()
        expect(destroyHls).toHaveBeenCalledOnce()
        expect(wrapper.get("video").attributes("src")).toBe("/a.mp4")
        user.accessToken = "new"
        await nextTick()
        expect(loadHls).toHaveBeenCalledTimes(3)
        wrapper.unmount()
    })

    it("付费目录切集后保留传入进度, 分片就绪再恢复, 期间 timeupdate 不覆盖历史记录", async () => {
        const { wrapper, manager, state } = mountPlayer({ videoID: "m-1", mediaType: MediaTypes.HLS, hasToc: true })
        await wrapper.get('[aria-label="视频目录"]').trigger("click")
        expect(state.isShowToc).toBe(true)
        const previous = wrapper.get("video").element
        manager.setVideoID("m-2")
        manager.setUserInput(true)
        manager.setCurrentTime(37.5)
        manager.pause()
        await nextTick()
        const video = wrapper.get("video")
        expect(video.element).not.toBe(previous)
        expect(loadHls).toHaveBeenCalledTimes(2)
        setReady(video.element, HTMLMediaElement.HAVE_METADATA)
        await video.trigger("loadedmetadata")
        await video.trigger("timeupdate")
        expect(state.playProgress.currentTime).toBe(37.5)
        expect(video.element.currentTime).toBe(0)
        setReady(video.element, HTMLMediaElement.HAVE_FUTURE_DATA)
        await video.trigger("canplay")
        expect(video.element.currentTime).toBe(37.5)
        expect(state.isUserInput).toBe(false)
        expect(state.playStatus).toBe(PlayStatus.PAUSED)
        video.element.currentTime = 43
        await video.trigger("timeupdate")
        expect(state.playProgress.currentTime).toBe(43)
        wrapper.unmount()
    })

    it("无 ID 的直链只改 src 也会换源, 清除错误和旧进度, 元数据就绪即可定位", async () => {
        const { wrapper, manager, state } = mountPlayer()
        await nextTick()
        const first = wrapper.get("video")
        await first.trigger("error")
        expect(wrapper.get('[role="alert"]').text()).toContain("视频加载失败")
        manager.setCurrentTime(42)
        manager.setSrc("/b.mp4")
        await nextTick()
        const video = wrapper.get("video")
        expect(video.element).not.toBe(first.element)
        expect(video.attributes("src")).toBe("/b.mp4")
        expect(wrapper.find('[role="alert"]').exists()).toBe(false)
        expect(state.playProgress.currentTime).toBe(0)
        manager.setUserInput(true)
        manager.setCurrentTime(32)
        await nextTick()
        setReady(video.element, HTMLMediaElement.HAVE_METADATA, 21.8)
        await video.trigger("loadedmetadata")
        expect(video.element.currentTime).toBe(21.8)
        expect(state.playProgress.currentTime).toBe(21.8)
        expect(getSubtitles).not.toHaveBeenCalled()
        expect(loadHls).not.toHaveBeenCalled()
        wrapper.unmount()
    })

    it("缓冲时不主动中断播放, 用户按暂停后 canplay 不再续播", async () => {
        const { wrapper, state } = mountPlayer()
        const video = wrapper.get("video")
        let paused = true
        Object.defineProperty(video.element, "paused", { get: () => paused })
        video.element.play = vi.fn(async () => {
            paused = false
        })
        video.element.pause = vi.fn(() => {
            paused = true
        })
        await wrapper.get('[aria-label="播放"]').trigger("click")
        expect(video.element.play).toHaveBeenCalledOnce()
        await video.trigger("waiting")
        expect(state.playStatus).toBe(PlayStatus.BUFFERING)
        expect(video.element.pause).not.toHaveBeenCalled()
        await wrapper.get('[aria-label="暂停"]').trigger("click")
        expect(video.element.pause).toHaveBeenCalledOnce()
        await video.trigger("canplay")
        expect(state.playStatus).toBe(PlayStatus.PAUSED)
        expect(video.element.play).toHaveBeenCalledOnce()
        wrapper.unmount()
    })

    it("切源后旧视频的 play 拒绝和延迟事件不会暂停新视频或显示错误", async () => {
        const pending = Promise.withResolvers<void>()
        const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined).mockReturnValueOnce(pending.promise)
        const { wrapper, state, manager } = mountPlayer()
        await nextTick()
        const original = wrapper.get("video")
        await wrapper.get('[aria-label="播放视频"]').trigger("click")
        manager.setSrc("/new.mp4")
        await nextTick()
        expect(play).toHaveBeenCalledTimes(2)
        await original.trigger("ended")
        await original.trigger("error")
        pending.reject(new DOMException("旧视频加载失败", "NotSupportedError"))
        await flushPromises()
        expect(state.playStatus).toBe(PlayStatus.PLAYING)
        expect(wrapper.find('[role="alert"]').exists()).toBe(false)
        wrapper.unmount()
    })

    it("快捷键只处理当前播放器, 不抢占评论输入, 卸载不调用 window.stop", async () => {
        const stop = vi.spyOn(window, "stop")
        // 事件需要从真实节点冒泡到 window, 模拟同一文章中连续放置两个播放器.
        const host = document.createElement("div")
        document.body.append(host)
        const first = mountPlayer({ isShortcutKey: true }, host)
        const second = mountPlayer({}, host)
        const comment = document.createElement("textarea")
        host.append(comment)
        await nextTick()
        expect(pressM(comment)).toBe(true)
        expect(first.state.volume.muted).toBe(false)
        expect(pressM(second.wrapper.element)).toBe(false)
        expect(first.state.volume.muted).toBe(false)
        expect(second.state.volume.muted).toBe(true)
        first.wrapper.unmount()
        second.wrapper.unmount()
        host.remove()
        expect(pressM(document.body)).toBe(true)
        expect(stop).not.toHaveBeenCalled()
    })

    it("同一视频在媒体编辑弹窗刷新字幕后, 播放器较早的响应不会覆盖新字幕, 切集与卸载释放各自的 URL", async () => {
        const pending = Promise.withResolvers<typeof subtitleResponse>()
        getSubtitles.mockReturnValueOnce(pending.promise).mockResolvedValue(subtitleResponse)
        const { wrapper, manager, state } = mountPlayer({ videoID: "m-1" })
        await nextTick()
        manager.setSubtitlesByVideoHashIdAuto()
        await flushPromises()
        expect(getSubtitles.mock.calls).toEqual([
            ["m-1", undefined],
            ["m-1", undefined],
        ])
        expect(state.subtitles.availableSubtitles?.["zh-CN"]?.src).toBe("blob:1")
        expect(state.subtitles.selectedSubtitlesLanguage).toBe("disabled")
        expect(wrapper.find('[aria-label="字幕设置"]').exists()).toBe(true)
        pending.resolve(subtitleResponse)
        await flushPromises()
        expect(revokeObjectURL).toHaveBeenCalledExactlyOnceWith("blob:2")
        expect(state.localVideoSubtitlesURLs).toEqual(["blob:1"])
        expect(state.subtitles.availableSubtitles?.["zh-CN"]?.src).toBe("blob:1")
        manager.setVideoID("m-2")
        await flushPromises()
        expect(getSubtitles).toHaveBeenLastCalledWith("m-2", undefined)
        expect(revokeObjectURL).toHaveBeenNthCalledWith(2, "blob:1")
        expect(state.localVideoSubtitlesURLs).toEqual(["blob:3"])
        wrapper.unmount()
        expect(revokeObjectURL).toHaveBeenNthCalledWith(3, "blob:3")
        expect(state.localVideoSubtitlesURLs).toEqual([])
    })

    it("播放器卸载后才返回的字幕也会释放, 不写回父级状态", async () => {
        const pending = Promise.withResolvers<typeof subtitleResponse>()
        getSubtitles.mockReturnValueOnce(pending.promise)
        const { wrapper, state } = mountPlayer({ videoID: "m-1" })
        await nextTick()
        wrapper.unmount()
        pending.resolve(subtitleResponse)
        await flushPromises()
        expect(revokeObjectURL).toHaveBeenCalledExactlyOnceWith("blob:1")
        expect(state.localVideoSubtitlesURLs).toEqual([])
        expect(state.subtitles.availableSubtitles).toBeUndefined()
    })
})
