/**
 * FilePath    : blog-client\src\api\upload\file.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2025 by jiaopengzi, All Rights Reserved.
 * Description : 旧版文件上传接口, 仅保留兼容
 */

import { type ReqProgressEvent, request, routerGroup } from "@/api/request"
import type { Res, ResPromise } from "@/api/response"

/** @deprecated 当前服务使用分片或签名上传, 旧版 /upload/file 路由仅供旧服务使用. */
export function uploadFileAPI(formData: FormData, progressCallback: (progressEvent: ReqProgressEvent) => void): ResPromise<Res<void>> {
    return request({
        url: routerGroup + "/upload/file",
        method: "post",
        data: formData,
        headers: {
            "Content-Type": "multipart/form-data", // 上传文件时指定类型
        },
        onUploadProgress: (progressEvent) => {
            // 检查回调与进度值是否已定义
            if (progressCallback && progressEvent.progress !== undefined) {
                progressCallback(progressEvent)
            }
        },
    })
}
