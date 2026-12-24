/**
 * FilePath    : blog-client\src\utils\chunkUpload.test.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2026 by jiaopengzi, All Rights Reserved.
 * Description : 签名 URL 上传确认时序, 异步失败与分片 Worker 错误回传测试.
 */

import { afterEach, describe, expect, it, vi } from "vitest"

import { ResponseCode } from "@/api/response"
import { MultiThreadSplitter, type RequestStrategy, UploadController, UploadControllerEvents } from "@/utils/chunkUpload"

vi.mock("#imports", () => ({ useRuntimeConfig: () => ({ public: { maxNavigatorHardwareConcurrency: 1 } }) }))

const signedUrl = "https://example.org/put"
const headers = { "Content-Type": "image/png" }
const fileUrl = "https://example.org/file.png"

function response<T>(code: number, data: T, msg = "") {
    return { data: { code, msg, data }, status: 200, statusText: "OK", headers: {}, config: {} }
}

/** 模拟请求和 Worker, 使用真实的事件及分片调度链路. */
function setup(signed = true) {
    vi.stubGlobal(
        "Worker",
        class extends EventTarget {
            postMessage() {
                queueMicrotask(() => this.dispatchEvent(new MessageEvent("message", { data: { error: "分片读取失败" } })))
            }
        },
    )
    const file = new File(["example"], "图.png", { type: "image/png" })
    const strategy = {
        confirmBeforeUpload: vi.fn<RequestStrategy["confirmBeforeUpload"]>().mockImplementation(async (req) => ({
            ...req,
            id: "42",
            sub_dir: "",
            uploaded_part_number_list: [],
            upload_strategy: signed ? { signed_url: signedUrl, signed_headers: headers } : {},
        })),
        uploadFileBySignedUrl: vi.fn<RequestStrategy["uploadFileBySignedUrl"]>().mockResolvedValue(undefined),
        confirmAfterUploadBySignedUrl: vi
            .fn<RequestStrategy["confirmAfterUploadBySignedUrl"]>()
            .mockResolvedValue(response(ResponseCode.ConfirmAfterUploadBySignedUrlSuccess, undefined)),
        getUploadFileUrl: vi.fn<RequestStrategy["getUploadFileUrl"]>().mockResolvedValue(response(ResponseCode.GetUploadFileUrlSuccess, fileUrl)),
        uploadChunk: vi.fn<RequestStrategy["uploadChunk"]>(),
    }
    const controller = new UploadController(file, strategy, new MultiThreadSplitter(file))
    const progress = vi.fn()
    const end = vi.fn()
    const error = vi.fn()
    controller.on(UploadControllerEvents.PROGRESS, progress)
    controller.on(UploadControllerEvents.END, end)
    controller.on(UploadControllerEvents.ERROR, error)
    return { controller, file, strategy, progress, end, error }
}

afterEach(() => vi.unstubAllGlobals())

describe("签名 URL 上传", () => {
    it("进度反复到达 100% 不提前确认, PUT 成功后仅提交一次", async () => {
        const { controller, file, strategy, progress, end, error } = setup()
        const confirmedDuringPut = vi.fn()
        strategy.uploadFileBySignedUrl.mockImplementationOnce(async (_file, _url, _headers, onProgress) => {
            onProgress(50)
            onProgress(100)
            onProgress(100)
            confirmedDuringPut(strategy.confirmAfterUploadBySignedUrl.mock.calls.length)
        })
        await controller.init(true, false)
        expect(confirmedDuringPut).toHaveBeenCalledExactlyOnceWith(0)
        expect(strategy.uploadFileBySignedUrl).toHaveBeenCalledExactlyOnceWith(file, signedUrl, headers, expect.any(Function))
        expect(progress.mock.calls).toEqual([[0.5], [1], [1]])
        expect(strategy.confirmAfterUploadBySignedUrl).toHaveBeenCalledExactlyOnceWith({ file_id: "42" })
        expect(strategy.getUploadFileUrl).toHaveBeenCalledExactlyOnceWith("42")
        expect(end).toHaveBeenCalledExactlyOnceWith({ fileName: file.name, fileUrl })
        expect(error).not.toHaveBeenCalled()
    })

    it("没有上传进度事件仍能完成确认并返回 URL", async () => {
        const { controller, file, end, error } = setup()
        await controller.init(true, false)
        expect(end).toHaveBeenCalledExactlyOnceWith({ fileName: file.name, fileUrl })
        expect(error).not.toHaveBeenCalled()
    })

    it("已发送全部字节但 PUT 被拒绝时不确认也不发布地址", async () => {
        const { controller, strategy, end, error } = setup()
        strategy.uploadFileBySignedUrl.mockImplementationOnce(async (_file, _url, _headers, onProgress) => {
            onProgress(100)
            throw new Error("PUT 403")
        })
        await controller.init(true, false)
        expect(error).toHaveBeenCalledExactlyOnceWith(new Error("PUT 403"))
        expect(strategy.confirmAfterUploadBySignedUrl).not.toHaveBeenCalled()
        expect(strategy.getUploadFileUrl).not.toHaveBeenCalled()
        expect(end).not.toHaveBeenCalled()
    })

    it.each(["uploadFileBySignedUrl", "confirmAfterUploadBySignedUrl", "getUploadFileUrl"] as const)("%s 请求拒绝时仅通知一次失败", async (stage) => {
        const { controller, strategy, end, error } = setup()
        const failure = new Error("连接中断")
        strategy[stage].mockRejectedValueOnce(failure)
        await controller.init(true, false)
        expect(error).toHaveBeenCalledExactlyOnceWith(failure)
        expect(end).not.toHaveBeenCalled()
        if (stage === "uploadFileBySignedUrl") expect(strategy.confirmAfterUploadBySignedUrl).not.toHaveBeenCalled()
        if (stage !== "getUploadFileUrl") expect(strategy.getUploadFileUrl).not.toHaveBeenCalled()
    })

    it("上传确认返回业务失败时保留原因, 不请求文件地址", async () => {
        const { controller, strategy, end, error } = setup()
        strategy.confirmAfterUploadBySignedUrl.mockResolvedValueOnce(response(ResponseCode.FileHashError, undefined, "文件校验失败"))
        await controller.init(true, false)
        expect(error).toHaveBeenCalledExactlyOnceWith(new Error("文件校验失败"))
        expect(strategy.getUploadFileUrl).not.toHaveBeenCalled()
        expect(end).not.toHaveBeenCalled()
    })
})

it("分片 Worker 返回错误时通知上传方, 不遗留等待中的文件", async () => {
    const { controller, strategy, end, error } = setup(false)
    await controller.init(true, false)
    await vi.waitFor(() => expect(error).toHaveBeenCalledExactlyOnceWith(new Error("分片读取失败")))
    expect(strategy.uploadChunk).not.toHaveBeenCalled()
    expect(end).not.toHaveBeenCalled()
})
