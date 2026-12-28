/**
 * FilePath    : blog-client\src\api\request\retryPolicy.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2026 by jiaopengzi, All Rights Reserved.
 * Description : 仅允许已确认的只读请求在网络中断时重试
 */

import { routerGroup } from "./routerGroup"

// API 使用 POST 传递复杂查询参数. 未登记的新操作默认不重试, 尤其是会补记交易的查单.
const readOnlyPosts = new Set([
    "/account-key/get-paginate-admin",
    "/account-key/get-product",
    "/account-key/item/get-paginate-admin",
    "/billing-center/transaction-flow-list",
    "/comment/view-by-admin",
    "/comment/view-by-post-id",
    "/comment/view-own",
    "/coupon/check-code",
    "/coupon/check-code-excluding-id",
    "/coupon/view",
    "/dashboard/post-visit-top",
    "/dashboard/trend",
    "/helper/streams-status",
    "/link/check-url",
    "/link/check-url-excluding-id",
    "/link/view",
    "/link/view-admin",
    "/login-log/view",
    "/membership/check-role",
    "/membership/check-role-excluding-id",
    "/membership/user-view",
    "/membership/view",
    "/notification/view",
    "/order/get-by-id",
    "/order/get-by-id-admin",
    "/order/get-paginate",
    "/order/get-paginate-admin",
    "/permission/has-permission",
    "/permission/quota",
    "/post-category/check-category-name",
    "/post-category/check-category-name-excluding-id",
    "/post-category/check-category-slug",
    "/post-category/check-category-slug-excluding-id",
    "/post-category/view",
    "/post-tag/check-tag-name",
    "/post-tag/check-tag-name-excluding-id",
    "/post-tag/check-tag-slug",
    "/post-tag/check-tag-slug-excluding-id",
    "/post-tag/view",
    "/post/check-post-slug",
    "/post/check-post-slug-excluding-id",
    "/post/interaction-status",
    "/post/page-id",
    "/post/post-id",
    "/post/prev-next",
    "/post/topic-nav",
    "/post/view",
    "/post/view-by-admin",
    "/post/view-by-category",
    "/post/view-by-date",
    "/post/view-by-id",
    "/post/view-by-id-admin",
    "/post/view-by-id-without-content",
    "/post/view-by-tag",
    "/post/view-own",
    "/role/get-permission-role",
    "/upload/avatar/get-upload-file-url",
    "/upload/editor/get-upload-file-url",
    "/upload/get-upload-file-url",
    "/upload/view",
    "/user/check-email",
    "/user/check-email-excluding-user-id",
    "/user/check-username",
    "/user/check-username-excluding-user-id",
    "/user/get-disable-expires-at-seconds",
    "/user/info-by-user-id",
    "/user/public-info-by-username",
    "/user/view",
    "/video/get-user-post-video-progress",
    "/video/get-user-video-progress",
    "/video/is-free",
])

// 社交回调、解绑、刷新和登出虽用 GET, 但会改变身份或会话.
const mutatingGets = new Set(["/social/bind/callback", "/social/login/callback", "/social/unbind", "/user/access-token-refresh-web", "/user/logout"])

/**
 * 区分 ofetch 内置的 GET 重试和调用层无响应重试.
 * @param url - 请求的原始地址, 仅显式匹配本站 API.
 * @param method - 大写方法.
 * @returns default 沿用 ofetch, network 仅在浏览器无响应时补一次, never 禁用重试.
 */
export function getRetryPolicy(url: string, method: string) {
    const path = url.startsWith(routerGroup + "/") ? url.slice(routerGroup.length).split(/[?#]/)[0]! : ""
    if (method === "GET") return mutatingGets.has(path) ? "never" : "default"
    return method === "POST" && readOnlyPosts.has(path) ? "network" : "never"
}
