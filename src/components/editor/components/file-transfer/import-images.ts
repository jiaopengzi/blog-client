/**
 * FilePath    : blog-client\src\components\editor\components\file-transfer\import-images.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2026 by jiaopengzi, All Rights Reserved.
 * Description : 导入 Markdown 配图或按路径补读未授权的图片, 入库或上传后只替换成功读取的引用.
 */

import type { ImageUploadHandler } from "@/pkg/codemirror/options"
import { MAX_LOCAL_IMAGE_COUNT, MAX_LOCAL_IMAGE_SINGLE_BYTES, MAX_LOCAL_IMAGE_TOTAL_BYTES, storeImportedImages } from "@/utils/mdLocalImage"

import { imageExtension, imageFileType, isPortableSegment } from "../../export/image-files"
import { findImageReferences, replaceImageReferences } from "../../export/references"
import { decodeHtmlEntities, regexCache } from "../../utils/markdown"

interface ImportImage {
    file: File
    relativePath?: string
}

/**
 * decodeInlineImage 兼容旧版导出的 Base64 图片. 先估算字节数, 超限时不创建解码副本.
 * @param source - 原文 data URL.
 * @param index - 内嵌图片的文件编号.
 * @returns 可交给本地图片库或上传接口的文件. 格式非法或单张过大时抛错.
 */
function decodeInlineImage(source: string, index: number): File {
    const header = /^data:(image\/[\w.+-]+)(?:;[^,;]+)*;base64,/i.exec(source)
    if (!header) throw new Error("请使用 Base64 编码的图片")
    const extension = imageExtension(header[1])
    const encoded = source.slice(header[0].length).replace(/\s/g, "")
    if (encoded.length > Math.ceil(MAX_LOCAL_IMAGE_SINGLE_BYTES / 3) * 4) {
        throw new Error("单张 Base64 图片不能超过 5 MB，请压缩后重试")
    }
    let decoded: string
    try {
        decoded = atob(encoded)
    } catch {
        throw new Error("Base64 图片编码无效，请检查文件")
    }
    if (decoded.length > MAX_LOCAL_IMAGE_SINGLE_BYTES) throw new Error("单张 Base64 图片不能超过 5 MB，请压缩后重试")
    const bytes = new Uint8Array(decoded.length)
    for (let i = 0; i < bytes.length; i++) bytes[i] = decoded.charCodeAt(i)
    return new File([bytes], "image-" + index + "." + extension, { type: imageFileType("image." + extension) })
}

/** HTML 图片的属性可能含 &amp; 或数字实体, 未使用实体的地址不重复扫描替换. */
function decodeEntities(value: string): string {
    if (!value.includes("&")) return value
    // HTML 十六进制数字实体允许大写 X, 统一后再使用编辑器的实体解码器.
    return decodeHtmlEntities(value.replaceAll("&#X", "&#x"), regexCache.htmlNamedEntityRegex, regexCache.htmlDecimalEntityRegex, regexCache.htmlHexEntityRegex)
}

/** 分段后只解码一次. 禁止解码产生分隔符, 跳转段或设备名, 也不让二次编码的路径语法进入读取层. */
function decodeSegment(raw: string): string {
    let segment: string
    try {
        // 允许 100%.png 这样的字面百分号和 %25. 有转义外观但不是合法编码的 %ZZ 仍报错.
        segment = decodeURIComponent(decodeEntities(raw).replace(/%(?![a-z\d]{2})/gi, "%25"))
    } catch {
        throw new Error("图片路径编码无效，请检查百分号转义")
    }
    // 不再次解码. 显式匹配一次解码后仍可能被解释为斜杠, 盘符或目录跳转的转义.
    if (!isPortableSegment(segment) || /%(?:2f|5c|3a)/i.test(segment) || /^(?:\.|%2e){1,2}(?:%20)*$/i.test(segment)) {
        throw new Error("无法导入此图片地址，请检查文件名和路径编码")
    }
    return segment
}

/**
 * resolvePath 以文档所在目录为基准归一配图地址, 实际可访问范围由文件读取层根据授权目录判定.
 * @param source - 图片地址, 可含 Windows 分隔符或 URL 转义.
 * @returns 保留必要前导 .. 的相对路径. 绝对路径或非图片引用抛错.
 */
function resolvePath(source: string): string {
    if (/^(?:file:|[a-z]:|[\\/])/i.test(source)) throw new Error("图片使用了绝对路径，请改为相对路径")
    // 查询和片段不属于文件名, 数字实体中的 # 不能误判为片段起点.
    const path = source.split(/\?|(?<!&)#/, 1)[0]
    const parts: string[] = []
    // 必须在解码前按原文分段. 只有明文 . 和 .. 可以改变目录, Markdown 转义括号仍属于文件名.
    for (const segment of path.replace(/\\([()])/g, "$1").split(/[\\/]/)) {
        if (!segment || segment === ".") continue
        // 只有前一段确实指向子目录时才抵消. 连续的 .. 必须完整保留给授权层.
        if (segment === "..") {
            if (parts.length && parts.at(-1) !== "..") parts.pop()
            else parts.push(segment)
        } else parts.push(decodeSegment(segment))
    }
    if (/[\\/]$|[\\/]\.{1,2}$/.test(path) || !imageFileType(parts.at(-1) ?? "")) throw new Error("不支持的图片文件：" + source)
    return parts.join("/")
}

/** 先用浏览器验证图片内容, 避免上传伪装成图片的任意附件. 不向外部 URL 发起探测请求. */
async function validateImage(file: File): Promise<void> {
    if (!file.size) throw new Error("图片为空：" + file.name)
    const url = URL.createObjectURL(file)
    try {
        const image = new Image()
        image.src = url
        await image.decode()
    } catch {
        throw new Error("无法读取图片，请检查格式和文件内容：" + file.name)
    } finally {
        URL.revokeObjectURL(url)
    }
}

/** 沿用拖入图片的文件名和上传策略, 只有服务器返回有效 Web 地址才允许替换正文. */
async function uploadImage(file: File, upload: NonNullable<ImageUploadHandler>): Promise<string> {
    try {
        const result = await upload(file, { source: "drop" })
        const url = typeof result === "string" ? result : result?.cancelled ? undefined : result?.imageUrl
        if (url && /^(?:https?:\/\/|\/)/i.test(url) && !/[\s<>"'\\]/.test(url) && URL.canParse(url, location.href)) {
            return url.replaceAll("(", "%28").replaceAll(")", "%29")
        }
    } catch {
        // 上传组件会提示后端返回的具体错误, 此处补充失败文件和正文状态.
    }
    throw new Error("图片上传失败，请重试：" + file.name)
}

/**
 * importMarkdownImages 解析所有图片后再开始持久化, 只替换成功导入的真实图片地址.
 * @param markdown - 已按原文件编码解码的完整正文.
 * @param upload - 后台图片上传处理器, undefined 表示 /md 的 IndexedDB 图片库.
 * @param isCurrent - 页面仍在且用户未改动正文时返回 true.
 * @param loadImages - 一次读取文档引用的配图, 按完整相对路径返回文件, 缺图不返回对应键.
 * @param beforeWrite - 读取到配图后再确认是否替换旧稿, 取消时中断, 在写入或上传前调用.
 * @param retryPaths - 补授权时仅处理集合中的归一化相对路径. 省略时执行完整导入.
 * @returns 保留缺图原始引用的正文. 非法路径, 读取, 校验, 存储或上传失败时抛错.
 */
export async function importMarkdownImages(
    markdown: string,
    upload: ImageUploadHandler | undefined,
    isCurrent: () => boolean,
    loadImages: (paths: string[]) => Promise<Map<string, File>>,
    beforeWrite?: (hasLocalImages: boolean) => Promise<void>,
    retryPaths?: ReadonlySet<string>,
): Promise<string> {
    const references = findImageReferences(markdown)
    // 按源码地址保留映射, 在解码和读取前合并多种写法指向同一路径的图片.
    const sources = new Map<string, string>()
    const paths = new Set<string>()
    for (const { source: raw } of references) {
        if (sources.has(raw)) continue
        // HTML 属性引号边缘的普通空格不是路径, 不能用 trim 顺带吞掉控制字符.
        let start = 0
        let end = raw.length
        while (raw[start] === " ") start++
        while (end > start && raw[end - 1] === " ") end--
        const source = raw.slice(start, end)
        // 网络和站内根路径由预览按原 URL 加载, 保留签名、查询参数和片段.
        if (!source || /^(?:https?:|\/|#)/i.test(source)) continue
        // 补授权直接处理编辑器中的正文, 既有本地引用和内嵌图片无需再次入库或上传.
        if (retryPaths && /^(?:md-img:|data:)/i.test(source)) continue
        if (/^data:/i.test(source)) sources.set(raw, decodeEntities(source))
        else {
            const path = resolvePath(source)
            if (retryPaths && !retryPaths.has(path)) continue
            paths.add(path)
            sources.set(raw, path)
        }
    }
    if (!isCurrent()) return markdown
    if (sources.size && upload === null) throw new Error("当前编辑器不支持导入本地图片")
    const files = paths.size ? await loadImages([...paths]) : new Map<string, File>()
    if (!isCurrent()) return markdown

    // 文档目录名只有授权后才确定. 例如 docs 中的 a.png 和 ../docs/a.png 可能指向同一文件.
    // 只合并读取层确认身份一致的 File, 不凭同名猜测, 并在统计配额前归并所有别名.
    const firstPaths = new Map<File, string>()
    for (const [raw, source] of sources) {
        if (!paths.has(source)) continue
        const file = files.get(source)
        // 缺图只从替换映射移除, 保留源码中的编码, 参数和标题, 不占用配额或后续图片的序号.
        if (!file) {
            sources.delete(raw)
            continue
        }
        const first = firstPaths.get(file)
        if (first) sources.set(raw, first)
        else firstPaths.set(file, source)
    }
    // 初次导入即使全部缺图也会替换旧稿. 补授权没有新增配图时保留当前正文.
    if (retryPaths && !sources.size) return markdown
    await beforeWrite?.(sources.size > 0)
    if (!sources.size || !isCurrent()) return markdown
    const unique = [...new Set(sources.values())]
    if (unique.length > MAX_LOCAL_IMAGE_COUNT) throw new Error("单次导入图片不能超过 200 张或 100 MB")

    // 按首次引用顺序处理, 复用源码坐标和已归一的地址, 不重复解析正文或解码内嵌图片.
    const images: ImportImage[] = []
    let bytes = 0
    for (const source of unique) {
        let image: ImportImage
        if (/^data:/i.test(source)) {
            image = { file: decodeInlineImage(source, images.length + 1) }
        } else {
            // 缺图已排除, 只按完整相对路径取文件, 禁止同名图片跨目录替换.
            const file = files.get(source)!
            const type = imageFileType(file.name)
            if (!type || (file.type && !file.type.startsWith("image/") && file.type !== "application/octet-stream")) {
                throw new Error("不支持的图片文件：" + file.name)
            }
            // 上级目录的图片仅保留可移植的文件名, 防止 .. 进入本地记录或后续导出的地址.
            const relativePath = source.startsWith("../") ? source.split("/").at(-1) : source
            image = { file: file.type === type ? file : new File([file], file.name, { type, lastModified: file.lastModified }), relativePath }
        }
        bytes += image.file.size
        if (bytes > MAX_LOCAL_IMAGE_TOTAL_BYTES) throw new Error("单次导入图片不能超过 200 张或 100 MB")
        if (!upload && image.file.size > MAX_LOCAL_IMAGE_SINGLE_BYTES) throw new Error("单张图片不能超过 5 MB：" + image.file.name)
        images.push(image)
    }
    // 顺序解码控制内存峰值. 在第一张上传前发现所有已读取图片的损坏和格式错误.
    for (const image of images) {
        if (!isCurrent()) return markdown
        // oxlint-disable-next-line eslint/no-await-in-loop
        await validateImage(image.file)
    }
    if (!isCurrent()) return markdown
    const urls: string[] = []
    if (upload) {
        for (const image of images) {
            if (!isCurrent()) return markdown
            // oxlint-disable-next-line eslint/no-await-in-loop -- 避免多个分片上传器同时占用线程, 失败即停.
            urls.push(await uploadImage(image.file, upload))
        }
    } else {
        urls.push(
            ...(await storeImportedImages(
                images.map((image) => image.file),
                isCurrent,
                images.map((image) => image.relativePath),
            )),
        )
    }
    const bySource = new Map(unique.map((source, index) => [source, urls[index]]))
    const replacements = new Map<string, string>()
    for (const [raw, source] of sources) replacements.set(raw, bySource.get(source)!)
    return replaceImageReferences(markdown, replacements, references)
}
