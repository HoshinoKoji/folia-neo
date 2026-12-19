import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import yaml from "js-yaml";
import { loadGlobalMacros, loadSiteConfig, parseCliArgs } from "./config.ts";
import { buildSubsetFonts, copyKatexAssets } from "./fonts.ts";
import { resolveMacrosForFile } from "./macros.ts";
import { renderInlineMathPreview, renderMarkdown } from "./markdown.ts";
import { renderPageHtml } from "./theme/layout.ts";
import type {
  AnchorTarget,
  LinkPreviewItem,
  NavGroup,
  PageFrontmatter,
  PageRecord,
  SearchIndexItem,
  SectionMeta,
  SiteConfig,
} from "./types.ts";

export const ENGINE_ROOT = resolve(import.meta.dir, "..");

function walkMarkdownFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const results: string[] = [];
  for (const entry of readdirSync(dir)) {
    if (entry.startsWith(".") || entry.startsWith("_")) continue;
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      results.push(...walkMarkdownFiles(full));
    } else if (entry.endsWith(".md")) {
      results.push(full);
    }
  }
  return results.sort();
}

function parseFrontmatter(raw: string, fallbackTitle: string): {
  frontmatter: PageFrontmatter;
  body: string;
} {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(raw);
  if (!m) {
    return {
      frontmatter: { title: fallbackTitle },
      body: raw,
    };
  }
  const parsed = (yaml.load(m[1]) as Partial<PageFrontmatter> | undefined) ?? {};
  return {
    frontmatter: {
      title: parsed.title ?? fallbackTitle,
      ...parsed,
    },
    body: m[2],
  };
}

function computeSlugAndUrl(relPath: string, basePath: string): {
  slug: string;
  url: string;
  outRelPath: string;
  sectionKey: string;
} {
  const noExt = relPath.replace(/\.md$/i, "").replace(/\\/g, "/");
  if (noExt === "index") {
    return {
      slug: "index",
      url: basePath,
      outRelPath: "index.html",
      sectionKey: "_root",
    };
  }
  const parts = noExt.split("/");
  const sectionKey = parts.length > 1 ? parts[0] : "_root";
  if (parts[parts.length - 1] === "index") {
    const dirSlug = parts.slice(0, -1).join("/");
    return {
      slug: dirSlug,
      url: `${basePath}${dirSlug}/`,
      outRelPath: `${dirSlug}/index.html`,
      sectionKey,
    };
  }
  return {
    slug: noExt,
    url: `${basePath}${noExt}/`,
    outRelPath: `${noExt}/index.html`,
    sectionKey,
  };
}

function stripToPlainText(md: string): string {
  return md
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/\$\$[\s\S]*?\$\$/g, " ")
    .replace(/\$[^$\n]+\$/g, " ")
    .replace(/\{#[a-zA-Z0-9_-]+\}/g, "")
    .replace(/\[\[([^|\]]+)\|([^\]]+)\]\]/g, "$2")
    .replace(/\[\[([^\]]+)\]\]/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/^:{3,}.*$/gm, " ")
    .replace(/[#>*_`~]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function countWords(text: string): number {
  const cjk = (text.match(/[\u4e00-\u9fff]/g) ?? []).length;
  const words = (text.replace(/[\u4e00-\u9fff]/g, " ").match(/[a-zA-Z0-9]+/g) ?? []).length;
  return cjk + words;
}

function loadSectionMeta(contentRoot: string): Map<string, SectionMeta> {
  const map = new Map<string, SectionMeta>();
  map.set("_root", { title: "导览", order: 0 });
  if (!existsSync(contentRoot)) return map;

  for (const entry of readdirSync(contentRoot)) {
    const full = join(contentRoot, entry);
    if (!statSync(full).isDirectory() || entry.startsWith(".")) continue;
    const metaPath = join(full, "_section.yaml");
    if (existsSync(metaPath)) {
      const parsed = (yaml.load(readFileSync(metaPath, "utf8")) as Partial<SectionMeta>) ?? {};
      map.set(entry, {
        title: parsed.title ?? entry,
        order: parsed.order ?? 50,
        collapsed: parsed.collapsed,
        description: parsed.description,
      });
    } else {
      map.set(entry, { title: entry, order: 50 });
    }
  }
  return map;
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export interface BuildOptions {
  rootDir: string;
  basePath?: string;
  devLiveReload?: boolean;
  checkOnly?: boolean;
  bustConfigCache?: boolean;
  /** Skip Python font subsetting (useful for fast unit tests) */
  skipFonts?: boolean;
}

export interface BuildResult {
  site: SiteConfig;
  outDir: string;
  pageCount: number;
  warnings: string[];
  elapsedMs: number;
}

export async function buildSite(opts: BuildOptions): Promise<BuildResult> {
  const t0 = performance.now();
  const siteRoot = resolve(opts.rootDir);
  const site = await loadSiteConfig(siteRoot, opts.basePath, opts.bustConfigCache);
  const globalMacros = await loadGlobalMacros(siteRoot, opts.bustConfigCache);

  const contentRoot = resolve(siteRoot, site.contentDir);
  const publicRoot = resolve(siteRoot, site.publicDir);
  const outDir = resolve(siteRoot, site.outDir);
  const cacheDir = resolve(siteRoot, site.cacheDir);

  const sectionMeta = loadSectionMeta(contentRoot);
  const files = walkMarkdownFiles(contentRoot);

  const pages: PageRecord[] = [];
  const anchorIndex = new Map<string, AnchorTarget>();

  // Pass 1: parse frontmatter, resolve 3-tier macros, and index all headings/anchors
  for (const filePath of files) {
    const relPath = relative(contentRoot, filePath);
    const raw = readFileSync(filePath, "utf8");
    const fallbackTitle = basename(filePath, ".md");
    const { frontmatter, body } = parseFrontmatter(raw, fallbackTitle);
    const { slug, url, sectionKey } = computeSlugAndUrl(relPath, site.basePath);
    const macros = resolveMacrosForFile(contentRoot, filePath, globalMacros, frontmatter.macros);
    const plainText = stripToPlainText(body);

    const pass1 = renderMarkdown(body, {
      filePath: relPath,
      pageSlug: slug,
      pageUrl: url,
      pageTitle: frontmatter.title,
      macros,
      anchorIndex,
      cacheDir,
      publicDir: publicRoot,
      customCallouts: site.callouts,
      isTimelineLayout: frontmatter.layout === "timeline",
      collectOnly: true,
    });

    const pageExcerptRaw = (frontmatter.description ?? frontmatter.subtitle ?? plainText).trim();
    const pageExcerpt =
      pageExcerptRaw.length > 180 ? `${pageExcerptRaw.slice(0, 180).trim()}…` : pageExcerptRaw;

    anchorIndex.set(slug, {
      id: slug,
      pageSlug: slug,
      pageUrl: url,
      pageTitle: frontmatter.title,
      label: frontmatter.title,
      kind: "page",
      excerpt: pageExcerpt,
    });
    for (const anchor of pass1.anchors) {
      anchorIndex.set(anchor.id, anchor);
    }

    pages.push({
      filePath,
      relPath,
      sectionKey,
      slug,
      url,
      frontmatter,
      rawBody: body,
      macros,
      html: "",
      toc: pass1.toc,
      plainText,
      outboundLinks: [],
      anchors: pass1.anchors,
      backlinks: [],
      wordCount: countWords(plainText),
      hasInlineNotes: pass1.hasInlineNotes,
    });
  }

  // Pass 2: render full HTML, resolve cross-page wikilinks, collect backlinks & warnings
  const warnings: string[] = [];
  const pageBySlug = new Map(pages.map((p) => [p.slug, p]));

  for (const page of pages) {
    const res = renderMarkdown(page.rawBody, {
      filePath: page.relPath,
      pageSlug: page.slug,
      pageUrl: page.url,
      pageTitle: page.frontmatter.title,
      macros: page.macros,
      anchorIndex,
      cacheDir,
      publicDir: publicRoot,
      customCallouts: site.callouts,
      isTimelineLayout: page.frontmatter.layout === "timeline",
      collectOnly: false,
    });

    page.html = res.html;
    page.toc = res.toc;
    page.outboundLinks = res.outboundLinks;
    page.anchors = res.anchors;
    page.hasInlineNotes = res.hasInlineNotes;
    warnings.push(...res.warnings);

    // Refresh anchorIndex with Pass 2 anchors that carry KaTeX-rendered preview HTML
    const pageAnchor = anchorIndex.get(page.slug);
    if (pageAnchor) {
      const pageLabelHtml = renderInlineMathPreview(page.frontmatter.title, page.macros);
      const pageExcerptHtml = renderInlineMathPreview(
        (page.frontmatter.description ?? page.frontmatter.subtitle ?? "").trim(),
        page.macros,
      );
      if (pageLabelHtml) pageAnchor.labelHtml = pageLabelHtml;
      if (pageExcerptHtml) pageAnchor.excerptHtml = pageExcerptHtml;
    }
    for (const anchor of res.anchors) {
      anchorIndex.set(anchor.id, anchor);
    }

    for (const link of res.outboundLinks) {
      const target = anchorIndex.get(link.targetId);
      if (!target) continue;
      const targetPage = pageBySlug.get(target.pageSlug);
      if (!targetPage || targetPage.slug === page.slug) continue;

      const dedupeKey = `${page.slug}#${link.fromAnchor ?? ""}`;
      const exists = targetPage.backlinks.some(
        (b) => `${b.fromSlug}#${b.fromAnchor ?? ""}` === dedupeKey,
      );
      if (!exists) {
        targetPage.backlinks.push({
          fromSlug: page.slug,
          fromUrl: page.url,
          fromTitle: page.frontmatter.title,
          fromAnchor: link.fromAnchor,
          fromLabel: link.fromLabel,
        });
      }
    }
  }

  // Build ordered navigation groups
  const navGroupMap = new Map<string, NavGroup>();
  for (const page of pages) {
    if (page.frontmatter.hidden) continue;
    const meta = sectionMeta.get(page.sectionKey) ?? {
      title: page.sectionKey,
      order: 50,
    };
    if (!navGroupMap.has(page.sectionKey)) {
      navGroupMap.set(page.sectionKey, {
        key: page.sectionKey,
        title: meta.title,
        order: meta.order,
        collapsed: meta.collapsed,
        items: [],
      });
    }
    navGroupMap.get(page.sectionKey)!.items.push({
      title: page.frontmatter.title,
      slug: page.slug,
      url: page.url,
      order: page.frontmatter.order ?? 100,
      badge: page.frontmatter.layout === "timeline" ? "日志" : undefined,
    });
  }

  const navGroups = Array.from(navGroupMap.values()).sort((a, b) => a.order - b.order);
  for (const g of navGroups) {
    g.items.sort((a, b) => a.order - b.order || a.title.localeCompare(b.title, "zh-CN"));
  }

  const orderedDocs = navGroups
    .flatMap((g) => g.items.map((item) => pageBySlug.get(item.slug)!))
    .filter((p) => p && p.frontmatter.layout !== "home");

  if (opts.checkOnly) {
    return {
      site,
      outDir,
      pageCount: pages.length,
      warnings,
      elapsedMs: performance.now() - t0,
    };
  }

  // Clean and prepare output directory
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(join(outDir, "assets"), { recursive: true });

  // Copy engine theme assets, default mascot & favicon, and KaTeX self-hosted CSS + fonts
  cpSync(resolve(ENGINE_ROOT, "src/theme/styles.css"), join(outDir, "assets/styles.css"));
  cpSync(resolve(ENGINE_ROOT, "src/theme/client.js"), join(outDir, "assets/client.js"));
  cpSync(
    resolve(ENGINE_ROOT, "assets/mascot-default.webp"),
    join(outDir, "assets/mascot-default.webp"),
  );
  cpSync(
    resolve(ENGINE_ROOT, "assets/favicon.png"),
    join(outDir, "assets/favicon.png"),
  );
  copyKatexAssets(ENGINE_ROOT, outDir);

  // Copy static public assets from the user's site root (can override mascot, banners, favicon, etc.)
  if (existsSync(publicRoot)) {
    cpSync(publicRoot, outDir, { recursive: true });
  }

  const hasFavicon = existsSync(join(outDir, "favicon.ico"));

  // Build self-hosted subset WOFF2 fonts if source fonts are installed
  const corpus = [
    site.title,
    site.subtitle,
    site.description,
    ...navGroups.map((g) => g.title),
    ...pages.map(
      (p) =>
        `${p.frontmatter.title} ${p.frontmatter.subtitle ?? ""} ${(p.frontmatter.tags ?? []).join(" ")} ${p.plainText}`,
    ),
    "本页目录导览搜索输入关键词匹配笔记夹注色板外观版面模板书页卡片论文衬线无紧中宽留白中点括号恢复默认配置情景预设柔雾拉丁手稿英式现代编号标签眉标证毕符日期格式复制导入应用关闭点分中文柔雾粉蓝经典藏青暖纸书卷上一篇下一篇引用了本页的记录脚注展开收起日志定理引理命题推论定义注记例证明复制已复制按月份跳转切换倒序正序共条记录章节回到顶部",
  ].join("\n");

  const hasCustomFontsCss = opts.skipFonts
    ? false
    : buildSubsetFonts(ENGINE_ROOT, site, outDir, cacheDir, corpus);

  // Build automatic home directory cards for layout: home
  const homeCardsHtml = `<section class="home-grid" aria-label="笔记目录">
    ${orderedDocs
      .map((doc) => {
        const secTitle = sectionMeta.get(doc.sectionKey)?.title ?? "";
        const desc =
          doc.frontmatter.description ??
          doc.frontmatter.subtitle ??
          `${doc.plainText.slice(0, 68)}${doc.plainText.length > 68 ? "…" : ""}`;
        return `<a class="home-card" href="${escapeHtml(doc.url)}">
          <span class="home-card-kicker">${escapeHtml(secTitle)}</span>
          <span class="home-card-title">${escapeHtml(doc.frontmatter.title)}</span>
          <p class="home-card-desc">${escapeHtml(desc)}</p>
        </a>`;
      })
      .join("\n")}
  </section>`;

  // Write every page HTML
  for (const page of pages) {
    const { outRelPath } = computeSlugAndUrl(page.relPath, site.basePath);
    const outFile = join(outDir, outRelPath);
    mkdirSync(dirname(outFile), { recursive: true });

    const docIdx = orderedDocs.findIndex((p) => p.slug === page.slug);
    const prevPage = docIdx > 0 ? orderedDocs[docIdx - 1] : undefined;
    const nextPage =
      docIdx >= 0 && docIdx < orderedDocs.length - 1 ? orderedDocs[docIdx + 1] : undefined;

    const html = renderPageHtml({
      page,
      site,
      navGroups,
      prevPage,
      nextPage,
      hasCustomFontsCss,
      hasFavicon,
      devLiveReload: opts.devLiveReload,
      homeCardsHtml: page.frontmatter.layout === "home" ? homeCardsHtml : undefined,
    });
    writeFileSync(outFile, html, "utf8");
  }

  // Write local full-text search index
  const searchIndex: SearchIndexItem[] = pages.map((p) => ({
    title: p.frontmatter.title,
    subtitle: p.frontmatter.subtitle,
    url: p.url,
    section: sectionMeta.get(p.sectionKey)?.title ?? "笔记",
    tags: p.frontmatter.tags ?? [],
    headings: p.toc.map((t) => ({ id: t.id, text: t.text })),
    excerpt: p.plainText.slice(0, 120),
    content: p.plainText,
  }));
  writeFileSync(join(outDir, "search-index.json"), JSON.stringify(searchIndex), "utf8");

  // Write compact anchor preview map for WikiLink hover popovers
  const linkPreviews: Record<string, LinkPreviewItem> = {};
  for (const [key, target] of anchorIndex.entries()) {
    linkPreviews[key] = {
      id: target.id,
      pageSlug: target.pageSlug,
      pageUrl: target.pageUrl,
      pageTitle: target.pageTitle,
      label: target.label,
      ...(target.labelHtml ? { labelHtml: target.labelHtml } : {}),
      kind: target.kind,
      excerpt: target.excerpt ?? "",
      ...(target.excerptHtml ? { excerptHtml: target.excerptHtml } : {}),
    };
  }
  writeFileSync(join(outDir, "link-previews.json"), JSON.stringify(linkPreviews), "utf8");

  return {
    site,
    outDir,
    pageCount: pages.length,
    warnings,
    elapsedMs: performance.now() - t0,
  };
}

if (import.meta.main) {
  const cli = parseCliArgs(process.argv.slice(2));
  const result = await buildSite({
    rootDir: cli.rootDir,
    basePath: cli.basePath,
    checkOnly: cli.checkOnly,
  });
  console.log(
    `[folia-neo] ${cli.checkOnly ? "Checked" : "Built"} ${result.pageCount} pages in ${result.elapsedMs.toFixed(0)}ms` +
      (result.site.basePath !== "/" ? ` (basePath=${result.site.basePath})` : ""),
  );
  if (result.warnings.length > 0) {
    console.warn(`[folia-neo] ${result.warnings.length} warning(s):`);
    for (const w of result.warnings) console.warn(`  ${w}`);
    if (cli.checkOnly) process.exit(1);
  }
}
