---
title: 三层数学公式宏
subtitle: 全局 macros.ts、目录 _macros.yaml 与单篇 frontmatter 继承
order: 10
tags:
  - KaTeX
  - Macros
macros:
  "\\Hom": "\\operatorname{Hom}"
---

## 全局与篇级宏混用

全局宏 `\R`、`\E`、`\KL`、`\norm` 与本页 frontmatter 定义的 `\Hom` 可以无缝组合：

$$
\KL{p}{q} = \E_{x \sim p}\!\left[\log \frac{p(x)}{q(x)}\right], \qquad
\Hom_{\Cat}(\calF, \Set), \qquad
\norm{\b{x}}_2 \le 1.
$$

::: tip [构建期静态渲染]
所有公式在构建期由 KaTeX 预渲染为纯 HTML+CSS，并将 KaTeX 样式与 WOFF2 数学字体一并打包，打开网页零闪烁、零外部 CDN 依赖。
:::

## 自动编号数学环境与交叉引用

内置 `definition`、`theorem`、`lemma`、`proposition`、`corollary`、`remark`、`example` 与 `proof` 学术环境，支持按页自动编号并通过 `#id` 供全站双链引用：

::: definition [Softmax 概率单纯形] #def-softmax
给定任意对数几率向量 $\b{z} = (z_1, \dots, z_K) \in \R^K$ 与逆温度 $\beta > 0$，Softmax 映射定义为

$$
\softmax(\beta \b{z})_i = \frac{\exp(\beta z_i)}{\sum_{j=1}^{K} \exp(\beta z_j)}, \qquad i = 1, \dots, K,
$$

其像集落在开概率单纯形 $\Delta^{K-1} = \left\{\b{p} \in \R^K : p_i > 0,\; \sum_{i=1}^{K} p_i = 1\right\}$ 上。
:::

::: theorem [Softmax 平移不变性] #thm-softmax-invariance
对任意向量 $\b{z} \in \R^K$、逆温度 $\beta > 0$ 及实数平移量 $c \in \R$，记全一向量为 $\mathbf{1} = (1, \dots, 1)\T \in \R^K$，恒有

$$
\softmax\bigl(\beta(\b{z} + c\mathbf{1})\bigr) = \softmax(\beta \b{z}).
$$
:::

::: proof collapsed [展开证明]
依据 [[def-softmax]]，对任意分量 $i \in \{1, \dots, K\}$ 展开分子与分母：

$$
\softmax\bigl(\beta(\b{z} + c\mathbf{1})\bigr)_i
= \frac{\exp(\beta z_i + \beta c)}{\sum_{j=1}^{K} \exp(\beta z_j + \beta c)}
= \frac{e^{\beta c}\exp(\beta z_i)}{e^{\beta c}\sum_{j=1}^{K} \exp(\beta z_j)}
= \softmax(\beta \b{z})_i.
$$

由于 $e^{\beta c} > 0$，分子分母同消即证。数值实现中常取 $c = -\max_j z_j$ 以避免指数溢出。
:::

在正文中可以直接通过 `[[def-softmax]]`（渲染为 [[def-softmax]]）与 `[[thm-softmax-invariance]]`（渲染为 [[thm-softmax-invariance]]）进行同页或跨页引用，悬停即可弹出预览卡片，点击公式还可一键复制原始 LaTeX 源码。
