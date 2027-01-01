import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseHTML } from "linkedom";
import { buildSite } from "../src/build.ts";
import { defaultMacros, loadSiteConfig } from "../src/config.ts";
import { resolveMacrosForFile } from "../src/macros.ts";
import { injectInlineMathLineBreaks, renderMarkdown } from "../src/markdown.ts";
import type { AnchorTarget, LinkPreviewItem } from "../src/types.ts";

const ENGINE_ROOT = resolve(import.meta.dir, "..");
const DEMO_ROOT = resolve(ENGINE_ROOT, "demo");

const tempDirs: string[] = [];
function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterAll(() => {
  for (const dir of tempDirs) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("3-tier macro resolution", () => {
  test("merges global -> _section.yaml -> _macros.yaml -> frontmatter in order", () => {
    const root = makeTempDir("folia-macros-");
    const contentDir = join(root, "content");
    const subDir = join(contentDir, "math");
    mkdirSync(subDir, { recursive: true });

    writeFileSync(
      join(subDir, "_section.yaml"),
      `title: Math\nmacros:\n  foo: "\\\\mathrm{fromSection}"\n  bar: "\\\\mathrm{sectionBar}"\n`,
      "utf8",
    );
    writeFileSync(
      join(subDir, "_macros.yaml"),
      `bar: "\\\\mathrm{fromDirMacros}"\nbaz: "\\\\mathrm{dirBaz}"\n`,
      "utf8",
    );

    const filePath = join(subDir, "note.md");
    const resolved = resolveMacrosForFile(contentDir, filePath, defaultMacros, {
      baz: "\\mathrm{fromPage}",
      custom: "\\mathcal{F}",
    });

    expect(resolved["\\R"]).toBe("\\mathbb{R}");
    expect(resolved["\\foo"]).toBe("\\mathrm{fromSection}");
    expect(resolved["\\bar"]).toBe("\\mathrm{fromDirMacros}");
    expect(resolved["\\baz"]).toBe("\\mathrm{fromPage}");
    expect(resolved["\\custom"]).toBe("\\mathcal{F}");
  });
});

describe("Markdown components, math environments, tables, tasks, and timeline", () => {
  test("renders numbered math environments, collapsed proofs, and cross-references with excerpts", () => {
    const src = [
      "::: definition [概率单纯形] #def-simplex",
      "向量 $p \\in \\R^K$ 满足 $p_i \\ge 0$ 且 $\\sum_i p_i = 1$。",
      ":::",
      "",
      "::: theorem [平移不变性] #thm-shift",
      "对任意常数 $c$，Softmax 满足平移不变性。",
      ":::",
      "",
      "::: theorem",
      "第二个定理自动递增编号。",
      ":::",
      "",
      "::: proof collapsed [简证]",
      "分子分母同消去 $e^c$ 即可。",
      ":::",
      "",
      "参见 [[def-simplex]] 与 [[#thm-shift]]。",
    ].join("\n");

    const anchorIndex = new Map<string, AnchorTarget>();
    const pass1 = renderMarkdown(src, {
      filePath: "test.md",
      pageSlug: "test",
      pageUrl: "/test/",
      pageTitle: "测试页",
      macros: defaultMacros,
      anchorIndex,
      cacheDir: makeTempDir("folia-cache-"),
      publicDir: makeTempDir("folia-pub-"),
      collectOnly: true,
    });

    for (const a of pass1.anchors) anchorIndex.set(a.id, a);
    expect(anchorIndex.get("def-simplex")?.label).toBe("定义 1 · 概率单纯形");
    expect(anchorIndex.get("def-simplex")?.kind).toBe("definition");
    expect(anchorIndex.get("def-simplex")?.excerpt).toContain("向量");
    expect(anchorIndex.get("thm-shift")?.label).toBe("定理 1 · 平移不变性");
    expect(anchorIndex.get("thm-shift")?.kind).toBe("theorem");

    const pass2 = renderMarkdown(src, {
      filePath: "test.md",
      pageSlug: "test",
      pageUrl: "/test/",
      pageTitle: "测试页",
      macros: defaultMacros,
      anchorIndex,
      cacheDir: makeTempDir("folia-cache2-"),
      publicDir: makeTempDir("folia-pub2-"),
      collectOnly: false,
    });

    expect(pass2.warnings).toHaveLength(0);
    expect(pass2.html).toContain('class="math-env math-env-definition" id="def-simplex"');
    expect(pass2.html).toContain('data-env-kind="definition" data-env-label="定义" data-env-num="1" data-env-title="概率单纯形"');
    expect(pass2.html).toContain('data-env-kind="theorem" data-env-label="定理" data-env-num="1" data-env-title="平移不变性"');
    expect(pass2.html).toContain(">定理 1</span>");
    expect(pass2.html).toContain(">定理 2</span>");
    expect(pass2.html).toContain('<details class="math-env math-env-proof"');
    expect(pass2.html).toContain('class="math-env-qed"');
    expect(pass2.html).toContain('data-target="def-simplex">定义 1 · 概率单纯形</a>');
    expect(pass2.html).toContain('data-target="thm-shift">定理 1 · 平移不变性</a>');
  });

  test("renders built-in gemini/gpt and custom callouts with anchor registration", () => {
    const src = [
      "::: gemini [氖基米笔记]",
      "内置 Gemini 卡片支持。",
      ":::",
      "",
      "::: gpt [GPT 速记]",
      "内置 GPT 卡片支持。",
      ":::",
      "",
      "::: insight [灵感火花] #callout-spark",
      "自定义 callout 配置生效。",
      ":::",
    ].join("\n");

    const res = renderMarkdown(src, {
      filePath: "callouts.md",
      pageSlug: "callouts",
      pageUrl: "/callouts/",
      pageTitle: "Callouts",
      macros: defaultMacros,
      anchorIndex: new Map(),
      cacheDir: makeTempDir("folia-c-"),
      publicDir: makeTempDir("folia-p-"),
      customCallouts: {
        insight: { label: "洞见", color: "#8c6bb1" },
      },
      collectOnly: false,
    });

    expect(res.html).toContain("callout-gemini");
    expect(res.html).toContain('data-callout-kind="gemini" data-callout-label="Gemini" data-callout-title="氖基米笔记"');
    expect(res.html).toContain("Gemini · 氖基米笔记");
    expect(res.html).toContain("callout-gpt");
    expect(res.html).toContain("callout-insight callout-custom");
    expect(res.html).toContain("洞见 · 灵感火花");
    const calloutAnchor = res.anchors.find((a) => a.id === "callout-spark");
    expect(calloutAnchor?.kind).toBe("callout");
    expect(calloutAnchor?.excerpt).toContain("自定义 callout");
  });

  test("wraps wide tables, renders task lists, and adds code/math copy controls", () => {
    const src = [
      "| A | B | C |",
      "|---|---|---|",
      "| 1 | 2 | 3 |",
      "",
      "- [x] 已完成 **加粗项**",
      "- [ ] 待办项 `$x$`",
      "",
      "```ts",
      "const x = 42;",
      "```",
      "",
      "行内公式 $a + b$ 与块级公式：",
      "",
      "$$",
      "\\sum_{i=1}^n i = \\frac{n(n+1)}{2}",
      "$$",
    ].join("\n");

    const res = renderMarkdown(src, {
      filePath: "ux.md",
      pageSlug: "ux",
      pageUrl: "/ux/",
      pageTitle: "UX",
      macros: defaultMacros,
      anchorIndex: new Map(),
      cacheDir: makeTempDir("folia-ux-c-"),
      publicDir: makeTempDir("folia-ux-p-"),
      collectOnly: false,
    });

    expect(res.html).toContain('<div class="table-wrap"><table>');
    expect(res.html).toMatch(/<\/table>\s*<\/div>/);
    expect(res.html).toContain('<ul class="task-list">');
    expect(res.html).toContain("task-list-item");
    expect(res.html).toContain('type="checkbox" disabled checked');
    expect(res.html).toContain("<strong>加粗项</strong>");
    expect(res.html).toContain('class="code-copy-btn"');
    expect(res.html).toContain('data-tex="a + b"');
    expect(res.html).toContain('class="math-copy-btn"');
  });

  test("builds timeline toolbar with entry count, month jump, and sort button", () => {
    const src = [
      "## 【2026年1月15日】一月进展",
      "第一条记录。",
      "",
      "## 【2026年2月20日】二月进展",
      "第二条记录。",
    ].join("\n");

    const res = renderMarkdown(src, {
      filePath: "log.md",
      pageSlug: "log",
      pageUrl: "/log/",
      pageTitle: "日志",
      macros: defaultMacros,
      anchorIndex: new Map(),
      cacheDir: makeTempDir("folia-tl-c-"),
      publicDir: makeTempDir("folia-tl-p-"),
      isTimelineLayout: true,
      collectOnly: false,
    });

    expect(res.html).toContain('data-timeline-toolbar');
    expect(res.html).toContain("共 2 条记录");
    expect(res.html).toContain('data-timeline-jump');
    expect(res.html).toContain('<option value="2026-01">2026-01（1 条）</option>');
    expect(res.html).toContain('<option value="2026-02">2026-02（1 条）</option>');
    expect(res.html).toContain('data-timeline-sort');
    expect(res.html).toContain('data-date="2026-01-15"');
    expect(res.html).toContain('data-month="2026-02"');
  });
});

describe("End-to-end site build", () => {
  test(
    "builds demo site cleanly with link previews, custom callout CSS, and zero warnings",
    async () => {
      const result = await buildSite({
        rootDir: DEMO_ROOT,
        basePath: "/",
        bustConfigCache: true,
      });

    expect(result.warnings).toHaveLength(0);
    expect(result.pageCount).toBeGreaterThanOrEqual(4);

    const previewsPath = join(result.outDir, "link-previews.json");
    expect(existsSync(previewsPath)).toBe(true);
    const previews = JSON.parse(readFileSync(previewsPath, "utf8")) as Record<
      string,
      LinkPreviewItem
    >;
    expect(previews["thm-softmax-invariance"]?.kind).toBe("theorem");
    expect(previews["thm-softmax-invariance"]?.excerpt.length).toBeGreaterThan(5);
    expect(previews["def-softmax"]?.kind).toBe("definition");

    const widgetsHtml = readFileSync(join(result.outDir, "guide/widgets/index.html"), "utf8");
    expect(widgetsHtml).toContain('id="folia-custom-callouts"');
    expect(widgetsHtml).toContain(".callout-insight");
    expect(widgetsHtml).toContain('class="mobile-toc"');
    expect(widgetsHtml).toContain('data-target="thm-softmax-invariance"');

    const stylesCss = readFileSync(join(result.outDir, "assets/styles.css"), "utf8");
    expect(stylesCss).not.toContain("Hoshino En Serif");
    expect(stylesCss).toContain("Folia En Serif");
    expect(stylesCss).toContain('"Folia En Serif", "Folia Zh Serif", "EB Garamond"');
    expect(stylesCss).toContain('"Folia En Serif", "Folia Zh Kai", "Folia Zh Serif"');

      const clientJs = readFileSync(join(result.outDir, "assets/client.js"), "utf8");
      expect(clientJs).toContain("folia-mode");
      expect(clientJs).toContain("link-previews.json");
    },
    20_000,
  );

  test("respects _section.yaml collapsed flag while keeping active section expanded", async () => {
    const siteRoot = makeTempDir("folia-site-");
    mkdirSync(join(siteRoot, "content/archive"), { recursive: true });

    writeFileSync(
      join(siteRoot, "content/index.md"),
      `---\ntitle: Home\nlayout: home\n---\nWelcome.\n`,
      "utf8",
    );
    writeFileSync(
      join(siteRoot, "content/archive/_section.yaml"),
      `title: Archive\norder: 20\ncollapsed: true\n`,
      "utf8",
    );
    writeFileSync(
      join(siteRoot, "content/archive/old.md"),
      `---\ntitle: Old Note\n---\n## Heading\nArchived content.\n`,
      "utf8",
    );

    const res = await buildSite({ rootDir: siteRoot, basePath: "/", skipFonts: true });
    expect(res.warnings).toHaveLength(0);

    const homeHtml = readFileSync(join(res.outDir, "index.html"), "utf8");
    expect(homeHtml).toContain('class="nav-group is-collapsed" data-nav-group="archive"');
    expect(homeHtml).toContain('aria-expanded="false"');

    const oldHtml = readFileSync(join(res.outDir, "archive/old/index.html"), "utf8");
    expect(oldHtml).toContain('class="nav-group" data-nav-group="archive" data-has-active="true"');
    expect(oldHtml).toContain('aria-expanded="true"');
  });

  test("unknown punctuation styles fall back to fullwidth", async () => {
    const root = makeTempDir("folia-punctuation-");
    writeFileSync(join(root, "site.config.ts"), `export default { appearance: { punctuation: "invalid" } };`);
    expect((await loadSiteConfig(root)).appearance.punctuation).toBe("fullwidth");
  });

  test("emits runtime appearance defaults and appearance panel controls from site.config.ts", async () => {
    const siteRoot = makeTempDir("folia-appearance-");
    mkdirSync(join(siteRoot, "content"), { recursive: true });

    writeFileSync(
      join(siteRoot, "site.config.ts"),
      `export default {
  title: "Paper Notes",
  appearance: {
    surface: "paper",
    typeset: "ragged",
    punctuation: "halfwidth",
    font: "sans",
    scale: "relaxed",
    mathTitle: "dot",
    templates: {
      mathLocale: "la",
      mathNumeral: "roman",
      mathLabel: "{label} {num}.",
      qedSymbol: "Q.E.D.",
      dateFormat: "dot",
    },
  },
};\n`,
      "utf8",
    );
    writeFileSync(
      join(siteRoot, "content/index.md"),
      `---\ntitle: Home\n---\nHello world.\n`,
      "utf8",
    );

    const res = await buildSite({
      rootDir: siteRoot,
      basePath: "/",
      bustConfigCache: true,
      skipFonts: true,
    });
    expect(res.warnings).toHaveLength(0);

    const html = readFileSync(join(res.outDir, "index.html"), "utf8");
    expect(html).toContain('data-surface="paper"');
    expect(html).toContain('data-typeset="ragged" data-default-typeset="ragged"');
    expect(html).toContain('data-punctuation="halfwidth" data-default-punctuation="halfwidth"');
    expect(html).toContain('localStorage.getItem("folia-punctuation")');
    expect(html).toContain('data-punctuation-option="fullwidth">全角');
    expect(html).toContain('data-punctuation-option="halfwidth">半角');
    const styles = readFileSync(join(res.outDir, "assets/styles.css"), "utf8");
    expect(styles).toMatch(/\.folia-half,\s*\.folia-halt\s*\{[^}]*font-family:\s*"Folia Zh Serif"/);
    expect(styles).toMatch(/\.folia-halt\s*\{[^}]*font-feature-settings:\s*"halt" 1/);
    expect(styles).toMatch(/\.folia-pause\s*\{[^}]*word-spacing:\s*calc\(var\(--pause\) - 1ch\)/);
    expect(existsSync(join(res.outDir, "assets/katex/fonts/KaTeX_Typewriter-Regular.woff2"))).toBe(true);
    expect(html).toContain('localStorage.getItem("folia-typeset")');
    expect(html).toMatch(/class="appearance-section">\s*<div class="appearance-label">实验性精排/);
    for (const option of ["off", "justify", "ragged"]) {
      expect(html).toContain(`data-typeset-option="${option}"`);
    }
    expect(html).toContain("data-typeset-stats");
    expect(html).toMatch(/assets\/typeset\.js" defer>.*\s+<script src="\/assets\/client\.js" defer>/);
    expect(readFileSync(join(res.outDir, "assets/typeset.js"), "utf8")).toContain("window.FoliaTypeset");
    expect(html).toContain('data-default-surface="paper"');
    expect(html).toContain('data-unit-callout="plain"');
    expect(html).toContain('data-unit-math="plain"');
    expect(html).toContain('data-unit-wikilink="underline"');
    expect(html).toContain('data-font="sans"');
    expect(html).toContain('data-font-size="16.5"');
    expect(html).toContain('data-scale="relaxed"');
    expect(html).toContain('data-math-title="dot"');
    expect(html).toContain('data-surface-option="editorial"');
    expect(html).toContain('data-surface-option="boxed"');
    expect(html).toContain('data-surface-option="paper"');
    expect(html).toContain('data-unit-callout-option="tinted"');
    expect(html).toContain('data-unit-callout-option="plain"');
    expect(html).toContain('data-fontsize-slider');
    expect(html).toContain('data-math-title-option="plain"');
    expect(html).toContain('id="appearance-reset"');
    expect(html).toContain('id="template-studio-open"');
    expect(html).toContain('id="template-backdrop"');
    expect(html).toContain('data-preset-id="latin-manuscript"');
    expect(html).toContain('id="template-copy-config"');
    expect(html).toContain('id="folia-default-templates"');
    expect(html).toContain('"mathLocale":"la"');
    expect(html).toContain('"mathNumeral":"roman"');
    expect(html).toContain('data-tpl-numeral="roman"');
    expect(html).toContain('"qedSymbol":"Q.E.D."');
  });

  test("supports configurable fontSize, modular unit overrides, per-card tinted/plain flags, and desktop layout polish", async () => {
    const siteRoot = makeTempDir("folia-units-");
    mkdirSync(join(siteRoot, "content"), { recursive: true });

    writeFileSync(
      join(siteRoot, "site.config.ts"),
      `export default {
  title: "Modular Notes",
  appearance: {
    surface: "editorial",
    fontSize: 18,
    units: {
      callout: "tinted",
      mathEnv: "plain",
      timeline: "tinted",
      container: "plain",
      wikilink: "underline",
    },
  },
};\n`,
      "utf8",
    );
    writeFileSync(
      join(siteRoot, "content/index.md"),
      [
        "---",
        "title: 卡片与字号测试",
        "---",
        "",
        "::: note tinted [仅背景色]",
        "无框线仅背景色卡片。",
        ":::",
        "",
        "::: note nobg [无背景色]",
        "无背景色透明卡片。",
        ":::",
        "",
        "::: card borderless [无框通用卡片]",
        "通用卡片也支持无框柔底。",
        ":::",
        "",
        "::: card plain [无底通用卡片]",
        "通用卡片也支持无背景色。",
        ":::",
      ].join("\n"),
      "utf8",
    );

    const res = await buildSite({
      rootDir: siteRoot,
      basePath: "/",
      bustConfigCache: true,
      skipFonts: true,
    });
    expect(res.warnings).toHaveLength(0);

    const html = readFileSync(join(res.outDir, "index.html"), "utf8");
    expect(html).toContain('style="--font-size:18px"');
    expect(html).toContain('data-typeset="off" data-default-typeset="off"');
    expect(html).toContain('data-punctuation="fullwidth" data-default-punctuation="fullwidth"');
    expect(html).toContain('data-font-size="18"');
    expect(html).toContain('data-default-font-size="18"');
    expect(html).toContain('data-unit-callout="tinted"');
    expect(html).toContain('data-unit-math="plain"');
    expect(html).toContain('data-unit-timeline="tinted"');
    expect(html).toContain('data-unit-container="plain"');
    expect(html).toContain('data-unit-wikilink="underline"');
    expect(html).toContain("callout-style-tinted");
    expect(html).toContain("callout-style-plain");
    expect(html).toContain("widget-card-style-tinted");
    expect(html).toContain("widget-card-style-plain");

    const css = readFileSync(join(res.outDir, "assets/styles.css"), "utf8");
    // Desktop TOC outer divider removed
    const tocBlock = css.match(/\.toc-col\s*\{[^}]*\}/)?.[0] ?? "";
    expect(tocBlock).not.toContain("border-left");
    // Collapsed sidebar widens article measure
    expect(css).toContain('[data-sidebar="collapsed"] {\n    --article-max-w: min(980px, 94%);');
    // Modular unit selectors present
    expect(css).toContain('[data-unit-callout="tinted"]');
    expect(css).toContain('[data-unit-callout="plain"]');
    expect(css).toContain('[data-unit-math="tinted"]');
    expect(css).toContain('[data-unit-timeline="tinted"]');
    expect(css).toContain('[data-unit-container="tinted"]');
    // Refined custom scrollbars present
    expect(css).toContain("::-webkit-scrollbar-thumb");
    expect(css).toContain("@supports not selector(::-webkit-scrollbar)");
  });

  test("builds recursive subpages, collapsible sidebar branches, breadcrumbs, and parent subpage cards", async () => {
    const siteRoot = makeTempDir("folia-subpages-");
    mkdirSync(join(siteRoot, "content/math/archive/deep"), { recursive: true });

    writeFileSync(
      join(siteRoot, "content/index.md"),
      `---\ntitle: 首页\nlayout: home\n---\n欢迎。\n`,
      "utf8",
    );
    writeFileSync(
      join(siteRoot, "content/math/_section.yaml"),
      `title: 数学笔记\norder: 10\n`,
      "utf8",
    );
    writeFileSync(
      join(siteRoot, "content/math/fragments.md"),
      `---\ntitle: 碎片随想\norder: 10\n---\n## 记录\n碎片内容。\n`,
      "utf8",
    );
    writeFileSync(
      join(siteRoot, "content/math/sibling-child.md"),
      `---\ntitle: 附注子页\norder: 20\nparent: fragments\n---\n通过 parent 挂接的子页。\n`,
      "utf8",
    );
    writeFileSync(
      join(siteRoot, "content/math/archive/index.md"),
      `---\ntitle: 旧稿归档\norder: 90\ncollapsed: true\ndescription: 历史迁移讲义\n---\n归档说明。\n`,
      "utf8",
    );
    writeFileSync(
      join(siteRoot, "content/math/archive/old-note.md"),
      `---\ntitle: 实数分析旧稿\norder: 10\n---\n## 实数\n旧稿内容。\n`,
      "utf8",
    );
    writeFileSync(
      join(siteRoot, "content/math/archive/deep/_section.yaml"),
      `title: 专题习题\norder: 20\ncollapsed: true\n`,
      "utf8",
    );
    writeFileSync(
      join(siteRoot, "content/math/archive/deep/leaf.md"),
      `---\ntitle: 测度论习题\norder: 10\n---\n## 习题\n更深一层子页。\n`,
      "utf8",
    );

    const res = await buildSite({
      rootDir: siteRoot,
      basePath: "/",
      bustConfigCache: true,
      skipFonts: true,
    });
    expect(res.warnings).toHaveLength(0);

    // Home page shows 1 tidy card for 旧稿归档 with descendant count instead of dumping archived children
    const homeHtml = readFileSync(join(res.outDir, "index.html"), "utf8");
    expect(homeHtml).toContain("旧稿归档");
    expect(homeHtml).toContain("2 篇");
    expect(homeHtml).toContain('data-nav-branch="math/archive"');

    // Fragments page has collapsed archive branch and renders subpages-panel for its frontmatter child
    const fragmentsHtml = readFileSync(join(res.outDir, "math/fragments/index.html"), "utf8");
    expect(fragmentsHtml).toContain('class="nav-item nav-branch is-collapsed" data-nav-branch="math/archive"');
    expect(fragmentsHtml).toContain('class="subpages-panel"');
    expect(fragmentsHtml).toContain("附注子页");

    // Archive index page renders subpages directory and stays expanded when active
    const archiveHtml = readFileSync(join(res.outDir, "math/archive/index.html"), "utf8");
    expect(archiveHtml).toContain('class="nav-item nav-branch" data-nav-branch="math/archive" data-has-active="true"');
    expect(archiveHtml).toContain('class="subpages-panel"');
    expect(archiveHtml).toContain("实数分析旧稿");
    expect(archiveHtml).toContain("专题习题");

    // Child page renders breadcrumbs and expands ancestor branch
    const childHtml = readFileSync(join(res.outDir, "math/archive/old-note/index.html"), "utf8");
    expect(childHtml).toContain('class="breadcrumbs"');
    expect(childHtml).toContain("数学笔记");
    expect(childHtml).toContain('href="/math/archive/"');
    expect(childHtml).toContain('class="nav-item nav-branch" data-nav-branch="math/archive" data-has-active="true"');

    // Deep nested leaf page renders 3-level breadcrumbs and expands both ancestor branches
    const deepHtml = readFileSync(join(res.outDir, "math/archive/deep/leaf/index.html"), "utf8");
    expect(deepHtml).toContain("数学笔记");
    expect(deepHtml).toContain("旧稿归档");
    expect(deepHtml).toContain("专题习题");
    expect(deepHtml).toContain('data-nav-branch="math/archive" data-has-active="true"');
    expect(deepHtml).toContain('data-nav-branch="math/archive/deep" data-has-active="true"');

    // Search index includes full breadcrumb section trail
    const searchIndex = JSON.parse(
      readFileSync(join(res.outDir, "search-index.json"), "utf8"),
    ) as { title: string; section: string }[];
    const oldNoteIdx = searchIndex.find((x) => x.title === "实数分析旧稿");
    expect(oldNoteIdx?.section).toBe("数学笔记 / 旧稿归档");
  });
});

describe("inline KaTeX punctuation line breaking", () => {
  test("injects \\allowbreak after top-level commas and semicolons while respecting groups and escapes", () => {
    expect(injectInlineMathLineBreaks("a_1, a_2, a_3")).toBe(
      "a_1,\\allowbreak  a_2,\\allowbreak  a_3",
    );
    expect(injectInlineMathLineBreaks("(x_1, x_2; y_1, y_2)")).toBe(
      "(x_1,\\allowbreak  x_2;\\allowbreak  y_1,\\allowbreak  y_2)",
    );
    // Escaped set braces stay top-level so set listings wrap cleanly
    expect(injectInlineMathLineBreaks("\\{e_1, e_2, e_3\\}")).toBe(
      "\\{e_1,\\allowbreak  e_2,\\allowbreak  e_3\\}",
    );
    // Skip inside braces, \left...\right, environments, spacing commands, digit separators, trailing punctuation
    expect(injectInlineMathLineBreaks("a_{i,j}, b_{k,l}")).toBe(
      "a_{i,j},\\allowbreak  b_{k,l}",
    );
    expect(injectInlineMathLineBreaks("\\left(a, b\\right)")).toBe("\\left(a, b\\right)");
    expect(injectInlineMathLineBreaks("\\begin{pmatrix}1, 2\\end{pmatrix}")).toBe(
      "\\begin{pmatrix}1, 2\\end{pmatrix}",
    );
    expect(injectInlineMathLineBreaks("x\\,y\\;z")).toBe("x\\,y\\;z");
    expect(injectInlineMathLineBreaks("1,000 + 2,500")).toBe("1,000 + 2,500");
    expect(injectInlineMathLineBreaks("x = 1,")).toBe("x = 1,");
    expect(injectInlineMathLineBreaks("a,\\allowbreak b")).toBe("a,\\allowbreak b");
  });

  test("splits KaTeX .base spans for inline lists while preserving clean data-tex and untouched block math", () => {
    const res = renderMarkdown(
      "行内列表 $e_1 \\otimes e_1, e_1 \\otimes e_2, e_2 \\otimes e_1, e_2 \\otimes e_2$ 与集合 $\\{a_1, a_2, a_3\\}$。\n\n$$a_1, a_2, a_3$$\n",
      {
        macros: defaultMacros,
        filePath: "inline-break.md",
      },
    );
    expect(res.warnings).toHaveLength(0);
    // Clean data-tex must never expose synthetic \allowbreak
    expect(res.html).toContain(
      'data-tex="e_1 \\otimes e_1, e_1 \\otimes e_2, e_2 \\otimes e_1, e_2 \\otimes e_2"',
    );
    expect(res.html).not.toContain("\\allowbreak");

    // Extract first inline math HTML and confirm KaTeX emitted separate .base chunks & allowbreak spaces
    const inlineMatches = [...res.html.matchAll(/<span class="math-inline"[^>]*>([\s\S]*?)<\/span>(?=<\/p>| 与集合)/g)];
    expect(inlineMatches.length).toBeGreaterThanOrEqual(1);
    const firstInline = inlineMatches[0][1];
    expect(firstInline).toContain("mspace allowbreak");
    expect((firstInline.match(/class="base"/g) || []).length).toBeGreaterThanOrEqual(4);

    // Block math should NOT get synthetic allowbreak spans
    const blockMatch = res.html.match(/<div class="math-block"[\s\S]*?<\/div>\n/);
    expect(blockMatch).not.toBeNull();
    expect(blockMatch![0]).not.toContain("mspace allowbreak");
  });

  test("renders numbered problem and collapsible solution environments with QED", () => {
    const res = renderMarkdown(
      "::: problem [原书 2B.7] #prob-2b7\n证明 Borel 集平移不变。\n:::\n\n::: solution collapsed\n令 $T(x)=x-t$。\n:::\n",
      { macros: defaultMacros, filePath: "prob.md" },
    );
    expect(res.warnings).toHaveLength(0);
    expect(res.html).toContain('class="math-env math-env-problem"');
    expect(res.html).toContain('id="prob-2b7"');
    expect(res.html).toContain('data-env-kind="problem"');
    expect(res.html).toContain('data-env-num="1"');
    expect(res.html).toContain("习题 1");
    expect(res.html).toContain('<details class="math-env math-env-solution"');
    expect(res.html).toContain('<span class="math-env-qed" aria-hidden="true">□</span>');
  });

  test("renders KaTeX math in link-previews.json and enables desktop sidebar collapse", async () => {
    const siteRoot = makeTempDir("folia-preview-sidebar-");
    mkdirSync(join(siteRoot, "content/math"), { recursive: true });
    writeFileSync(
      join(siteRoot, "content/math/_macros.yaml"),
      `"\\\\bR": "\\\\mathbb{R}"\n`,
      "utf8",
    );
    writeFileSync(
      join(siteRoot, "content/math/notes.md"),
      [
        "---",
        "title: 预览测试",
        "---",
        "::: theorem [张量积] #thm-tp",
        "对任意 $V, W$ over $\\bR$，有 $V \\otimes W$。",
        ":::",
        "",
        "## 纯文本章节 {#plain-sec}",
        "",
        "这一节没有公式，参考 [[#thm-tp|定理 1]]。",
        "",
      ].join("\n"),
      "utf8",
    );

    const res = await buildSite({
      rootDir: siteRoot,
      basePath: "/",
      bustConfigCache: true,
      skipFonts: true,
    });
    expect(res.warnings).toHaveLength(0);

    const previews = JSON.parse(
      readFileSync(join(res.outDir, "link-previews.json"), "utf8"),
    ) as Record<string, LinkPreviewItem>;
    expect(previews["thm-tp"]).toBeDefined();
    expect(previews["thm-tp"].excerptHtml).toContain('class="katex"');
    expect(previews["thm-tp"].excerptHtml).not.toContain("katex-error");
    expect(previews["plain-sec"]).toBeDefined();
    expect(previews["plain-sec"].excerptHtml).toBeUndefined();

    const html = readFileSync(join(res.outDir, "math/notes/index.html"), "utf8");
    expect(html).toContain('localStorage.getItem("folia-sidebar")');
    expect(html).toContain('id="menu-toggle"');
    expect(html).toContain('aria-expanded="true"><svg class="icon-svg"');
    expect(html).toContain('class="icon-svg icon-sun"');
    expect(html).toContain('class="icon-svg icon-moon"');
    expect(html).not.toContain(">☰</button>");
    expect(html).not.toContain("<span>⌕</span>");
    expect(html).not.toContain(">☀</button>");
    expect(html).not.toContain(">↑</button>");
    expect(html).not.toContain(">×</button>");

    const css = readFileSync(join(res.outDir, "assets/styles.css"), "utf8");
    expect(css).toContain('[data-sidebar="collapsed"] .sidebar');
    expect(css).toContain(".wikilink-popover-excerpt .katex");
  });

  test("formats bracketed timeline headings cleanly in TOC without orphan closing brackets", () => {
    const res = renderMarkdown(
      "## 【2026年12月19日】多重线性代数：从偏函数到张量积\n\n### 外代数与 $\\R^2 \\otimes \\R^2$\n\n正文。\n\n## 【2026年12月20日】\n\n纯日期。\n",
      {
        macros: defaultMacros,
        filePath: "timeline-toc.md",
        isTimelineLayout: true,
      },
    );
    expect(res.toc[0].text).toBe("2026年12月19日 · 多重线性代数：从偏函数到张量积");
    expect(res.toc[0].text).not.toContain("】");
    expect(res.toc[1].html).toContain('class="katex"');
    expect(res.toc[2].text).toBe("2026年12月20日");
  });

  test("renders display math blocks that immediately follow text in paragraphs, lists, and containers", () => {
    const src = [
      "段落后紧接单行公式：",
      "$$a + b = c$$",
      "后续正文。",
      "",
      "1. **泛函求值模型**：双线性泛函",
      "   $$",
      "   (u \\otimes v)(\\varphi, \\psi) := \\varphi(u)\\,\\psi(v) \\in F.",
      "   $$",
      "   典范同构",
      "   $$",
      "   \\begin{aligned}",
      "   \\operatorname{Bil}(V^*, W^*; F)",
      "     &\\cong \\operatorname{Hom}(V^*, W^{**}) \\\\",
      "     &\\cong \\operatorname{Hom}(V^*, W),",
      "   \\end{aligned}",
      "   $$",
      "   满足泛性质。",
      "",
      "::: note [容器内列表]",
      "- 直极限：",
      "  $$",
      "  \\bigotimes_{i \\in I}{}' (V_i, e_i)",
      "    := \\varinjlim_{J \\subset I} \\left(\\bigotimes_{i \\in J} V_i\\right).",
      "  $$",
      "  此时恢复为 $1$ 维。",
      ":::",
    ].join("\n");

    const res = renderMarkdown(src, {
      macros: defaultMacros,
      filePath: "math-interrupt.md",
    });

    expect(res.warnings).toHaveLength(0);
    expect(res.html).not.toContain("$$");
    expect(res.html).not.toContain("katex-error");
    expect(res.html.match(/class="math-block"/g)?.length).toBe(4);
    expect(res.html).toContain("后续正文。");
    expect(res.html).toContain("满足泛性质。");
    expect(res.html).toContain("此时恢复为");
  });
});

describe("font subsetting", () => {
  test("excludes CJK and fullwidth-shared punctuation from the English serif subset", async () => {
    const siteRoot = makeTempDir("folia-font-subset-");
    mkdirSync(join(siteRoot, "content"), { recursive: true });
    writeFileSync(
      join(siteRoot, "content/index.md"),
      [
        "---",
        "title: 标点测试",
        "---",
        "中文“引号”、‘单引号’、《书名号》、〈夹注〉、破折号——省略号……间隔号 · 范围 201–212 与 Latin mācron。",
        "",
      ].join("\n"),
      "utf8",
    );

    const res = await buildSite({
      rootDir: siteRoot,
      basePath: "/",
      bustConfigCache: true,
      skipFonts: false,
    });
    expect(res.warnings).toHaveLength(0);

    const fontsCssPath = join(res.outDir, "assets/fonts.css");
    const enWoff2 = join(res.outDir, "fonts/eb-garamond-regular.woff2");
    const zhWoff2 = join(res.outDir, "fonts/source-han-serif-sc-regular.woff2");
    if (!existsSync(fontsCssPath) || !existsSync(enWoff2)) {
      // Source fonts are optional in minimal CI environments
      return;
    }

    const fontsCss = readFileSync(fontsCssPath, "utf8");
    expect(fontsCss).toContain("U+00A0-00B6, U+00B8-024F");
    expect(fontsCss).toContain("U+2000-2013");
    expect(fontsCss).not.toContain("U+2000-206F");

    const check = Bun.spawnSync(
      [
        "uv",
        "run",
        "--no-project",
        "--with",
        "fonttools",
        "--with",
        "brotli",
        "python",
        "-c",
        [
          "import json, sys",
          "from fontTools.ttLib import TTFont",
          "en = set(TTFont(sys.argv[1]).getBestCmap())",
          "zh = set(TTFont(sys.argv[2]).getBestCmap()) if sys.argv[2] else set()",
          "excluded = [ord(c) for c in '·—―‘’“”•‥…‧《》〈〉']",
          "kept = [ord(c) for c in 'Aaā–']",
          "print(json.dumps({",
          "  'leaked': [chr(cp) for cp in excluded if cp in en],",
          "  'missing_en': [chr(cp) for cp in kept if cp not in en],",
          "  'zh_has_cjk_punct': all(ord(c) in zh for c in '·—‘’“”…《》〈〉') if zh else True,",
          "}))",
        ].join("\n"),
        enWoff2,
        existsSync(zhWoff2) ? zhWoff2 : "",
      ],
      { stdout: "pipe", stderr: "pipe" },
    );

    expect(check.exitCode).toBe(0);
    const parsed = JSON.parse(check.stdout.toString("utf8")) as {
      leaked: string[];
      missing_en: string[];
      zh_has_cjk_punct: boolean;
    };
    expect(parsed.leaked).toEqual([]);
    expect(parsed.missing_en).toEqual([]);
    expect(parsed.zh_has_cjk_punct).toBe(true);
  }, 30_000);
});

describe("Container & math environment title rendering", () => {
  test("renders inline KaTeX math and brackets inside math environment, callout, details, and card titles", () => {
    const macros = {
      ...defaultMacros,
      "\\bQ": "\\mathbb{Q}",
      "\\bZ": "\\mathbb{Z}",
    };
    const src = [
      "::: example [非零元素可以张量出零：$\\bQ \\otimes_{\\bZ} A = 0$] #ex-zero",
      "正文内容。",
      ":::",
      "",
      "::: definition [多项式环 $K[X]$ 与半开区间 $[a, b)$]",
      "括号测试。",
      ":::",
      "",
      "::: note [关于 $R$-模与 *斜体*]",
      "提示卡片。",
      ":::",
      "",
      "::: details [展开 $\\bQ/\\bZ$ 的细节]",
      "折叠内容。",
      ":::",
    ].join("\n");

    const res = renderMarkdown(src, {
      filePath: "env-titles.md",
      pageSlug: "env-titles",
      pageUrl: "/env-titles/",
      pageTitle: "标题公式测试",
      macros,
      anchorIndex: new Map(),
      cacheDir: makeTempDir("folia-env-c-"),
      publicDir: makeTempDir("folia-env-p-"),
      collectOnly: false,
    });

    expect(res.warnings).toHaveLength(0);
    const { document } = parseHTML(`<html><body><div class="prose">${res.html}</div></body></html>`);

    const exTitle = document.querySelector(".math-env-example .math-env-title")!;
    expect(exTitle.innerHTML).toContain('class="katex"');
    expect(exTitle.innerHTML).toContain('data-tex="\\bQ \\otimes_{\\bZ} A = 0"');
    expect(exTitle.textContent).not.toContain("$\\bQ");

    const defTitle = document.querySelector(".math-env-definition .math-env-title")!;
    expect(defTitle.innerHTML).toContain('data-tex="K[X]"');
    expect(defTitle.innerHTML).toContain('data-tex="[a, b)"');
    expect(defTitle.textContent).toContain("多项式环");
    expect(defTitle.textContent).toContain("半开区间");

    const noteBadge = document.querySelector(".callout-note .callout-badge")!;
    expect(noteBadge.innerHTML).toContain('class="callout-badge-text"');
    expect(noteBadge.innerHTML).toContain('data-tex="R"');
    expect(noteBadge.innerHTML).toContain("<em>斜体</em>");

    const detailsSummary = document.querySelector(".widget-details > summary")!;
    expect(detailsSummary.innerHTML).toContain('data-tex="\\bQ/\\bZ"');
  });

  test("client.js applyTemplates preserves rendered KaTeX in math-env and callout titles across template edits", () => {
    const macros = {
      ...defaultMacros,
      "\\bQ": "\\mathbb{Q}",
      "\\bZ": "\\mathbb{Z}",
    };
    const res = renderMarkdown(
      [
        "::: example [非零元素可以张量出零：$\\bQ \\otimes_{\\bZ} A = 0$]",
        "内容。",
        ":::",
        "",
        "::: note [关于 $R$-模]",
        "内容。",
        ":::",
      ].join("\n"),
      {
        filePath: "client-titles.md",
        pageSlug: "client-titles",
        pageUrl: "/client-titles/",
        pageTitle: "Client Titles",
        macros,
        anchorIndex: new Map(),
        cacheDir: makeTempDir("folia-ct-c-"),
        publicDir: makeTempDir("folia-ct-p-"),
        collectOnly: false,
      },
    );

    const { document } = parseHTML(
      `<html><body><div class="prose">${res.html}</div><input id="tpl-math-title" /><input id="tpl-callout-header" /></body></html>`,
    );
    const {
      HTMLInputElement,
      HTMLButtonElement,
      HTMLImageElement,
      HTMLTextAreaElement,
      Element,
      MutationObserver,
    } = document.defaultView;
    const prefs = new Map([["folia-punctuation", "halfwidth"]]);
    const typesetSrc = readFileSync(resolve(ENGINE_ROOT, "src/theme/typeset.js"), "utf8");
    const clientSrc = readFileSync(resolve(ENGINE_ROOT, "src/theme/client.js"), "utf8");
    const env = {
      document,
      HTMLInputElement,
      HTMLButtonElement,
      HTMLImageElement,
      HTMLTextAreaElement,
      Element,
      MutationObserver,
      module: undefined,
      setTimeout: () => 0,
      window: { isSecureContext: true, matchMedia: () => ({ matches: false }), addEventListener() {} },
      navigator: { clipboard: { writeText: () => Promise.resolve() } },
      localStorage: {
        getItem: (key: string) => prefs.get(key) ?? null,
        setItem: (key: string, value: string) => prefs.set(key, value),
        removeItem: (key: string) => prefs.delete(key),
      },
    };
    new Function(...Object.keys(env), `${typesetSrc}\n${clientSrc}`)(...Object.values(env));

    // Initial load with halfwidth punctuation preserves KaTeX and converts surrounding CJK colon
    const exTitle = document.querySelector(".math-env-example .math-env-title")!;
    expect(exTitle.querySelector(".katex")).not.toBeNull();
    expect(exTitle.innerHTML).toContain('data-tex="\\bQ \\otimes_{\\bZ} A = 0"');
    expect(exTitle.querySelector(".folia-half")?.textContent).toBe(":");

    const noteBadge = document.querySelector(".callout-note .callout-badge")!;
    expect(noteBadge.querySelector(".katex")).not.toBeNull();
    expect(noteBadge.innerHTML).toContain('data-tex="R"');

    // Custom template patterns wrap rendered KaTeX without stripping it to raw LaTeX
    const mathInput = document.getElementById("tpl-math-title") as HTMLInputElement;
    mathInput.value = "({title})";
    mathInput.dispatchEvent(new document.defaultView.Event("input"));
    expect(exTitle.querySelector(".katex")).not.toBeNull();
    expect(exTitle.textContent!.startsWith("(")).toBe(true);
    expect(exTitle.textContent!.endsWith(")")).toBe(true);

    const calloutInput = document.getElementById("tpl-callout-header") as HTMLInputElement;
    calloutInput.value = "[{label}] {title}";
    calloutInput.dispatchEvent(new document.defaultView.Event("input"));
    expect(noteBadge.querySelector(".katex")).not.toBeNull();
    expect(noteBadge.textContent!.startsWith("[笔记] 关于")).toBe(true);
  });

  test("supports collapsible desktop TOC with persistence, layout rules, and omit on pages without headings", async () => {
    const siteRoot = makeTempDir("folia-toc-collapse-");
    mkdirSync(join(siteRoot, "content"), { recursive: true });

    writeFileSync(
      join(siteRoot, "content/index.md"),
      `---\ntitle: 首页\nlayout: home\n---\n## 首页小节\n首页不显示右侧目录。\n`,
      "utf8",
    );
    writeFileSync(
      join(siteRoot, "content/plain.md"),
      `---\ntitle: 短笔记\n---\n没有二级标题的短笔记。\n`,
      "utf8",
    );
    writeFileSync(
      join(siteRoot, "content/long.md"),
      `---\ntitle: 长笔记\n---\n## 第一节\n内容。\n\n### 子节\n更多内容。\n`,
      "utf8",
    );

    const res = await buildSite({ rootDir: siteRoot, basePath: "/", skipFonts: true });
    expect(res.warnings).toHaveLength(0);

    const homeHtml = readFileSync(join(res.outDir, "index.html"), "utf8");
    const plainHtml = readFileSync(join(res.outDir, "plain/index.html"), "utf8");
    const longHtml = readFileSync(join(res.outDir, "long/index.html"), "utf8");
    const css = readFileSync(join(res.outDir, "assets/styles.css"), "utf8");
    const typesetSrc = readFileSync(join(res.outDir, "assets/typeset.js"), "utf8");
    const clientSrc = readFileSync(join(res.outDir, "assets/client.js"), "utf8");

    expect(homeHtml).not.toContain('id="toc-toggle"');
    expect(plainHtml).not.toContain('id="toc-toggle"');
    expect(longHtml).toContain('id="toc-toggle"');
    expect(longHtml).toContain("data-toc-collapse");
    expect(longHtml).toContain('localStorage.getItem("folia-toc")');
    expect(css).toContain('[data-toc="collapsed"] .toc-col');
    expect(css).toContain('[data-sidebar="collapsed"][data-toc="collapsed"] .shell');
    expect(css).toContain("#toc-toggle[hidden]");
    expect(typesetSrc).toContain('"data-toc"');

    const runClient = (html: string, prefs: Map<string, string>) => {
      const { document } = parseHTML(html);
      const {
        HTMLInputElement,
        HTMLButtonElement,
        HTMLImageElement,
        HTMLTextAreaElement,
        Element,
        MutationObserver,
      } = document.defaultView;
      const env = {
        document,
        HTMLInputElement,
        HTMLButtonElement,
        HTMLImageElement,
        HTMLTextAreaElement,
        Element,
        MutationObserver,
        module: undefined,
        setTimeout: () => 0,
        window: { isSecureContext: true, matchMedia: () => ({ matches: false }), addEventListener() {} },
        navigator: { clipboard: { writeText: () => Promise.resolve() } },
        localStorage: {
          getItem: (key: string) => prefs.get(key) ?? null,
          setItem: (key: string, value: string) => prefs.set(key, value),
          removeItem: (key: string) => prefs.delete(key),
        },
      };
      new Function(...Object.keys(env), `${typesetSrc}\n${clientSrc}`)(...Object.values(env));
      return document;
    };

    const prefs = new Map<string, string>();
    const doc1 = runClient(longHtml, prefs);
    const toggleBtn = doc1.getElementById("toc-toggle") as HTMLButtonElement;
    const collapseBtn = doc1.querySelector("[data-toc-collapse]") as HTMLButtonElement;

    expect(doc1.documentElement.dataset.toc).toBeUndefined();
    expect(toggleBtn.getAttribute("aria-expanded")).toBe("true");

    toggleBtn.click();
    expect(doc1.documentElement.dataset.toc).toBe("collapsed");
    expect(toggleBtn.getAttribute("aria-expanded")).toBe("false");
    expect(prefs.get("folia-toc")).toBe("collapsed");

    toggleBtn.click();
    expect(doc1.documentElement.dataset.toc).toBeUndefined();
    expect(toggleBtn.getAttribute("aria-expanded")).toBe("true");
    expect(prefs.get("folia-toc")).toBe("expanded");

    collapseBtn.click();
    expect(doc1.documentElement.dataset.toc).toBe("collapsed");
    expect(toggleBtn.getAttribute("aria-expanded")).toBe("false");
    expect(prefs.get("folia-toc")).toBe("collapsed");

    const doc2 = runClient(longHtml, prefs);
    expect(doc2.documentElement.dataset.toc).toBe("collapsed");
    expect(doc2.getElementById("toc-toggle")?.getAttribute("aria-expanded")).toBe("false");
  });

  test("groups repeated in-page backlinks into default-collapsed list items and renders inline math section labels", async () => {
    const root = makeTempDir("folia-backlinks-");
    const contentDir = join(root, "content", "notes");
    mkdirSync(contentDir, { recursive: true });

    writeFileSync(
      join(contentDir, "target.md"),
      `---
title: 目标页面
---

正文内容。
`,
      "utf8",
    );

    writeFileSync(
      join(contentDir, "single-ref.md"),
      `---
title: 单次引用页
---

## 核心引理

见 [[notes/target]]。
`,
      "utf8",
    );

    writeFileSync(
      join(contentDir, "multi-ref.md"),
      `---
title: 多次引用页
---

开头先引用一次 [[notes/target]]。

## 第一节

这里又引用了一次 [[notes/target]]。

## 第二节：概率核范畴 $\\mathsf{Stoch}$

这里再引用一次 [[notes/target]]。
`,
      "utf8",
    );

    const outDir = join(root, "_site");
    const result = await buildSite({ rootDir: root, outDir, skipFonts: true });
    expect(result.warnings).toEqual([]);

    const targetHtml = readFileSync(join(outDir, "notes/target/index.html"), "utf8");
    const { document } = parseHTML(targetHtml);

    const panel = document.querySelector(".backlinks-panel");
    expect(panel).not.toBeNull();
    expect(panel?.querySelector(".backlinks-title")?.textContent?.trim()).toBe(
      "引用了本页的记录（2）",
    );
    expect(panel?.querySelector(".backlinks-total")?.textContent?.trim()).toBe("共 4 处引用");

    const singleItems = panel?.querySelectorAll(".backlinks-item-single");
    expect(singleItems?.length).toBe(1);
    const singleLink = singleItems?.[0]?.querySelector("a.backlinks-row-link");
    expect(singleLink?.getAttribute("href")).toBe("/notes/single-ref/#核心引理");
    expect(singleLink?.querySelector(".backlinks-page-title")?.textContent?.trim()).toBe(
      "单次引用页",
    );
    expect(singleLink?.querySelector(".backlinks-section-label")?.textContent?.trim()).toBe(
      "核心引理",
    );

    const groupItems = panel?.querySelectorAll(".backlinks-item-group");
    expect(groupItems?.length).toBe(1);
    const details = groupItems?.[0]?.querySelector("details.backlinks-group");
    expect(details).not.toBeNull();
    expect(details?.hasAttribute("open")).toBe(false);
    expect(details?.querySelector(".backlinks-page-title")?.textContent?.trim()).toBe(
      "多次引用页",
    );
    expect(details?.querySelector(".backlinks-count")?.textContent?.trim()).toBe("3 处");

    const sublinks = Array.from(details?.querySelectorAll("a.backlinks-sublink") ?? []);
    expect(sublinks.length).toBe(3);
    expect(sublinks[0]?.getAttribute("href")).toBe("/notes/multi-ref/");
    expect(sublinks[0]?.textContent?.trim()).toBe("页首正文");
    expect(sublinks[1]?.getAttribute("href")).toBe("/notes/multi-ref/#第一节");
    expect(sublinks[1]?.textContent?.trim()).toBe("第一节");
    expect(sublinks[2]?.getAttribute("href")).toContain("/notes/multi-ref/#");
    expect(sublinks[2]?.querySelector(".katex")).not.toBeNull();
    expect(sublinks[2]?.querySelector(".katex-error")).toBeNull();
    expect(sublinks[2]?.querySelector(".katex-html")?.textContent).toBe("Stoch");
  });
});
