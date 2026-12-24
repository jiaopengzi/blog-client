<!--
 * FilePath    : blog-client\src\components\editor\components\file-transfer\save-dialog.vue
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2026 by jiaopengzi, All Rights Reserved.
 * Description : 通过主题弹窗确认 Markdown 导出文件名和配图保存位置.
-->

<template>
    <el-dialog
        :model-value="true"
        title="保存 Markdown"
        class="md-transfer-dialog"
        width="min(500px, calc(100vw - 32px))"
        append-to-body
        align-center
        :show-close="!saving"
        :close-on-click-modal="!saving"
        :close-on-press-escape="!saving"
        :before-close="cancel"
        @opened="selectStem"
    >
        <el-form label-position="top" @submit.stop.prevent="save">
            <el-form-item label="文件名" :error="error">
                <el-input ref="filenameInput" v-model="draft" size="large" aria-label="文件名" autocomplete="off" :prefix-icon="Document" :disabled="saving" />
            </el-form-item>
            <template v-if="hasImages">
                <div v-if="directoryName" class="save-location">
                    <span>保存到 {{ directoryName }}</span>
                    <el-checkbox v-model="changeDirectory" :disabled="saving">更换位置</el-checkbox>
                </div>
                <div class="md-transfer-hint">
                    <FolderOpened aria-hidden="true" />
                    <span>配图将保存到与文档同级的 <strong>images/</strong> 文件夹。</span>
                </div>
            </template>
        </el-form>
        <template #footer>
            <el-button :disabled="saving" @click="cancel">取消</el-button>
            <el-button type="primary" :disabled="saving || !!error" :loading="saving" @click="save">保存</el-button>
        </template>
    </el-dialog>
</template>

<script setup lang="ts">
import { Document, FolderOpened } from "@element-plus/icons-vue"
import type { InputInstance } from "element-plus"
import { computed, ref, useTemplateRef } from "vue"

import { normalizeExportTitle } from "../../export/markdown"

defineOptions({ name: "MarkdownSaveDialog" })

const props = defineProps<{ filename: string; hasImages: boolean; directoryName?: string; saving: boolean }>()
const emit = defineEmits<{ save: [filename: string, changeDirectory: boolean]; cancel: [] }>()

const filenameInput = useTemplateRef<InputInstance>("filenameInput")
const draft = ref(props.filename)
const changeDirectory = ref(false)
const extension = /\.(?:md|markdown)$/i
const stem = computed(() => draft.value.trim().replace(extension, ""))
const error = computed(() => {
    if (!stem.value) return "请输入文件名"
    // 提示用户修改, 避免文件名在点击保存后被静默截断或替换.
    return normalizeExportTitle(stem.value) === stem.value ? "" : "文件名无效，请检查特殊字符、保留名称或长度"
})

/** 等弹窗完成焦点管理再选中文件名主干, 直接键入时保留原扩展名. */
function selectStem(): void {
    const input = filenameInput.value?.input
    input?.focus()
    input?.setSelectionRange(0, stem.value.length)
}

/** 由父组件统一卸载弹窗, 关闭图标, 遮罩与 Escape 共用取消逻辑. */
function cancel(): void {
    if (!props.saving) emit("cancel")
}

/** 同步通知父组件, 以便在这次用户操作中请求浏览器目录授权. */
function save(): void {
    if (props.saving || error.value) return
    const name = draft.value.trim()
    emit("save", extension.test(name) ? name : name + ".md", changeDirectory.value)
}
</script>

<style scoped lang="scss">
:deep(.el-form-item) {
    margin-bottom: 0;

    .el-form-item__label {
        color: var(--jpz-text-color-primary);
        font-weight: 500;
    }

    .el-form-item__error {
        position: static;
        line-height: 1.5;
    }

    .el-input__wrapper {
        border-radius: 8px;
    }
}

.save-location {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    column-gap: 12px;
    overflow-wrap: anywhere;
    margin-top: 10px;
}

.md-transfer-hint {
    margin: 16px 0 0;

    strong {
        color: var(--jpz-color-primary);
    }
}
</style>
