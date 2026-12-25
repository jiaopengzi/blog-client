/**
 * FilePath    : blog-client\src\components\player\components\setting\radio-group\types.ts
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2025 by jiaopengzi, All Rights Reserved.
 * Description : 播放器单选项和分段、倍速及多轨列表布局
 */

export interface RadioOption<T> {
    label?: string
    value: T
}

export interface RadioGroupProps<T> {
    layout?: "row" | "rates" | "list"
    title?: string
    options: RadioOption<T>[]
    modelValue: T
}
