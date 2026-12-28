/**
 * FilePath    : blog-client\src\components\hooks\usePagination\latest.test.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2026 by jiaopengzi, All Rights Reserved.
 * Description : 路由分页与本地分页的迟到回包回归
 */
import { describe, expect, it, vi } from "vitest"
import { reactive } from "vue"

import { getEmptyPagination, type Pagination } from "@/api/response"

import { usePagination, usePaginationNoRouter } from "./index"

describe.each([true, false])("分页, 路由模式 %s", (router) => {
    const setup = () => {
        const page = reactive(getEmptyPagination<number>())
        const req = reactive({ current_page: 1, page_size: 10, filter: { name: "old" } })
        const first = Promise.withResolvers<Pagination<number>>()
        const second = Promise.withResolvers<Pagination<number>>()
        const api = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
        const hook = router ? usePagination(page, api, req, async () => {}, true) : usePaginationNoRouter(page, api, req)
        return { page, req, first, second, api, hook }
    }
    it.each(["data", "empty", "error"])("迟到的 %s 不得覆盖当前查询", async (old) => {
        const { page, req, first, second, api, hook } = setup()
        const a = hook.updateCurrentPage(2)
        await Promise.resolve()
        req.filter.name = "new"
        const b = hook.updateCurrentPage(3)
        second.resolve({ ...getEmptyPagination<number>(), current_page: 3, records: [3], total: 30 })
        await b
        if (old === "error") first.reject(new Error("old"))
        else first.resolve({ ...getEmptyPagination<number>(), current_page: 2, records: [2], total: old === "empty" ? 0 : 30 })
        await a
        expect(api.mock.calls[0]?.[0]).toMatchObject({ current_page: 2, filter: { name: "old" } })
        expect(req.current_page).toBe(3)
        expect(page).toMatchObject({ current_page: 3, records: [3], total: 30 })
    })
    it("最新空页清理旧记录与高亮, 当前请求异常仍向上报告", async () => {
        const { page, first, second, hook } = setup()
        page.records = [1]
        page.highlight = [{ x: ["old"] }]
        first.resolve(getEmptyPagination<number>())
        await hook.updatePageSize(20)
        expect(page).toMatchObject({ page_size: 20, records: [], highlight: [] })
        const next = hook.updatePaginate()
        second.reject(new Error("current"))
        await expect(next).rejects.toThrow("current")
    })
})
