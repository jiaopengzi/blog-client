<!--
 * FilePath    : blog-client\src\components\common\video-toc-tree-display\index.vue
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2025 by jiaopengzi, All Rights Reserved.
 * Description : 显示嵌套视频与搜索结果, 支持重选当前集取消切换
-->
<template>
    <div ref="toc" class="video-toc" tabindex="-1" @click.self="emit('close')" @keydown.esc="handleEscape">
        <PlayerPanel class="toc-panel" title="视频目录" @close="emit('close')">
            <template #summary>
                <span class="total" role="status">{{ query ? "找到 " + result.count + " 集" : "共 " + result.count + " 集" }}</span>
            </template>
            <div class="search">
                <svg viewBox="0 0 24 24" aria-hidden="true">
                    <circle cx="10.5" cy="10.5" r="6.8" />
                    <path d="m16 16 5 5" />
                </svg>
                <input ref="search" v-model="keyword" type="search" autocomplete="off" aria-label="搜索视频目录" placeholder="搜索章节、视频标题或集号" />
                <button v-if="keyword" type="button" aria-label="清空搜索" @click="clearSearch">
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 7 10 10M17 7 7 17" /></svg>
                </button>
            </div>

            <div ref="list" class="panel-scroll toc-list">
                <div v-if="!result.count" class="empty">
                    <span>没有找到相关视频</span>
                    <button v-if="query" type="button" @click="clearSearch">查看全部</button>
                </div>
                <template v-for="{ node, depth, count, key } in result.rows" :key="key">
                    <button
                        v-if="node.is_chapter"
                        type="button"
                        class="chapter"
                        :style="{ '--depth': depth }"
                        :aria-expanded="!folded.has(node.id)"
                        @click="toggle(node.id)"
                    >
                        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
                        <span class="name"><HighlightedLabel :text="node.label" /></span>
                        <span class="count">{{ count }} 集</span>
                    </button>
                    <button
                        v-else
                        type="button"
                        class="episode"
                        :style="{ '--depth': Math.max(0, depth - 1) }"
                        :aria-current="isCurrent(node) ? 'true' : undefined"
                        @click="selectVideo(node)"
                    >
                        <component :is="node.video_order === result.episode ? 'mark' : 'span'" class="number">{{
                            String(node.video_order).padStart(2, "0")
                        }}</component>
                        <span class="name"><HighlightedLabel :text="node.label" /></span>
                        <svg v-if="!isPaid && !node.is_free" viewBox="0 0 24 24" class="lock" role="img" aria-label="需解锁">
                            <rect x="5" y="10" width="14" height="11" rx="2.5" />
                            <path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3" />
                        </svg>
                        <EpisodeActiveAnimation v-if="isCurrent(node)" class="current" role="img" aria-label="当前集" />
                    </button>
                </template>
            </div>
        </PlayerPanel>
    </div>
</template>

<script lang="ts" setup>
import { computed, h, onMounted, ref, useTemplateRef, type VNodeChild, watch } from "vue"

import PlayerPanel from "@/components/player/components/panel"

import EpisodeActiveAnimation from "../video-episode/active-animation.vue"
import { indexVideoTree } from "../video-toc-tree-base/catalog"
import type { Tree } from "../video-toc-tree-base/types"

defineOptions({ name: "VideoTocTreeDisplay" })

const {
    treeList = [],
    currentNodeKey,
    isPaid = false,
} = defineProps<{
    treeList?: Tree[]
    currentNodeKey?: string | number
    isPaid?: boolean
}>()

const emit = defineEmits<{
    "video-select": [node: Tree]
    reselect: []
    close: []
}>()

const keyword = ref("")
const normalize = (text: string) => text.normalize("NFKC").toLowerCase()
const query = computed(() => normalize(keyword.value).trim())

// 原文可能含有全角字母或合字. 仅在规范化改变长度时记录每个字形的原文边界.
const originalRanges = (text: string) => {
    const ranges: { start: number; end: number }[] = []
    for (const { segment, index } of new Intl.Segmenter().segment(text)) {
        const range = { start: index, end: index + segment.length }
        for (let i = 0, size = normalize(segment).length; i < size; i++) ranges.push(range)
    }
    return ranges
}

// 与筛选使用相同的字面量匹配. 只生成文本节点和 mark, 用户输入和标题都不作为 HTML 或正则执行.
const HighlightedLabel = ({ text }: { text: string }) => {
    const term = query.value
    if (!term) return text
    const normalized = normalize(text)
    let match = normalized.indexOf(term)
    if (match < 0) return text
    const ranges = normalized.length === text.length ? undefined : originalRanges(text)
    const parts: VNodeChild[] = []
    let cursor = 0
    while (match >= 0) {
        const start = ranges?.[match]?.start ?? match
        const end = ranges?.[match + term.length - 1]?.end ?? match + term.length
        if (cursor < start) parts.push(text.slice(cursor, start))
        if (cursor < end) parts.push(h("mark", text.slice(Math.max(cursor, start), end)))
        cursor = end
        match = normalized.indexOf(term, match + term.length)
    }
    if (cursor < text.length) parts.push(text.slice(cursor))
    return parts
}
const collapsed = ref(new Set<number>())
const searchCollapsed = ref(new Set<number>())
const folded = computed(() => (query.value ? searchCollapsed.value : collapsed.value))
const isCurrent = (node: Tree) => String(node.id) === String(currentNodeKey)
const toggle = (id: number) => {
    if (!folded.value.delete(id)) folded.value.add(id)
}

// 只在视图里筛选, 保留原节点引用和 video_order. 不把搜索结果交回编辑树重编号,
// 否则切集与断点续播的映射会和原合集不一致. 章节命中时保留其全部下级视频.
const catalog = computed(() => indexVideoTree(treeList))
type Row = { node: Tree; depth: number; count: number; key: string }
const result = computed(() => {
    const term = query.value
    const episode = Number(term.match(/^(?:第\s*)?(\d+)\s*集?$/)?.[1])
    const { mapByOrder, chapterPaths, videoOrders } = catalog.value
    const matches = (node: Tree) => normalize(node.label).includes(term)
    const rows: Row[] = []
    const path: Row[] = []
    let count = 0
    for (const order of videoOrders) {
        const node = mapByOrder[order]
        const chapters = chapterPaths[order]
        if (term && order !== episode && !matches(node) && !chapters.some(matches)) continue
        count++

        // 连续集共用章节行. 乱序导入时同一章可能分段出现, 用该段首集区分行, 不改原章节 ID.
        let hidden = false
        path.length = chapters.length
        for (const [depth, chapter] of chapters.entries()) {
            if (path[depth]?.node !== chapter) {
                const row = { node: chapter, depth, count: 0, key: chapter.id + "-" + order }
                path[depth] = row
                if (!hidden) rows.push(row)
            }
            path[depth].count++
            if (folded.value.has(chapter.id)) hidden = true
        }
        if (!hidden) rows.push({ node, depth: chapters.length, count: 1, key: String(order) })
    }
    return { rows, count, episode }
})

const toc = useTemplateRef("toc")
const search = useTemplateRef("search")
const list = useTemplateRef("list")
const clearSearch = () => {
    keyword.value = ""
    search.value?.focus({ preventScroll: true })
}
const handleEscape = (event: KeyboardEvent) => {
    if (event.isComposing) return
    event.preventDefault()
    event.stopPropagation()
    if (keyword.value) clearSearch()
    else emit("close")
}
const selectVideo = (node: Tree) => {
    if (isCurrent(node)) {
        emit("reselect")
        emit("close")
    } else emit("video-select", node)
}

const locateCurrent = () => {
    const body = list.value
    if (!body) return
    // 仅滚动目录内部, 防止 scrollIntoView 带动文章页或全屏容器.
    body.scrollTop = 0
    // 极窄屏的可视区可能只够显示章节名, 搜索时优先让第一条匹配的视频进入视野.
    if (query.value && !window.matchMedia?.("(width < 320px)").matches) return
    const current = body.querySelector<HTMLElement>(query.value ? ".episode" : '[aria-current="true"]')
    if (!current) return
    const offset = current.getBoundingClientRect().top - body.getBoundingClientRect().top
    if (offset + current.offsetHeight > body.clientHeight + 1) body.scrollTop = offset - (body.clientHeight - current.offsetHeight) / 2
}
onMounted(() => {
    locateCurrent()
    // 触屏点开目录时避免立即弹出软键盘.
    const target = window.matchMedia?.("(pointer: fine)").matches ? search.value : toc.value
    target?.focus({ preventScroll: true })
})
watch(query, () => searchCollapsed.value.clear())
watch([query, () => currentNodeKey], locateCurrent, { flush: "post" })
</script>

<style scoped lang="scss">
.video-toc {
    position: absolute;
    inset: 0;
    z-index: 5;
    outline: none;
    background: linear-gradient(to left, #0003, transparent 75%);
}
.toc-panel {
    position: absolute;
    right: var(--player-gutter);
    bottom: var(--controls-height);
    width: min(var(--player-panel-width), 100% - 2 * var(--player-gutter));
    height: min(600px, 100% - var(--controls-height) - var(--panel-inset));
    svg {
        width: 18px;
        height: 18px;
        flex: none;
        fill: none;
        stroke: currentColor;
        stroke-linecap: round;
        stroke-linejoin: round;
        stroke-width: 1.8;
    }
}
.total,
.count {
    font-size: 12px;
    font-weight: 400;
    color: var(--panel-muted);
    white-space: nowrap;
}
.search {
    display: flex;
    flex: none;
    align-items: center;
    margin: 12px var(--panel-pad) 6px;
    padding-left: 10px;
    gap: 8px;
    height: 36px;
    color: var(--panel-muted);
    border-radius: var(--player-radius);
    background: #ffffff12;
    border: 1px solid var(--player-border);
    &:focus-within {
        border-color: var(--panel-selected);
    }
    input {
        flex: 1;
        min-width: 0;
        padding: 0;
        margin: 0;
        border: 0;
        outline: none;
        background: none;
        color: white;
        height: 100%;
        font: inherit;
        font-size: 13px;
        user-select: text;
        &::-webkit-search-cancel-button {
            display: none;
        }
        &::placeholder {
            color: #b0b6c4;
        }
    }
    button {
        display: grid;
        place-items: center;
        width: 34px;
        height: 100%;
        border-radius: inherit;
        &:hover {
            color: white;
        }
    }
}
.toc-list {
    flex: 1;
    padding: 0 8px 8px;
    .chapter,
    .episode {
        display: flex;
        align-items: center;
        width: 100%;
        min-height: 41px;
        text-align: left;
        gap: 10px;
        border-radius: var(--player-radius);
        padding: 9px 10px 9px calc(10px + min(var(--depth), 4) * 12px);
        &:hover {
            background: #ffffff10;
        }
    }
    .chapter {
        font-weight: 600;
        svg {
            width: 16px;
            transition: transform 0.15s;
        }
        &[aria-expanded="false"] svg {
            transform: rotate(-90deg);
        }
    }
    .episode {
        color: #d2d7e2;
        &[aria-current="true"] {
            background: var(--player-highlight);
            color: var(--panel-selected);
            font-weight: 600;
        }
    }
    .number {
        min-width: 16px;
        font:
            500 12px/1.5 "JBMonoWOFF2",
            monospace;
        color: var(--panel-muted);
    }
    [aria-current="true"] .number {
        color: inherit;
    }
    .name {
        flex: 1;
        min-width: 0;
        overflow-wrap: anywhere;
    }
    .lock {
        width: 15px;
        color: var(--panel-muted);
    }
    .current {
        flex: none;
        // 保留原 18px 图标占位, 避免长标题换行变化.
        margin-inline: 3px;
    }
}
// 正文和编辑预览为 mark 设置了 ID 级样式. 仅目录内用播放器主色, 避免额外内边距改变标题换行.
:is(#preview, #preview-copy, .video-toc) .toc-list :deep(mark) {
    background: var(--panel-selected);
    color: #161a23;
    padding: 0;
    border-radius: var(--player-radius);
    box-shadow: 0 0 0 1px var(--panel-selected);
}
.empty {
    min-height: 100%;
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    align-content: center;
    gap: 8px;
    font-size: 13px;
    color: var(--panel-muted);
    button {
        color: var(--panel-selected);
        text-decoration: underline;
        text-underline-offset: 3px;
    }
}
@container (height < 350px) {
    .toc-panel {
        height: calc(100% - 2 * var(--panel-inset));
        bottom: var(--panel-inset);
        right: var(--panel-inset);
        width: min(var(--player-panel-width), 100% - 2 * var(--panel-inset));
    }
    .search {
        margin-block: 6px 4px;
        height: 32px;
    }
    .toc-list .chapter,
    .toc-list .episode {
        min-height: 36px;
        padding-block: 6px;
        font-size: 13px;
    }
}
@container (height < 185px) {
    .search {
        margin-block: 4px 2px;
        height: 30px;
    }
}
// 付费卡片会进一步压缩播放器, 搜索框和关闭按钮共用一行, 为结果留出空间.
@media (width < 320px) {
    @container (height < 160px) {
        .toc-panel :deep(.panel-heading) {
            position: absolute;
            top: 2px;
            right: 2px;
            margin: 0;
            border: 0;
            .panel-close {
                margin: 0;
            }
        }
        .toc-panel :deep(.panel-title),
        .total {
            display: none;
        }
        .search {
            margin: 4px 38px 2px 4px;
            padding-left: 6px;
            gap: 4px;
            &:has(button) > svg {
                display: none;
            }
        }
        .toc-list {
            padding: 0 4px 4px;
            .chapter,
            .episode {
                gap: 4px;
                padding: 4px 4px 4px calc(4px + min(var(--depth), 2) * 6px);
                min-height: 32px;
            }
        }
    }
}
</style>
