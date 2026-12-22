import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import yaml from "js-yaml";
import { loadGlobalMacros, loadSiteConfig, parseCliArgs } from "./config.ts";
import {
  decryptPageForBuild,
  encryptString,
  isSealedBody,
  pageAad,
  resolvePassphrase,
  type ScryptParams,
} from "./crypto.ts";
import { buildSubsetFonts, copyKatexAssets } from "./fonts.ts";
import { resolveMacrosForFile } from "./macros.ts";
import { renderInlineMathPreview, renderMarkdown } from "./markdown.ts";
import { stripRuby } from "./ruby.ts";
import { renderBacklinksHtml, renderPageHtml, renderTocListItemsHtml } from "./theme/layout.ts";
import type {
  AnchorTarget,
  BreadcrumbItem,
  ChildPageSummary,
  EncryptedPagePayload,
  LinkPreviewItem,
  NavGroup,
  NavItem,
  PageFrontmatter,
  PageRecord,
  SearchIndexItem,
  SectionMeta,
  SiteConfig,
} from "./types.ts";

export const ENGINE_ROOT = resolve(import.meta.dir, "..");
const LOCKED_EXCERPT = "已加密笔记 · 输入口令解锁阅读";
let cachedVaultBundle: string | null = null;

async function buildVaultClientBundle(bustCache = false): Promise<string> {
  if (cachedVaultBundle && !bustCache) return cachedVaultBundle;
  const entry = resolve(ENGINE_ROOT, "src/theme/vault.ts");
  const out = await Bun.build({
    entrypoints: [entry],
    target: "browser",
    minify: true,
  });
  if (!out.success || out.outputs.length === 0) {
    const details = out.logs.map((l) => l.message).join("; ");
    throw new Error(`Failed to bundle vault.js: ${details}`);
  }
  cachedVaultBundle = await out.outputs[0].text();
  return cachedVaultBundle;
}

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
  return stripRuby(md)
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

export function collectJapaneseCorpus(pages: Pick<PageRecord, "frontmatter" | "html">[]): string {
  const chunks: string[] = [];
  for (const { frontmatter, html } of pages) {
    const wholePage = frontmatter.lang === "ja";
    if (wholePage) {
      chunks.push(frontmatter.title, frontmatter.subtitle ?? "", frontmatter.description ?? "",
        frontmatter.bannerCaption ?? "", ...(frontmatter.tags ?? []));
    } else if (!/lang\s*=/i.test(html)) continue;
    // Match rendered language boundaries, including raw HTML and nested books.
    new HTMLRewriter().on(wholePage ? "article" : '[lang="ja"]', {
      text(chunk) { chunks.push(chunk.text); },
    }).transform(wholePage ? `<article>${html}</article>` : html);
  }
  const text = chunks.join("").trim();
  if (!text) return "";
  const kana = Array.from({ length: 0xc0 }, (_, i) => String.fromCharCode(0x3040 + i)).join("");
  return text + kana + "、。ー・々「」『』！？…";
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

  const walkDirs = (dir: string, prefix: string, parentEncrypted: boolean) => {
    for (const entry of readdirSync(dir)) {
      if (entry.startsWith(".") || entry.startsWith("_")) continue;
      const full = join(dir, entry);
      if (!statSync(full).isDirectory()) continue;
      const relKey = prefix ? `${prefix}/${entry}` : entry;
      const metaPath = join(full, "_section.yaml");
      let encrypted = parentEncrypted;
      if (existsSync(metaPath)) {
        const parsed = (yaml.load(readFileSync(metaPath, "utf8")) as Partial<SectionMeta>) ?? {};
        if (typeof parsed.encrypted === "boolean") {
          encrypted = parsed.encrypted;
        }
        map.set(relKey, {
          title: parsed.title ?? entry,
          order: parsed.order ?? 50,
          collapsed: parsed.collapsed,
          encrypted,
          description: parsed.description,
        });
      } else {
        map.set(relKey, { title: entry, order: 50, encrypted });
      }
      walkDirs(full, relKey, encrypted);
    }
  };

  walkDirs(contentRoot, "", false);
  return map;
}

function isFolderEncrypted(relPath: string, sectionMeta: Map<string, SectionMeta>): boolean {
  const normalized = relPath.replace(/\\/g, "/");
  const parts = normalized.split("/");
  if (parts.length <= 1) return false;
  const folderKey = parts.slice(0, -1).join("/");
  return sectionMeta.get(folderKey)?.encrypted === true;
}

function sortNavItems(items: NavItem[]): void {
  items.sort((a, b) => a.order - b.order || a.title.localeCompare(b.title, "zh-CN"));
  for (const item of items) {
    if (item.children && item.children.length > 0) {
      sortNavItems(item.children);
    } else {
      item.children = undefined;
    }
  }
}

function countDescendantPages(item: NavItem): number {
  if (!item.children || item.children.length === 0) return 0;
  let total = 0;
  for (const child of item.children) {
    if (child.slug) total += 1;
    total += countDescendantPages(child);
  }
  return total;
}

function findFirstDescendantPage(item: NavItem): NavItem | undefined {
  if (item.slug && item.url) return item;
  if (!item.children) return undefined;
  for (const child of item.children) {
    const found = findFirstDescendantPage(child);
    if (found) return found;
  }
  return undefined;
}

function isDescendantOf(candidate: NavItem, potentialAncestor: NavItem): boolean {
  if (!potentialAncestor.children) return false;
  for (const child of potentialAncestor.children) {
    if (child === candidate || isDescendantOf(candidate, child)) return true;
  }
  return false;
}

function buildPageExcerpt(page: PageRecord): string {
  return (
    page.frontmatter.description ??
    page.frontmatter.subtitle ??
    `${page.plainText.slice(0, 68)}${page.plainText.length > 68 ? "…" : ""}`
  );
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
  /** Optional vault passphrase override (otherwise reads FOLIA_PASSPHRASE or .folia-passphrase) */
  passphrase?: string;
  /** Fail build if any encrypted page is unsealed plaintext on disk */
  requireSealed?: boolean;
  /** Optional scrypt parameters for HTML payload encryption (tests may pass lighter params) */
  scryptParams?: Partial<ScryptParams>;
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
  const warnings: string[] = [];
  const vaultPassphrase = resolvePassphrase(siteRoot, opts.passphrase);
  const requireSealed =
    Boolean(opts.requireSealed) || process.env.FOLIA_REQUIRE_SEALED === "1";

  // Pass 1: parse frontmatter, decrypt sealed sources in memory, resolve 3-tier macros, and index anchors
  for (const filePath of files) {
    const relPath = relative(contentRoot, filePath);
    const raw = readFileSync(filePath, "utf8");
    const fallbackTitle = basename(filePath, ".md");
    const parsedPage = parseFrontmatter(raw, fallbackTitle);
    let frontmatter = parsedPage.frontmatter;
    let body = parsedPage.body;

    const inheritedEncrypted = isFolderEncrypted(relPath, sectionMeta);
    const bodyIsSealed = isSealedBody(body);
    const encrypted =
      frontmatter.encrypted === false && !bodyIsSealed
        ? false
        : frontmatter.encrypted === true || inheritedEncrypted || bodyIsSealed;

    let wasSealed = false;
    if (encrypted) {
      if (!vaultPassphrase) {
        throw new Error(
          `Encrypted page "${relPath}" requires a vault passphrase. Set FOLIA_PASSPHRASE, create .folia-passphrase, or pass --passphrase.`,
        );
      }
      if (bodyIsSealed) {
        const decrypted = decryptPageForBuild(frontmatter, body, vaultPassphrase);
        frontmatter = decrypted.frontmatter;
        body = decrypted.body;
        wasSealed = decrypted.wasSealed;
      } else if (requireSealed) {
        throw new Error(
          `Unsealed plaintext detected in encrypted page "${relPath}". Run vault encrypt before building in strict mode.`,
        );
      } else {
        warnings.push(
          `[encrypted] ${relPath} is currently plaintext on disk; run vault encrypt before committing.`,
        );
      }
    }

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
      kind: encrypted ? "encrypted" : "page",
      excerpt: encrypted ? LOCKED_EXCERPT : pageExcerpt,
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
      breadcrumbs: [],
      childPages: [],
      wordCount: countWords(plainText),
      hasInlineNotes: pass1.hasInlineNotes,
      hasRuby: pass1.hasRuby,
      encrypted,
      wasSealed,
    });
  }

  // Pass 2: render full HTML, resolve cross-page wikilinks, collect backlinks & warnings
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
    page.hasRuby = res.hasRuby;
    warnings.push(...res.warnings);

    // Refresh anchorIndex with Pass 2 anchors that carry KaTeX-rendered preview HTML
    const pageAnchor = anchorIndex.get(page.slug);
    if (pageAnchor && !page.encrypted) {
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
      // Never leak references from an encrypted page onto a public page's backlinks panel
      if (page.encrypted && !targetPage.encrypted) continue;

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

  // Build ordered hierarchical navigation groups (supports nested subfolders & frontmatter `parent`)
  const navGroupMap = new Map<string, NavGroup>();
  const folderNodesByGroup = new Map<string, Map<string, NavItem>>();
  const navItemBySlug = new Map<string, { item: NavItem; parentList: NavItem[] }>();

  const ensureGroup = (sectionKey: string): NavGroup => {
    let group = navGroupMap.get(sectionKey);
    if (!group) {
      const meta = sectionMeta.get(sectionKey) ?? { title: sectionKey, order: 50 };
      group = {
        key: sectionKey,
        title: meta.title,
        order: meta.order,
        collapsed: meta.collapsed,
        items: [],
      };
      navGroupMap.set(sectionKey, group);
      folderNodesByGroup.set(sectionKey, new Map());
    }
    return group;
  };

  const ensureFolderNode = (sectionKey: string, folderSegments: string[]): NavItem => {
    const group = ensureGroup(sectionKey);
    const folderMap = folderNodesByGroup.get(sectionKey)!;
    let currentList = group.items;
    let currentKey = sectionKey;
    let currentNode: NavItem | undefined;

    for (const seg of folderSegments) {
      currentKey = `${currentKey}/${seg}`;
      let node = folderMap.get(currentKey);
      if (!node) {
        const meta = sectionMeta.get(currentKey);
        node = {
          key: currentKey,
          title: meta?.title ?? seg,
          order: meta?.order ?? 50,
          collapsed: meta?.collapsed,
          children: [],
        };
        folderMap.set(currentKey, node);
        currentList.push(node);
      }
      if (!node.children) node.children = [];
      currentList = node.children;
      currentNode = node;
    }
    return currentNode!;
  };

  for (const page of pages) {
    if (page.frontmatter.hidden) continue;
    const group = ensureGroup(page.sectionKey);
    const badge = page.frontmatter.layout === "timeline" ? "日志" : undefined;

    if (page.sectionKey === "_root") {
      const item: NavItem = {
        key: page.slug,
        title: page.frontmatter.title,
        slug: page.slug,
        url: page.url,
        order: page.frontmatter.order ?? 100,
        badge,
        collapsed: page.frontmatter.collapsed,
        encrypted: page.encrypted || undefined,
      };
      group.items.push(item);
      navItemBySlug.set(page.slug, { item, parentList: group.items });
      continue;
    }

    const noExt = page.relPath.replace(/\.md$/i, "").replace(/\\/g, "/");
    const parts = noExt.split("/");

    // Top-level section index (e.g. latin/index.md) stays a direct item in the section group
    if (parts.length === 2 && parts[1] === "index") {
      const item: NavItem = {
        key: page.slug,
        title: page.frontmatter.title,
        slug: page.slug,
        url: page.url,
        order: page.frontmatter.order ?? 100,
        badge,
        collapsed: page.frontmatter.collapsed,
        encrypted: page.encrypted || undefined,
      };
      group.items.push(item);
      navItemBySlug.set(page.slug, { item, parentList: group.items });
      continue;
    }

    const subParts = parts.slice(1);
    const isSubdirIndex = subParts.length >= 2 && subParts[subParts.length - 1] === "index";

    if (isSubdirIndex) {
      const folderSegs = subParts.slice(0, -1);
      const node = ensureFolderNode(page.sectionKey, folderSegs);
      const folderMeta = sectionMeta.get(node.key);
      node.title = page.frontmatter.title;
      node.slug = page.slug;
      node.url = page.url;
      node.order = page.frontmatter.order ?? folderMeta?.order ?? 100;
      node.badge = badge;
      node.collapsed = page.frontmatter.collapsed ?? folderMeta?.collapsed;
      node.encrypted = page.encrypted || undefined;
      const parentList =
        folderSegs.length === 1
          ? group.items
          : folderNodesByGroup
              .get(page.sectionKey)!
              .get(`${page.sectionKey}/${folderSegs.slice(0, -1).join("/")}`)!.children!;
      navItemBySlug.set(page.slug, { item: node, parentList });
    } else {
      const folderSegs = subParts.slice(0, -1);
      const targetList =
        folderSegs.length > 0 ? ensureFolderNode(page.sectionKey, folderSegs).children! : group.items;
      const item: NavItem = {
        key: page.slug,
        title: page.frontmatter.title,
        slug: page.slug,
        url: page.url,
        order: page.frontmatter.order ?? 100,
        badge,
        collapsed: page.frontmatter.collapsed,
        encrypted: page.encrypted || undefined,
      };
      targetList.push(item);
      navItemBySlug.set(page.slug, { item, parentList: targetList });
    }
  }

  // Optional frontmatter `parent` re-parenting
  for (const page of pages) {
    if (page.frontmatter.hidden || !page.frontmatter.parent) continue;
    const rawParent = page.frontmatter.parent.trim().replace(/^\/+|\/+$/g, "");
    if (!rawParent) continue;
    const entry = navItemBySlug.get(page.slug);
    if (!entry) continue;
    const targetEntry =
      navItemBySlug.get(rawParent) ??
      (page.sectionKey !== "_root"
        ? navItemBySlug.get(`${page.sectionKey}/${rawParent}`)
        : undefined);
    if (!targetEntry) continue;
    if (targetEntry.item === entry.item || isDescendantOf(targetEntry.item, entry.item)) continue;

    const idx = entry.parentList.indexOf(entry.item);
    if (idx !== -1) entry.parentList.splice(idx, 1);
    if (!targetEntry.item.children) targetEntry.item.children = [];
    targetEntry.item.children.push(entry.item);
    entry.parentList = targetEntry.item.children;
  }

  const navGroups = Array.from(navGroupMap.values()).sort((a, b) => a.order - b.order);
  for (const g of navGroups) {
    sortNavItems(g.items);
  }

  // Depth-first traversal to compute orderedDocs, breadcrumbs, childPages, and search section paths
  const orderedDocs: PageRecord[] = [];
  const pageSectionTrail = new Map<string, string>();

  const populateNavMetadata = (
    items: NavItem[],
    trail: BreadcrumbItem[],
    depth: number,
  ) => {
    for (const item of items) {
      if (item.slug) {
        const page = pageBySlug.get(item.slug);
        if (page) {
          if (page.frontmatter.layout !== "home") {
            orderedDocs.push(page);
          }
          if (depth >= 1 && trail.length > 0) {
            page.breadcrumbs = [...trail];
          }
          if (trail.length > 0) {
            pageSectionTrail.set(page.slug, trail.map((b) => b.title).join(" / "));
          }
          if (item.children && item.children.length > 0 && page.frontmatter.showChildren !== false) {
            const summaries: ChildPageSummary[] = [];
            for (const child of item.children) {
              if (child.slug && child.url) {
                const childPage = pageBySlug.get(child.slug);
                if (childPage) {
                  const subCount = countDescendantPages(child);
                  summaries.push({
                    title: childPage.frontmatter.title,
                    url: childPage.url,
                    description: childPage.encrypted ? LOCKED_EXCERPT : buildPageExcerpt(childPage),
                    badge: child.badge,
                    childCount: subCount > 0 ? subCount : undefined,
                    encrypted: childPage.encrypted || undefined,
                  });
                }
              } else {
                const firstDesc = findFirstDescendantPage(child);
                const subCount = countDescendantPages(child);
                if (firstDesc?.url) {
                  const folderMeta = sectionMeta.get(child.key);
                  summaries.push({
                    title: child.title,
                    url: firstDesc.url,
                    description: folderMeta?.description,
                    childCount: subCount > 0 ? subCount : undefined,
                  });
                }
              }
            }
            page.childPages = summaries;
          }
        }
      }

      if (item.children && item.children.length > 0) {
        populateNavMetadata(
          item.children,
          [...trail, { title: item.title, url: item.url }],
          depth + 1,
        );
      }
    }
  };

  for (const g of navGroups) {
    const initialTrail: BreadcrumbItem[] = g.key === "_root" ? [] : [{ title: g.title }];
    populateNavMetadata(g.items, initialTrail, 0);
  }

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
  cpSync(resolve(ENGINE_ROOT, "src/theme/typeset.js"), join(outDir, "assets/typeset.js"));
  cpSync(resolve(ENGINE_ROOT, "src/theme/client.js"), join(outDir, "assets/client.js"));
  const hasAnyEncrypted = pages.some((p) => p.encrypted);
  if (hasAnyEncrypted) {
    const vaultJs = await buildVaultClientBundle(opts.bustConfigCache);
    writeFileSync(join(outDir, "assets/vault.js"), vaultJs, "utf8");
  }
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
    ...Array.from(sectionMeta.values()).map((m) => `${m.title} ${m.description ?? ""}`),
    ...pages.map(
      (p) =>
        `${p.frontmatter.title} ${p.frontmatter.subtitle ?? ""} ${(p.frontmatter.tags ?? []).join(" ")} ${p.plainText}`,
    ),
    "标点风格全角半角注音",
    "已加密笔记输入口令解锁阅读重新锁定口令错误正在解密记住本次会话显示隐藏密钥",
    // Keep CJK halt punctuation and Source Han Serif ASCII punctuation in the subset.
    "（）［］｛｝、【】《》「」『』“”‘’〈〉〔〕〖〗〘〙〚〛〝〞〟·・——……!\"#$%&'()*+,-./:;<=>?@[\\]^_`{|}~",
    "本页目录导览搜索输入关键词匹配笔记夹注色板外观版面模板书页卡片论文衬线无紧中宽留白中点括号恢复默认配置情景预设柔雾拉丁手稿英式现代编号标签眉标证毕符日期格式复制导入应用关闭点分中文柔雾粉蓝经典藏青暖纸书卷上一篇下一篇引用了本页的记录脚注展开收起日志定理引理命题推论定义注记例证明复制已复制按月份跳转切换倒序正序共条记录章节回到顶部正文字号按单元拆调样式提示卡片数学环境时间线通用容器双链色条边框仅底色无底色流式顶线下划线子页面含篇目录",
  ].join("\n");

  const jpCorpus = opts.skipFonts ? "" : collectJapaneseCorpus(pages);
  const hasCustomFontsCss = opts.skipFonts
    ? false
    : buildSubsetFonts(ENGINE_ROOT, site, outDir, cacheDir, corpus, jpCorpus);

  // Build automatic home directory cards for layout: home (shows top-level docs & folder indices cleanly)
  const homeCardItems: {
    kicker: string;
    title: string;
    url: string;
    desc: string;
    count?: number;
    encrypted?: boolean;
  }[] = [];
  for (const group of navGroups) {
    const secTitle = group.title;
    for (const item of group.items) {
      if (item.slug) {
        const doc = pageBySlug.get(item.slug);
        if (!doc || doc.frontmatter.layout === "home") continue;
        const subCount = countDescendantPages(item);
        homeCardItems.push({
          kicker: secTitle,
          title: doc.frontmatter.title,
          url: doc.url,
          desc: doc.encrypted ? LOCKED_EXCERPT : buildPageExcerpt(doc),
          count: subCount > 0 ? subCount : undefined,
          encrypted: doc.encrypted || undefined,
        });
      } else if (item.children && item.children.length > 0) {
        if (item.collapsed) {
          const firstDesc = findFirstDescendantPage(item);
          const subCount = countDescendantPages(item);
          if (firstDesc?.url) {
            homeCardItems.push({
              kicker: secTitle,
              title: item.title,
              url: firstDesc.url,
              desc: sectionMeta.get(item.key)?.description ?? `收纳 ${subCount} 篇子页面`,
              count: subCount > 0 ? subCount : undefined,
            });
          }
        } else {
          for (const child of item.children) {
            if (!child.slug) continue;
            const doc = pageBySlug.get(child.slug);
            if (!doc || doc.frontmatter.layout === "home") continue;
            const subCount = countDescendantPages(child);
            homeCardItems.push({
              kicker: `${secTitle} · ${item.title}`,
              title: doc.frontmatter.title,
              url: doc.url,
              desc: doc.encrypted ? LOCKED_EXCERPT : buildPageExcerpt(doc),
              count: subCount > 0 ? subCount : undefined,
              encrypted: doc.encrypted || undefined,
            });
          }
        }
      }
    }
  }

  const homeCardsHtml = `<section class="home-grid" aria-label="笔记目录">
    ${homeCardItems
      .map((card) => {
        const countBadge = card.count
          ? `<span class="home-card-count">${card.count} 篇</span>`
          : card.encrypted
            ? `<span class="home-card-lock" title="已加密" aria-label="已加密">🔒</span>`
            : "";
        return `<a class="home-card${card.encrypted ? " is-encrypted" : ""}" href="${escapeHtml(card.url)}">
          <span class="home-card-meta"><span class="home-card-kicker">${escapeHtml(card.kicker)}</span>${countBadge}</span>
          <span class="home-card-title">${escapeHtml(card.title)}</span>
          <p class="home-card-desc">${escapeHtml(card.desc)}</p>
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

    let encryptedEnvelope = undefined;
    if (page.encrypted && vaultPassphrase) {
      const tocItems = page.toc.filter((t) => t.level >= 2 && t.level <= 4);
      const payload: EncryptedPagePayload = {
        html: page.html,
        tocHtml: renderTocListItemsHtml(tocItems),
        tocCount: tocItems.length,
        ...(page.frontmatter.subtitle ? { subtitle: page.frontmatter.subtitle } : {}),
        ...(page.frontmatter.tags && page.frontmatter.tags.length > 0
          ? { tags: page.frontmatter.tags }
          : {}),
        wordCount: page.wordCount,
        hasInlineNotes: page.hasInlineNotes,
        hasRuby: page.hasRuby,
        ...(page.frontmatter.bannerCaption ? { bannerCaption: page.frontmatter.bannerCaption } : {}),
        ...(page.backlinks.length > 0 ? { backlinksHtml: renderBacklinksHtml(page.backlinks) } : {}),
      };
      encryptedEnvelope = encryptString(
        JSON.stringify(payload),
        vaultPassphrase,
        pageAad(page.slug),
        { scrypt: opts.scryptParams },
      );
    }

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
      encryptedEnvelope,
    });
    writeFileSync(outFile, html, "utf8");
  }

  // Write local full-text search index (encrypted pages are strictly excluded)
  const searchIndex: SearchIndexItem[] = pages
    .filter((p) => !p.encrypted)
    .map((p) => ({
      title: p.frontmatter.title,
      subtitle: p.frontmatter.subtitle,
      url: p.url,
      section: pageSectionTrail.get(p.slug) ?? sectionMeta.get(p.sectionKey)?.title ?? "笔记",
      tags: p.frontmatter.tags ?? [],
      headings: p.toc.map((t) => ({ id: t.id, text: t.text })),
      excerpt: p.plainText.slice(0, 120),
      content: p.plainText,
    }));
  writeFileSync(join(outDir, "search-index.json"), JSON.stringify(searchIndex), "utf8");

  // Write compact anchor preview map for WikiLink hover popovers (no encrypted plaintext leaked)
  const encryptedSlugs = new Set(pages.filter((p) => p.encrypted).map((p) => p.slug));
  const linkPreviews: Record<string, LinkPreviewItem> = {};
  for (const [key, target] of anchorIndex.entries()) {
    if (encryptedSlugs.has(target.pageSlug)) {
      if (key !== target.pageSlug) continue;
      linkPreviews[key] = {
        id: target.id,
        pageSlug: target.pageSlug,
        pageUrl: target.pageUrl,
        pageTitle: target.pageTitle,
        label: target.pageTitle,
        kind: "encrypted",
        excerpt: LOCKED_EXCERPT,
      };
      continue;
    }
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
    passphrase: cli.passphrase,
    requireSealed: cli.requireSealed,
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
