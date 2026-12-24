/**
 * FilePath    : blog-client\src\components\editor\components\file-transfer\authorized-directory.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2026 by jiaopengzi, All Rights Reserved.
 * Description : 按文档身份复用目录, 可优先只恢复覆盖全部相对路径的共同目录读取权限.
 */

import { isPortableSegment } from "../../export/image-files"

// DOM lib 已包含句柄和 resolve, 但未声明浏览器的权限查询接口.
type Directory = FileSystemDirectoryHandle & {
    queryPermission?: (options: { mode: "read" | "readwrite" }) => Promise<PermissionState>
    requestPermission?: (options: { mode: "read" }) => Promise<PermissionState>
}

const MAX_RECENT = 8
const STORE = "directories"
const documents = directoryHistory<Directory>("recent")
const imageFolders = directoryHistory<{ file: FileSystemFileHandle; directory: Directory }>("imageFolders")

/** 单独存储少量目录句柄, 避免升级 /md 图片库或在后台编辑时打开图片库. */
async function accessDirectories<T>(key: string, save?: T[]): Promise<T[]> {
    if (typeof indexedDB === "undefined") return []
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open("jpz-md-authorized-directories", 1)
        request.addEventListener("upgradeneeded", () => request.result.createObjectStore(STORE))
        request.addEventListener("success", () => resolve(request.result))
        request.addEventListener("error", () => reject(request.error))
    })
    try {
        return await new Promise<T[]>((resolve, reject) => {
            const transaction = db.transaction(STORE, save ? "readwrite" : "readonly")
            const store = transaction.objectStore(STORE)
            const request = save ? store.put(save, key) : store.get(key)
            transaction.addEventListener("complete", () => resolve(Array.isArray(request.result) ? request.result.slice(0, MAX_RECENT) : []))
            transaction.addEventListener("abort", () => reject(transaction.error))
        })
    } finally {
        db.close()
    }
}

/** 两类记录使用独立的存储键和内存缓存, 配图目录不会变成下次导出的保存位置. */
function directoryHistory<T>(key: string) {
    let recent: Promise<T[]> | undefined
    // 浏览器禁用存储或不支持持久化句柄时, 当前页面仍可复用已授权目录.
    function read(): Promise<T[]> {
        return (recent ??= accessDirectories<T>(key).catch(() => []))
    }

    async function remember(value: T, matches: (entry: T) => Promise<boolean>): Promise<void> {
        const entries = await read()
        for (const [index, entry] of entries.entries()) {
            try {
                // oxlint-disable-next-line eslint/no-await-in-loop -- 按句柄身份去重, 命中即停.
                if (await matches(entry)) {
                    entries.splice(index, 1)
                    break
                }
            } catch {
                // 旧句柄已失效, 继续检查其他目录.
            }
        }
        entries.unshift(value)
        entries.splice(MAX_RECENT)
        await accessDirectories(key, entries).catch(() => {
            // 不支持结构化克隆目录句柄的浏览器只使用内存缓存.
        })
    }
    return { read, remember }
}

/**
 * rememberDirectory 记录用户授权且实际包含正文的目录, 同一目录再次使用时移至首位.
 * @param directory - 用户选择的目录或导出时创建的文档目录.
 * @returns 完成记录后结束, 存储失败不影响导入导出结果.
 */
export async function rememberDirectory(directory: FileSystemDirectoryHandle): Promise<void> {
    // 同名目录不能互相覆盖, 按句柄身份去重.
    await documents.remember(directory, async (entry) => entry === directory || entry.isSameEntry(directory))
}

/**
 * rememberImageDirectory 绑定用户为当前文档直接选择的配图子目录, 同一文档的同名目录只保留最后一次选择.
 * @param file - 用户选择的 Markdown 文件句柄.
 * @param directory - 用户直接选择的配图目录, 不包含文档所在目录的访问权.
 * @returns 完成记录后结束, 不支持文件身份校验时不保存.
 */
export async function rememberImageDirectory(file: FileSystemFileHandle, directory: FileSystemDirectoryHandle): Promise<void> {
    if (!isPortableSegment(directory.name) || typeof file.isSameEntry !== "function") return
    await imageFolders.remember({ file, directory }, async (entry) => entry.directory.name === directory.name && (await file.isSameEntry(entry.file)) === true)
}

/**
 * findImageDirectory 校验本次文档与已绑定文档的身份, 仅复用仍有读取权限且本次确实引用的配图目录.
 * @param file - 本次选择的 Markdown 文件句柄, 不能仅以名称推断是同一文档.
 * @param folders - 本次正文实际引用的一级配图目录名.
 * @returns 最近适用的配图目录. 文件不同, 权限过期或无法核实时返回 undefined.
 */
export async function findImageDirectory(file: FileSystemFileHandle, folders: Set<string>): Promise<FileSystemDirectoryHandle | undefined> {
    return matchImageDirectory(file, folders, "granted")
}

/** 已授权和待恢复的配图目录必须通过相同的文档身份校验. */
async function matchImageDirectory(file: FileSystemFileHandle, folders: Set<string>, permission: "granted" | "prompt"): Promise<Directory | undefined> {
    if (!folders.size || typeof file.isSameEntry !== "function") return
    for (const entry of await imageFolders.read()) {
        try {
            const { directory } = entry
            if (!folders.has(directory.name) || !isPortableSegment(directory.name)) continue
            // oxlint-disable-next-line eslint/no-await-in-loop
            if ((await file.isSameEntry(entry.file)) !== true) continue
            // oxlint-disable-next-line eslint/no-await-in-loop
            if ((await directory.queryPermission?.({ mode: "read" })) === permission) return directory
        } catch {
            // 不重新请求权限, 不按同名文件回退.
        }
    }
    return undefined
}

/** 按最近使用顺序检查当前权限, 导入与导出找到适用目录后均可提前停止. */
async function* matchingDirectories(mode: "read" | "readwrite", permission: "granted" | "prompt" = "granted") {
    for (const directory of await documents.read()) {
        try {
            // oxlint-disable-next-line eslint/no-await-in-loop
            if ((await directory.queryPermission?.({ mode })) === permission) yield directory
        } catch {
            // 目录可能已经移动或权限被收回, 不申请新权限.
        }
    }
}

/**
 * resolveDocumentPath 由浏览器验证文件身份, 统一校验新授权和复用目录下的文档路径.
 * @param directory - 用户选择的目录或曾授权的目录句柄, 无法核验时不根据名称推测路径.
 * @param file - 用户选择的 Markdown 文件句柄.
 * @returns 含文档名的相对路径段. null 表示文档在目录外, undefined 表示核验失败, 两者不能混用.
 */
export async function resolveDocumentPath(directory: FileSystemDirectoryHandle, file: FileSystemFileHandle): Promise<string[] | null | undefined> {
    try {
        const path = await directory.resolve(file)
        if (path === null) return null
        if (!Array.isArray(path) || !path.length || path.at(-1) !== file.name) return
        // 这里是文件系统返回的独立名称, 不再按 URL 解码.
        for (const part of path) {
            if (typeof part !== "string" || !isPortableSegment(part)) return
        }
        return path
    } catch {
        return undefined
    }
}

/**
 * findAuthorizedDirectory 查找最近授权且能覆盖全部配图的目录, 不触发授权或枚举目录.
 * @param file - 本次由用户选择的 Markdown 文件句柄.
 * @param mode - 当前操作需要的目录权限.
 * @param minimumDepth - 从文档所在目录向上访问配图所需的最少层级.
 * @returns 匹配的目录及相对文档路径, 权限失效或层级不足时返回 undefined.
 */
export async function findAuthorizedDirectory(
    file: FileSystemFileHandle,
    mode: "read" | "readwrite",
    minimumDepth = 0,
): Promise<{ directory: FileSystemDirectoryHandle; documentPath: string[] } | undefined> {
    for await (const directory of matchingDirectories(mode)) {
        const documentPath = await resolveDocumentPath(directory, file)
        if (documentPath && documentPath.length - 1 >= minimumDepth) return { directory, documentPath }
    }
    return undefined
}

/**
 * lastWritableDirectory 为导出对话框提供最近一次可写的目录供用户确认.
 * @returns 最近的可写目录, 没有已授权位置时返回 undefined.
 */
export async function lastWritableDirectory(): Promise<FileSystemDirectoryHandle | undefined> {
    for await (const directory of matchingDirectories("readwrite")) return directory
    return undefined
}

type ReadLocation = { directory: Directory; documentPath: string[] } | { directory: Directory; imageFolder: string }

/**
 * restoreReadAccess 在用户选择文档后, 最多向浏览器请求一次已匹配目录的只读权限.
 * @param file - 用户本次选择的 Markdown 文件句柄.
 * @param parents - 覆盖全部配图需要从文档目录向上的层数.
 * @param folders - 文档实际使用的一级配图目录名称.
 * @param isCurrent - 正文未变化且组件仍在时返回 true.
 * @param fullOnly - 为 true 时只恢复能覆盖全部配图的文档根, 不申请浅层目录或独立配图目录的权限.
 * @returns 获准读取的文档根或配图目录. 没有匹配记录或正文已变化时返回 undefined.
 * @throws 授权未成功时抛出 AbortError, 避免紧接着再次弹出目录选择器.
 */
export async function restoreReadAccess(
    file: FileSystemFileHandle,
    parents: number,
    folders: Set<string>,
    isCurrent: () => boolean,
    fullOnly = false,
): Promise<ReadLocation | undefined> {
    let candidate: ReadLocation | undefined
    let bestDepth = -1
    for await (const directory of matchingDirectories("read", "prompt")) {
        if (!isCurrent()) return
        const documentPath = await resolveDocumentPath(directory, file)
        if (!documentPath) continue
        // 优先覆盖全部配图. 允许部分覆盖时再考虑可向上读到最远一层的目录, 减少后续补选.
        const depth = documentPath.length - 1
        if ((fullOnly && depth < parents) || depth <= bestDepth) continue
        candidate = { directory, documentPath }
        bestDepth = depth
        if (depth >= parents) break
    }
    if (!fullOnly && !candidate && isCurrent()) {
        const directory = await matchImageDirectory(file, folders, "prompt")
        if (directory) candidate = { directory, imageFolder: directory.name }
    }
    if (!candidate?.directory.requestPermission || !isCurrent()) return
    try {
        if ((await candidate.directory.requestPermission({ mode: "read" })) === "granted") return isCurrent() ? candidate : undefined
    } catch {
        // 浏览器可能因权限变化或用户手势失效拒绝请求, 与用户取消走同一退出路径.
    }
    throw new DOMException("未获得目录读取权限", "AbortError")
}
