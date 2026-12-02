#!/bin/bash
# FilePath    : blog-client\.gitalias\savetag.sh
# Author      : jiaopengzi
# Blog        : https://jiaopengzi.com
# Copyright   : Copyright (c) 2026 by jiaopengzi, All Rights Reserved.
# Description : 根据已提交的 CHANGELOG.md 为当前提交创建并推送 Git 标签.

# 用法: git savetag [--dry-run]. 请先自行提交发布资料.
# 配置: git config --local alias.savetag '!bash ./.gitalias/savetag.sh'.
# 从当前提交读取版本, 只创建并推送该版本的注释标签.

set -euo pipefail

# 输出错误并以非零退出. 参数为错误说明, 不含远端地址或传输凭据.
fail() {
    printf '错误: %s\n' "$*" >&2
    exit 1
}

# 核验目标提交和发布文件. HEAD 变化或发布文件存在未提交修改时退出.
assert_baseline() {
    local current_head
    current_head=$(git rev-parse --verify 'HEAD^{commit}') || fail '无法读取当前 HEAD.'
    [[ "$current_head" == "$HEAD_COMMIT" ]] || fail 'HEAD 已变化, 请重新核验版本.'
    [[ "$(git symbolic-ref --quiet HEAD)" == refs/heads/main ]] ||
        fail '请先将发布提交纳入 main, 再从 main 运行 git savetag.'
    if ! git --no-optional-locks diff --quiet --no-ext-diff --cached "$HEAD_COMMIT" -- "${RELEASE_FILES[@]}" ||
        ! git --no-optional-locks diff --quiet --no-ext-diff -- "${RELEASE_FILES[@]}"; then
        fail "请先提交发布文件: ${RELEASE_FILES[*]}."
    fi
}

# 检查指定远端的每个实际推送地址. 已有同名标签或查询失败时退出.
assert_remote_tag_absent() {
    local remote=$1 push_urls push_url code

    push_urls=$(git remote get-url --push --all "$remote" 2>/dev/null) ||
        fail "无法读取 $remote 的推送地址."
    [[ -n "$push_urls" ]] || fail "$remote 缺少推送地址."
    while IFS= read -r push_url; do
        if git ls-remote --exit-code --refs -- "$push_url" "$TAG_REF" >/dev/null 2>&1; then
            fail "$remote 的推送目标已存在标签 $VERSION."
        else
            code=$?
            ((code == 2)) || fail "无法核验 $remote 的标签 (Git 退出码 $code)."
        fi
    done <<< "$push_urls"
}

if (($# > 1)) || { (($# == 1)) && [[ "$1" != --dry-run ]]; }; then
    fail '用法: git savetag [--dry-run].'
fi

SCRIPT_DIR=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)
cd -- "$SCRIPT_DIR/.."
GIT_ROOT=$(git rev-parse --show-toplevel) || fail '无法定位 Git 仓库.'
[[ "$(cd -- "$GIT_ROOT" && pwd -P)" == "$(pwd -P)" ]] || fail '脚本必须位于仓库的 .gitalias 目录.'

RELEASE_FILES=(CHANGELOG.md)
REMOTES=(origin gitlab)
HEAD_COMMIT=$(git rev-parse --verify 'HEAD^{commit}') || fail '无法读取当前 HEAD.'
assert_baseline

# 从目标提交读取 CHANGELOG 的首个版本标题, 保留现有的小写 v 和 SemVer 规则.
VERSION=$(git show "$HEAD_COMMIT:CHANGELOG.md" 2>/dev/null | sed -n 's/^## \[\([^]]*\)\].*/\1/p') ||
    fail '无法读取当前提交中的 CHANGELOG.md.'
VERSION=${VERSION%%$'\n'*}
[[ -n "$VERSION" ]] || fail '无法从已提交的 CHANGELOG.md 提取版本号.'
SEMVER_RE='^v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(-(0|[1-9][0-9]*|[0-9]*[A-Za-z-][0-9A-Za-z-]*)(\.(0|[1-9][0-9]*|[0-9]*[A-Za-z-][0-9A-Za-z-]*))*)?(\+[0-9A-Za-z-]+(\.[0-9A-Za-z-]+)*)?$'
[[ "$VERSION" =~ $SEMVER_RE ]] ||
    fail "版本号 '$VERSION' 不符合要求, 请使用以小写 v 开头的 SemVer (例如 v1.2.3)."

# Nuxt 构建会重写工作区的 public/VERSION, 发布只核验目标提交中的值.
COMMITTED_VERSION=$(git show "$HEAD_COMMIT:public/VERSION" 2>/dev/null) ||
    fail '请先将 public/VERSION 纳入发布提交.'
[[ "$COMMITTED_VERSION" == "$VERSION" ]] ||
    fail "请先把 public/VERSION 更新为 $VERSION 并提交."
TAG_REF="refs/tags/$VERSION"
if git show-ref --verify --quiet "$TAG_REF"; then
    fail "本地标签已存在: $VERSION."
else
    code=$?
    ((code == 1)) || fail "无法核验本地标签 (Git 退出码 $code)."
fi

for remote in "${REMOTES[@]}"; do
    assert_remote_tag_absent "$remote"
done

assert_baseline
if [[ "${1:-}" == --dry-run ]]; then
    printf 'DRY RUN: 将为提交 %s 创建注释标签 %s, 并推送到 %s.\n' "$HEAD_COMMIT" "$VERSION" "${REMOTES[*]}"
    exit 0
fi

printf '将为 main 的提交 %s 创建标签 %s, 并推送到 %s. 确认继续? (y/N) ' "$HEAD_COMMIT" "$VERSION" "${REMOTES[*]}"
read -r -n 1 confirmation || confirmation=''
printf '\n'
[[ "$confirmation" == [Yy] ]] || fail '操作已取消.'
assert_baseline
git tag --annotate --message "Release: $VERSION" -- "$VERSION" "$HEAD_COMMIT" ||
    fail "创建本地标签 $VERSION 失败."

# 显式指定标签引用, 避免默认 push 配置附带分支、其他标签或子模块.
for remote in "${REMOTES[@]}"; do
    if ! git push --no-follow-tags --recurse-submodules=no "$remote" "$TAG_REF:$TAG_REF" >/dev/null 2>&1; then
        fail "推送标签到 $remote 失败. 本地标签 $VERSION 已保留, 请核验远端标签状态."
    fi
    printf '已将标签 %s 推送到 %s.\n' "$VERSION" "$remote"
done
