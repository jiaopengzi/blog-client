<!--
 * FilePath    : blog-client\src\pages\admin.vue
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2026 by jiaopengzi, All Rights Reserved.
 * Description : admin 后台父壳 (阶段 6: 完整 AdminLayout), 首次权限加载失败可重试
-->

<!--
 * 补充说明:
 * routeRules "/admin/**" ssr:false; /admin → /admin/dashboard 与登录守卫见
 * middleware/admin.global.ts; 内容/权限判定逻辑复刻 SPA views/admin/index.vue,
 * 子页由 pages/admin/[...slug].vue 按 adminMenuItemMapWithIndex 动态映射主视图
-->

<script setup lang="ts">
import { computed, onBeforeMount, ref, useTemplateRef, watch } from "vue"

import { adminMenuItemMapWithIndexMap } from "@/components/views/admin/component/aside"
import AdminAside from "@/components/views/admin/component/aside"
import AdminHeader from "@/components/views/admin/component/header"
import NoPermission from "@/components/views/admin/component/main/no-permission"
import NotFound from "@/components/views/not-found"
import { LocalStorageKey } from "@/stores/local"
import { PermissionNames } from "@/api/permissionRole/permissionNames"
import { usePermissionRoleStore } from "@/stores/permissionRole"
import { useUserStore } from "@/stores/user"
import { MessageUtil } from "@/utils/message"

// 路由名与 SPA RouteNames.Admin ("admin") 对齐; admin 全屏区无默认布局
definePageMeta({ name: "admin", layout: false })

useHead({
    title: "后台管理",
})

const router = useRouter()
const route = useRoute()

const noPermissionHeadTitle = ref("")
const noPermissionDisplay = ref("")

interface HTMLElementRef extends HTMLElement {
    $el: HTMLElement
}

const isLoading = ref(true)

const userStore = useUserStore()

const permissionStore = usePermissionRoleStore()
const hasPermissionLoginAdmin = computed(() => userStore.hasPermission(PermissionNames.LoginAdmin))
const retryPermissionLoad = async () => {
    if (isLoading.value) return
    isLoading.value = true
    try {
        if (await permissionStore.updateFromServer()) await userStore.getUserInfoByToken(true)
    } finally {
        isLoading.value = false
    }
}

const containerRef = useTemplateRef<HTMLElementRef | null>("containerRef")

// 折叠状态
const savedIsCollapse = localStorage.getItem(LocalStorageKey.IsCollapse)
const collapseStatus = ref(savedIsCollapse !== null ? savedIsCollapse === "true" : false)
const handleCollapseStatus = (isCollapse: boolean) => {
    collapseStatus.value = isCollapse

    localStorage.setItem(LocalStorageKey.IsCollapse, isCollapse.toString())
}

// 更新权限并跳转
const updatePermission = (index: string) => {
    const menuItem = adminMenuItemMapWithIndexMap[index]
    if (!menuItem) {
        noPermissionHeadTitle.value = "后台管理"
        noPermissionDisplay.value = index
        return false
    }

    // 判断是否有权限
    const permission = menuItem.permissionName
    noPermissionHeadTitle.value = menuItem.text
    noPermissionDisplay.value = menuItem.text

    // 开发环境下提示未配置权限名称
    if (!permission) {
        console.warn(`菜单项 ${index} 未配置权限名称`)
        return false
    }

    if (permission && !userStore.hasPermission(permission)) {
        return false
    }

    return true
}

const hasPermissionContent = computed(() => updatePermission(route.path))

// 选择菜单项
const handleSelect = async (index: string) => {
    const canAccessTarget = updatePermission(index)
    if (!canAccessTarget) {
        MessageUtil.warning("没有权限")
    }

    await router.push({ path: index })
}

onBeforeMount(() => {
    isLoading.value = false
    // 拿到当前路由, 更新权限
    updatePermission(router.currentRoute.value.path)
})

watch(
    () => route.path,
    (newPath) => {
        updatePermission(newPath)
    },
    { immediate: true },
)
</script>

<template>
    <!-- 加载中, 防止页面失去响应提高用户体验 -->
    <div v-if="isLoading" v-loading="isLoading" element-loading-text="加载中..." class="loading"></div>

    <!-- 身份已验证但权限尚不可用时禁止渲染后台内容, 重试成功后重新计算当前账号权限. -->
    <el-result v-else-if="!permissionStore.getIsLoaded && permissionStore.refreshFailed" icon="warning" title="权限加载失败">
        <template #extra>
            <el-button type="primary" @click="retryPermissionLoad">重新加载权限</el-button>
        </template>
    </el-result>

    <!-- 登录且有后台权限 → admin 布局（未知子路径由 pages/admin/[...slug].vue 抛 fatal 404 交全局错误页）;
         其余（未登录/无后台权限）→ 统一 404 视图 -->
    <div v-else-if="hasPermissionLoginAdmin" class="admin-layout">
        <el-container class="container">
            <el-header class="header">
                <AdminHeader />
            </el-header>
            <el-container ref="containerRef" class="content">
                <AdminAside
                    :default-active="$route.path"
                    :class="collapseStatus ? 'aside-collapse' : 'aside-no-collapse'"
                    :is-collapse="collapseStatus"
                    class="aside"
                    @collapse-status="handleCollapseStatus"
                    @select="handleSelect"
                />

                <el-main class="main">
                    <NuxtPage v-if="hasPermissionContent" />
                    <NoPermission v-if="!hasPermissionContent" :head-title="noPermissionHeadTitle" :path-display="noPermissionDisplay" />
                </el-main>
            </el-container>
        </el-container>
    </div>

    <div v-else>
        <NotFound />
    </div>
</template>

<style scoped lang="scss">
.loading {
    height: 100vh;
    width: 100vw;
}

.admin-layout {
    width: 100vw;
    height: 100vh;

    .container {
        background-color: var(--jpz-bg-color-page);

        .header {
            background-color: var(--jpz-bg-color);
            color: var(--jpz-text-color-primary);
            height: 80px;
        }

        .content {
            height: calc(100vh - 80px);

            // bug01(260916-04): 对齐 SPA 基准 (views/admin/index.vue), aside 用 fixed 脱离 flex 流;
            // 迁移时丢失该规则导致 aside 成为 flex 子项 (默认 flex-shrink:1), post-write 等页面
            // 编辑器内容 min-content 超宽 (power-bi iframe 等) 时 flex 行溢出, 侧边栏被压缩至 ~94px;
            // fixed 布局下侧边栏宽度只由 aside-collapse/aside-no-collapse 决定, 不再受内容影响
            .aside {
                position: fixed; // 固定位置
                top: 80px; // 确保在 header 下面
                left: 0; // 贴在左侧
                background-color: var(--jpz-bg-color-page);
                color: var(--jpz-text-color-primary);
                transition: width 0.3s;
                height: calc(100vh - 80px); // 确保高度覆盖整个页面
                overflow-x: hidden;
            }

            .aside-no-collapse {
                width: 200px;
            }

            .aside-collapse {
                width: 64px;
            }

            .main {
                background-color: var(--jpz-bg-color-page);
                color: var(--jpz-text-color-primary);
                flex: 1;

                // bug03(260826-03): padding 归零对齐 SPA 壳层 (其 .main 为 padding:0 + margin-left:200px)
                // 此前的 10px 16px 10px 10px 令内容区窄 26px, /admin/post-all 表格列 min-width 之和 (1700px)
                // 超出容器 (1668px) 触发 el-table 内部横向滚动条; 子视图卡片自带间距, 去掉壳层 padding 后
                // 1920 宽度下表格容器恢复 ≥1700px, 与 SPA 一致无横向滚动条
                padding: 0;
                margin: 0;
                margin-left: 200px; // 确保主内容不覆盖侧边栏
                transition: margin-left 0.3s;
                overflow: auto;
            }

            .aside-collapse + .main {
                margin-left: 64px; // 当侧边栏折叠时调整主内容的左边距
            }
        }
    }
}
</style>
