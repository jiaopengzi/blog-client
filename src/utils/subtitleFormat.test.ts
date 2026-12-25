/**
 * FilePath    : blog-client\src\utils\subtitleFormat.test.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2026 by jiaopengzi, All Rights Reserved.
 * Description : 验证 WebVTT 保真, SRT 转换和异常定位
 */

import { describe, expect, it } from "vitest"

import { toWebVtt } from "./subtitleFormat"

describe("toWebVtt", () => {
    it("原样保留 WebVTT 的 BOM, 标题, 注释和定位信息", () => {
        const source = "\uFEFFWEBVTT - 原文件\r\n\r\nNOTE 注释\r\n\r\n00:01.000 --> 00:04.000 line:88% position:50% align:center\r\n原文"
        expect(toWebVtt(source)).toBe(source)
    })

    it("兼容 SRT 的 BOM, CRLF, 序号, 多行, 空白行, 重叠和未编号片段", () => {
        const source = "\uFEFF1\r\n00:00:01,120 --> 00:00:03,000\r\n中文\r\nEnglish\r\n  \r\n0:00:02.5-->0:00:04.12\r\n第二句"
        expect(toWebVtt(source)).toBe("WEBVTT\n\n1\n00:00:01.120 --> 00:00:03.000\n中文\nEnglish\n\n00:00:02.500 --> 00:00:04.120\n第二句\n")
    })

    it("保留普通排版, 已转义字符不重复转义, 危险标记和数学运算符只作为文字", () => {
        const text = '<font color="red"><B>1 < 2 & 3 > 2</B></font> <i>2 &amp; 3</i> <u>下划线</u> <img src=x> -->'
        expect(toWebVtt(`1\n00:00:00,000 --> 00:00:02,000\n${text}`)).toContain(
            "<b>1 &lt; 2 &amp; 3 &gt; 2</b> <i>2 &amp; 3</i> <u>下划线</u> &lt;img src=x&gt; --&gt;",
        )
    })

    it.each([
        ["  ", "不能为空"],
        ["not a subtitle", "时间轴"],
        ["1\n00:62:03,000 --> 00:63:00,500\n内容", "时间格式错误"],
        ["00:00:03,000 --> 00:00:03,000\n内容", "结束时间"],
        ["00:00:03,000 --> 00:00:02,000\n内容", "结束时间"],
        ["00:00:01,000 --> 00:00:02,000\n甲\n\n2\n00:00:02,000 --> 00:00:03,000\n", "第 2 段 SRT 缺少字幕文字"],
        ["00:00:01,000 --> 00:00:02,000\n甲\n2\n00:00:02,000 --> 00:00:03,000\n乙", "缺少空行"],
    ])("非法内容应报错并提示 %s", (source, message) => {
        expect(() => toWebVtt(source)).toThrow(message)
    })
})
