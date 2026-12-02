<!--
 * FilePath    : blog-client\src\pages\setup.vue
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2026 by jiaopengzi, All Rights Reserved.
 * Description : 系统初始化与数据库配置页(服务端重启后引导注册管理员)
-->

<!--
 * 补充说明:
 * 纯 CSR(routeRules ssr:false); middleware "setup" 对齐 SPA setupMiddleware
 * (已初始化 → /not-found); 未初始化时展示 Pgsql/Redis/ES 配置表单, 提交成功后
 * 经 RestartDialog 倒计时跳转管理员注册页(SPA confirmFunc 语义)
-->

<script setup lang="ts">
// Nuxt 适配: useHead / useRouter 为 Nuxt 自动导入(@unhead/vue, vue-router 非直接依赖)
import { reactive, ref, useTemplateRef } from "vue"

import { ResponseCode } from "@/api/response"
import { setupAPI } from "@/api/setting/setup"
import AccountBackdrop from "@/components/common/account-backdrop"
import AccountFormHeader from "@/components/common/account-form-header"
import ElasticsearchForm, { type ElasticsearchFormRef } from "@/components/common/db-es"
import PgsqlForm, { type PgsqlDatabaseFormRef } from "@/components/common/db-pgsql"
import RedisForm, { type RedisDatabaseFormRef } from "@/components/common/db-redis"
import RestartDialog from "@/components/common/restart-dialog"
import { useDatabase } from "@/components/hooks/useDatabase"
import FooterStatistics from "@/components/layout/footer-statistics"
import { RouteNames } from "@/router"
import { useOptionsStore } from "@/stores/options"
import { MessageUtil } from "@/utils/message"

definePageMeta({ layout: false, name: "setup", middleware: "setup" })

defineOptions({ name: RouteNames.Setup })

useHead({
    title: "数据库配置",
})

const pgsqlFormRef = useTemplateRef<PgsqlDatabaseFormRef>("pgsqlFormRef")
const optionsStore = useOptionsStore()

const redisNodeCount = ref(1)
// 使用一个对象来存储所有 RedisForm 的 refs
const redisFormRefs = reactive<{ [key: number]: RedisDatabaseFormRef | undefined }>({})
const esFormRef = useTemplateRef<ElasticsearchFormRef>("esFormRef")

const router = useRouter()

// vue-tsc 3.3.14 会把模板属性值中的 // 误判为注释.
const accountFormLink = { href: "https://www.jiaopengzi.com", target: "_blank" }

const formWidth = 500
const labelWidth = 150

const confirmFunc = () => {
    MessageUtil.success("服务端重启完成,及时完成管理员注册！", 10000)
    router.push({ name: RouteNames.RegisterAdmin })
}

const setupSubmit = async () => {
    localStorage.clear()
    await submit()
}

const { submit, waitSeconds, isShowTimer } = useDatabase(pgsqlFormRef, redisFormRefs, esFormRef, setupAPI, ResponseCode.SetupSuccess, confirmFunc)
</script>

<template>
    <RestartDialog :is-show-timer="isShowTimer" :wait-seconds="waitSeconds" />
    <div class="page">
        <!-- 纯 CSS 背景氛围层(网格+柔光), fixed 定位会盖住普通流, 内容容器已在样式中 position:relative -->
        <AccountBackdrop />
        <div class="setup">
            <AccountFormHeader :a-tag="accountFormLink" title="数据库配置" />

            <PgsqlForm class="data-form" ref="pgsqlFormRef" :form-width="formWidth" :label-width="labelWidth" />
            <div class="redis-forms">
                <div class="redis-header">
                    <span class="redis-count">redis数量：</span>
                    <el-input-number v-model="redisNodeCount" :min="1" :max="99" />
                </div>

                <RedisForm
                    class="redis-form data-form"
                    v-for="i in redisNodeCount"
                    :key="i"
                    :ref="
                        (el) => {
                            if (el) {
                                redisFormRefs[i] = el as RedisDatabaseFormRef
                            } else {
                                delete redisFormRefs[i]
                            }
                        }
                    "
                    :node="i"
                    :form-width="formWidth"
                    :label-width="labelWidth"
                />
            </div>

            <ElasticsearchForm class="data-form" ref="esFormRef" :form-width="formWidth" :label-width="labelWidth" />

            <el-button class="submit-btn" type="primary" @click="setupSubmit">提交</el-button>
        </div>
    </div>

    <FooterStatistics v-if="optionsStore.isShowFooterStatistics" />
</template>

<style scoped lang="scss">
.page {
    height: 100%;
    width: 100vw;
}

// position:relative 保证内容叠于 fixed 背景氛围层之上
.setup {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    margin-top: 20px;
}

.redis-header {
    display: flex;
    align-items: center;
    margin: 20px;

    .redis-count {
        margin-right: 10px;
        color: var(--jpz-text-color-regular);
        font-size: 16px;
        font-weight: 700;
    }
}

.data-form {
    box-shadow: var(--jpz-box-shadow-light);
    border-radius: 12px;
    overflow: hidden;
}

.redis-form {
    margin: 20px 0;
}

.submit-btn {
    width: 100%;
    max-width: 500px;
    height: 40px;
    font-size: 15px;
    border-radius: 8px;
    letter-spacing: 2px;
    margin: 20px 0;
}
</style>
