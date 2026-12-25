/**
 * FilePath    : blog-client\src\components\common\pay-video\hooks.test.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2026 by jiaopengzi, All Rights Reserved.
 * Description : 付费合集初始化, 非连续集号, 自动续播与过期请求回归
 */

import { beforeEach, describe, expect, it, vi } from "vitest"
import { effectScope, nextTick, ref } from "vue"

import type { PostVideoTocTree } from "@/api/post/common"
import { ResponseCode } from "@/api/response"
import { MediaTypes, PlayStatus } from "@/components/player"

import { usePayVideo } from "./hooks"

vi.mock("@/components/hooks/useVideoWatermark", () => ({
    useVideoWatermark: vi.fn(),
}))

const free = vi.fn()
const history = vi.fn()
const progress = vi.fn()
vi.mock("@/api/video/getVideosIsFree", () => ({ getVideosIsFreeAPI: (args: unknown) => free(args) }))
vi.mock("@/api/video/getUserPostVideoProgress", () => ({ getUserPostVideoProgressAPI: (args: unknown) => history(args) }))
vi.mock("@/api/video/getUserVideoProgress", () => ({ getUserVideoProgressAPI: (args: unknown) => progress(args) }))

vi.mock("@/api/video/upsertUserPostVideoProgress", () => ({
    upsertUserPostVideoProgressAPI: vi.fn(),
}))

vi.mock("@/stores/user", () => ({
    useUserStore: () => ({
        isLogin: false,
    }),
}))

const collection = (): PostVideoTocTree[] => [
    { id: 50, label: "结尾", video_order: 15, file_id_hash: "last", is_chapter: false },
    {
        id: 10,
        label: "章节",
        is_chapter: true,
        children: [
            {
                id: 11,
                label: "入门",
                video_order: 2,
                file_id_hash: "first",
                video_type: MediaTypes.MP4,
                video_src: "/first.mp4",
                poster: "/first.png",
                is_chapter: false,
            },
            { id: 12, label: "未绑定", video_order: 3, is_chapter: false },
            { id: 13, label: "进阶", video_order: 7, file_id_hash: "middle", is_chapter: false, is_free: false },
        ],
    },
]

const episodeHistory = (hash: string, time: number) => ({
    data: { code: ResponseCode.GetUserVideoProgressSuccess, data: { file_id_hash: hash, last_watch_time_at: time } },
})
const postHistory = (hash: string, time: number) => ({
    data: { code: ResponseCode.GetUserPostVideoProgressSuccess, data: { last_watch_file_id_hash: hash, last_watch_time_at: time } },
})

beforeEach(() => {
    free.mockReset().mockResolvedValue({ data: { code: ResponseCode.GetVideosIsFreeSuccess, data: [] } })
    history.mockReset().mockResolvedValue({ data: { code: ResponseCode.GetUserPostVideoProgressNoData } })
    progress.mockReset().mockResolvedValue({ data: { code: 0 } })
})

describe("usePayVideo", () => {
    it("管理员视频预览会将 isAdmin 写入播放器状态", () => {
        const { state } = usePayVideo(ref([]), ref("post-1"), ref(true))

        expect(state.isAdmin).toBe(true)
        expect(state.postId).toBe("post-1")
    })

    it("非管理员视频预览默认不启用管理员接口", () => {
        const { state } = usePayVideo(ref([]), ref("post-1"), ref(false))

        expect(state.isAdmin).toBe(false)
        expect(state.postId).toBe("post-1")
    })

    it("postId 为空时也会默认选中首个视频", async () => {
        const treeList = ref([
            {
                id: 1,
                label: "章节",
                is_chapter: true,
                children: [
                    {
                        id: 2,
                        label: "第一集",
                        is_chapter: false,
                        file_id_hash: "m-13-8e72860c",
                        video_order: 1,
                    },
                ],
            },
        ])

        const { state, fetchData, episodes } = usePayVideo(treeList, ref(""), ref(true))

        await fetchData()

        expect(state.videoID).toBe("m-13-8e72860c")
        expect(state.playStatus).toBe("paused")
        expect(episodes.value).toBeUndefined()
        expect(history).not.toHaveBeenCalled()
    })

    it("集号按原顺序索引, 跳过未绑定节点, 首末不越界, 收费集仍走原 HLS 并恢复历史", async () => {
        const { state, fetchData, episodes, changeEpisode, currentTreeId, currentVideoOrder } = usePayVideo(ref(collection()), ref("p1"), ref(false))
        const init = fetchData()
        expect(episodes.value).toEqual({ index: -1, total: 3, pending: true })
        await changeEpisode(1, true)
        await init
        expect(state).toMatchObject({ videoID: "first", poster: "/first.png", src: "/first.mp4" })
        expect(episodes.value).toEqual({ index: 0, total: 3, pending: false })
        await changeEpisode(-1, true)
        expect(progress).not.toHaveBeenCalled()
        progress.mockResolvedValueOnce(episodeHistory("middle", 19.5))
        await changeEpisode(1, true)
        expect(progress).toHaveBeenCalledExactlyOnceWith({ file_id_hash: "middle" })
        expect(currentTreeId.value).toBe(13)
        expect(currentVideoOrder.value).toBe(7)
        expect(state).toMatchObject({
            videoID: "middle",
            poster: "",
            src: "",
            mediaType: MediaTypes.HLS,
            playProgress: { currentTime: 19.5 },
            playStatus: PlayStatus.PLAYING,
            isUserInput: true,
            postId: "p1",
            isAdmin: false,
        })
        await changeEpisode(1, false)
        expect(episodes.value).toEqual({ index: 2, total: 3, pending: false })
        expect(state).toMatchObject({ videoID: "last", playStatus: PlayStatus.PAUSED })
        await changeEpisode(1, true)
        expect(progress).toHaveBeenCalledTimes(2)
        await changeEpisode(-1, false)
        expect(state).toMatchObject({ videoID: "middle", playStatus: PlayStatus.PAUSED })
    })

    it("等待进度时忽略连续点击, 手选可以替换连播请求, 迟到的响应不能反向播放", async () => {
        const { state, fetchData, episodes, switchVideoProgress, changeEpisode } = usePayVideo(ref(collection()), ref("p1"), ref(false))
        await fetchData()
        const old = Promise.withResolvers<ReturnType<typeof episodeHistory>>()
        progress.mockReturnValueOnce(old.promise).mockResolvedValueOnce(episodeHistory("last", 12))
        const switching = changeEpisode(1, true)
        expect(episodes.value?.pending).toBe(true)
        await changeEpisode(1, true)
        expect(progress).toHaveBeenCalledOnce()
        await switchVideoProgress("last")
        old.resolve(episodeHistory("middle", 17))
        await switching
        expect(episodes.value).toEqual({ index: 2, total: 3, pending: false })
        expect(state).toMatchObject({ videoID: "last", playProgress: { currentTime: 12 }, playStatus: PlayStatus.PAUSED })
    })

    it("切换文章后复用目录, 旧请求及其失败回退都不能覆盖新文章的断点", async () => {
        const postId = ref("p1")
        const { state, fetchData, episodes, changeEpisode, setCurrentVideoProgress } = usePayVideo(ref(collection()), postId, ref(false))
        await fetchData()
        const old = Promise.withResolvers<ReturnType<typeof episodeHistory>>()
        progress.mockReturnValueOnce(old.promise)
        const switching = changeEpisode(1, true)
        postId.value = "p2"
        expect(state.videoID).toBe("")
        history.mockResolvedValueOnce(postHistory("last", 44))
        await setCurrentVideoProgress(postId.value)
        old.reject(new Error("旧文章的进度请求中止"))
        await switching
        expect(free).toHaveBeenCalledOnce()
        expect(episodes.value?.pending).toBe(false)
        expect(state).toMatchObject({ postId: "p2", videoID: "last", playProgress: { currentTime: 44 }, playStatus: PlayStatus.PAUSED })
    })

    it("初始化进度和单集进度失败时都从零开始, 接口返回另一集的时间不能串集", async () => {
        const { state, fetchData, episodes, changeEpisode } = usePayVideo(ref(collection()), ref("p1"), ref(false))
        history.mockRejectedValueOnce(new Error("连接中断"))
        await fetchData()
        expect(state.videoID).toBe("first")
        progress.mockRejectedValueOnce(new Error("连接中断")).mockResolvedValueOnce(episodeHistory("middle", 88))
        await changeEpisode(1, true)
        expect(state).toMatchObject({ videoID: "middle", playProgress: { currentTime: 0 }, playStatus: PlayStatus.PLAYING })
        await changeEpisode(1, false)
        expect(state).toMatchObject({ videoID: "last", playProgress: { currentTime: 0 }, playStatus: PlayStatus.PAUSED })
        expect(episodes.value?.pending).toBe(false)
    })

    it("新目录替换后不写入旧免费标记, 卸载后不再触发连播", async () => {
        const list = ref(collection())
        const scope = effectScope()
        const { fetchData, changeEpisode, state } = scope.run(() => usePayVideo(list, ref("p1"), ref(false)))!
        const old = Promise.withResolvers<unknown>()
        free.mockReturnValueOnce(old.promise)
        const init = fetchData()
        list.value = collection()
        await fetchData()
        old.resolve({ data: { code: ResponseCode.GetVideosIsFreeSuccess, data: [{ file_id_hash: "middle", is_free: true }] } })
        await init
        expect(list.value[1].children?.[2].is_free).toBe(false)
        expect(history).toHaveBeenCalledOnce()
        const pending = Promise.withResolvers<unknown>()
        progress.mockReturnValueOnce(pending.promise)
        const switching = changeEpisode(1, true)
        scope.stop()
        pending.resolve(episodeHistory("middle", 11))
        await switching
        await nextTick()
        expect(state).toMatchObject({ videoID: "first", playStatus: PlayStatus.PAUSED })
    })
})
