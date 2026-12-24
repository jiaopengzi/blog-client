/**
 * FilePath    : blog-client\src\components\editor\export\image-files.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2026 by jiaopengzi, All Rights Reserved.
 * Description : Markdown 配图类型、导入路径段及同级 images 目录中的安全文件名校验.
 */

/** 为 100 MB 本地图片的旧 Base64 正文预留 4/3 膨胀和文字空间. */
export const MAX_MARKDOWN_BYTES = 140 * 1024 * 1024

const imageTypes = new Map([
    ["png", "image/png"],
    ["jpg", "image/jpeg"],
    ["jpeg", "image/jpeg"],
    ["gif", "image/gif"],
    ["webp", "image/webp"],
    ["avif", "image/avif"],
    ["svg", "image/svg+xml"],
    ["bmp", "image/bmp"],
    ["ico", "image/x-icon"],
    ["apng", "image/apng"],
])

/**
 * imageFileType 按文件名恢复系统未识别的图片类型.
 * @param name - 图片文件名或路径.
 * @returns 常见图片 MIME, 无法识别时返回 undefined.
 */
export function imageFileType(name: string): string | undefined {
    return imageTypes.get(/\.(\w+)$/.exec(name)?.[1].toLowerCase() ?? "")
}

/**
 * imageExtension 为截图及旧版内嵌图片生成与实际类型匹配的扩展名.
 * @param type - 图片 MIME.
 * @returns 常用扩展名, 无法识别的类型抛错以免写出伪装成 PNG 的文件.
 */
export function imageExtension(type: string): string {
    const mime = type.toLowerCase().split(";")[0]
    if (mime === "image/jpg") return "jpg"
    if (mime === "image/vnd.microsoft.icon") return "ico"
    for (const [extension, value] of imageTypes) {
        if (value === mime) return extension
    }
    throw new Error("不支持此图片格式，请转换为 PNG、JPEG 或 WebP 后重试")
}

/**
 * portableImagePath 将图片集中到文档旁的 images 目录, 仅复用安全且未被占用的原始文件名.
 * @param path - 按 Markdown 所在目录归一后的原始路径, 粘贴图片无路径.
 * @param type - 本地图片 MIME.
 * @param used - 本次导出中已占用的小写图片路径.
 * @returns 形如 images/001.png 的相对路径. 不支持的图片类型抛错.
 */
export function portableImagePath(path: string | undefined, type: string, used: Set<string>): string {
    const extension = imageExtension(type)
    // 先核对原始路径的每一段, 防止从绝对路径或越界路径中截取文件名.
    // 不同目录内的同名图片现在写入同一目录, 按大小写不敏感的文件系统判重.
    if (path && imageFileType(path) === imageTypes.get(extension)) {
        const segments = path.split("/")
        const candidate = "images/" + segments.at(-1)
        if (segments.every(isPortableSegment) && !used.has(candidate.toLowerCase())) return candidate
    }
    for (let index = 1; ; index++) {
        const candidate = "images/" + String(index).padStart(3, "0") + "." + extension
        if (!used.has(candidate)) return candidate
    }
}

/**
 * isPortableSegment 校验独立目录名或文件名, 排除跳转段、设备名和可伪装显示顺序的控制符.
 * @param segment - 已解码的单个路径段, 不含分隔符.
 * @returns 可直接用作文件系统条目名称时返回 true.
 */
export function isPortableSegment(segment: string): boolean {
    // oxlint-disable-next-line eslint/no-control-regex -- 文件名不能包含控制字符.
    const invalid = /[<>:"/\\|?*\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]|[. ]$/
    return (
        !!segment &&
        !invalid.test(segment) &&
        !/^(con|prn|aux|nul|conin\$|conout\$|com[1-9¹²³]|lpt[1-9¹²³]) *(?:\.|$)/i.test(segment) &&
        new TextEncoder().encode(segment).length <= 255
    )
}
