/**
 * FilePath    : blog-client\src\components\views\admin\component\main\permission-role\quota.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2026 by jiaopengzi, All Rights Reserved.
 * Description : 权限单元格独立读取, 保存与解除限制
 */

import { ElMessageBox, type FormInstance } from "element-plus"
import { computed, reactive, ref, watch, type Ref } from "vue"

import { deletePermissionRoleAPI } from "@/api/permissionRole/deletePermissionRole"
import { getPermissionRoleAPI } from "@/api/permissionRole/getPermissionRole"
import { PermissionNames } from "@/api/permissionRole/permissionNames"
import { upsertPermissionRoleAPI } from "@/api/permissionRole/upsertPermissionRole"
import { handleResErr, ResponseCode } from "@/api/response"
import { MessageUtil } from "@/utils/message"

import type { PermissionRole } from "./types"

/**
 * 每个弹窗只接受当前会话的读取结果. 配额与整表草稿独立提交.
 * @param quotas - 当前快照的配额映射, 写成功后只变更目标单元格.
 * @returns 弹窗状态和操作. 读取或写入失败时保留表单以便重试.
 */
export function useQuotaEditor(quotas: Ref<Record<string, PermissionRole>>) {
    const visible = ref(false)
    const state = ref<"loading" | "ready" | "failed">("loading")
    const saving = ref(false)
    const exists = ref(false)
    const form = reactive<PermissionRole>({
        permission_name: PermissionNames.AddMedia,
        role_name: "",
        limit_count: 0,
        limit_period: 0,
    })
    const disabled = computed(() => state.value !== "ready" || saving.value)
    let generation = 0

    watch(
        visible,
        (show) => {
            if (!show) generation++
        },
        { flush: "sync" },
    )

    const open = async (permission_name: PermissionNames, role_name: string) => {
        if (saving.value) return
        const id = ++generation
        const current = () => visible.value && generation === id && form.permission_name === permission_name && form.role_name === role_name
        state.value = "loading"
        exists.value = false
        Object.assign(form, { permission_name, role_name, limit_count: 0, limit_period: 0 })
        visible.value = true
        try {
            const { data } = await getPermissionRoleAPI({ permission_name, role_name })
            if (!current()) return
            if (data.code === ResponseCode.GetPermissionRoleIsNoData) {
                state.value = "ready"
                return
            }
            const quota = data.data
            if (
                data.code !== ResponseCode.GetPermissionRoleSuccess ||
                quota?.permission_name !== permission_name ||
                quota.role_name !== role_name ||
                !Number.isSafeInteger(quota.limit_count) ||
                !Number.isSafeInteger(quota.limit_period)
            ) {
                state.value = "failed"
                return
            }
            form.limit_count = quota.limit_count
            form.limit_period = quota.limit_period
            exists.value = true
            state.value = "ready"
        } catch {
            if (current()) state.value = "failed"
        }
    }

    const save = async (formEl: FormInstance | undefined, remove = false) => {
        if (!visible.value || disabled.value || !formEl) return
        const id = generation
        saving.value = true
        try {
            if (!remove && !(await formEl.validate().catch(() => false))) return
            if (id !== generation) return
            const { permission_name, role_name } = form
            const key = permission_name + role_name
            const limit_count = Number(form.limit_count)
            // 次数手输为 0 与快捷项语义一致, 不依赖残留的秒数判定旧记录是否存在.
            if (remove || limit_count === 0) {
                if (!exists.value) {
                    MessageUtil.warning("权限默认不限制，无需操作。")
                    return
                }
                const confirmed = await ElMessageBox.confirm("确认移除该角色的此项限制？", "移除限制", {
                    confirmButtonText: "移除限制",
                    cancelButtonText: "取消",
                    type: "warning",
                }).then(
                    () => true,
                    () => false,
                )
                if (!confirmed || id !== generation) return
                const { data } = await deletePermissionRoleAPI({ permission_name, role_name })
                if (data.code !== ResponseCode.DeletePermissionRoleSuccess) {
                    if (data.code === ResponseCode.RoleVersionConflict || data.code === ResponseCode.RoleCachePending) state.value = "failed"
                    MessageUtil.error(handleResErr(data), 0)
                    return
                }
                delete quotas.value[key]
                MessageUtil.success(data.msg, 6000)
            } else {
                const req = { permission_name, role_name, limit_count, limit_period: Number(form.limit_period) }
                const { data } = await upsertPermissionRoleAPI(req)
                if (data.code !== ResponseCode.UpsertPermissionRoleSuccess) {
                    if (data.code === ResponseCode.RoleVersionConflict || data.code === ResponseCode.RoleCachePending) state.value = "failed"
                    MessageUtil.error(handleResErr(data), 0)
                    return
                }
                quotas.value[key] = req
                MessageUtil.success(data.msg, 6000)
            }
            visible.value = false
        } catch {
            MessageUtil.error("配额更新结果未知，请重新读取后确认。")
            state.value = "failed"
        } finally {
            saving.value = false
        }
    }

    return { visible, form, state, disabled, saving, open, save }
}
