/**
 * FilePath    : blog-client\src\components\hooks\usePagination\usePagination.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2025 by jiaopengzi, All Rights Reserved.
 * Description : 按查询快照分页, 只应用最近一次请求
 */

import type { Reactive } from "vue"

import type { PaginationRequest } from "@/api/request"
import type { Pagination } from "@/api/response"
import { deepClone } from "@/utils/obj"

/**
 * 分页内容请求
 *
 * @param pagination 分页数据
 * @param paginateAPI 分页 API, 产生加载提示等副作用前通过 isCurrent 检查请求是否有效
 * @param queryParams 查询参数
 * @param updateRouterPush 更新路由, 无路由模式下可省略
 * @param isAutoUpdate 是否在改变页码或页长后自动查询
 * @returns 翻页、修改页长及刷新方法, 仅最新请求失败时向上抛出错误.
 */
export function usePagination<T, K extends PaginationRequest>(
    pagination: Reactive<Pagination<T>>,
    paginateAPI: (params: K, isCurrent: () => boolean) => Promise<Pagination<T>>,
    queryParams: Reactive<K>,
    updateRouterPush: (() => Promise<void>) | undefined,
    isAutoUpdate = false, // 是否自动更新分页数据
) {
    let generation = 0

    const updatePaginate = async (): Promise<void> => {
        const id = ++generation
        const isCurrent = () => generation === id
        // 请求函数会删除默认值、添加高亮参数等, 传副本避免污染路由和下一次请求.
        const snapshot = deepClone(queryParams) as K
        try {
            const data = await paginateAPI(snapshot, isCurrent)
            if (!isCurrent()) return
            if (!data || data.total === 0) {
                Object.assign(pagination, {
                    ...data,
                    total: 0,
                    records: [],
                    page_count: 0,
                    highlight: [],
                    current_page: snapshot.current_page ?? data?.current_page ?? 1,
                    page_size: snapshot.page_size ?? data?.page_size ?? pagination.page_size,
                })
                return
            }
            Object.assign(pagination, data)
        } catch (error) {
            if (isCurrent()) throw error
        }
    }

    async function change(key: "current_page" | "page_size", val: number) {
        const id = ++generation
        queryParams[key] = val
        if (updateRouterPush) await updateRouterPush()
        if (id === generation && isAutoUpdate) await updatePaginate()
    }

    return {
        updateCurrentPage: (val: number) => change("current_page", val),
        updatePageSize: (val: number) => change("page_size", val),
        updatePaginate,
    }
}
