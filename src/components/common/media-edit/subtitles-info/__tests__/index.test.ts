/**
 * FilePath    : blog-client\src\components\common\media-edit\subtitles-info\__tests__\index.test.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2026 by jiaopengzi, All Rights Reserved.
 * Description : SubtitlesInfo 组件测试, 覆盖 WebVTT 和 SRT 导入, 重选及粘贴保存
 */

import ElementPlus from "element-plus"
import { afterEach, describe, expect, it, vi } from "vitest"
import { mount } from "@vue/test-utils"
import { nextTick } from "vue"

import { ResponseCode } from "@/api/response"
import { upsertSubtitlesAPI } from "@/api/video/upsertSubtitles"
import { pollingGetStreamIDsStatus } from "@/utils/getStreamIDsStatus"

import SubtitlesInfo from "../index.vue"

// mock 播放器模块, 避免引入 HLS 等重型依赖
vi.mock("@/components/player", () => ({
    Language: { "zh-CN": "简体中文", "en-US": "English(US)" },
}))

// mock 字幕相关 API, 避免真实网络请求
vi.mock("@/api/video/deleteSubtitles", () => ({ deleteSubtitlesAPI: vi.fn() }))
vi.mock("@/api/video/getSubtitlesByAdmin", () => ({ getSubtitlesByAdminAPI: vi.fn() }))
vi.mock("@/api/video/upsertSubtitles", () => ({ upsertSubtitlesAPI: vi.fn() }))
vi.mock("@/utils/getStreamIDsStatus", () => ({ pollingGetStreamIDsStatus: vi.fn() }))

// mock 消息提示, 便于断言调用
const messageMock = {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
}
vi.mock("@/utils/message", () => ({
    MessageUtil: {
        success: (...args: unknown[]) => messageMock.success(...args),
        error: (...args: unknown[]) => messageMock.error(...args),
        warning: (...args: unknown[]) => messageMock.warning(...args),
    },
}))

const VALID_VTT = `WEBVTT

1
00:00:00.000 --> 00:00:03.000 line:88% position:50% align:center
这是一个字幕示例。
`

// 文件保留 Windows 换行, 期望文本独立列出以检查编号, 时间精度和多行正文.
const VALID_SRT = ["1", "00:00:00,125 --> 00:00:02,500", "第一行", "第二行", "", "2", "00:00:02,500 --> 00:00:04,010", "第三行", ""].join("\r\n")
const CONVERTED_VTT = `WEBVTT

1
00:00:00.125 --> 00:00:02.500
第一行
第二行

2
00:00:02.500 --> 00:00:04.010
第三行
`

const mountComponent = () => {
    return mount(SubtitlesInfo, {
        props: {
            fileId: "1",
            hashId: "hash-1",
            subtitlesList: [],
        },
        global: {
            plugins: [ElementPlus],
        },
    })
}

// 用给定文件触发 input 的 change 事件
const dispatchFileChange = async (input: HTMLInputElement, file: File | null) => {
    Object.defineProperty(input, "files", {
        configurable: true,
        value: file ? [file] : [],
    })
    input.dispatchEvent(new Event("change"))
    await nextTick()
}

describe("SubtitlesInfo 本地字幕文件选择", () => {
    afterEach(() => {
        vi.mocked(upsertSubtitlesAPI).mockReset()
        vi.mocked(pollingGetStreamIDsStatus).mockClear()
        messageMock.success.mockClear()
        messageMock.error.mockClear()
        messageMock.warning.mockClear()
    })

    it("渲染选择文件按钮与隐藏的文件输入框", () => {
        const wrapper = mountComponent()
        const buttons = wrapper.findAll("button")
        expect(buttons.some((btn) => btn.text() === "选择文件")).toBe(true)
        expect(wrapper.find("input.subtitles-file-input").exists()).toBe(true)
    })

    it("选择合法 WebVTT 文件后写入字幕内容", async () => {
        const wrapper = mountComponent()
        const input = wrapper.find("input.subtitles-file-input").element as HTMLInputElement

        const file = new File([VALID_VTT], "demo.vtt", { type: "text/vtt" })
        await dispatchFileChange(input, file)

        // FileReader 读取为异步, 等待其完成
        await vi.waitFor(() => {
            expect(messageMock.success).toHaveBeenCalled()
        })

        const textarea = wrapper.find("textarea").element as HTMLTextAreaElement
        expect(textarea.value).toContain("WEBVTT")
        expect(messageMock.error).not.toHaveBeenCalled()
    })

    it("导入合法字幕后立即触发字幕字段校验 (feat01)", async () => {
        const wrapper = mountComponent()
        const input = wrapper.find("input.subtitles-file-input").element as HTMLInputElement
        const file = new File([VALID_VTT], "demo.vtt", { type: "text/vtt" })
        await dispatchFileChange(input, file)

        await vi.waitFor(() => {
            expect(messageMock.success).toHaveBeenCalled()
        })

        // 导入成功后立即校验字幕字段, 表单项进入校验通过状态, 此前失败校验的红色边框被清除
        await vi.waitFor(() => {
            const textarea = wrapper.find("textarea").element as HTMLTextAreaElement
            const formItem = textarea.closest(".el-form-item")
            expect(formItem?.classList.contains("is-success")).toBe(true)
        })
    })

    it("导入 CRLF 多行 SRT 并可重复选择同一个文件, 导入不自动保存", async () => {
        const wrapper = mountComponent()
        const input = wrapper.get<HTMLInputElement>("input.subtitles-file-input").element
        expect(input.accept.split(",")).toContain(".srt")
        const resetInput = vi.spyOn(input, "value", "set")
        const file = new File([VALID_SRT], "demo.srt", { type: "application/x-subrip" })
        const textarea = wrapper.get("textarea")
        const importFile = async (count: number) => {
            await dispatchFileChange(input, file)
            expect(resetInput).toHaveBeenNthCalledWith(count, "")
            await vi.waitFor(() => {
                expect(messageMock.success).toHaveBeenCalledTimes(count)
                expect(textarea.element.value).toBe(CONVERTED_VTT)
            })
        }
        await importFile(1)
        // 修改表单后再次导入, 避免只断言第一次保留在输入框内的结果.
        await textarea.setValue(VALID_VTT)
        await importFile(2)
        expect(messageMock.error).not.toHaveBeenCalled()
        expect(upsertSubtitlesAPI).not.toHaveBeenCalled()
        resetInput.mockRestore()
        wrapper.unmount()
    })

    it("SRT 后续字幕段时间非法时指出段号, 保留原有编辑内容", async () => {
        const wrapper = mountComponent()
        const input = wrapper.get<HTMLInputElement>("input.subtitles-file-input").element
        const textarea = wrapper.get("textarea")
        await textarea.setValue(VALID_VTT)
        const invalid = VALID_SRT.replace("00:00:04,010", "00:00:02,000")
        await dispatchFileChange(input, new File([invalid], "bad.srt"))
        await vi.waitFor(() => expect(messageMock.error).toHaveBeenCalledWith(expect.stringContaining("第 2 段")))
        expect(textarea.element.value).toBe(VALID_VTT)
        expect(messageMock.success).not.toHaveBeenCalled()
        expect(upsertSubtitlesAPI).not.toHaveBeenCalled()
        wrapper.unmount()
    })

    it("粘贴 SRT 后经原有保存接口提交 WebVTT, 保留语言和后续轮询", async () => {
        const streams = [{ name: "subtitles", id: "test-stream" }]
        vi.mocked(upsertSubtitlesAPI).mockResolvedValueOnce({
            data: { code: ResponseCode.SubtitlesUpsertSuccess, msg: "", data: { msg: "", stream_items: streams } },
            status: 200,
            statusText: "OK",
            headers: {},
            config: {},
        })
        const wrapper = mountComponent()
        wrapper.getComponent({ name: "ElSelect" }).vm.$emit("update:modelValue", "zh-CN")
        const textarea = wrapper.get("textarea")
        await textarea.setValue(VALID_SRT)
        await textarea.trigger("blur")
        expect(textarea.element.value).toBe(VALID_SRT.replaceAll("\r\n", "\n"))
        expect(upsertSubtitlesAPI).not.toHaveBeenCalled()

        await wrapper.get(".btn-submit button.el-button--primary").trigger("click")
        await vi.waitFor(() => expect(wrapper.emitted("update-subtitles")).toEqual([["zh-CN"]]))
        expect(upsertSubtitlesAPI).toHaveBeenCalledExactlyOnceWith({ file_id: "1", language: "zh-CN", label: "简体中文", subtitles: CONVERTED_VTT })
        expect(pollingGetStreamIDsStatus).toHaveBeenCalledExactlyOnceWith(streams)
        expect(messageMock.error).not.toHaveBeenCalled()
        wrapper.unmount()
    })

    it("选择非 .vtt / .webvtt / .srt 扩展名文件时提示且不写入", async () => {
        const wrapper = mountComponent()
        const input = wrapper.find("input.subtitles-file-input").element as HTMLInputElement

        const file = new File([VALID_VTT], "demo.txt", { type: "text/plain" })
        await dispatchFileChange(input, file)

        expect(messageMock.warning).toHaveBeenCalled()
        const textarea = wrapper.find("textarea").element as HTMLTextAreaElement
        expect(textarea.value).toBe("")
    })

    it("选择内容非法的字幕文件时报错且不写入", async () => {
        const wrapper = mountComponent()
        const input = wrapper.find("input.subtitles-file-input").element as HTMLInputElement

        const file = new File(["not a valid vtt content"], "bad.vtt", { type: "text/vtt" })
        await dispatchFileChange(input, file)

        await vi.waitFor(() => {
            expect(messageMock.error).toHaveBeenCalled()
        })

        const textarea = wrapper.find("textarea").element as HTMLTextAreaElement
        expect(textarea.value).toBe("")
    })
})
