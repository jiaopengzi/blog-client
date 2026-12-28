/**
 * FilePath    : blog-client\src\components\common\post-list-admin\api.test.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2026 by jiaopengzi, All Rights Reserved.
 * Description : 批量状态变更后的渲染缓存失效时机
 */

import { beforeEach, describe, expect, it, vi } from "vitest"

import { PostStatusCode } from "@/api/post/common"
import { ResponseCode } from "@/api/response"
import { updateBatchStatus } from "./api"

const mocks = vi.hoisted(() => ({ submit: vi.fn(), poll: vi.fn(), invalidate: vi.fn() }))
vi.mock("@/api/post/batchOperationPostStatus", () => ({ batchOperationPostStatusAPI: mocks.submit }))
vi.mock("@/api/post/viewByAdmin", () => ({ viewPostByAdminAPI: vi.fn() }))
vi.mock("@/utils/getStreamIDsStatus", () => ({ pollingGetStreamIDsStatus: mocks.poll }))
vi.mock("@/utils/ssrCache", () => ({ invalidateSsrRenderCache: mocks.invalidate }))

const req = {
    operation_list: [
        { id: "p1", post_status: PostStatusCode.Publish },
        { id: "p2", post_status: PostStatusCode.Draft },
    ],
}
const accepted = { data: { code: ResponseCode.PostStatusBatchOperationSuccess, data: { stream_items: [{ id: "s1" }, { id: "s2" }] } } }

describe("批量切换文章状态", () => {
    beforeEach(() => vi.resetAllMocks())
    it("整批任务处理后只请求一次缓存失效", async () => {
        mocks.submit.mockResolvedValue(accepted)
        expect(await updateBatchStatus(req)).toBe(accepted)
        expect(mocks.submit).toHaveBeenCalledExactlyOnceWith(req)
        expect(mocks.poll).toHaveBeenCalledExactlyOnceWith(accepted.data.data.stream_items)
        expect(mocks.invalidate).toHaveBeenCalledTimes(1)
        expect(mocks.poll).toHaveBeenCalledBefore(mocks.invalidate)
    })
    it("无需等待异步任务时仍清理缓存", async () => {
        mocks.submit.mockResolvedValue({ data: { code: accepted.data.code } })
        await updateBatchStatus(req)
        expect(mocks.poll).not.toHaveBeenCalled()
        expect(mocks.invalidate).toHaveBeenCalledTimes(1)
    })
    it("批次已提交, 查询任务失败仍请求一次失效", async () => {
        mocks.submit.mockResolvedValue(accepted)
        mocks.poll.mockRejectedValue(new Error("timeout"))
        await expect(updateBatchStatus(req)).rejects.toThrow("timeout")
        expect(mocks.invalidate).toHaveBeenCalledTimes(1)
    })
    it("业务失败时不请求失效", async () => {
        mocks.submit.mockResolvedValue({ data: { code: 9000 } })
        await updateBatchStatus(req)
        expect(mocks.invalidate).not.toHaveBeenCalled()
    })
})
