/**
 * FilePath    : blog-client\src\components\hooks\useTocNavigation\index.test.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2026 by jiaopengzi, All Rights Reserved.
 * Description : 目录点击导航测试, 覆盖同一锚点再次定位, 连续点击与无效请求
 */

import { createPinia, setActivePinia } from "pinia"
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest"
import { nextTick } from "vue"

import { useStatusStore } from "@/stores/status"

import { useTocNavigation, watchTocNavigation } from "./index"

const tocHtml = [
    { index: 0, level: 1, text: "一级标题", anchor: "h-1" },
    { index: 1, level: 2, text: "二级标题", anchor: "h-2" },
]

describe("useTocNavigation", () => {
    let statusStore: ReturnType<typeof useStatusStore>

    beforeEach(() => {
        setActivePinia(createPinia())
        statusStore = useStatusStore()
        statusStore.tocHtml = [...tocHtml]
    })

    it("点击目录项: 写入锚点与高亮索引, 滚动与 URL 由 post-detail 单点驱动", () => {
        const { tocHeadingClicked } = useTocNavigation()
        tocHeadingClicked(1)

        expect(statusStore.anchorHash).toBe("#h-2")
        expect(statusStore.tocHeadingShowCurrentIndex).toBe(1)
    })

    it("手动滚回引言后再点同一项, 两次点击各定位一次, 滚动跟随不触发定位", async () => {
        const { tocHeadingClicked } = useTocNavigation()
        const navigate = vi.fn()
        onTestFinished(watchTocNavigation(navigate))
        tocHeadingClicked(1)
        await nextTick()
        expect(navigate.mock.calls).toEqual([["#h-2"]])

        // 详情页滚回引言时清空地址栏 hash 和高亮, 不会改写上次点击的 store 锚点.
        statusStore.tocHeadingShowCurrentIndex = -1
        await nextTick()
        expect(statusStore.anchorHash).toBe("#h-2")
        expect(navigate).toHaveBeenCalledTimes(1)

        tocHeadingClicked(1)
        await nextTick()
        expect(navigate.mock.calls).toEqual([["#h-2"], ["#h-2"]])
        expect(statusStore.tocHeadingShowCurrentIndex).toBe(1)
    })

    it("同轮点击只定位最后的标题, 越界点击和切文清空锚点不触发定位", async () => {
        const { tocHeadingClicked } = useTocNavigation()
        const navigate = vi.fn()
        onTestFinished(watchTocNavigation(navigate))
        tocHeadingClicked(1)
        tocHeadingClicked(0)
        await nextTick()
        expect(navigate.mock.calls).toEqual([["#h-1"]])

        tocHeadingClicked(9)
        await nextTick()
        await statusStore.setAnchorHash("")
        await nextTick()
        expect(navigate).toHaveBeenCalledTimes(1)
    })

    it("索引越界时静默返回, 不产生副作用", () => {
        const { tocHeadingClicked } = useTocNavigation()
        tocHeadingClicked(9)

        expect(statusStore.anchorHash).toBe("")
        expect(statusStore.tocHeadingShowCurrentIndex).toBe(0)
    })
})
