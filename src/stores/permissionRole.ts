/**
 * FilePath    : blog-client\src\stores\permissionRole.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2025 by jiaopengzi, All Rights Reserved.
 * Description : 按完整快照刷新权限与会员角色
 */

import { acceptHMRUpdate, defineStore } from "pinia"

import { getMembershipRolesAPI } from "@/api/membership/getRoles"
import { getPermissionsAPI } from "@/api/permissionRole/getPermissions"
import { hasPermissionAPI } from "@/api/permissionRole/hasPermission"
import { PermissionNames } from "@/api/permissionRole/permissionNames"
import { getRolesAPI, type RoleWithLimit } from "@/api/permissionRole/role"
import { ResponseCode } from "@/api/response"
import { kebabToPascalCase } from "@/utils/namingConversion"

import { LocalStorageKey } from "./local"

// // feature01 (260829-08): PermissionNames 权限名枚举已抽至 @/api/permissionRole/permissionNames.ts
// // (后端接口契约的纯枚举, Nitro server 边界可直接引用); 此处 re-export 保持既有引用零改动
// export { PermissionNames } from "@/api/permissionRole/permissionNames"

// SSR 守卫 (计划 1.7): 服务端无 localStorage, 读写替换为 no-op 替身
const safeLocalStorage: Storage =
    typeof localStorage !== "undefined"
        ? localStorage
        : ({
              getItem: () => null,
              setItem: () => {},
              removeItem: () => {},
              clear: () => {},
              key: () => null,
              get length() {
                  return 0
              },
          } as unknown as Storage)

/**
 * PostDetailEditCacheScope 文章详情编辑权限缓存作用域枚举
 * 用于区分匿名态与已认证态的本地权限缓存, 避免不同登录态之间互相污染
 */
export enum PostDetailEditCacheScope {
    Anonymous = "anonymous",
    Authenticated = "authenticated",
}

/**
 * PostDetailEditCachePayload 文章详情编辑权限缓存结构
 * 用于持久化当前缓存作用域及对应的编辑权限值
 */
interface PostDetailEditCachePayload {
    scope: PostDetailEditCacheScope
    enabled: boolean
}

// 定义权限接口
export interface Permission {
    permission_name: PermissionNames // 权限名称
    description: string // 权限描述
}

export interface PermissionRoleStore {
    roles: RoleWithLimit
    permissionList: Permission[]
    membershipRoles: string[] // 会员角色列表
    isLoadedPermissionRole: boolean
    refreshFailed: boolean
    refreshId: number
}

// 创建一个空的权限角色存储
function createEmptyPermissionRoleStore(): PermissionRoleStore {
    return {
        roles: { roles: [], permission_role: {} },
        permissionList: [],
        membershipRoles: [],
        isLoadedPermissionRole: false,
        refreshFailed: false,
        refreshId: 0,
    }
}

export const usePermissionRoleStore = defineStore("permissionRole", {
    state: () => createEmptyPermissionRoleStore(),

    getters: {
        // 获取系统角色列表
        getSystemRoles(): RoleWithLimit {
            return this.roles
        },

        // 权限列表
        getPermissionList(): Permission[] {
            return this.permissionList
        },

        // 获取会员角色列表
        getMembershipRoles(): string[] {
            return this.membershipRoles
        },

        // 是否已加载
        getIsLoaded(): boolean {
            return this.isLoadedPermissionRole
        },
    },

    actions: {
        /**
         * readPostDetailEditCache 读取文章详情编辑权限缓存
         * 仅当缓存作用域与当前登录态一致时才返回缓存值
         * @param scope - 当前权限缓存作用域
         * @returns 命中缓存时返回权限值, 否则返回 null
         */
        readPostDetailEditCache(scope: PostDetailEditCacheScope): boolean | null {
            const localStorageData = safeLocalStorage.getItem(LocalStorageKey.PostDetailEditEnable)

            if (!localStorageData) {
                return null
            }

            try {
                const payload = JSON.parse(localStorageData) as boolean | PostDetailEditCachePayload

                if (typeof payload === "boolean") {
                    return scope === PostDetailEditCacheScope.Anonymous ? payload : null
                }

                if (payload?.scope !== scope || typeof payload.enabled !== "boolean") {
                    return null
                }

                return payload.enabled
            } catch {
                return null
            }
        },

        /**
         * writePostDetailEditCache 写入文章详情编辑权限缓存
         * 会同时记录当前登录态作用域, 以便后续按作用域读取
         * @param scope - 当前权限缓存作用域
         * @param enabled - 当前权限值
         * @returns 无返回值
         */
        writePostDetailEditCache(scope: PostDetailEditCacheScope, enabled: boolean): void {
            const payload: PostDetailEditCachePayload = {
                scope,
                enabled,
            }

            safeLocalStorage.setItem(LocalStorageKey.PostDetailEditEnable, JSON.stringify(payload))
        },

        /**
         * update 按需更新权限角色相关数据
         * 仅当明确要求强制从服务器获取时, 才会触发远端更新
         * @param is_get_from_server - 是否强制从服务器刷新权限角色数据, 默认为 false
         * @returns Promise 在更新流程结束后完成
         */
        async update(is_get_from_server: boolean = false): Promise<void> {
            if (is_get_from_server) {
                await this.updateFromServer()
            }
        },

        /**
         * updateFromServer 从服务器更新权限角色与会员角色数据
         * 三个依赖必须同时成功, 失败时保留上次可用快照. 迟到的刷新不得覆盖新结果.
         * @returns 本次是否提交了完整快照.
         */
        async updateFromServer(): Promise<boolean> {
            const id = ++this.refreshId
            try {
                const [{ data: role }, { data: permission }, { data: membership }] = await Promise.all([
                    getRolesAPI(),
                    getPermissionsAPI(),
                    getMembershipRolesAPI(),
                ])
                if (id !== this.refreshId) return false
                if (
                    role.code !== ResponseCode.GetRoleSuccess ||
                    !Array.isArray(role.data?.roles) ||
                    !role.data.roles.length ||
                    !role.data.roles.every((item) => item?.role_name && Array.isArray(item.permission_names)) ||
                    permission.code !== ResponseCode.GetPermissionSuccess ||
                    !Array.isArray(permission.data) ||
                    !permission.data.length ||
                    membership.code !== ResponseCode.MembershipGetRolesSuccess ||
                    !Array.isArray(membership.data)
                ) {
                    this.refreshFailed = true
                    return false
                }

                // $patch 对普通对象默认递归合并, 整体替换才能清空最后一条配额.
                this.$patch((state) => {
                    state.roles = { ...role.data, permission_role: role.data.permission_role ?? {} }
                    state.permissionList = permission.data
                    state.membershipRoles = membership.data
                    state.isLoadedPermissionRole = true
                    state.refreshFailed = false
                })
                return true
            } catch {
                if (id === this.refreshId) this.refreshFailed = true
                return false
            }
        },

        /**
         * hasPermissionByServer 通过服务端接口判断当前用户是否具备指定权限
         * @param permission - 待校验的权限名称
         * @returns Promise 解析为布尔值, true 表示具备权限
         */
        async hasPermissionByServer(permission: PermissionNames): Promise<boolean> {
            const res = await hasPermissionAPI({ permission_name: permission })
            return res.data.code === ResponseCode.HasPermission
        },

        /**
         * postDetailEditEnable 获取文章详情编辑权限
         * 优先读取与当前登录态匹配的本地缓存, 未命中时再请求服务端并回写缓存
         * @param scope - 当前权限缓存作用域, 默认为匿名态
         * @param isFromServer - 是否跳过缓存并强制从服务器获取, 默认为 false
         * @returns Promise 解析为是否允许在文章详情页展示编辑入口
         */
        async postDetailEditEnable(scope: PostDetailEditCacheScope = PostDetailEditCacheScope.Anonymous, isFromServer = false): Promise<boolean> {
            if (!isFromServer) {
                const cachedFlag = this.readPostDetailEditCache(scope)
                if (cachedFlag !== null) {
                    return cachedFlag
                }
            }

            // 如果没有, 则从服务器获取权限, 并存入本地
            const flag = await this.hasPermissionByServer(PermissionNames.LoginAdmin)

            this.writePostDetailEditCache(scope, flag)

            return flag
        },

        // 开发环境下检查权限枚举是否有遗漏
        async devCheckPermissionNames(): Promise<void> {
            await this.updateFromServer()
            let newPermissionNames = ""
            const permissions = this.permissionList
            for (let i = 0; i < permissions.length; i++) {
                const keyPascalCase = kebabToPascalCase(permissions[i]!.permission_name)
                if (!(keyPascalCase in PermissionNames)) {
                    // 如果 key 中包含 - 则添加
                    const enumEntry = `${keyPascalCase} = '${keyPascalCase}',`
                    newPermissionNames += enumEntry + "\n"
                }
            }
            if (newPermissionNames) {
                console.error("前端权限和后端权限有差异:\n 请将如下内容添加到枚举 enum PermissionNames 中\n" + newPermissionNames)
            }
        },
    },
})

// 允许开发环境下进行热更新 HMR (Hot Module Replacement)
if (import.meta.hot) {
    import.meta.hot.accept(acceptHMRUpdate(usePermissionRoleStore, import.meta.hot))
}
