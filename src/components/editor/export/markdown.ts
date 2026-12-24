/*
 * FilePath    : blog-client\src\components\editor\export\markdown.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2026 by jiaopengzi, All Rights Reserved.
 * Description : Markdown 原文导出, 本地图片统一引用文档同级 images 目录内的原始文件.
 */

import { getLocalImageRecord } from "@/utils/mdLocalImage"

import { portableImagePath } from "./image-files"
import { findImageReferences, replaceImageReferences } from "./references"

const LOCAL_SOURCE = /^md-img:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i

/**
 * normalizeExportTitle 生成跨平台可用的文件名, 防止路径穿越及 Windows 保留名称.
 * @param title - 文档标题, 不包含导出扩展名.
 * @returns 安全文件名, 空标题回退为文档.
 */
export function normalizeExportTitle(title: string): string {
    let name = title
        // oxlint-disable-next-line eslint/no-control-regex -- 文件名必须去除控制字符.
        .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_")
        .trim()
        .replace(/[. ]+$/g, "")
    // Linux/macOS 常见文件系统按 UTF-8 字节限制名称, 按字符截断会让中文/emoji 超长或截断代理对.
    const encoder = new TextEncoder()
    let bytes = 0
    name = Array.from(name)
        .filter((character) => (bytes += encoder.encode(character).length) <= 240)
        .join("")
        .replace(/[. ]+$/g, "")
    if (!name || /^\.+$/.test(name)) name = "文档"
    if (/^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(name)) name = `_${name}`
    return name
}

/**
 * buildMarkdownExport 收集正文实际使用的本地图片, 不修改编辑器和本地图片库.
 * @param markdown - 点击导出时的完整源码.
 * @param title - 文档标题.
 * @param local - 仅 /md 允许从浏览器图片库取图, 后台直接导出原文.
 * @returns UTF-8 Markdown 和按 images/文件名 索引的原始图片. 图片缺失或读取失败时抛错.
 */
export async function buildMarkdownExport(markdown: string, title: string, local = true): Promise<MarkdownExport> {
    const name = normalizeExportTitle(title)
    const filename = name + ".md"
    const references = local && /md-img:/i.test(markdown) ? findImageReferences(markdown) : []
    const images = new Map<string, Blob>()
    const used = new Set<string>()
    const destinations = new Map<string, string>()
    const replacements = new Map<string, string>()
    for (const { source } of references) {
        const id = LOCAL_SOURCE.exec(source.trim())?.[1].toLowerCase()
        if (!id) continue
        let destination = destinations.get(id)
        if (!destination) {
            // 同一 id 只读一次. 顺序读库避免 100 MB 图片同时产生多份二进制副本.
            // oxlint-disable-next-line eslint/no-await-in-loop
            const { blob, relativePath } = await getLocalImageRecord(id)
            const path = portableImagePath(relativePath, blob.type, used)
            used.add(path.toLowerCase())
            images.set(path, blob)
            // 中文文件名保持可读. 空格, #, HTML 实体起始符及括号等不能打断目的地址.
            destination = path.replace(/[^\p{L}\p{N}./_-]/gu, (char) => (/[()']/.test(char) ? "%" + char.charCodeAt(0).toString(16) : encodeURIComponent(char)))
            destinations.set(id, destination)
        }
        replacements.set(source, destination)
    }
    const text = images.size ? replaceImageReferences(markdown, replacements, references) : markdown
    return { blob: new Blob([text], { type: "text/markdown;charset=utf-8" }), filename, images }
}

/** 正文按用户指定的文件名写入, 配图统一写入文档同级的 images 目录. */
export interface MarkdownExport {
    blob: Blob
    filename: string
    images: Map<string, Blob>
}
