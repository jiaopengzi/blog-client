/**
 * FilePath    : blog-client\src\components\views\admin\component\main\app-nav\navigation.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2026 by jiaopengzi, All Rights Reserved.
 * Description : 校验导航父子关系并在拖拽排序时同步索引
 */

import type { NavItemProps } from "./nav-item/types"

/**
 * 检查整组导航的索引和父链, 避免保存后菜单无法从顶层访问.
 * @param items - 包括禁用项在内的导航列表.
 * @returns 首个结构错误的提示, 通过时返回空字符串.
 */
export function getNavigationError(items: NavItemProps[]): string {
    const parents = new Map<string, string | undefined>()
    for (const { index, parentIndex } of items) {
        if (parents.has(index)) return `导航索引重复: ${index}`
        parents.set(index, parentIndex)
    }

    const checked = new Set<string>()
    for (const { index } of items) {
        const path = new Set<string>()
        let current: string | undefined = index
        while (current && !checked.has(current)) {
            if (!parents.has(current)) return `导航 ${index} 的父级索引 ${current} 不存在`
            if (path.has(current)) return `导航 ${current} 的父级存在循环引用`
            path.add(current)
            current = parents.get(current)
        }
        for (const key of path) checked.add(key)
    }
    return ""
}

/**
 * 拖拽后按位置重新编号. 先建立完整映射, 避免前后交换时已改写的索引干扰后续查找.
 * @param items - 已通过结构校验且按新顺序排列的导航, 原地更新索引和父级索引.
 * @returns 无返回值.
 */
export function reindexNavigation(items: NavItemProps[]): void {
    const indices = new Map(items.map((item, i) => [item.index, String(i + 1)]))
    for (const [i, item] of items.entries()) {
        item.index = String(i + 1)
        if (item.parentIndex) item.parentIndex = indices.get(item.parentIndex)
    }
}
