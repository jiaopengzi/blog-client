/**
 * FilePath    : blog-client\src\components\editor\components\file-transfer\file-access.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2026 by jiaopengzi, All Rights Reserved.
 * Description : 优先复用配图权限, 仅在需要手动选择目录时提供本地配图汇总和所需层级.
 */

import { MAX_LOCAL_IMAGE_COUNT } from "@/utils/mdLocalImage"

import { imageFileType, isPortableSegment } from "../../export/image-files"

import {
    findAuthorizedDirectory,
    findImageDirectory,
    rememberDirectory,
    rememberImageDirectory,
    resolveDocumentPath,
    restoreReadAccess,
} from "./authorized-directory"

// DOM 库只包含句柄. 保留普通文件输入框, 兼容不提供原生选择器的浏览器和局域网 HTTP.
type PickerWindow = Window & {
    showOpenFilePicker?: (options: { types: { description: string; accept: Record<string, string[]> }[] }) => Promise<FileSystemFileHandle[]>
    showDirectoryPicker?: (options: { startIn: FileSystemFileHandle; mode: "read" }) => Promise<FileSystemDirectoryHandle>
}

/**
 * openMarkdownFile 在用户点击导入时直接唤起原生文件选择器.
 * @returns 支持时返回文件句柄列表的 Promise, 不支持时返回 undefined. 用户取消时浏览器拒绝 Promise.
 */
export function openMarkdownFile(): Promise<FileSystemFileHandle[]> | undefined {
    const browser = window as PickerWindow
    if (!browser.showDirectoryPicker) return
    return browser.showOpenFilePicker?.({ types: [{ description: "Markdown 文档", accept: { "text/markdown": [".md", ".markdown"] } }] })
}

/** 按正文引用逐级打开, 不遍历授权目录, 不把其他文件传给图片处理器. */
async function readImage(directory: FileSystemDirectoryHandle, path: string, reference: string): Promise<File | undefined> {
    const parts = path.split("/")
    const name = parts.pop()!
    let current = directory
    try {
        for (const part of parts) {
            // oxlint-disable-next-line eslint/no-await-in-loop -- 需要上一层目录句柄.
            current = await current.getDirectoryHandle(part)
        }
        const handle = await current.getFileHandle(name)
        // 取得句柄后反查授权根中的位置, 防止把不同目录中的同名文件或不属于授权根的句柄交给上传器.
        const resolved = await directory.resolve(handle)
        if (!resolved || resolved.length !== parts.length + 1 || resolved.at(-1) !== name || !parts.every((part, index) => resolved[index] === part)) {
            throw new Error("配图位置与文档引用不一致")
        }
        return await handle.getFile()
    } catch (error) {
        if (error instanceof DOMException && error.name === "NotFoundError") return undefined
        throw new Error("无法读取配图，请检查文件和读取权限：" + reference, { cause: error })
    }
}

/** 无目录句柄时按需使用浏览器的目录授权控件. 授权取消与原生选择器保持一致. */
function selectFiles(): Promise<File[]> {
    return new Promise((resolve, reject) => {
        const input = document.createElement("input")
        input.type = "file"
        if (!("webkitdirectory" in input)) {
            reject(new Error("当前浏览器不支持读取配图，请使用 Chrome 或 Edge 打开文档"))
            return
        }
        input.webkitdirectory = true
        input.multiple = true
        input.addEventListener("change", () => resolve(Array.from(input.files ?? [])), { once: true })
        input.addEventListener("cancel", () => reject(new DOMException("取消选择", "AbortError")), { once: true })
        input.click()
    })
}

/** 只有包含原文的授权根允许换算上级路径. 直接选中的图片子目录仅与该文档绑定. */
type DocumentRoot = ({ documentPath: string[] } | { imageFolder: string }) &
    ({ directory: FileSystemDirectoryHandle; selected?: boolean } | { files: Map<string, File> })

/** 上游已折叠 a/../b 等写法, 这里只允许前导 .., 从不把它传给文件系统. */
function parseReference(path: string) {
    const parts = path.split("/")
    let parents = 0
    while (parts[parents] === "..") parents++
    const segments = parts.slice(parents)
    if (!imageFileType(path) || !segments.every(isPortableSegment)) {
        throw new Error("配图路径无效：" + path)
    }
    return { path, parents, segments }
}

/** 普通输入框没有文件身份 API. 逐块比对选中的文档, 避免同名、同大小、同时间的另一篇文章被误认. */
async function sameContents(a: File, b: File): Promise<boolean> {
    const size = 1024 * 1024
    for (let offset = 0; offset < a.size; offset += size) {
        // oxlint-disable-next-line eslint/no-await-in-loop -- 一次只读一对分片, 避免将大文件再次全部载入内存.
        const [left, right] = await Promise.all([a, b].map(async (file) => new Uint8Array(await file.slice(offset, offset + size).arrayBuffer())))
        if (left.length !== right.length || !left.every((value, index) => value === right[index])) return false
    }
    return true
}

/** 从用户选中的文件中确定唯一的文档位置, 不依赖文件枚举顺序或图片文件名来推断目录. */
async function locateDocument(file: File, selected: File[], folders: Set<string>): Promise<DocumentRoot> {
    if (!selected.length) throw new DOMException("取消选择", "AbortError")
    const candidates = selected.filter((item) => item.name === file.name)
    const root = selected[0].webkitRelativePath.split("/")[0]
    let location: { documentPath: string[] } | { imageFolder: string }
    if (!candidates.length && folders.has(root)) {
        location = { imageFolder: root }
    } else {
        const matches = candidates.filter((item) => item.size === file.size && item.lastModified === file.lastModified)
        if (!matches.length) throw new Error("所选位置未包含「" + file.name + "」")
        if (matches.length > 1) throw new Error("所选位置存在多份同名文档「" + file.name + "」，请缩小选择范围")
        // webkitRelativePath 的首段是选中的目录名, 不计入可向上回退的层数.
        const [folder, ...documentPath] = matches[0].webkitRelativePath.split("/")
        if (
            !root ||
            folder !== root ||
            documentPath.at(-1) !== file.name ||
            !documentPath.every(isPortableSegment) ||
            !(await sameContents(file, matches[0]))
        ) {
            throw new Error("所选位置与「" + file.name + "」的保存位置不一致")
        }
        location = { documentPath }
    }
    const files = new Map<string, File>()
    const prefix = root + "/"
    for (const item of selected) {
        if (item.webkitRelativePath.startsWith(prefix)) files.set(item.webkitRelativePath.slice(prefix.length), item)
    }
    return { ...location, files }
}

/** 仅明确不含原文且名称与直接子目录对应时, 允许将本次选择作为图片目录. */
async function requestRoot(
    file: File,
    handle: FileSystemFileHandle | undefined,
    isCurrent: () => boolean,
    folders: Set<string>,
): Promise<DocumentRoot | undefined> {
    const browser = window as PickerWindow
    if (!handle || !browser.showDirectoryPicker) {
        const files = await selectFiles()
        if (isCurrent()) return locateDocument(file, files, folders)
        return
    }
    let directory: FileSystemDirectoryHandle
    try {
        directory = await browser.showDirectoryPicker({ mode: "read", startIn: handle })
    } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") throw error
        throw new Error("无法获取配图的读取权限，请允许读取文档和配图所在的文件夹", { cause: error })
    }
    const documentPath = await resolveDocumentPath(directory, handle)
    if (documentPath === null && folders.has(directory.name)) return { directory, imageFolder: directory.name, selected: true }
    if (!documentPath) throw new Error("所选位置与「" + file.name + "」的保存位置不一致")
    return { directory, documentPath, selected: true }
}

/** 只传递去重后的本地配图数量和目录层级, 不将单张图片的路径带到提示框. */
export interface ImageAccessSummary {
    total: number
    above: number
    parents: number
}

/** 旧的 images 或文档目录授权不能替代上级权限. 拒绝扩大范围时仍保留已经能读取的图片. */
async function locateRoot(
    file: File,
    handle: FileSystemFileHandle | undefined,
    summary: ImageAccessSummary,
    folders: Set<string>,
    isCurrent: () => boolean,
    chooseAgain: boolean,
    beforeChoose?: (summary: ImageAccessSummary) => Promise<void>,
): Promise<DocumentRoot | undefined> {
    if (chooseAgain) return requestRoot(file, handle, isCurrent, folders)
    let partial: DocumentRoot | undefined
    if (handle) {
        const { parents } = summary
        const full = await findAuthorizedDirectory(handle, "read", parents)
        if (full || !isCurrent()) return full
        if (parents) partial = await findAuthorizedDirectory(handle, "read", 0)
        if (!partial && folders.size) {
            const directory = await findImageDirectory(handle, folders)
            if (directory) partial = { directory, imageFolder: directory.name }
        }
        if (partial && !parents) return partial
        if (!isCurrent()) return
        try {
            const restored = await restoreReadAccess(handle, parents, folders, isCurrent, parents > 0)
            if (restored || !isCurrent()) return restored
        } catch (error) {
            if (partial && error instanceof DOMException && error.name === "AbortError") return partial
            throw error
        }
    }

    // 用户取消汇总弹窗即取消本次导入, 不应用浅层授权的部分结果.
    await beforeChoose?.(summary)
    if (!isCurrent()) return
    try {
        return await requestRoot(file, handle, isCurrent, folders)
    } catch (error) {
        if (partial && error instanceof DOMException && error.name === "AbortError") return partial
        throw error
    }
}

/**
 * loadDocumentImages 只在文档需要外部配图时调用. 已授权且文件身份匹配时无需再次选择.
 * @param file - 首次选中的 Markdown 文件.
 * @param handle - 原生选择器提供的文件句柄, 普通输入框无此信息.
 * @param paths - 以文档所在目录为基准的相对路径, 不含网络图片及内嵌图片.
 * @param isCurrent - 组件仍存在且原稿未被编辑.
 * @param onSkipped - 向调用方报告缺图或超出授权范围的路径, 不打断其余文件的读取.
 * @param chooseAgain - 用户主动补充授权时直接打开系统目录窗口, 不重复使用先前选错的目录.
 * @param beforeChoose - 无可复用授权且需要手选目录时, 一次说明所需目录层级.
 * @returns 仅包含成功读取的图片. 取消授权抛出 AbortError, 身份核验失败时中止导入.
 */
export async function loadDocumentImages(
    file: File,
    handle: FileSystemFileHandle | undefined,
    paths: string[],
    isCurrent: () => boolean,
    onSkipped?: (path: string, reason: "missing" | "outside") => void,
    chooseAgain = false,
    beforeChoose?: (summary: ImageAccessSummary) => Promise<void>,
): Promise<Map<string, File>> {
    const images = new Map<string, File>()
    if (!paths.length) return images
    const references = [...new Set(paths)].map(parseReference)
    const summary = {
        total: references.length,
        above: references.filter(({ parents }) => parents > 0).length,
        parents: references.reduce((max, reference) => Math.max(max, reference.parents), 0),
    }
    const folders = new Set(references.filter(({ parents, segments }) => !parents && segments.length > 1).map(({ segments }) => segments[0]))
    if (!isCurrent()) return images
    const root = await locateRoot(file, handle, summary, folders, isCurrent, chooseAgain, beforeChoose)
    if (!root || !isCurrent()) return images

    // .. 只能抵消已核实的文档路径段. 直接选中的子目录仅匹配同名前缀, 不猜测其父目录.
    const aliases = new Map<string, string[]>()
    const base = "documentPath" in root ? root.documentPath.slice(0, -1) : undefined
    for (const { path, parents, segments } of references) {
        let key: string
        if (base && parents <= base.length) key = [...base.slice(0, base.length - parents), ...segments].join("/")
        else if ("imageFolder" in root && !parents && segments.length > 1 && segments[0] === root.imageFolder) key = segments.slice(1).join("/")
        else {
            onSkipped?.(path, "outside")
            continue
        }
        const names = aliases.get(key)
        if (names) names.push(path)
        else aliases.set(key, [path])
    }
    if (aliases.size > MAX_LOCAL_IMAGE_COUNT) throw new Error("单次导入图片不能超过 " + MAX_LOCAL_IMAGE_COUNT + " 张")
    for (const [key, names] of aliases) {
        if (!isCurrent()) return new Map()
        // oxlint-disable-next-line eslint/no-await-in-loop -- 限制同时打开的文件数, 缺图继续读取下一张.
        const image = "directory" in root ? await readImage(root.directory, key, names[0]) : root.files.get(key)
        for (const name of names) {
            if (image) images.set(name, image)
            else onSkipped?.(name, "missing")
        }
    }
    if (isCurrent() && "directory" in root && root.selected) {
        if ("documentPath" in root) await rememberDirectory(root.directory)
        else if (handle) await rememberImageDirectory(handle, root.directory)
    }
    return images
}
