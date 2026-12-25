/**
 * FilePath    : blog-client\src\components\common\pay-video\hooks.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2025 by jiaopengzi, All Rights Reserved.
 * Description : 付费合集权限标记、跨账号断点隔离、同源选集和可撤销的连续播放
 */

import { computed, nextTick, onScopeDispose, type Ref, ref, watch } from "vue"

import type { PostVideoTocTree } from "@/api/post/common"
import { ResponseCode } from "@/api/response"
import { getUserPostVideoProgressAPI } from "@/api/video/getUserPostVideoProgress"
import { getVideosIsFreeAPI, type GetVideosIsFreeRequest, type GetVideosIsFreeResponse } from "@/api/video/getVideosIsFree"
import { useVideoWatermark } from "@/components/hooks/useVideoWatermark"
import { MediaTypes, PlayerStateManager, PlayStatus } from "@/components/player"

import type { VideoTocMapByFileIdHash, VideoTocMapByOrder } from "../video-toc-tree-base"
import { useVideoTocTree } from "../video-toc-tree-base"
import { readEpisodeTime, useWatchProgress, type RecoverProgress } from "./watchProgress"

/**
 * @description: 判断当前错误是否为未拿到 HTTP response 的瞬时请求失败, 例如文章切换时的中断请求.
 * @param error 请求异常对象.
 * @return {boolean} 是否为可直接降级忽略的请求失败.
 */
// Nuxt 适配: axios 不迁移(统一 ofetch), 用结构判断替代 axios.isAxiosError
const isTransientRequestError = (error: unknown): boolean => {
    const e = error as { response?: unknown }
    return !e?.response
}

async function readPostTime(postID: string) {
    const { data: result } = await getUserPostVideoProgressAPI({ post_id: postID })
    if (result.code === ResponseCode.GetUserPostVideoProgressNoData) return { hash: "", time: 0 }
    const data = result.data
    if (
        result.code === ResponseCode.GetUserPostVideoProgressSuccess &&
        data?.last_watch_file_id_hash &&
        (!data.post_id || data.post_id === postID) &&
        Number.isFinite(data.last_watch_time_at) &&
        data.last_watch_time_at >= 0
    ) {
        return { hash: data.last_watch_file_id_hash, time: data.last_watch_time_at }
    }
}

/**
 * @description: 付费视频播放 hooks, 根据预览场景决定是否使用管理员视频接口
 * @param localTreeList 视频目录树
 * @param postId 当前文章 ID
 * @param isAdminVideo 是否使用管理员视频接口
 * @returns 返回付费视频播放相关状态与操作
 */
export function usePayVideo(localTreeList: Ref<PostVideoTocTree[]>, postId: Ref<string>, isAdminVideo: Ref<boolean>) {
    const localMapByFileIdHash = ref<VideoTocMapByFileIdHash>({}) // 目录树映射, key 为节点 fileIdHash
    const localMapByOrder = ref<VideoTocMapByOrder>({}) // 目录树映射, key 为节点 videoOrder
    const localVideoOrders = ref<number[]>([]) // 当前目录树中所有视频的 videoOrder 列表
    const localFileIdHashList = ref<string[]>([]) // 当前目录树中所有视频的 fileIdHash 列表
    const currentVideoOrder = ref<number>(0) // 当前视频的集数序号
    const currentTreeId = ref<number>(0) // 当前选中节点的 ID

    const { videoTotal, covertToMap } = useVideoTocTree(localTreeList)

    // 是否显示集数列表
    const isShowEpisode = computed(() => {
        return videoTotal.value > 1
    })

    // 是否显示目录树
    const isShowToc = computed(() => {
        return videoTotal.value > 1
    })

    // 是否有视频
    const hasVideo = computed(() => {
        return videoTotal.value > 0
    })

    // 实例化播放器状态管理器
    const manager = new PlayerStateManager()
    // 使用视频水印 hooks
    useVideoWatermark(manager)

    watch(
        () => isAdminVideo.value,
        (newVal) => {
            manager.setIsAdmin(newVal)
        },
        { immediate: true },
    )

    // 设置是否在播放器中显示目录的按钮
    watch(
        () => isShowToc.value,
        (newVal) => {
            manager.setHasToc(newVal)
        },
        { immediate: true },
    )

    // 监听 postId 变化
    watch(
        () => postId.value,
        (newVal) => {
            manager.setPostID(newVal)
        },
        { immediate: true },
    )

    // 获取播放器状态
    const state = manager.getState()
    const recording = useWatchProgress(manager)
    const pendingSelection = ref<symbol>()
    let freeRequest: symbol | undefined
    // 只使用已绑定文件的排序结果. 章节和未绑定条目不占下标, 原集号可能不连续.
    const episodes = computed(() => {
        const orders = localVideoOrders.value
        if (orders.length < 2) return undefined
        return { index: state.videoID ? orders.indexOf(currentVideoOrder.value) : -1, total: orders.length, pending: !!pendingSelection.value }
    })

    // 同一组件可能被下一篇文章复用. 目录替换后立刻作废旧请求, 防止旧视频在新文章下加载或写入进度.
    function resetVideo() {
        recording.finish()
        pendingSelection.value = undefined
        currentVideoOrder.value = 0
        currentTreeId.value = 0
        manager.stop()
        manager.setIsShowToc(false)
        manager.setShowError(false)
        manager.setVideoID("")
        manager.setSrc("")
        manager.setPoster("")
        manager.setCurrentTime(0)
        manager.setUserInput(false)
    }
    watch([postId, localTreeList], resetVideo, { flush: "sync" })

    // 卸载后不可再应用晚到的选集结果.
    onScopeDispose(() => {
        pendingSelection.value = undefined
        freeRequest = undefined
    }, true)

    // 更新视频是否免费
    async function updateVideosIsFree() {
        // 如果没有视频, 则不处理
        if (localFileIdHashList.value.length === 0) {
            return
        }

        // 构造请求数据
        const request = Symbol("video-free")
        freeRequest = request
        const reqData: GetVideosIsFreeRequest = {
            file_id_hash_list: localFileIdHashList.value,
        }

        try {
            // 请求接口
            const res = await getVideosIsFreeAPI(reqData)

            if (freeRequest === request && res.data.code === ResponseCode.GetVideosIsFreeSuccess) {
                const isFreeData = res.data.data
                updateTreeIsFree(isFreeData)
            }
        } catch (error) {
            // 文章切换时该请求可能被浏览器中断, 此时按非关键数据降级处理, 不阻断播放器初始化.
            if (isTransientRequestError(error)) {
                return
            }

            console.warn("更新视频免费状态失败", error)
        }
    }

    // 更新目录树的是否免费状态
    function updateTreeIsFree(isFreeData: GetVideosIsFreeResponse[]) {
        // 转换为 map 结构
        const isFreeMap: { [key: string]: boolean } = {}
        for (const item of isFreeData) {
            isFreeMap[item.file_id_hash] = item.is_free
        }

        // 递归更新 localTreeList
        function updateNodeList(nodeList: PostVideoTocTree[]) {
            for (const node of nodeList) {
                if (node.file_id_hash && node.file_id_hash in isFreeMap) {
                    node.is_free = isFreeMap[node.file_id_hash]
                }
                if (node.children && node.children.length > 0) {
                    updateNodeList(node.children)
                }
            }
        }

        updateNodeList(localTreeList.value)
    }

    // 历史接口只返回文件哈希. 同一媒体重复引用时优先恢复第一处, 手动切集始终按原始集号定位.
    function firstByHash(hash: string) {
        const order = localVideoOrders.value.find((key) => localMapByOrder.value[key].file_id_hash === hash)
        return order === undefined ? undefined : localMapByOrder.value[order]
    }

    function setVideoAndProgress(video: PostVideoTocTree, currentTime: number, recover?: RecoverProgress, fromPost = false) {
        if (!video.file_id_hash) return
        recording.finish()
        currentVideoOrder.value = video.video_order ?? 1
        currentTreeId.value = video.id
        manager.setPoster(video.poster || "")
        manager.setVideoID(video.file_id_hash)
        manager.setMediaType(video.video_type || MediaTypes.HLS)
        manager.setSrc(video.video_src || "")
        manager.setUserInput(true)
        manager.setCurrentTime(currentTime)
        manager.pause()
        manager.setShowError(false)
        recording.begin(postId.value, video.file_id_hash, recover, fromPost ? Math.floor(currentTime) : undefined)
    }

    // 先更新免费标记再恢复文章进度. 读取失败可临时播放, 确认真实历史前不允许覆盖断点.
    async function setCurrentVideoProgress(postID: string, refreshFree = false) {
        const request = Symbol("post-progress")
        pendingSelection.value = request
        const first = localMapByOrder.value[localVideoOrders.value[0]]
        let history: Awaited<ReturnType<typeof readPostTime>>
        try {
            if (refreshFree) await updateVideosIsFree()
            if (pendingSelection.value !== request) return
            if (postID) history = recording.pendingPost(postID) ?? (await readPostTime(postID))
        } catch (error) {
            if (!isTransientRequestError(error)) console.warn("获取视频播放进度失败", error)
        }
        if (pendingSelection.value !== request) return
        const matched = history?.hash ? firstByHash(history.hash) : undefined
        if (matched && history) {
            setVideoAndProgress(matched, history.time, undefined, true)
        } else if (first?.file_id_hash) {
            const hash = first.file_id_hash
            const recover = async () => {
                const previous = await readPostTime(postID)
                if (!previous) return
                if (!previous.hash || previous.hash === hash) return { time: previous.time }
                // 保留文章最近观看的集数, 对临时播放的首集单独恢复和保存.
                const time = await readEpisodeTime(hash)
                if (time !== undefined) return { time, episodeOnly: true }
            }
            setVideoAndProgress(first, 0, history ? undefined : recover)
        }
        pendingSelection.value = undefined
    }

    function cancelSelection() {
        if (state.videoID) pendingSelection.value = undefined
    }

    // 只读目录和集数栏传原节点. 兼容按文件哈希发起的旧调用, 绝不按搜索结果的下标重排.
    async function switchVideoProgress(target: PostVideoTocTree | string, play = false, getPlaybackIntent?: () => "play" | "pause" | "cancel") {
        const video =
            typeof target === "string" ? firstByHash(target) : typeof target.video_order === "number" ? localMapByOrder.value[target.video_order] : undefined
        const hash = video?.file_id_hash
        if (!hash || (typeof target !== "string" && target.file_id_hash !== hash)) return
        // 两个目录节点可以共用同一媒体. 没有换源时保留播放位置、待保存记录和鉴权错误.
        const type = video.video_type || MediaTypes.HLS
        if (hash === state.videoID && type === state.mediaType && (type === MediaTypes.HLS || (video.video_src || "") === state.src)) {
            cancelSelection()
            if (video.video_order === currentVideoOrder.value) return
            const intent = getPlaybackIntent?.() ?? (play ? "play" : "pause")
            if (intent === "cancel") return
            currentVideoOrder.value = video.video_order ?? 1
            currentTreeId.value = video.id
            manager.setPoster(video.poster || "")
            if (state.showError) return
            if (state.playStatus === PlayStatus.ENDED) {
                manager.setUserInput(true)
                manager.setCurrentTime(0)
            }
            if (intent === "play") manager.play()
            else manager.pause()
            return
        }
        const request = Symbol("episode-progress")
        pendingSelection.value = request
        let time: number | undefined
        try {
            time = recording.pendingTime(hash) ?? (await readEpisodeTime(hash))
        } catch (error) {
            if (!isTransientRequestError(error)) console.warn("获取视频播放进度失败", error)
        }
        if (pendingSelection.value !== request) return
        const intent = getPlaybackIntent?.() ?? (play ? "play" : "pause")
        if (intent !== "cancel") {
            const recover = async () => {
                const previous = await readEpisodeTime(hash)
                if (previous !== undefined) return { time: previous }
            }
            setVideoAndProgress(video, time ?? 0, time === undefined ? recover : undefined)
            if (intent === "play") {
                await nextTick()
                if (pendingSelection.value !== request) return
                if (!state.showError) manager.play()
            }
        }
        pendingSelection.value = undefined
    }

    function changeEpisode(direction: -1 | 1, play: boolean, getPlaybackIntent?: () => "play" | "pause" | "cancel") {
        const current = episodes.value
        if (!current || current.pending || current.index < 0) return
        const order = localVideoOrders.value[current.index + direction]
        if (order !== undefined) return switchVideoProgress(localMapByOrder.value[order], play, getPlaybackIntent)
    }

    // 登录恢复可能晚于播放器挂载. 切换账号后废弃旧历史, 由当前登录态重新读取.
    watch(
        recording.account,
        () => {
            resetVideo()
            if (localVideoOrders.value.length && postId.value) void setCurrentVideoProgress(postId.value)
        },
        { flush: "sync" },
    )

    // 获取当前视频和进度
    const fetchData = async () => {
        // 即使新目录为空, 也不能让旧请求回写免费标记或选中旧视频.
        freeRequest = undefined
        pendingSelection.value = undefined
        // 转换为 map 结构
        const { mapByFileIdHash, mapByOrder, videoOrders, fileIdHashList } = covertToMap(localTreeList.value)

        // 设置本地数据
        localMapByFileIdHash.value = mapByFileIdHash
        localMapByOrder.value = mapByOrder
        localVideoOrders.value = videoOrders
        localFileIdHashList.value = fileIdHashList

        if (videoOrders.length) await setCurrentVideoProgress(postId.value, true)
    }

    return {
        localMapByFileIdHash,
        localMapByOrder,
        localVideoOrders,
        localFileIdHashList,
        videoTotal,
        covertToMap,
        isShowEpisode,
        isShowToc,
        hasVideo,
        manager,
        state,
        updateVideosIsFree,
        setVideoAndProgress,
        setCurrentVideoProgress,
        switchVideoProgress,
        cancelSelection,
        episodes,
        changeEpisode,
        currentVideoOrder,
        currentTreeId,
        fetchData,
    }
}
