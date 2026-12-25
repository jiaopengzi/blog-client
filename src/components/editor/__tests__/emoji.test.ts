/**
 * FilePath    : blog-client\src\components\editor\__tests__\emoji.test.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2026 by jiaopengzi, All Rights Reserved.
 * Description : 验证编辑器使用原生表情集并将含肤色的字符完整交给 CodeMirror
 */

import { mount } from "@vue/test-utils"
import { createPinia } from "pinia"
import { expect, it, vi } from "vitest"
import { h, ref } from "vue"

import { IconKeys } from "@/components/common/icons"

import { CommandsKey } from "../command"
import BarEmoji from "../components/toolbar/components/emoji"
import { useToolbar } from "../hooks/useToolbar"
import { EditorStateManager } from "../state"

// 只提供 2.x 的 native 字段, 避免旧版别名 i 掩盖插入失败.
vi.mock("vue3-emoji-picker", () => ({
    default: { emits: ["select"], template: `<button @click="$emit('select', { native: '👍🏽' })" />` },
}))

it("工具栏使用 set 指定原生表情集并插入所选字符", async () => {
    const manager = new EditorStateManager()
    const wrapper = mount(
        {
            setup() {
                const { emojiPickerSelected } = useToolbar(ref(null), ref(null), manager)
                return () => h(BarEmoji, { icon: IconKeys.Emoji, onEmojiPickerSelected: emojiPickerSelected })
            },
        },
        { global: { plugins: [createPinia()], stubs: { ElPopover: { template: "<div><slot /></div>" }, JIcon: true } } },
    )
    const picker = wrapper.get("button")
    expect(picker.attributes("set")).toBe("native")
    expect(picker.attributes()).not.toHaveProperty("native")
    await picker.trigger("click")
    expect(manager.getState().cmCommand).toMatchObject({ commandName: CommandsKey.Emoji, customContent: { content: "👍🏽" } })
    wrapper.unmount()
})
