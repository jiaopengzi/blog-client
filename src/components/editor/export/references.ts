/**
 * FilePath    : blog-client\src\components\editor\export\references.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2026 by jiaopengzi, All Rights Reserved.
 * Description : Markdown 导入导出共用的图片引用定位与保真替换, 保护公式及 HTML 原始文本.
 */

import { markdown, markdownLanguage } from "@codemirror/lang-markdown"
import { Lexer, type TokenizerExtension } from "marked"
import markedKatex from "marked-katex-extension"
import { parse } from "node-html-parser"

// 复用渲染器同一依赖的公式 tokenizer, 不复制 KaTeX 分隔符正则或执行公式渲染.
const katexTokenizers = markedKatex().extensions!.filter((extension): extension is TokenizerExtension => "tokenizer" in extension)
const katexLexer = new Lexer()

/**
 * createImageParser 在编辑器语法上增加公式保护, 用完整输入识别跨空行的块公式.
 * @param source - 已归一为 LF 的源码, 用于依赖 tokenizer 的前瞻匹配.
 * @returns 保留所有源码坐标的 Markdown 解析器.
 */
function createImageParser(source: string) {
    return markdown({
        base: markdownLanguage,
        extensions: {
            defineNodes: ["ExportMath"],
            parseBlock: [
                {
                    name: "ExportBlockMath",
                    before: "LinkReference",
                    /** 先确认公式完整闭合再消费行, 避免未闭合美元文本隐藏后续图片. */
                    parse(context, line) {
                        if (line.next !== 36) return false
                        const start = context.lineStart + line.pos
                        const tokenizer = katexTokenizers.find((extension) => extension.level === "block")!
                        let candidate = source.slice(start)
                        const quoteDepth = line.text.slice(0, line.pos).match(/>/g)?.length ?? 0
                        const lineEnds = new Map<number, number>()
                        if (quoteDepth > 0) {
                            // 引用标记属于容器而非公式, 去除每行相同层数的 > 后匹配, 再映射回原文行尾.
                            const parts: string[] = []
                            let rawOffset = start
                            let normalizedLength = 0
                            for (const [index, rawLine] of candidate.split("\n").entries()) {
                                let content = rawLine
                                let depth = 0
                                if (index > 0) {
                                    while (depth < quoteDepth && /^ {0,3}>[ \t]?/.test(content)) {
                                        content = content.replace(/^ {0,3}>[ \t]?/, "")
                                        depth++
                                    }
                                    if (depth !== quoteDepth) break
                                }
                                rawOffset += rawLine.length
                                const newline = source[rawOffset] === "\n" ? "\n" : ""
                                parts.push(content + newline)
                                normalizedLength += content.length + newline.length
                                rawOffset += newline.length
                                lineEnds.set(normalizedLength, rawOffset)
                            }
                            candidate = parts.join("")
                        }
                        const token = tokenizer.tokenizer.call({ lexer: katexLexer }, candidate, [])
                        if (!token) return false
                        const end = quoteDepth > 0 ? lineEnds.get(token.raw.length) : start + token.raw.length
                        if (end === undefined) return false
                        while (context.lineStart < end && context.nextLine()) {
                            /* 由匹配范围决定消费行数. */
                        }
                        context.addElement(context.elt("ExportMath", start, end))
                        return true
                    },
                },
            ],
            parseInline: [
                {
                    name: "ExportMath",
                    /** 公式整体作为不透明节点, 其中类似图片的文本保持原文. */
                    parse(context, next, position) {
                        if (next !== 36) return -1
                        // 与 marked-katex-extension 默认标准模式的 start 边界一致.
                        if (position > context.offset && context.char(position - 1) !== 32 && context.char(position - 1) !== 10) return -1
                        const source = context.slice(position, context.end)
                        for (const extension of katexTokenizers) {
                            const token = extension.tokenizer.call({ lexer: katexLexer }, source, [])
                            if (token) return context.addElement(context.elt("ExportMath", position, position + token.raw.length))
                        }
                        return -1
                    },
                },
            ],
        },
    }).language.parser
}

/** 图片目的地址在未改写源码中的位置, 可在读取图片后复用而无需再次解析. */
export interface ImageReference {
    source: string
    start: number
    end: number
}

/**
 * findImageReferences 通过编辑器语法树的源码位置定位图片, 排除代码, 转义文本与 HTML 注释.
 * @param markdown - 编辑器当前源码.
 * @returns 按源码位置升序排列的非空图片地址及其范围, 引用式图片定位到定义行.
 */
export function findImageReferences(markdown: string): ImageReference[] {
    if (!/!\[|<img\b/i.test(markdown)) return []

    // 解析器以 LF 分行. 按图片的源码顺序扫描 CRLF, 避免为长达数 MB 的 base64 逐字符分配偏移表.
    const normalized = markdown.replace(/\r\n?/g, "\n")
    let nextBreak = markdown.indexOf("\r\n")
    let skipped = 0

    /** 还原源坐标, 旧式 CR 替换后等长, 仅 CRLF 每次增加一个字符. */
    function originalOffset(offset: number): number {
        while (nextBreak !== -1 && nextBreak < offset + skipped) {
            skipped++
            nextBreak = markdown.indexOf("\r\n", nextBreak + 2)
        }
        return offset + skipped
    }

    return findImageRanges(normalized).map((range) => {
        const start = originalOffset(range.start)
        const end = originalOffset(range.end)
        return { source: markdown.slice(start, end), start, end }
    })
}

/** 仅解析 LF 源码, 待引用与定义配对并按文档顺序排序后再统一还原地址. */
function findImageRanges(markdown: string) {
    const result = new Map<number, { start: number; end: number }>()
    const labels = new Set<string>()
    const definitions = new Map<string, { from: number; to: number }>()
    let rawTextEnd = 0

    /** 记录真实目的地址, 只去除语法上的尖括号, 不改变原文其它位置. */
    function addDestination(from: number, to: number): void {
        if (markdown[from] === "<" && markdown[to - 1] === ">") {
            from++
            to--
        }
        if (to > from) result.set(from, { start: from, end: to })
    }

    createImageParser(markdown)
        .parse(markdown)
        .iterate({
            enter(node) {
                // 段落可能从原始文本内部开始并跨过结束标签, 仍需遍历其后半段的真实图片.
                if (node.from < rawTextEnd && node.to <= rawTextEnd) return false
                if (node.name === "Image") {
                    const destination = node.node.getChild("URL")
                    if (destination) addDestination(destination.from, destination.to)
                    else {
                        const label = node.node.getChild("LinkLabel")
                        const marks = node.node.getChildren("LinkMark")
                        // 显式空地址 ![图]() 不会回退到 [图] 定义, 避免上传与正文无关的文件.
                        if (marks.length > 2) return false
                        // 全引用, 折叠引用和快捷引用都按标签关联定义, 不按相同图片地址修改无关定义.
                        const text =
                            label && label.to - label.from > 2 ? markdown.slice(label.from + 1, label.to - 1) : markdown.slice(node.from + 2, marks[1].from)
                        labels.add(normalizeReferenceLabel(text))
                    }
                    // alt 中的 Markdown 图片和 HTML 标签只参与替代文本生成, 不会加载第二张图片.
                    return false
                }
                if (node.name === "LinkReference") {
                    const label = node.node.getChild("LinkLabel")
                    const destination = node.node.getChild("URL")
                    if (label && destination) {
                        const key = normalizeReferenceLabel(markdown.slice(label.from + 1, label.to - 1))
                        // CommonMark 中重复定义以第一条为准, 未被图片使用的普通链接保持原文.
                        if (!definitions.has(key)) definitions.set(key, destination)
                    }
                }
                if (node.name === "HTMLTag" || node.name === "HTMLBlock") {
                    const html = markdown.slice(node.from, node.to)
                    // 行内 HTMLTag 是单独的标签节点, HTMLBlock 也可能在空行处中断.
                    // 保护跨节点/段落的原始文本, 从完整开始标签之后查找浏览器识别的结束标签.
                    const rawTextTag = html.match(/^<(script|style|textarea|title)(?=[\s/>])(?:[^>"']|"[^"]*"|'[^']*')*>/i)
                    if (rawTextTag) {
                        const closingTag = new RegExp(`</${rawTextTag[1]}(?=[\\s/>])[^>]*>`, "gi")
                        closingTag.lastIndex = node.from + rawTextTag[0].length
                        const closing = closingTag.exec(markdown)
                        rawTextEnd = closing ? closing.index + closing[0].length : markdown.length
                        if (node.to <= rawTextEnd) return false
                    }
                    if (!/<img\b/i.test(html)) return false
                    const root = parse(html, { blockTextElements: { script: true, style: true, pre: true, textarea: true, title: true } })
                    for (const img of root.querySelectorAll("img")) {
                        const tag = html.slice(img.range[0], img.range[1])
                        // 逐属性匹配防止 data-src, alt 中的 src 字样与引号内的 > 被当作真正的图片地址.
                        const attributes = /([^\s=<>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g
                        attributes.lastIndex = tag.match(/^<img\b/i)?.[0].length ?? tag.length
                        let attribute: RegExpExecArray | null
                        while ((attribute = attributes.exec(tag))) {
                            if (attribute[1].toLowerCase() !== "src") continue
                            const value = attribute[2] ?? attribute[3] ?? attribute[4] ?? ""
                            if (value.trim()) {
                                // 从属性尾部扣除闭合引号, 避免跳过引号内前置空格后误覆盖右引号.
                                const end = node.from + img.range[0] + attributes.lastIndex - (attribute[4] === undefined ? 1 : 0)
                                const start = end - value.length
                                if (start >= rawTextEnd) result.set(start, { start, end })
                            }
                            break
                        }
                    }
                    return false
                }
            },
        })
    for (const label of labels) {
        const destination = definitions.get(label)
        if (destination) addDestination(destination.from, destination.to)
    }
    // oxlint-disable-next-line unicorn/no-array-sort -- 数组刚创建, 原位排序兼容尚无 toSorted 的浏览器.
    return Array.from(result.values()).sort((a, b) => a.start - b.start)
}

/** 将引用标签按 CommonMark 的空白折叠与大小写规则归一, 返回用于关联定义的键. */
function normalizeReferenceLabel(label: string): string {
    return label.trim().replace(/\s+/g, " ").toUpperCase()
}

/**
 * replaceImageReferences 复用已有源码坐标一次拼接图片地址, 保留其余文本与图片标题, 避免每张图片都复制此前嵌入的大段 data URL.
 * @param markdown - 尚未改写的原文.
 * @param replacements - 图片原始地址与目标地址映射.
 * @param references - 按起始位置递增的引用.
 * @returns 仅替换存在目标地址的图片引用后的完整原文.
 */
export function replaceImageReferences(markdown: string, replacements: Map<string, string>, references: ImageReference[]): string {
    const parts: string[] = []
    let cursor = 0
    for (const reference of references) {
        const target = replacements.get(reference.source)
        if (!target) continue
        parts.push(markdown.slice(cursor, reference.start), target)
        cursor = reference.end
    }
    parts.push(markdown.slice(cursor))
    return parts.join("")
}
