/**
 * FilePath    : blog-client\src\api\request\refreshTokenManager.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2026 by jiaopengzi, All Rights Reserved.
 * Description : 同一账号会话并发刷新去重及请求重放跟踪
 */

import type { RequestConfig } from "./ofetch"

let pending: { session: symbol; task: Promise<boolean> } | undefined

// 跟踪已经重试过的请求, 避免在请求对象上直接写入 _retry 属性
const retriedRequests = new WeakSet<object>()

// 新账号不等待旧会话的刷新, 旧请求收尾也不能清除新会话的刷新任务.
export function refreshForSession(session: symbol, refresh: () => Promise<boolean>) {
    if (pending?.session === session) return pending.task
    const task = refresh().finally(() => {
        if (pending?.task === task) pending = undefined
    })
    pending = { session, task }
    return task
}

export const hasRetriedRequest = (req: RequestConfig) => retriedRequests.has(req)

export const markRetriedRequest = (req: RequestConfig) => retriedRequests.add(req)
