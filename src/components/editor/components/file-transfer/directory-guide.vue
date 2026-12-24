<!--
 * FilePath    : blog-client\src\components\editor\components\file-transfer\directory-guide.vue
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2026 by jiaopengzi, All Rights Reserved.
 * Description : 汇总 Markdown 本地配图, 以文档为参照标明系统窗口中应选择的目录.
-->

<template>
    <div class="directory-guide">
        <div class="summary">
            共 <strong>{{ summary.total }} 张</strong>本地配图<span v-if="summary.above">，其中 <strong>{{ summary.above }} 张</strong>在上级目录</span>。
        </div>
        <div class="hierarchy">
            <div class="target">
                <FolderOpened aria-hidden="true" />
                <strong>{{ target }}</strong>
                <span class="marker"><CircleCheckFilled aria-hidden="true" />选择此处</span>
            </div>
            <div v-if="summary.parents" class="branch" :class="{ distant: summary.parents > 1 }">
                <Folder aria-hidden="true" />
                <span>文档所在文件夹</span>
            </div>
            <div class="branch document" :class="{ nested: summary.parents }">
                <Document aria-hidden="true" />
                <bdi>{{ filename }}</bdi>
            </div>
        </div>
        <div class="note">
            <component :is="upload ? Upload : Lock" aria-hidden="true" />
            <span>{{ upload ? "授权后，文档引用的本地图片将上传到本站。" : "授权后自动读取配图，仅保存在本机。" }}</span>
        </div>
        <div v-if="replace" class="note replace">
            <Warning aria-hidden="true" />
            <span>导入后将替换当前编辑内容。</span>
        </div>
    </div>
</template>

<script setup lang="ts">
import { CircleCheckFilled, Document, Folder, FolderOpened, Lock, Upload, Warning } from "@element-plus/icons-vue"
import { computed } from "vue"

import type { ImageAccessSummary } from "./file-access"

defineOptions({ name: "MarkdownDirectoryGuide" })

const props = defineProps<{ filename: string; summary: ImageAccessSummary; upload: boolean; replace: boolean }>()

// 单个文件句柄不包含父目录名称, 用相对层级指明目标, 不猜测用户的真实路径.
const target = computed(() => {
    const { parents } = props.summary
    if (!parents) return "文档所在文件夹"
    return parents === 1 ? "文档所在目录的上一级" : "从文档所在目录向上 " + parents + " 级"
})
</script>

<style scoped lang="scss">
.directory-guide {
    --accent: color-mix(in srgb, var(--jpz-color-primary) 75%, var(--jpz-text-color-primary));
    --edge: color-mix(in srgb, var(--jpz-color-primary) 22%, var(--jpz-border-color-lighter));

    svg {
        flex: none;
        width: 17px;
        height: 17px;
    }

    .summary {
        color: var(--jpz-text-color-primary);
        font-size: 15px;
        text-wrap: balance;

        strong {
            color: var(--accent);
            white-space: nowrap;
        }
    }

    .hierarchy {
        margin: 16px 0;
        padding: 6px 6px 12px;
        border: 1px solid var(--edge);
        border-radius: 12px;
    }

    .target,
    .branch,
    .marker,
    .note {
        display: flex;
        align-items: center;
        gap: 8px;
    }

    .target {
        padding: 10px 12px;
        background: var(--transfer-tint);
        border-radius: 8px;
        color: var(--accent);

        > svg {
            width: 20px;
            height: 20px;
        }
    }

    .marker {
        flex: none;
        margin-left: auto;
        gap: 4px;
        font-size: 12px;
        font-weight: 600;

        svg {
            width: 15px;
            height: 15px;
        }
    }

    .branch {
        position: relative;
        margin: 10px 10px 0 44px;
        font-size: 13px;

        &::before {
            position: absolute;
            top: -10px;
            left: -23px;
            content: "";
            width: 16px;
            height: 20px;
            border: solid var(--edge);
            border-width: 0 0 1.5px 1.5px;
            border-bottom-left-radius: 5px;
        }

        &.distant::before {
            border-left-style: dashed;
        }

        &.nested {
            margin-left: 76px;
        }
    }

    .document,
    .note {
        align-items: flex-start;
        overflow-wrap: anywhere;

        svg {
            margin-top: 2px;
            color: var(--jpz-text-color-secondary);
        }
    }

    .note {
        font-size: 13px;
    }

    .replace {
        margin-top: 5px;
        color: var(--jpz-text-color-primary);

        svg {
            color: var(--el-color-warning);
        }
    }
}
</style>
