/**
 * FilePath    : blog-client\src\components\player\utils.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2025 by jiaopengzi, All Rights Reserved.
 * Description : 播放器默认状态与按文章权限加载的字幕资源
 */

import { ResponseCode } from "@/api/response"
import { getSubtitlesAPI, type Subtitles as SubtitlesRes } from "@/api/video/getSubtitles"

import type { LanguageKey, LogoWatermark, PlayerState, Subtitles, SubtitlesItem, TextWatermark } from "./types"
import { Language, MediaTypes, PlaybackRate, PlayLevelLabel, PlayStatus } from "./types"

/**
 * 创建默认播放器属性
 *
 * @returns {PlayerState} - 返回默认播放器属性
 */
export const createDefaultPlayerState = (): PlayerState => ({
    timerId: null,
    mediaType: MediaTypes.HLS,
    videoID: "",
    src: "",
    poster: "",
    playStatus: PlayStatus.STOPPED,
    playProgress: { currentTime: 0, duration: 0, isDragging: false },
    isWebFullScreen: false,
    isFullScreen: false,
    playLevel: {
        level: PlayLevelLabel.FULL_HD_1080P,
        allLevels: {},
    },
    playbackRate: PlaybackRate.NORMAL,
    volume: {
        volume: 50,
        muted: false,
        lastVolume: 50,
    },
    showControlBar: true,
    useVideoControls: false,
    isPictureInPicture: false,
    size: { width: 720, height: 405 },
    isMobile: false,
    isLoop: false,
    textWatermark: {
        content: "jiaopengzi.com",
        style: {
            color: "red",
            fontSize: "12px",
        },
    },
    logoWatermark: {
        imgUrl: "",
        style: {
            height: "32px",
            top: "16px",
            right: "24px",
        },
    },
    autoPlay: false,
    isUserInput: false,
    subtitles: {
        selectedSubtitlesLanguage: "disabled",
    },
    localVideoSubtitlesURLs: [],
    isIphone: false,
    isShortcutKey: false,
    showError: false,
    errMsg: "",
    isAdmin: false,
    hasToc: false,
    isShowToc: false,
    postId: "",
})

/**
 * 根据视频的哈希 ID 创建字幕对象
 *
 * @param {string} videoHashId - 视频的哈希 ID
 * @param playerState - 持有本次新建的 Blob URL, 供切换或卸载时释放.
 * @param postId - 前台播放的文章 ID, 管理员预览没有文章上下文.
 * @returns 请求失败或无字幕时返回空对象, 成功时默认关闭字幕.
 */
export const createSubtitlesByVideoHashId = async (
    videoHashId: string | null | undefined | "",
    playerState: Pick<PlayerState, "localVideoSubtitlesURLs">,
    postId?: string,
): Promise<Subtitles> => {
    // 如果没有指定哈希 ID, 则返回空字幕对象
    if (!videoHashId) return {}

    let subtitlesRes: SubtitlesRes = {}

    try {
        const response = await getSubtitlesAPI(videoHashId, postId)

        // 如果请求失败, 则返回空字幕对象
        if (response.data.code !== ResponseCode.GetVideoSubtitlesSuccess) return {}

        // 如果没有字幕数据, 则返回空字幕对象
        if (!response.data.data) return {}

        subtitlesRes = response.data.data
    } catch {
        return {}
    }

    const subtitles: Subtitles = {
        availableSubtitles: {},
        selectedSubtitlesLanguage: "disabled",
    }

    const languages = Object.keys(subtitlesRes) as Array<LanguageKey>

    // 遍历字幕语言列表构造字幕对象
    for (const subtitlesLanguage of languages) {
        // 构造本地 URL
        const subtitlesBlob = new Blob([subtitlesRes[subtitlesLanguage]!.subtitles], {
            type: "text/vtt",
        })

        const subtitlesURL = URL.createObjectURL(subtitlesBlob)
        playerState.localVideoSubtitlesURLs.push(subtitlesURL) // 保存 URL 引用

        const item: SubtitlesItem = {
            label: Language[subtitlesLanguage as LanguageKey], // 字幕标签, 例如 'English', '中文' 等
            src: subtitlesURL, // 字幕文件的 URL
        }

        subtitles.availableSubtitles![subtitlesLanguage as LanguageKey] = item
    }

    return subtitles
}

/**
 * @description: 根据视频高度获取视频质量标签, 高度小于最小值时, 返回最小值, 大于最大值时, 返回最大值, 否则返回小于等于当前高度的最大值
 * @param height 视频高度
 * @return 返回视频质量标签
 */
export const getVideoQualityLabel = (height: number): string => {
    const VideoQualityLabels: Record<number, string> = {
        4320: PlayLevelLabel.ULTRA_HD_8K,
        2160: PlayLevelLabel.ULTRA_HD_4K,
        1440: PlayLevelLabel.QHD_2K,
        1080: PlayLevelLabel.FULL_HD_1080P,
        720: PlayLevelLabel.HD_720P,
        480: PlayLevelLabel.SD_480P,
        360: PlayLevelLabel.LD_360P,
        240: PlayLevelLabel.LOW_240P,
    }
    // 升序排列
    const heights = Object.keys(VideoQualityLabels)
        .map(Number)
        // oxlint-disable-next-line unicorn/no-array-sort
        .sort((a, b) => a - b)
    // 高度小于最小值时, 返回最小值, 大于最大值时, 返回最大值, 否则返回小于等于当前高度的最大值
    let closest = heights[0]

    for (const h of heights) {
        if (h - height >= 0) {
            closest = h
            return VideoQualityLabels[closest]!
        }
    }
    return VideoQualityLabels[closest!]!
}

/**
 * @description: 默认图片水印配置
 * @param imgUrl 图片地址
 * @return  返回图片水印对象
 */
export const defaultLogoWatermark = (
    imgUrl: string,
    style: Partial<CSSStyleDeclaration> = {
        height: "32px",
        top: "16px",
        right: "24px",
    },
): LogoWatermark => {
    const logoWatermark: LogoWatermark = {
        imgUrl: imgUrl,
        style,
    }

    return logoWatermark
}

/**
 * @description: 默认文字水印配置
 * @param text 文字内容
 * @return  返回文字水印对象
 */
export const defaultTextWatermark = (
    text: string,
    style: Partial<CSSStyleDeclaration> = {
        color: "red",
        fontSize: "12px",
    },
): TextWatermark => {
    const textWatermark: TextWatermark = {
        content: text,
        style,
    }

    return textWatermark
}
