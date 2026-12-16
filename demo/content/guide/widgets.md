---
title: 小组件与排版示例
subtitle: 卡片双模式、双语对照、古籍夹注与局部时间线
order: 20
banner: gradient
bannerStyle: card
tags:
  - Widgets
  - Typography
---

## 卡片强调边双模式

::: note [左侧强调边（默认）]
普通文档页面中，卡片默认在左侧绘制直角强调色条，清晰醒目。
:::

::: tip top [顶部强调边（`top` 模式）]
添加 `top` 标志后强调边移至顶部；在时间线布局内，卡片会自动采用顶部模式，避免与左侧时间轴线视觉重复。
:::

::: note collapsed [可折叠卡片]
添加 `collapsed` 标志即可折叠长段推导或补充材料。
:::

## 双栏对照与古籍夹注

:::: parallel
::: col [Latina]
*Folia ventis tradita non pereunt, si ordine servata sunt.*
:::
::: col [译注]
托付于风的散页，若井然有序，亦不至散佚。〈示例拉丁语句，演示 `:::: parallel` 与 `〈…〉` 行内夹注。〉
:::
::::

## 局部时间线

:::: timeline [里程碑]
::: item 2026-01-01 [v0.1 原型]
确立 Markdown + 三层 KaTeX 公式宏架构，参见 [[guide/math-macros|三层数学公式宏]]。
:::
::: item 2026-06-01 [Folia Neo 独立发布]
拆分为可复用的 Git Submodule，支持自定义主题与吉祥物覆盖。
:::
::::
