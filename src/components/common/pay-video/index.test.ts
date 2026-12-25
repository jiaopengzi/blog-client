/**
 * FilePath    : blog-client\src\components\common\pay-video\index.test.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2026 by jiaopengzi, All Rights Reserved.
 * Description : 付费播放器目录搜索、权限、选集撤销及异步连播意图回归
 */

import { flushPromises, mount } from "@vue/test-utils"
import { beforeEach, expect, it, vi } from "vitest"

import { ResponseCode } from "@/api/response"
import { MediaTypes } from "@/components/player"

import PayVideo from "./index.vue"

// 只模拟网络、登录和水印, 让目录、播放器和进度管理器实际共享同一份状态.
const free = vi.fn()
const history = vi.fn()
const episodeProgress = vi.fn()
vi.mock("@/stores/user", () => ({ useUserStore: () => ({ isLogin: false, accessToken: "" }) }))
vi.mock("@/components/hooks/useVideoWatermark", () => ({ useVideoWatermark: () => {} }))
vi.mock("@/api/video/getSubtitles", () => ({ getSubtitlesAPI: async () => ({ data: { code: ResponseCode.GetVideoSubtitlesSuccess, data: {} } }) }))
vi.mock("@/api/video/getVideosIsFree", () => ({ getVideosIsFreeAPI: (args: unknown) => free(args) }))
vi.mock("@/api/video/getUserPostVideoProgress", () => ({ getUserPostVideoProgressAPI: (args: unknown) => history(args) }))
vi.mock("@/api/video/getUserVideoProgress", () => ({ getUserVideoProgressAPI: (args: unknown) => episodeProgress(args) }))

beforeEach(() => {
    vi.clearAllMocks()
    free.mockResolvedValue({
        data: {
            code: ResponseCode.GetVideosIsFreeSuccess,
            data: [
                { file_id_hash: "first", is_free: true },
                { file_id_hash: "second", is_free: false },
            ],
        },
    })
    history.mockResolvedValue({
        data: { code: ResponseCode.GetUserPostVideoProgressSuccess, data: { last_watch_file_id_hash: "first", last_watch_time_at: 6 } },
    })
    episodeProgress.mockResolvedValue({ data: { code: ResponseCode.GetUserVideoProgressSuccess, data: { file_id_hash: "second", last_watch_time_at: 17 } } })
})

const makeToc = () => [
    {
        id: 1,
        label: "章节",
        is_chapter: true,
        children: [
            { id: 2, label: "导读", is_chapter: false, video_order: 1, video_type: MediaTypes.MP4, file_id_hash: "first", video_src: "/first.mp4" },
            { id: 3, label: "示范", is_chapter: false, video_order: 2, video_type: MediaTypes.MP4, file_id_hash: "second", video_src: "/second.mp4" },
        ],
    },
]

// jsdom 不会读取媒体元数据. 模拟真实播放器完成初始断点定位后, 再发送播放和结束事件.
const loadVideo = (video: HTMLVideoElement) => {
    Object.defineProperties(video, { readyState: { value: HTMLMediaElement.HAVE_METADATA }, duration: { value: 80 } })
    video.dispatchEvent(new Event("loadedmetadata"))
}

it("目录搜索不重载权限与进度, 选集后沿用原视频 ID 恢复历史进度并同步下方选集", async () => {
    const wrapper = mount(PayVideo, { attachTo: document.body, props: { postId: "post-1", isPaid: false, toc: makeToc() } })
    try {
        await flushPromises()
        expect(wrapper.get("video").attributes("src")).toBe("/first.mp4")
        await wrapper.get(".settings").trigger("click")
        await wrapper.get('button[aria-label="视频目录"]').trigger("click")
        expect(wrapper.find(".video-settings").exists()).toBe(false)
        expect(wrapper.get(".episode[aria-current]").text()).toContain("导读")
        const input = wrapper.get('input[type="search"]')
        await input.setValue("示范")
        expect(wrapper.findAll(".episode")).toHaveLength(1)
        expect(wrapper.find(".episode .lock").exists()).toBe(true)
        expect(wrapper.findAll(".episode-list .episode-index")).toHaveLength(2)
        expect(episodeProgress).not.toHaveBeenCalled()
        await wrapper.get(".episode").trigger("click")
        await flushPromises()
        expect(free).toHaveBeenCalledOnce()
        expect(history).toHaveBeenCalledOnce()
        expect(episodeProgress).toHaveBeenCalledExactlyOnceWith({ file_id_hash: "second" })
        expect(wrapper.find(".video-toc").exists()).toBe(false)
        const video = wrapper.get("video")
        expect(video.attributes("src")).toBe("/second.mp4")
        Object.defineProperties(video.element, { readyState: { value: HTMLMediaElement.HAVE_METADATA }, duration: { value: 80 } })
        await video.trigger("loadedmetadata")
        expect(video.element.currentTime).toBe(17)
        expect(wrapper.get(".episode-item-active .episode-index").text()).toBe("2")
        expect(wrapper.get(".play-pause").attributes("aria-label")).toBe("播放")
    } finally {
        wrapper.unmount()
    }
})

it.each(["集数栏", "目录"])("06 %s 重新选择原集时撤销未完成的切集", async (entry) => {
    const wrapper = mount(PayVideo, { props: { postId: "post-1", isPaid: true, toc: makeToc() } })
    try {
        await flushPromises()
        const response = Promise.withResolvers<unknown>()
        episodeProgress.mockReturnValueOnce(response.promise)
        await wrapper.findAll(".episode-list > div")[1]!.trigger("click")
        if (entry === "目录") {
            await wrapper.get('button[aria-label="视频目录"]').trigger("click")
            await wrapper.get(".episode[aria-current]").trigger("click")
        } else await wrapper.get(".episode-item-active").trigger("click")
        response.resolve({ data: { code: ResponseCode.GetUserVideoProgressNoData } })
        await flushPromises()
        expect(episodeProgress).toHaveBeenCalledOnce()
        expect(wrapper.get("video").attributes("src")).toBe("/first.mp4")
        expect(wrapper.get('[aria-label="下一集"]').attributes("disabled")).toBeUndefined()
    } finally {
        wrapper.unmount()
    }
})

it("打开自动播放后结束事件只切一次, 先换节点再播放, 最后一集不回绕, 下方手动选集仍暂停", async () => {
    const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined)
    const wrapper = mount(PayVideo, { props: { postId: "post-1", isPaid: true, toc: makeToc() } })
    try {
        await flushPromises()
        const previous = wrapper.get<HTMLButtonElement>('button[aria-label="上一集"]')
        const next = wrapper.get<HTMLButtonElement>('button[aria-label="下一集"]')
        expect(previous.element.disabled).toBe(true)
        expect(next.element.disabled).toBe(false)
        await wrapper.get(".settings").trigger("click")
        const autoNext = wrapper.get('button[role="switch"]')
        expect(autoNext.text()).toBe("自动播放下一集")
        await autoNext.trigger("click")
        await wrapper.get(".settings").trigger("click")
        const first = wrapper.get("video")
        loadVideo(first.element)
        first.element.dispatchEvent(new Event("ended"))
        first.element.dispatchEvent(new Event("ended"))
        await flushPromises()
        expect(episodeProgress).toHaveBeenCalledExactlyOnceWith({ file_id_hash: "second" })
        const second = wrapper.get("video")
        expect(second.element).not.toBe(first.element)
        expect(second.attributes("src")).toBe("/second.mp4")
        expect(play).toHaveBeenCalledOnce()
        expect(play.mock.contexts[0]).toBe(second.element)
        expect(previous.element.disabled).toBe(false)
        expect(next.element.disabled).toBe(true)
        loadVideo(second.element)
        await second.trigger("ended")
        expect(episodeProgress).toHaveBeenCalledOnce()
        await wrapper.get(".episode-list .episode-item-paid").trigger("click")
        await flushPromises()
        expect(wrapper.get("video").attributes("src")).toBe("/first.mp4")
        expect(wrapper.get(".play-pause").attributes("aria-label")).toBe("播放")
        expect(play).toHaveBeenCalledOnce()
    } finally {
        wrapper.unmount()
        play.mockRestore()
    }
})

it.each(["pause", "disable", "replay"])("02 读断点期间 %s 时尊重最新操作", async (action) => {
    const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined)
    const wrapper = mount(PayVideo, { props: { postId: "post-1", isPaid: true, toc: makeToc() } })
    try {
        await flushPromises()
        const first = wrapper.get("video")
        loadVideo(first.element)
        const response = Promise.withResolvers<unknown>()
        episodeProgress.mockReturnValueOnce(response.promise)
        if (action === "pause") {
            await wrapper.get(".play-pause").trigger("click")
            await wrapper.get('[aria-label="下一集"]').trigger("click")
            await wrapper.get(".play-pause").trigger("click")
        } else {
            await wrapper.get(".settings").trigger("click")
            await wrapper.get('[role="switch"]').trigger("click")
            await first.trigger("ended")
            if (action === "disable") {
                await wrapper.get(".settings").trigger("click")
                await wrapper.get('[role="switch"]').trigger("click")
            } else await wrapper.get(".play-pause").trigger("click")
        }
        expect(episodeProgress).toHaveBeenCalledOnce()
        play.mockClear()
        response.resolve({ data: { code: ResponseCode.GetUserVideoProgressNoData } })
        await flushPromises()
        expect(wrapper.get("video").attributes("src")).toBe(action === "pause" ? "/second.mp4" : "/first.mp4")
        expect(play).not.toHaveBeenCalled()
        expect(wrapper.get('[aria-label="下一集"]').attributes("disabled") !== undefined).toBe(action === "pause")
    } finally {
        wrapper.unmount()
        play.mockRestore()
    }
})
