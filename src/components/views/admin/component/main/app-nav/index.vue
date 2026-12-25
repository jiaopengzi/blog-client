<!--
 * FilePath    : blog-client\src\components\views\admin\component\main\app-nav\index.vue
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2025 by jiaopengzi, All Rights Reserved.
 * Description : 后台导航编辑、内嵌展开开关及保存时的交互保护
-->

<template>
    <div class="components" :aria-busy="saving">
        <div class="head">
            <!-- 保存期间用 inert 暂停编辑, 避免加载图标撑宽工具栏和整批控件切换灰态. -->
            <el-button type="primary" :disabled="!ready" :aria-disabled="!ready || saving" @click="submitForm">保存</el-button>
            <el-button type="primary" :disabled="!ready" :inert="saving || undefined" @click="handleAdd">增加</el-button>
            <el-button v-if="isShowDrag" type="primary" :inert="saving || undefined" @click="isDisabledDrag = !isDisabledDrag">
                {{ isDisabledDrag ? "开启拖拽" : "关闭拖拽" }}
            </el-button>
            <el-switch
                v-model="allExpanded"
                class="expand-switch"
                aria-label="全部展开导航项"
                :disabled="!rows.length"
                inline-prompt
                active-text="展开"
                inactive-text="折叠"
            />
        </div>
        <div class="description" v-if="isShowDrag">导航项可以拖拽排序，在输入的时候无法选中文字，请关闭拖拽排序</div>
        <el-collapse v-model="activeNames" :inert="saving || undefined">
            <VueDraggable :model-value="rows" :animation="150" :disabled="isDisabledDrag || saving" @update:model-value="reorder">
                <el-collapse-item v-for="row in rows" :key="row.id" :name="row.id">
                    <template #title>
                        <h4 class="collapse-title">{{ navTitle(row.item) }}</h4>
                    </template>
                    <NavItem ref="navItemRefs" :form-data="row.item" :label-width="160" :form-width="800" @handle-delete="handleDelete(row)" />
                </el-collapse-item>
            </VueDraggable>
        </el-collapse>
    </div>
    <div v-if="ready && !rows.length" class="no-data">
        <el-empty description="暂无导航" />
    </div>
</template>

<script lang="ts" setup>
import { computed, onBeforeMount, ref, useTemplateRef } from "vue"
import { VueDraggable } from "vue-draggable-plus"

import { OptionType } from "@/api/common"
import { handleResErr, ResponseCode } from "@/api/response"
import { getAPPOptionAPI } from "@/api/setting/getAPPOption"
import { updateAPPOptionAPI } from "@/api/setting/updateAPPOption"
import { adminMenuItemMap } from "@/components/views/admin/component/aside"
import { RouteNames } from "@/router"
import { useOptionsStore } from "@/stores/options"
import { MessageUtil } from "@/utils/message"
import { invalidateSsrRenderCache } from "@/utils/ssrCache"

import NavItem, { type NavItemFormRef, type NavItemProps } from "./nav-item"
import { getNavigationError, reindexNavigation } from "./navigation"

defineOptions({ name: RouteNames.SettingAPPNav })

useHead({
    title: adminMenuItemMap[RouteNames.SettingAPPNav].text,
})

// index 随拖拽变化. 表单实例和折叠状态跟随本地行标识, 保存时只提交 item.
interface NavRow {
    id: number
    item: NavItemProps
}

const optionsStore = useOptionsStore()
const rows = ref<NavRow[]>([])
let nextId = 1
const ready = ref(false)
const saving = ref(false)
const isShowDrag = computed(() => rows.value.length > 1)
const isDisabledDrag = ref(true)
const activeNames = ref<number[]>([])
const allExpanded = computed({
    get: () => rows.value.length > 0 && activeNames.value.length === rows.value.length,
    set: (expand: boolean) => {
        activeNames.value = expand ? rows.value.map((row) => row.id) : []
    },
})

onBeforeMount(async () => {
    // payload 瘦身 (bugfix 260825-03): SSR 不携带含禁用项的全量列表. 补取失败时禁止用空列表覆盖服务端.
    if (!optionsStore.navList.length) {
        try {
            const res = await getAPPOptionAPI()
            if (res.data.code !== ResponseCode.GetAPPOptionSuccess) {
                MessageUtil.error(handleResErr(res))
                return
            }
            optionsStore.setNavigation(res.data.data.nav?.value)
        } catch {
            MessageUtil.error("导航加载失败，请刷新后重试")
            return
        }
    }
    // 编辑草稿与公开菜单隔离. 保存后继续使用同一批对象, 避免表单仍绑定到更新前的旧数据.
    rows.value = optionsStore.navList.map((item) => ({ id: nextId++, item: { ...item, icon: { ...item.icon } } }))
    ready.value = true
})

// 文字为空时仍要能从校验提示定位到折叠标题.
const navTitle = (item: NavItemProps) => item.text?.trim() || `导航 ${item.index}`

const handleAdd = () => {
    // 删除中间项后索引可能不连续, 按最大值追加以免与末项重复.
    const maxIndex = Math.max(0, ...rows.value.map(({ item }) => Number(item.index) || 0))
    const item: NavItemProps = {
        index: String(maxIndex + 1),
        text: "新增",
        href: "/",
        parentIndex: "",
        icon: { src: "", style: "" },
        is_enabled: true,
    }
    rows.value.push({ id: nextId++, item })
}

const handleDelete = (row: NavRow) => {
    rows.value = rows.value.filter(({ id }) => id !== row.id)
    activeNames.value = activeNames.value.filter((id) => id !== row.id)
    if (!isShowDrag.value) isDisabledDrag.value = true

    // 只删除指定项. 直接子项移至上一级, 否则前台从顶层查找时整棵子树都会消失.
    const children = rows.value.filter(({ item }) => item.parentIndex === row.item.index)
    if (children.length && !rows.value.some(({ item }) => item.index === row.item.index)) {
        for (const { item } of children) item.parentIndex = row.item.parentIndex || ""
        MessageUtil.info("子导航已移至上一级")
    }
}

const reorder = (newRows: NavRow[]) => {
    const items = newRows.map((row) => row.item)
    const error = getNavigationError(items)
    if (error) {
        MessageUtil.error(error)
        return
    }
    reindexNavigation(items)
    rows.value = newRows
}

// v-for 模板引用由 Vue 在卸载时移除, 无需按数组下标维护可能过期的组件引用.
const navItemRefs = useTemplateRef<NavItemFormRef[]>("navItemRefs")

const submitForm = async () => {
    if (!ready.value || saving.value) return
    saving.value = true
    try {
        const forms = navItemRefs.value ?? []
        if (forms.length !== rows.value.length) {
            MessageUtil.error("导航表单尚未就绪，请稍后重试")
            return
        }
        const valid = await Promise.all(forms.map((form) => form.validateForm()))
        const invalid = forms.filter((_, i) => !valid[i])
        if (invalid.length) {
            MessageUtil.error(`请检查导航项: ${invalid.map((form) => navTitle(form.formDataResult)).join("、")}`)
            return
        }

        const items = rows.value.map((row) => row.item)
        const error = getNavigationError(items)
        if (error) {
            MessageUtil.error(error)
            return
        }

        const value = JSON.stringify(items)
        const res = await updateAPPOptionAPI({ options: [{ key: "nav", value, type: OptionType.JSON }] })
        if (res.data.code !== ResponseCode.UpdateAPPOptionSuccess) {
            MessageUtil.error(handleResErr(res))
            return
        }

        // 服务端异步更新配置缓存, 立即回读可能得到旧值. 用已提交的快照同步菜单和本地缓存.
        optionsStore.setNavigation(value)
        // feature01(260829-08): 导航影响所有 SSR 页, 清空 swr 渲染缓存使下次请求重新渲染.
        await invalidateSsrRenderCache()
        MessageUtil.success("更新成功")
    } catch {
        MessageUtil.error("导航保存失败，请重试")
    } finally {
        saving.value = false
    }
}
</script>

<style lang="scss" scoped>
.components {
    padding-top: 10px;
    padding-left: 10px;
    width: 960px;
}

.description {
    color: var(--jpz-text-color-regular);
    font-size: 14px;
    margin: 20px 0;
}

.head {
    display: flex;
    align-items: center;
    margin-bottom: 10px;
}

.expand-switch {
    --el-switch-on-color: var(--jpz-text-color-placeholder);
    --el-switch-off-color: var(--jpz-text-color-placeholder);
    margin-left: 20px;
}

.collapse-title {
    font-size: 14px;
    font-weight: 700;
    color: var(--jpz-text-color-regular);
    padding-left: 10px;
}

.no-data {
    width: 100%;
    height: calc(100% - pc.$height-header);
    display: flex;
    justify-content: center;
    align-items: center;
}
</style>
