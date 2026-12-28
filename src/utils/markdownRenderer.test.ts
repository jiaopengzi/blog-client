/**
 * FilePath    : blog-client\src\utils\markdownRenderer.test.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2026 by jiaopengzi, All Rights Reserved.
 * Description : Markdown 同构管线单测, 覆盖目录锚点与实际标题的一致性, 去 H1, alert, XSS, 代码与图片渲染
 */

import { describe, expect, it } from "vitest"

import { clearLocalImageUrls, registerLocalImageUrl } from "@/utils/mdLocalImage"
import { markdownToHtml, renderMarkdownDocument } from "@/utils/markdownRenderer"

describe("markdownRenderer 同构管线", () => {
    it("1. 段落：markdown 段落渲染为 <p> 文本", () => {
        const html = markdownToHtml("# 标题\n\n这是第一段内容。\n\n这是第二段内容。", false)
        expect(html).toContain("<p>这是第一段内容。</p>")
        expect(html).toContain("这是第二段内容")
    })

    it("2. 锚点：标题自动生成 id 锚点（中文保留）", () => {
        const html = markdownToHtml("## 二级标题", false)
        expect(html).toContain("idx0-二级标题")
    })

    it("2.1 链接与内嵌属性只影响标题内容, 目录锚点取标题本身的 id", () => {
        const src = [
            "# 文章名",
            "## 序",
            "## [部署](https://example.com/guide)",
            '### <span id="nested">示例</span>',
            '<h4 id="kept" class="note">手工标题</h4>',
            "## 序",
        ].join("\n\n")
        const { html, tocHtml } = renderMarkdownDocument(src, true)
        const doc = new DOMParser().parseFromString(html, "text/html")
        const ids = Array.from(doc.querySelectorAll("h2,h3,h4"), (heading) => heading.id)
        expect(tocHtml.map((heading) => heading.anchor)).toEqual(ids)
        // 原先没有自动编号的子元素 id 不占用后续标题的序号.
        expect(ids).toEqual(["idx0-序", "idx1-部署", "idx-extra-0", "kept", "idx2-序"])
    })

    it("2.2 纯图片与空标题仍有可定位的独立锚点", () => {
        const src = ["## 序", "## ![](https://example.com/a.png)", "##", "##", "## 结语"].join("\n\n")
        const { html, tocHtml } = renderMarkdownDocument(src, false)
        const doc = new DOMParser().parseFromString(html, "text/html")
        const headings = Array.from(doc.querySelectorAll("h2"))
        expect(tocHtml.map((heading) => heading.anchor)).toEqual(headings.map((heading) => heading.id))
        expect(headings).toHaveLength(5)
        expect(headings.at(-1)?.id).toBe("idx3-结语")
        tocHtml.forEach(({ anchor }, index) => expect(doc.getElementById(anchor)).toBe(headings[index]))
    })

    it("2.3 自动链接和空 id 不污染目录, 原有标题链接保持可用", () => {
        const url = "https://example.com/" + "longpath".repeat(28)
        const { html, tocHtml } = renderMarkdownDocument(`## ${url}\n\n<h3 id="">空锚点</h3>\n\n## Power BI 实战`, false)
        const doc = new DOMParser().parseFromString(html, "text/html")
        expect(doc.querySelector("h2 a")?.textContent).toBe(url)
        expect(tocHtml[0]!.text).toBe(url)
        expect(tocHtml[2]!.anchor).toBe("idx1-power-bi-实战")
        expect(html).not.toContain('id=""')
        tocHtml.forEach(({ anchor, text }) => expect(doc.getElementById(anchor)?.textContent).toBe(text))
    })

    it("3. 去首 H1：isRemoveFirstH1=true 时移除第一个 H1", () => {
        const html = markdownToHtml("# 一级标题\n\n正文内容", true)
        expect(html).not.toContain("<h1")
        expect(html).toContain("正文内容")
    })

    it("4. alert 续块：紧跟 alert 的引用列表合并在同一提示容器中", () => {
        const src = "> [!TIP]\n> 提示内容\n>\n> - 续写条目1\n> - 续写条目2"
        const html = markdownToHtml(src, false)
        expect(html).toContain("markdown-alert")
        expect(html).toContain("提示内容")
        expect(html).toContain("续写条目1")
        expect(html).toContain("续写条目2")
    })

    // bugfix 260916-01: marked-alert 把 [!NOTE] 渲染为 div.markdown-alert(非 blockquote), 文章无
    // blockquote 时合并管线提前返回; 本用例锁住 alert + 段落 + 标题共存时内容完整渲染.
    it("4.1 alert 块 + 后续段落：无 blockquote 时不进入合并循环, 内容完整渲染", () => {
        const src = "> [!NOTE]\n> 通知内容\n\n通知后面的普通段落。\n\n## 后续标题"
        const html = markdownToHtml(src, false)
        expect(html).toContain("markdown-alert")
        expect(html).toContain("通知后面的普通段落")
        expect(html).toContain("后续标题")
    })

    // bugfix 260916-01: node-html-parser 9.x 的 classList 是 DOMTokenList(只有 contains), 原代码误用
    // Set 的 has; alert(div) 与 blockquote 共存时合并循环对非 BLOCKQUOTE 元素调 has 抛 TypeError,
    // 即线上《通知和链接》文章 SSR 500 与文章不渲染的根因.
    it("4.2 alert 续块 + 独立引用块 + 后续段落：classList API 修复后不再抛错", () => {
        const src = "> [!WARNING]\n> 警告内容\n\n> 独立引用块\n\n结尾段落"
        const html = markdownToHtml(src, false)
        expect(html).toContain("markdown-alert")
        expect(html).toContain("警告内容")
        expect(html).toContain("独立引用块")
        expect(html).toContain("结尾段落")
    })

    it("5. XSS：script/onerror/javascript 链接被 sanitize 移除", () => {
        const src = "<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>\n\n[点我](javascript:alert(1))"
        const html = markdownToHtml(src, false)
        expect(html).not.toContain("<script")
        expect(html).not.toContain("onerror")
        expect(html).not.toContain("javascript:")
    })

    it("6. 代码块高亮：js 代码块带高亮 class", () => {
        const html = markdownToHtml("```js\nconst a = 1\n```", false)
        expect(html).toContain("hljs")
        expect(html).toContain("language-js")
    })

    it("7. 自定义元素白名单：pay-read/video-player 保留，未知元素剥离", () => {
        const src = '<pay-read></pay-read>\n\n<video-player video-type="hls" id="m-1"></video-player>\n\n<evil-tag>bad</evil-tag>'
        const html = markdownToHtml(src, false)
        expect(html).toContain("<pay-read")
        expect(html).toContain("<video-player")
        expect(html).not.toContain("<evil-tag")
    })

    it("8. 本地图片引用：md-img 协议通过 sanitize，未注册时渲染为透明占位", () => {
        const html = markdownToHtml("![本地图](md-img:0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d)", false)
        expect(html).toContain("data:image/gif;base64,")
        expect(html).not.toContain('src="md-img:')
    })

    it("9. 本地图片引用：已注册时渲染为注册表中的 blob URL", () => {
        registerLocalImageUrl("0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d", "blob:http://127.0.0.1:7364/fake-a")
        try {
            const html = markdownToHtml("![本地图](md-img:0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d)", false)
            expect(html).toContain('src="blob:http://127.0.0.1:7364/fake-a"')
        } finally {
            clearLocalImageUrls()
        }
    })

    it("补充：SSR 与客户端同一实现（renderMarkdownDocument 双端一致）", () => {
        const src = "## 标题\n\n正文段落"
        const result = renderMarkdownDocument(src, false)
        expect(result.html).toContain("正文段落")
        expect(result.tocHtml.length).toBeGreaterThan(0)
        expect(result.tocHtml[0]!.text).toContain("标题")
    })
})
