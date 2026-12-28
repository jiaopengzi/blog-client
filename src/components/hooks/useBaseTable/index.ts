/**
 * FilePath    : blog-client\src\components\hooks\useBaseTable\index.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2025 by jiaopengzi, All Rights Reserved.
 * Description : 表格分页时序保护与统一批量删除
 */

import { onBeforeMount, type Reactive, reactive, ref, watch } from "vue"
import { useRoute, useRouter } from "vue-router"

import type { StreamsStatusRes } from "@/api/helper/getStreamIDsStatus"
import type { DeleteRowsRequest, PaginationRequest, QueryParamsOptions } from "@/api/request"
import { getEmptyPagination, handleResErr, type Pagination, type Res, ResponseCode, type ResPromise } from "@/api/response"
import type { TableImg } from "@/components/common"
import { type FormatTableData, formatTableData, type TableData } from "@/components/common/base-table"
import { usePagination } from "@/components/hooks/usePagination"
import { routerPushByParams } from "@/router"
import { LocalStorageKey } from "@/stores/local"
import { pollingGetStreamIDsStatus } from "@/utils/getStreamIDsStatus"
import { MessageUtil } from "@/utils/message"
import { parseRouteQuery } from "@/utils/queryParam"

// 可选参数类型定义
export interface Options<T> extends QueryParamsOptions<T> {
    tableImg?: TableImg // 表格图片配置
    syncRoute?: boolean // 是否将查询参数同步到路由, 默认同步
    /** 是否将 page_size 持久化到 localStorage, 按 routeName 独立存储 */
    enablePaginationStorage?: boolean
}

// 基础表格钩子选项
export interface BaseTableOptions<T extends FormatTableData, K extends PaginationRequest, Q extends DeleteRowsRequest> {
    routeName: string // 路由名称
    viewAPI: (params: K) => ResPromise<Res<Pagination<T>>> // 获取数据的 API
    viewResCode: ResponseCode // 获取数据的响应码
    queryParams: Reactive<K> // 查询参数
    deleteAPI?: (params: Q | DeleteRowsRequest) => ResPromise<Res<StreamsStatusRes | void>> // 删除数据的 API
    deleteResCode?: ResponseCode // 删除数据的响应码
    options?: Options<K> // 可选参数
}

/**
 * @description: 基础表格钩子
 * @param ctx 上下文对象, 包含路由名称, 获取数据的 API, 响应码, 查询参数, 删除 API 和可选参数等
 */
export function useBaseTable<T extends FormatTableData, K extends PaginationRequest, Q extends DeleteRowsRequest>(ctx: BaseTableOptions<T, K, Q>) {
    let isInit = false // 是否初始化
    const { routeName, viewAPI, viewResCode, queryParams, deleteAPI, deleteResCode, options } = ctx
    const syncRoute = options?.syncRoute !== false

    const route = useRoute()
    const router = useRouter()

    const pagination = reactive<Pagination<T>>(getEmptyPagination<T>())

    const addItemDialogVisible = ref(false) // 添加对话框是否可见
    const editItemDialogVisible = ref(false) // 编辑对话框是否可见
    const search = ref("") // 搜索关键字

    const loadingDelete = ref<boolean>(false)

    /**
     * @description: 更新路由
     */
    const updateRouterPush = async () => {
        if (!syncRoute) {
            return
        }

        await routerPushByParams(router, routeName, queryParams, options?.hash)
    }

    // 是否请求
    const { updateCurrentPage, updatePageSize, updatePaginate } = usePagination(pagination, getPaginate, queryParams, updateRouterPush, !syncRoute)

    /**
     * @description: 重置页码后更新路由或本地分页数据.
     * 用于搜索, 分类筛选等非分页操作, 避免携带旧页码.
     */
    const updateRouterPushResetPage = async () => {
        delete queryParams.current_page
        delete queryParams.page_size

        if (!syncRoute) {
            await updatePaginate()
            return
        }

        await routerPushByParams(router, routeName, queryParams, options?.hash)
    }

    // 更新查询参数
    const updateQueryParams = async () => {
        if (!syncRoute) {
            return
        }

        // 仅当当前路由名称与表格路由名称一致时, 才从 URL 读取查询参数.
        // 在非目标页面 (如弹窗中嵌入的表格) 跳过 URL 解析, 避免当前页面参数 (如 page_size)
        // 泄漏到表格的 queryParams 中, 覆盖其 localStorage 偏好.
        // Nuxt 适配: admin 子页为 pages/admin/[...slug].vue 单一 catch-all, route.name 为
        // 文件派生名 ("admin-slug"), 与 SPA 的 RouteNamesAdmin (如 "post-all") 永不相等,
        // 导致直接访问/刷新/重挂载时 URL 查询参数被跳过解析 (列表与筛选不一致)
        // 补充 path 匹配 (/admin/<routeName>), 恢复 admin 表格的 URL 参数解析
        const isSameRoute = route.name === routeName || route.path === `/admin/${routeName}`
        if (isSameRoute) {
            const { hasQuery, result } = await parseRouteQuery(route.query, options as QueryParamsOptions<K>)

            // 清空 queryParams
            Object.keys(queryParams).forEach((key) => delete queryParams[key as keyof typeof queryParams])

            if (hasQuery) {
                Object.assign(queryParams, result)
            }
        }

        // 如果启用分页持久化且 URL 未携带 page_size, 从 localStorage 恢复用户偏好.
        // 仅当恢复值非默认值 (10) 且当前路由与表格路由一致时才同步到 URL.
        if (options?.enablePaginationStorage && !queryParams.page_size) {
            const restored = applyStoredPageSize()
            if (restored && queryParams.page_size !== 10 && isSameRoute) {
                await updateRouterPush()
            }
        }
    }

    /**
     * @description: 从 localStorage 读取该路由的 page_size 并写入 queryParams.
     * @return 是否成功恢复了 page_size.
     */
    const applyStoredPageSize = (): boolean => {
        try {
            const raw = localStorage.getItem(LocalStorageKey.AdminTablePagination)
            if (!raw) return false
            const store: Record<string, { page_size?: number }> = JSON.parse(raw)
            const entry = store[routeName]
            if (entry?.page_size && entry.page_size > 0) {
                queryParams.page_size = entry.page_size as number
                return true
            }
        } catch {
            // JSON 解析失败时静默忽略, 使用默认分页
        }
        return false
    }

    /**
     * @description: 将当前 page_size 持久化到 localStorage, 按 routeName 分组存储.
     */
    const persistPageSize = (): void => {
        if (!options?.enablePaginationStorage) return
        const ps = queryParams.page_size
        if (ps === undefined || ps === null || Number(ps) <= 0) return
        try {
            const raw = localStorage.getItem(LocalStorageKey.AdminTablePagination)
            const store: Record<string, { page_size?: number }> = raw ? JSON.parse(raw) : {}
            store[routeName] = { page_size: Number(ps) }
            localStorage.setItem(LocalStorageKey.AdminTablePagination, JSON.stringify(store))
        } catch {
            // 写入失败静默忽略
        }
    }

    // 监听 page_size 变更并持久化
    if (options?.enablePaginationStorage) {
        watch(
            () => queryParams.page_size,
            () => persistPageSize(),
        )
    }

    // 切换是否添加对话框
    const toggleAddDialog = () => {
        addItemDialogVisible.value = !addItemDialogVisible.value
    }

    // 切换是否编辑对话框
    const toggleEditDialog = () => {
        editItemDialogVisible.value = !editItemDialogVisible.value
    }

    // 设置新增对话框可见状态
    const addItemUpdateDialogVisible = (val: boolean) => {
        addItemDialogVisible.value = val
    }

    // 设置编辑对话框可见状态
    const editItemUpdateDialogVisible = (val: boolean) => {
        editItemDialogVisible.value = val
    }

    // 更新搜索关键字, 是否更新路由, 默认更新路由
    const updateSearch = async (val: string, isUpdateRouter: boolean = true) => {
        search.value = val
        queryParams.key_word = val
        if (val === "" && isUpdateRouter) {
            await updateRouterPush()
        }
    }

    // 更新添加状态
    const addStatus = async (status: boolean) => {
        if (status) {
            await updatePaginate()
        }
    }

    // 更新编辑状态
    const editStatus = async (status: boolean) => {
        if (status) {
            await updatePaginate()
        }
    }

    // 获取分页
    async function getPaginate(req: K, isCurrent: () => boolean): Promise<Pagination<T>> {
        // 遍历 options.noRequestKeys 中的参数, 如果 req 中的参数值与其相等则删除该参数, 不参与请求
        for (const key in options?.noRequestKeys) {
            if (key in req && req[key as keyof K] === options.noRequestKeys[key]) {
                delete req[key as keyof K]
            }
        }

        // 请求表格数据
        const res = await viewAPI(req)
        if (!isCurrent()) return getEmptyPagination<T>()
        if (res.data.code === viewResCode) {
            res.data.data.records = res.data.data.records.map((row: T) =>
                formatTableData(row as T, options?.tableImg?.width, options?.tableImg?.height, options?.tableImg?.imgFit, options?.tableImg?.svgFontSize),
            )

            // 无数据时不更新
            if (res.data.data.total === 0) {
                MessageUtil.warning("没有查询到数据", 6000)
                return res.data.data
            }

            return res.data.data
        }

        // 显示错误信息
        const msg = handleResErr(res)
        MessageUtil.warning(msg, 6000)
        return getEmptyPagination<T>()
    }

    /**
     * deleteRows 删除行数据.
     * @param rows - 待删除的表格行.
     * @returns true 表示删除成功(feature01 260829-08: 调用方据此触发缓存失效等副作用); 未配置删除 API 或删除失败返回 false.
     */
    const deleteRows = async (rows: TableData[]): Promise<boolean> => {
        if (!deleteAPI || !deleteResCode) {
            MessageUtil.error("未配置删除 API 或响应码", 3000)
            return false
        }

        loadingDelete.value = true // 显示加载动画

        // 将 rows 中的 id 组成新的 list
        const ids = rows.flatMap((item) => ("id" in item ? item.id.toString() : []))

        const deleteRequest: DeleteRowsRequest = { id_list: ids }

        // 删除
        const res = await deleteAPI(deleteRequest)

        if (res.data.code === deleteResCode) {
            // 保证有数据且包含 stream_items 字段才进行轮询
            if (res.data.data && res.data.data.stream_items) {
                await pollingGetStreamIDsStatus(res.data.data.stream_items)
            }

            loadingDelete.value = false // 隐藏加载动画
            // 删除成功后重新获取列表
            await updatePaginate()
            MessageUtil.success(res.data.msg, 3000)
            return true
        } else {
            loadingDelete.value = false // 隐藏加载动画
            // 显示错误信息
            MessageUtil.error(res.data.msg, 3000)
            return false
        }
    }

    // 监控路由变化
    watch(
        () => route.fullPath,
        async () => {
            if (!syncRoute) return
            if (!isInit) return
            await updateQueryParams()
            await updatePaginate()
        },
    )

    // 监控对话框或加载状态变化
    function watchDialogOrLoading(refValue: typeof addItemDialogVisible | typeof editItemDialogVisible | typeof loadingDelete) {
        watch(
            () => refValue.value,
            async (newVal, oldVal) => {
                if (oldVal && newVal === false) {
                    if (options?.refreshFns?.length) {
                        options.refreshFns.forEach((fn) => fn())
                    }
                    if (options?.refreshPromiseFns?.length) {
                        await Promise.all(options.refreshPromiseFns.map((fn) => fn()))
                    }
                }
            },
        )
    }

    watchDialogOrLoading(loadingDelete)
    watchDialogOrLoading(addItemDialogVisible)
    watchDialogOrLoading(editItemDialogVisible)

    onBeforeMount(async () => {
        if (!isInit) {
            await updateQueryParams()
            await updatePaginate()
            isInit = true
        }
    })

    return {
        addItemDialogVisible, // 添加对话框是否可见
        editItemDialogVisible, // 编辑对话框是否可见
        search, // 搜索关键字
        toggleAddDialog, // 切换添加对话框
        toggleEditDialog, // 切换编辑对话框
        pagination, // 分页数据
        updateCurrentPage, // 更新当前页
        updatePageSize, // 更新每页显示条数
        updateSearch, // 更新搜索关键字
        addStatus, // 添加状态
        editStatus, // 编辑状态
        addItemUpdateDialogVisible, // 新增对话框
        editItemUpdateDialogVisible, // 编辑对话框
        updatePaginate, // 更新分页数据
        deleteRows, // 删除行
        updateRouterPush, // 更新路由
        updateRouterPushResetPage, // 重置页码后更新路由
        loadingDelete, // 删除加载状态
    }
}
