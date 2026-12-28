/**
 * FilePath    : blog-client\src\components\hooks\useTocNavigation\index.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2026 by jiaopengzi, All Rights Reserved.
 * Description : 目录点击写入锚点和高亮, 详情页按请求序号响应重复定位
 */

import { watch } from "vue"

import { useStatusStore } from "@/stores/status"

/**
 * watchTocNavigation 在详情页订阅目录定位请求, 组件卸载时由 Vue 停止监听.
 * @remarks 手动滚动只改变地址栏与高亮, store 中上次点击的锚点仍然保留.
 * 按请求序号监听可再次定位同一项, 同一轮更新内的连续点击仍只处理最后一个目标.
 * @param navigate - 执行定位的回调, 接收含 # 的目标锚点.
 * @returns 可手动停止订阅的监听句柄.
 */
export function watchTocNavigation(navigate: (hash: string) => void) {
    const statusStore = useStatusStore()
    return watch(
        () => statusStore.anchorRequestId,
        () => {
            if (statusStore.anchorHash) navigate(statusStore.anchorHash)
        },
    )
}

/**
 * @description: 目录点击导航统一入口, 数据源固定为 statusStore (文章详情页写入).
 * @remarks 260917-01-feedback#2: 点击只写 store (锚点 + 高亮索引), 不再直接滚动/写 URL —
 * 此前点击同时触发本 hook 直滚、post-detail anchorHash watch 直滚、route.hash watch 定位校正
 * 三处平滑滚动, 快速连续点击时旧定时器把页面滚回过期锚点造成来回抖动;
 * 现由 post-detail 的 watchTocNavigation 作为唯一驱动 (URL 同步 + 平滑滚动 + 定位窗口).
 * @returns tocHeadingClicked - 目录项点击处理函数.
 */
export function useTocNavigation() {
    const statusStore = useStatusStore()

    /**
     * tocHeadingClicked 处理目录项点击: 写入锚点与高亮索引, 滚动与 URL 由 post-detail 响应定位请求执行.
     * @param index - 目录项索引 (statusStore.tocHtml 下标), 越界时静默返回.
     * @returns 无返回值.
     */
    function tocHeadingClicked(index: number): void {
        const heading = statusStore.tocHtml[index]
        if (!heading) {
            return
        }

        statusStore.setAnchorHash(`#${heading.anchor}`)
        statusStore.tocHeadingShowCurrentIndex = index
    }

    return { tocHeadingClicked }
}
