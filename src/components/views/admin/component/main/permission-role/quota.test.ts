/**
 * FilePath    : blog-client\src\components\views\admin\component\main\permission-role\quota.test.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2026 by jiaopengzi, All Rights Reserved.
 * Description : 权限配额读取时序与写入边界回归
 */

import type { FormInstance } from "element-plus"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { ref } from "vue"

import { PermissionNames } from "@/api/permissionRole/permissionNames"

import { useQuotaEditor } from "./quota"
import type { PermissionRole, PermissionRow } from "./types"
import { getRoleSelection } from "./utils"

const mocks = vi.hoisted(() => ({
    read: vi.fn(),
    remove: vi.fn(),
    save: vi.fn(),
    confirm: vi.fn(),
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
}))

vi.mock("element-plus", () => ({ ElMessageBox: { confirm: mocks.confirm } }))
vi.mock("@/utils/message", () => ({ MessageUtil: mocks }))
vi.mock("@/api/permissionRole/getPermissionRole", () => ({ getPermissionRoleAPI: mocks.read }))
vi.mock("@/api/permissionRole/deletePermissionRole", () => ({ deletePermissionRoleAPI: mocks.remove }))
vi.mock("@/api/permissionRole/upsertPermissionRole", () => ({ upsertPermissionRoleAPI: mocks.save }))

const permission = PermissionNames.AddAvatar
const quota = (name: string, count: number) => ({ permission_name: permission, role_name: name, limit_count: count, limit_period: 600 })
const response = (name: string, count: number) => ({ data: { code: 8407, data: quota(name, count) } })
const form = { validate: () => Promise.resolve(true) } as unknown as FormInstance

function setup() {
    const quotas = ref<Record<string, PermissionRole>>({ AddAvatarAuthor: quota("Author", 10), AddAvatarSubscriber: quota("Subscriber", 3) })
    return { quotas, ...useQuotaEditor(quotas) }
}

describe("权限配额", () => {
    beforeEach(() => {
        vi.resetAllMocks()
        mocks.confirm.mockResolvedValue("confirm")
        mocks.remove.mockResolvedValue({ data: { code: 8405, msg: "ok" } })
        mocks.save.mockResolvedValue({ data: { code: 8404, msg: "ok" } })
    })

    it.each([["Subscriber"], ["Author"]])("迟到回包无法覆盖新打开的 %s", async (role) => {
        const editor = setup()
        const first = Promise.withResolvers<unknown>()
        mocks.read.mockReturnValueOnce(first.promise).mockResolvedValueOnce(response(role, 3))
        const a = editor.open(permission, "Author")
        await editor.save(form)
        expect(mocks.save).not.toHaveBeenCalled()
        editor.visible.value = false
        await editor.open(permission, role)
        first.resolve(response("Author", 10))
        await a
        expect(editor.form).toEqual(quota(role, 3))
    })

    it("A → B → A, 关闭后旧响应和迟到异常均失效", async () => {
        const editor = setup()
        const first = Promise.withResolvers<unknown>()
        const second = Promise.withResolvers<unknown>()
        mocks.read.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise).mockResolvedValueOnce(response("Author", 9))
        const a = editor.open(permission, "Author")
        const b = editor.open(permission, "Subscriber")
        await editor.open(permission, "Author")
        editor.visible.value = false
        first.resolve(response("Author", 10))
        second.reject(new Error("读取失败"))
        await Promise.all([a, b])
        expect(editor.form.limit_count).toBe(9)
        expect(editor.state.value).toBe("ready")
    })

    it("读取失败或身份不匹配禁止提交, 无配额时可以新建", async () => {
        const editor = setup()
        mocks.read
            .mockResolvedValueOnce({ data: { code: 9000 } })
            .mockResolvedValueOnce(response("Subscriber", 3))
            .mockResolvedValueOnce({ data: { code: 8406 } })
        const verifyDisabled = async () => {
            await editor.open(permission, "Author")
            expect(editor.disabled.value).toBe(true)
            await editor.save(form, true)
        }
        await verifyDisabled()
        await verifyDisabled()
        await editor.open(permission, "Author")
        await editor.save(form)
        expect(mocks.remove).not.toHaveBeenCalled()
        editor.form.limit_count = 5
        await editor.save(form)
        expect(editor.quotas.value.AddAvatarAuthor?.limit_count).toBe(5)
        expect(editor.quotas.value.AddAvatarSubscriber?.limit_count).toBe(3)
    })

    it.each([
        [true, 0],
        [false, 0],
        [false, 600],
    ] as const)("已有记录, 删除按钮 %s, 秒数 %s, 取消和确认移除", async (remove, period) => {
        const editor = setup()
        mocks.read.mockResolvedValueOnce(response("Subscriber", 3))
        await editor.open(permission, "Subscriber")
        editor.form.limit_count = 0
        editor.form.limit_period = period
        mocks.confirm.mockRejectedValueOnce("cancel")
        await editor.save(form, remove)
        expect(mocks.remove).not.toHaveBeenCalled()
        await editor.save(form, remove)
        expect(mocks.remove).toHaveBeenCalledWith({ role_name: "Subscriber", permission_name: permission })
        expect(mocks.save).not.toHaveBeenCalled()
        expect(editor.quotas.value.AddAvatarSubscriber).toBeUndefined()
        expect(editor.quotas.value.AddAvatarAuthor).toEqual(quota("Author", 10))
    })

    it("写失败后保留原值与草稿, 重新提交只改一格", async () => {
        const editor = setup()
        mocks.read.mockResolvedValueOnce(response("Author", 10))
        await editor.open(permission, "Author")
        editor.form.limit_count = 8
        mocks.save.mockResolvedValueOnce({ data: { code: 9000, msg: "失败", data: null } })
        await editor.save(form)
        expect(editor.quotas.value.AddAvatarAuthor?.limit_count).toBe(10)
        expect(editor.form.limit_count).toBe(8)
        await editor.save(form)
        expect(editor.quotas.value.AddAvatarAuthor?.limit_count).toBe(8)
        expect(editor.quotas.value.AddAvatarSubscriber?.limit_count).toBe(3)
    })

    it.each([0, 1, 37, 38])("从 %i 个勾选项推导表头状态", (count) => {
        const rows = Array.from({ length: 38 }, (_, i) => Object.assign({} as PermissionRow, { Editor: i < count }))
        expect(getRoleSelection(rows, "Editor")).toEqual({ allSelected: count === 38, indeterminate: count > 0 && count < 38 })
    })
})
