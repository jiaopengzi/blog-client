<!--
 * FilePath    : blog-client\src\components\common\video-episode\active-animation.vue
 * Author      : jiaopengzi
 * Blog        : https://jiaopengzi.com
 * Copyright   : Copyright (c) 2026 by jiaopengzi, All Rights Reserved.
 * Description : 集数栏与目录共用的当前集动画, 颜色和位置由所在视图决定
-->

<template>
    <span class="active-animation"></span>
</template>

<script setup lang="ts">
defineOptions({ name: "EpisodeActiveAnimation" })
</script>

<style scoped>
/* 参考 https://css-loaders.com/bars/ */
.active-animation {
    width: 12px;
    height: 12px;
    --bar: no-repeat linear-gradient(currentColor 0 0);
    background:
        var(--bar) 0% 50%,
        var(--bar) 50% 50%,
        var(--bar) 100% 50%;
    animation: bars 1s infinite linear alternate;
}
@keyframes bars {
    0%,
    100% {
        background-size:
            20% 50%,
            20% 50%,
            20% 50%;
    }
    20% {
        background-size:
            20% 20%,
            20% 50%,
            20% 50%;
    }
    40% {
        background-size:
            20% 100%,
            20% 20%,
            20% 50%;
    }
    60% {
        background-size:
            20% 50%,
            20% 100%,
            20% 20%;
    }
    80% {
        background-size:
            20% 50%,
            20% 50%,
            20% 100%;
    }
}
@media (prefers-reduced-motion: reduce) {
    .active-animation {
        animation: none;
        background-size:
            20% 50%,
            20% 100%,
            20% 70%;
    }
}
</style>
