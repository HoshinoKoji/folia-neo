import type { VaultEnvelope } from "../crypto.ts";
import type {
  BacklinkEntry,
  CustomCalloutConfig,
  NavGroup,
  NavItem,
  PageRecord,
  SiteConfig,
  TocItem,
} from "../types.ts";

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function joinBase(basePath: string, rel: string): string {
  if (/^https?:\/\//i.test(rel) || rel.startsWith("data:")) return rel;
  const cleanRel = rel.replace(/^\/+/, "");
  return `${basePath}${cleanRel}`;
}

function sanitizeCalloutKey(key: string): string {
  return key.trim().toLowerCase().replace(/[^a-z0-9_-]/g, "");
}

function sanitizeCssValue(value: string | undefined): string {
  if (!value) return "";
  return value
    .replace(/<\/?style[^>]*>/gi, "")
    .replace(/[{};<>]/g, "")
    .trim();
}

function buildCustomCalloutsStyle(callouts?: Record<string, CustomCalloutConfig>): string {
  if (!callouts) return "";
  const rules: string[] = [];

  for (const [rawKey, cfg] of Object.entries(callouts)) {
    const key = sanitizeCalloutKey(rawKey);
    if (!key || !cfg) continue;

    const color = sanitizeCssValue(cfg.color);
    const bg = sanitizeCssValue(cfg.bg);
    const darkColor = sanitizeCssValue(cfg.darkColor);
    const darkBg = sanitizeCssValue(cfg.darkBg);

    const lightDecls: string[] = [];
    if (color) lightDecls.push(`--callout-accent: ${color};`);
    if (bg) {
      lightDecls.push(`--callout-bg: ${bg};`);
    } else if (color) {
      lightDecls.push(`--callout-bg: color-mix(in srgb, ${color} 9%, transparent);`);
    }
    if (lightDecls.length > 0) {
      rules.push(`.callout-${key} { ${lightDecls.join(" ")} }`);
    }

    const darkDecls: string[] = [];
    if (darkColor) darkDecls.push(`--callout-accent: ${darkColor};`);
    if (darkBg) {
      darkDecls.push(`--callout-bg: ${darkBg};`);
    } else if (darkColor) {
      darkDecls.push(`--callout-bg: color-mix(in srgb, ${darkColor} 13%, transparent);`);
    } else if (!bg && color) {
      darkDecls.push(`--callout-bg: color-mix(in srgb, ${color} 14%, transparent);`);
    }
    if (darkDecls.length > 0) {
      rules.push(`[data-mode="dark"] .callout-${key} { ${darkDecls.join(" ")} }`);
    }
  }

  if (rules.length === 0) return "";
  return `<style id="folia-custom-callouts">\n${rules.join("\n")}\n  </style>`;
}

export interface RenderPageOptions {
  page: PageRecord;
  site: SiteConfig;
  navGroups: NavGroup[];
  prevPage?: PageRecord;
  nextPage?: PageRecord;
  hasCustomFontsCss: boolean;
  hasFavicon: boolean;
  devLiveReload?: boolean;
  homeCardsHtml?: string;
  encryptedEnvelope?: VaultEnvelope;
  /** Base path for search-index.json and link-previews.json (defaults to site.basePath) */
  indexBasePath?: string;
  /** Target URL for the topbar brand link (defaults to site.basePath) */
  homeHref?: string;
}

export function renderTocListItemsHtml(tocItems: TocItem[]): string {
  return tocItems
    .map(
      (t) =>
        `<li class="toc-item level-${t.level}"><a href="#${escapeHtml(t.id)}">${t.html ?? escapeHtml(t.text)}</a></li>`,
    )
    .join("\n");
}

interface BacklinkGroup {
  fromSlug: string;
  fromUrl: string;
  fromTitle: string;
  entries: BacklinkEntry[];
}

export function renderBacklinksHtml(backlinks: BacklinkEntry[]): string {
  if (backlinks.length === 0) return "";

  const groups: BacklinkGroup[] = [];
  const groupBySlug = new Map<string, BacklinkGroup>();
  for (const entry of backlinks) {
    let group = groupBySlug.get(entry.fromSlug);
    if (!group) {
      group = {
        fromSlug: entry.fromSlug,
        fromUrl: entry.fromUrl,
        fromTitle: entry.fromTitle,
        entries: [],
      };
      groupBySlug.set(entry.fromSlug, group);
      groups.push(group);
    }
    group.entries.push(entry);
  }

  const totalRefsMeta =
    backlinks.length > groups.length
      ? `<span class="backlinks-total">共 ${backlinks.length} 处引用</span>`
      : "";

  const itemsHtml = groups
    .map((group) => {
      if (group.entries.length === 1) {
        const entry = group.entries[0];
        const href = entry.fromAnchor ? `${entry.fromUrl}#${entry.fromAnchor}` : entry.fromUrl;
        const labelHtml = entry.fromLabel
          ? (entry.fromLabelHtml ?? escapeHtml(entry.fromLabel))
          : "";
        return `<li class="backlinks-item backlinks-item-single"><a class="backlinks-row-link" href="${escapeHtml(href)}"><span class="backlinks-icon" aria-hidden="true">↩</span><span class="backlinks-row-text"><span class="backlinks-page-title">${escapeHtml(group.fromTitle)}</span>${labelHtml ? `<span class="backlinks-sep" aria-hidden="true">·</span><span class="backlinks-section-label">${labelHtml}</span>` : ""}</span></a></li>`;
      }

      const subItemsHtml = group.entries
        .map((entry) => {
          const href = entry.fromAnchor ? `${entry.fromUrl}#${entry.fromAnchor}` : entry.fromUrl;
          const subLabel = entry.fromLabel
            ? (entry.fromLabelHtml ?? escapeHtml(entry.fromLabel))
            : entry.fromAnchor
              ? escapeHtml(`#${entry.fromAnchor}`)
              : `<span class="backlinks-sublink-root">页首正文</span>`;
          return `<li><a class="backlinks-sublink" href="${escapeHtml(href)}"><span class="backlinks-sublink-bullet" aria-hidden="true"></span><span class="backlinks-sublink-label">${subLabel}</span></a></li>`;
        })
        .join("\n");

      return `<li class="backlinks-item backlinks-item-group"><details class="backlinks-group"><summary class="backlinks-group-summary"><span class="backlinks-row-main"><span class="backlinks-icon" aria-hidden="true">↩</span><span class="backlinks-page-title">${escapeHtml(group.fromTitle)}</span></span><span class="backlinks-group-meta"><span class="backlinks-count">${group.entries.length} 处</span><span class="backlinks-chevron" aria-hidden="true"></span></span></summary><ul class="backlinks-sublist">${subItemsHtml}</ul></details></li>`;
    })
    .join("\n");

  return `<section class="backlinks-panel" aria-label="反向引用">
          <div class="backlinks-head">
            <h2 class="backlinks-title">引用了本页的记录（${groups.length}）</h2>
            ${totalRefsMeta}
          </div>
          <ul class="backlinks-list">
            ${itemsHtml}
          </ul>
        </section>`;
}

function navItemsContainSlug(items: NavItem[], slug: string): boolean {
  for (const item of items) {
    if (item.slug === slug) return true;
    if (item.children && navItemsContainSlug(item.children, slug)) return true;
  }
  return false;
}

function renderNavItems(items: NavItem[], activeSlug: string): string {
  return items
    .map((item) => {
      const hasChildren = Boolean(item.children && item.children.length > 0);
      const isSelfActive = item.slug === activeSlug;
      const lockBadge = item.encrypted
        ? `<span class="nav-lock" title="已加密" aria-label="已加密">🔒</span>`
        : "";
      const badge = item.badge
        ? `<span class="nav-badge">${escapeHtml(item.badge)}</span>`
        : "";
      const trailingBadges = `${lockBadge}${badge}`;

      if (!hasChildren) {
        if (!item.url) return "";
        const active = isSelfActive ? " active" : "";
        return `<li class="nav-item"><a class="nav-link${active}" href="${escapeHtml(item.url)}"><span>${escapeHtml(item.title)}</span>${trailingBadges}</a></li>`;
      }

      const childHasActive = navItemsContainSlug(item.children!, activeSlug);
      const containsActive = isSelfActive || childHasActive;
      const isCollapsed = Boolean(item.collapsed) && !containsActive;
      const childrenHtml = renderNavItems(item.children!, activeSlug);

      if (item.url) {
        const active = isSelfActive ? " active" : "";
        return `<li class="nav-item nav-branch${isCollapsed ? " is-collapsed" : ""}" data-nav-branch="${escapeHtml(item.key)}" data-has-active="${containsActive ? "true" : "false"}"><div class="nav-branch-row${isSelfActive ? " is-active" : ""}"><a class="nav-link${active}" href="${escapeHtml(item.url)}"><span>${escapeHtml(item.title)}</span>${trailingBadges}</a><button class="nav-branch-toggle" type="button" aria-expanded="${isCollapsed ? "false" : "true"}" aria-label="展开或收起子页面"><span class="nav-group-chevron" aria-hidden="true"></span></button></div><ul class="nav-sublist">${childrenHtml}</ul></li>`;
      }

      return `<li class="nav-item nav-branch${isCollapsed ? " is-collapsed" : ""}" data-nav-branch="${escapeHtml(item.key)}" data-has-active="${containsActive ? "true" : "false"}"><button class="nav-branch-folder" type="button" aria-expanded="${isCollapsed ? "false" : "true"}"><span>${escapeHtml(item.title)}</span><span class="nav-group-chevron" aria-hidden="true"></span></button><ul class="nav-sublist">${childrenHtml}</ul></li>`;
    })
    .filter(Boolean)
    .join("\n");
}

export function renderPageHtml(opts: RenderPageOptions): string {
  const { page, site, navGroups, prevPage, nextPage, encryptedEnvelope } = opts;
  const fm = page.frontmatter;
  const base = site.basePath;
  const indexBase = opts.indexBasePath ?? base;
  const homeHref = opts.homeHref ?? base;
  const isPrivate = page.visibility === "private";
  const isHome = fm.layout === "home";
  const isEncrypted = Boolean(encryptedEnvelope);
  const tocItems = isEncrypted ? [] : page.toc.filter((t) => t.level >= 2 && t.level <= 4);
  const showToc = !isHome && tocItems.length > 0;

  const pageTitle = isHome ? site.title : `${fm.title} · ${site.title}`;
  const description = isEncrypted
    ? "已加密笔记，输入口令后解锁阅读。"
    : (fm.description ?? fm.subtitle ?? site.description);

  const navHtml = navGroups
    .map((group) => {
      const items = renderNavItems(group.items, page.slug);

      if (group.key === "_root") {
        return `<div class="nav-group" data-nav-group="_root"><div class="nav-group-title">${escapeHtml(group.title)}</div><ul class="nav-list">${items}</ul></div>`;
      }

      const containsActive = navItemsContainSlug(group.items, page.slug);
      const isCollapsed = Boolean(group.collapsed) && !containsActive;
      return `<div class="nav-group${isCollapsed ? " is-collapsed" : ""}" data-nav-group="${escapeHtml(group.key)}" data-has-active="${containsActive ? "true" : "false"}"><button class="nav-group-toggle" type="button" aria-expanded="${isCollapsed ? "false" : "true"}"><span>${escapeHtml(group.title)}</span><span class="nav-group-chevron" aria-hidden="true"></span></button><ul class="nav-list">${items}</ul></div>`;
    })
    .join("\n");

  let mascotHtml = "";
  if (site.mascot !== false && site.mascot?.enabled !== false) {
    const m = site.mascot ?? {};
    const imgSrc = joinBase(base, m.image ?? "assets/mascot-default.webp");
    const alt = m.alt ?? "Folia Neo Mascot";
    const label = m.label ?? "Folia Neo";
    const sublabel = m.sublabel ?? "";
    const quotesJson = escapeHtml(JSON.stringify(m.quotes ?? []));
    mascotHtml = `<div class="sidebar-mascot" data-mascot data-quotes="${quotesJson}">
      <div class="mascot-bubble" role="status" aria-live="polite"></div>
      <button class="mascot-btn" type="button" title="戳一戳">
        <img class="mascot-img" src="${escapeHtml(imgSrc)}" alt="${escapeHtml(alt)}" loading="lazy" />
        <span class="mascot-meta">
          <span class="mascot-label">${escapeHtml(label)}</span>
          ${sublabel ? `<span class="mascot-sublabel">${escapeHtml(sublabel)}</span>` : ""}
        </span>
      </button>
    </div>`;
  }

  const tocListItemsHtml = renderTocListItemsHtml(tocItems);

  const tocHeaderHtml = `<div class="toc-header">
          <div class="toc-title">本页目录</div>
          <button class="toc-collapse-btn" type="button" data-toc-collapse aria-label="收起本页目录" title="收起本页目录"><svg class="icon-svg" viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><polyline points="6 4 10 8 6 12" /><line x1="12.5" y1="3.5" x2="12.5" y2="12.5" /></svg></button>
        </div>`;

  const tocHtml = isEncrypted
    ? `<aside class="toc-col" aria-label="本页大纲" data-vault-toc-col hidden>
        ${tocHeaderHtml}
        <ul class="toc-list" data-vault-toc-list></ul>
      </aside>`
    : showToc
      ? `<aside class="toc-col" aria-label="本页大纲">
        ${tocHeaderHtml}
        <ul class="toc-list">
          ${tocListItemsHtml}
        </ul>
      </aside>`
      : "";

  const mobileTocHtml = isEncrypted
    ? `<details class="mobile-toc" id="mobile-toc" data-vault-mobile-toc hidden><summary class="mobile-toc-summary"><span data-vault-mobile-toc-label>本页目录</span><span class="callout-chevron" aria-hidden="true"></span></summary><ul class="mobile-toc-list" data-vault-mobile-toc-list></ul></details>`
    : showToc
      ? `<details class="mobile-toc" id="mobile-toc"><summary class="mobile-toc-summary"><span>本页目录（${tocItems.length}）</span><span class="callout-chevron" aria-hidden="true"></span></summary><ul class="mobile-toc-list">${tocListItemsHtml}</ul></details>`
      : "";

  const metaBits: string[] = [];
  if (fm.date) metaBits.push(`<span>写于 ${escapeHtml(fm.date)}</span>`);
  if (fm.updated) metaBits.push(`<span>更新于 ${escapeHtml(fm.updated)}</span>`);
  if (isEncrypted) {
    metaBits.push(`<span class="vault-pill" data-vault-pill>🔒 已加密</span>`);
    metaBits.push(`<span data-vault-wordcount hidden></span>`);
    metaBits.push(`<span class="vault-tags-slot" data-vault-tags hidden></span>`);
    metaBits.push(
      `<button class="vault-relock-btn" type="button" data-vault-relock hidden title="清除会话口令并重新锁定">🔒 重新锁定</button>`,
    );
  } else {
    if (!isHome) metaBits.push(`<span>约 ${page.wordCount} 字</span>`);
    if (fm.tags && fm.tags.length > 0) {
      metaBits.push(
        ...fm.tags.map((t) => `<span class="tag-pill">${escapeHtml(t)}</span>`),
      );
    }
  }
  const metaHtml =
    metaBits.length > 0 ? `<div class="page-meta">${metaBits.join("")}</div>` : "";

  const breadcrumbsHtml =
    page.breadcrumbs.length > 0
      ? `<nav class="breadcrumbs" aria-label="页面路径">${page.breadcrumbs
          .map((crumb) =>
            crumb.url
              ? `<a class="breadcrumb-link" href="${escapeHtml(crumb.url)}">${escapeHtml(crumb.title)}</a>`
              : `<span class="breadcrumb-label">${escapeHtml(crumb.title)}</span>`,
          )
          .join(`<span class="breadcrumb-sep" aria-hidden="true">›</span>`)}</nav>`
      : "";

  let headerHtml: string;
  if (fm.banner) {
    const isGradient = fm.banner === "gradient";
    const styleClass = fm.bannerStyle === "bleed" ? " banner-bleed" : "";
    const imageClass = isGradient ? "" : " has-image";
    const imgHtml = isGradient
      ? ""
      : `<div class="banner-media"><img src="${escapeHtml(joinBase(base, fm.banner))}" alt="" style="object-position:${escapeHtml(fm.bannerPosition ?? "center center")}" /></div>`;
    const subtitleHtml = isEncrypted
      ? `<p class="banner-subtitle" data-vault-subtitle hidden></p>`
      : fm.subtitle
        ? `<p class="banner-subtitle">${escapeHtml(fm.subtitle)}</p>`
        : "";
    const captionHtml = isEncrypted
      ? `<div class="banner-caption" data-vault-caption hidden></div>`
      : fm.bannerCaption
        ? `<div class="banner-caption">${escapeHtml(fm.bannerCaption)}</div>`
        : "";
    headerHtml = `<header class="page-banner${styleClass}${imageClass}">
      ${imgHtml}
      <div class="banner-content">
        ${breadcrumbsHtml}
        <h1 class="banner-title">${escapeHtml(fm.title)}</h1>
        ${subtitleHtml}
        ${metaHtml}
        ${captionHtml}
      </div>
    </header>`;
  } else {
    const subtitleHtml = isEncrypted
      ? `<p class="page-subtitle" data-vault-subtitle hidden></p>`
      : fm.subtitle
        ? `<p class="page-subtitle">${escapeHtml(fm.subtitle)}</p>`
        : "";
    headerHtml = `<header class="page-header">
      ${breadcrumbsHtml}
      <h1 class="page-title">${escapeHtml(fm.title)}</h1>
      ${subtitleHtml}
      ${metaHtml}
    </header>`;
  }

  const subpagesHtml =
    !isHome && page.childPages.length > 0
      ? `<section class="subpages-panel" aria-label="子页面目录">
          <div class="subpages-head">
            <span class="subpages-title">子页面目录</span>
            <span class="subpages-count">共 ${page.childPages.length} 篇</span>
          </div>
          <div class="subpages-grid">
            ${page.childPages
              .map((child) => {
                const lockBadge = child.encrypted
                  ? `<span class="home-card-lock" title="已加密" aria-label="已加密">🔒</span>`
                  : "";
                const extra = child.childCount
                  ? `<span class="home-card-count">${child.childCount} 篇子页</span>`
                  : child.badge
                    ? `<span class="nav-badge">${escapeHtml(child.badge)}</span>`
                    : "";
                const badges = [lockBadge, extra].filter(Boolean).join("");
                const classes = [
                  "home-card",
                  "subpage-card",
                  child.visibility === "private" ? "is-private" : "",
                  child.encrypted ? "is-encrypted" : "",
                ]
                  .filter(Boolean)
                  .join(" ");
                return `<a class="${classes}" href="${escapeHtml(child.url)}">
                  <span class="subpage-card-head"><span class="home-card-title">${escapeHtml(child.title)}</span>${badges ? `<span class="home-card-badges">${badges}</span>` : ""}</span>
                  ${child.description ? `<p class="home-card-desc">${escapeHtml(child.description)}</p>` : ""}
                </a>`;
              })
              .join("\n")}
          </div>
        </section>`
      : "";

  const backlinksHtml = isEncrypted
    ? `<div data-vault-backlinks hidden></div>`
    : renderBacklinksHtml(page.backlinks);

  const pagerHtml =
    !isHome && (prevPage || nextPage)
      ? `<nav class="pager" aria-label="前后篇章">
          ${
            prevPage
              ? `<a class="pager-link pager-prev" href="${escapeHtml(prevPage.url)}"><span class="pager-dir">← 上一篇</span><span class="pager-title">${escapeHtml(prevPage.frontmatter.title)}</span></a>`
              : "<span></span>"
          }
          ${
            nextPage
              ? `<a class="pager-link pager-next" href="${escapeHtml(nextPage.url)}"><span class="pager-dir">下一篇 →</span><span class="pager-title">${escapeHtml(nextPage.frontmatter.title)}</span></a>`
              : ""
          }
        </nav>`
      : "";

  const themeOptionsHtml = site.themes
    .map(
      (t) =>
        `<button class="theme-option" type="button" data-theme-option="${escapeHtml(t.id)}">` +
        `<span class="theme-swatch" style="background:linear-gradient(135deg,${t.swatch[0]} 50%,${t.swatch[1]} 50%)"></span>` +
        `<span>${escapeHtml(t.label)}</span>` +
        `</button>`,
    )
    .join("");

  const appDefaults = site.appearance;
  const initialFont = fm.fontStyle ?? appDefaults.font;
  const initialFontSize = appDefaults.fontSize;
  const initialUnits = appDefaults.units;

  const renderUnitControlsHtml = (compact: boolean): string => `
    <div class="unit-control-row">
      <span class="unit-control-label">提示卡片</span>
      <div class="appearance-seg" role="group" aria-label="提示卡片样式">
        <button class="seg-btn" type="button" data-unit-callout-option="editorial">色条</button>
        <button class="seg-btn" type="button" data-unit-callout-option="boxed">边框</button>
        <button class="seg-btn" type="button" data-unit-callout-option="tinted">${compact ? "仅底色" : "无框仅底"}</button>
        <button class="seg-btn" type="button" data-unit-callout-option="plain">${compact ? "无底色" : "无背景色"}</button>
      </div>
    </div>
    <div class="unit-control-row">
      <span class="unit-control-label">数学环境</span>
      <div class="appearance-seg" role="group" aria-label="数学环境样式">
        <button class="seg-btn" type="button" data-unit-math-option="editorial">书页</button>
        <button class="seg-btn" type="button" data-unit-math-option="boxed">边框</button>
        <button class="seg-btn" type="button" data-unit-math-option="tinted">${compact ? "仅底色" : "无框仅底"}</button>
        <button class="seg-btn" type="button" data-unit-math-option="plain">${compact ? "无底色" : "无背景色"}</button>
      </div>
    </div>
    <div class="unit-control-row">
      <span class="unit-control-label">时间线</span>
      <div class="appearance-seg" role="group" aria-label="时间线样式">
        <button class="seg-btn" type="button" data-unit-timeline-option="editorial">流式</button>
        <button class="seg-btn" type="button" data-unit-timeline-option="boxed">卡片</button>
        <button class="seg-btn" type="button" data-unit-timeline-option="tinted">仅底色</button>
      </div>
    </div>
    <div class="unit-control-row">
      <span class="unit-control-label">通用容器</span>
      <div class="appearance-seg" role="group" aria-label="通用容器与卡片样式">
        <button class="seg-btn" type="button" data-unit-container-option="editorial">顶线</button>
        <button class="seg-btn" type="button" data-unit-container-option="boxed">边框</button>
        <button class="seg-btn" type="button" data-unit-container-option="tinted">${compact ? "仅底色" : "无框仅底"}</button>
        <button class="seg-btn" type="button" data-unit-container-option="plain">${compact ? "无底色" : "无背景色"}</button>
      </div>
    </div>
    <div class="unit-control-row">
      <span class="unit-control-label">双链样式</span>
      <div class="appearance-seg" role="group" aria-label="双链样式">
        <button class="seg-btn" type="button" data-unit-wikilink-option="pill">柔底标签</button>
        <button class="seg-btn" type="button" data-unit-wikilink-option="underline">下划线</button>
      </div>
    </div>`;

  const appearancePanelHtml = `<div class="theme-menu appearance-panel" id="theme-menu" role="dialog" aria-label="外观与排版模板">
          <div class="appearance-section">
            <div class="appearance-label">色板</div>
            <div class="appearance-themes">${themeOptionsHtml}</div>
          </div>
          <div class="appearance-section">
            <div class="appearance-label">版面模板</div>
            <div class="appearance-seg" role="group" aria-label="版面模板">
              <button class="seg-btn" type="button" data-surface-option="editorial">书页</button>
              <button class="seg-btn" type="button" data-surface-option="boxed">卡片</button>
              <button class="seg-btn" type="button" data-surface-option="paper">论文</button>
            </div>
            <details class="appearance-subfold">
              <summary class="appearance-subfold-summary"><span>按单元拆调样式</span><span class="appearance-subfold-chevron" aria-hidden="true"></span></summary>
              <div class="appearance-units-list">${renderUnitControlsHtml(true)}</div>
            </details>
          </div>
          <div class="appearance-section">
            <div class="appearance-label">字体与排版</div>
            <div class="appearance-row">
              <div class="appearance-seg" role="group" aria-label="正文字体">
                <button class="seg-btn" type="button" data-font-option="serif">衬线</button>
                <button class="seg-btn" type="button" data-font-option="sans">无衬线</button>
              </div>
              <div class="appearance-seg" role="group" aria-label="排版舒展度">
                <button class="seg-btn" type="button" data-scale-option="compact">紧</button>
                <button class="seg-btn" type="button" data-scale-option="normal">中</button>
                <button class="seg-btn" type="button" data-scale-option="relaxed">宽</button>
              </div>
            </div>
            <div class="fontsize-control" role="group" aria-label="正文字号">
              <button class="fontsize-step" type="button" data-fontsize-step="-0.5" title="减小字号" aria-label="减小字号">A−</button>
              <input class="fontsize-slider" type="range" min="13" max="22" step="0.5" value="${initialFontSize}" data-fontsize-slider aria-label="正文字号滑块" />
              <button class="fontsize-step" type="button" data-fontsize-step="0.5" title="增大字号" aria-label="增大字号">A+</button>
              <span class="fontsize-value" data-fontsize-value>${initialFontSize}px</span>
            </div>
          </div>
          <div class="appearance-section">
            <div class="appearance-label">标点风格</div>
            <div class="appearance-seg" role="group" aria-label="标点风格">
              <button class="seg-btn" type="button" data-punctuation-option="fullwidth">全角</button>
              <button class="seg-btn" type="button" data-punctuation-option="halfwidth">半角</button>
            </div>
          </div>
          <div class="appearance-section">
            <div class="appearance-label">实验性精排 <span class="typeset-beta">Beta</span></div>
            <div class="appearance-seg" role="group" aria-label="实验性精排">
              <button class="seg-btn" type="button" data-typeset-option="off">关闭</button>
              <button class="seg-btn" type="button" data-typeset-option="justify">齐行</button>
              <button class="seg-btn" type="button" data-typeset-option="ragged">左齐</button>
            </div>
            <small data-typeset-stats role="status" hidden></small>
          </div>
          <div class="appearance-section">
            <div class="appearance-label">定理标题样式</div>
            <div class="appearance-seg" role="group" aria-label="定理标题样式">
              <button class="seg-btn" type="button" data-math-title-option="plain">留白</button>
              <button class="seg-btn" type="button" data-math-title-option="dot">中点</button>
              <button class="seg-btn" type="button" data-math-title-option="paren">括号</button>
            </div>
          </div>
          <div class="appearance-footer">
            <button class="appearance-studio-btn" id="template-studio-open" type="button">模板配置 ⚙</button>
            <button class="appearance-reset" id="appearance-reset" type="button">恢复默认</button>
          </div>
        </div>`;

  const templateStudioModalHtml = `<div class="template-backdrop" id="template-backdrop" role="dialog" aria-modal="true" aria-label="运行时模板与预设">
    <div class="template-dialog">
      <div class="template-head">
        <span>运行时模板与预设</span>
        <button class="template-close" id="template-close" type="button" aria-label="关闭模板配置"><svg class="icon-svg" viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true" focusable="false"><line x1="4" y1="4" x2="12" y2="12" /><line x1="12" y1="4" x2="4" y2="12" /></svg></button>
      </div>
      <div class="template-body">
        <section class="template-section">
          <div class="template-section-title">一键情景预设</div>
          <div class="template-presets">
            <button class="preset-card" type="button" data-preset-id="editorial-zh">
              <span class="preset-card-title">柔雾书页</span>
              <span class="preset-card-desc">pastel · 书页 · 中文 · □</span>
            </button>
            <button class="preset-card" type="button" data-preset-id="latin-manuscript">
              <span class="preset-card-title">拉丁手稿</span>
              <span class="preset-card-desc">parchment · Latina · I, II · Q.E.D.</span>
            </button>
            <button class="preset-card" type="button" data-preset-id="academic-en">
              <span class="preset-card-title">英式论文</span>
              <span class="preset-card-desc">classic · 论文 · English · ∎</span>
            </button>
            <button class="preset-card" type="button" data-preset-id="modern-boxed">
              <span class="preset-card-title">现代卡片</span>
              <span class="preset-card-desc">pastel · 卡片 · 无衬线 · ■</span>
            </button>
          </div>
        </section>

        <section class="template-section">
          <div class="template-section-title">单元版面与字号微调</div>
          <div class="template-units-grid">
            ${renderUnitControlsHtml(false)}
            <div class="unit-control-row">
              <span class="unit-control-label">正文字号</span>
              <div class="fontsize-control" role="group" aria-label="正文字号">
                <button class="fontsize-step" type="button" data-fontsize-step="-0.5" aria-label="减小字号">A−</button>
                <input class="fontsize-slider" type="range" min="13" max="22" step="0.5" value="${initialFontSize}" data-fontsize-slider aria-label="正文字号滑块" />
                <button class="fontsize-step" type="button" data-fontsize-step="0.5" aria-label="增大字号">A+</button>
                <span class="fontsize-value" data-fontsize-value>${initialFontSize}px</span>
              </div>
            </div>
          </div>
        </section>

        <section class="template-section">
          <div class="template-section-title">语义模板微调</div>
          <div class="template-grid">
            <div class="template-field">
              <span class="template-label">数学环境语言</span>
              <div class="appearance-seg" role="group" aria-label="数学环境语言">
                <button class="seg-btn" type="button" data-tpl-locale="zh">中文</button>
                <button class="seg-btn" type="button" data-tpl-locale="en">English</button>
                <button class="seg-btn" type="button" data-tpl-locale="la">Latina</button>
              </div>
            </div>
            <div class="template-field">
              <span class="template-label">编号数字</span>
              <div class="appearance-seg" role="group" aria-label="编号数字">
                <button class="seg-btn" type="button" data-tpl-numeral="arabic">1, 2, 3</button>
                <button class="seg-btn" type="button" data-tpl-numeral="roman">I, II, III</button>
                <button class="seg-btn" type="button" data-tpl-numeral="roman-lower">i, ii, iii</button>
              </div>
            </div>
            <div class="template-field">
              <label class="template-label" for="tpl-math-label">数学标签模板</label>
              <input class="template-input" id="tpl-math-label" type="text" maxlength="48" placeholder="{label} {num}" autocomplete="off" />
              <div class="template-hint">可用占位符：{label} {num}</div>
            </div>
            <div class="template-field">
              <label class="template-label" for="tpl-math-title">数学标题模板</label>
              <input class="template-input" id="tpl-math-title" type="text" maxlength="48" placeholder="留空则沿用外观面板的留白/中点/括号" autocomplete="off" />
              <div class="template-hint">可用占位符：{title}，如 ({title}) 或 — {title}</div>
            </div>
            <div class="template-field">
              <label class="template-label" for="tpl-callout-header">Callout 眉标模板</label>
              <input class="template-input" id="tpl-callout-header" type="text" maxlength="48" placeholder="{label} · {title}" autocomplete="off" />
              <div class="template-hint">可用占位符：{label} {title}</div>
            </div>
            <div class="template-field">
              <label class="template-label" for="tpl-qed-symbol">证毕符</label>
              <div class="template-qed-row">
                <input class="template-input" id="tpl-qed-symbol" type="text" maxlength="48" placeholder="□" autocomplete="off" />
                <div class="appearance-seg template-qed-quick" role="group" aria-label="快捷证毕符">
                  <button class="seg-btn" type="button" data-tpl-qed="□">□</button>
                  <button class="seg-btn" type="button" data-tpl-qed="∎">∎</button>
                  <button class="seg-btn" type="button" data-tpl-qed="■">■</button>
                  <button class="seg-btn" type="button" data-tpl-qed="Q.E.D.">Q.E.D.</button>
                </div>
              </div>
            </div>
            <div class="template-field">
              <span class="template-label">时间线日期格式</span>
              <div class="appearance-seg" role="group" aria-label="时间线日期格式">
                <button class="seg-btn" type="button" data-tpl-date="iso">2026-01-29</button>
                <button class="seg-btn" type="button" data-tpl-date="zh">中文</button>
                <button class="seg-btn" type="button" data-tpl-date="dot">点分</button>
                <button class="seg-btn" type="button" data-tpl-date="en">English</button>
              </div>
            </div>
          </div>
        </section>

        <section class="template-section template-io">
          <div class="template-section-title">导出与导入</div>
          <div class="template-actions">
            <button class="template-action-btn" id="template-copy-json" type="button">复制 JSON</button>
            <button class="template-action-btn" id="template-copy-config" type="button">复制 site.config.ts</button>
            <button class="template-action-btn" id="template-import-toggle" type="button" aria-expanded="false">导入 JSON</button>
            <button class="template-action-btn template-action-reset" id="template-reset" type="button">恢复默认</button>
          </div>
          <div class="template-import-box" id="template-import-box" hidden>
            <textarea id="template-import-input" class="template-import-input" rows="4" placeholder="粘贴导出的预设 JSON…"></textarea>
            <div class="template-import-bar">
              <span id="template-import-error" class="template-import-error" role="alert"></span>
              <button class="seg-btn active" id="template-import-apply" type="button">应用导入</button>
            </div>
          </div>
        </section>
      </div>
    </div>
  </div>`;

  const tocToggleHtml =
    isEncrypted || showToc
      ? `<button class="icon-btn icon-btn-circle toc-btn" id="toc-toggle" type="button" aria-label="切换本页目录" title="收起或展开本页目录" aria-expanded="true"${isEncrypted ? " hidden" : ""}><svg class="icon-svg" viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true" focusable="false"><line x1="2.5" y1="4" x2="13.5" y2="4" /><line x1="5.5" y1="8" x2="13.5" y2="8" /><line x1="5.5" y1="12" x2="11.5" y2="12" /><circle cx="2.75" cy="8" r="0.75" fill="currentColor" stroke="none" /><circle cx="2.75" cy="12" r="0.75" fill="currentColor" stroke="none" /></svg></button>`
      : "";

  const notesToggleHtml = isEncrypted
    ? `<button class="icon-btn" id="notes-toggle" type="button" aria-pressed="false" title="展开或折叠古籍夹注" hidden>夹注</button>`
    : page.hasInlineNotes
      ? `<button class="icon-btn" id="notes-toggle" type="button" aria-pressed="false" title="展开或折叠古籍夹注">夹注</button>`
      : "";

  const safeVaultEnvelopeJson = encryptedEnvelope
    ? JSON.stringify(encryptedEnvelope).replace(/</g, "\\u003c")
    : "";

  const proseContentHtml = isEncrypted
    ? `<section class="vault-gate" data-vault-gate aria-label="加密笔记解锁">
        <div class="vault-gate-icon" aria-hidden="true">🔒</div>
        <h2 class="vault-gate-title">此笔记已加密</h2>
        <p class="vault-gate-desc">正文、目录与摘要均以本地密文保存，输入口令后在当前浏览器中解密阅读。</p>
        <form class="vault-form" data-vault-form>
          <div class="vault-input-row">
            <input class="vault-input" type="password" name="passphrase" data-vault-input placeholder="输入解锁口令…" autocomplete="current-password" required />
            <button class="vault-vis-btn" type="button" data-vault-toggle-vis aria-label="显示或隐藏口令" title="显示或隐藏口令">👁</button>
          </div>
          <div class="vault-actions-row">
            <label class="vault-remember">
              <input type="checkbox" data-vault-remember checked />
              <span>本次会话内记住解锁状态</span>
            </label>
            <button class="vault-submit-btn" type="submit" data-vault-submit>解锁阅读</button>
          </div>
          <p class="vault-error" data-vault-error role="alert" hidden></p>
        </form>
      </section>
      <div class="vault-decrypted" data-vault-body hidden></div>
      <script id="folia-vault-payload" type="application/json">${safeVaultEnvelopeJson}</script>`
    : `${page.html}
          ${opts.homeCardsHtml ?? ""}`;

  const vaultScriptHtml = isEncrypted
    ? `<script src="${escapeHtml(joinBase(base, "assets/vault.js"))}" defer></script>`
    : "";

  const customFontsLink = opts.hasCustomFontsCss
    ? `<link rel="stylesheet" href="${escapeHtml(joinBase(base, "assets/fonts.css"))}" />`
    : "";

  const faviconLink = opts.hasFavicon
    ? `<link rel="icon" href="${escapeHtml(joinBase(base, "favicon.ico"))}" />`
    : `<link rel="icon" type="image/png" href="${escapeHtml(joinBase(base, "assets/favicon.png"))}" />`;

  const safeDefaultTemplatesJson = JSON.stringify(appDefaults.templates).replace(/</g, "\\u003c");
  const defaultTemplatesScript = `<script id="folia-default-templates" type="application/json">${safeDefaultTemplatesJson}</script>`;

  const antiFoucScript = `<script>(()=>{try{var d=document.documentElement,m=localStorage.getItem("folia-mode")||localStorage.getItem("hoshino-mode");d.dataset.mode=m==="dark"||m==="light"?m:(window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light");d.dataset.theme=d.dataset.pageTheme||localStorage.getItem("folia-theme")||localStorage.getItem("hoshino-theme")||d.dataset.defaultTheme||"pastel";var pm={editorial:{callout:"editorial",mathEnv:"editorial",timeline:"editorial",container:"editorial",wikilink:"pill"},boxed:{callout:"boxed",mathEnv:"boxed",timeline:"boxed",container:"boxed",wikilink:"pill"},paper:{callout:"plain",mathEnv:"plain",timeline:"editorial",container:"plain",wikilink:"underline"}};var ps=localStorage.getItem("folia-punctuation");if(ps==="fullwidth"||ps==="halfwidth")d.dataset.punctuation=ps;var ts=localStorage.getItem("folia-typeset");if(ts==="off"||ts==="justify"||ts==="ragged")d.dataset.typeset=ts;var ss=localStorage.getItem("folia-surface");var su=localStorage.getItem("folia-units");var defU={callout:d.dataset.defaultUnitCallout||"editorial",mathEnv:d.dataset.defaultUnitMath||"editorial",timeline:d.dataset.defaultUnitTimeline||"editorial",container:d.dataset.defaultUnitContainer||"editorial",wikilink:d.dataset.defaultUnitWikilink||"pill"};var u=ss&&pm[ss]?Object.assign({},pm[ss]):Object.assign({},defU);if(su){var pu=JSON.parse(su);if(pu&&typeof pu==="object")Object.assign(u,pu);}d.dataset.surface=ss||d.dataset.defaultSurface||"editorial";d.dataset.unitCallout=u.callout;d.dataset.unitMath=u.mathEnv;d.dataset.unitTimeline=u.timeline;d.dataset.unitContainer=u.container;d.dataset.unitWikilink=u.wikilink;d.dataset.font=d.dataset.pageFont||localStorage.getItem("folia-font")||d.dataset.defaultFont||"serif";var fs=Number(localStorage.getItem("folia-font-size")||d.dataset.defaultFontSize||16.5);if(Number.isFinite(fs)&&fs>=13&&fs<=22){fs=Math.round(fs*2)/2;d.dataset.fontSize=String(fs);d.style.setProperty("--font-size",fs+"px");}d.dataset.scale=localStorage.getItem("folia-scale")||d.dataset.defaultScale||"normal";d.dataset.mathTitle=localStorage.getItem("folia-math-title")||d.dataset.defaultMathTitle||"plain";if(localStorage.getItem("folia-sidebar")==="collapsed")d.dataset.sidebar="collapsed";if(localStorage.getItem("folia-toc")==="collapsed")d.dataset.toc="collapsed";var rt=localStorage.getItem("folia-templates");if(rt){var tp=JSON.parse(rt);if(tp&&typeof tp.mathTitle==="string"&&tp.mathTitle.trim())d.dataset.mathTitle="custom";}}catch{}})();</script>`;

  const customCalloutsStyle = buildCustomCalloutsStyle(site.callouts);

  const liveReloadScript = opts.devLiveReload
    ? `<script>(() => { const es = new EventSource("/__reload"); es.onmessage = () => location.reload(); })();</script>`
    : "";

  return `<!DOCTYPE html>
<html lang="${escapeHtml(site.lang)}" style="--font-size:${initialFontSize}px" data-theme="${escapeHtml(fm.theme ?? site.defaultTheme)}" data-default-theme="${escapeHtml(site.defaultTheme)}" data-page-theme="${escapeHtml(fm.theme ?? "")}" data-typeset="${appDefaults.typeset}" data-default-typeset="${appDefaults.typeset}" data-punctuation="${appDefaults.punctuation}" data-default-punctuation="${appDefaults.punctuation}" data-surface="${escapeHtml(appDefaults.surface)}" data-default-surface="${escapeHtml(appDefaults.surface)}" data-unit-callout="${escapeHtml(initialUnits.callout)}" data-default-unit-callout="${escapeHtml(initialUnits.callout)}" data-unit-math="${escapeHtml(initialUnits.mathEnv)}" data-default-unit-math="${escapeHtml(initialUnits.mathEnv)}" data-unit-timeline="${escapeHtml(initialUnits.timeline)}" data-default-unit-timeline="${escapeHtml(initialUnits.timeline)}" data-unit-container="${escapeHtml(initialUnits.container)}" data-default-unit-container="${escapeHtml(initialUnits.container)}" data-unit-wikilink="${escapeHtml(initialUnits.wikilink)}" data-default-unit-wikilink="${escapeHtml(initialUnits.wikilink)}" data-font="${escapeHtml(initialFont)}" data-default-font="${escapeHtml(appDefaults.font)}" data-page-font="${escapeHtml(fm.fontStyle ?? "")}" data-font-size="${initialFontSize}" data-default-font-size="${initialFontSize}" data-scale="${escapeHtml(appDefaults.scale)}" data-default-scale="${escapeHtml(appDefaults.scale)}" data-math-title="${escapeHtml(appDefaults.mathTitle)}" data-default-math-title="${escapeHtml(appDefaults.mathTitle)}" data-base-path="${escapeHtml(base)}" data-index-base="${escapeHtml(indexBase)}" data-visibility="${escapeHtml(page.visibility)}"${isEncrypted ? ` data-encrypted="true" data-page-slug="${escapeHtml(page.slug)}"` : ""}>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(pageTitle)}</title>
  <meta name="description" content="${escapeHtml(description)}" />${isPrivate ? '\n  <meta name="robots" content="noindex, nofollow" />' : ""}
  ${faviconLink}
  ${defaultTemplatesScript}
  ${antiFoucScript}
  <link rel="stylesheet" href="${escapeHtml(joinBase(base, "assets/katex/katex.min.css"))}" />
  ${customFontsLink}
  <link rel="stylesheet" href="${escapeHtml(joinBase(base, "assets/styles.css"))}" />
  ${customCalloutsStyle}
</head>
<body${fm.calloutStyle ? ` data-callout-style="${escapeHtml(fm.calloutStyle)}"` : ""}>
  <header class="topbar">
    <div class="topbar-left">
      <button class="icon-btn icon-btn-circle menu-btn" id="menu-toggle" type="button" aria-label="切换侧边栏" title="收起或展开侧边栏" aria-expanded="true"><svg class="icon-svg" viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true" focusable="false"><line x1="2.5" y1="4" x2="13.5" y2="4" /><line x1="2.5" y1="8" x2="13.5" y2="8" /><line x1="2.5" y1="12" x2="13.5" y2="12" /></svg></button>
      <a class="brand" href="${escapeHtml(homeHref)}">${escapeHtml(site.title)}</a>
    </div>
    <div class="topbar-right">
      <button class="search-trigger" id="search-trigger" type="button" aria-label="搜索笔记">
        <svg class="icon-svg" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="7" cy="7" r="4.5" /><line x1="10.2" y1="10.2" x2="13.5" y2="13.5" /></svg>
        <span class="search-label">搜索</span>
        <kbd>/</kbd>
      </button>
      ${notesToggleHtml}
      ${isEncrypted || page.hasRuby ? `<button class="icon-btn" id="ruby-toggle" type="button" aria-pressed="false" title="隐藏或显示注音"${isEncrypted ? " hidden" : ""}>注音</button>` : ""}
      <div class="theme-picker">
        <button class="icon-btn" id="theme-toggle" type="button" aria-expanded="false" title="外观与排版模板">外观</button>
        ${appearancePanelHtml}
      </div>
      <button class="icon-btn icon-btn-circle" id="mode-toggle" type="button" aria-label="切换明暗模式" title="切换明暗模式"><svg class="icon-svg icon-sun" viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="8" cy="8" r="3" /><line x1="8" y1="1.75" x2="8" y2="3" /><line x1="8" y1="13" x2="8" y2="14.25" /><line x1="1.75" y1="8" x2="3" y2="8" /><line x1="13" y1="8" x2="14.25" y2="8" /><line x1="3.58" y1="3.58" x2="4.46" y2="4.46" /><line x1="11.54" y1="11.54" x2="12.42" y2="12.42" /><line x1="12.42" y1="3.58" x2="11.54" y2="4.46" /><line x1="4.46" y1="11.54" x2="3.58" y2="12.42" /></svg><svg class="icon-svg icon-moon" viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M8 2.5a3.9 3.9 0 0 0 5.5 5.5A5.5 5.5 0 1 1 8 2.5Z" /></svg></button>
      ${tocToggleHtml}
    </div>
  </header>

  <div class="sidebar-scrim" id="sidebar-scrim"></div>

  <div class="shell${showToc ? "" : " no-toc"}">
    <nav class="sidebar" aria-label="站点导航">
      <div class="sidebar-nav">
        ${navHtml}
      </div>
      ${mascotHtml}
    </nav>

    <main class="main-col">
      <div class="article-container">
        ${headerHtml}
        ${mobileTocHtml}
        <div class="prose"${fm.lang ? ` lang="${escapeHtml(fm.lang)}"` : ""}>
          ${proseContentHtml}
        </div>
        ${subpagesHtml}
        ${backlinksHtml}
        ${pagerHtml}
      </div>
    </main>

    ${tocHtml}
  </div>

  <button class="back-to-top" id="back-to-top" type="button" aria-label="返回顶部" title="返回顶部"><svg class="icon-svg" viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><line x1="8" y1="13" x2="8" y2="3" /><polyline points="4 7 8 3 12 7" /></svg></button>

  <div class="search-backdrop" id="search-backdrop" role="dialog" aria-modal="true" aria-label="全站搜索">
    <div class="search-dialog">
      <div class="search-input-wrap">
        <svg class="icon-svg search-input-icon" viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="7" cy="7" r="4.5" /><line x1="10.2" y1="10.2" x2="13.5" y2="13.5" /></svg>
        <input class="search-input" id="search-input" type="search" placeholder="搜索标题、日期、章节或正文关键词…" autocomplete="off" />
      </div>
      <div class="search-results" id="search-results"></div>
    </div>
  </div>

  ${templateStudioModalHtml}

  <script src="${escapeHtml(joinBase(base, "assets/typeset.js"))}" defer></script>
  <script src="${escapeHtml(joinBase(base, "assets/client.js"))}" defer></script>
  ${vaultScriptHtml}
  ${liveReloadScript}
</body>
</html>
`;
}
