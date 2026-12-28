/**
 * FilePath    : blog-client\src\components\hooks\usePagination\usePaginationNoRouter.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2025 by jiaopengzi, All Rights Reserved.
 * Description : 无路由分页, 与通用分页共享时序控制
 */

import type { Reactive } from "vue"

import type { PaginationWithoutKeyWord } from "@/api/request"
import type { Pagination } from "@/api/response"

import { usePagination } from "./usePagination"

/**
 * 评论分页请求
 *
 * @param pagination 分页数据
 * @param paginateAPI 分页 API
 * @param queryParams 查询参数
 * @returns 无路由分页操作, 仅当前请求向上抛出错误.
 */
export function usePaginationNoRouter<T, K extends PaginationWithoutKeyWord>(
    pagination: Reactive<Pagination<T>>,
    paginateAPI: (params: K, isCurrent: () => boolean) => Promise<Pagination<T>>,
    queryParams: Reactive<K>,
) {
    return usePagination<T, K>(pagination, paginateAPI, queryParams, undefined, true)
}
