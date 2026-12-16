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
