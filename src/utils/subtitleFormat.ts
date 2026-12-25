/**
 * FilePath    : blog-client\src\utils\subtitleFormat.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2026 by jiaopengzi, All Rights Reserved.
 * Description : 按内容识别字幕, 将 SubRip (SRT) 转换为 WebVTT
 */

// SRT 通常以逗号分隔毫秒, 也兼容使用小数点及省略末尾零的导出文件.
const parseTimestamp = (value: string, block: number) => {
    const match = /^(\d+):([0-5]\d):([0-5]\d)[,.](\d{1,3})$/.exec(value.trim())
    if (!match) throw new Error(`第 ${block} 段 SRT 时间格式错误，请使用 时:分:秒,毫秒`)
    const [, hours, minutes, seconds, fraction] = match
    const milliseconds = fraction.padEnd(3, "0")
    return {
        time: ((Number(hours) * 60 + Number(minutes)) * 60 + Number(seconds)) * 1000 + Number(milliseconds),
        text: `${hours.padStart(2, "0")}:${minutes}:${seconds}.${milliseconds}`,
    }
}

// 仅沿用 WebVTT 支持的简单排版, 去掉字体标签, 其余尖括号和 & 按字面显示.
const escapeText = (text: string) =>
    text.replace(/<\/?font\b[^>\n]*>/gi, "").replace(/<\/?[biu]>|&(?!(?:amp|lt|gt|lrm|rlm|nbsp);)|[<>]/gi, (token) => {
        if (token === "&") return "&amp;"
        if (token === "<") return "&lt;"
        if (token === ">") return "&gt;"
        return token.toLowerCase()
    })

/**
 * 统一 WebVTT 和 SRT 输入, 不依赖文件扩展名或 MIME 类型.
 * @param content - 字幕文件文本.
 * @returns 原始 WebVTT 或转换后的 WebVTT, 保留多行字幕和可选序号.
 * @throws 空内容或不合法的 SRT 段抛出中文错误, 便于导入时定位问题.
 */
export function toWebVtt(content: string): string {
    if (/^\uFEFF?WEBVTT(?:[ \t\r\n]|$)/.test(content)) return content
    const normalized = content.trim().replace(/\r\n?/g, "\n")
    if (!normalized) throw new Error("字幕内容不能为空")
    const cues = normalized.split(/\n(?:[ \t]*\n)+/).map((block, index) => {
        const lines = block.split("\n")
        const id = /^\d+$/.test(lines[0].trim()) ? lines.shift()!.trim() + "\n" : ""
        const times = lines.shift()?.split("-->")
        const number = index + 1
        if (times?.length !== 2) throw new Error(`第 ${number} 段 SRT 缺少有效的时间轴，请检查字幕格式`)
        const start = parseTimestamp(times[0], number)
        const end = parseTimestamp(times[1], number)
        if (start.time >= end.time) throw new Error(`第 ${number} 段 SRT 结束时间须晚于开始时间`)
        if (!lines.length) throw new Error(`第 ${number} 段 SRT 缺少字幕文字`)
        if (lines.some((line) => /^\s*\d+:\d+:\d+[,.]\d+\s*-->/.test(line))) throw new Error(`第 ${number} 段 SRT 和下一段之间缺少空行`)
        return `${id}${start.text} --> ${end.text}\n${escapeText(lines.join("\n"))}`
    })
    return `WEBVTT\n\n${cues.join("\n\n")}\n`
}
