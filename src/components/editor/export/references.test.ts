/**
 * FilePath    : blog-client\src\components\editor\export\references.test.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2026 by jiaopengzi, All Rights Reserved.
 * Description : Markdown 图片地址定位, 引用式定义与大图替换的源码保真测试.
 */

import { describe, expect, it } from "vitest"

import { findImageReferences, replaceImageReferences } from "./references"

describe("Markdown 图片引用定位与替换", () => {
    it.each([
        ['![中文](<./文档 资源/图 1.png> "标题")', "./文档 资源/图 1.png"],
        ["![图](..\\assets\\照片(2).jpg)", "..\\assets\\照片(2).jpg"],
        ["![](./a\\(1\\).png)", "./a\\(1\\).png"],
        ["[![](./%E5%9B%BE%201.png)](./other.png)", "./%E5%9B%BE%201.png"],
        ["![](https://example.org/a.jpg?v=1#src)", "https://example.org/a.jpg?v=1#src"],
        ["![](//example.org/a.jpg)", "//example.org/a.jpg"],
        ["![旧图片](data:image/png;base64,AA+/Aw==)", "data:image/png;base64,AA+/Aw=="],
        ["![](md-img:11111111-1111-1111-1111-111111111111)", "md-img:11111111-1111-1111-1111-111111111111"],
        ['<IMG data-src="other.png" ALT="> src=other" SRC = \'图 片.gif\' />', "图 片.gif"],
        ['<div>\n<img src="  ./a.png  " width="200">\n</div>', "  ./a.png  "],
        ['<img src=img/a.png src="other.png">', "img/a.png"],
        ["![![例子](alt.png)](outer.png)", "outer.png"],
        ['![<img src="alt.png">](outer.png)', "outer.png"],
    ])("只定位实际图片原始地址并保留其余源码: %s", (markdown, source) => {
        const start = markdown.indexOf(source)
        const references = findImageReferences(markdown)
        expect(references).toEqual([{ source, start, end: start + source.length }])
        expect(replaceImageReferences(markdown, new Map([[source, "new.png"]]), references)).toBe(markdown.replace(source, "new.png"))
    })

    it("引用式图片按定义位置排序, 去重并只使用首个定义", () => {
        const markdown = [
            "[FIRST]: <a b.png> '标题'",
            "",
            "![图][second] ![first][] ![FIRST] ![普通](other.jpg) [链接][unused]",
            "",
            "[second]: ./b.png",
            "[SECOND]: ./ignored.png",
            "[unused]: ./ignored.png",
        ].join("\r\n")
        const references = findImageReferences(markdown)
        expect(references.map(({ source }) => source)).toEqual(["a b.png", "other.jpg", "./b.png"])
        expect(
            replaceImageReferences(
                markdown,
                new Map([
                    ["a b.png", "one"],
                    ["./b.png", "two"],
                ]),
                references,
            ),
        ).toBe(markdown.replace("<a b.png>", "<one>").replace("./b.png", "two"))
    })

    it("保护示例, 公式, 普通链接, 注释与空地址, 不触发文件查找", () => {
        const markdown = [
            "\\![转义](a.png)",
            "`![行内](a.png)`",
            "```md\n![围栏](a.png)\n```",
            "    ![缩进](a.png)",
            "$![公式](a.png)$",
            "$$\n\n![公式](a.png)\n\n$$",
            "[链接](a.png)",
            "<!-- <img src='a.png'> -->",
            "<script><img src='a.png'></script>",
            "文字 <textarea>![示例](a.png)</textarea>",
            "<title>\n\n![示例](a.png)\n\n</title>",
            "<img alt='src=a.png' data-src='a.png'>",
            "<img src=''>",
            "![图]() ![](<>) ![](无效 空格.png)",
            "[图]: ./ignored.png",
        ].join("\n\n")
        expect(findImageReferences(markdown)).toEqual([])
    })

    it("大段 base64 前后的图片及混合 CRLF, CR, LF 均保留原始坐标", () => {
        const source = "data:image/png;base64," + "A".repeat(1024 * 1024)
        const markdown = `# 🚀\r\n![首图](a.png)\r\n\r![图](${source} "旧图")\n\r\n![尾图](b.png)\r`
        const references = findImageReferences(markdown)
        expect(references.map(({ source }) => source)).toEqual(["a.png", source, "b.png"])
        for (const ref of references) expect(markdown.slice(ref.start, ref.end)).toBe(ref.source)
        expect(replaceImageReferences(markdown, new Map([[source, "local.png"]]), references)).toBe(markdown.replace(source, "local.png"))
    })

    it("HTML 属性内部的 CRLF 也计入源地址长度, 不影响下一张图片", () => {
        const source = "data:image/png;base64,AA+/\r\nAw=="
        const markdown = `<img src="${source}">\r\n\r\n![图](b.png)`
        const references = findImageReferences(markdown)
        expect(references.map(({ source }) => source)).toEqual([source, "b.png"])
        expect(replaceImageReferences(markdown, new Map([[source, "local.png"]]), references)).toBe(markdown.replace(source, "local.png"))
    })
})
