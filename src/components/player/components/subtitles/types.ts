/**
 * FilePath    : blog-client\src\components\player\components\subtitles\types.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2026 by jiaopengzi, All Rights Reserved.
 * Description : 字幕展示层的纯数据契约
 */

import type { CSSProperties } from "vue"

// 只传文本和排版层次, 不传 DOM 节点或来源文件中的属性.
export type SubtitlePart = string | { tag: string; children: SubtitlePart[] }

export interface SubtitleLine {
    key: string
    language: string
    content: SubtitlePart[]
    style?: CSSProperties
}
