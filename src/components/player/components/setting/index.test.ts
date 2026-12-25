/**
 * FilePath    : blog-client\src\components\player\components\setting\index.test.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2026 by jiaopengzi, All Rights Reserved.
 * Description : 播放设置, 合集连播与单集循环互斥以及多语言字幕切换回归
 */

import { mount } from "@vue/test-utils"
import { describe, expect, it } from "vitest"

import { PlaybackRate, PlayLevelLabel, type Subtitles } from "../../types"
import VideoSetting from "./index.vue"

const settings = (panel: "playback" | "subtitles") =>
    mount(VideoSetting, {
        props: {
            panel,
            scale: 1,
            position: "bottom",
            playbackRate: PlaybackRate.NORMAL,
            isLoop: false,
            playLevel: { level: PlayLevelLabel.HD_720P, allLevels: { "720p": 720, "1080p": 1080 } },
            subtitles: {
                selectedSubtitlesLanguage: "zh-CN",
                availableSubtitles: {
                    disabled: { label: "关闭", src: "" },
                    "zh-CN": { label: "简体中文", src: "blob:1" },
                    "en-US": { label: "English", src: "blob:2" },
                },
            } as Subtitles,
        },
    })

describe("播放器设置", () => {
    it("多轨按语言键切换, 不合并同名字幕, 无资源的选项不占位", async () => {
        const wrapper = settings("subtitles")
        const langs = () => wrapper.get('[aria-label="语言"]').findAll('[role="radio"]')
        expect(langs().map((n) => n.text())).toEqual(["关闭", "简体中文", "English"])
        await wrapper.setProps({
            subtitles: {
                selectedSubtitlesLanguage: "en-US",
                availableSubtitles: {
                    ...wrapper.props("subtitles").availableSubtitles,
                    "en-GB": { label: "English", src: "blob:3" },
                    "pt-BR": { label: "Português brasileiro (Brasil)", src: "blob:4" },
                    "es-ES": { label: "Español", src: "" },
                },
            },
        })
        expect(langs()).toHaveLength(5)
        expect(langs()[2].attributes("aria-checked")).toBe("true")
        await langs()[2].trigger("keydown", { key: "ArrowDown" })
        await langs()[3].trigger("click")
        await langs()[0].trigger("click")
        expect(wrapper.emitted("selected-subtitles-language")).toEqual([["pt-BR"], ["en-GB"], ["disabled"]])
        await wrapper.get('[aria-label="字号"]').findAll("button")[2].trigger("click")
        await wrapper.get('[aria-label="位置"]').findAll("button")[1].trigger("click")
        expect(wrapper.emitted("update:scale")).toEqual([[1.25]])
        expect(wrapper.emitted("update:position")).toEqual([["top"]])
        wrapper.unmount()
    })
    it("导入长文件名改用单列, 上下方向键相邻切换", async () => {
        const wrapper = settings("subtitles")
        await wrapper.setProps({
            subtitles: {
                selectedSubtitlesLanguage: "zh-CN",
                availableSubtitles: {
                    ...wrapper.props("subtitles").availableSubtitles,
                    "ja-JP": { label: "Course_2026_Introduction_to_DAX_日语字幕.srt", src: "blob:long" },
                },
            },
        })
        const group = wrapper.get(".single-column")
        await group.get('[aria-checked="true"]').trigger("keydown", { key: "ArrowDown" })
        expect(wrapper.emitted("selected-subtitles-language")).toEqual([["en-US"]])
        wrapper.unmount()
    })
    it("保留所有倍速及清晰度, 单清晰度隐藏, 切换循环并关闭面板", async () => {
        const wrapper = settings("playback")
        expect(wrapper.find('[role="switch"]').exists()).toBe(false)
        expect(
            wrapper
                .get('[aria-label="模式"]')
                .findAll("button")
                .map((button) => button.text()),
        ).toEqual(["播放一次", "单集循环"])
        const rates = wrapper.get('[aria-label="倍速"]').findAll("button")
        expect(rates).toHaveLength(7)
        await rates[5].trigger("click")
        await wrapper.get('[aria-label="清晰度"]').findAll("button")[1].trigger("click")
        await wrapper.get('[aria-label="模式"]').findAll("button")[1].trigger("click")
        expect(wrapper.emitted("get-playback-rate")).toEqual([[1.5]])
        expect(wrapper.emitted("get-play-level")).toEqual([["1080p"]])
        expect(wrapper.emitted("get-is-loop")).toEqual([[true]])
        await wrapper.setProps({ playLevel: { level: PlayLevelLabel.HD_720P, allLevels: { "720p": 720 } } })
        expect(wrapper.find('[aria-label="清晰度"]').exists()).toBe(false)
        await wrapper.get('[aria-label="关闭播放设置"]').trigger("click")
        expect(wrapper.emitted("close")).toHaveLength(1)
        wrapper.unmount()
    })

    it("合集播放设置默认只播放一次, 打开连播和单集循环时互相关闭", async () => {
        const wrapper = settings("playback")
        await wrapper.setProps({ hasEpisodes: true })
        expect(wrapper.find('[aria-label="模式"]').exists()).toBe(false)
        const switches = wrapper.findAll('button[role="switch"]')
        expect(switches.map((button) => button.text())).toEqual(["自动播放下一集", "单集循环"])
        const checked = () => switches.map((button) => button.attributes("aria-checked"))
        expect(checked()).toEqual(["false", "false"])

        await switches[0].trigger("click")
        expect(wrapper.emitted("update:autoNext")).toEqual([[true]])
        expect(wrapper.emitted("get-is-loop")).toBeUndefined()
        expect(checked()).toEqual(["true", "false"])

        await switches[1].trigger("click")
        expect(wrapper.emitted("update:autoNext")).toEqual([[true], [false]])
        expect(wrapper.emitted("get-is-loop")).toEqual([[true]])
        await wrapper.setProps({ isLoop: true })
        expect(checked()).toEqual(["false", "true"])

        await switches[0].trigger("click")
        expect(wrapper.emitted("get-is-loop")).toEqual([[true], [false]])
        expect(wrapper.emitted("update:autoNext")).toEqual([[true], [false], [true]])
        await wrapper.setProps({ isLoop: false })
        expect(checked()).toEqual(["true", "false"])
        await switches[0].trigger("click")
        expect(checked()).toEqual(["false", "false"])
        expect(wrapper.emitted("get-is-loop")).toHaveLength(2)
        wrapper.unmount()
    })

    it("合集字幕面板不显示播放开关, 切换面板和外部更新不会误触发模式切换", async () => {
        const wrapper = settings("subtitles")
        await wrapper.setProps({ hasEpisodes: true, autoNext: true })
        expect(wrapper.find('[role="switch"]').exists()).toBe(false)
        await wrapper.setProps({ panel: "playback" })
        expect(wrapper.get('[role="switch"][aria-checked="true"]').text()).toBe("自动播放下一集")
        await wrapper.setProps({ autoNext: false, isLoop: true })
        expect(wrapper.get('[role="switch"][aria-checked="true"]').text()).toBe("单集循环")
        await wrapper.setProps({ hasEpisodes: false })
        expect(wrapper.find('[role="switch"]').exists()).toBe(false)
        expect(wrapper.get('[aria-label="模式"] [aria-checked="true"]').text()).toBe("单集循环")
        expect(wrapper.emitted("update:autoNext")).toBeUndefined()
        expect(wrapper.emitted("get-is-loop")).toBeUndefined()
        wrapper.unmount()
    })
})
