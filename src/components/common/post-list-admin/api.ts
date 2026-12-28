/**
 * FilePath    : blog-client\src\components\common\post-list-admin\api.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2025 by jiaopengzi, All Rights Reserved.
 * Description : 文章列表的类型筛选和批量状态操作
 */

import { batchOperationPostStatusAPI, type BatchOperationPostStatusRequest } from "@/api/post/batchOperationPostStatus"
import { PostType } from "@/api/post/common"
import { viewPostByAdminAPI, type ViewPostByAdminRequest } from "@/api/post/viewByAdmin"
import { ResponseCode } from "@/api/response"
import { pollingGetStreamIDsStatus } from "@/utils/getStreamIDsStatus"
import { invalidateSsrRenderCache } from "@/utils/ssrCache"

/**
 * 批量操作成功后只清理一次渲染缓存, 即使异步任务读取失败也不能长期保留旧页面.
 * @param req - 当前批次的文章和目标状态.
 * @returns 服务端批量操作结果.
 */
export async function updateBatchStatus(req: BatchOperationPostStatusRequest) {
    const result = await batchOperationPostStatusAPI(req)
    if (result.data.code === ResponseCode.PostStatusBatchOperationSuccess) {
        try {
            const items = result.data.data?.stream_items
            if (items?.length) await pollingGetStreamIDsStatus(items)
        } finally {
            await invalidateSsrRenderCache()
        }
    }
    return result
}

// 添加 postType 到请求参数中
export function useAPI(postType: PostType) {
    const viewAPIByPostType = async (req: ViewPostByAdminRequest) => {
        req.post_type = postType
        return await viewPostByAdminAPI(req)
    }

    return {
        viewAPIByPostType,
    }
}
