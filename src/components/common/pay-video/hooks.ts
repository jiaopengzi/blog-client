/**
 * FilePath    : blog-client\src\components\common\pay-video\hooks.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2025 by jiaopengzi, All Rights Reserved.
 * Description : 付费合集的权限标记, 断点恢复与连续切集
 */

import { computed, nextTick, onScopeDispose, type Ref, ref, watch } from "vue"

import type { PostVideoTocTree } from "@/api/post/common"
import { handleResErr, ResponseCode } from "@/api/response"
import { getUserPostVideoProgressAPI } from "@/api/video/getUserPostVideoProgress"
import { getUserVideoProgressAPI } from "@/api/video/getUserVideoProgress"
import { getVideosIsFreeAPI, type GetVideosIsFreeRequest, type GetVideosIsFreeResponse } from "@/api/video/getVideosIsFree"
import { upsertUserPostVideoProgressAPI, type UpsertUserPostVideoProgressRequest } from "@/api/video/upsertUserPostVideoProgress"
import { useVideoWatermark } from "@/components/hooks/useVideoWatermark"
import { MediaTypes, PlayerStateManager } from "@/components/player"
import { useUserStore } from "@/stores/user"

import type { VideoTocMapByFileIdHash, VideoTocMapByOrder } from "../video-toc-tree-base"
import { useVideoTocTree } from "../video-toc-tree-base"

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

/**
 * @description: 付费视频播放 hooks, 根据预览场景决定是否使用管理员视频接口
 * @param localTreeList 视频目录树
 * @param postId 当前文章 ID
 * @param isAdminVideo 是否使用管理员视频接口
 * @returns 返回付费视频播放相关状态与操作
 */
export function usePayVideo(localTreeList: Ref<PostVideoTocTree[]>, postId: Ref<string>, isAdminVideo: Ref<boolean>) {
    const userStore = useUserStore()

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
    const pendingSelection = ref<symbol>()
    let freeRequest: symbol | undefined
    // 只使用已绑定文件的排序结果. 章节和未绑定条目不占下标, 原集号可能不连续.
    const episodes = computed(() => {
        const orders = localVideoOrders.value
        if (orders.length < 2) return undefined
        return { index: state.videoID ? orders.indexOf(currentVideoOrder.value) : -1, total: orders.length, pending: !!pendingSelection.value }
    })

    // 同一组件可能被下一篇文章复用. 目录替换后立刻作废旧请求, 防止旧视频在新文章下加载或写入进度.
    watch(
        [postId, localTreeList],
        () => {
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
        },
        { flush: "sync" },
    )

    // 记录进度的定时器属于合集父组件, 子播放器换源或重挂时不应销毁.
    onScopeDispose(() => {
        pendingSelection.value = undefined
        freeRequest = undefined
        manager.stopTimer()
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

    // 根据 fileIdHash 和 currentTime 设置当前视频和播放进度
    function setVideoAndProgress(fileIdHash: string, currentTime: number) {
        // 从映射中获取视频信息
        const video = localMapByFileIdHash.value[fileIdHash]
        if (!video?.file_id_hash) return

        // 切换时同时更新目录与下方集数. 新集未设置封面或直链时不可沿用上一集的资源.
        currentVideoOrder.value = video.video_order ?? 1
        currentTreeId.value = video.id
        manager.setPoster(video.poster || "")
        manager.setVideoID(video.file_id_hash)
        manager.setMediaType(video.video_type || MediaTypes.HLS)
        manager.setSrc(video.video_src || "")

        // 标记用户输入, 防止旧 timeupdate 覆盖待恢复的历史进度. 手动选集默认暂停并清除旧错误.
        manager.setUserInput(true)
        manager.setCurrentTime(Number.isFinite(currentTime) && currentTime > 0 ? currentTime : 0)
        manager.pause()
        manager.setShowError(false)
    }

    // 先更新免费标记再恢复文章进度. 仅文章 ID 改变时沿用原目录, 不重复请求免费标记.
    async function setCurrentVideoProgress(postID: string, refreshFree = false) {
        const request = Symbol("post-progress")
        pendingSelection.value = request
        // 编辑预览无文章 ID 或历史视频已不在目录时, 默认从第一集开始.
        let hash = localMapByOrder.value[localVideoOrders.value[0]]?.file_id_hash
        let startTime = 0
        try {
            if (refreshFree) await updateVideosIsFree()
            if (pendingSelection.value !== request) return
            if (postID) {
                const res = await getUserPostVideoProgressAPI({ post_id: postID })
                if (pendingSelection.value !== request) return
                const data = res.data.data
                if (res.data.code === ResponseCode.GetUserPostVideoProgressSuccess && data && localMapByFileIdHash.value[data.last_watch_file_id_hash]) {
                    hash = data.last_watch_file_id_hash
                    startTime = data.last_watch_time_at
                }
            }
        } catch (error) {
            // 初始化观看进度失败时退回默认视频, 保证播放器仍可正常显示.
            if (pendingSelection.value !== request) return
            if (!isTransientRequestError(error)) console.warn("获取视频播放进度失败", error)
        }
        if (hash) setVideoAndProgress(hash, startTime)
        pendingSelection.value = undefined
    }

    // 目录, 下方集数和播放器共用同一条切集路径. 手动选择可替代尚未完成的请求.
    async function switchVideoProgress(fileIdHash: string, play = false) {
        if (!localMapByFileIdHash.value[fileIdHash]?.file_id_hash) return
        const request = Symbol("episode-progress")
        pendingSelection.value = request
        let startTime = 0
        try {
            const res = await getUserVideoProgressAPI({ file_id_hash: fileIdHash })
            const data = res.data.data
            if (res.data.code === ResponseCode.GetUserVideoProgressSuccess && data?.file_id_hash === fileIdHash) {
                startTime = data.last_watch_time_at
            }
        } catch (error) {
            // 读取历史失败与没有历史一样从 0 开始, 是否可播放仍由源接口鉴权.
            if (pendingSelection.value === request && !isTransientRequestError(error)) console.warn("获取视频播放进度失败", error)
        }
        if (pendingSelection.value !== request) return
        setVideoAndProgress(fileIdHash, startTime)
        if (play) {
            // 等 Vue 替换 video 节点并绑定新源, 避免误启动上一集.
            await nextTick()
            if (pendingSelection.value !== request) return
            if (!state.showError) manager.play()
        }
        pendingSelection.value = undefined
    }

    function changeEpisode(direction: -1 | 1, play: boolean) {
        const current = episodes.value
        if (!current || current.pending || current.index < 0) return
        const order = localVideoOrders.value[current.index + direction]
        if (order === undefined) return
        const next = localMapByOrder.value[order]
        if (next?.file_id_hash) return switchVideoProgress(next.file_id_hash, play)
    }

    // 上一次记录的播放时间, 用于节流防止频繁更新
    const LastCurrentTime = ref(0)

    const updateProgress = async () => {
        // 如果播放时间小于 5 秒则不处理
        if (state.playProgress.currentTime < 5) {
            return
        }

        // 如果播放时间大于总时间则不处理
        if (state.playProgress.currentTime >= state.playProgress.duration) {
            return
        }

        // 如果距离上次记录的播放时间小于 5 秒则不处理
        if (Math.abs(state.playProgress.currentTime - LastCurrentTime.value) < 5) {
            return
        }

        // 更新上次记录的播放时间
        LastCurrentTime.value = state.playProgress.currentTime

        // 构造请求数据
        const req: UpsertUserPostVideoProgressRequest = {
            post_id: postId.value,
            last_watch_file_id_hash: state.videoID,
            last_watch_time_at: Math.floor(state.playProgress.currentTime),
            progress_percent: Math.floor((state.playProgress.currentTime / state.playProgress.duration) * 100),
        }

        // 请求接口
        const res = await upsertUserPostVideoProgressAPI(req)

        // 更新失败后台打印警告
        if (res.data.code !== ResponseCode.UpsertUserPostVideoProgressSuccess) {
            console.warn("更新用户视频播放进度失败", handleResErr(res))
        }
    }

    // 当前用户登录则启动定时器, 记录用户观看进度
    if (userStore.isLogin) {
        manager.startTimer(updateProgress)
    }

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
        episodes,
        changeEpisode,
        currentVideoOrder,
        currentTreeId,
        fetchData,
    }
}
