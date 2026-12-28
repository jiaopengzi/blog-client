<!--
 * FilePath    : blog-client\src\components\views\admin\component\main\permission-role\index.vue
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2025 by jiaopengzi, All Rights Reserved.
 * Description : 权限草稿、版本提交与单项配额管理
-->

<template>
    <section>
        <div class="container">
            <div class="btns">
                <el-button v-permission="PermissionNames.PermissionRole" type="primary" :disabled="!editable" :loading="submitting" @click="updatePermission">
                    更新权限
                </el-button>
                <template v-if="!permissionRoleStore.getIsLoaded || permissionRoleStore.refreshFailed || conflict">
                    <span>{{ refreshHint }}</span>
                    <el-button :loading="refreshing" @click="retryRefresh">重新加载</el-button>
                </template>
            </div>
            <el-table :data="permissionsData" class="permission-table" table-layout="auto" stripe height="calc(100vh - 142px)">
                <!-- 序号列 -->
                <el-table-column prop="permissionIndex" label="序号" width="100"></el-table-column>
                <!-- 权限名称列 -->
                <el-table-column prop="permissionDescription" label="权限" width="180"></el-table-column>

                <!-- 循环生成角色列 -->
                <el-table-column v-for="role in headers" :key="role.role_name">
                    <template #header>
                        <div class="header-wrapper">
                            {{ role.description }}
                            <el-checkbox
                                :model-value="role.allSelected"
                                :indeterminate="role.indeterminate"
                                @change="selectAll(role.role_name, $event === true)"
                                :disabled="!editable || disabledRoleNames.has(role.role_name)"
                            ></el-checkbox>
                        </div>
                    </template>
                    <template #default="{ row }">
                        <div class="cell">
                            <div class="cell-top" :class="{ 'show-edit': row[role.role_name] }">
                                <el-checkbox
                                    class="cell-checkbox"
                                    v-model="row[role.role_name]"
                                    :disabled="!editable || disabledRoleNames.has(role.role_name)"
                                ></el-checkbox>
                                <el-button
                                    type="primary"
                                    class="cell-edit"
                                    :disabled="!editable || saving"
                                    v-if="!disabledRoleNames.has(role.role_name)"
                                    @click="handleCellEditClick(row.permissionName, role.role_name)"
                                    >编辑</el-button
                                >
                            </div>
                            <span class="cell-down" v-if="!disabledRoleNames.has(role.role_name)">
                                {{
                                    getSafeProperty(permissionRole, row.permissionName + role.role_name)?.limit_count
                                        ? `限制次数:${getSafeProperty(permissionRole, row.permissionName + role.role_name)?.limit_count}`
                                        : ""
                                }}</span
                            >
                        </div>
                    </template>
                </el-table-column>
            </el-table>
        </div>
        <!-- 弹窗 edit -->
        <el-dialog v-model="visible" :close-on-click-modal="!saving" :close-on-press-escape="!saving" :show-close="!saving" destroy-on-close width="35%">
            <template #header>
                <h3>编辑</h3>
            </template>
            <template #default>
                <div v-if="state === 'failed'">
                    配额读取失败，无法提交。
                    <el-button @click="open(permissionRoleForm.permission_name, permissionRoleForm.role_name)">重新读取</el-button>
                </div>
                <el-form
                    v-loading="state === 'loading'"
                    :disabled="disabled"
                    :rules="rules"
                    :label-position="labelPosition"
                    label-width="100px"
                    ref="permissionRoleFormRef"
                    :model="permissionRoleForm"
                    class="permission-role-form"
                    :size="formSize"
                    status-icon
                >
                    <el-form-item label="权限名称">
                        <el-input v-model="permissionRoleForm.permission_name" disabled />
                    </el-form-item>

                    <el-form-item label="角色名称">
                        <el-input v-model="permissionRoleForm.role_name" disabled />
                    </el-form-item>
                    <el-form-item label="限制次数说明">
                        <h4>0：不限制(不受时长限制)，大于0：对应限制次数。</h4>
                    </el-form-item>
                    <el-form-item label="限制次数" prop="limit_count">
                        <el-input type="number" v-model.number="permissionRoleForm.limit_count" />
                    </el-form-item>
                    <el-form-item label="限制次数选项">
                        <div class="multi-btn">
                            <el-button
                                class="multi-btn-item"
                                size="small"
                                v-for="item in getSortedEnumKeys(LimitCount)"
                                :key="item"
                                type="primary"
                                @click="handleInsertLimitCount(item as keyof typeof LimitCount)"
                                >{{ item }}</el-button
                            >
                        </div>
                    </el-form-item>

                    <el-form-item label="限制时长-秒" prop="limit_period">
                        <el-input type="number" v-model.number="permissionRoleForm.limit_period" />
                    </el-form-item>

                    <el-form-item label="限制时长选项">
                        <div class="multi-btn">
                            <el-button
                                class="multi-btn-item"
                                size="small"
                                v-for="item in getSortedEnumKeys(LimitPeriod)"
                                :key="item"
                                type="primary"
                                @click="handleInsertLimitPeriod(item as keyof typeof LimitPeriod)"
                                >{{ item }}</el-button
                            >
                        </div>
                    </el-form-item>

                    <div class="save-delete">
                        <el-button size="default" type="primary" @click="save(permissionRoleFormRef ?? undefined)">保存</el-button>
                        <el-button size="default" type="danger" @click="save(permissionRoleFormRef ?? undefined, true)">删除</el-button>
                    </div>
                </el-form>
            </template>
        </el-dialog>
    </section>
</template>

<script lang="ts" setup>
import { ElMessageBox, type FormInstance, type FormRules } from "element-plus"
import { computed, onBeforeMount, reactive, type Ref, ref, useTemplateRef } from "vue"

import { updateRolesAPI } from "@/api/permissionRole/updateRoles"
import { ResponseCode } from "@/api/response"
import { RouteNames } from "@/router"
import { type Permission, usePermissionRoleStore } from "@/stores/permissionRole"
import { PermissionNames } from "@/api/permissionRole/permissionNames"
import { useUserStore } from "@/stores/user"
import { getSortedEnumKeys } from "@/utils/enum"
import { MessageUtil } from "@/utils/message"
import { adminMenuItemMap } from "@/components/views/admin/component/aside"
import type { PermissionRow, Role } from "@/components/views/admin/component/main/permission-role"

import { useQuotaEditor } from "./quota"
import { LimitCount, LimitPeriod, type PermissionRole } from "./types"
import { buildUpdateRolesRequest, getRoleSelection, getSafeProperty, hasUpdateRolesChanges } from "./utils"

defineOptions({ name: RouteNames.PermissionRole })

useHead({
    title: adminMenuItemMap[RouteNames.PermissionRole].text,
})

const permissionRoleStore = usePermissionRoleStore()
const userStore = useUserStore()

// 权限列表, 包含权限名和权限描述
const permissionsList: Ref<Permission[]> = ref([])

// 禁用的角色名数组
const disabledRoleNames = new Set(["Administrator"])

// 角色列表和权限角色数据
const rolesList: Ref<Role[]> = ref([])
const permissionRole: Ref<Record<string, PermissionRole>> = ref({})

// 权限表格数据
const permissionsData: Ref<PermissionRow[]> = ref([])

const { visible, form: permissionRoleForm, state, disabled, saving, open, save } = useQuotaEditor(permissionRole)
const headers = computed(() => rolesList.value.map((role) => ({ ...role, ...getRoleSelection(permissionsData.value, role.role_name) })))
const conflict = ref(false)
const refreshing = ref(false)
const submitting = ref(false)
const editable = computed(
    () => permissionRoleStore.getIsLoaded && !permissionRoleStore.refreshFailed && !conflict.value && !refreshing.value && !submitting.value,
)
const refreshHint = computed(() => {
    if (conflict.value) return "权限已被其他管理员更新，当前草稿仍保留。"
    if (permissionRoleStore.getIsLoaded) return "未能刷新权限，当前显示上次数据。"
    return refreshing.value ? "正在加载权限" : "权限加载失败，暂时无法编辑。"
})

function handleCellEditClick(permissionName: PermissionNames, roleName: string) {
    if (!editable.value || disabledRoleNames.has(roleName)) return
    if (!rolesList.value.find((role) => role.role_name === roleName)?.permission_names.includes(permissionName)) {
        MessageUtil.warning("请先更新角色权限，再设置此项配额。")
        return
    }
    void open(permissionName, roleName)
}

// 表单 label 位置 top | left | right
const labelPosition = ref<"left" | "right" | "top">("left")
// 表单大小 '' | 'large' | 'default' | 'small'
const formSize = ref<"" | "default" | "small" | "large">("large")

const permissionRoleFormRef = useTemplateRef<FormInstance>("permissionRoleFormRef")

const handleInsertLimitPeriod = (key: keyof typeof LimitPeriod) => {
    permissionRoleForm.limit_period = LimitPeriod[key]

    // 触发校验
    permissionRoleFormRef.value?.validateField("limit_period")
}

// 插入限制次数
const handleInsertLimitCount = (key: keyof typeof LimitCount) => {
    permissionRoleForm.limit_count = LimitCount[key]

    // 当 limit_count 为 0 时, limit_period 设置为 0
    if (permissionRoleForm.limit_count === 0) {
        permissionRoleForm.limit_period = 0
    }

    // 触发校验
    permissionRoleFormRef.value?.validateField("limit_count")
}

/**
 * @description: 大于等于 0 的整数 Validator (el-form-item 需要绑定对应的prop才能触发校验)
 * @param rule 校验规则
 * @param value 对应输入框的值
 * @param callback 回调函数
 */
function validateIntegerAroundMinusOne(rule: unknown, value: string, callback: (error?: string | Error | undefined) => void): void {
    // 大于等于 0 的整数
    if (!/^[0-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value))) {
        callback(new Error("请输入大于等于 0 的整数"))
    } else {
        callback()
    }
}

/**
 * @description: 表单校验规则
 * @return  FormRules<PermissionRole> 表单校验规则 trigger: 'blur' 表示失去焦点时校验 'change' 表示值改变时校验
 */
const rules = reactive<FormRules<PermissionRole>>({
    limit_count: [
        { required: true, message: "请输入大于等于 0 的整数", trigger: "blur" },
        { validator: validateIntegerAroundMinusOne, trigger: "blur" },
    ],
    limit_period: [
        { required: true, message: "请输入大于等于 0 的整数", trigger: "blur" },
        { validator: validateIntegerAroundMinusOne, trigger: "blur" },
    ],
})

// 根据权限名获取权限描述
function getPermissionDescription(permissionName: PermissionNames) {
    const permission = permissionsList.value.find((p) => p.permission_name === permissionName)
    return permission ? permission.description : permissionName // 如果找不到描述, 则返回权限名称
}

// 初始化权限表格
let version: string | undefined
const initPermissionTable = () => {
    permissionsList.value = permissionRoleStore.getPermissionList
    const { roles, permission_role } = permissionRoleStore.getSystemRoles
    version = permissionRoleStore.getSystemRoles.version
    conflict.value = false
    permissionRole.value = permission_role
    rolesList.value = roles.map((role) => Object.assign({}, role, { permission_names: [...role.permission_names] }))

    // 先清空权限数据, 否则会出现重复数据
    permissionsData.value = []

    // 初始化权限数据
    const permissionKeys = Object.keys(PermissionNames)
    for (let i = 0; i < permissionKeys.length; i++) {
        const permission = permissionKeys[i]
        const rowData: PermissionRow = {
            permissionIndex: i + 1,
            permissionName: permission as PermissionNames,
            permissionDescription: getPermissionDescription(permission as PermissionNames),
        } as PermissionRow // 初始化每行权限数据

        rolesList.value.forEach((role: Role) => {
            // 根据角色的权限名数组判断是否拥有该权限
            rowData[role.role_name] = role.permission_names.includes(permission as PermissionNames)
        })
        permissionsData.value.push(rowData) // 将每行权限数据添加到权限数据数组中
    }
}

// 全选函数, 根据角色名修改权限数据中对应的权限状态
function selectAll(roleName: string, selected: boolean) {
    if (!editable.value || disabledRoleNames.has(roleName)) return
    permissionsData.value.forEach((row) => {
        row[roleName] = selected
    })
}

async function refreshPage() {
    if (refreshing.value) return
    refreshing.value = true
    try {
        if (await permissionRoleStore.updateFromServer()) {
            initPermissionTable()
            await userStore.getUserInfoByToken(true)
        }
    } finally {
        refreshing.value = false
    }
}

async function retryRefresh() {
    if (hasUpdateRolesChanges(buildUpdateRolesRequest(rolesList.value, permissionsData.value), rolesList.value)) {
        const discard = await ElMessageBox.confirm("重新加载会放弃未保存的权限修改。是否继续？", "重新加载权限", {
            type: "warning",
            confirmButtonText: "放弃修改并加载",
            cancelButtonText: "保留草稿",
        }).then(
            () => true,
            () => false,
        )
        if (!discard) return
    }
    await refreshPage()
}

// 比较和提交都使用同一份草稿基线. 其他组件刷新全局 store 时不得悄悄换成新版本.
async function updatePermission() {
    if (!editable.value) return
    const req = buildUpdateRolesRequest(rolesList.value, permissionsData.value)
    if (!hasUpdateRolesChanges(req, rolesList.value)) {
        MessageUtil.warning("当前权限未修改，无需更新")
        return
    }
    if (version) req.version = version
    submitting.value = true
    try {
        const { data } = await updateRolesAPI(req)
        if (data.code === ResponseCode.UpdateRoleSuccess) {
            MessageUtil.success(data.msg, 3000)
            await refreshPage()
        } else {
            if (data.code === ResponseCode.RoleCachePending) permissionRoleStore.refreshFailed = true
            conflict.value = data.code === ResponseCode.RoleVersionConflict
            MessageUtil.warning(data.msg, 6000)
        }
    } catch {
        MessageUtil.error("更新结果未知，请刷新权限后确认。")
        permissionRoleStore.refreshFailed = true
    } finally {
        submitting.value = false
    }
}

onBeforeMount(() => {
    if (permissionRoleStore.getIsLoaded) initPermissionTable()
    else if (!permissionRoleStore.refreshFailed) void refreshPage()
})
</script>
<style scoped lang="scss">
h3 {
    font-size: 16px;
    font-weight: 700;
    margin: 0;
}

h4 {
    font-weight: 700;
}

.container {
    margin: 10px;

    .btns {
        margin: 10px 0;
    }

    // 权限表格样式
    .permission-table {
        // 表头样式
        .header-wrapper {
            display: flex;
            flex-direction: column;
            justify-content: center;
            align-items: center;
        }

        .cell {
            // 单元格样式
            .cell-top {
                display: flex;
                justify-content: center;
                align-items: center;
                position: relative;

                .cell-checkbox {
                    position: relative;
                    z-index: 1;
                }

                .cell-edit {
                    display: none;
                    margin-left: 5px;
                    font-size: 12px;
                    padding: 0 5px;
                    opacity: 0;
                    transition: opacity 0.3s ease;
                    position: absolute;
                    left: calc(50% + 16px); // 使其位于 .cell-checkbox 右边 16 像素
                    white-space: nowrap;
                }

                // 鼠标悬浮时 且 复选框选中时 显示编辑按钮
                &.show-edit:hover .cell-edit {
                    opacity: 1;
                    display: block;
                }
            }
        }

        .cell-down {
            display: block;
            font-size: 12px;
            text-align: center;
            margin-top: 5px;
        }
    }
}

.save-delete {
    display: flex;
    justify-content: center;
    align-items: center;
    margin-top: 10px;
}

.multi-btn {
    // 多行按钮
    display: flex;
    flex-wrap: wrap; // 换行
}

.multi-btn-item {
    margin: 5px;
    width: 50px; // 固定宽度
}
</style>
