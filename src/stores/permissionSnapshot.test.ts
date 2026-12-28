/**
 * FilePath    : blog-client\src\stores\permissionSnapshot.test.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2026 by jiaopengzi, All Rights Reserved.
 * Description : 权限快照部分失败、重试与并发刷新
 */
import { createPinia, setActivePinia } from "pinia"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { usePermissionRoleStore } from "./permissionRole"

const mocks = vi.hoisted(() => ({ roles: vi.fn(), permissions: vi.fn(), members: vi.fn() }))
vi.mock("@/api/permissionRole/role", () => ({ getRolesAPI: mocks.roles }))
vi.mock("@/api/permissionRole/getPermissions", () => ({ getPermissionsAPI: mocks.permissions }))
vi.mock("@/api/membership/getRoles", () => ({ getMembershipRolesAPI: mocks.members }))

function role(version: string) {
    return { data: { code: 8400, data: { version, roles: [{ role_name: "Editor", permission_names: [] }], permission_role: {} } } }
}
describe("权限快照", () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        mocks.roles.mockResolvedValue(role("1"))
        mocks.permissions.mockResolvedValue({ data: { code: 8300, data: [{ permission_name: "AddAvatar" }] } })
        mocks.members.mockResolvedValue({ data: { code: 2713, data: [] } })
    })
    it.each(["roles", "permissions", "members"] as const)("%s 失败时不提交部分结果, 恢复后刷新", async (key) => {
        const store = usePermissionRoleStore()
        mocks[key].mockResolvedValueOnce({ data: { code: 9000 } })
        expect(await store.updateFromServer()).toBe(false)
        expect(store.getSystemRoles.roles).toEqual([])
        expect(store.getIsLoaded).toBe(false)
        expect(await store.updateFromServer()).toBe(true)
        expect(store.getIsLoaded).toBe(true)
        expect(store.refreshFailed).toBe(false)
        mocks.roles.mockResolvedValue(role("2"))
        mocks[key].mockRejectedValueOnce(new Error("network"))
        expect(await store.updateFromServer()).toBe(false)
        expect(store.getSystemRoles.version).toBe("1")
        expect(store.refreshFailed).toBe(true)
        expect(await store.updateFromServer()).toBe(true)
        expect(store.getSystemRoles.version).toBe("2")
    })
    it("并发刷新保留新版本且空映射清除旧配额", async () => {
        const store = usePermissionRoleStore()
        store.roles.permission_role.a = {} as never
        const slow = Promise.withResolvers<unknown>()
        mocks.roles.mockReturnValueOnce(slow.promise)
        const first = store.updateFromServer()
        await store.updateFromServer()
        slow.resolve(role("0"))
        await first
        expect(store.getSystemRoles.version).toBe("1")
        expect(store.roles.permission_role).toEqual({})
    })
})
