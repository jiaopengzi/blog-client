/**
 * FilePath    : blog-client\src\components\editor\components\file-transfer\import-images.test.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2026 by jiaopengzi, All Rights Reserved.
 * Description : Markdown 配图导入与补授权的路径防护, 缺图保留, 文件去重, 上传及本地入库边界.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { ImageUploadHandler } from "@/pkg/codemirror/options"
import { MAX_LOCAL_IMAGE_COUNT, MAX_LOCAL_IMAGE_SINGLE_BYTES, MAX_LOCAL_IMAGE_TOTAL_BYTES, storeImportedImages } from "@/utils/mdLocalImage"

import { importMarkdownImages } from "./import-images"

vi.mock("@/utils/mdLocalImage", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/utils/mdLocalImage")>()),
    storeImportedImages: vi.fn(),
}))

const store = vi.mocked(storeImportedImages)
const upload = vi.fn<NonNullable<ImageUploadHandler>>()
const decode = vi.fn<() => Promise<void>>()
const url = "https://example.org/media/1.png?signature=A%2FB"
const inline = "data:image/jpeg;charset=utf-8;base64,AP8q"
const isCurrent = () => true

function selectedFile(name: string, content = "image", type = "image/png"): File {
    return new File([content], name, { type, lastModified: 12345 })
}

/** 无子目录的用例直接在文档所在目录放置测试图片. */
function rootImages(...files: File[]) {
    return async () => new Map(files.map((file) => [file.name, file]))
}

function importPost(markdown: string, files: File[]) {
    return importMarkdownImages(markdown, upload, isCurrent, rootImages(...files))
}

beforeEach(() => {
    store.mockReset()
    upload.mockReset().mockResolvedValue(url)
    decode.mockReset().mockResolvedValue(undefined)
    // jsdom 不提供图像解码器, 模拟解码结果, 其余文件读写与 Base64 转换使用真实字节.
    vi.stubGlobal(
        "Image",
        class {
            decode = decode
        },
    )
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:preview")
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {})
})

afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
})

describe("单选 Markdown 后按需读取配图", () => {
    it("对实体, 转义, 查询参数及引用定义归一去重, 不混用不同子目录下的同名图片", async () => {
        const first = selectedFile("图 &(1).png", "first")
        const second = selectedFile("图 &(1).png", "second")
        const loadImages = vi.fn().mockResolvedValue(
            new Map([
                ["b/图 &(1).png", second],
                ["a/图 &(1).png", first],
            ]),
        )
        const source = [
            "![一](./a/图%20&amp;\\(1\\).png?size=1)",
            '文字 <img src="a/图 &amp;(1).png#view">',
            "![二][cover]",
            "",
            "[cover]: <tmp/../b\\图 &(1).png>",
        ].join("\r\n")
        upload.mockResolvedValueOnce("/one.png").mockResolvedValueOnce("/two.png")
        const result = await importMarkdownImages(source, upload, isCurrent, loadImages)
        expect(loadImages).toHaveBeenCalledExactlyOnceWith(["a/图 &(1).png", "b/图 &(1).png"])
        expect(await Promise.all(upload.mock.calls.map(([file]) => file.text()))).toEqual(["first", "second"])
        expect(result).toBe(["![一](/one.png)", '文字 <img src="/one.png">', "![二][cover]", "", "[cover]: </two.png>"].join("\r\n"))
    })

    it("本地一次读取所有配图, 保留路径和引用顺序, 重复 Base64 仅解码一次", async () => {
        const loadImages = vi.fn().mockResolvedValue(
            new Map([
                ["images/1.png", selectedFile("1.png")],
                ["images/2.png", selectedFile("2.png")],
            ]),
        )
        const atob = vi.spyOn(globalThis, "atob")
        store.mockResolvedValue(["md-img:1", "md-img:2", "md-img:3"])
        const source = `![](images/1.png) ![](${inline}) ![](images/2.png) <img src="  ${inline} ">`
        expect(await importMarkdownImages(source, undefined, isCurrent, loadImages)).toBe('![](md-img:1) ![](md-img:2) ![](md-img:3) <img src="md-img:2">')
        expect(loadImages).toHaveBeenCalledExactlyOnceWith(["images/1.png", "images/2.png"])
        expect(atob).toHaveBeenCalledOnce()
        expect(store.mock.calls[0][2]).toEqual(["images/1.png", undefined, "images/2.png"])
    })

    it("无本地配图时不请求目录权限, 内嵌图仍可独立导入", async () => {
        const loadImages = vi.fn()
        const source = `![](${url}) ![](/media/a.png) ![](//cdn.example.org/a.png) [链接](b.png) \`![](c.png)\``
        expect(await importMarkdownImages(source, upload, isCurrent, loadImages)).toBe(source)
        expect(await importMarkdownImages(`![](${inline})`, upload, isCurrent, loadImages)).toBe(`![](${url})`)
        expect(loadImages).not.toHaveBeenCalled()
    })

    it.each([
        "../C:/a.png",
        "../%00a.png",
        "C:/images/a.png",
        "file:///images/a.png",
        "%2Foutside/a.png",
        "\\\\share\\a.png",
        "blob:temp",
        "notes.txt",
        "a%00.png",
    ])("拒绝未授权或非图片路径 %s, 不读取任何文件", async (path) => {
        const loadImages = vi.fn()
        await expect(importMarkdownImages(`![](valid.png) ![](${path})`, upload, isCurrent, loadImages)).rejects.toThrow()
        expect(loadImages).not.toHaveBeenCalled()
        expect(upload).not.toHaveBeenCalled()
    })

    it("返回的文件仅同名但目录不符时保留缺图引用, 正常上传首张图片", async () => {
        const first = selectedFile("first.png")
        const loadImages = vi.fn(rootImages(first, selectedFile("a.png")))
        expect(await importMarkdownImages("![](first.png) ![](images/a.png)", upload, isCurrent, loadImages)).toBe(`![](${url}) ![](images/a.png)`)
        expect(loadImages).toHaveBeenCalledExactlyOnceWith(["first.png", "images/a.png"])
        expect(upload).toHaveBeenCalledExactlyOnceWith(first, { source: "drop" })
    })

    it("等待配图期间正文变化时不校验或持久化", async () => {
        let current = true
        const source = "![](images/a.png)"
        const loadImages = async () => {
            current = false
            return new Map([["images/a.png", selectedFile("a.png")]])
        }
        expect(await importMarkdownImages(source, undefined, () => current, loadImages)).toBe(source)
        expect(decode).not.toHaveBeenCalled()
        expect(store).not.toHaveBeenCalled()
    })
})

describe("缺失配图保留原文", () => {
    it.each(["本地", "后台"])("%s 全部缺图时原样保留相对路径, 不解码, 不上传也不空入库", async (mode) => {
        const source = [
            '![二维码](<../部署 教程.png> "保留标题")',
            '文字 <img src="  ../部署%20教程.png?v=1#qr  ">',
            "![图][pic]",
            "",
            "[pic]: ./images\\01.png",
        ].join("\r\n")
        const loadImages = vi.fn(rootImages())
        expect(await importMarkdownImages(source, mode === "后台" ? upload : undefined, isCurrent, loadImages)).toBe(source)
        expect(loadImages).toHaveBeenCalledExactlyOnceWith(["../部署 教程.png", "images/01.png"])
        expect(decode).not.toHaveBeenCalled()
        expect(upload).not.toHaveBeenCalled()
        expect(store).not.toHaveBeenCalled()
    })

    it.each(["本地", "后台"])("%s 跳过缺图, 内嵌图及实际文件按首次出现顺序去重, 不错位替换", async (mode) => {
        const image = selectedFile("01.png")
        const loadImages = vi.fn().mockResolvedValue(
            new Map([
                ["images/01.png", image],
                ["../文章/images/01.png", image],
            ]),
        )
        const missing = '![二维码](../部署教程二维码.png?size=200#qr "扫码")'
        const duplicate = '<img src="../部署教程二维码.png">'
        const source = `${missing} ![](${inline}) ![](images/01.png) ${duplicate} ![](../文章/images/01.png) ![](${inline}) ![](${url})`
        const [embedded, local] = mode === "后台" ? ["/1.jpg", "/2.png"] : ["md-img:1", "md-img:2"]
        if (mode === "后台") upload.mockResolvedValueOnce(embedded).mockResolvedValueOnce(local)
        else store.mockResolvedValue([embedded, local])
        const result = await importMarkdownImages(source, mode === "后台" ? upload : undefined, isCurrent, loadImages)
        expect(result).toBe(`${missing} ![](${embedded}) ![](${local}) ${duplicate} ![](${local}) ![](${embedded}) ![](${url})`)
        expect(loadImages).toHaveBeenCalledExactlyOnceWith(["../部署教程二维码.png", "images/01.png", "../文章/images/01.png"])
        expect(decode).toHaveBeenCalledTimes(2)
        if (mode === "后台") {
            expect(upload.mock.calls.map(([file]) => file.name)).toEqual(["image-1.jpg", "01.png"])
            expect(store).not.toHaveBeenCalled()
        } else {
            expect(store).toHaveBeenCalledOnce()
            expect(store.mock.calls[0][0].map((file) => file.name)).toEqual(["image-1.jpg", "01.png"])
            expect(store.mock.calls[0][2]).toEqual([undefined, "images/01.png"])
            expect(upload).not.toHaveBeenCalled()
        }
    })

    it("缺图不掩盖已读取图片的校验, 上传和存储失败", async () => {
        const source = "![](missing.png) ![](a.png)"
        const loadImages = rootImages(selectedFile("a.png"))
        decode.mockRejectedValueOnce(new Error("corrupt"))
        await expect(importMarkdownImages(source, upload, isCurrent, loadImages)).rejects.toThrow(/无法读取图片.*a\.png/)
        expect(upload).not.toHaveBeenCalled()
        upload.mockRejectedValueOnce(new Error("network"))
        await expect(importMarkdownImages(source, upload, isCurrent, loadImages)).rejects.toThrow(/上传失败.*a\.png/)
        store.mockRejectedValueOnce(new Error("浏览器存储空间不足"))
        await expect(importMarkdownImages(source, undefined, isCurrent, loadImages)).rejects.toThrow("浏览器存储空间不足")
    })
})

describe("补授权后按归一化路径读取配图", () => {
    const existing = "md-img:11111111-1111-1111-1111-111111111111"
    const target = "../部署 教程.png"
    const retryPaths = new Set([target])

    it.each(["/md", "后台"])("%s 只处理目标路径一次, 保留标题及其他图片原文", async (mode) => {
        const file = selectedFile("部署 教程.png")
        const loadImages = vi.fn().mockResolvedValue(new Map([[target, file]]))
        const atob = vi.spyOn(globalThis, "atob")
        const kept = `![](${existing}) ![](${url}) ![](/site.png) ![](${inline}) ![](images/部署%20教程.png)`
        const source = `${kept}\n![图](./../部署%20教程.png?v=1#qr "扫码") <img src="..\\部署 教程.png" title="教程">`
        const replacement = mode === "后台" ? "/media/qr.png" : "md-img:22222222-2222-2222-2222-222222222222"
        if (mode === "后台") upload.mockResolvedValueOnce(replacement)
        else store.mockResolvedValue([replacement])
        const result = await importMarkdownImages(source, mode === "后台" ? upload : undefined, isCurrent, loadImages, undefined, retryPaths)
        expect(result).toBe(`${kept}\n![图](${replacement} "扫码") <img src="${replacement}" title="教程">`)
        expect(loadImages).toHaveBeenCalledExactlyOnceWith([target])
        expect(atob).not.toHaveBeenCalled()
        expect(decode).toHaveBeenCalledOnce()
        if (mode === "后台") {
            expect(upload).toHaveBeenCalledExactlyOnceWith(file, { source: "drop" })
            expect(store).not.toHaveBeenCalled()
        } else {
            expect(store).toHaveBeenCalledExactlyOnceWith([file], isCurrent, [file.name])
            expect(upload).not.toHaveBeenCalled()
        }
    })

    it.each(["/md", "后台"])("%s 目标已删除, 集合为空或授权后仍缺图时不写入", async (mode) => {
        const handler = mode === "后台" ? upload : undefined
        const loadImages = vi.fn(rootImages())
        const beforeWrite = vi.fn()
        const current = `![](${existing}) ![](${inline}) ![](other.png)`
        const source = `${current} ![](<${target}> "扫码")`
        expect(await importMarkdownImages(current, handler, isCurrent, loadImages, beforeWrite, retryPaths)).toBe(current)
        expect(await importMarkdownImages(source, handler, isCurrent, loadImages, beforeWrite, new Set())).toBe(source)
        expect(loadImages).not.toHaveBeenCalled()
        expect(await importMarkdownImages(source, handler, isCurrent, loadImages, beforeWrite, retryPaths)).toBe(source)
        expect(loadImages).toHaveBeenCalledExactlyOnceWith([target])
        expect(beforeWrite).not.toHaveBeenCalled()
        expect(decode).not.toHaveBeenCalled()
        expect(upload).not.toHaveBeenCalled()
        expect(store).not.toHaveBeenCalled()
    })

    it("补授权仍校验集合外路径, 初次导入仍拒绝正文中的本地库引用", async () => {
        const loadImages = vi.fn()
        const source = `![](<${target}>) ![](%2e%2e/unsafe.png)`
        await expect(importMarkdownImages(source, upload, isCurrent, loadImages, undefined, retryPaths)).rejects.toThrow("无法导入")
        await expect(importMarkdownImages(`![](${existing})`, undefined, isCurrent, loadImages)).rejects.toThrow("无法导入")
        expect(loadImages).not.toHaveBeenCalled()
    })
})

describe("相对路径读取前的校验", () => {
    it.each([
        "%2e/a.png",
        "%2e%2e/a.png",
        ".%2E/a.png",
        "%252e%252e/a.png",
        "%2e%252E/a.png",
        "%252e./a.png",
        "images%2Fa.png",
        "images%252fa.png",
        "images%5Ca.png",
        "..%255ca.png",
        "&#46;&#x2e;/a.png",
        "&#X2E;&#X2E;/a.png",
        "images&#47;a.png",
        "images&#x5c;a.png",
        "%43%3a/images/a.png",
        "C:images/a.png",
        "\\\\?\\C:\\images\\a.png",
        "\\\\.\\images\\a.png",
        "..%20/a.png",
        ".. /a.png",
        "a%0D.png",
        "&#9;a.png",
        "folder/%E2%80%AEa.png",
        "CON.png",
        "Lpt1/a.png",
        "NUL/../a.png",
        "aux%20.png",
        "com%C2%B9.png",
    ])("未授权前排除编码跳转或不安全的路径段 %s", async (path) => {
        const loadImages = vi.fn()
        await expect(importMarkdownImages(`![](images/01.png) ![](<${path}>)`, upload, isCurrent, loadImages)).rejects.toThrow(/无法导入|绝对路径/)
        expect(loadImages).not.toHaveBeenCalled()
        expect(upload).not.toHaveBeenCalled()
    })

    it("保留文件名中的百分号和普通编码字符, 字面 %20 不重复解码", async () => {
        const names = ["100%.png", "部署 (1)%.png", "图%20片.png", "a&b.png"]
        const loadImages = vi.fn().mockResolvedValue(new Map(names.map((name) => [name, selectedFile(name)])))
        const source = "![](100%.png) ![](100%25.png) ![](%E9%83%A8%E7%BD%B2%20%281%29%25.png) ![](图%2520片.png) ![](a&#38;b.png)"
        await importMarkdownImages(source, upload, isCurrent, loadImages)
        expect(loadImages).toHaveBeenCalledExactlyOnceWith(names)
        expect(upload).toHaveBeenCalledTimes(4)
    })

    it("网络及站内根路径中的转义保持原样, 不请求本地权限", async () => {
        const source = "![](https://example.org/%2Fa.png) ![](//cdn.example.org/a.png?v=%252F) ![](/img/a%2Fb.png)"
        const loadImages = vi.fn()
        expect(await importMarkdownImages(source, upload, isCurrent, loadImages)).toBe(source)
        expect(loadImages).not.toHaveBeenCalled()
    })
})

describe("文档上级目录配图", () => {
    it("五张部署步骤图与上级目录二维码一起入库, 二维码只保留文件名", async () => {
        const paths = ["images/01.png", "images/02.png", "images/03.png", "images/04.png", "images/05.png", "../部署教程二维码.png"]
        const source = paths.map((path) => `![](${path})`).join("\n")
        const loadImages = vi.fn().mockResolvedValue(new Map(paths.map((path) => [path, selectedFile(path.split("/").at(-1)!)])))
        const urls = paths.map((_, index) => "md-img:" + index)
        store.mockResolvedValue(urls)
        const result = await importMarkdownImages(source, undefined, isCurrent, loadImages)
        expect(loadImages).toHaveBeenCalledExactlyOnceWith(paths)
        expect(store).toHaveBeenCalledOnce()
        expect(store.mock.calls[0][2]).toEqual([...paths.slice(0, 5), "部署教程二维码.png"])
        expect(result).toBe(urls.map((item) => `![](${item})`).join("\n"))
    })

    it("多级回退, 反斜杠及编码路径归一至同一地址, 不抵消连续的上级目录", async () => {
        const path = "../../共享/部署 图.png"
        const source = [
            "![](./assets/../../..//共享/部署%20图.png?v=2)",
            "![](<..\\..\\共享\\部署 图.png>)",
            "![](../../%E5%85%B1%E4%BA%AB/临时/../部署%20图.png)",
        ].join("\n")
        const loadImages = vi.fn().mockResolvedValue(new Map([[path, selectedFile("部署 图.png")]]))
        const result = await importMarkdownImages(source, upload, isCurrent, loadImages)
        expect(loadImages).toHaveBeenCalledExactlyOnceWith([path])
        expect(upload).toHaveBeenCalledOnce()
        expect(result).toBe(`![](${url})\n![](<${url}>)\n![](${url})`)
    })

    it.each(["本地", "后台"])("%s 按读取层返回的 File 合并别名, 同名但不同目录的其他文件仍单独处理", async (mode) => {
        const first = selectedFile("a.png", "相同文件", "application/octet-stream")
        const second = selectedFile("a.png", "不同文件")
        const loadImages = async () =>
            new Map([
                ["../docs/a.png", first],
                ["a.png", first],
                ["../other/a.png", second],
            ])
        const source = "![](../docs/a.png) ![](../other/a.png) ![](a.png)"
        if (mode === "本地") {
            store.mockResolvedValue(["md-img:1", "md-img:2"])
            expect(await importMarkdownImages(source, undefined, isCurrent, loadImages)).toBe("![](md-img:1) ![](md-img:2) ![](md-img:1)")
            expect(store.mock.calls[0][2]).toEqual(["a.png", "a.png"])
            expect(await Promise.all(store.mock.calls[0][0].map((file) => file.text()))).toEqual(["相同文件", "不同文件"])
        } else {
            upload.mockResolvedValueOnce("/1.png").mockResolvedValueOnce("/2.png")
            expect(await importMarkdownImages(source, upload, isCurrent, loadImages)).toBe("![](/1.png) ![](/2.png) ![](/1.png)")
            expect(upload).toHaveBeenCalledTimes(2)
        }
        expect(decode).toHaveBeenCalledTimes(2)
    })

    it("读取层拒绝上级目录授权时透传错误, 不提前上传已能访问的图片", async () => {
        const error = new Error("未授权上级目录")
        const loadImages = vi.fn().mockRejectedValue(error)
        await expect(importMarkdownImages("![](images/01.png) ![](../部署教程二维码.png)", upload, isCurrent, loadImages)).rejects.toBe(error)
        expect(loadImages).toHaveBeenCalledExactlyOnceWith(["images/01.png", "../部署教程二维码.png"])
        expect(decode).not.toHaveBeenCalled()
        expect(upload).not.toHaveBeenCalled()
        expect(store).not.toHaveBeenCalled()
    })
})

describe("后台 Markdown 图片上传", () => {
    it("匹配 HTML 实体, 防止上传地址截断 Markdown", async () => {
        const file = selectedFile("a&b.png")
        upload.mockResolvedValueOnce("/img/name).png")
        expect(await importPost('![](a&amp;b.png) <img src="a&amp;b.png">', [file])).toBe('![](/img/name%29.png) <img src="/img/name%29.png">')
        expect(upload).toHaveBeenCalledOnce()
    })

    it("按拖入文件上传原名与真实字节, 编码路径, Windows 路径, HTML 和引用定义只上传一次", async () => {
        const image = selectedFile("图 (1).PNG", "截图内容", "application/octet-stream")
        const source = [
            '![图](./assets/%E5%9B%BE%20%281%29.PNG?v=1#top "标题")',
            "![图](<assets\\图 (1).PNG>)",
            '文字 <img data-src="ignore.png" src="  assets/图 (1).PNG  ">',
            "![图][pic]",
            "",
            "[pic]: assets/图%20\\(1\\).PNG",
        ].join("\r\n")
        const loadImages = vi.fn().mockResolvedValue(new Map([["assets/图 (1).PNG", image]]))
        expect(await importMarkdownImages(source, upload, isCurrent, loadImages)).toBe(
            [`![图](${url} "标题")`, `![图](<${url}>)`, `文字 <img data-src="ignore.png" src="${url}">`, "![图][pic]", "", `[pic]: ${url}`].join("\r\n"),
        )
        expect(upload).toHaveBeenCalledOnce()
        expect(loadImages).toHaveBeenCalledExactlyOnceWith(["assets/图 (1).PNG"])
        const [file, context] = upload.mock.calls[0]
        expect(context).toEqual({ source: "drop" })
        expect(file).toMatchObject({ name: "图 (1).PNG", type: "image/png", lastModified: image.lastModified })
        expect(await file.text()).toBe("截图内容")
        expect(decode).toHaveBeenCalledOnce()
        expect(URL.revokeObjectURL).toHaveBeenCalledExactlyOnceWith("blob:preview")
        expect(store).not.toHaveBeenCalled()
    })

    it("子目录内回退至文档所在目录时合并重复引用, 严格区分不同大小写的路径", async () => {
        const lower = selectedFile("a.png", "lower")
        const upper = selectedFile("A.png", "upper")
        upload.mockResolvedValueOnce({ imageUrl: "/media/upper.png" }).mockResolvedValueOnce("/media/lower.png")
        expect(await importPost("![](A.png) ![](temp/../a.png) ![](./a.png)", [lower, upper])).toBe(
            "![](/media/upper.png) ![](/media/lower.png) ![](/media/lower.png)",
        )
        expect(await Promise.all(upload.mock.calls.map(([file]) => file.text()))).toEqual(["upper", "lower"])
    })

    it.each(["C:\\资料\\a.png", "file:///C:/资料/a.png", "\\\\server\\share\\a.png"])("绝对路径 %s 不匹配同名图片", async (path) => {
        await expect(importPost(`![](${path})`, [selectedFile("a.png")])).rejects.toThrow("绝对路径")
        expect(upload).not.toHaveBeenCalled()
    })

    it.each(["other.png", "../a.png", "other/a.png", "A.png"])("缺少 %s 时保留原地址, 仅上传同批可用的 a.png", async (path) => {
        const first = selectedFile("a.png")
        expect(await importPost(`![](a.png) ![](${path})`, [first])).toBe(`![](${url}) ![](${path})`)
        expect(upload).toHaveBeenCalledExactlyOnceWith(first, { source: "drop" })
    })

    it.each([
        ["![](%2e%2e%2fa.png)", "无法导入"],
        ["![](a%ZZ.png)", "路径编码无效"],
        ["![](blob:https://example.org/123)", "无法导入"],
    ])("后续图片 %s 的路径非法时, 第一张也不上传", async (image, reason) => {
        await expect(importPost(`![](a.png) ${image}`, [selectedFile("a.png")])).rejects.toThrow(reason)
        expect(upload).not.toHaveBeenCalled()
    })

    it("网络图, 站内图, 普通链接与示例保留原文, 不下载或重复上传", async () => {
        const source = [
            `![图](${url}#pos)`,
            "![图](//cdn.example.org/a.png) ![](/api/image/a.png) ![](#icon)",
            '<img src="  https://example.org/img.png  ">',
            "[文件](missing.png) `![](missing.png)`",
            "```md\n![](missing.png)\n```",
        ].join("\n\n")
        const fetch = vi.spyOn(globalThis, "fetch")
        expect(await importPost(source, [])).toBe(source)
        expect(await importMarkdownImages(source, undefined, isCurrent, rootImages())).toBe(source)
        expect(fetch).not.toHaveBeenCalled()
        expect(decode).not.toHaveBeenCalled()
        expect(upload).not.toHaveBeenCalled()
        expect(store).not.toHaveBeenCalled()
    })

    it("内嵌 JPEG 重复引用只上传一次, 按 MIME 生成文件名并恢复二进制", async () => {
        expect(await importPost(`![](${inline}) ![](${inline})`, [])).toBe(`![](${url}) ![](${url})`)
        expect(upload).toHaveBeenCalledOnce()
        const [image] = upload.mock.calls[0]
        expect(image).toMatchObject({ name: "image-1.jpg", type: "image/jpeg" })
        expect(new Uint8Array(await image.arrayBuffer())).toEqual(new Uint8Array([0, 255, 42]))
    })

    it.each([undefined, "", "local.png", "blob:temp", "https://", "https://example.org/foo bar.png", { cancelled: true, imageUrl: url }, {}])(
        "取消或未返回有效 web 地址 %j 时终止批次",
        async (result) => {
            upload.mockResolvedValueOnce(result)
            await expect(importPost("![](a.png) ![](b.png)", [selectedFile("a.png"), selectedFile("b.png")])).rejects.toThrow(/上传失败.*a\.png/)
            expect(upload).toHaveBeenCalledOnce()
            expect(store).not.toHaveBeenCalled()
        },
    )

    it("第二张上传抛错后不返回部分替换结果, 不再上传第三张", async () => {
        upload.mockResolvedValueOnce(url).mockRejectedValueOnce(new Error("network"))
        await expect(importPost("![](a.png) ![](b.png) ![](c.png)", [selectedFile("a.png"), selectedFile("b.png"), selectedFile("c.png")])).rejects.toThrow(
            /上传失败.*b\.png/,
        )
        expect(upload).toHaveBeenCalledTimes(2)
    })

    it("用户在上传期间编辑正文, 停止后续上传", async () => {
        const source = "![](a.png) ![](b.png)"
        let current = true
        upload.mockImplementationOnce(async () => {
            current = false
            return url
        })
        expect(await importMarkdownImages(source, upload, () => current, rootImages(selectedFile("a.png"), selectedFile("b.png")))).toBe(source)
        expect(upload).toHaveBeenCalledOnce()
    })
})

describe("图片格式与容量校验", () => {
    it.each([
        ["a.txt", "image/png", "image", "不支持"],
        ["a.png", "text/html", "image", "不支持"],
        ["a.png", "image/png", "", "图片为空"],
    ])("拒绝无效文件 %s (%s)", async (name, type, bytes, reason) => {
        await expect(importPost(`![](${name})`, [selectedFile(name, bytes, type)])).rejects.toThrow(reason)
        expect(upload).not.toHaveBeenCalled()
    })

    it("第二张图片损坏时释放所有预览 URL, 不开始上传", async () => {
        decode.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("corrupt"))
        await expect(importPost("![](a.png) ![](b.png)", [selectedFile("a.png"), selectedFile("b.png")])).rejects.toThrow(/无法读取图片.*b\.png/)
        expect(URL.revokeObjectURL).toHaveBeenCalledTimes(2)
        expect(upload).not.toHaveBeenCalled()
    })

    it.each([
        ["data:image/png;base64,***", "编码无效"],
        ["data:image/png;base64,", "图片为空"],
        ["data:image/png,abc", "Base64"],
        ["data:text/plain;base64,YQ==", "Base64"],
        ["data:image/unknown;base64,YQ==", "不支持"],
    ])("拒绝不合法的内嵌图片 %s", async (source, reason) => {
        await expect(importMarkdownImages(`![](${source})`, undefined, isCurrent, rootImages())).rejects.toThrow(reason)
        expect(store).not.toHaveBeenCalled()
    })

    it("在 Base64 解码前排除明显过大的图片", async () => {
        const atob = vi.spyOn(globalThis, "atob")
        const source = "A".repeat((Math.ceil(MAX_LOCAL_IMAGE_SINGLE_BYTES / 3) + 1) * 4)
        await expect(importMarkdownImages(`![](data:image/png;base64,${source})`, undefined, isCurrent, rootImages())).rejects.toThrow("5 MB")
        expect(atob).not.toHaveBeenCalled()
        expect(store).not.toHaveBeenCalled()
    })

    it("单图, 总量和数量超限时不进行解码与存储", async () => {
        const image = selectedFile("a.png")
        Object.defineProperty(image, "size", { value: MAX_LOCAL_IMAGE_SINGLE_BYTES + 1, configurable: true })
        await expect(importMarkdownImages("![](a.png)", undefined, isCurrent, rootImages(image))).rejects.toThrow("5 MB")
        Object.defineProperty(image, "size", { value: MAX_LOCAL_IMAGE_TOTAL_BYTES + 1 })
        await expect(importPost("![](a.png)", [image])).rejects.toThrow("100 MB")
        const files = Array.from({ length: MAX_LOCAL_IMAGE_COUNT + 1 }, (_, index) => selectedFile(`${index}.png`))
        await expect(importPost(files.map((file) => `![](${file.name})`).join("\n"), files)).rejects.toThrow("200 张")
        expect(decode).not.toHaveBeenCalled()
        expect(upload).not.toHaveBeenCalled()
        expect(store).not.toHaveBeenCalled()
    })
})

describe("/md 本地图片导入", () => {
    it("按首次出现顺序一次入库, 保留相对路径并为内嵌图留空", async () => {
        const first = selectedFile("a #.png", "图", "")
        const loadImages = async () =>
            new Map([
                ["b.png", selectedFile("b.png")],
                ["图/a #.png", first],
            ])
        const source = `![](./图/a%20%23.png) ![](${inline}) ![](b.png) ![](${inline}) ![](${url})`
        store.mockResolvedValue(["md-img:1", "md-img:2", "md-img:3"])
        expect(await importMarkdownImages(source, undefined, isCurrent, loadImages)).toBe(`![](md-img:1) ![](md-img:2) ![](md-img:3) ![](md-img:2) ![](${url})`)
        expect(store).toHaveBeenCalledOnce()
        const [files, guard, paths] = store.mock.calls[0]
        expect(guard).toBe(isCurrent)
        expect(paths).toEqual(["图/a #.png", undefined, "b.png"])
        expect(files.map((file) => [file.name, file.type])).toEqual([
            ["a #.png", "image/png"],
            ["image-2.jpg", "image/jpeg"],
            ["b.png", "image/png"],
        ])
        expect(new Uint8Array(await files[1].arrayBuffer())).toEqual(new Uint8Array([0, 255, 42]))
    })

    it("IndexedDB 整批失败时向上层报告原因", async () => {
        store.mockRejectedValue(new Error("浏览器存储空间不足"))
        await expect(importMarkdownImages(`![](${inline}) ![](a.png)`, undefined, isCurrent, rootImages(selectedFile("a.png")))).rejects.toThrow("存储空间不足")
        expect(store).toHaveBeenCalledOnce()
    })

    it("解码期间正文变化时不入库", async () => {
        let current = true
        decode.mockImplementationOnce(async () => {
            current = false
        })
        const source = "![](a.png)"
        expect(await importMarkdownImages(source, undefined, () => current, rootImages(selectedFile("a.png")))).toBe(source)
        expect(store).not.toHaveBeenCalled()
    })

    it("禁用图片上传的编辑器不会回退到本地存储", async () => {
        await expect(importMarkdownImages("![](a.png)", null, isCurrent, rootImages(selectedFile("a.png")))).rejects.toThrow("不支持")
        expect(store).not.toHaveBeenCalled()
    })
})
