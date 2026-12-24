/**
 * FilePath    : blog-client\src\components\editor\export\directory.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2026 by jiaopengzi, All Rights Reserved.
 * Description : 保存 Markdown 文件和同级 images 配图, 通过主题弹窗确认同名覆盖.
 */

import { ElMessageBox } from "element-plus"

import { rememberDirectory } from "../components/file-transfer/authorized-directory"

import type { MarkdownExport } from "./markdown"

type DirectoryPickerWindow = Window & {
    showDirectoryPicker?: (options: { mode: "readwrite" }) => Promise<FileSystemDirectoryHandle>
}

/** 只有不存在才视为新文件. 同名异类, 权限不足等错误必须在写入前中止. */
async function existing<T>(getHandle: Promise<T>): Promise<T | undefined> {
    try {
        return await getHandle
    } catch (error) {
        if (error instanceof DOMException && error.name === "NotFoundError") return
        if (error instanceof DOMException && error.name === "TypeMismatchError") {
            throw new Error("文件名与已有目录或 images 与已有文件重名，请更换名称或保存位置", { cause: error })
        }
        throw new Error("无法检查保存位置，请确认目录仍然可用并允许读取", { cause: error })
    }
}

/** 关闭文件后才认为写入成功, 出错时放弃未提交的临时数据. */
async function writeFile(directory: FileSystemDirectoryHandle, name: string, blob: Blob): Promise<void> {
    const handle = await directory.getFileHandle(name, { create: true })
    const stream = await handle.createWritable()
    try {
        await stream.write(blob)
        await stream.close()
    } catch (error) {
        await stream.abort().catch(() => undefined)
        throw error
    }
}

/**
 * saveMarkdownDirectory 将 .md 文件与 images 写入同一位置, 不创建标题目录.
 * @param result - 文件名已由用户确认, 图片路径已校验且仅含 images 下的文件.
 * @param disposed - 等待权限和覆盖确认时组件是否已卸载.
 * @param directory - 确认框中显示的已授权位置, 首次保存或更换位置时为空.
 * @returns 成功返回 true, 取消或卸载返回 false. 目录不可用或写入失败时抛错.
 */
export async function saveMarkdownDirectory(result: MarkdownExport, disposed: () => boolean, directory?: FileSystemDirectoryHandle): Promise<boolean> {
    if (!directory) {
        const browser = window as DirectoryPickerWindow
        if (!browser.showDirectoryPicker) {
            throw new Error("当前页面无法直接保存配图，请在 Chrome 或 Edge 中通过 HTTPS 或本机 127.0.0.1 打开编辑器")
        }
        try {
            directory = await browser.showDirectoryPicker({ mode: "readwrite" })
        } catch (error) {
            if (error instanceof DOMException && error.name === "AbortError") return false
            throw new Error("无法获取保存位置的写入权限，请选择普通文件夹并允许写入", { cause: error })
        }
    }
    if (disposed()) return false
    const { filename, blob, images } = result
    // 文件选择器可能在确认文件名时创建空文件. 此处先完成冲突检查, 取消时不创建或改动任何文件.
    const [document, existingImages] = await Promise.all([existing(directory.getFileHandle(filename)), existing(directory.getDirectoryHandle("images"))])
    if (disposed()) return false
    if (document || existingImages) {
        const names = [document && "「" + filename + "」", existingImages && "「images」目录"].filter(Boolean).join("和")
        try {
            await ElMessageBox.confirm("保存位置已存在" + names + "。继续将覆盖同名文件，保留其他图片。", "确认覆盖", {
                customClass: "md-transfer-box",
                type: "warning",
                confirmButtonText: "覆盖",
                cancelButtonText: "取消",
            })
        } catch {
            return false
        }
    }
    if (disposed()) return false
    try {
        const folder = existingImages ?? (await directory.getDirectoryHandle("images", { create: true }))
        for (const [path, image] of images) {
            // 文件系统没有跨文件事务, 先写原图, 全部成功后再提交正文. 不清空或删除目录中的其他文件.
            // oxlint-disable-next-line eslint/no-await-in-loop
            await writeFile(folder, path.slice("images/".length), image)
        }
        await writeFile(directory, filename, blob)
    } catch (error) {
        throw new Error("未能完成导出，请检查保存位置的写入权限和可用空间", { cause: error })
    }
    await rememberDirectory(directory)
    return true
}
