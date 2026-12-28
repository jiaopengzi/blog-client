/**
 * FilePath    : blog-client\server\utils\optionAsset.test.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2026 by jiaopengzi, All Rights Reserved.
 * Description : 配置读取异常不得删除图标镜像
 */

import { beforeEach, describe, expect, it, vi } from "vitest"

import { syncFaviconMirror } from "./favicon"

const mocks = vi.hoisted(() => ({ fetch: vi.fn(), remove: vi.fn(), write: vi.fn() }))
vi.mock("ofetch", () => ({ $fetch: { create: () => mocks.fetch } }))
vi.mock("node:fs/promises", () => ({ default: { rm: mocks.remove, writeFile: mocks.write } }))
vi.mock("./optionAsset", async (importOriginal) => {
    const actual = await importOriginal<typeof import("./optionAsset")>()
    return { ...actual, resolveOptionPublicDir: () => "/fixture" }
})

describe("favicon 镜像", () => {
    beforeEach(() => {
        vi.resetAllMocks()
    })
    it.each([
        { code: 9000, data: { favicon: { value: "" } } },
        { code: 2317, data: null },
        { code: 2317, data: {} },
        { code: 2317, data: { favicon: { value: null } } },
        { code: 2317, data: { favicon: { value: "  " } } },
    ])("业务异常或数据不完整时保留旧文件", async (data) => {
        mocks.fetch.mockResolvedValue(data)
        expect(await syncFaviconMirror("http://127.0.0.1")).toMatchObject({ ok: false, action: "failed" })
        expect(mocks.fetch).toHaveBeenCalledTimes(1)
        expect(mocks.remove).not.toHaveBeenCalled()
        expect(mocks.write).not.toHaveBeenCalled()
    })
    it("业务成功且明确清空才删除", async () => {
        mocks.fetch.mockResolvedValue({ code: 2317, data: { favicon: { value: "" } } })
        expect(await syncFaviconMirror("http://127.0.0.1")).toEqual({ ok: true, action: "removed" })
        expect(mocks.remove).toHaveBeenCalledTimes(1)
    })
})
