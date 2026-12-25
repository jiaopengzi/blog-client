/**
 * FilePath    : blog-client\src\components\views\admin\component\main\app-nav\nav-item\hook.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2025 by jiaopengzi, All Rights Reserved.
 * Description : 导航项表单校验规则, 允许省略内置图标和自定义图标
 */

/* eslint-disable @typescript-eslint/no-explicit-any */

import type { FormRules } from "element-plus"
import { reactive } from "vue"
import type { Reactive } from "vue"

import { Target } from "@/api/common"
import { imageURLRequiredValidatorFunc } from "@/components/common/base-config-form"
import { checkIconKeys } from "@/components/common/icons"

import type { NavItemProps } from "./types"

/**
 * 创建导航项校验规则.
 * @param formDataResult - 当前导航草稿, 索引和父级索引需要相互校验.
 * @returns Element Plus 表单规则, 校验错误由字段回调报告.
 */
export function useNavItem(formDataResult: Reactive<NavItemProps>): { rules: FormRules<NavItemProps> } {
    const rules = reactive<FormRules<NavItemProps>>({
        index: [
            {
                required: true,
                message: "请输入索引",
                trigger: "blur",
            },
            {
                validator: (rule: any, value: any, callback: any) => {
                    // 判断是否与 parentIndex 重复
                    if (value === formDataResult.parentIndex) {
                        callback(new Error("不能与父索引重复"))
                    } else if (!/^\d+$/.test(value)) {
                        callback(new Error("请输入大于等于 0 的整数"))
                    } else {
                        callback()
                    }
                },
                trigger: "blur",
            },
        ],
        text: [
            {
                required: true,
                message: "请输入文字",
                whitespace: true,
                trigger: "blur",
            },
        ],
        href: [
            {
                required: true,
                message: "请输入目的",
                whitespace: true,
                trigger: "blur",
            },
        ],
        target: [
            {
                required: false,
                trigger: "blur",
            },
            {
                validator: (rule: any, value: any, callback: any) => {
                    // 判断是否在 Target 中
                    if (value === "" || value === null || value === undefined) {
                        callback()
                    } else if (!Object.values(Target).includes(value)) {
                        // 将 Target 的值拼接成字符串
                        const targetValues = Object.values(Target).join(" | ")
                        callback(new Error(`请输入正确的打开方式: ${targetValues}`))
                    } else {
                        callback()
                    }
                },
                trigger: "blur",
            },
        ],
        parentIndex: [
            {
                required: false,
                trigger: "blur",
            },
            {
                validator: (rule: any, value: any, callback: any) => {
                    // 判断是否与 index 重复
                    if (value === "" || value === null || value === undefined) {
                        callback()
                    } else if (value === formDataResult.index) {
                        callback(new Error("不能与索引重复"))
                    } else if (!/^\d+$/.test(value)) {
                        callback(new Error("请输入大于等于 0 的整数"))
                    } else {
                        callback()
                    }
                },
                trigger: "blur",
            },
        ],
        "icon.name": [
            {
                validator: (rule: any, value: any, callback: any) => {
                    if (value && !checkIconKeys(value)) {
                        callback(new Error("请输入正确的内置图标"))
                    } else {
                        callback()
                    }
                },
                trigger: "blur",
            },
        ],
        "icon.src": [
            {
                // 旧配置可能没有 src, 公共图片校验器用空字符串表示未配置.
                validator: (rule, value, callback) => imageURLRequiredValidatorFunc(rule, value ?? "", callback),
                trigger: "blur",
            },
        ],
    })

    return {
        rules,
    }
}
