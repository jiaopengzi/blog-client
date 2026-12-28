<!--
 * FilePath    : blog-client\src\components\layout\aside\post-topic-nav\node.vue
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2026 by jiaopengzi, All Rights Reserved.
 * Description : 专题导航树节点, 分组折叠与当前链高亮, 长标题和深层缩进适配
-->

<template>
    <div class="topic-nav-node" :style="{ '--level': Math.min(level, 4) }">
        <!-- 分组头: 根节点不渲染 (卡片标题行已承担专题根名称, D5), 子级带序号; 点击折叠/展开; 当前文章链上递归 active -->
        <button
            v-if="level > 0"
            class="topic-nav-group-head"
            :class="{ 'is-active': isOnCurrentChain }"
            type="button"
            :aria-expanded="isExpanded"
            @click="toggle"
        >
            <ArrowRight class="topic-nav-group-arrow" :class="{ 'is-expanded': isExpanded }" aria-hidden="true" />
            <span class="topic-nav-group-index">{{ index + 1 }}.</span>
            <span class="topic-nav-group-name" :title="category.name">{{ category.name.trim() || "未命名分组" }}</span>
        </button>

        <!-- 分组直属文章 (可见口径, 时间正序或字母序由父层计算传入的已排序树决定); 根常显, 其余分组仅展开时渲染 -->
        <!-- 当前文章渲染为非链接条目 (第3轮反馈#3): 当前位置不是导航目标, 且 NuxtLink 指向自身会在水合后
             经可见性预取反复请求自身 _payload.json (同文章多分组时出现多个相同请求) -->
        <!-- 文章条目禁用 NuxtLink 预取 (第4轮反馈#1/#2): 同文章多分组 = 多个链接实例, 手风琴展开/折叠会重建
             实例, 每个实例可见即各自预取目标 _payload.json 造成重复请求; 切换文章后原条目恢复链接又会预取
             刚离开的页面 (payload 已在内存); 点击切换本身经 payloadExtraction:"client" 在路由 beforeResolve
             精确拉取目标页 payload 一次, 不依赖预取加速 -->
        <div v-if="(level === 0 || isExpanded) && category.posts?.length" class="topic-nav-posts">
            <template v-for="(post, postIndex) in category.posts" :key="`${category.id}-${post.id}`">
                <span v-if="post.id === currentPostId" class="topic-nav-post is-current" :data-number="formatNumber(postIndex)" aria-current="page">
                    <span class="topic-nav-label" :title="post.post_title">{{ post.post_title.trim() || "未命名文章" }}</span>
                </span>
                <NuxtLink v-else class="topic-nav-post" :data-number="formatNumber(postIndex)" :to="`/p/${post.id}`" :prefetch="false">
                    <span class="topic-nav-label" :title="post.post_title">{{ post.post_title.trim() || "未命名文章" }}</span>
                </NuxtLink>
            </template>
        </div>

        <!-- 子分类递归; 根常显, 其余分组仅展开时渲染 -->
        <template v-if="level === 0 || isExpanded">
            <PostTopicNavNode
                v-for="(child, childIndex) in category.children ?? []"
                :key="child.id"
                :category="child"
                :level="level + 1"
                :index="childIndex"
                :current-post-id="currentPostId"
                :current-chain-ids="currentChainIds"
                :parent-key="level === 0 ? TOPIC_NAV_ROOT_PARENT : category.id"
            />
        </template>
    </div>
</template>

<script setup lang="ts">
import { ArrowRight } from "@element-plus/icons-vue"
import { computed, inject } from "vue"

import type { PostTopicNavCategory } from "@/api/post/topicNav"

import PostTopicNavNode from "./node.vue"
import { TOPIC_NAV_EXPAND_KEY, TOPIC_NAV_ROOT_PARENT } from "./types"

defineOptions({ name: "PostTopicNavNode" })

// props
const {
    category,
    level = 0,
    index = 0,
    currentPostId = "",
    currentChainIds,
    parentKey = TOPIC_NAV_ROOT_PARENT,
} = defineProps<{
    category: PostTopicNavCategory // 当前分类节点 (含直属文章与子分类)
    level?: number // 层级 (0 为根, 根不渲染分组头)
    index?: number // 同级序号 (从 0 起, 用于分组序号展示)
    currentPostId?: string // 当前文章 ID, 匹配条目高亮
    currentChainIds?: ReadonlySet<string> // 当前文章所在分组链 id 集合 (index.vue 计算), 链上分组头递归 active
    parentKey?: string // 父分组在展开状态表中的 key (根层子分组为 TOPIC_NAV_ROOT_PARENT, 其余为父分组 id)
}>()

// 序号独立于文章原始标题, 切换排序时按当前组的显示顺序更新.
const formatNumber = (postIndex: number) => String(postIndex + 1).padStart(2, "0")

// 手风琴上下文 (index.vue provide): 同父分组下同时仅一个子分组展开
const expandContext = inject(TOPIC_NAV_EXPAND_KEY)

const isExpanded = computed(() => expandContext?.expandedByParent.value[parentKey] === category.id)

const toggle = () => expandContext?.toggleGroup(parentKey, category.id)

// 链路递归高亮 (第2轮反馈#1): 折叠状态下分组头仍标示当前文章所在链
const isOnCurrentChain = computed(() => currentChainIds?.has(category.id) ?? false)
</script>

<style scoped lang="scss">
@use "@/assets/scss/directory" as directory;

// 各层都以根容器为基准缩进, 深层分组不再逐级挤压可读宽度.
.topic-nav-group-head {
    @include directory.row;
    @include directory.interactive;
    display: flex;
    align-items: baseline;
    gap: 5px;
    padding-left: calc(10px + (var(--level) - 1) * 12px);
    font-weight: 600;
    color: var(--jpz-text-color-primary);

    // 同级分组互斥折叠后, 当前文章的上级仍有可辨识的标记.
    &.is-active {
        color: var(--directory-ink);

        .topic-nav-group-arrow {
            color: var(--jpz-color-primary);
        }
    }
}

.topic-nav-group-arrow {
    flex: none;
    width: 12px;
    height: 12px;
    align-self: flex-start;
    margin-top: 5px;
    transition: transform 0.15s ease;

    &.is-expanded {
        transform: rotate(90deg);
    }
}

.topic-nav-group-index {
    flex: none;
}

.topic-nav-group-name,
.topic-nav-label {
    @include directory.label;
}

.topic-nav-posts {
    padding-left: calc(var(--level) * 12px);
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
}

.topic-nav-post {
    @include directory.row;
    display: grid;
    grid-template-columns: subgrid;
    grid-column: 1 / -1;
    align-items: baseline;
    column-gap: 10px;
    text-decoration: none;

    // 序号列共享宽度, 三位数和多行标题的首字不跳动.
    &::before {
        content: attr(data-number);
        color: var(--directory-text);
        font-variant-numeric: tabular-nums;
        font-size: 12px;
        text-align: right;
    }

    &:not(.is-current) {
        @include directory.interactive;
    }

    &.is-current {
        @include directory.selected;
        position: relative;

        &::before {
            color: inherit;
        }

        &::after {
            content: "";
            position: absolute;
            inset: 7px auto 7px 0;
            width: 3px;
            border-radius: 3px;
            background-color: var(--jpz-color-primary);
        }
    }
}
</style>
