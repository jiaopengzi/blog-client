<!--
 * FilePath    : blog-client\src\components\editor\components\file-transfer\index.vue
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2026 by jiaopengzi, All Rights Reserved.
 * Description : 汇总配图目录选择与旧稿替换提醒, 按授权范围导入图片并在保存时确认文件名.
-->

<template>
    <div class="file-transfer-group" role="group" aria-label="文件导入导出" :aria-busy="busy">
        <input ref="fileInput" class="file-input" type="file" accept=".md,.markdown" tabindex="-1" aria-label="选择 Markdown 文件" @change="handleFileChange" />
        <el-dropdown trigger="click" :disabled="busy" @command="handleCommand">
            <button type="button" class="file-transfer-button" :disabled="busy" aria-label="导入和导出" title="导入和导出" @mousedown.prevent>
                <j-icon :name="IconKeys.ImportExport" custom-class="file-transfer-icon" />
            </button>
            <template #dropdown>
                <el-dropdown-menu class="file-transfer-menu">
                    <el-dropdown-item command="import" :disabled="busy" :title="uploadImage ? '导入 Markdown 并上传本地配图' : '导入 Markdown'">
                        <j-icon :name="IconKeys.Markdown" custom-class="menu-icon" />
                        导入
                    </el-dropdown-item>
                    <el-dropdown-item command="markdown" :disabled="busy" title="导出 Markdown">
                        <j-icon :name="IconKeys.Markdown" custom-class="menu-icon" />
                        导出
                    </el-dropdown-item>
                </el-dropdown-menu>
            </template>
        </el-dropdown>
        <SaveDialog
            v-if="pending"
            :filename="pending.result.filename"
            :has-images="pending.result.images.size > 0"
            :directory-name="pending.directory?.name"
            :saving="saving"
            @save="saveExport"
            @cancel="pending = undefined"
        />
    </div>
</template>

<script setup lang="ts">
import { ElMessage, ElMessageBox } from "element-plus"
import { defineAsyncComponent, h, onBeforeUnmount, ref, shallowRef, useTemplateRef } from "vue"

import { IconKeys } from "@/components/common/icons"
import type { ImageUploadHandler } from "@/pkg/codemirror/options"

import { MAX_MARKDOWN_BYTES } from "../../export/image-files"
import type { MarkdownExport } from "../../export/markdown"
import { getFirstLevelOneMarkdownHeadingText } from "../../utils/markdown"

import { lastWritableDirectory } from "./authorized-directory"
import DirectoryGuide from "./directory-guide.vue"
import { type ImageAccessSummary, loadDocumentImages, openMarkdownFile } from "./file-access"
import { decodeMarkdownFile } from "./read-markdown"
import "./transfer-dialog.scss"

/** 文件工具栏组, 仅在文件完整读取并确认后通知父组件替换正文. */
defineOptions({ name: "EditorFileTransfer" })

/** Markdown 导出基于点击时的正文快照, 不依赖预览节点. */
const props = defineProps<{ markdown: string; uploadImage?: ImageUploadHandler }>()
/** import 返回读取成功且已确认覆盖的 Markdown 正文. */
const emit = defineEmits<{ import: [markdown: string] }>()

const fileInput = useTemplateRef<HTMLInputElement>("fileInput")
const SaveDialog = defineAsyncComponent(() => import("./save-dialog.vue"))
// 保留点击导出时的快照和已经加载的保存函数, "保存" 点击后可直接申请写入权限.
const pending = shallowRef<{
    result: MarkdownExport
    directory?: FileSystemDirectoryHandle
    exporter: typeof import("../../export")
}>()
const saving = ref(false)
const busy = ref(false)
let disposed = false
let accessNotice: ReturnType<typeof ElMessage.warning> | undefined

/** 组件离开后停止尚未完成的文件操作反馈与下载. */
onBeforeUnmount(() => {
    disposed = true
    accessNotice?.close()
})

/** 无原生文件选择器时保留普通文件输入框, 同一个文件仍可重复选择. */
function handleFileChange(event: Event): void {
    const input = event.target as HTMLInputElement
    const files = Array.from(input.files ?? [])
    input.value = ""
    if (files.length) void importDocument(files)
}

/** 路径已经按文档位置归一, 仅统计开头的上级目录段. */
function parentDepth(source: string): number {
    return (source.match(/^(?:\.\.\/)+/)?.[0].length ?? 0) / 3
}

/** 只在授权范围不足时提供纠正入口. 不连续弹选择器, 不重新读取或上传已经导入的配图. */
function offerImageAccess(file: File, handle: FileSystemFileHandle | undefined, markdown: string, outside: Set<string>, missing: boolean): void {
    const depth = [...outside].reduce((max, path) => Math.max(max, parentDepth(path)), 0)
    const location = depth === 0 ? "文档所在文件夹" : depth === 1 ? "文档所在目录的上一级" : "文档所在目录向上 " + depth + " 级的文件夹"
    const message = (missing ? "部分配图未找到，已保留原路径。" : "正文已导入。") + "读取其余配图需授权" + location + "。"
    accessNotice = ElMessage.warning({
        duration: 12000,
        showClose: true,
        message: h("span", { class: "md-transfer-access" }, [
            h("span", message),
            h("button", { type: "button", onClick: retry }, props.uploadImage ? "授权并上传" : "授权并导入"),
        ]),
    })

    async function retry(): Promise<void> {
        if (busy.value || disposed || pending.value) return
        accessNotice?.close()
        const current = () => !disposed && props.markdown === markdown
        if (!current()) {
            ElMessage.warning("正文已更改，请重新导入")
            return
        }
        busy.value = true
        try {
            const remaining = new Set<string>()
            const files = await loadDocumentImages(
                file,
                handle,
                [...outside],
                current,
                (name, reason) => {
                    if (reason === "outside") remaining.add(name)
                    else missing = true
                },
                true,
            )
            if (!current()) return
            const { importMarkdownImages } = await import("./import-images")
            const updated = await importMarkdownImages(markdown, props.uploadImage, current, async () => files, undefined, outside)
            if (!current()) return
            if (updated !== markdown) emit("import", updated)
            if (remaining.size) offerImageAccess(file, handle, updated, remaining, missing)
            else if (missing) ElMessage.warning("部分配图未找到，已保留原路径")
            else ElMessage.success("配图已导入")
        } catch (error) {
            if (error instanceof DOMException && error.name === "AbortError") return
            if (current()) ElMessage.error(error instanceof Error ? error.message : "读取配图失败")
        } finally {
            busy.value = false
        }
    }
}

/** 原生选择器和普通输入框共用读取和覆盖保护, 原生句柄还可定位已授权的同级图片. */
async function importDocument(files?: File[]): Promise<void> {
    if (busy.value || pending.value) return
    accessNotice?.close()
    busy.value = true
    // 在读取前记录正文, 避免慢文件读取期间的输入被后续导入覆盖.
    const original = props.markdown
    const isCurrent = () => !disposed && props.markdown === original
    const changed = () => {
        if (isCurrent()) return false
        if (!disposed) ElMessage.warning("当前内容已发生变化，请重新导入")
        return true
    }
    try {
        let handle: FileSystemFileHandle | undefined
        if (!files) {
            const selection = openMarkdownFile()
            if (!selection) {
                fileInput.value?.click()
                return
            }
            handle = (await selection)[0]
            if (!handle || changed()) return
            files = [await handle.getFile()]
            if (changed()) return
        }
        const [file] = files
        if (files.length !== 1 || !/\.(md|markdown)$/i.test(file.name)) {
            ElMessage.warning("请选择一份 .md 或 .markdown 文件")
            return
        }
        if (file.size > MAX_MARKDOWN_BYTES) throw new Error("Markdown 文件过大，请减少内嵌图片后重试")
        const buffer = await file.arrayBuffer()
        if (changed()) return
        let markdown: string
        try {
            markdown = decodeMarkdownFile(buffer)
        } catch {
            ElMessage.error("文件编码无效，请使用 UTF-8 或带 BOM 的 UTF-16 文件，当前内容未修改")
            return
        }
        // 手选目录时在同一个弹窗中确认旧稿替换, 不在系统选择器之后重复询问.
        let replacementConfirmed = false
        const beforeChoose = async (summary: ImageAccessSummary): Promise<void> => {
            try {
                await ElMessageBox.confirm(
                    h(DirectoryGuide, { filename: file.name, summary, upload: !!props.uploadImage, replace: !!original }),
                    "导入本地配图",
                    {
                        customClass: "md-transfer-box",
                        confirmButtonText: "选择文件夹",
                        cancelButtonText: "取消",
                        closeOnClickModal: false,
                    },
                )
                replacementConfirmed = true
            } catch {
                throw new DOMException("取消导入", "AbortError")
            }
        }
        const confirmReplacement = async (hasLocalImages: boolean): Promise<void> => {
            if (!original || replacementConfirmed || !isCurrent()) return
            const message =
                props.uploadImage && hasLocalImages
                    ? "导入将替换当前编辑内容，并将本地配图上传到本站。是否继续？"
                    : "导入将替换当前编辑内容，是否继续？建议先导出备份。"
            try {
                await ElMessageBox.confirm(message, "导入 Markdown", {
                    customClass: "md-transfer-box",
                    confirmButtonText: "替换内容",
                    cancelButtonText: "取消",
                    type: "warning",
                })
            } catch {
                throw new DOMException("取消替换", "AbortError")
            }
        }
        const outside = new Set<string>()
        let missing = false
        if (/!\[|<img\b/i.test(markdown)) {
            const { importMarkdownImages } = await import("./import-images")
            if (changed()) return
            markdown = await importMarkdownImages(
                markdown,
                props.uploadImage,
                isCurrent,
                (paths) =>
                    loadDocumentImages(
                        file,
                        handle,
                        paths,
                        isCurrent,
                        (path, reason) => {
                            if (reason === "outside") outside.add(path)
                            else missing = true
                        },
                        false,
                        beforeChoose,
                    ),
                confirmReplacement,
            )
        } else await confirmReplacement(false)
        if (changed()) return
        emit("import", markdown)
        if (outside.size) offerImageAccess(file, handle, markdown, outside, missing)
        else if (missing) ElMessage.warning("Markdown 已导入，部分配图未找到，已保留原路径")
        else ElMessage.success("Markdown 文件已导入")
    } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return
        if (!changed()) ElMessage.error((error instanceof Error ? error.message : "文件读取失败") + "，当前内容未修改")
    } finally {
        busy.value = false
    }
}

/** 导出仅准备快照, 在用户确认文件名之前不申请写入权限, 不下载或创建文件. */
async function handleCommand(command: string): Promise<void> {
    if (busy.value || pending.value) return
    if (command === "import") return importDocument()
    if (command !== "markdown") return

    busy.value = true
    const markdown = props.markdown
    try {
        const exporter = await import("../../export")
        if (disposed) return
        const title = getFirstLevelOneMarkdownHeadingText(markdown) || "文档"
        const result = await exporter.buildMarkdownExport(markdown, title, props.uploadImage === undefined)
        if (disposed) return
        const directory = result.images.size ? await lastWritableDirectory() : undefined
        if (!disposed) pending.value = { result, directory, exporter }
    } catch (error) {
        if (!disposed) ElMessage.error(error instanceof Error ? error.message : "导出失败，请重试")
    } finally {
        busy.value = false
    }
}

/** 取消位置选择或覆盖时保留文件名, 允许更换保存位置后重试. */
async function saveExport(filename: string, changeDirectory: boolean): Promise<void> {
    if (!pending.value || saving.value || disposed) return
    const { result, directory, exporter } = pending.value
    saving.value = true
    try {
        if (result.images.size) {
            const saved = await exporter.saveMarkdownDirectory({ ...result, filename }, () => disposed, changeDirectory ? undefined : directory)
            if (!saved || disposed) return
            ElMessage.success("已保存 " + filename + " 和配图")
        } else {
            exporter.downloadExport(result.blob, filename)
            ElMessage.success("已开始下载 " + filename)
        }
        pending.value = undefined
    } catch (error) {
        if (!disposed) ElMessage.error(error instanceof Error ? error.message : "导出失败，请重试")
    } finally {
        saving.value = false
    }
}
</script>

<style scoped lang="scss">
.file-transfer-group {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    flex-shrink: 0;
}

.file-input {
    display: none;
}

.file-transfer-button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    height: pc.$editor-toolbar-height;
    padding: 0 3px;
    border: none;
    border-radius: 6px;
    background: transparent;
    color: var(--jpz-text-color-primary);
    font: inherit;
    font-size: 13px;
    white-space: nowrap;
    cursor: pointer;

    &:hover,
    &:focus-visible {
        background: var(--jpz-bg-color-page);
    }

    &:focus-visible {
        outline: 2px solid var(--el-color-primary);
        outline-offset: -2px;
    }

    &:disabled {
        cursor: wait;
        opacity: 0.65;
    }
}

:deep(.file-transfer-icon) {
    width: 28px;
    height: 28px;
    font-size: 20px;
    fill: var(--jpz-text-color-primary);
}

.file-transfer-menu {
    width: 88px;
    max-width: calc(100vw - 24px);
}

:deep(.menu-icon) {
    margin-right: 8px;
    font-size: 18px;
    fill: currentColor;
    flex-shrink: 0;
}
</style>
