/**
 * FilePath    : blog-client\src\api\upload\deleteFile.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2025 by jiaopengzi, All Rights Reserved.
 * Description : 按 ID 列表删除文件
 */

import type { StreamsStatusRes } from "@/api/helper/getStreamIDsStatus"
import { type DeleteRowsRequest, request, routerGroup } from "@/api/request"
import type { Res, ResPromise } from "@/api/response"

export type DeleteFileRequest = DeleteRowsRequest

// 删除文件
export function deleteFileAPI(requestData: DeleteFileRequest): ResPromise<Res<StreamsStatusRes>> {
    const urlStr = routerGroup + "/upload/delete"
    return request({
        url: urlStr,
        method: "post",
        data: requestData,
    })
}
