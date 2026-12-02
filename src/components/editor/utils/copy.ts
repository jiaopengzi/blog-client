/**
 * FilePath    : blog-client\src\components\editor\utils\copy.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2026 by jiaopengzi, All Rights Reserved.
 * Description : 复制流水线与 KaTeX/mermaid 图片捕获, 排除预览高度调节控件
 */

import { snapdom } from "@zumer/snapdom"

import { copyHtml } from "@/utils/clipboard"
import { escapeWhitespaceInHtmlContent } from "@/utils/escape"
import { HasParentByClass } from "@/utils/getParentByClass"
import { MessageUtil } from "@/utils/message"
import { inlineLocalImagesForCopy } from "@/utils/mdLocalImage"
import { htmlTagReplace } from "@/utils/tagReplace"
import { MERMAID_CAPTURE_PADDING, MERMAID_CONTAINER_SELECTOR, MERMAID_SOURCE_CLASS, MERMAID_SVG_CLASS } from "@/pkg/mermaid"

import { applyInlineStylesInBatches, getCssStyleRules, getSortedStyleSheets } from "./css-inline"
import { removePreviewResizeControls } from "./previewResize"
import type { KatexCaptureContext, KatexImageCacheEntry, MermaidCaptureContext, MermaidImageCacheEntry } from "../types"

const WECHAT_LIST_PADDING_LEFT_CLASS = "list-paddingleft-1"
const WECHAT_UNORDERED_LIST_STYLE_TYPES = ["disc", "circle", "square"] as const
const TASK_LIST_COPY_ICON_GAP = 0.5

const DEFAULT_COPY_LIST_STYLE = {
    paragraphIndent: 2,
    textOffset: 1.28,
    taskListIconWidth: 1,
} as const

// katex 锚点上下内边距配置(单位: px, 根据实际情况调整, 主要是为了避免部分字形被 snapdom 裁掉)
export const KATEX_CAPTURE_PADDING = {
    inline: {
        top: 6,
        bottom: 6,
    },
    display: {
        top: 8,
        bottom: 8,
    },
} as const

// 拷贝流水线两次 yield 之间处理的元素数量
export const COPY_PIPELINE_YIELD_INTERVAL = 20

// katex 图片缓存, 键为公式的 HTML 内容和截图尺寸的 JSON 字符串, 值为包含图片 src 和尺寸信息的对象
export const katexImageCache = new Map<string, KatexImageCacheEntry>()

/**
 * @description: 将 katex 公式转成图片 为了微信预览
 * @param container 预览容器
 * @param className katex 公式根节点的类名
 */
export async function katexToImage(container: HTMLElement, className: string = "katex"): Promise<void> {
    const katexElements = getKatexElements(container, className)

    await waitForDocumentFontsReady()

    await katexElements.reduce<Promise<void>>((previousTask, katex, index) => {
        return previousTask.then(async () => {
            if (index > 0 && index % COPY_PIPELINE_YIELD_INTERVAL === 0) {
                await waitForNextRenderFrame()
            }

            const captureContext = createKatexCaptureContext(katex)

            try {
                const cacheKey = getKatexImageCacheKey(katex, captureContext)
                const img = await getCachedOrCapturedImage(katexImageCache, cacheKey, captureContext, createKatexImageFromCapture)

                applyKatexImageStyle(img, captureContext)
                katex.parentNode?.replaceChild(img, katex)
            } finally {
                captureContext.wrapper.remove()
            }
        })
    }, Promise.resolve())
}

/**
 * @description: 等待当前文档字体资源进入稳定状态, 降低批量公式截图时的排版抖动.
 * @return void.
 */
export async function waitForDocumentFontsReady(): Promise<void> {
    if (typeof document === "undefined" || !("fonts" in document)) {
        return
    }

    await document.fonts.ready
}

/**
 * @description: 等待下一帧渲染时机, 用于在批量复制流程中主动让出主线程.
 * @return 下一帧到来后结束的 Promise.
 */
export function waitForNextRenderFrame(): Promise<void> {
    return new Promise((resolve) => {
        if (typeof window !== "undefined" && "requestAnimationFrame" in window) {
            window.requestAnimationFrame(() => resolve())
            return
        }

        setTimeout(resolve, 0)
    })
}

type CopyCaptureContext = KatexCaptureContext | MermaidCaptureContext
type CopyImageCacheEntry = KatexImageCacheEntry | MermaidImageCacheEntry

interface CaptureWrapperPadding {
    top: number
    right: number
    bottom: number
    left: number
}

/**
 * @description: 将离屏测量矩形归一化为截图上下文使用的整数尺寸.
 * @param captureRect 离屏包裹容器的测量矩形.
 * @return 向上取整后的宽高.
 */
function getCaptureDimensions(captureRect: DOMRect): { width: number; height: number } {
    return {
        width: Math.max(1, Math.ceil(captureRect.width)),
        height: Math.max(1, Math.ceil(captureRect.height)),
    }
}

/**
 * @description: 统一设置离屏截图包裹容器的基础样式与安全边距.
 * @param wrapper 离屏包裹容器.
 * @param padding 四周安全边距.
 * @return void.
 */
function applyDetachedCaptureWrapperStyle(wrapper: HTMLDivElement, padding: CaptureWrapperPadding): void {
    wrapper.style.position = "fixed"
    wrapper.style.left = "-99999px"
    wrapper.style.top = "0"
    wrapper.style.display = "inline-block"
    wrapper.style.boxSizing = "content-box"
    wrapper.style.padding = `${padding.top}px ${padding.right}px ${padding.bottom}px ${padding.left}px`
    wrapper.style.margin = "0"
    wrapper.style.border = "0"
    wrapper.style.background = "transparent"
    wrapper.style.overflow = "visible"
    wrapper.style.pointerEvents = "none"
}

/**
 * @description: 为待截图节点创建统一的离屏克隆布局, 供后续测量与 snapdom 截图复用.
 * @remarks 这里复用 applyKatexCaptureContextStyle 冻结关键继承样式, 避免节点脱离原容器后字体与行高回退.
 * @param sourceElement 原始待截图节点.
 * @param padding 四周安全边距.
 * @return 包含包裹容器与测量矩形的结果.
 */
function createDetachedCaptureLayout(sourceElement: HTMLElement, padding: CaptureWrapperPadding): { wrapper: HTMLDivElement; captureRect: DOMRect } {
    const wrapper = document.createElement("div")
    const captureClone = sourceElement.cloneNode(true) as HTMLElement

    applyKatexCaptureContextStyle(sourceElement, wrapper, captureClone)
    applyDetachedCaptureWrapperStyle(wrapper, padding)

    captureClone.style.margin = "0"
    captureClone.style.overflow = "visible"
    wrapper.appendChild(captureClone)
    document.body.appendChild(wrapper)

    return {
        wrapper,
        captureRect: wrapper.getBoundingClientRect(),
    }
}

/**
 * @description: 基于离屏截图上下文生成 PNG 图片.
 * @remarks issue https://github.com/zumerlab/snapdom/issues/474 已经修复.
 *          reconcile: true 逐盒对齐真实 DOM 尺寸, 同时消除 inline 文本与图表文本的 re-wrap 警告.
 * @param captureContext 通用截图上下文.
 * @param backgroundColor 输出 PNG 的底色.
 * @return 截图生成的图片元素.
 */
async function createPngImageFromCaptureContext(captureContext: CopyCaptureContext, backgroundColor: string): Promise<HTMLImageElement> {
    const snap = await snapdom(captureContext.wrapper, {
        embedFonts: true,
        reconcile: true,
    })

    return snap.toPng({
        scale: 3,
        backgroundColor,
        width: captureContext.width,
        height: captureContext.height,
    })
}

/**
 * @description: 根据缓存的截图结果恢复图片节点.
 * @param cacheEntry 已缓存的截图图片信息.
 * @return 可直接替换原节点的图片元素.
 */
function createCaptureImageElementFromCache(cacheEntry: CopyImageCacheEntry): HTMLImageElement {
    const img = document.createElement("img")
    img.src = cacheEntry.src
    img.width = cacheEntry.width
    img.height = cacheEntry.height
    return img
}

/**
 * @description: 从截图结果构建可写入缓存的公共条目.
 * @param img 已生成的图片节点.
 * @param captureContext 当前截图上下文.
 * @return 可缓存条目; 若图片缺少 src 则返回 null.
 */
function buildCaptureImageCacheEntry(img: HTMLImageElement, captureContext: CopyCaptureContext): CopyImageCacheEntry | null {
    if (!img.src) {
        return null
    }

    return {
        src: img.src,
        width: captureContext.width,
        height: captureContext.height,
    }
}

/**
 * @description: 优先从缓存恢复截图图片, 未命中时再执行截图并回填缓存.
 * @param cacheMap 当前类型的截图缓存.
 * @param cacheKey 当前节点的缓存键.
 * @param captureContext 当前截图上下文.
 * @param createImageFromCapture 未命中缓存时的截图函数.
 * @return 可直接替换原节点的图片元素.
 */
async function getCachedOrCapturedImage<TCaptureContext extends CopyCaptureContext, TCacheEntry extends CopyImageCacheEntry>(
    cacheMap: Map<string, TCacheEntry>,
    cacheKey: string,
    captureContext: TCaptureContext,
    createImageFromCapture: (captureContext: TCaptureContext) => Promise<HTMLImageElement>,
): Promise<HTMLImageElement> {
    const cachedImage = cacheMap.get(cacheKey)

    if (cachedImage) {
        return createCaptureImageElementFromCache(cachedImage)
    }

    const img = await createImageFromCapture(captureContext)
    const cacheEntry = buildCaptureImageCacheEntry(img, captureContext)

    if (cacheEntry) {
        cacheMap.set(cacheKey, cacheEntry as TCacheEntry)
    }

    return img
}

/**
 * @description: 获取容器中的所有 KaTeX 根节点.
 * @param container 预览容器.
 * @param className KaTeX 根节点类名.
 * @return KaTeX 根节点数组.
 */
export function getKatexElements(container: HTMLElement, className: string): HTMLElement[] {
    return Array.from(container.getElementsByClassName(className)).filter((element): element is HTMLElement => element instanceof HTMLElement)
}

/**
 * @description: 构建 KaTeX 截图所需的离屏包裹容器, 并计算最终截图尺寸.
 * @param katex KaTeX 根节点.
 * @return 截图上下文.
 */
export function createKatexCaptureContext(katex: HTMLElement): KatexCaptureContext {
    const capturePadding = getKatexCapturePadding(HasParentByClass(katex, "katex-display"))

    /**
     * KaTeX 的部分字形会在视觉上超出元素本身的高度.
     * 直接按原节点尺寸截图时, snapdom 会把这些超出的部分裁掉.
     * 这里通过临时包裹容器补一层上下安全边距, 再对包裹容器截图.
     */
    const { wrapper, captureRect } = createDetachedCaptureLayout(katex, {
        top: capturePadding.top,
        right: 0,
        bottom: capturePadding.bottom,
        left: 0,
    })
    const { width, height } = getCaptureDimensions(captureRect)

    return {
        wrapper,
        width,
        height,
    }
}

/**
 * @description: 将原始 KaTeX 根节点的关键计算样式冻结到离屏截图上下文中, 避免脱离预览容器后布局失真.
 * @param katex 原始 KaTeX 根节点.
 * @param wrapper 离屏截图包裹容器.
 * @param captureClone 用于截图的 KaTeX 克隆节点.
 * @return void.
 */
export function applyKatexCaptureContextStyle(katex: HTMLElement, wrapper: HTMLDivElement, captureClone: HTMLElement): void {
    const computedStyle = getComputedStyle(katex)
    const inheritedProperties = ["font-size", "line-height", "font-family", "font-weight", "font-style", "letter-spacing", "color"]

    inheritedProperties.forEach((property) => {
        const value = computedStyle.getPropertyValue(property)
        if (!value) {
            return
        }

        wrapper.style.setProperty(property, value)
        captureClone.style.setProperty(property, value)
    })
}

/**
 * @description: 基于离屏截图上下文生成 KaTeX 图片.
 * @param captureContext KaTeX 截图上下文.
 * @return 截图生成的图片元素.
 */
export async function createKatexImageFromCapture(captureContext: KatexCaptureContext): Promise<HTMLImageElement> {
    return createPngImageFromCaptureContext(captureContext, "#ffffff00")
}

/**
 * @description: 应用 KaTeX 截图图片的展示样式.
 * @param img 截图得到的图片元素.
 * @param captureContext KaTeX 截图上下文.
 * @return void.
 */
export function applyKatexImageStyle(img: HTMLImageElement, captureContext: KatexCaptureContext): void {
    img.style.width = `${captureContext.width}px`
    img.style.height = `${captureContext.height}px`
    img.style.display = "inline-block"
    img.style.verticalAlign = "bottom"
    img.style.objectFit = "contain"
    img.style.margin = "0"
    img.style.padding = "0"
}

/**
 * @description: 生成 KaTeX 图片缓存键, 复用相同公式与尺寸的截图结果.
 * @param katex KaTeX 根节点.
 * @param captureContext 当前截图上下文.
 * @return 缓存键字符串.
 */
export function getKatexImageCacheKey(katex: HTMLElement, captureContext: KatexCaptureContext): string {
    // 使用公式 DOM 片段和最终截图尺寸作为缓存键, 避免同一公式在重复预生成时反复截图.
    return JSON.stringify({
        html: katex.innerHTML,
        className: katex.className,
        width: captureContext.width,
        height: captureContext.height,
    })
}

/**
 * @description: 根据缓存的截图结果恢复图片节点.
 * @param cacheEntry 已缓存的 KaTeX 图片信息.
 * @return 可直接替换公式节点的图片元素.
 */
export function createKatexImageFromCache(cacheEntry: KatexImageCacheEntry): HTMLImageElement {
    return createCaptureImageElementFromCache(cacheEntry)
}

/**
 * @description: 缓存 KaTeX 图片结果, 供后续复制预生成复用.
 * @param cacheKey 当前公式的缓存键.
 * @param img 已生成的图片节点.
 * @param captureContext 当前截图上下文.
 * @return void.
 */
export function cacheKatexImage(cacheKey: string, img: HTMLImageElement, captureContext: KatexCaptureContext): void {
    const cacheEntry = buildCaptureImageCacheEntry(img, captureContext)

    if (cacheEntry) {
        katexImageCache.set(cacheKey, cacheEntry)
    }
}

/**
 * @description: 获取 KaTeX 截图时使用的上下安全边距配置.
 * @param isKatexDisplay 是否为行间公式.
 * @return 上下安全边距.
 */
export function getKatexCapturePadding(isKatexDisplay: boolean): { top: number; bottom: number } {
    return isKatexDisplay ? KATEX_CAPTURE_PADDING.display : KATEX_CAPTURE_PADDING.inline
}

// mermaid 图表图片缓存, 键为图表 SVG 内容与截图尺寸的 JSON 字符串, 值为包含图片 src 和尺寸信息的对象 (260917-01)
export const mermaidImageCache = new Map<string, MermaidImageCacheEntry>()

/**
 * @description: 将渲染成功的 mermaid 图表转成图片 为了微信预览.
 * @remarks 参照 katexToImage 流水线; 仅处理 data-mermaid-status="rendered" 的容器,
 *          error/empty/pending 容器保持源码降级展示, 不参与截图.
 * @param container 复制克隆容器.
 */
export async function mermaidToImage(container: HTMLElement): Promise<void> {
    const mermaidContainers = getRenderedMermaidContainers(container)

    if (mermaidContainers.length === 0) {
        return
    }

    await waitForDocumentFontsReady()

    await mermaidContainers.reduce<Promise<void>>((previousTask, mermaidContainer, index) => {
        return previousTask.then(async () => {
            if (index > 0 && index % COPY_PIPELINE_YIELD_INTERVAL === 0) {
                await waitForNextRenderFrame()
            }

            const svgHolder = mermaidContainer.querySelector(`:scope > .${MERMAID_SVG_CLASS}`)
            if (!(svgHolder instanceof HTMLElement)) {
                return
            }

            const captureContext = createMermaidCaptureContext(svgHolder)

            try {
                if (!captureContext) {
                    return
                }

                const cacheKey = getMermaidImageCacheKey(svgHolder, captureContext)
                const img = await getCachedOrCapturedImage(mermaidImageCache, cacheKey, captureContext, createMermaidImageFromCapture)

                applyMermaidImageStyle(img, captureContext)

                // 源码 pre 与复制按钮保留在 DOM 并以内联 display:none 隐藏 (微信会剥离外部样式表);
                // 不做 remove 以保证样式内联的子节点索引配对不失衡 (同 katex 的 1:1 替换原则);
                // 微信 staging 源中按钮已被 htmlHandleCopyBtns 正则剔除, 此处仅兜底直复制预览节点的场景
                const sourceElement = mermaidContainer.querySelector(`:scope > .${MERMAID_SOURCE_CLASS}`)
                if (sourceElement instanceof HTMLElement) {
                    sourceElement.style.display = "none"
                }
                const copyButton = mermaidContainer.querySelector(":scope > .jpz-mermaid-copy-button")
                if (copyButton instanceof HTMLElement) {
                    copyButton.style.display = "none"
                }
                svgHolder.parentNode?.replaceChild(img, svgHolder)
            } finally {
                captureContext?.wrapper.remove()
            }
        })
    }, Promise.resolve())
}

/**
 * @description: 获取容器中已渲染成功的 mermaid 容器.
 * @param container 复制克隆容器.
 * @return 已渲染成功的 mermaid 容器数组.
 */
export function getRenderedMermaidContainers(container: HTMLElement): HTMLElement[] {
    return Array.from(container.querySelectorAll<HTMLElement>(`${MERMAID_CONTAINER_SELECTOR}[data-mermaid-status="rendered"]`))
}

/**
 * @description: 构建 mermaid 截图所需的离屏包裹容器, 并计算最终截图尺寸.
 * @remarks 样式冻结复用 katex 的实现 (applyKatexCaptureContextStyle 为通用继承属性冻结),
 *          避免 SVG 文本脱离预览容器后字体回退; 四周补安全边距防止外框溢出笔画被 snapdom 裁掉.
 * @param svgHolder mermaid SVG 挂载节点.
 * @return 截图上下文; 尺寸退化 (宽度小于 2px) 时返回 null 表示放弃该图表的图片化.
 */
export function createMermaidCaptureContext(svgHolder: HTMLElement): MermaidCaptureContext | null {
    const { wrapper, captureRect } = createDetachedCaptureLayout(svgHolder, MERMAID_CAPTURE_PADDING)

    // 宽度退化为 0 说明该 svg 在离屏环境中无法测出布局 (如 width:100% 场景), 放弃图片化避免产出 1px 坏图
    if (captureRect.width < 2) {
        wrapper.remove()
        return null
    }

    const { width, height } = getCaptureDimensions(captureRect)

    return {
        wrapper,
        width,
        height,
    }
}

/**
 * @description: 读取当前站点正文背景色作为 mermaid 截图底色.
 * @remarks 暗色主题下图表文字为浅色, 透明底粘贴到微信白底编辑器会隐形, 需要自带底色.
 * @return 可用的背景色字符串, 读取失败回退白色.
 */
export function getMermaidCaptureBackgroundColor(): string {
    if (typeof document === "undefined") {
        return "#ffffff"
    }

    const value = getComputedStyle(document.documentElement).getPropertyValue("--jpz-bg-color").trim()
    return value || "#ffffff"
}

/**
 * @description: 基于离屏截图上下文生成 mermaid 图片.
 * @param captureContext mermaid 截图上下文.
 * @return 截图生成的图片元素.
 */
export async function createMermaidImageFromCapture(captureContext: MermaidCaptureContext): Promise<HTMLImageElement> {
    return createPngImageFromCaptureContext(captureContext, getMermaidCaptureBackgroundColor())
}

/**
 * @description: 应用 mermaid 截图图片的展示样式.
 * @remarks 与 katex 不同, 图表宽度可能超过微信编辑器宽度, 采用 width+max-width+height:auto 组合自适应缩放.
 * @param img 截图得到的图片元素.
 * @param captureContext mermaid 截图上下文.
 * @return void.
 */
export function applyMermaidImageStyle(img: HTMLImageElement, captureContext: MermaidCaptureContext): void {
    img.style.width = `${captureContext.width}px`
    img.style.maxWidth = "100%"
    img.style.height = "auto"
    img.style.display = "block"
    img.style.margin = "0 auto"
    img.style.padding = "0"
    img.style.border = "0"
}

/**
 * @description: 生成 mermaid 图片缓存键, 复用相同图表与尺寸的截图结果.
 * @param svgHolder mermaid SVG 挂载节点.
 * @param captureContext 当前截图上下文.
 * @return 缓存键字符串.
 */
export function getMermaidImageCacheKey(svgHolder: HTMLElement, captureContext: MermaidCaptureContext): string {
    // 底色参与缓存键: 明暗主题切换后同一图表需要重新截图
    return JSON.stringify({
        svg: svgHolder.innerHTML,
        width: captureContext.width,
        height: captureContext.height,
        backgroundColor: getMermaidCaptureBackgroundColor(),
    })
}

/**
 * @description: 根据缓存的截图结果恢复 mermaid 图片节点.
 * @param cacheEntry 已缓存的 mermaid 图片信息.
 * @return 可直接替换挂载节点的图片元素.
 */
export function createMermaidImageFromCache(cacheEntry: MermaidImageCacheEntry): HTMLImageElement {
    return createCaptureImageElementFromCache(cacheEntry)
}

/**
 * @description: 缓存 mermaid 图片结果, 供后续复制预生成复用.
 * @param cacheKey 当前图表的缓存键.
 * @param img 已生成的图片节点.
 * @param captureContext 当前截图上下文.
 * @return void.
 */
export function cacheMermaidImage(cacheKey: string, img: HTMLImageElement, captureContext: MermaidCaptureContext): void {
    const cacheEntry = buildCaptureImageCacheEntry(img, captureContext)

    if (cacheEntry) {
        mermaidImageCache.set(cacheKey, cacheEntry)
    }
}

/**
 * @description: 重置行间公式的字号缩放, 便于重新测量实际宽度.
 * @param formulaElement KaTeX 行间公式元素.
 * @return void.
 */
export function resetDisplayKatexFontSize(formulaElement: HTMLElement): void {
    formulaElement.style.removeProperty("font-size")
}

/**
 * @description: 按父容器宽度缩放超长行间公式, 避免在任意窄容器中被截断.
 * 参考: https://kexue.fm/archives/10474
 * @param container 预览容器.
 * @return void.
 */
export function scaleDisplayKatexByFontSize(container: HTMLElement): void {
    const formulaElements = container.querySelectorAll(".katex-display > .katex")

    formulaElements.forEach((formulaElement) => {
        if (!(formulaElement instanceof HTMLElement)) return

        resetDisplayKatexFontSize(formulaElement)

        const displayElement = formulaElement.parentElement
        const parentWidth = displayElement?.parentElement?.clientWidth || displayElement?.clientWidth || 0
        const formulaWidth = formulaElement.offsetWidth

        if (!parentWidth || !formulaWidth || formulaWidth <= parentWidth) {
            return
        }

        const fontSizePercent = Number(((parentWidth * 100) / formulaWidth).toFixed(2))
        formulaElement.style.setProperty("font-size", `${fontSizePercent}%`)
    })
}

/**
 * @description: 创建承载克隆节点的离屏临时容器, 用于应用样式与执行截图转换.
 * @param clonedElement 克隆后的预览节点.
 * @return 离屏临时容器.
 */
export function createDetachedCopyContainer(clonedElement: HTMLElement): HTMLDivElement {
    const container = document.createElement("div")

    container.style.position = "fixed"
    container.style.left = "-99999px"
    container.style.top = "0"
    container.style.opacity = "0"
    container.style.pointerEvents = "none"
    container.style.overflow = "hidden"
    container.appendChild(clonedElement)
    document.body.appendChild(container)

    return container
}

/**
 * @description: 判断当前页面是否为浏览器认可的本地可信访问地址.
 * @param hostname 当前页面主机名.
 * @return 是否为 localhost 或本地回环地址.
 */
export function isTrustedLocalHost(hostname: string): boolean {
    return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1"
}

/**
 * @description: 根据复制失败原因生成更友好的提示文案.
 * @param err 复制流程抛出的错误.
 * @return 面向用户的错误提示.
 */
export function getClipboardFriendlyErrorMessage(err: unknown): string {
    const hostname = typeof window !== "undefined" ? window.location.hostname : ""
    const isSecureContextUnavailable = typeof window !== "undefined" && !window.isSecureContext && !isTrustedLocalHost(hostname)

    if (isSecureContextUnavailable) {
        return "复制失败，当前页面不是安全环境。请改用 HTTPS，localhost 或 127.0.0.1 后重试。"
    }

    if (err instanceof DOMException && err.name === "NotAllowedError") {
        return "复制失败，浏览器拦截了剪贴板访问。请允许剪贴板权限后重试。"
    }

    if (err instanceof Error && err.message.includes("Modern clipboard API not supported")) {
        return "复制失败，当前浏览器对富文本复制支持不足。建议更换 Chromium 内核浏览器后重试。"
    }

    return "复制失败，请稍后重试。如仍失败，请改用 HTTPS，localhost 或 127.0.0.1 访问。"
}

/**
 * @description: 统一处理复制流水线中的错误日志与用户提示.
 * @param err 复制流程抛出的错误.
 * @return void.
 */
function handleCopyPipelineError(err: unknown): void {
    console.error("无法复制内容", err)
    MessageUtil.error(getClipboardFriendlyErrorMessage(err), 8000)
}

/**
 * @description: 复制带有自定义样式的内容(不修改原元素)
 * @param element 要复制的元素
 */
export async function copyWithCustomStyle(element: HTMLElement): Promise<void> {
    try {
        const html = await prepareCopyWithCustomStyle(element)
        await writePreparedHtmlToClipboard(html)
    } catch (err) {
        handleCopyPipelineError(err)
    }
}

/**
 * @description: 预先生成带有内联样式与 KaTeX 图片的 HTML, 便于缓存复制结果.
 * @param element 要复制的元素.
 * @return 处理后的 HTML 字符串.
 */
export async function prepareCopyWithCustomStyle(element: HTMLElement): Promise<string> {
    // 为复制目标和样式读取源各保留一份稳定快照, 避免编辑中的实时 DOM 在分批处理期间继续变化.
    const clonedElement = element.cloneNode(true) as HTMLElement
    const styleSourceElement = element.cloneNode(true) as HTMLElement
    removePreviewResizeControls(clonedElement)
    removePreviewResizeControls(styleSourceElement)

    // clonedElement 用于生成最终复制 HTML, styleSourceElement 仅用于在离屏环境中读取稳定的计算样式.
    const container = createDetachedCopyContainer(clonedElement)
    const styleSourceContainer = createDetachedCopyContainer(styleSourceElement)

    let html = ""

    try {
        // 将 KaTeX 公式转换为图片, 避免脱离预览容器后样式失真
        await katexToImage(clonedElement)

        // 将渲染成功的 mermaid 图表转换为图片, 微信编辑器不支持 svg (260917-01)
        await mermaidToImage(clonedElement)

        // /md 页本地图片为当前会话专属 blob URL, 复制到微信前必须内联, 否则外部编辑器无法读取.
        await inlineLocalImagesForCopy(clonedElement)

        // 获取用户样式表
        const cssStyleSheets = getSortedStyleSheets()
        const cssStyleRules = getCssStyleRules(cssStyleSheets)

        // 这里保留逐属性写入, 因为批量 setAttribute("style") 会明显放大最终 HTML 体积.
        await applyInlineStylesInBatches(styleSourceElement, clonedElement, cssStyleRules, waitForNextRenderFrame)

        // 将列表 marker 与 task list 图标实体化到真实 DOM, 避免微信编辑器无法解析伪元素与 counter.
        materializeListMarkersForCopy(clonedElement)

        // 提取 HTML
        html = clonedElement.innerHTML
    } finally {
        // 移除临时容器
        document.body.removeChild(container)
        document.body.removeChild(styleSourceContainer)
    }

    const normalizedHtml = normalizePreparedCopyHtml(html)

    return normalizedHtml
}

/**
 * @description: 将已准备好的 HTML 写入剪贴板.
 * @param html 已处理完成的 HTML 内容.
 * @return void.
 */
export async function writePreparedHtmlToClipboard(html: string): Promise<void> {
    try {
        const copyResult = await copyHtml(html)

        if (copyResult.method === "execCommand") {
            MessageUtil.warning("内容已复制到剪贴板，当前为兼容复制模式，富文本样式可能受浏览器限制。建议使用 HTTPS, localhost 或 127.0.0.1。", 8000)
            return
        }

        MessageUtil.success("内容已复制到剪贴板")
    } catch (err) {
        handleCopyPipelineError(err)
    }
}

/**
 * @description: 归一化复制前的 HTML 内容, 兼容微信编辑器对代码块和链接标签的要求.
 * @param html 已准备好的原始 HTML.
 * @return 归一化后的 HTML 字符串.
 */
export function normalizePreparedCopyHtml(html: string): string {
    let normalizedHtml = html

    // html 中 `<pre class="pre-code pre-code_nowrap` 替换为 `<pre class="code-snippet code-snippet_nowrap`
    // 兼容微信公众号编辑器代码块和代码片段样式
    normalizedHtml = normalizedHtml.replace(/<pre class="pre-code pre-code_nowrap/g, '<pre class="code-snippet code-snippet_nowrap')
    normalizedHtml = escapeWhitespaceInHtmlContent(normalizedHtml)

    // 将 a 标签替换为 span 标签, 防止微信编辑器自动添加链接, 保证样式不变同时不影响内容
    return htmlTagReplace(normalizedHtml, "a", "span")
}

/**
 * @description: 将列表 marker 与 task list 图标转换为真实 DOM, 便于复制到微信后继续保留版式.
 * @param container 已完成样式内联的复制容器.
 * @return void.
 */
export function materializeListMarkersForCopy(container: HTMLElement): void {
    const styleConfig = getCopyListStyleConfig(container)
    const lists = Array.from(container.querySelectorAll("ol, ul")).filter(
        (list): list is HTMLOListElement | HTMLUListElement => list instanceof HTMLOListElement || list instanceof HTMLUListElement,
    )

    lists.forEach((list) => {
        const directListItems = getDirectListItems(list)

        if (directListItems.some((listItem) => listItem.classList.contains("task-list-item"))) {
            normalizeTaskListForCopy(list, styleConfig)
            return
        }

        normalizeRegularListForCopy(list)
    })
}

/**
 * @description: 读取复制列表布局所需的 CSS 变量, 缺失时回退到默认值.
 * @param container 当前复制容器.
 * @return 列表复制样式配置.
 */
export function getCopyListStyleConfig(container: HTMLElement): {
    paragraphIndent: number
    textOffset: number
    taskListIconWidth: number
} {
    const computedStyle = getComputedStyle(container)

    return {
        paragraphIndent: parseCopyListStyleNumber(computedStyle.getPropertyValue("--preview-paragraph-indent"), DEFAULT_COPY_LIST_STYLE.paragraphIndent),
        textOffset: parseCopyListStyleNumber(computedStyle.getPropertyValue("--preview-list-text-offset"), DEFAULT_COPY_LIST_STYLE.textOffset),
        taskListIconWidth: parseCopyListStyleNumber(
            computedStyle.getPropertyValue("--preview-task-list-icon-width"),
            DEFAULT_COPY_LIST_STYLE.taskListIconWidth,
        ),
    }
}

/**
 * @description: 将 CSS 变量中的数字解析为 em 单位值, 失败时返回回退值.
 * @param rawValue 原始 CSS 变量字符串.
 * @param fallback 解析失败时的回退值.
 * @return 解析后的数字.
 */
export function parseCopyListStyleNumber(rawValue: string, fallback: number): number {
    const parsedValue = Number.parseFloat(rawValue)
    return Number.isFinite(parsedValue) ? parsedValue : fallback
}

/**
 * @description: 获取列表元素的直接子列表项, 统一过滤掉非 li 子节点.
 * @param list 当前列表元素.
 * @return 直接子列表项数组.
 */
function getDirectListItems(list: HTMLOListElement | HTMLUListElement): HTMLLIElement[] {
    return Array.from(list.children).filter((item): item is HTMLLIElement => item instanceof HTMLLIElement)
}

/**
 * @description: 将普通有序/无序列表恢复为微信可识别的原生列表结构.
 * @param list 当前列表元素.
 * @return void.
 */
export function normalizeRegularListForCopy(list: HTMLOListElement | HTMLUListElement): void {
    const listStyleType = list instanceof HTMLOListElement ? "decimal" : getWechatUnorderedListStyleType(getListNestingDepth(list))
    const directListItems = getDirectListItems(list)

    list.classList.add(WECHAT_LIST_PADDING_LEFT_CLASS)
    list.style.removeProperty("list-style")
    list.style.listStyleType = listStyleType
    list.style.listStylePosition = "outside"
    list.style.position = "static"
    list.style.paddingLeft = ""
    list.style.overflowWrap = "normal"
    list.style.removeProperty("counter-reset")

    directListItems.forEach((listItem) => {
        listItem.style.position = "static"
        listItem.style.paddingLeft = "0"
        listItem.style.listStyleType = "inherit"
        listItem.style.display = "list-item"
        listItem.style.marginLeft = "0"
        removeInlineListMarkers(listItem)
        normalizeRegularListItemContentForCopy(listItem)
        hoistNestedListsAfterListItemForWechat(list, listItem)
    })
}

/**
 * @description: 将 task list 归一化为微信可接受的"内联 svg + 正文"结构.
 * @param list 当前 task list 所在的列表元素.
 * @param styleConfig 列表复制样式配置.
 * @return void.
 */
export function normalizeTaskListForCopy(
    list: HTMLOListElement | HTMLUListElement,
    styleConfig: { paragraphIndent: number; textOffset: number; taskListIconWidth: number },
): void {
    const directListItems = getDirectListItems(list)

    list.style.removeProperty("list-style")
    list.style.listStyleType = "none"
    list.style.position = "static"

    directListItems.forEach((listItem) => {
        const iconElement = listItem.querySelector(":scope > .task-list-icon")
        if (!(iconElement instanceof SVGElement)) {
            return
        }

        removeInlineListMarkers(listItem)

        listItem.style.listStyleType = "none"
        listItem.style.display = "flex"
        listItem.style.alignItems = "center"
        listItem.style.position = "static"
        listItem.style.paddingLeft = "0"
        listItem.style.marginLeft = `${getTaskListCopyMarginLeft(styleConfig)}em`
        listItem.style.wordBreak = "break-all"

        iconElement.style.position = "static"
        iconElement.style.display = "inline-block"
        iconElement.style.width = `${styleConfig.taskListIconWidth}em`
        iconElement.style.height = `${styleConfig.taskListIconWidth}em`
        iconElement.style.transform = "none"
        iconElement.style.verticalAlign = "middle"
        iconElement.style.marginRight = `${TASK_LIST_COPY_ICON_GAP}em`
    })
}

/**
 * @description: 计算复制到微信时 task list 的左侧补偿量.
 * 关闭首行缩进后, 顶层列表 padding-left 会变成 0.
 * 如果这里仍然固定左移一个图标宽度, svg 会被离屏复制容器裁掉, 导致粘贴到微信后 marker 消失.
 * @param styleConfig 列表复制样式配置.
 * @return 需要写入 margin-left 的 em 数值.
 */
export function getTaskListCopyMarginLeft(styleConfig: { paragraphIndent: number; textOffset: number; taskListIconWidth: number }): number {
    const taskListVisualWidth = styleConfig.taskListIconWidth + TASK_LIST_COPY_ICON_GAP

    return -Math.min(styleConfig.paragraphIndent, taskListVisualWidth)
}

/**
 * @description: 移除列表项中先前可能插入的复制 marker, 保证列表归一化逻辑幂等.
 * @param listItem 当前列表项.
 * @return void.
 */
export function removeInlineListMarkers(listItem: HTMLLIElement): void {
    const inlineMarkers = listItem.querySelectorAll(":scope > .jpz-copy-list-marker, :scope > p > .jpz-copy-list-marker")
    inlineMarkers.forEach((markerElement) => markerElement.remove())
}

/**
 * @description: 将普通列表项的正文内容包装为更接近微信编辑器原生粘贴结构的 section/span 组合.
 * 这样可以把正文块和后续嵌套列表明确拆开, 避免微信把第 3 层列表误判为与第 2 层同级.
 * @param listItem 当前列表项.
 * @return void.
 */
export function normalizeRegularListItemContentForCopy(listItem: HTMLLIElement): void {
    const directChildren = Array.from(listItem.childNodes)
    let contentGroup: ChildNode[] = []

    const flushContentGroup = (referenceNode?: ChildNode | null) => {
        if (contentGroup.length === 0) {
            return
        }

        const sectionElement = createWechatListContentSection()
        const richInlineContent = hasRichInlineContentForWechat(contentGroup)
        const textContainer = richInlineContent ? sectionElement : createWechatListLeafSpan()

        if (!richInlineContent) {
            sectionElement.appendChild(textContainer)
        }

        contentGroup.forEach((childNode) => {
            if (childNode instanceof HTMLParagraphElement) {
                while (childNode.firstChild) {
                    textContainer.appendChild(childNode.firstChild)
                }
                childNode.remove()
                return
            }

            textContainer.appendChild(childNode)
        })

        listItem.insertBefore(sectionElement, referenceNode ?? null)
        contentGroup = []
    }

    directChildren.forEach((childNode) => {
        if (childNode instanceof HTMLOListElement || childNode instanceof HTMLUListElement) {
            flushContentGroup(childNode)
            return
        }

        if (childNode.nodeType === Node.TEXT_NODE && !childNode.textContent?.trim()) {
            childNode.remove()
            return
        }

        if (childNode instanceof HTMLElement && childNode.tagName === "SECTION") {
            flushContentGroup(childNode)
            normalizeWechatListSectionLeaf(childNode)
            return
        }

        contentGroup.push(childNode)
    })

    flushContentGroup()
}

/**
 * @description: 创建微信列表正文使用的 section 容器.
 * @return section 节点.
 */
export function createWechatListContentSection(): HTMLElement {
    const sectionElement = document.createElement("section")
    sectionElement.style.margin = "0"
    sectionElement.style.padding = "0"
    return sectionElement
}

/**
 * @description: 创建微信列表正文使用的 leaf span 节点.
 * @return span 节点.
 */
export function createWechatListLeafSpan(): HTMLSpanElement {
    const spanElement = document.createElement("span")
    spanElement.setAttribute("leaf", "")
    return spanElement
}

/**
 * @description: 规范已有 section 节点内部的正文结构, 确保微信粘贴时正文内容稳定落在 leaf span 中.
 * @param sectionElement 当前列表项中的 section 节点.
 * @return void.
 */
export function normalizeWechatListSectionLeaf(sectionElement: HTMLElement): void {
    if (sectionElement.querySelector(":scope > span[leaf]")) {
        return
    }

    if (hasRichInlineContentForWechat(Array.from(sectionElement.childNodes))) {
        return
    }

    const leafSpan = createWechatListLeafSpan()
    while (sectionElement.firstChild) {
        leafSpan.appendChild(sectionElement.firstChild)
    }
    sectionElement.appendChild(leafSpan)
}

/**
 * @description: 判断列表正文是否包含需要直接保留结构的富文本节点.
 * 微信编辑器在 `span[leaf]` 中会把 strong、em、mark 等行内富文本拍平成纯文本.
 * 这里命中富文本时直接保留为 section 的子节点, 让列表中的加粗、斜体、高亮、删除线等样式继续生效.
 * @param childNodes 当前待写入 section 的正文节点集合.
 * @return 若包含富文本节点则返回 true.
 */
export function hasRichInlineContentForWechat(childNodes: ChildNode[]): boolean {
    return childNodes.some((childNode) => {
        if (!(childNode instanceof HTMLElement)) {
            return false
        }

        if (isRichInlineElementForWechat(childNode)) {
            return true
        }

        return !!childNode.querySelector("strong, b, em, i, del, s, u, mark, code, sub, sup, a, img, svg, kbd, var, samp, span[style], span[class]")
    })
}

/**
 * @description: 判断单个元素是否属于需要直接保留的列表富文本节点.
 * @param element 当前正文元素.
 * @return 若元素本身会承载微信可识别的行内样式, 则返回 true.
 */
export function isRichInlineElementForWechat(element: HTMLElement): boolean {
    return element.matches("strong, b, em, i, del, s, u, mark, code, sub, sup, a, img, svg, kbd, var, samp, span[style], span[class]")
}

/**
 * @description: 将普通列表项中的直接子列表提升为父列表中的紧邻兄弟节点, 贴近微信编辑器原生列表结构.
 * 这样更深层的嵌套列表会继续挂在上一层列表内部, 避免微信粘贴时把第 3 层列表挪到第 2 层正文前面.
 * @param parentList 当前列表项所属的父列表.
 * @param listItem 当前列表项.
 * @return void.
 */
export function hoistNestedListsAfterListItemForWechat(parentList: HTMLOListElement | HTMLUListElement, listItem: HTMLLIElement): void {
    const nestedLists = Array.from(listItem.children).filter(
        (child): child is HTMLOListElement | HTMLUListElement => child instanceof HTMLOListElement || child instanceof HTMLUListElement,
    )

    if (nestedLists.length === 0) {
        return
    }

    let insertionReference = listItem.nextSibling

    nestedLists.forEach((nestedList) => {
        parentList.insertBefore(nestedList, insertionReference)
        insertionReference = nestedList.nextSibling
    })
}

/**
 * @description: 获取列表项中第一个真正参与正文排版的节点, 忽略嵌套列表与空白文本.
 * @param listItem 当前列表项.
 * @return 第一个正文节点, 若不存在则返回 null.
 */
export function getFirstContentNodeInListItem(listItem: HTMLLIElement): ChildNode | null {
    for (const childNode of Array.from(listItem.childNodes)) {
        if (childNode.nodeType === Node.TEXT_NODE && childNode.textContent?.trim()) {
            return childNode
        }

        if (childNode instanceof HTMLElement && childNode.tagName !== "OL" && childNode.tagName !== "UL") {
            return childNode
        }
    }

    return null
}

/**
 * @description: 根据无序列表嵌套深度返回复制到微信时应使用的原生 list-style-type.
 * @param depth 当前无序列表的嵌套深度.
 * @return list-style-type 字符串.
 */
export function getWechatUnorderedListStyleType(depth: number): (typeof WECHAT_UNORDERED_LIST_STYLE_TYPES)[number] {
    if (depth <= 1) {
        return WECHAT_UNORDERED_LIST_STYLE_TYPES[0]
    }

    if (depth === 2) {
        return WECHAT_UNORDERED_LIST_STYLE_TYPES[1]
    }

    return WECHAT_UNORDERED_LIST_STYLE_TYPES[2]
}

/**
 * @description: 计算当前列表在嵌套链路中的深度, 顶层列表深度为 1.
 * @param list 当前列表元素.
 * @return 嵌套深度.
 */
export function getListNestingDepth(list: HTMLOListElement | HTMLUListElement): number {
    let depth = 0
    let currentList: Element | null = list

    while (currentList instanceof HTMLOListElement || currentList instanceof HTMLUListElement) {
        depth += 1
        currentList = currentList.parentElement?.closest("ol, ul") ?? null
    }

    return depth
}
