/**
 * FilePath    : blog-client\src\components\common\video-toc-tree-base\hooks.test.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2026 by jiaopengzi, All Rights Reserved.
 * Description : 视频目录播放索引与编辑编号的差异及嵌套节点回归
 */

import { ref } from "vue"
import { expect, it, vi } from "vitest"

import { useVideoTocTree } from "./hooks"
import type { Tree } from "./types"

vi.mock("@/components/player", () => ({ MediaTypes: { HLS: "hls" } }))

it("播放按集号排序并保留重复文件的各集, 编辑计数包含未绑定视频及其子视频", () => {
    const list = ref<Tree[]>([
        { id: 41, label: "复习", is_chapter: false, video_order: 8, file_id_hash: "again" },
        {
            id: 42,
            label: "入门",
            is_chapter: true,
            children: [
                {
                    id: 43,
                    label: "导读",
                    is_chapter: false,
                    video_order: 2,
                    file_id_hash: "again",
                    children: [{ id: 44, label: "示例", is_chapter: false, video_order: 3, file_id_hash: "example" }],
                },
                { id: 45, label: "未绑定", is_chapter: false, video_order: 4 },
            ],
        },
    ])
    const { videoTotal, videoNodeTotal, orderLocalTreeList, covertToMap } = useVideoTocTree(list)
    const { videoOrders, mapByOrder, fileIdHashList } = covertToMap(list.value)
    expect(videoOrders).toEqual([2, 3, 8])
    expect(videoTotal.value).toBe(3)
    expect(videoNodeTotal.value).toBe(4)
    expect(mapByOrder[2]).toBe(list.value[1].children![0])
    expect(mapByOrder[3]).toBe(list.value[1].children![0].children![0])
    expect(mapByOrder[8]).toBe(list.value[0])
    expect(fileIdHashList).toEqual(["again", "example"])

    // 只有编辑端主动重排时才改变原集号, 仍保留未绑定视频的编号位置.
    orderLocalTreeList()
    expect(covertToMap(list.value).videoOrders).toEqual([1, 2, 3])
    expect(list.value[1].children![1].video_order).toBe(4)
    list.value[1].children![1].file_id_hash = "new"
    expect(videoTotal.value).toBe(4)
})

it("未绑定的父视频仍向下查找, 没有集号或文件时不占用播放名额", () => {
    const list = ref<Tree[]>([
        {
            id: 1,
            label: "未绑定",
            is_chapter: false,
            video_order: 1,
            children: [{ id: 2, label: "子集", is_chapter: false, file_id_hash: "child", video_order: 2 }],
        },
        { id: 3, label: "尚未编号", is_chapter: false, file_id_hash: "unindexed" },
    ])
    const { videoTotal, videoNodeTotal, covertToMap } = useVideoTocTree(list)
    expect(videoTotal.value).toBe(1)
    expect(videoNodeTotal.value).toBe(3)
    expect(covertToMap(list.value).videoOrders).toEqual([2])
    list.value[0].children = []
    expect(videoTotal.value).toBe(0)
    expect(videoNodeTotal.value).toBe(2)
})
