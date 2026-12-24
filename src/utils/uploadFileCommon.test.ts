/**
 * FilePath    : blog-client\src\utils\uploadFileCommon.test.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2026 by jiaopengzi, All Rights Reserved.
 * Description : 文件上传完成, 分片失败及预确认拒绝时的 Worker 释放回归.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { ResponseCode } from "@/api/response"

import type { Chunk, RequestStrategy } from "./chunkUpload"
import { HashAlgorithm } from "./hash"
import { uploadFileCommon } from "./uploadFileCommon"

vi.mock("@/utils/message", () => ({ MessageUtil: { error: vi.fn() } }))
vi.mock("#imports", () => ({ useRuntimeConfig: () => ({ public: { maxNavigatorHardwareConcurrency: 4 } }) }))

const workers: TestWorker[] = []
const confirmBeforeUpload = vi.fn<RequestStrategy["confirmBeforeUpload"]>()
const uploadChunk = vi.fn<RequestStrategy["uploadChunk"]>()
const getUploadFileUrl = vi.fn<RequestStrategy["getUploadFileUrl"]>()

// 保留真实分片器, 控制器和任务队列, 仅替换浏览器线程与网络边界.
class TestWorker extends EventTarget {
    terminate = vi.fn()

    constructor() {
        super()
        workers.push(this)
    }

    postMessage({ chunks }: { chunks: Chunk[] }) {
        queueMicrotask(() => this.dispatchEvent(new MessageEvent("message", { data: chunks })))
    }
}

class TestStrategy implements RequestStrategy {
    confirmBeforeUpload = confirmBeforeUpload
    uploadChunk = uploadChunk
    getUploadFileUrl = getUploadFileUrl
    uploadFileBySignedUrl = vi.fn<RequestStrategy["uploadFileBySignedUrl"]>()
    confirmAfterUploadBySignedUrl = vi.fn<RequestStrategy["confirmAfterUploadBySignedUrl"]>()
}

function upload() {
    return uploadFileCommon(new File(["image"], "test.png"), true, true, 1024, HashAlgorithm.SHA256, TestStrategy)
}

function expectWorkersReleased() {
    expect(workers.length).toBeGreaterThan(0)
    for (const worker of workers) expect(worker.terminate).toHaveBeenCalledOnce()
}

describe("公共上传的 Worker 生命周期", () => {
    beforeEach(() => {
        workers.length = 0
        vi.stubGlobal("Worker", TestWorker)
        confirmBeforeUpload.mockImplementation(async (request) => ({
            ...request,
            id: "1",
            sub_dir: "images",
            uploaded_part_number_list: [],
            upload_strategy: {},
        }))
    })

    afterEach(() => {
        vi.unstubAllGlobals()
        vi.resetAllMocks()
    })

    it("等待上传完成后才回收所有 Worker, 含未分到分片的空闲线程", async () => {
        const response = { status: 200, statusText: "OK", headers: {}, config: {} }
        const url = "https://example.com/test.png"
        const result = Promise.withResolvers<Awaited<ReturnType<RequestStrategy["getUploadFileUrl"]>>>()
        uploadChunk.mockResolvedValue({ ...response, data: { code: ResponseCode.UploadFileSuccess, data: "", msg: "" } })
        getUploadFileUrl.mockReturnValue(result.promise)
        const pending = upload()
        await vi.waitFor(() => expect(getUploadFileUrl).toHaveBeenCalledOnce())
        for (const worker of workers) expect(worker.terminate).not.toHaveBeenCalled()
        result.resolve({ ...response, data: { code: ResponseCode.GetUploadFileUrlSuccess, data: url, msg: "" } })
        await expect(pending).resolves.toBe(url)
        expectWorkersReleased()
    })

    it("分片请求失败时回收 Worker 并透传原错误", async () => {
        const error = new Error("网络中断")
        uploadChunk.mockRejectedValue(error)
        await expect(upload()).rejects.toBe(error)
        expectWorkersReleased()
    })

    it("预确认拒绝且未启动分片时仍回收已创建的 Worker", async () => {
        const error = new Error("无权限")
        confirmBeforeUpload.mockRejectedValue(error)
        await expect(upload()).rejects.toBe(error)
        expect(uploadChunk).not.toHaveBeenCalled()
        expectWorkersReleased()
    })
})
