/**
 * FilePath    : blog-client\src\utils\uploadFileCommon.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2025 by jiaopengzi, All Rights Reserved.
 * Description : 公共文件上传及上传结束后的分片 Worker 释放
 */

import { MultiThreadSplitter, type RequestStrategy, UploadController, UploadControllerEvents, type UploadFileSuccessInfo } from "@/utils/chunkUpload"
import { HashAlgorithm } from "@/utils/hash"
import { MessageUtil } from "@/utils/message"

/**
 * uploadFileCommon 按指定策略上传文件, 完成或失败后释放本次上传创建的 Worker.
 * @param file - 待上传的文件.
 * @param isEncrypt - 是否加密上传.
 * @param isNoFree - 是否禁用免费上传策略.
 * @param chunkSizeServer - 服务端要求的分片字节数.
 * @param hashAlgorithmServer - 服务端要求的哈希算法.
 * @param RequestStrategyClass - 当前业务的上传请求策略.
 * @returns 服务端返回的文件地址.
 * @throws 上传预确认或文件上传失败时透传错误.
 */
export const uploadFileCommon = async <T extends RequestStrategy>(
    file: File,
    isEncrypt: boolean,
    isNoFree: boolean,
    chunkSizeServer: number,
    hashAlgorithmServer: HashAlgorithm,
    RequestStrategyClass: new (file: File) => T,
): Promise<string | undefined> => {
    const requestStrategy = new RequestStrategyClass(file)
    const splitStrategy = new MultiThreadSplitter(file, chunkSizeServer, hashAlgorithmServer)

    // init 只负责启动分片, 此时结束 Worker 会中断上传. 等最终事件或预确认失败后再统一释放.
    return new Promise<string | undefined>((resolve, reject) => {
        const uploadController = new UploadController(file, requestStrategy, splitStrategy)
        uploadController.on(UploadControllerEvents.CHECK_WHOLE_HASH, (fileName: string) => {
            MessageUtil.info(`正在校验:${fileName},请稍后...`, 3000)
        })

        uploadController.on(UploadControllerEvents.END, (info: UploadFileSuccessInfo) => {
            resolve(info.fileUrl)
        })

        uploadController.on(UploadControllerEvents.ERROR, (error: Error) => {
            MessageUtil.error(error.message, 6000)
            reject(error)
        })

        uploadController.init(isEncrypt, !isNoFree).catch(reject)
    }).finally(() => splitStrategy.dispose())
}
