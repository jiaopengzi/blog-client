/**
 * FilePath    : blog-client\src\components\common\media-edit\media-show\__tests__\index.test.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2026 by jiaopengzi, All Rights Reserved.
 * Description : MediaShow 组件测试, 覆盖弹窗切源、跨图片重挂和旧 HLS 错误隔离
 */

import { enableAutoUnmount, mount } from "@vue/test-utils"
import { afterEach, describe, expect, it, vi } from "vitest"
import { nextTick, reactive } from "vue"

import VideoPlayer, { PlayerStateManager } from "@/components/player"

import MediaShow from "../index.vue"
import type { MediaShowProps } from "../types"

// 保留编辑弹窗和播放器使用的真实共享状态, 只替换水印、登录和媒体加载.
vi.mock("@/components/hooks/useVideoWatermark", () => ({
    useVideoWatermark: vi.fn(),
}))
vi.mock("@/stores/user", () => ({ useUserStore: () => ({ accessToken: "" }) }))
vi.mock("@/api/video/getSubtitles", () => ({ getSubtitlesAPI: async () => ({ data: { code: 0 } }) }))
vi.mock("@/components/player/hooks/hls", () => ({
    useHls: () => ({ hls: { value: null }, loadHls: vi.fn(), destroyHls: vi.fn() }),
}))

enableAutoUnmount(afterEach)
const managerMocks = {
    setVideoID: vi.spyOn(PlayerStateManager.prototype, "setVideoID"),
    setMediaType: vi.spyOn(PlayerStateManager.prototype, "setMediaType"),
    setSrc: vi.spyOn(PlayerStateManager.prototype, "setSrc"),
    stop: vi.spyOn(PlayerStateManager.prototype, "stop"),
    setCurrentTime: vi.spyOn(PlayerStateManager.prototype, "setCurrentTime"),
}

const createVideoData = (overrides: Partial<MediaShowProps> = {}): MediaShowProps => ({
    file_id: "1",
    file_name: "hash-aaa.mp4",
    file_type: "video/mp4",
    file_url: "http://media.test/hash-aaa.mp4",
    thumbnail: "",
    file_name_display: "aaa",
    description: "",
    file_id_hash: "hash-aaa",
    is_free: false,
    is_generate_hls: false,
    subtitles_language_list: [],
    ...overrides,
})

const mountComponent = (data: MediaShowProps, hashId: string) => {
    return mount(MediaShow, {
        props: {
            hashId,
            data,
            updateSubtitlesTimestamp: 0,
        },
        global: {
            stubs: {
                // j-icon 为全局组件(由 plugins/directives.ts 注册), 测试环境以空桩替代避免解析告警
                "j-icon": true,
            },
        },
    })
}

describe("MediaShow 编辑弹窗视频切换 (bug01)", () => {
    afterEach(() => {
        Object.values(managerMocks).forEach((mock) => mock.mockClear())
    })

    it("挂载视频文件时初始化播放源", () => {
        const data = createVideoData()
        mountComponent(data, "hash-aaa")

        expect(managerMocks.setVideoID).toHaveBeenCalledWith("hash-aaa")
        expect(managerMocks.setMediaType).toHaveBeenCalledWith("mp4")
        expect(managerMocks.setSrc).toHaveBeenCalledWith("http://media.test/hash-aaa.mp4")
    })

    it("切换到下一个视频时重设播放源与进度", async () => {
        // 模拟父组件 updateForm: data 原地更新 + hashId prop 更新
        const data = reactive(createVideoData())
        const wrapper = mountComponent(data, "hash-aaa")

        Object.assign(data, createVideoData({ file_id: "2", file_name: "hash-bbb.mp4", file_url: "http://media.test/hash-bbb.mp4", file_id_hash: "hash-bbb" }))
        await wrapper.setProps({ hashId: "hash-bbb" })
        await nextTick()

        expect(managerMocks.setVideoID).toHaveBeenLastCalledWith("hash-bbb")
        expect(managerMocks.setSrc).toHaveBeenLastCalledWith("http://media.test/hash-bbb.mp4")
        // 新媒体不继承上一条视频的播放状态与播放位置
        expect(managerMocks.stop).toHaveBeenCalled()
        expect(managerMocks.setCurrentTime).toHaveBeenCalledWith(0)
    })

    it("从直链视频切换到 HLS 视频时切换媒体类型并清空直链", async () => {
        const data = reactive(createVideoData())
        const wrapper = mountComponent(data, "hash-aaa")

        Object.assign(
            data,
            createVideoData({
                file_id: "2",
                file_name: "hash-ccc.mp4",
                file_url: "http://media.test/hash-ccc.mp4",
                file_id_hash: "hash-ccc",
                is_generate_hls: true,
            }),
        )
        await wrapper.setProps({ hashId: "hash-ccc" })
        await nextTick()

        expect(managerMocks.setVideoID).toHaveBeenLastCalledWith("hash-ccc")
        expect(managerMocks.setMediaType).toHaveBeenLastCalledWith("hls")
        expect(managerMocks.setSrc).toHaveBeenLastCalledWith("")
    })

    it.each([false, true])("HLS 报错后切换到有效直链可播放, 途中切到图片 = %s", async (viaImage) => {
        const data = reactive(createVideoData({ is_generate_hls: true }))
        const wrapper = mountComponent(data, "hash-aaa")
        const state = wrapper.getComponent(VideoPlayer).props("playerState")
        state.showError = true
        state.errMsg = "视频不存在。"
        // HLS 的资源身份由 hashId 确定. 同源元数据刷新不能把当前错误清掉.
        data.file_url = "/updated.mp4"
        await nextTick()
        expect(wrapper.get('[role="alert"]').text()).toBe("视频不存在。")
        if (viaImage) {
            data.file_type = "image/png"
            await wrapper.setProps({ hashId: "image-1" })
            expect(wrapper.find("video").exists()).toBe(false)
        }
        Object.assign(data, createVideoData({ file_url: "/b.mp4", file_id_hash: "hash-bbb" }))
        await wrapper.setProps({ hashId: "hash-bbb" })
        expect(state.showError).toBe(false)
        expect(state.errMsg).toBe("")
        expect(wrapper.find('[role="alert"]').exists()).toBe(false)
        const video = wrapper.get("video").element
        expect(video.getAttribute("src")).toBe("/b.mp4")
        video.play = vi.fn(async () => {})
        await wrapper.get(".play-pause").trigger("click")
        expect(video.play).toHaveBeenCalledOnce()
    })
})
