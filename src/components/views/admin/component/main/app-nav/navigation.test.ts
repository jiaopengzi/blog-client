/**
 * FilePath    : blog-client\src\components\views\admin\component\main\app-nav\navigation.test.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2026 by jiaopengzi, All Rights Reserved.
 * Description : 导航拖拽重排和父级索引边界回归
 */

import { expect, it } from "vitest"

import type { NavItemProps } from "./nav-item/types"
import { getNavigationError, reindexNavigation } from "./navigation"

function item(index: string, parentIndex?: string): NavItemProps {
    return { index, parentIndex, text: index, icon: {}, is_enabled: true }
}

it("拖拽后同步改写多级父索引, 保留禁用项和零索引的引用", () => {
    const items = [item("3", "1"), item("0"), item("1", "0"), { ...item("7", "3"), is_enabled: false }]
    expect(getNavigationError(items)).toBe("")
    reindexNavigation(items)
    expect(items.map(({ index, parentIndex }) => [index, parentIndex])).toEqual([
        ["1", "3"],
        ["2", undefined],
        ["3", "2"],
        ["4", "1"],
    ])
    expect(getNavigationError(items)).toBe("")
})

it.each([
    { items: [item("1"), item("1")], error: "重复" },
    { items: [item("1", "2")], error: "不存在" },
    { items: [item("1", "1")], error: "循环" },
    { items: [item("1", "2"), item("2", "3"), item("3", "2")], error: "循环" },
])("拦截父链错误 $error", ({ items, error }) => {
    expect(getNavigationError(items)).toContain(error)
})
