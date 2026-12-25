/**
 * FilePath    : blog-client\src\components\common\video-toc-tree-base\catalog.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2026 by jiaopengzi, All Rights Reserved.
 * Description : 视频目录的播放顺序, 所属章节与文件索引
 */

import type { Tree, VideoTocMapByFileIdHash, VideoTocMapByOrder } from "./types"

/**
 * 建立播放, 搜索和选集共用的索引. 同一个文件可在多集使用, 保留原节点和原集号.
 * @param list 文章或编辑器传入的目录树.
 * @returns 按集号排序的视频, 所属章节及旧接口使用的文件映射和去重列表.
 */
export function indexVideoTree(list: Tree[]) {
    const mapByFileIdHash: VideoTocMapByFileIdHash = {}
    const mapByOrder: VideoTocMapByOrder = {}
    const chapterPaths: Record<number, Tree[]> = {}
    const fileIds = new Set<string>()

    const visit = (nodes: Tree[], chapters: Tree[]) => {
        for (const node of nodes) {
            const order = node.video_order
            if (!node.is_chapter && node.file_id_hash && typeof order === "number" && Number.isFinite(order)) {
                mapByFileIdHash[node.file_id_hash] = node
                mapByOrder[order] = node
                chapterPaths[order] = chapters
                fileIds.add(node.file_id_hash)
            }

            // 拖放和导入都可能让视频节点包含子节点. 即使父视频未绑定, 也要继续查找其下的可播放集.
            if (node.children?.length) visit(node.children, node.is_chapter ? [...chapters, node] : chapters)
        }
    }
    visit(list, [])

    const videoOrders = Object.keys(mapByOrder)
        .map(Number)
        .toSorted((a, b) => a - b)
    return { mapByFileIdHash, mapByOrder, videoOrders, fileIdHashList: [...fileIds], chapterPaths }
}
