/**
 * FilePath    : blog-client\src\components\common\post-detail\components\comment-list\hooks.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2025 by jiaopengzi, All Rights Reserved.
 * Description : 评论列表及同一页的提及候选项
 */

import type { Completion } from "@codemirror/autocomplete"
import { type Reactive, reactive, ref } from "vue"

import { CommentPinnedCode, type CommentRes } from "@/api/comment/common"
import { viewByPostIDAPI, type ViewCommentRequest } from "@/api/comment/viewByPostID"
import { isValidPostId } from "@/api/post/common"
import { getEmptyPagination, type Pagination, ResponseCode } from "@/api/response"
import { usePaginationNoRouter } from "@/components/hooks/usePagination"

/**
 * @description: 将评论列表转换为 @ 提及候选项, 并按用户名去重.
 * @param comments 评论数据列表.
 * @return 提及候选项列表.
 */
const updateMentions = (comments: CommentRes[]): Completion[] => {
    const mentions: Completion[] = []
    const map = new Map<string, string>()

    comments.forEach((comment) => {
        if (comment.user_info) {
            const { user_name, user_display_name } = comment.user_info
            if (!map.has(user_name)) {
                map.set(user_name, user_display_name)
                mentions.push({
                    label: `@${user_display_name}`,
                    apply: `[@${user_display_name}](${window.location.origin}/user/${user_name}) `,
                })
            }
        }
    })

    return mentions
}

/** 按文章和分页快照更新评论与提及候选项, 旧请求不影响当前页面. */
export function useCommentList(req: Reactive<ViewCommentRequest>) {
    const isShowLoading = ref<boolean>(false)

    const pagination = reactive<Pagination<CommentRes>>(getEmptyPagination<CommentRes>())

    const mentions = ref<Completion[]>([])
    async function getPaginate(snapshot: ViewCommentRequest, isCurrent: () => boolean): Promise<Pagination<CommentRes>> {
        // bugfix 260918-02: 文章 ID 未就绪时不发评论分页请求
        // (自定义页水合期 statusStore.postId 晚于组件挂载赋值, 空值请求被后端 required 拒绝);
        // ID 就绪后 postId watch 会重新触发本函数正常拉取
        if (!isValidPostId(snapshot.post_id)) {
            isShowLoading.value = false
            mentions.value = updateMentions([])
            return getEmptyPagination<CommentRes>()
        }

        isShowLoading.value = true
        try {
            const res = await viewByPostIDAPI(snapshot)
            const page = res.data.code === ResponseCode.CommentViewSuccess ? res.data.data : getEmptyPagination<CommentRes>()
            if (isCurrent()) mentions.value = updateMentions(page.records)
            return page
        } finally {
            if (isCurrent()) isShowLoading.value = false
        }
    }

    // 分页 hooks
    const { updateCurrentPage, updatePageSize, updatePaginate } = usePaginationNoRouter(pagination, getPaginate, req)

    const handleDelete = async (_commentID: string): Promise<void> => {
        await updatePaginate()
    }

    const handlePinned = async (_commentID: string, _isPinned: CommentPinnedCode): Promise<void> => {
        await updatePaginate()
    }

    return {
        req, // 请求参数
        pagination, // 分页数据
        updateCurrentPage, // 更新当前页
        updatePageSize, // 更新每页显示条数
        updatePaginate, // 更新分页
        mentions, // @ 提及数据
        isShowLoading, // 是否显示加载动画
        handleDelete, // 删除评论
        handlePinned, // 处理置顶
    }
}
