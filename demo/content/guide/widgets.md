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

::: gemini [内置模型标注卡片]
除 `claude` 与 `deepseek` 外，引擎亦内置 `gemini` 与 `gpt` 卡片样式，方便并排整理不同模型的研究笔记与讨论摘要。
:::

::: insight [自定义 Callout 卡片]
在 `site.config.ts` 的 `callouts` 字段注册色值与标签后即可直接使用 `::: insight`；将鼠标悬停在跨页定理双链 [[thm-softmax-invariance]] 上，可以即时预览目标定义与结论摘要。
:::

## 任务列表与宽表格横向滚动

支持标准 GFM 任务清单，适合跟踪实验步骤与待办事项：

- [x] 配置 `site.config.ts` 自定义 `insight` 卡片配色
- [x] 在 [[guide/math-macros|三层数学公式宏]] 中注册可跨页引用的定理锚点
- [ ] 为新章节补充 CeTZ 矢量图示与交互式阅读检查

较宽的对比表格会自动包裹响应式横向滚动容器，在窄屏设备上保持完整列宽而不撑破版面：

| 组件 / 能力 | 语法入口 | 自动编号 / 锚点 | 折叠支持 | 跨页悬浮预览 | 移动端适配 | 典型场景 |
| --- | --- | --- | --- | --- | --- | --- |
| 内置与自定义 Callout | `::: gemini` / `::: insight` | 可选 `#id` | 支持 `collapsed` | 支持 | 自动顶部色条（时间线内） | 模型笔记、关键洞见、注意事项 |
| 数学定理与证明环境 | `::: theorem` / `::: proof` | 自动按页编号 + `#id` | 支持 `collapsed` | 支持 | 公式横向滚动 + 源码复制 | 论文推导、定义公理、证明归档 |
| 双栏与古籍夹注 | `:::: parallel` / `〈…〉` | — | — | — | 窄屏自动切换纵向堆叠 | 双语对照、多方案并排比较 |
| 局部与整页时间线 | `:::: timeline` / `layout: timeline` | 自动注册日期锚点 | — | 支持 | 正序/倒序切换与月份快跳 | 研究日志、实验里程碑记录 |

## 双栏对照与古籍夹注

:::: parallel
::: col [Latina]
*Folia ventis tradita non pereunt, si ordine servata sunt.*
:::
::: col [译注]
*托付于风的散页，若井然有序，亦不至散佚。*〈中文斜体默认以正体楷书呈现，西文保留真斜体；示例同时演示 `:::: parallel` 与 `〈…〉` 行内夹注。〉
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
