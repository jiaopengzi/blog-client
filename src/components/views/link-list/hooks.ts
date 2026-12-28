/**
 * FilePath    : blog-client\src\components\views\link-list\hooks.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2025 by jiaopengzi, All Rights Reserved.
 * Description : 链接分页与当前请求加载状态
 */

import { type Reactive, reactive, ref } from "vue"
import { useRoute, useRouter } from "vue-router"

import type { LinkRes } from "@/api/link/common"
import { viewLinkAPI, type ViewLinkRequest } from "@/api/link/view"
import { getEmptyPagination, type Pagination, ResponseCode } from "@/api/response"
import { usePagination } from "@/components/hooks/usePagination"
import { RouteNames, routerPushByParams } from "@/router"
import { parseRouteQuery } from "@/utils/queryParam"

/** 根据当前查询条件维护链接列表, 仅最近一次请求结束时取消加载提示. */
export function useLinkList(queryParams: Reactive<ViewLinkRequest>) {
    const route = useRoute()
    const router = useRouter()

    const isShowLoading = ref<boolean>(false)

    const pagination = reactive<Pagination<LinkRes>>(getEmptyPagination<LinkRes>())

    async function getPaginate(req: ViewLinkRequest, isCurrent: () => boolean): Promise<Pagination<LinkRes>> {
        isShowLoading.value = true
        try {
            const res = await viewLinkAPI(req)
            return res.data.code === ResponseCode.LinkViewSuccess ? res.data.data : getEmptyPagination<LinkRes>()
        } finally {
            if (isCurrent()) isShowLoading.value = false
        }
    }

    // 更新路由参数并跳转
    const updateRouterPush = async () => {
        await routerPushByParams(router, RouteNames.LinkList, queryParams)
    }

    const updateQueryParams = async () => {
        const { hasQuery, result } = await parseRouteQuery(route.query)

        // 清空 queryParams
        Object.keys(queryParams).forEach((key) => delete queryParams[key as keyof typeof queryParams])

        if (hasQuery) {
            Object.assign(queryParams, result)
        }
    }

    // 分页 hooks
    const { updateCurrentPage, updatePageSize, updatePaginate } = usePagination(pagination, getPaginate, queryParams, updateRouterPush, true)

    return {
        pagination,
        updateCurrentPage,
        updatePageSize,
        updatePaginate,
        updateRouterPush,
        updateQueryParams,
        isShowLoading,
    }
}
