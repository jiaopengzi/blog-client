/**
 * FilePath    : blog-client\src\utils\mdLocalImage.nuxt.test.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2026 by jiaopengzi, All Rights Reserved.
 * Description : /md 导入图片的 IndexedDB 事务与 blob URL 生命周期测试.
 */

// @vitest-environment nuxt
// @vitest-environment-options {"domEnvironment":"jsdom","mock":{"indexedDb":true,"intersectionObserver":true}}

import { File as NodeFile } from "node:buffer"

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
    applyLocalImageRefs,
    getAllLocalImages,
    getLocalImageBlob,
    getLocalImageRecord,
    MAX_LOCAL_IMAGE_COUNT,
    MAX_LOCAL_IMAGE_SINGLE_BYTES,
    purgeAllLocalImages,
    putLocalImage,
    registerLocalImageUrl,
    resolveLocalImageUrl,
    storeImportedImages,
} from "@/utils/mdLocalImage"

function image(name: string, size = 1): File {
    return new File([new Uint8Array(size)], name, { type: "image/png" })
}

const createUrl = vi.fn((file: File) => `blob:${file.name}`)
const revokeUrl = vi.fn()

beforeEach(() => {
    // Nuxt 的 IndexedDB 模拟库通过 Node 的 structuredClone 复制记录. 使用同一运行时的 File 保留内容和名字.
    vi.stubGlobal("File", NodeFile)
    vi.stubGlobal("URL", Object.assign(class extends URL {}, { createObjectURL: createUrl, revokeObjectURL: revokeUrl }))
})

afterEach(async () => {
    await purgeAllLocalImages()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    vi.clearAllMocks()
})

describe("/md 导入图片事务", () => {
    it("按输入顺序注册图片, 保留原始文件及可选目录, 不改动原图片", async () => {
        const oldId = await putLocalImage(image("old.png"))
        registerLocalImageUrl(oldId, "blob:old")
        const [first, second] = await storeImportedImages([image("a.png", 2), image("b.png", 3)], () => true, ["资源/a.png", undefined])
        expect(applyLocalImageRefs(`<img src="${first}"><img src="${second}">`)).toBe('<img src="blob:a.png"><img src="blob:b.png">')
        const record = await getLocalImageRecord(first.slice("md-img:".length))
        expect(record.relativePath).toBe("资源/a.png")
        expect((record.blob as File).name).toBe("a.png")
        expect(record.blob.size).toBe(2)
        expect((await getLocalImageBlob(second.slice("md-img:".length))).size).toBe(3)
        expect((await getLocalImageRecord(oldId)).relativePath).toBeUndefined()
        expect(resolveLocalImageUrl(oldId)).toBe("blob:old")
        expect(await getAllLocalImages()).toHaveLength(3)
        expect(revokeUrl).not.toHaveBeenCalled()
    })

    it("第二张图片超限时整批拒绝", async () => {
        await expect(storeImportedImages([image("a.png"), image("b.png", MAX_LOCAL_IMAGE_SINGLE_BYTES + 1)], () => true)).rejects.toThrow("单张图片不能超过")
        expect(await getAllLocalImages()).toHaveLength(0)
        expect(createUrl).not.toHaveBeenCalled()
    })

    it("已存图片和本批图片共同计入总量, 达到数量上限时不清理旧稿", async () => {
        const oldId = await putLocalImage(image("old.png"))
        const files = Array.from({ length: MAX_LOCAL_IMAGE_COUNT }, (_, index) => image(`${index}.png`))
        await expect(storeImportedImages(files, () => true)).rejects.toThrow("数量已达上限")
        expect((await getAllLocalImages()).map(({ id }) => id)).toEqual([oldId])
        expect(createUrl).not.toHaveBeenCalled()
    })

    it("创建第二个 URL 时出错, 释放第一个 URL 并回滚", async () => {
        createUrl.mockReturnValueOnce("blob:a.png").mockImplementationOnce(() => {
            throw new DOMException("Quota exceeded", "QuotaExceededError")
        })
        await expect(storeImportedImages([image("a.png"), image("b.png")], () => true)).rejects.toThrow("浏览器存储空间不足")
        expect(await getAllLocalImages()).toHaveLength(0)
        expect(revokeUrl).toHaveBeenCalledExactlyOnceWith("blob:a.png")
    })

    it("IndexedDB 延迟报告的写入错误会回滚整批数据, 新 URL 均被释放", async () => {
        const oldId = await putLocalImage(image("old.png"))
        const newId = crypto.randomUUID()
        vi.spyOn(crypto, "randomUUID")
            .mockReturnValueOnce(newId)
            .mockReturnValueOnce(oldId as ReturnType<Crypto["randomUUID"]>)
        await expect(storeImportedImages([image("a.png"), image("b.png")], () => true)).rejects.toMatchObject({ name: "ConstraintError" })
        expect((await getAllLocalImages()).map(({ id }) => id)).toEqual([oldId])
        expect(resolveLocalImageUrl(newId)).toBeUndefined()
        expect(revokeUrl).toHaveBeenCalledTimes(2)
    })

    it("提交前取消时不写入也不注册", async () => {
        await expect(storeImportedImages([image("a.png")], () => false)).rejects.toThrow("当前内容已发生变化")
        expect(await getAllLocalImages()).toHaveLength(0)
        expect(createUrl).not.toHaveBeenCalled()
    })

    it("写入时正文变化只撤回本次导入, 不影响旧稿", async () => {
        const oldId = await putLocalImage(image("old.png"))
        registerLocalImageUrl(oldId, "blob:old")
        const isCurrent = vi.fn().mockReturnValueOnce(true).mockReturnValue(false)
        await expect(storeImportedImages([image("a.png")], isCurrent)).rejects.toThrow("当前内容已发生变化")
        expect((await getAllLocalImages()).map(({ id }) => id)).toEqual([oldId])
        expect(resolveLocalImageUrl(oldId)).toBe("blob:old")
        expect(revokeUrl).toHaveBeenCalledExactlyOnceWith("blob:a.png")
    })
})
