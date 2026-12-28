/**
 * FilePath    : blog-client\src\api\request\retryPolicy.test.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2026 by jiaopengzi, All Rights Reserved.
 * Description : 请求传输与业务处理的重试边界
 */

import { beforeEach, describe, expect, it, vi } from "vitest"

import { request } from "./ofetch"

const mocks = vi.hoisted(() => ({ raw: vi.fn(), refresh: vi.fn(), setup: vi.fn(), sync: { session: Symbol("session") } }))
vi.mock("ofetch", () => ({ $fetch: { create: () => ({ raw: mocks.raw }) } }))
vi.mock("@/stores/user", () => ({ useUserStore: () => ({ accessToken: "" }) }))
vi.mock("./tabSyncManager", () => ({ tabSyncManager: mocks.sync }))
vi.mock("./ofetchHandlers", () => ({ handleAccessTokenRefresh: mocks.refresh, handleSetupStatus: mocks.setup }))

const write = { method: "post", url: "/api/v1/order/refund" }
const read = { method: "post", url: "/api/v1/order/get-by-id" }
const ok = { status: 200, headers: {}, _data: { code: 5005 } }
const unavailable = Object.assign(new Error("503"), { response: { status: 503, headers: {} } })

describe("重试策略", () => {
    beforeEach(() => vi.resetAllMocks())
    it("正常响应只发送一次", async () => {
        mocks.raw.mockResolvedValue(ok)
        await expect(request(write)).resolves.toMatchObject({ status: 200 })
        expect(mocks.raw).toHaveBeenCalledTimes(1)
    })
    it.each([write, read])("$url 收到 503 不补发", async (config) => {
        mocks.raw.mockRejectedValue(unavailable)
        await expect(request(config)).rejects.toMatchObject({ response: { status: 503 } })
        expect(mocks.raw).toHaveBeenCalledTimes(1)
    })
    it.each([write, read])("$url 处理器抛错保留原异常, 不再次请求", async (config) => {
        const error = new Error("业务处理失败")
        mocks.raw.mockResolvedValue(ok)
        mocks.refresh.mockRejectedValue(error)
        await expect(request(config)).rejects.toBe(error)
        expect(mocks.raw).toHaveBeenCalledTimes(1)
        expect(mocks.refresh).toHaveBeenCalledTimes(1)
    })
    it.each([
        write,
        { method: "post", url: "/api/v1/order/create" },
        { method: "post", url: "/api/v1/pay/query" },
        { method: "get", url: "/api/v1/social/unbind?login-type=QQ" },
    ])("$url 无响应不重放写操作", async (config) => {
        mocks.raw.mockRejectedValue(new Error("网络错误"))
        await expect(request(config)).rejects.toThrow("网络错误")
        expect(mocks.raw).toHaveBeenCalledTimes(1)
        expect(mocks.raw.mock.calls[0]?.[1]).toMatchObject({ retry: 0 })
    })
    it("只读 POST 无响应重试一次", async () => {
        mocks.raw.mockRejectedValueOnce(new Error("网络错误")).mockResolvedValueOnce(ok)
        await expect(request(read)).resolves.toMatchObject({ status: 200 })
        expect(mocks.raw).toHaveBeenCalledTimes(2)
    })
    it("只读 POST 重试时保留第二次 HTTP 错误", async () => {
        mocks.raw.mockRejectedValueOnce(new Error("网络错误")).mockRejectedValueOnce(unavailable)
        await expect(request(read)).rejects.toMatchObject({ response: { status: 503 } })
        expect(mocks.raw).toHaveBeenCalledTimes(2)
    })
    it("切换账号后不再重放旧账号查询", async () => {
        mocks.raw.mockImplementationOnce(async () => {
            mocks.sync.session = Symbol("session")
            throw new Error("网络错误")
        })
        await expect(request(read)).rejects.toThrow("网络错误")
        expect(mocks.raw).toHaveBeenCalledTimes(1)
    })
})
