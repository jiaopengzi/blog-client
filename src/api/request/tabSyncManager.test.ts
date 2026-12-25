/**
 * FilePath    : blog-client\src\api\request\tabSyncManager.test.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2026 by jiaopengzi, All Rights Reserved.
 * Description : 跨标签会话切换、身份恢复与进度请求重放隔离
 */

import { createPinia, setActivePinia } from "pinia"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { flushPromises, mount } from "@vue/test-utils"

import { ResponseCode } from "@/api/response"
import { emptyUserInfo } from "@/api/user/getUserInfo"
import { useDetailLoginRefresh } from "@/composables/useDetailLoginRefresh"
import { useUserStore } from "@/stores/user"

import { request } from "./ofetch"
import { tabSyncManager, TabSyncMessageType } from "./tabSyncManager"

const channel = vi.hoisted(() => {
    const target = new EventTarget()
    const postMessage = vi.fn()
    vi.stubGlobal(
        "BroadcastChannel",
        class {
            addEventListener = target.addEventListener.bind(target)
            postMessage = postMessage
        },
    )
    return { target, postMessage, raw: vi.fn(), refresh: vi.fn(), info: vi.fn() }
})
vi.mock("ofetch", async (original) => ({
    ...(await original<typeof import("ofetch")>()),
    $fetch: {
        create: () => ({
            raw: async (url: string, opts: unknown) =>
                url.endsWith("/user/info") ? { status: 200, headers: new Headers(), _data: (await channel.info()).data } : channel.raw(url, opts),
        }),
    },
}))
vi.mock("@/api/user/accessTokenRefresh", () => ({ accessTokenRefreshAPI: channel.refresh }))
vi.mock("@/stores/init", () => ({ isInitStoresReady: () => true, getInitStoresPromise: vi.fn() }))
vi.mock("@/stores/permissionRole", () => ({
    usePermissionRoleStore: () => ({ getSystemRoles: { roles: [{ role_name: "subscriber", permission_names: [] }] } }),
}))
vi.mock("@/utils/avatar", () => ({ getAvatarUrl: () => "" }))

const first = "9007199254740992"
const second = "9007199254740993"
const token = (id: string, revision = 1) => ["test", btoa(JSON.stringify({ user_id: id, revision })), "mock"].join(".")
const broadcast = (accessToken: string) =>
    channel.target.dispatchEvent(
        new MessageEvent("message", {
            data: { type: accessToken ? TabSyncMessageType.TOKEN_UPDATED : TabSyncMessageType.TOKEN_CLEARED, token: accessToken },
        }),
    )
const info = (id: string) => {
    const data = emptyUserInfo()
    data.user.id = id
    return { data: { code: ResponseCode.UserGetInfoSuccess, data } }
}
const response = (code: ResponseCode) => ({ status: 200, headers: new Headers(), _data: { code } })
const save = () => request({ url: "/api/v1/video/upsert-user-post-video-progress", method: "post", keepalive: true })

describe("02 跨标签账号隔离", () => {
    beforeEach(() => {
        vi.resetAllMocks()
        setActivePinia(createPinia())
        useUserStore().$patch({ isLogin: true, data: info(first).data.data, accessToken: token(first) })
        channel.info.mockResolvedValue(info(second))
    })

    it("退出时同步清除身份和待同步令牌, 之后恢复新账号且不回播", async () => {
        const user = useUserStore()
        const pending = tabSyncManager.requestTokenFromOtherTabs()
        channel.postMessage.mockClear()
        broadcast("")
        expect(user.isLogin).toBe(false)
        expect(user.accessToken).toBe("")
        expect(await pending).toBeNull()
        broadcast(token(second))
        await vi.waitFor(() => expect(user.getUserID).toBe(second))
        expect(user.isLogin).toBe(true)
        expect(channel.postMessage).not.toHaveBeenCalled()
    })

    it("详情换账号复拉权限, 同账号令牌续期不触发刷新", async () => {
        const user = useUserStore()
        const refresh = vi.fn()
        const wrapper = mount({
            setup() {
                void useDetailLoginRefresh(refresh)
                return () => null
            },
        })
        await flushPromises()
        refresh.mockClear()
        broadcast(token(first, 2))
        await flushPromises()
        expect(refresh).not.toHaveBeenCalled()
        broadcast("")
        await flushPromises()
        expect(refresh).toHaveBeenCalledOnce()
        broadcast(token(second))
        await vi.waitFor(() => expect(user.getUserID).toBe(second))
        expect(refresh).toHaveBeenCalledTimes(2)
        wrapper.unmount()
    })

    it("不同账号直接切换时保留编辑状态, 旧资料晚到不得覆盖新账号", async () => {
        const user = useUserStore()
        user.setIsEditing(true)
        const old = Promise.withResolvers<ReturnType<typeof info>>()
        channel.info.mockReturnValueOnce(old.promise)
        const pending = user.getUserInfoByToken(true)
        broadcast(token(second))
        expect(user.isLogin).toBe(false)
        await vi.waitFor(() => expect(user.getUserID).toBe(second))
        old.resolve(info(first))
        await pending
        expect(user.accessToken).toBe(token(second))
        expect(user.getUserID).toBe(second)
        expect(user.isEditing).toBe(true)
    })

    it("同账号轮换不清空身份, 刷新后允许继续重放原进度请求", async () => {
        const session = tabSyncManager.session
        broadcast(token(first, 2))
        expect(tabSyncManager.session).toBe(session)
        expect(useUserStore().getUserID).toBe(first)
        expect(channel.info).not.toHaveBeenCalled()
        channel.raw
            .mockResolvedValueOnce(response(ResponseCode.UserTokenExpired))
            .mockResolvedValueOnce(response(ResponseCode.UpsertUserPostVideoProgressSuccess))
        const pending = save()
        await flushPromises()
        const requestId = channel.postMessage.mock.calls[0]?.[0].requestId
        channel.target.dispatchEvent(new MessageEvent("message", { data: { type: TabSyncMessageType.RESPONSE_TOKEN, requestId, token: token(first, 3) } }))
        expect((await pending).data.code).toBe(ResponseCode.UpsertUserPostVideoProgressSuccess)
        expect(channel.raw.mock.calls[1]?.[1].headers.Authorization).toBe("Bearer " + token(first, 3))
        expect(channel.refresh).not.toHaveBeenCalled()
    })

    it("切换后旧的过期响应不触发重放", async () => {
        const old = Promise.withResolvers<ReturnType<typeof response>>()
        channel.raw.mockReturnValueOnce(old.promise)
        const pending = save()
        broadcast(token(second))
        old.resolve(response(ResponseCode.UserTokenExpired))
        await pending
        expect(channel.raw).toHaveBeenCalledOnce()
        expect(channel.refresh).not.toHaveBeenCalled()
        await vi.waitFor(() => expect(useUserStore().getUserID).toBe(second))
    })

    it("刷新期间切换账号, 进行中的请求和并发等待请求都不能重放", async () => {
        channel.raw.mockResolvedValue(response(ResponseCode.UserTokenExpired))
        const pending = Promise.allSettled([save(), save()])
        await flushPromises()
        expect(channel.postMessage).toHaveBeenCalledOnce()
        broadcast(token(second))
        expect((await pending).map((r) => r.status)).toEqual(["rejected", "rejected"])
        expect(channel.raw).toHaveBeenCalledTimes(2)
        expect(channel.refresh).not.toHaveBeenCalled()
        await vi.waitFor(() => expect(useUserStore().getUserID).toBe(second))
    })
})
