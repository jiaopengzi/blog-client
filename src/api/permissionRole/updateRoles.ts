/**
 * FilePath    : blog-client\src\api\permissionRole\updateRoles.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2025 by jiaopengzi, All Rights Reserved.
 * Description : 按快照版本更新角色权限
 */

import { request, routerGroup } from "@/api/request"
import type { Res, ResPromise } from "@/api/response"
import { PermissionNames } from "@/api/permissionRole/permissionNames"

// 更新列表角色权限请求参数
export interface UpdateRolesRequest {
    version?: string // 仅传入生成编辑草稿时的原始版本
    roles: UpdateRoleRequest[]
}

// 单行角色权限请求参数
export interface UpdateRoleRequest {
    role_name: string
    permission_names: PermissionNames[]
}

// 更新列表角色权限
export function updateRolesAPI(requestData: UpdateRolesRequest): ResPromise<Res<void>> {
    const urlStr = routerGroup + "/role/update-roles"
    return request({
        url: urlStr,
        method: "post",
        data: requestData,
    })
}
