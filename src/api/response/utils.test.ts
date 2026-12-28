/**
 * FilePath    : blog-client\src\api\response\utils.test.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2026 by jiaopengzi, All Rights Reserved.
 * Description : 业务错误提示兼容响应包装与空值
 */
import { describe, expect, it } from "vitest"

import { handleResErr } from "./utils"

describe("错误提示", () => {
    it.each([
        { data: { name: "字段错误" }, msg: "失败：字段错误" },
        { data: null, msg: "失败" },
        { data: "", msg: "失败" },
        { data: undefined, msg: "失败" },
        { data: { state: 1 }, msg: "失败" },
    ])("兼容 $data", ({ data, msg }) => {
        const body = { code: 9000, msg: "失败", data }
        expect(handleResErr(body)).toBe(msg)
        expect(handleResErr({ data: body, status: 200, statusText: "OK", headers: {}, config: {} })).toBe(msg)
    })
})
