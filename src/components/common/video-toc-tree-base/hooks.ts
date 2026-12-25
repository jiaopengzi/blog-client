/**
 * FilePath    : blog-client\src\components\common\video-toc-tree-base\hooks.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2025 by jiaopengzi, All Rights Reserved.
 * Description : 视频目录编辑操作, 节点计数与可播放集数
 */

import { computed, type Ref, ref } from "vue"

// Nuxt 适配: 仅需 TableData 类型, 直接指向 types(避免引入 base-table 组件树)
import type { TableData } from "@/components/common/base-table/types"
import { MediaTypes } from "@/components/player"

import { indexVideoTree } from "./catalog"
import type { Node, Tree } from "./types"

// 递归计算最大 id
const calcMaxId = (list: Tree[]): number => {
    let maxId = 0
    list.forEach((item) => {
        if (item.id > maxId) {
            maxId = item.id
        }
        if (item.children && item.children.length > 0) {
            const childMaxId = calcMaxId(item.children)
            if (childMaxId > maxId) {
                maxId = childMaxId
            }
        }
    })
    return maxId
}

/**
 * @description: 编辑时所有视频均参与编号, 包括尚未绑定文件的节点.
 * @param list 目录树列表.
 * @return 视频总数.
 */
const calcVideoTotal = (list: Tree[]) => {
    let total = 0

    const countVideos = (nodes: Tree[]) => {
        for (const node of nodes) {
            if (!node.is_chapter) total++
            if (node.children?.length) countVideos(node.children)
        }
    }

    countVideos(list)

    return total
}

/**
 * @description: 提供目录编辑操作, 以及播放端使用的集数与文件索引.
 * @param localTreeList 当前响应式目录树.
 * @return 编辑操作, 节点及可播放视频总数和索引函数.
 */
export function useVideoTocTree(localTreeList: Ref<Tree[]>) {
    const customNodeClass = "custom-tree-node" // 自定义节点类名
    const mediaDialogVisible = ref(false) // 视频文件选择弹窗
    const targetNode = ref<Node | null>(null) // 目标节点(添加视频时用到)

    // 添加视频
    const appendVideo = (node: Node) => {
        // 打开媒体文件选择弹窗
        mediaDialogVisible.value = true
        targetNode.value = node
    }

    // 选择媒体文件后的回调
    const selectData = (data: TableData[]) => {
        // 如果目标节点不存在, 则直接返回
        if (!targetNode.value) {
            return
        }

        // 遍历数据, 只处理视频类型
        for (const item of data) {
            if (!("file_type" in item) || !item.file_type.startsWith("video")) continue

            // 视频类型
            const type = item.file_type.split("/")[1] as MediaTypes

            // 动态计算 id
            const id = calcMaxId(localTreeList.value) + 1

            // 基础节点
            const baseNode: Tree = {
                id,
                label: item.file_name_display,
                video_type: item.is_generate_hls ? MediaTypes.HLS : type,
                is_chapter: false,
                is_free: item.is_free,
                file_id_hash: item.file_id_hash,
                poster: item.img?.url || "", // 视频封面
            }

            // 非 HLS 视频, 则设置视频地址
            if (!item.is_generate_hls) {
                baseNode.video_src = item.url_belong + item.path
            }

            // 插入到目标节点下
            if (!targetNode.value.data.children) {
                targetNode.value.data.children = []
            }

            targetNode.value.data.children.push(baseNode)
        }

        localTreeList.value = [...localTreeList.value]
        mediaDialogVisible.value = false
    }

    // 给目录树重新排序
    const orderLocalTreeList = () => {
        let orderAll = 1
        let orderVideo = 1
        const orderNode = (nodes: Tree[]) => {
            for (const node of nodes) {
                // 设置所有节点的 id
                node.id = orderAll++

                if (!node.is_chapter) {
                    // 设置视频节点的 videoOrder
                    node.video_order = orderVideo++
                }

                // 递归子节点
                if (node.children && node.children.length > 0) {
                    orderNode(node.children)
                }
            }
        }

        orderNode(localTreeList.value)
    }
    // 目录入口, 上下集和下方集数栏必须以实际可选的集号为准.
    const videoTotal = computed(() => indexVideoTree(localTreeList.value).videoOrders.length)
    const videoNodeTotal = computed(() => calcVideoTotal(localTreeList.value))

    return {
        customNodeClass,
        mediaDialogVisible,
        selectData,
        appendVideo,
        orderLocalTreeList,
        calcVideoTotal,
        videoTotal,
        videoNodeTotal,
        calcMaxId,
        covertToMap: indexVideoTree,
    }
}
