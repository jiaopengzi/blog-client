/**
 * FilePath    : blog-client\src\components\common\pay-video\hooks.test.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2026 by jiaopengzi, All Rights Reserved.
 * Description : 付费合集跨账号、断点保护、同源选集与异步补报回归
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { effectScope, nextTick, reactive, ref } from "vue"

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

const save = vi.fn()
const saveEpisode = vi.fn()
vi.mock("@/api/video/upsertUseVideoProgress", () => ({ upsertUserVideoProgressAPI: (args: unknown) => saveEpisode(args) }))
let user = reactive({ isLogin: false, getUserID: "u1" })
vi.mock("@/api/video/upsertUserPostVideoProgress", () => ({ upsertUserPostVideoProgressAPI: (args: unknown) => save(args) }))
vi.mock("@/stores/user", () => ({ useUserStore: () => user }))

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
    user = reactive({ isLogin: false, getUserID: "u1" })
    save.mockReset().mockResolvedValue({ data: { code: ResponseCode.UpsertUserPostVideoProgressSuccess } })
    saveEpisode.mockReset().mockResolvedValue({ data: { code: ResponseCode.UpsertUserVideoProgressSuccess } })
    free.mockReset().mockResolvedValue({ data: { code: ResponseCode.GetVideosIsFreeSuccess, data: [] } })
    history.mockReset().mockResolvedValue({ data: { code: ResponseCode.GetUserPostVideoProgressNoData } })
    progress.mockReset().mockResolvedValue({ data: { code: 0 } })
})

describe("usePayVideo", () => {
    it("06 文件 A/B/A 的默认定位、前后切集和手动选集都保留目标节点", async () => {
        const tree = collection()
        tree[0].file_id_hash = "first"
        const player = usePayVideo(ref(tree), ref("p1"), ref(false))
        await player.fetchData()
        expect(player.currentTreeId.value).toBe(11)
        await player.changeEpisode(1, false)
        await player.changeEpisode(-1, false)
        expect(player.currentTreeId.value).toBe(11)
        await player.changeEpisode(1, true)
        await player.changeEpisode(1, true)
        expect(player.currentTreeId.value).toBe(50)
        await player.switchVideoProgress(tree[1].children![0])
        expect(player.currentTreeId.value).toBe(11)
        await player.switchVideoProgress(tree[0])
        expect(player.currentTreeId.value).toBe(50)
        history.mockResolvedValueOnce(postHistory("first", 45))
        await player.fetchData()
        expect(player.currentTreeId.value).toBe(11)
        expect(player.state.playProgress.currentTime).toBe(45)
    })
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

const tick = () => vi.advanceTimersByTimeAsync(5000)

describe("登录后的进度保护与保存", () => {
    let scope: ReturnType<typeof effectScope>
    beforeEach(() => {
        vi.useFakeTimers()
        user.isLogin = true
        scope = effectScope()
    })
    afterEach(() => {
        scope.stop()
        vi.useRealTimers()
    })

    const setup = async (tree = collection()) => {
        const postId = ref("p1")
        const player = scope.run(() => usePayVideo(ref(tree), postId, ref(false)))!
        await player.fetchData()
        const position = (time: number) => {
            player.manager.setDuration(600)
            player.manager.setCurrentTime(time)
            player.manager.setUserInput(false)
        }
        return { ...player, position, postId }
    }

    it("02 换号同步清空旧媒体和在途选集, 新账号无需等待旧账号的上报", async () => {
        const player = await setup()
        const writing = Promise.withResolvers<unknown>()
        save.mockReturnValueOnce(writing.promise)
        player.position(52)
        await tick()
        const old = Promise.withResolvers<unknown>()
        progress.mockReturnValueOnce(old.promise)
        const switching = player.changeEpisode(1, true)
        history.mockResolvedValueOnce(postHistory("last", 36))
        user.getUserID = "u2"
        expect(player.state.videoID).toBe("")
        await vi.advanceTimersByTimeAsync(0)
        expect(player.state.videoID).toBe("last")
        player.position(60)
        await tick()
        expect(save.mock.calls.map(([data]) => data.last_watch_time_at)).toEqual([52, 60])
        old.resolve(episodeHistory("middle", 15))
        writing.resolve({ data: { code: ResponseCode.UpsertUserPostVideoProgressSuccess } })
        await switching
        expect(player.state.videoID).toBe("last")
    })

    it("04 同文件从第 1 集跳到第 3 集保留实时 120 秒, 不读回 30 秒旧历史", async () => {
        const tree = collection()
        tree[0] = { ...tree[1].children![0]!, id: 50, video_order: 15 }
        history.mockResolvedValueOnce(postHistory("first", 30))
        progress.mockResolvedValueOnce(episodeHistory("first", 30))
        const player = await setup(tree)
        player.position(120)
        await player.switchVideoProgress(tree[0]!)
        expect(player.currentTreeId.value).toBe(50)
        expect(player.state.playProgress.currentTime).toBe(120)
        expect(progress).not.toHaveBeenCalled()
        await tick()
        expect(save.mock.calls.map(([data]) => data.last_watch_time_at)).toEqual([120])
    })

    it("05 合集历史属于其他集时单独保存临时播放, 保护两份历史", async () => {
        history.mockRejectedValueOnce(new Error("断网")).mockResolvedValue(postHistory("middle", 90))
        progress.mockResolvedValueOnce(episodeHistory("first", 45))
        const player = await setup()
        player.position(7)
        await tick()
        expect(saveEpisode).not.toHaveBeenCalled()
        player.position(150)
        await tick()
        expect(saveEpisode).toHaveBeenCalledExactlyOnceWith({ file_id_hash: "first", last_watch_time_at: 150 })
        expect(save).not.toHaveBeenCalled()
    })

    it("05 切集补报期间才找回历史, 仍保存旧集快照", async () => {
        history.mockRejectedValueOnce(new Error("断网"))
        const player = await setup()
        const read = Promise.withResolvers<unknown>()
        history.mockReturnValueOnce(read.promise)
        player.position(7)
        await player.changeEpisode(1, false)
        read.resolve({ data: { code: ResponseCode.GetUserPostVideoProgressNoData } })
        await vi.advanceTimersByTimeAsync(0)
        expect(save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ last_watch_file_id_hash: "first", last_watch_time_at: 7 }))
    })

    it("07 上报未完成时仍可切集并快速切回最新快照", async () => {
        const player = await setup()
        const writing = Promise.withResolvers<unknown>()
        save.mockReturnValueOnce(writing.promise)
        player.position(33)
        await tick()
        player.position(36)
        progress.mockResolvedValueOnce(episodeHistory("middle", 9))
        await player.changeEpisode(1, false)
        expect(player.state.videoID).toBe("middle")
        await player.changeEpisode(-1, false)
        expect(player.state.playProgress.currentTime).toBe(36)
        expect(progress).toHaveBeenCalledOnce()
        writing.resolve({ data: { code: ResponseCode.UpsertUserPostVideoProgressSuccess } })
        await vi.advanceTimersByTimeAsync(0)
        expect(save.mock.calls.map(([data]) => data.last_watch_time_at)).toEqual([33, 36])
    })

    it("08 重复引用被拒绝的 HLS, 保留购买提示与暂停状态", async () => {
        const tree = collection()
        tree[0] = { ...tree[1].children![2]!, id: 50, video_order: 15 }
        history.mockResolvedValueOnce(postHistory("middle", 0))
        const player = await setup(tree)
        player.manager.setShowError(true)
        player.manager.setErrMsg("付费视频未购买")
        await player.changeEpisode(1, true)
        expect(player.currentTreeId.value).toBe(50)
        expect(player.state).toMatchObject({ showError: true, errMsg: "付费视频未购买", playStatus: PlayStatus.PAUSED })
    })

    it("01 单集读取失败后重试, 原断点 80 秒不被 9 秒覆盖, 播放追上后继续保存", async () => {
        const player = await setup()
        progress.mockRejectedValueOnce(new Error("断网")).mockResolvedValueOnce(episodeHistory("middle", 80))
        await player.changeEpisode(1, true)
        player.position(9)
        await tick()
        expect(progress).toHaveBeenCalledTimes(2)
        expect(save).not.toHaveBeenCalled()
        player.position(81)
        await tick()
        expect(save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ last_watch_time_at: 81 }))
    })

    it("01 文章历史异常且重试后属于其他集, 不覆盖原集断点", async () => {
        history.mockRejectedValueOnce(new Error("请求中断")).mockResolvedValue(postHistory("middle", 90))
        const player = await setup()
        player.position(16)
        await tick()
        expect(save).not.toHaveBeenCalled()
        expect(player.state.videoID).toBe("first")
    })

    it("01 权限异常和串集的响应不视为无历史, 明确无记录才解除保护", async () => {
        const player = await setup()
        progress
            .mockResolvedValueOnce({ data: { code: ResponseCode.VideoHasNoPay } })
            .mockResolvedValueOnce(episodeHistory("other", 19))
            .mockResolvedValueOnce({ data: { code: ResponseCode.GetUserVideoProgressNoData, data: null } })
        await player.changeEpisode(1, true)
        player.position(8)
        await tick()
        expect(save).not.toHaveBeenCalled()
        player.manager.setShowError(true)
        await tick()
        expect(save).not.toHaveBeenCalled()
        player.manager.setShowError(false)
        await tick()
        expect(save).toHaveBeenCalledOnce()
    })

    it("05 不同视频秒数相近仍上报, 请求异常及非成功码均可在原位重试", async () => {
        const player = await setup()
        player.position(92)
        await tick()
        progress.mockResolvedValueOnce(episodeHistory("middle", 91))
        await player.changeEpisode(1, false)
        player.position(92)
        save.mockRejectedValueOnce(new Error("断网")).mockResolvedValueOnce({ data: { code: 0 } })
        await tick()
        await tick()
        await tick()
        await tick()
        expect(save.mock.calls.map(([data]) => data.last_watch_file_id_hash)).toEqual(["first", "middle", "middle", "middle"])
    })

    it("05 暂停补报失败后即使与上次成功位置只差 1 秒, 仍在原位重试", async () => {
        const player = await setup()
        player.position(30)
        player.manager.play()
        await tick()
        save.mockRejectedValueOnce(new Error("断网"))
        player.position(31)
        player.manager.pause()
        await nextTick()
        await tick()
        expect(save.mock.calls.map(([d]) => d.last_watch_time_at)).toEqual([30, 31, 31])
    })

    it("05 暂停、切集、换文章与卸载补报快照, 不使用新文章 ID 保存旧集", async () => {
        const player = await setup()
        player.position(10)
        player.manager.play()
        await nextTick()
        player.manager.pause()
        await nextTick()
        expect(save).toHaveBeenCalledOnce()
        player.position(11)
        progress.mockResolvedValueOnce(episodeHistory("middle", 12))
        await player.changeEpisode(1, false)
        player.position(12)
        player.postId.value = "p2"
        await player.setCurrentVideoProgress("p2")
        player.position(13)
        scope.stop()
        await tick()
        expect(save.mock.calls.map(([d]) => [d.post_id, d.last_watch_file_id_hash, d.last_watch_time_at])).toEqual([
            ["p1", "first", 10],
            ["p1", "first", 11],
            ["p1", "middle", 12],
            ["p2", "first", 13],
        ])
    })

    it("05 离页时串行补报最新位置, 不能让慢请求覆盖新进度", async () => {
        const player = await setup()
        const pending = Promise.withResolvers<unknown>()
        save.mockReturnValueOnce(pending.promise)
        player.position(40)
        await tick()
        player.position(43)
        window.dispatchEvent(new Event("pagehide"))
        expect(save).toHaveBeenCalledOnce()
        pending.resolve({ data: { code: ResponseCode.UpsertUserPostVideoProgressSuccess } })
        await tick()
        expect(save.mock.calls.map(([d]) => d.last_watch_time_at)).toEqual([40, 43])
    })

    it("05 登录恢复后启用定时保存, 退出时丢弃旧账号的排队写入", async () => {
        user.isLogin = false
        const player = await setup()
        player.position(55)
        await tick()
        expect(save).not.toHaveBeenCalled()
        user.isLogin = true
        await vi.advanceTimersByTimeAsync(0)
        player.position(60)
        const pending = Promise.withResolvers<unknown>()
        save.mockReturnValueOnce(pending.promise)
        await tick()
        player.position(65)
        window.dispatchEvent(new Event("pagehide"))
        user.isLogin = false
        pending.resolve({ data: { code: ResponseCode.UpsertUserPostVideoProgressSuccess } })
        await tick()
        expect(save).toHaveBeenCalledOnce()
    })
})
