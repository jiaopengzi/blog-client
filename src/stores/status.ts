/**
 * FilePath    : blog-client\src\stores\status.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2025 by jiaopengzi, All Rights Reserved.
 * Description : 页面显示状态, 文章目录高亮与锚点定位请求
 */

import { acceptHMRUpdate, defineStore } from "pinia"

// 阶段 1 适配: 原项目为目录导入 "@/components/common/post-detail" (barrel),
// 新项目该目录暂只迁移类型文件, 改为直接指向 types (计划坑位 8: 目录导入在 Nuxt dev 下可能解析失败)
import { PostDetailType } from "@/components/common/post-detail/types"

export interface StatusStore {
    isShowPostDetail: boolean // 是否显示文章详情
    postId: string // 文章 ID
    anchorHash: string // 锚点
    anchorRequestId: number // 定位请求序号, 区分连续点击同一锚点
    isShowPostList: boolean // 是否显示文章列表
    isShowHomeCarousel: boolean // 是否显示首页轮播图
    isShowHomeAside: boolean // 是否显示首页侧边栏
    hasDataHomeAside: boolean // 首页侧边栏是否有数据
    isShowSearchList: boolean // 是否显示搜索列表
    disablePagination: boolean // 是否禁用分页功能, 主要是临时禁用, 比如在搜索时, 一段时间后自动解禁

    detailType: PostDetailType // 页面类型
    isShowSearch: boolean // 是否显示搜索框

    isShowToc: boolean // 是否显示目录
    isShowRecommendedRead: boolean // 是否显示推荐文章
    isShowHotPost: boolean // 是否显示热门文章
    isShowPostTag: boolean // 是否显示标签
    isShowMonthArchive: boolean // 是否显示归档

    hasDataToc: boolean // 目录是否有数据
    tocHtml: Array<{ index: number; level: number; text: string; anchor: string }> // 目录数据 (文章详情视图写入, 公用 layout 渲染)
    tocHeadingShowCurrentIndex: number // 目录当前高亮索引
    hasDataRecommendedRead: boolean // 推荐文章是否有数据
    hasDataHotPost: boolean // 热门文章是否有数据
    hasDataPostTag: boolean // 标签是否有数据
    hasDataMonthArchive: boolean // 归档是否有数据

    // 文章详情相关属性
    isShowDetailInteraction: boolean // 是否显示详情交互
    isShowDetailBottomSame: boolean // 是否显示详情底部相同内容
    isShowDetailCategoryTag: boolean // 是否显示详情分类标签
    isShowDetailCopyright: boolean // 是否显示详情版权信息
    isShowDetailPrevNext: boolean // 是否显示详情上一篇下一篇
}

function createStatusStore(): StatusStore {
    return {
        isShowPostDetail: false, // 默认不显示文章详情
        postId: "", // 文章 ID
        anchorHash: "", // 锚点
        anchorRequestId: 0,
        isShowPostList: true, // 默认显示文章列表
        isShowHomeCarousel: true, // 默认显示首页轮播图
        isShowHomeAside: true, // 默认显示首页侧边栏
        hasDataHomeAside: false, // 默认首页侧边栏没有数据
        isShowSearchList: false, // 默认不显示搜索列表
        disablePagination: false, // 默认不禁用分页功能

        detailType: PostDetailType.Post, // 默认页面类型为文章
        isShowSearch: true, // 默认显示搜索框

        isShowToc: true, // 默认显示目录
        isShowRecommendedRead: true, // 默认显示推荐文章
        isShowHotPost: true, // 默认显示热门文章
        isShowPostTag: true, // 默认显示标签
        isShowMonthArchive: true, // 默认显示归档

        hasDataToc: false, // 默认目录没有数据
        tocHtml: [], // 默认目录为空
        tocHeadingShowCurrentIndex: 0, // 默认高亮第一个
        hasDataRecommendedRead: false, // 默认推荐文章没有数据
        hasDataHotPost: false, // 默认热门文章没有数据
        hasDataPostTag: false, // 默认标签没有数据
        hasDataMonthArchive: false, // 默认归档没有数据

        isShowDetailInteraction: true, // 默认显示详情交互
        isShowDetailBottomSame: true, // 默认显示详情底部相同内容
        isShowDetailCategoryTag: true, // 默认显示详情分类标签
        isShowDetailCopyright: true, // 默认显示详情版权信息
        isShowDetailPrevNext: true, // 默认显示详情上一篇下一篇
    }
}

export const useStatusStore = defineStore("status", {
    state: () => createStatusStore(),

    actions: {
        // 重置状态
        async init(): Promise<void> {
            this.$state = createStatusStore()
        },

        // 设置是否显示文章详情
        async setShowPostDetail(status: boolean): Promise<void> {
            this.isShowPostDetail = status
        },

        // 设置文章 ID
        async setPostId(id: string): Promise<void> {
            this.postId = id
        },

        /**
         * setAnchorHash 请求定位文章标题, 同一锚点也允许再次定位.
         * @param hash - 含 # 的目标锚点, 空串只清除状态.
         * @returns 状态已同步写入, 不等待页面滚动结束.
         */
        async setAnchorHash(hash: string): Promise<void> {
            this.anchorHash = hash
            if (hash) this.anchorRequestId++
        },

        // 设置是否显示文章列表
        async setShowPostList(status: boolean): Promise<void> {
            this.isShowPostList = status
        },

        // 设置是否显示首页轮播图
        async setShowHomeCarousel(status: boolean): Promise<void> {
            this.isShowHomeCarousel = status
        },

        // 设置是否显示首页侧边栏
        async setShowHomeAside(status: boolean): Promise<void> {
            this.isShowHomeAside = status
        },

        // 设置首页侧边栏是否有数据
        async setHasDataHomeAside(status: boolean): Promise<void> {
            this.hasDataHomeAside = status
        },

        // 计算首页侧边栏是否有数据
        async calculateHasDataHomeAside(): Promise<void> {
            this.hasDataHomeAside = this.hasDataToc || this.hasDataRecommendedRead || this.hasDataHotPost || this.hasDataPostTag || this.hasDataMonthArchive
        },

        // 设置是否显示搜索列表
        async setShowSearchList(status: boolean): Promise<void> {
            this.isShowSearchList = status
        },

        // 设置是否禁用分页功能
        async setDisablePagination(status: boolean): Promise<void> {
            this.disablePagination = status

            // 禁用分页功能 5 秒后自动解禁
            if (status) {
                setTimeout(() => {
                    this.disablePagination = false
                }, 5000)
            }
        },

        // 设置页面类型
        async setDetailType(type: PostDetailType): Promise<void> {
            this.detailType = type
        },

        // 设置是否显示搜索框
        async setShowSearch(status: boolean): Promise<void> {
            this.isShowSearch = status
        },

        // 设置是否显示目录
        async setShowToc(status: boolean): Promise<void> {
            this.isShowToc = status
        },

        // 设置目录是否有数据
        async setHasDataToc(status: boolean): Promise<void> {
            this.hasDataToc = status
            await this.calculateHasDataHomeAside()
        },

        // 设置是否显示推荐文章
        async setShowRecommendedRead(status: boolean): Promise<void> {
            this.isShowRecommendedRead = status
        },

        // 设置推荐文章是否有数据
        async setHasDataRecommendedRead(status: boolean): Promise<void> {
            this.hasDataRecommendedRead = status
            await this.calculateHasDataHomeAside()
        },

        // 设置是否显示热门文章
        async setShowHotPost(status: boolean): Promise<void> {
            this.isShowHotPost = status
        },

        // 设置热门文章是否有数据
        async setHasDataHotPost(status: boolean): Promise<void> {
            this.hasDataHotPost = status
            await this.calculateHasDataHomeAside()
        },

        // 设置是否显示标签
        async setShowPostTag(status: boolean): Promise<void> {
            this.isShowPostTag = status
        },

        // 设置标签是否有数据
        async setHasDataPostTag(status: boolean): Promise<void> {
            this.hasDataPostTag = status
            await this.calculateHasDataHomeAside()
        },

        // 设置是否显示归档
        async setShowMonthArchive(status: boolean): Promise<void> {
            this.isShowMonthArchive = status
        },

        // 设置归档是否有数据
        async setHasDataMonthArchive(status: boolean): Promise<void> {
            this.hasDataMonthArchive = status
            await this.calculateHasDataHomeAside()
        },

        // 设置文章详情相关属性
        async setShowDetailInteraction(status: boolean): Promise<void> {
            this.isShowDetailInteraction = status
        },

        async setShowDetailBottomSame(status: boolean): Promise<void> {
            this.isShowDetailBottomSame = status
        },

        async setShowDetailCategoryTag(status: boolean): Promise<void> {
            this.isShowDetailCategoryTag = status
        },

        async setShowDetailCopyright(status: boolean): Promise<void> {
            this.isShowDetailCopyright = status
        },

        async setShowDetailPrevNext(status: boolean): Promise<void> {
            this.isShowDetailPrevNext = status
        },

        // 预设状态 主页文章列表
        async setHome(): Promise<void> {
            this.isShowPostDetail = false
            this.postId = ""
            this.isShowPostList = true
            this.isShowHomeCarousel = true
            this.isShowSearchList = false
            this.isShowSearch = true
            this.isShowHomeAside = true
            this.isShowRecommendedRead = true
            this.isShowHotPost = true
            this.isShowPostTag = true
            this.isShowMonthArchive = true

            // 复位详情页目录状态 (修复详情页点面包屑首页后侧栏残留目录组件)
            this.hasDataToc = false
            this.tocHtml = []
            this.tocHeadingShowCurrentIndex = 0
        },

        // 预设状态 文章详情
        async setPostDetail(): Promise<void> {
            this.isShowPostDetail = true
            this.isShowPostList = false
            this.isShowHomeCarousel = false
            this.isShowSearchList = false
            this.isShowSearch = true
            this.isShowHomeAside = true
            this.isShowToc = true
            this.isShowRecommendedRead = true
            this.isShowHotPost = true
            this.isShowPostTag = true
            this.isShowMonthArchive = true
            this.detailType = PostDetailType.Post
            this.isShowDetailInteraction = true
            this.isShowDetailBottomSame = true
            this.isShowDetailCategoryTag = true
            this.isShowDetailCopyright = true
            this.isShowDetailPrevNext = true
        },

        // 预设状态 搜索
        async setSearch(): Promise<void> {
            this.isShowPostDetail = false
            this.postId = ""
            this.isShowPostList = false
            this.isShowHomeCarousel = false
            this.isShowHomeAside = false
            this.isShowSearchList = true
        },

        // 预设状态 自定义page
        async setCustomPage(): Promise<void> {
            this.isShowPostDetail = true
            this.isShowPostList = false
            this.isShowHomeCarousel = false
            this.isShowSearchList = false
            this.detailType = PostDetailType.Page
            this.isShowSearch = true
            // 260917-01-feedback#3: page 页目录由 TocFloating 右侧浮动承载 (post-detail 挂载),
            // 侧栏不再渲染目录卡片, 整体关闭 (与 SPA 基线一致); 推荐/热门/标签/归档等社区属性卡片本就不展示
            this.isShowHomeAside = false
            this.isShowToc = true
            this.isShowRecommendedRead = false
            this.isShowHotPost = false
            this.isShowMonthArchive = false
            this.isShowPostTag = false
            this.isShowDetailInteraction = false
            this.isShowDetailBottomSame = false
            this.isShowDetailCategoryTag = false
            this.isShowDetailCopyright = false
            this.isShowDetailPrevNext = false
        },
    },
})

// 允许开发环境下进行热更新 HMR (Hot Module Replacement)
if (import.meta.hot) {
    import.meta.hot.accept(acceptHMRUpdate(useStatusStore, import.meta.hot))
}
