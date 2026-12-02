<!--
 * FilePath    : blog-client\src\components\editor\components\preview\index.vue
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2025 by jiaopengzi, All Rights Reserved.
 * Description : 预览组件, 支持拖拽调整表格和代码块高度
-->

<!--
 260917-01
  mermaid 集成: 内容/宽度/渲染模式变化后调度 pkg/mermaid 渲染占位容器, 主题切换时强制重渲染
  feedback#4: 标题观察器注册补 immediate, 修复 SSR 数据水合场景滚动跟随失效;
  feedback#3: 服务端跳过 rAF 注册, 修复 SSR unhandledRejection
 bugfix 260925-03: 目录标题域按文章 html 片段容器 (preview-html-part) 收集, 排除组件子树内部标题;
  视频播放器设置面板的 h3#radio-group-title 与付费内容解锁后的内部标题 (锚点从 idx0 重新生成与外层撞号)
  混入观察域会使高亮索引越界/错位 (折叠目录回退"目录"、面板高亮清空);
  观察器入场去重 + 离场清空时保留上一个 best-match, 消除 threshold 反复跨越导致的高亮跳首项;
  260925-03 后续: 无可见标题且无 best-match 时回写 -1 ("无当前章节", 阅读页引言区清高亮回退"目录"),
  观察器重建 (切文) 时复位 best-match, 防止新周期首轮回写残留旧文章标题索引
-->

<template>
    <!-- web 预览 -->
    <div
        v-if="!isShowPreviewWechat"
        :ref="
            (el) => {
                if (el) setPreviewRef(el as HTMLElement)
            }
        "
        id="preview"
        :class="previewRootClassName"
        @click="handleDelegateClick"
        @mouseenter="onMouseEnter"
        @mouseleave="onMouseLeave"
    >
        <template v-for="(item, index) in contentParts" :key="index">
            <!-- preview-html-part: 文章自有 html 片段容器标记, 目录标题收集以此为边界 (bugfix 260925-03) -->
            <div v-if="item.type === 'html'" class="preview-html-part" v-stable-html="item.content" v-resize-preview-blocks="item.content"></div>

            <!-- 视频播放器（ClientOnly：HLS 播放器仅客户端） -->
            <ClientOnly v-else-if="item.type === Names.VideoPlayer">
                <div :key="(item.content as PlayerState).videoID" class="video-player-box">
                    <VideoPlayer :player-state="item.content as PlayerState" />
                </div>
            </ClientOnly>

            <!-- Power BI 预览组件（ClientOnly：嵌入逻辑仅客户端） -->
            <ClientOnly v-else-if="item.type === Names.PowerBi">
                <PowerBi
                    :key="`${(item.content as PowerBIState).src}-${(item.content as PowerBIState).maskcolor}`"
                    :src="(item.content as PowerBIState).src"
                    :maskcolor="(item.content as PowerBIState).maskcolor"
                />
            </ClientOnly>

            <!-- 微信验证码（ClientOnly：验证码逻辑仅客户端） -->
            <ClientOnly v-else-if="item.type === Names.WechatCaptcha">
                <WechatCaptcha
                    :key="`${postIdAc}-${(item.content as WechatCaptchaState).verifyKey}-${(item.content as WechatCaptchaState).reply}`"
                    :name="(item.content as WechatCaptchaState).name"
                    :codeurl="(item.content as WechatCaptchaState).codeurl"
                    :verify-key="(item.content as WechatCaptchaState).verifyKey"
                    :reply="(item.content as WechatCaptchaState).reply"
                    :hidden-html="(item.content as WechatCaptchaState).hiddenHtml"
                    :post-id="postIdAc"
                />
            </ClientOnly>

            <!-- 登录可见（ClientOnly：登录态校验仅客户端） -->
            <ClientOnly v-else-if="item.type === Names.LoginView">
                <LoginView
                    :key="`login-view-${index}`"
                    :hidden-html="(item.content as LoginViewState).hiddenHtml"
                    :post-id="postIdAc"
                    :is-admin-video="isAdminVideoAc"
                />
            </ClientOnly>

            <!-- 付费密钥（ClientOnly：下单/校验仅客户端） -->
            <ClientOnly v-else-if="item.type === Names.PayKey">
                <PayKey
                    :key="(item.content as PayKeyProps).productId"
                    :product-id="(item.content as PayKeyProps).productId"
                    :title="(item.content as PayKeyProps).title"
                    :description="(item.content as PayKeyProps).description"
                    :loading="createOrderLoadingAc"
                    @pay-key="emitPayKey"
                />
            </ClientOnly>

            <!-- 付费会员（ClientOnly：下单/会员校验仅客户端） -->
            <ClientOnly v-else-if="item.type === Names.PayMembership">
                <PayMembership :key="Names.PayMembership" :loading="createOrderLoadingAc" @pay-membership="emitPayMembership" />
            </ClientOnly>

            <!-- 付费内容（ClientOnly：付费墙/解锁仅客户端） -->
            <ClientOnly v-else-if="isPayContentItem(item.type as Names)">
                <PayContent
                    :key="item.type"
                    :post-id="postIdAc"
                    :is-admin-video="isAdminVideoAc"
                    :markdown="item.content as string"
                    :has-material="item.hasMaterial ?? false"
                    :content-pay-type="getPayContentType(item.type)"
                    :loading="createOrderLoadingAc"
                    :is-paid="isPaidAc"
                    :pay-strategy="payStrategyAc"
                    :pay-roles="payRolesAc"
                    :price="priceAc"
                    :video-toc="item.type === Names.PayVideo ? videoTocAc : void 0"
                    @pay-vip="emitPayVip"
                    @pay-single="emitPaySingle"
                />
            </ClientOnly>
        </template>
    </div>

    <!-- 微信预览 / 预复制 staging 节点:
         isShowPreviewWechat=true  → 正常显示, 作为可见预览
         isShowPreviewWechat=false → v-show 隐藏(离屏), 作为预复制数据源
         v-if 保证仅 isEnableCopyCache 或微信模式时才挂载, 普通读者页面零开销 -->
    <div
        v-if="isShowPreviewWechat || isEnableCopyCache"
        v-show="isShowPreviewWechat"
        :ref="
            (el) => {
                setWechatRef(el as HTMLElement | null)
                if (isShowPreviewWechat && el) setPreviewRef(el as HTMLElement)
            }
        "
        id="preview-copy"
        :class="previewRootClassName"
        class="preview-html-part"
        data-preview="wechat"
        v-stable-html="wechatHtml"
        v-resize-preview-blocks="isShowPreviewWechat ? wechatHtml : null"
        :style="isShowPreviewWechat ? {} : { position: 'absolute', left: '-99999px', top: '0', width: '100%', pointerEvents: 'none', overflow: 'hidden' }"
        @click="handleDelegateClick"
        @mouseenter="onMouseEnter"
        @mouseleave="onMouseLeave"
    ></div>

    <!-- 参考: https://github.com/element-plus/element-plus/blob/dev/packages/components/image/src/image.vue -->
    <el-image-viewer v-if="isShowElImageViewer" @close="closeElImageViewer" :url-list="imgUrls" />
</template>

<script lang="ts" setup>
import "@/assets/scss/preview.scss"
import "katex/dist/katex.min.css" // katex 样式

import { useIntersectionObserver, useResizeObserver } from "@vueuse/core"
import { debounce } from "throttle-debounce"
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from "vue"

import { PayStrategy } from "@/api/post/common"
import { type MembershipRes } from "@/api/membership/common"
import { type Product as KeyRes } from "@/api/order/create"
import PayContent, { ContentPayType } from "@/components/common/pay-content"
import PayKey, { type PayKeyProps } from "@/components/common/pay-key"
import PayMembership from "@/components/common/pay-membership"
import WechatCaptcha from "@/components/common/wechat-captcha"
import LoginView from "@/components/common/login-view"
import { ScrollElementTagHeading } from "@/components/editor/command"
import VideoPlayer, { type PlayerState } from "@/components/player"
import PowerBi from "@/components/common/power-bi/index.vue"
import { Names } from "@/customElements/constants"
import { parseHtmlToContentParts } from "@/customElements/parseHtml"
import { mountLoginViewOnCustomElements, mountPayContentOnCustomElements } from "@/customElementsMount"
import { type LoginViewState } from "@/customElementsMount/LoginView"
import { type PowerBIState } from "@/customElementsMount/PowerBI"
import { type WechatCaptchaState } from "@/customElementsMount/WechatCaptcha"
import { MERMAID_CONTAINER_SELECTOR, MERMAID_SOURCE_CLASS, useMermaidRenderer } from "@/pkg/mermaid"
import { copyText } from "@/utils/clipboard"
import { shiftArray } from "@/utils/img"
import { MessageUtil } from "@/utils/message"
import { myScrollTo } from "@/utils/scrollTo"

import { CommandsKey } from "../../command"
import { copyWithCustomStyle, htmlHandleWeChat, prepareCopyWithCustomStyle, scaleDisplayKatexByFontSize, writePreparedHtmlToClipboard } from "../../utils"
import { vResizePreviewBlocks } from "../../utils/previewResize"
import type { HeadingObject, PreparedCopyCache, PreviewProps } from "./types"

defineOptions({ name: "HtmlPreview" })

const {
    html, // html 内容
    imgUrls, // 图片地址 list
    previewRootClassName = "", // 预览根节点附加类名
    isEnableCopyCache = false, // 是否启用复制缓存预生成
    isShowElImageViewer, // 是否显示图片预览
    width, // 宽度
    height, // 高度
    isShowPreviewWechat, // 是否显示微信预览
    isUserScrollPreview, // 是否用户手动滚动预览
    viewCommand, // 预览命令
    headingShowCurrentIndex, // 当前展示的标题的索引
    isWatchMouse = false, // 是否监听鼠标进入元素

    scrollMethod = "scrollIntoView", // 滚动方法
    root, // 交叉观察器的根元素
    rootMargin = "", // 交叉观察器的根元素的边距
    threshold = 1, // 交叉观察器的阈值

    createOrderLoading = false, // 创建订单加载状态
    isPaid = false, // 是否付费阅读
    payStrategy = PayStrategy.All, // 付费策略
    payRoles = [], // 付费角色
    price = "0", // 价格(单位: 分)
    postId = "", // 文章 ID
    isAdminVideo = false, // 是否使用管理员视频接口
    videoToc = [], // 付费视频目录
} = defineProps<PreviewProps>()

const emit = defineEmits<{
    (event: "show-image-viewer", imgUrls: string[], isShowElImageViewer: boolean): void
    (event: "close-image-viewer", isShowElImageViewer: boolean): void
    (event: "is-mouse-in-element", isMouseInElement: boolean): void
    (event: "is-mouse-in-element", isMouseInElement: boolean): void
    (event: "heading-show-current", headingIndex: number): void // 当前标题索引
    (event: "update-is-user-scroll", val: boolean): void // 更新是否用户手动滚动预览
    (event: "commit-heading-map", val: Map<string, HeadingObject>): void // 提交标题 map
    (event: "pay-vip", val: ContentPayType): void // vip 购买
    (event: "pay-single", val: ContentPayType): void // 立即购买
    (event: "pay-key", val: KeyRes): void // 账号密钥
    (event: "pay-membership", val: MembershipRes): void // 付费会员
}>()

const previewRef = ref<HTMLElement | null>(null)
const setPreviewRef = (el: HTMLElement | null) => {
    previewRef.value = el
}

// 微信预览节点引用: 始终指向微信 div (无论可见还是离屏), 供预复制使用
const wechatRef = ref<HTMLElement | null>(null)
const setWechatRef = (el: HTMLElement | null) => {
    wechatRef.value = el
}

// mermaid 容器渲染调度 (260917-01): web 预览与微信离屏 staging 节点都要渲染,
// 复制流水线从 staging 节点克隆, 未渲染则微信复制拿不到 SVG; 主题切换时内部强制重渲染
const { scheduleMermaidRender } = useMermaidRenderer(() => [previewRef.value, wechatRef.value])

let displayKatexScaleAnimationFrameId = 0 // 缩放 katex 的动画帧 ID
const COPY_CACHE_DEBOUNCE_MS = 2000 // 复制缓存的防抖时间, 单位毫秒
let copyPreparationVersion = 0 // 当前准备复制的缓存版本
let copyPreparationInFlight: Promise<void> | null = null // 当前正在进行的复制准备任务

// 缓存准备复制的 HTML
const preparedCopyCache = ref<PreparedCopyCache | null>(null)

// 分别为非微信预览(内容片段)和微信预览(html 字符串)提供独立的计算属性, 避免 string | ContentPart 的联合类型在模板中导致错误
const contentParts = computed(() => {
    return parseHtmlToContentParts(html, postId, isAdminVideo)
})

const wechatHtml = computed(() => {
    return htmlHandleWeChat(html)
})

/**
 * @description: 在 DOM 更新后调度行间公式缩放, 避免重复重排
 * @return void
 */
const scheduleDisplayKatexScale = (): void => {
    nextTick(() => {
        if (displayKatexScaleAnimationFrameId) {
            cancelAnimationFrame(displayKatexScaleAnimationFrameId)
        }

        displayKatexScaleAnimationFrameId = requestAnimationFrame(() => {
            if (previewRef.value) {
                scaleDisplayKatexByFontSize(previewRef.value)
            }
            displayKatexScaleAnimationFrameId = 0
        })
    })
}

/**
 * @description: 使当前复制缓存失效, 并返回新的缓存版本号
 * @return 新的复制缓存版本号
 */
const invalidatePreparedCopyCache = (): number => {
    copyPreparationVersion += 1
    preparedCopyCache.value = null
    return copyPreparationVersion
}

/**
 * @description: 在预览内容稳定后预生成复制 HTML, 为点击复制时复用缓存做准备
 * @param version 当前缓存版本号
 * @return void
 */
const prepareCopyCacheIfNeeded = async (version: number): Promise<void> => {
    const targetEl = wechatRef.value ?? previewRef.value
    if (!isEnableCopyCache || !targetEl || version !== copyPreparationVersion || preparedCopyCache.value?.version === version) {
        return
    }

    // 预生成复制内容时复用最终定稿后的复制链路, 用户点击复制时可直接命中缓存
    const html = await prepareCopyWithCustomStyle(targetEl)
    if (version !== copyPreparationVersion) {
        return
    }

    preparedCopyCache.value = {
        html,
        version,
    }
}

// 缓存预生成复制内容的调度函数, 避免频繁调用 invalidatePreparedCopyCache 导致重复预生成
const schedulePreparedCopyCache = debounce(COPY_CACHE_DEBOUNCE_MS, () => {
    const version = invalidatePreparedCopyCache()
    copyPreparationInFlight = prepareCopyCacheIfNeeded(version)
        .catch((error: unknown) => {
            if (version !== copyPreparationVersion) {
                return
            }

            console.error("预生成复制内容失败", error)
        })
        .finally(() => {
            if (copyPreparationInFlight) {
                copyPreparationInFlight = null
            }
        })
})

/**
 * @description: 在 DOM 更新并完成一帧渲染后调度复制缓存预生成, 避免与当前渲染竞争
 * @return void
 */
const schedulePreparedCopyAfterRender = (): void => {
    if (!isEnableCopyCache) {
        invalidatePreparedCopyCache()
        return
    }

    nextTick(() => {
        window.requestAnimationFrame(() => {
            schedulePreparedCopyCache()
        })
    })
}

/**
 * @description: 优先复用预生成缓存执行复制, 未命中缓存时回退到完整复制链路
 * @return void
 */
const copyPreparedContent = async (): Promise<void> => {
    const currentVersion = copyPreparationVersion
    const cachedHtml = preparedCopyCache.value

    // 缓存命中时只保留剪贴板写入, 避免把重的预处理工作放在用户点击瞬间执行
    if (cachedHtml && cachedHtml.version === currentVersion) {
        await writePreparedHtmlToClipboard(cachedHtml.html)
        return
    }

    if (copyPreparationInFlight) {
        // 如果后台预生成尚未完成, 先等待同一轮任务结束, 避免重复启动一条完整复制链路
        await copyPreparationInFlight
        const latestCache = preparedCopyCache.value
        if (latestCache && latestCache.version === copyPreparationVersion) {
            await writePreparedHtmlToClipboard(latestCache.html)
            return
        }
    }

    const fallbackEl = wechatRef.value ?? previewRef.value
    if (!fallbackEl) {
        return
    }

    await copyWithCustomStyle(fallbackEl)
}

// 判断是否为付费内容组件
const isPayContentItem = (type: Names) => [Names.PayRead, Names.PayDownload, Names.PayVideo].includes(type)

// 获取付费内容类型
const getPayContentType = (type: string): ContentPayType => {
    switch (type) {
        case Names.PayRead:
            return ContentPayType.Read
        case Names.PayDownload:
            return ContentPayType.Download
        case Names.PayVideo:
            return ContentPayType.Video
        default:
            return ContentPayType.Read
    }
}

const onMouseEnter = () => {
    if (!isWatchMouse) return
    emit("is-mouse-in-element", true)
}

const onMouseLeave = () => {
    if (!isWatchMouse) return
    emit("is-mouse-in-element", false)
}

/**
 * initializeCssVariable 初始化预览区域宽高 CSS 变量
 * 该实现与 CodeMirror 保持一致, 会为缺省值补 100%, 并为纯数字补齐 px 单位
 * @param w - 预览区域宽度
 * @param h - 预览区域高度
 * @returns 无返回值
 */
const initializeCssVariable = (w: string | undefined, h: string | undefined) => {
    if (!w) {
        w = "100%"
    }
    if (!h) {
        h = "100%"
    }

    const numberReg = /^\d+$/

    if (numberReg.test(w)) {
        w = `${w}px`
    }

    if (numberReg.test(h)) {
        h = `${h}px`
    }

    if (!previewRef.value) return

    previewRef.value.style.setProperty("--jpz-codemirror-width", `${w}`)
    previewRef.value.style.setProperty("--jpz-codemirror-height", `${h}`)
}

// 监听 props isShowPreviewWechat 变化
watch(
    () => isShowPreviewWechat,
    async (newVal) => {
        await nextTick()
        // v-show 不触发 ref 回调, 需要手动同步 previewRef
        if (newVal && wechatRef.value) {
            // 切换到微信预览: previewRef 指向微信 div
            setPreviewRef(wechatRef.value)
        }
        // 切换到 web 预览: web div 因 v-if 重新挂载, 其 ref 回调会自动更新 previewRef
        scheduleDisplayKatexScale()
        scheduleMermaidRender()
    },
    { flush: "post" },
)

// 防抖处理 copyWithCustomStyle
const debounceCopyWithCustomStyle = debounce(500, async () => {
    await copyPreparedContent()
})

// 监听 viewCommand, 执行对应命令
watch(
    () => viewCommand,
    (newVal, oldVal) => {
        // 如果没有命令或者时间相同则不执行
        if (!newVal || !oldVal || !newVal.commandName || newVal.time === oldVal.time || newVal.commandName !== CommandsKey.Copy || !previewRef.value) {
            return
        }

        MessageUtil.infoWaitNext("正在复制内容，请稍后...")
        debounceCopyWithCustomStyle()
    },
)

// 监听 props 宽高变化
watch(
    () => [height, width],
    ([newHeight, newWidth]) => {
        if (previewRef.value && (newHeight || newWidth)) {
            initializeCssVariable(newWidth, newHeight) // 初始化 css 变量
        }

        scheduleDisplayKatexScale()
        scheduleMermaidRender()
        schedulePreparedCopyAfterRender()
    },
)

// 点击事件委托, 用于处理 pre 按钮和图片点击事件
const handleDelegateClick = async (event: MouseEvent) => {
    const target = event.target as HTMLElement

    if (previewRef.value) {
        if (target.tagName.toLowerCase() === "button" && target.classList.contains("copy-button")) {
            const mermaidContainer = target.closest(MERMAID_CONTAINER_SELECTOR)
            if (mermaidContainer) {
                // mermaid 源码复制按钮 (260917-01 需求 2)
                await handleMermaidSourceCopy(mermaidContainer)
                return
            }
            // pre 按钮
            const preElement = target.nextElementSibling as HTMLPreElement
            await handlePreCopy(preElement)
        } else if (target.tagName.toLowerCase() === "img" && "src" in target) {
            // img 图片
            const imgElement = target as HTMLImageElement
            updateImageViewer(imgElement)
        }
    }
}

/**
 * @description: 复制 mermaid 容器中的图表源码, 渲染成功与否都可复制.
 * @param mermaidContainer mermaid 占位容器元素
 * @return 无返回值
 */
const handleMermaidSourceCopy = async (mermaidContainer: Element) => {
    const sourceElement = mermaidContainer.querySelector(`.${MERMAID_SOURCE_CLASS}`)
    // 浏览器读取 textContent 自动还原实体; nbsp 防御性还原为空格, 与代码块复制行为一致
    const textContent = (sourceElement?.textContent ?? "").replace(/\u00a0/g, " ")
    if (textContent.trim()) {
        // 复制文本到剪贴板
        await copyText(textContent)
        MessageUtil.success("已复制到剪贴板！")
    } else {
        MessageUtil.error("复制失败，内容为空！")
    }
}

// 复制代码
const handlePreCopy = async (preElement: HTMLPreElement) => {
    if (!preElement) return
    const textContent = normalizePreCodeCopyText(preElement)
    if (textContent) {
        // 复制文本到剪贴板
        await copyText(textContent)
        MessageUtil.success("已复制到剪贴板！")
    } else {
        MessageUtil.error("复制失败，内容为空！")
    }
}

/**
 * @description: 将预览代码块 DOM 还原为可复制的源码文本, 避免空行占位符污染源码
 * @param preElement 代码块 pre 元素
 * @return 还原后的源码文本
 */
const normalizePreCodeCopyText = (preElement: HTMLPreElement): string => {
    const codeLines = Array.from(preElement.children).filter((element): element is HTMLElement => {
        return element instanceof HTMLElement && element.tagName.toLowerCase() === "code"
    })

    if (codeLines.length === 0) {
        return (preElement.textContent ?? "").replace(/\u00a0/g, "")
    }

    return codeLines
        .map((codeLine) => {
            if (codeLine.dataset.emptyLine === "true") {
                return ""
            }

            return (codeLine.textContent ?? "").replace(/\u00a0/g, " ")
        })
        .join("\n")
}

// 锁定/解锁页面滚动时使用的样式备份
// 说明: el-image-viewer 打开时, 若直接设置 body { overflow: hidden }, viewport 滚动条消失,
// window.innerWidth 变化, 导致 position:fixed 元素和主内容区产生左右抖动
// 解决:
// 1. html { overflow-y: scroll } 强制滚动条始终可见 → innerWidth 不变 → 无偏移
// 2. body { overflow: hidden } 阻止页面内容滚动
// 3. 拦截 wheel/touchmove 事件阻止背景滚动, 但不影响图片查看器的 JS 缩放逻辑
// 4. 注入 CSS !important 规则覆盖 el-image-viewer 内部 useLockscreen 的 width 设置
// 5. 关闭时延迟 250ms 还原, 确保 useLockscreen 200ms cleanup 先完成
let bodyOverflowBackup: string | null = null
let htmlOverflowYBackup: string | null = null
let unlockTimer: ReturnType<typeof setTimeout> | null = null
let widthOverrideStyle: HTMLStyleElement | null = null
let wheelBlocker: ((e: WheelEvent) => void) | null = null
let touchBlocker: ((e: TouchEvent) => void) | null = null

// 计算当前纵向滚动条宽度(无滚动条时返回 0)
const getScrollbarWidth = () => Math.max(0, window.innerWidth - document.documentElement.clientWidth)

// 锁定 body 滚动, 保持滚动条可见
const lockBodyScroll = () => {
    if (unlockTimer !== null) {
        clearTimeout(unlockTimer)
        unlockTimer = null
    }
    if (bodyOverflowBackup !== null) return

    bodyOverflowBackup = document.body.style.overflow
    htmlOverflowYBackup = document.documentElement.style.overflowY
    // 仅当 viewport 原本就有滚动条时, 强制 html 保持渲染(pad/PC 端)
    if (getScrollbarWidth() > 0) {
        document.documentElement.style.overflowY = "scroll"
    }
    document.body.style.overflow = "hidden"

    // 阻止滚轮/touch 事件触发背景滚动, 不影响图片查看器的 JS 缩放
    wheelBlocker = (e: WheelEvent) => e.preventDefault()
    touchBlocker = (e: TouchEvent) => e.preventDefault()
    document.addEventListener("wheel", wheelBlocker, { passive: false })
    document.addEventListener("touchmove", touchBlocker, { passive: false })

    // 注入 CSS !important 规则覆盖 useLockscreen 的 inline width 设置
    if (!widthOverrideStyle) {
        widthOverrideStyle = document.createElement("style")
        widthOverrideStyle.textContent = "body { width: auto !important }"
        document.head.appendChild(widthOverrideStyle)
    }
}

// 解锁 body 滚动
const unlockBodyScroll = () => {
    // 移除滚动拦截
    if (wheelBlocker) {
        document.removeEventListener("wheel", wheelBlocker)
        wheelBlocker = null
    }
    if (touchBlocker) {
        document.removeEventListener("touchmove", touchBlocker)
        touchBlocker = null
    }
    if (bodyOverflowBackup === null) {
        widthOverrideStyle?.remove()
        widthOverrideStyle = null
        document.body.style.overflow = ""
        document.documentElement.style.overflowY = ""
        return
    }
    const overflowToRestore = bodyOverflowBackup
    const htmlOverflowToRestore = htmlOverflowYBackup ?? ""
    bodyOverflowBackup = null
    htmlOverflowYBackup = null
    unlockTimer = setTimeout(() => {
        unlockTimer = null
        widthOverrideStyle?.remove()
        widthOverrideStyle = null
        document.body.style.overflow = overflowToRestore
        document.documentElement.style.overflowY = htmlOverflowToRestore
    }, 250)
}

// 更新图片预览
const updateImageViewer = (imgElement: HTMLImageElement) => {
    if (imgElement.src) {
        emit("show-image-viewer", shiftArray(imgUrls, imgElement.src) || [], true)
        lockBodyScroll()
    }
}

// 关闭图片预览
const closeElImageViewer = () => {
    emit("close-image-viewer", false)
    unlockBodyScroll()
}

// 文章自有 html 片段容器的标记类: 目录标题域的 DOM 边界 (bugfix 260925-03)
const PREVIEW_HTML_PART_CLASS = "preview-html-part"

// 所有的 h 标签响应式变量
const allHeadings = ref<HTMLHeadingElement[] | null>(null)
const allHeadingMap: Map<string, HeadingObject> = new Map() // 所有的 h 标签 map

/**
 * collectArticleHeadingList 收集属于文章目录域的标题元素.
 * @remarks bugfix 260925-03: 此前直接 querySelectorAll 整个预览子树, 视频播放器设置面板的
 * h3#radio-group-title 与付费内容解锁后内部 markdown 的标题 (锚点从 idx0 重新生成, 与外层撞号)
 * 一并混入观察域: 轻则 allHeadingMap 被同 id 内部标题覆盖造成高亮错位, 重则索引越过 tocHtml 域,
 * 目录面板清空高亮且折叠态回退显示"目录"; 现按片段容器边界收集, 观察域与 tocHtml 严格同源.
 * 微信预览根节点自身即文章 html 容器 (v-stable-html 直接渲染在根上), 命中标记类时按自身收集.
 * @param root - 预览根元素 (#preview 或微信预览根).
 * @returns 文章自有标题元素数组 (文档顺序).
 */
const collectArticleHeadingList = (root: HTMLElement): HTMLHeadingElement[] => {
    if (root.classList.contains(PREVIEW_HTML_PART_CLASS)) {
        return Array.from(root.querySelectorAll(ScrollElementTagHeading) as NodeListOf<HTMLHeadingElement>)
    }

    const headingList: HTMLHeadingElement[] = []
    root.querySelectorAll(`:scope > .${PREVIEW_HTML_PART_CLASS}`).forEach((fragment) => {
        headingList.push(...(fragment.querySelectorAll(ScrollElementTagHeading) as NodeListOf<HTMLHeadingElement>))
    })
    return headingList
}

// 获取所有的 h 标签函数
const getAllHeadings = () => {
    if (previewRef.value) {
        const headings = collectArticleHeadingList(previewRef.value)
        allHeadings.value = headings
        allHeadingMap.clear() // 清空 map
        headings.forEach((heading, index) => {
            const obj: HeadingObject = {
                id: heading.id,
                index: index,
                element: heading as HTMLHeadingElement,
            }
            allHeadingMap.set(heading.id, obj)
        })

        // 触发提交标题 map 事件
        emit("commit-heading-map", allHeadingMap)
    }
}

// 跳转到对应的标题
const navigateToHeading = (index: number): void => {
    if (!allHeadings.value) return

    // 获取目标标题元素
    const target = allHeadings.value[index] as HTMLHeadingElement

    // 如果目标元素不存在或者是用户手动滚动预览, 则不执行跳转
    if (!target || isUserScrollPreview) return

    // 使用不同的方法滚动到目标元素
    if (scrollMethod === "scrollIntoView") {
        myScrollTo(target, null, () => {
            emit("update-is-user-scroll", true)
        })
    } else {
        myScrollTo(target, previewRef.value, () => {
            emit("update-is-user-scroll", true)
        })
    }
}

// 标题跳转
watch(
    () => headingShowCurrentIndex,
    (newIndex) => {
        // 如果没有目录或者索引小于 0 则不执行
        if (newIndex === void 0 || newIndex < 0) return
        // 跳转目标标题
        navigateToHeading(newIndex)
    },
)

// 预览容器的 top clientHeight scrollHeight
const previewRefRectTop = ref(0)
const previewRefClientHeight = ref(0)
const previewRefScrollHeight = ref(0)

// 获取预览容器的 top clientHeight scrollHeight
const getPreviewRefRect = () => {
    if (previewRef.value) {
        previewRefRectTop.value = previewRef.value.getBoundingClientRect().top
        previewRefClientHeight.value = previewRef.value.clientHeight
        previewRefScrollHeight.value = previewRef.value.scrollHeight
    }
}

const stopFuncs: Array<() => void> = [] // 停止监听函数
const isIntersectingHeadings = ref<string[]>([]) // 交叉观察者的标题数组
const isBestMatchHeading = ref<string>("") // 最佳匹配的标题

/**
 * @description: 停止所有已注册的 IntersectionObserver 并清空缓存状态, 防止多次调用 observeHeadings 时累积大量无效 observer
 * @remarks 260925-03 后续: best-match 一并复位 — 其 id 属于旧一轮观察的 DOM (同路由切文后 allHeadingMap 已换),
 * 残留会让新周期首轮回写拿旧 id 查新 map 落空 (经 ?? 0 错误高亮首项); 复位后新周期由初始回调重建状态
 * @return void
 */
const stopAllHeadingObservers = (): void => {
    stopFuncs.forEach((stop) => stop())
    stopFuncs.length = 0
    isIntersectingHeadings.value = []
    isBestMatchHeading.value = ""
}

// 遍历 allHeadings 观察每个标题的可见性
const observeHeadings = () => {
    allHeadings.value?.forEach((headingEl) => {
        // 使用 useIntersectionObserver 对单个 heading 进行监听
        const { stop } = useIntersectionObserver(
            headingEl,
            ([entry]) => {
                // 从 isIntersectingHeadings 中移除当前标题
                const targetId = entry!.target.id
                if (entry!.isIntersecting) {
                    // bugfix 260925-03: threshold=1 时交叉比例在 1 附近反复跨越会以 isIntersecting=true 多次回调,
                    // 不去重则同一标题重复入列, 离场过滤时数组被一次性清空, best-match 落空回退索引 0 (高亮跳首项);
                    // 先移除旧记录再按进入方向插入, 保证数组始终是当前可见标题的集合
                    isIntersectingHeadings.value = isIntersectingHeadings.value.filter((id) => id !== targetId)
                    // 如果标题在视口内，设置当前标题索引
                    // intersectionRect.top === 0 表示标题顶边贴住视口顶 (向下滚动露出), 插到数组开头; 否则插到末尾
                    if (entry!.intersectionRect.top === 0) {
                        // 将元素插入到数组的开头
                        isIntersectingHeadings.value.unshift(targetId)
                    } else {
                        // 将元素插入到数组的末尾
                        isIntersectingHeadings.value.push(targetId)
                    }
                    isBestMatchHeading.value = isIntersectingHeadings.value[isIntersectingHeadings.value.length - 1]!
                } else {
                    isIntersectingHeadings.value = isIntersectingHeadings.value.filter((id) => id !== targetId)
                    // 等于数组最后一个; 数组清空 (最后一个可见标题也离场) 时保留上一个 best-match,
                    // 目录高亮停在最后经过的标题 — 旧实现会置为 undefined, 回写经 ?? 0 错误落到首项
                    const lastHeadingId = isIntersectingHeadings.value[isIntersectingHeadings.value.length - 1]
                    if (lastHeadingId !== void 0) {
                        isBestMatchHeading.value = lastHeadingId
                    }
                }

                if (isUserScrollPreview) {
                    // 260925-03 后续: 引言区初始态 (尚无任何标题进入过视口, best-match 为空) 回写 -1 表示"无当前章节",
                    // 目录清空高亮且折叠态回退"目录", 与 URL 锚点"引言区无锚点"语义对齐 (阅读页经归一化统一处理);
                    // best-match 非空而查 map 落空时仍回退 0 (域内收集后不应发生, 纯防御)
                    if (isBestMatchHeading.value === "") {
                        emit("heading-show-current", -1)
                    } else {
                        const index = allHeadingMap.get(isBestMatchHeading.value)?.index ?? 0 // 获取当前标题的索引
                        emit("heading-show-current", index)
                    }
                }
            },
            {
                root: root as unknown as HTMLElement, // 监听的根元素(Nuxt 适配: vueuse 类型收紧, window 断言为 HTMLElement)
                rootMargin, // 例如: 让在距顶部 88px 时视为未进入
                threshold, // 交叉比例阈值, 表示多少比例的元素可见时触发回调
            },
        )
        stopFuncs.push(stop) // 将停止函数存储到数组中
    })
}

const emitPayVip = (val: ContentPayType) => {
    emit("pay-vip", val)
}

const emitPaySingle = (val: ContentPayType) => {
    emit("pay-single", val)
}

// 定义 payContent 组件的事件
const payContentEmits = {
    onPayVip: emitPayVip,
    onPaySingle: emitPaySingle,
}

// 定义 payKey 组件的事件
const emitPayKey = (val: KeyRes) => {
    emit("pay-key", val)
}

// 定义 payMembership 组件的事件
const emitPayMembership = (val: MembershipRes) => {
    emit("pay-membership", val)
}

const createOrderLoadingAc = computed(() => createOrderLoading) // 创建订单加载状态
const isAdminVideoAc = computed(() => isAdminVideo) // 是否使用管理员视频接口
const payStrategyAc = computed(() => payStrategy) // 付费策略
const payRolesAc = computed(() => payRoles) // 付费角色

// 是否付费阅读
const isPaidAc = computed(() => {
    if (isShowPreviewWechat) return true // 微信预览默认已付费
    return isPaid
})

// 价格(单位: 分)
const priceAc = computed(() => {
    if (isShowPreviewWechat) return "0" // 微信预览默认价格为 0
    return price
})

const postIdAc = computed(() => postId) // 文章 ID
const videoTocAc = computed(() => videoToc) // 付费视频目录

// 监控 html 变化, 获取所有的 h 标签并挂载自定义元素
watch(
    () => contentParts.value,
    (newHtml) => {
        if (newHtml) {
            // 注意: 这里使用 nextTick, 确保 html 已经渲染完成
            // 260917-01-feedback#4: 再等一帧 (rAF) — v-stable-html 的 mounted/updated 钩子会在 flush 后
            // 整体重写内容 div 的 innerHTML (SSR 节点被替换), 直接在 nextTick 里查询标题会拿到即将
            // 被替换的游离节点, 观察器随之失效 (滚动跟随高亮/URL 同步整条链路无声断裂);
            // rAF 严格晚于同任务内的 post-flush 钩子, 保证观察的是重写后的最终节点
            nextTick(() => {
                // 260917-01-feedback#3: SSR (Node) 无 requestAnimationFrame, immediate watch 在服务端
                // 即触发并在此抛 ReferenceError (unhandledRejection + 次生 NUXT_E8003 日志序列化告警);
                // 观察器注册是纯客户端行为, 服务端跳过 — 水合时客户端 setup 同样触发 immediate watch 完成注册
                if (typeof requestAnimationFrame === "undefined") return
                requestAnimationFrame(() => {
                    // 获取标题
                    getAllHeadings()

                    // 停止旧的观察者再重新注册, 避免每次内容变化都累积大量无效 observer
                    stopAllHeadingObservers()

                    // 监听标题的可见性变化
                    observeHeadings()
                    scheduleDisplayKatexScale()
                    scheduleMermaidRender()
                    schedulePreparedCopyAfterRender()
                })
            })
        }
    },
    // 260917-01-feedback#4: SSR 数据驱动的页面 (/p/** 水合) 在本组件 setup 时 html prop 已是终值,
    // 非 immediate 的 watch 注册后不再变化永不触发, 标题观察器从未创建 — 滚动跟随高亮/URL 同步整条链路失效
    // (/page/** 因 html 空值起步的时序差异碰巧可用); immediate 保证首帧已带内容的场景同样完成观察器注册
    { immediate: true },
)

// 监控微信预览 html 变化, 在内容更新后重新计算公式缩放
watch(
    () => wechatHtml.value,
    () => {
        scheduleDisplayKatexScale()
        scheduleMermaidRender()
        schedulePreparedCopyAfterRender()
    },
)

// 监控 html 变化, 获取所有的 h 标签并挂载自定义元素
watch(
    () => isShowPreviewWechat,
    (newVal) => {
        if (newVal) {
            // 注意: 这里使用 nextTick, 确保 html 已经渲染完成
            nextTick(() => {
                // 获取标题
                getAllHeadings()

                // 停止旧的观察者再重新注册
                stopAllHeadingObservers()

                // 监听标题的可见性变化
                observeHeadings()

                // 挂载自定义元素

                // 付费下载
                mountPayContentOnCustomElements(
                    previewRef.value as HTMLElement,
                    Names.PayDownload,
                    ContentPayType.Download,
                    createOrderLoadingAc,
                    payContentEmits,
                    isPaidAc,
                    payStrategyAc,
                    payRolesAc,
                    priceAc,
                    true, // 仅渲染 markdown 内容
                    isAdminVideoAc,
                )

                // 付费阅读
                mountPayContentOnCustomElements(
                    previewRef.value as HTMLElement,
                    Names.PayRead,
                    ContentPayType.Read,
                    createOrderLoadingAc,
                    payContentEmits,
                    isPaidAc,
                    payStrategyAc,
                    payRolesAc,
                    priceAc,
                    true, // 仅渲染 markdown 内容
                    isAdminVideoAc,
                )

                // 付费视频
                mountPayContentOnCustomElements(
                    previewRef.value as HTMLElement,
                    Names.PayVideo,
                    ContentPayType.Video,
                    createOrderLoadingAc,
                    payContentEmits,
                    isPaidAc,
                    payStrategyAc,
                    payRolesAc,
                    priceAc,
                    true, // 仅渲染 markdown 内容
                    isAdminVideoAc,
                    postIdAc,
                    videoTocAc,
                )

                // 登录查看
                mountLoginViewOnCustomElements(previewRef.value as HTMLElement, Names.LoginView, postId, isAdminVideo)

                scheduleDisplayKatexScale()
                scheduleMermaidRender()
                schedulePreparedCopyAfterRender()
            })
        }
    },
)

const { stop: stopPreviewResizeObserver } = useResizeObserver(previewRef, () => {
    scheduleDisplayKatexScale()
    scheduleMermaidRender()
    schedulePreparedCopyAfterRender()
})

// 初始化
onMounted(async () => {
    initializeCssVariable(width, height) // 初始化 css 变量

    await nextTick(() => {
        // 获取预览容器的 top 值
        getPreviewRefRect()
        scheduleDisplayKatexScale()
        scheduleMermaidRender()
        schedulePreparedCopyAfterRender()
    })
})

onUnmounted(() => {
    // 停止所有的 IntersectionObserver 监听
    stopAllHeadingObservers()

    stopPreviewResizeObserver()

    if (displayKatexScaleAnimationFrameId) {
        cancelAnimationFrame(displayKatexScaleAnimationFrameId)
    }
})

// 导出
const hasPreparedCopyCache = computed(() => preparedCopyCache.value !== null && preparedCopyCache.value.version === copyPreparationVersion)

defineExpose({
    root: previewRef,
    hasPreparedCopyCache,
    copyPreparationInFlight: computed(() => copyPreparationInFlight !== null),
})
</script>

<style lang="scss">
@use "./style.module.scss";
</style>
