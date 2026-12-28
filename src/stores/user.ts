/**
 * FilePath    : blog-client\src\stores\user.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2025 by jiaopengzi, All Rights Reserved.
 * Description : 用户信息与跨标签账号切换时的身份隔离, 权限快照失败时保留已验证身份
 */

import { acceptHMRUpdate, defineStore } from "pinia"

import { SocialLoginType } from "@/api/common"
import { tabSyncManager, tokenUserID } from "@/api/request/tabSyncManager"
import { handleResErr, type Res, ResponseCode, type ResResponse } from "@/api/response"
import { accessTokenRefreshAPI } from "@/api/user/accessTokenRefresh"
import type { AccessTokenResponse } from "@/api/user/common"
import { emptyUserInfo, getUserInfoAPI, type UserInfo } from "@/api/user/getUserInfo"
import { loginAPI, type LoginRequest } from "@/api/user/login"
import { logoutAPI } from "@/api/user/logout"
import { socialBind, socialBindCallback, socialLogin, socialLoginCallback, socialUnBind } from "@/api/user/socialLogin"
import { LocalStorageKey } from "@/stores/local"
import { PermissionNames } from "@/api/permissionRole/permissionNames"
import { getAvatarUrl } from "@/utils/avatar"
import { MessageUtil } from "@/utils/message"
import { getUserForbiddenMsg } from "@/utils/msg"

import { usePermissionRoleStore } from "./permissionRole"

// SSR 守卫 (计划 1.7): 服务端无 localStorage, 读写替换为 no-op 替身
const safeLocalStorage: Storage =
    typeof localStorage !== "undefined"
        ? localStorage
        : ({
              getItem: () => null,
              setItem: () => {},
              removeItem: () => {},
              clear: () => {},
              key: () => null,
              get length() {
                  return 0
              },
          } as unknown as Storage)

// 用户信息
export interface UserInfoStore {
    data: UserInfo
    isLogin: boolean // 是否登录
    avatar?: string // 头像
    isBindEmail: boolean // 是否绑定邮箱
    showDialogBindEmail?: boolean // 是否显示绑定邮箱弹窗
    permissions?: PermissionNames[] // 权限列表
    isEditing?: boolean // 是否正在编辑
    isSetupDB: boolean // 是否已经设置数据库
    accessToken: string // 访问令牌
}

// 用户信息及请求是否成功
interface IsSuccessStore {
    data?: UserInfoStore
    isSuccess: boolean
}

// 创建空值用户信息
function createEmptyUserInfoStore(): UserInfoStore {
    return {
        data: emptyUserInfo(),
        isLogin: false,
        avatar: "",
        isBindEmail: false,
        showDialogBindEmail: false,
        permissions: [],
        isEditing: false,
        isSetupDB: true,
        accessToken: "",
    }
}

// 防并发锁: 同一时刻只允许一个 getUserInfoByToken 请求在飞行中, 避免并发导致意外回到首页
let getUserInfoPromise: Promise<void> | null = null

export const useUserStore = defineStore("user", {
    state: () => createEmptyUserInfoStore(),

    getters: {
        // 获取用户 ID
        getUserID(): string {
            return this.data.user.id
        },

        // 获取用户信息
        getUserData(): UserInfo {
            return this.data
        },

        // 获取登录状态
        getIsLogin(): boolean {
            return this.isLogin
        },

        // 获取是否绑定邮箱
        getIsBindEmail(): boolean {
            return this.isBindEmail
        },

        // 获取头像
        getAvatar(): string {
            return this.avatar || ""
        },

        // 获取是否显示绑定邮箱弹窗
        getShowDialogBindEmail(): boolean {
            return this.showDialogBindEmail || false
        },

        // 获取权限列表
        getPermissions(): PermissionNames[] {
            return this.permissions || []
        },

        // 获取是否正在编辑
        getIsEditing(): boolean {
            return this.isEditing || false
        },

        // 获取是否已经设置数据库
        getIsSetupDB(): boolean {
            return this.isSetupDB
        },

        // 获取访问令牌
        getAccessToken(): string {
            return this.accessToken
        },
    },

    actions: {
        // 刷新 access token
        async accessTokenRefresh(isRefreshPage: boolean = true): Promise<boolean> {
            const session = tabSyncManager.session
            // 尝试从其他标签获取 token, 避免触发 refresh 导致 JWI 轮换
            const syncedToken = await tabSyncManager.requestTokenFromOtherTabs()
            if (session !== tabSyncManager.session) return false
            if (syncedToken) {
                await tabSyncManager.setTokenSilently(syncedToken)
                return true
            }

            let res
            try {
                res = await accessTokenRefreshAPI()
            } catch {
                // 网络错误或服务端未就绪(如 setup 阶段), 视为未登录
                return false
            }

            if (session !== tabSyncManager.session) return false
            if (res.data.code === ResponseCode.UserAccessTokenRefreshSuccess) {
                // 成功刷新访问令牌
                this.setAccessToken(res.data.data.access_token)

                // feature01 (反馈第 1 轮): refresh 成功说明用户实际处于登录态, 补齐登录态提示标记
                safeLocalStorage.setItem(LocalStorageKey.LoginHint, "1")

                return true
            } else if (res.data.code === ResponseCode.UserLoggedInElsewhere) {
                // 用户在其他设备登录
                MessageUtil.error(handleResErr(res))

                // 使用 false 说明当前的 token 已经失效, 不需要再请求后端接口
                await this.logout(false, isRefreshPage)
                return false
            } else {
                // 若用户正在编辑, 只清空 token, 保留编辑状态 (由 axiosHandlers 负责弹出提示)
                // 避免 logout 清空 isEditing 导致编辑器保护失效、内容丢失
                if (this.isEditing) {
                    this.setAccessToken("")
                    return false
                }
                await this.logout(false, isRefreshPage)
                return false
            }
        },

        // 设置访问令牌, 并广播给其他标签
        setAccessToken(accessToken: string) {
            if (this.accessToken === accessToken) return

            const previousID = this.isLogin ? this.getUserID : tokenUserID(this.accessToken)
            if (!previousID || tokenUserID(accessToken) !== previousID) {
                tabSyncManager.invalidateSession()
                getUserInfoPromise = null
                if (this.isLogin) {
                    // 身份切换必须先撤销登录态和旧权限, 避免旧播放器使用新令牌补报. 保留未保存的编辑状态.
                    this.isLogin = false
                    this.$patch({ ...createEmptyUserInfoStore(), isEditing: this.isEditing, isSetupDB: this.isSetupDB })
                    safeLocalStorage.removeItem(LocalStorageKey.PostDetailEditEnable)
                }
            }
            this.accessToken = accessToken

            if (tabSyncManager.shouldSkipBroadcast()) return

            if (accessToken) {
                tabSyncManager.broadcastTokenUpdate(accessToken)
            } else {
                tabSyncManager.broadcastTokenClear()
            }
        },

        // 设置头像
        setAvatar(avatar: string) {
            this.avatar = avatar
        },

        // 退出登录
        async logout(isRemote: boolean = true, isRefreshPage: boolean = true) {
            await tokenClearByLogout(isRemote)
            this.$patch(createEmptyUserInfoStore())

            // 刷新首页
            if (!isRefreshPage) return
            window.location.href = "/"
        },

        // 登录
        async login(loginName: string, password: string) {
            const userInfoStore = await apiLogin(loginName, password)
            this.$patch(userInfoStore)
        },

        // 社交登录
        async socialLogin(loginType: SocialLoginType) {
            await redirectToSocialLogin(socialLogin(loginType), ResponseCode.SocialLoginSuccess)
        },

        // 社交登录回调
        async socialLoginCallback(code: string, loginType: SocialLoginType) {
            const resObj = await handleResponse<Res<AccessTokenResponse>>(socialLoginCallback(code, loginType))
            const userInfoStore = await handleLoginResult(resObj, ResponseCode.SocialLoginCallbackSuccess)

            this.$patch(userInfoStore)
        },

        // 社交绑定
        async socialBind(loginType: SocialLoginType) {
            await redirectToSocialLogin(socialBind(loginType), ResponseCode.SocialLoginSuccess)
        },

        // 社交绑定回调
        async socialBindCallback(code: string, loginType: SocialLoginType) {
            const resObj = await handleResponse<Res<void>>(socialBindCallback(code, loginType))
            const result = await handleBindResult(resObj, ResponseCode.SocialBindCallbackSuccess, this.accessToken)
            if (result.isSuccess && result.data) {
                this.$patch(result.data)
            }
        },

        // 社交解绑
        async socialUnBind(loginType: SocialLoginType) {
            const resObj = await handleResponse<Res<void>>(socialUnBind(loginType))
            const result = await handleBindResult(resObj, ResponseCode.SocialUnBindSuccess, this.accessToken)
            if (result.isSuccess && result.data) {
                this.$patch(result.data)
            }
        },

        /**
         * @description: 通过 token 获取用户信息
         * @param isUpdate 是否强制从服务器获取用户信息, 默认为 false
         * @return
         */
        async getUserInfoByToken(isUpdate: boolean = false) {
            if (this.isLogin && !isUpdate) {
                return
            }

            if (getUserInfoPromise) {
                return getUserInfoPromise
            }

            const pending = (async () => {
                // 对齐 SPA: 刷新页面/新标签无内存 token 时, 先尝试经 refresh_token cookie
                // 换取新 access token (SPA 由 axios 401 拦截器等效触发); 恢复成功继续拉用户信息,
                // 失败则保持未登录 (守卫跳登录), 与 SPA 行为一致
                if (!this.accessToken) {
                    const refreshed = await this.accessTokenRefresh(false)
                    if (!refreshed && !this.accessToken) {
                        this.$patch(createEmptyUserInfoStore())
                        return
                    }
                }

                const session = tabSyncManager.session
                const userInfoStore: UserInfoStore = await apiGetUserInfoByToken(this.accessToken)
                if (session !== tabSyncManager.session) return
                if (!userInfoStore.isLogin && this.isLogin) {
                    return
                }
                // 获取资料期间可能已经发生同账号令牌续期, 不用旧令牌覆盖新值.
                this.$patch({ ...userInfoStore, accessToken: userInfoStore.isLogin ? this.accessToken : "", isEditing: this.isEditing })
            })().finally(() => {
                if (getUserInfoPromise === pending) getUserInfoPromise = null
            })
            getUserInfoPromise = pending
            return pending
        },

        // 修改是否显示绑定邮箱弹窗
        async changeShowDialogBindEmail(status: boolean) {
            this.showDialogBindEmail = status
        },

        // 是否具有权限
        hasPermission(permission: PermissionNames): boolean {
            return this.permissions?.includes(permission) || false
        },

        // 设置是否正在编辑
        setIsEditing(isEditing: boolean) {
            this.isEditing = isEditing
        },

        // 设置是否已经设置数据库
        setIsSetupDB(isSetupDB: boolean) {
            this.isSetupDB = isSetupDB
        },
    },
})

/**
 * @description: 账号密码登录
 * @param loginName 用户名
 * @param password 密码
 * @return {UserInfoStore} 用户信息
 */
async function apiLogin(loginName: string, password: string): Promise<UserInfoStore> {
    const req: LoginRequest = {
        login_name: loginName,
        password: password,
    }

    // 使用辅助函数处理请求
    const resObj = await handleResponse<Res<AccessTokenResponse>>(loginAPI(req))

    return await handleLoginResult(resObj, ResponseCode.UserLoginSuccess)
}

// 从 token 中获取用户信息
async function apiGetUserInfoByToken(accessToken: string): Promise<UserInfoStore> {
    try {
        // 如果没有 token 则返回空值用户信息
        if (!accessToken) {
            return createEmptyUserInfoStore()
        }

        // 通过 token 获取用户信息
        const resUser = await getUserInfoAPI()
        const { data: dataUser } = resUser.data

        // 获取角色列表
        const permissionRoleStore = usePermissionRoleStore()
        const dataRole = permissionRoleStore.getSystemRoles

        // 身份由本人信息接口确认. 首次权限读取失败时保留会话, 权限集合保持为空, 由后台提供重试入口.
        if (resUser.data.code === ResponseCode.UserGetInfoSuccess && (dataRole.roles?.length > 0 || permissionRoleStore.refreshFailed)) {
            const meta = dataUser.user_meta.find((item) => item.meta_key === "role_name")
            const roleName = meta ? meta.meta_value : void 0

            // 循环 dataRole 获取权限列表
            const permissions: PermissionNames[] = []
            for (const role of dataRole.roles ?? []) {
                if (role.role_name === roleName) {
                    for (const permission of role.permission_names) {
                        permissions.push(permission)
                    }
                    break
                }
            }

            return {
                data: dataUser,
                isLogin: true,
                avatar: getAvatarUrl(dataUser),
                isBindEmail: !!dataUser?.user?.user_email,
                showDialogBindEmail: !dataUser?.user?.user_email,
                permissions,
                isSetupDB: true,
                accessToken,
            }
        }
    } catch (err: unknown) {
        console.error(err)
    }

    return createEmptyUserInfoStore()
}

/**
 * @description: 辅助函数: 处理请求并解析数据
 * @param requestPromise 请求对象
 * @return  {T} 返回解析后的数据
 */
async function handleResponse<T>(requestPromise: Promise<ResResponse<T>>): Promise<T> {
    return (await requestPromise).data
}

/**
 * @description: 辅助函数: 处理社交登录重定向
 * @param requestPromise 请求对象
 * @param successCode 请求成功的状态码
 * @return {void}
 */
async function redirectToSocialLogin(requestPromise: Promise<ResResponse<Res<string>>>, successCode: ResponseCode): Promise<void> {
    const resObj = await handleResponse<Res<string>>(requestPromise) // 使用辅助函数处理请求

    if (resObj.code === successCode) {
        window.location.href = resObj.data // 重定向到社交登录页面
    }
}

/**
 * @description: 辅助函数: 处理登录结果
 * @param resObj 请求对象
 * @param successCode 请求成功的状态码
 * @return {UserInfoStore} 用户信息
 */
async function handleLoginResult(resObj: Res<AccessTokenResponse>, successCode: ResponseCode): Promise<UserInfoStore> {
    if (resObj.code === successCode) {
        // 显示登录成功提示
        MessageUtil.success(resObj.msg, 3000)

        // 登录成功, 存入 token
        if (resObj.data.access_token) {
            useUserStore().setAccessToken(resObj.data.access_token)

            // feature01 (反馈第 1 轮): 写入登录态提示标记, 列表页首屏据此走隐藏式 CSR (登录态列表与匿名 SSR 不同)
            safeLocalStorage.setItem(LocalStorageKey.LoginHint, "1")

            // 删除旧的编辑权限缓存
            safeLocalStorage.removeItem(LocalStorageKey.PostDetailEditEnable)
        }

        // 获取用户信息
        return await apiGetUserInfoByToken(resObj.data.access_token)
    }

    // 显示登录失败提示
    await tokenClearByLogout()

    const msg = getUserForbiddenMsg(resObj)

    MessageUtil.error(msg, 10000)

    return createEmptyUserInfoStore() // 登录失败返回空值用户信息
}

/**
 * @description: 辅助函数: 处理绑定结果
 */
async function handleBindResult(resObj: Res<void>, successCode: ResponseCode, token: string): Promise<IsSuccessStore> {
    // 初始化结果
    const result: IsSuccessStore = {
        isSuccess: false,
    }

    // 成功的结果
    if (resObj.code === successCode) {
        MessageUtil.success(resObj.msg, 3000)

        // 获取用户信息
        const userInfo = await apiGetUserInfoByToken(token)
        result.data = userInfo
        result.isSuccess = true
        return result
    }

    // 显示登录失败提示
    MessageUtil.error(resObj.msg, 3000)

    return result
}

// 退出登录并清除 token
async function tokenClearByLogout(isRemote: boolean = true) {
    if (isRemote) {
        const res = await logoutAPI()
        if (res.data.code === ResponseCode.UserLogoutSuccess) {
            MessageUtil.success(res.data.msg, 3000)
        }
    }
    useUserStore().setAccessToken("")

    // feature01 (反馈第 1 轮): 登出时清除登录态提示标记, 列表页首屏恢复 SSR 直出
    safeLocalStorage.removeItem(LocalStorageKey.LoginHint)
}

// 允许开发环境下进行热更新 HMR (Hot Module Replacement)
if (import.meta.hot) {
    import.meta.hot.accept(acceptHMRUpdate(useUserStore, import.meta.hot))
}
