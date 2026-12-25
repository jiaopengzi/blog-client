/**
 * FilePath    : blog-client\src\components\common\pay-video\watchProgress.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2026 by jiaopengzi, All Rights Reserved.
 * Description : 隔离账号与单集断点, 串行补报且不阻塞切集
 */

import { getCurrentScope, onScopeDispose, watch } from "vue"

import { ResponseCode } from "@/api/response"
import { getUserVideoProgressAPI } from "@/api/video/getUserVideoProgress"
import { upsertUserVideoProgressAPI } from "@/api/video/upsertUseVideoProgress"
import { upsertUserPostVideoProgressAPI } from "@/api/video/upsertUserPostVideoProgress"
import { PlayStatus, type PlayerStateManager } from "@/components/player"
import { useUserStore } from "@/stores/user"

// 只有明确的「无历史」才等于零. 读取失败、响应属于其他视频或时间非法时, 先保护已有断点.
export async function readEpisodeTime(hash: string): Promise<number | undefined> {
    const { data: result } = await getUserVideoProgressAPI({ file_id_hash: hash })
    if (result.code === ResponseCode.GetUserVideoProgressNoData) return 0
    const data = result.data
    if (
        result.code === ResponseCode.GetUserVideoProgressSuccess &&
        data?.file_id_hash === hash &&
        Number.isFinite(data.last_watch_time_at) &&
        data.last_watch_time_at >= 0
    )
        return data.last_watch_time_at
}

// 合集首读失败后, 若找回的断点属于其他集, 临时播放只更新当前文件.
export type RecoverProgress = () => Promise<{ time: number; episodeOnly?: boolean } | undefined>

interface Recording {
    postId: string
    hash: string
    saved?: number
    retry?: boolean
    // 恢复失败时允许临时播放. 重新读到旧断点后, 播放追上该位置前不写入较短的进度.
    recover?: RecoverProgress
    episodeOnly?: boolean
    minimum: number
}

export function useWatchProgress(manager: PlayerStateManager) {
    const user = useUserStore()
    const state = manager.getState()
    let active: Recording | undefined
    let session = 0
    let pending: Promise<void> | undefined
    const snapshots = new Map<string, { time: number; hash: string }>()
    const postSnapshots = new Map<string, { time: number; hash: string }>()

    function begin(postId: string, hash: string, recover?: Recording["recover"], saved?: number) {
        active = { postId, hash, recover, saved, minimum: 0 }
    }

    // 后端一次写入同时更新文章与单集. 同一播放器必须按先后顺序提交快照, 避免旧响应覆盖新集.
    function save(flush = false) {
        const record = active
        const { currentTime, duration, isDragging } = state.playProgress
        if (!record?.postId || !user.isLogin || state.videoID !== record.hash || state.showError || state.isUserInput || isDragging) return
        if (!Number.isFinite(currentTime) || !Number.isFinite(duration) || currentTime < 5 || currentTime >= duration) return
        const time = Math.floor(currentTime)
        const generation = session
        const owner = account()
        const stillOwned = () => generation === session && owner === account() && user.isLogin
        const snapshot = { time, hash: record.hash }
        // 仅将已确认可以写入的时间用于快速切回. 未读到真实历史前不能绕过保护.
        if (!record.recover && time >= record.minimum) {
            snapshots.set(record.hash, snapshot)
            if (!record.episodeOnly) postSnapshots.set(record.postId, snapshot)
        }
        const write = async () => {
            if (!stillOwned()) return
            if (record.saved !== undefined && Math.abs(time - record.saved) < (flush || record.retry ? 1 : 5)) return
            try {
                if (record.recover) {
                    const previous = await record.recover()
                    // 切集后仍处理已经冻结的旧集快照, 新集的写入排在它之后.
                    if (!previous || !stillOwned()) return
                    record.minimum = previous.time
                    record.episodeOnly = previous.episodeOnly
                    record.recover = undefined
                }
                if (time < record.minimum) return
                record.retry = true
                const res = record.episodeOnly
                    ? await upsertUserVideoProgressAPI({ file_id_hash: record.hash, last_watch_time_at: time })
                    : await upsertUserPostVideoProgressAPI({
                          post_id: record.postId,
                          last_watch_file_id_hash: record.hash,
                          last_watch_time_at: time,
                          progress_percent: Math.floor((currentTime / duration) * 100),
                      })
                const success = record.episodeOnly ? ResponseCode.UpsertUserVideoProgressSuccess : ResponseCode.UpsertUserPostVideoProgressSuccess
                if (res.data.code === success) {
                    record.saved = time
                    record.retry = false
                    record.minimum = 0
                }
            } catch {
                // 失败时保留上一次成功值, 即使已经暂停, 下一次定时检查仍会重试.
            }
        }
        const task = pending ? pending.then(write) : write()
        pending = task
        return task.finally(() => {
            if (snapshots.get(record.hash) === snapshot) snapshots.delete(record.hash)
            if (postSnapshots.get(record.postId) === snapshot) postSnapshots.delete(record.postId)
            if (pending === task) pending = undefined
        })
    }

    const finish = () => {
        void save(true)
        active = undefined
    }
    const flush = () => void save(true)
    const onVisibility = () => {
        if (document.visibilityState === "hidden") flush()
    }
    watch(
        () => state.playStatus,
        (status, previous) => {
            if (status === PlayStatus.PAUSED && (previous === PlayStatus.PLAYING || previous === PlayStatus.BUFFERING)) flush()
        },
    )
    const account = () => (user.isLogin ? user.getUserID : null)
    watch(
        account,
        () => {
            session++
            active = undefined
            pending = undefined
            snapshots.clear()
            postSnapshots.clear()
            manager.stopTimer()
            if (user.isLogin && typeof window !== "undefined") manager.startTimer(() => save())
        },
        { immediate: true, flush: "sync" },
    )
    if (getCurrentScope() && typeof window !== "undefined") {
        window.addEventListener("pagehide", flush)
        document.addEventListener("visibilitychange", onVisibility)
    }
    onScopeDispose(() => {
        finish()
        manager.stopTimer()
        if (typeof window !== "undefined") {
            window.removeEventListener("pagehide", flush)
            document.removeEventListener("visibilitychange", onVisibility)
        }
    }, true)
    return { begin, finish, account, pendingTime: (hash: string) => snapshots.get(hash)?.time, pendingPost: (id: string) => postSnapshots.get(id) }
}
