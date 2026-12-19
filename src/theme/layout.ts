import type { CustomCalloutConfig, NavGroup, PageRecord, SiteConfig } from "../types.ts";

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
}

export function renderPageHtml(opts: RenderPageOptions): string {
  const { page, site, navGroups, prevPage, nextPage } = opts;
  const fm = page.frontmatter;
  const base = site.basePath;
  const isHome = fm.layout === "home";
  const tocItems = page.toc.filter((t) => t.level >= 2 && t.level <= 4);
  const showToc = !isHome && tocItems.length > 0;

  const pageTitle = isHome ? site.title : `${fm.title} · ${site.title}`;
  const description = fm.description ?? fm.subtitle ?? site.description;

  const navHtml = navGroups
    .map((group) => {
      const items = group.items
        .map((item) => {
          const active = item.slug === page.slug ? " active" : "";
          const badge = item.badge
            ? `<span class="nav-badge">${escapeHtml(item.badge)}</span>`
            : "";
          return `<li><a class="nav-link${active}" href="${escapeHtml(item.url)}"><span>${escapeHtml(item.title)}</span>${badge}</a></li>`;
        })
        .join("\n");

      if (group.key === "_root") {
        return `<div class="nav-group" data-nav-group="_root"><div class="nav-group-title">${escapeHtml(group.title)}</div><ul class="nav-list">${items}</ul></div>`;
      }

      const containsActive = group.items.some((item) => item.slug === page.slug);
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

  const tocListItemsHtml = tocItems
    .map(
      (t) =>
        `<li class="toc-item level-${t.level}"><a href="#${escapeHtml(t.id)}">${t.html ?? escapeHtml(t.text)}</a></li>`,
    )
    .join("\n");

  const tocHtml = showToc
    ? `<aside class="toc-col" aria-label="本页大纲">
        <div class="toc-title">本页目录</div>
        <ul class="toc-list">
          ${tocListItemsHtml}
        </ul>
      </aside>`
    : "";

  const mobileTocHtml = showToc
    ? `<details class="mobile-toc" id="mobile-toc"><summary class="mobile-toc-summary"><span>本页目录（${tocItems.length}）</span><span class="callout-chevron" aria-hidden="true"></span></summary><ul class="mobile-toc-list">${tocListItemsHtml}</ul></details>`
    : "";

  const metaBits: string[] = [];
  if (fm.date) metaBits.push(`<span>写于 ${escapeHtml(fm.date)}</span>`);
  if (fm.updated) metaBits.push(`<span>更新于 ${escapeHtml(fm.updated)}</span>`);
  if (!isHome) metaBits.push(`<span>约 ${page.wordCount} 字</span>`);
  if (fm.tags && fm.tags.length > 0) {
    metaBits.push(
      ...fm.tags.map((t) => `<span class="tag-pill">${escapeHtml(t)}</span>`),
    );
  }
  const metaHtml =
    metaBits.length > 0 ? `<div class="page-meta">${metaBits.join("")}</div>` : "";

  let headerHtml: string;
  if (fm.banner) {
    const isGradient = fm.banner === "gradient";
    const styleClass = fm.bannerStyle === "bleed" ? " banner-bleed" : "";
    const imageClass = isGradient ? "" : " has-image";
    const imgHtml = isGradient
      ? ""
      : `<div class="banner-media"><img src="${escapeHtml(joinBase(base, fm.banner))}" alt="" style="object-position:${escapeHtml(fm.bannerPosition ?? "center center")}" /></div>`;
    const captionHtml = fm.bannerCaption
      ? `<div class="banner-caption">${escapeHtml(fm.bannerCaption)}</div>`
      : "";
    headerHtml = `<header class="page-banner${styleClass}${imageClass}">
      ${imgHtml}
      <div class="banner-content">
        <h1 class="banner-title">${escapeHtml(fm.title)}</h1>
        ${fm.subtitle ? `<p class="banner-subtitle">${escapeHtml(fm.subtitle)}</p>` : ""}
        ${metaHtml}
        ${captionHtml}
      </div>
    </header>`;
  } else {
    headerHtml = `<header class="page-header">
      <h1 class="page-title">${escapeHtml(fm.title)}</h1>
      ${fm.subtitle ? `<p class="page-subtitle">${escapeHtml(fm.subtitle)}</p>` : ""}
      ${metaHtml}
    </header>`;
  }

  const backlinksHtml =
    page.backlinks.length > 0
      ? `<section class="backlinks-panel" aria-label="反向引用">
          <h2 class="backlinks-title">引用了本页的记录（${page.backlinks.length}）</h2>
          <ul class="backlinks-list">
            ${page.backlinks
              .map((b) => {
                const href = b.fromAnchor ? `${b.fromUrl}#${b.fromAnchor}` : b.fromUrl;
                const text = b.fromLabel ? `${b.fromTitle} · ${b.fromLabel}` : b.fromTitle;
                return `<li><a href="${escapeHtml(href)}"><span>↩</span><span>${escapeHtml(text)}</span></a></li>`;
              })
              .join("\n")}
          </ul>
        </section>`
      : "";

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
          </div>
          <div class="appearance-section">
            <div class="appearance-label">字体与字号</div>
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
        <button class="template-close" id="template-close" type="button" aria-label="关闭模板配置">×</button>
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

  const notesToggleHtml = page.hasInlineNotes
    ? `<button class="icon-btn" id="notes-toggle" type="button" aria-pressed="false" title="展开或折叠古籍夹注">夹注</button>`
    : "";

  const customFontsLink = opts.hasCustomFontsCss
    ? `<link rel="stylesheet" href="${escapeHtml(joinBase(base, "assets/fonts.css"))}" />`
    : "";

  const faviconLink = opts.hasFavicon
    ? `<link rel="icon" href="${escapeHtml(joinBase(base, "favicon.ico"))}" />`
    : `<link rel="icon" type="image/png" href="${escapeHtml(joinBase(base, "assets/favicon.png"))}" />`;

  const safeDefaultTemplatesJson = JSON.stringify(appDefaults.templates).replace(/</g, "\\u003c");
  const defaultTemplatesScript = `<script id="folia-default-templates" type="application/json">${safeDefaultTemplatesJson}</script>`;

  const antiFoucScript = `<script>(()=>{try{var d=document.documentElement,m=localStorage.getItem("folia-mode")||localStorage.getItem("hoshino-mode");d.dataset.mode=m==="dark"||m==="light"?m:(window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light");d.dataset.theme=d.dataset.pageTheme||localStorage.getItem("folia-theme")||localStorage.getItem("hoshino-theme")||d.dataset.defaultTheme||"pastel";d.dataset.surface=localStorage.getItem("folia-surface")||d.dataset.defaultSurface||"editorial";d.dataset.font=d.dataset.pageFont||localStorage.getItem("folia-font")||d.dataset.defaultFont||"serif";d.dataset.scale=localStorage.getItem("folia-scale")||d.dataset.defaultScale||"normal";d.dataset.mathTitle=localStorage.getItem("folia-math-title")||d.dataset.defaultMathTitle||"plain";if(localStorage.getItem("folia-sidebar")==="collapsed")d.dataset.sidebar="collapsed";var rt=localStorage.getItem("folia-templates");if(rt){var tp=JSON.parse(rt);if(tp&&typeof tp.mathTitle==="string"&&tp.mathTitle.trim())d.dataset.mathTitle="custom";}}catch{}})();</script>`;

  const customCalloutsStyle = buildCustomCalloutsStyle(site.callouts);

  const liveReloadScript = opts.devLiveReload
    ? `<script>(() => { const es = new EventSource("/__reload"); es.onmessage = () => location.reload(); })();</script>`
    : "";

  return `<!DOCTYPE html>
<html lang="${escapeHtml(site.lang)}" data-theme="${escapeHtml(fm.theme ?? site.defaultTheme)}" data-default-theme="${escapeHtml(site.defaultTheme)}" data-page-theme="${escapeHtml(fm.theme ?? "")}" data-surface="${escapeHtml(appDefaults.surface)}" data-default-surface="${escapeHtml(appDefaults.surface)}" data-font="${escapeHtml(initialFont)}" data-default-font="${escapeHtml(appDefaults.font)}" data-page-font="${escapeHtml(fm.fontStyle ?? "")}" data-scale="${escapeHtml(appDefaults.scale)}" data-default-scale="${escapeHtml(appDefaults.scale)}" data-math-title="${escapeHtml(appDefaults.mathTitle)}" data-default-math-title="${escapeHtml(appDefaults.mathTitle)}" data-base-path="${escapeHtml(base)}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(pageTitle)}</title>
  <meta name="description" content="${escapeHtml(description)}" />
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
      <button class="icon-btn icon-btn-circle menu-btn" id="menu-toggle" type="button" aria-label="切换侧边栏" title="收起或展开侧边栏" aria-expanded="true">☰</button>
      <a class="brand" href="${escapeHtml(base)}">${escapeHtml(site.title)}</a>
    </div>
    <div class="topbar-right">
      <button class="search-trigger" id="search-trigger" type="button" aria-label="搜索笔记">
        <span>⌕</span>
        <span class="search-label">搜索</span>
        <kbd>/</kbd>
      </button>
      ${notesToggleHtml}
      <div class="theme-picker">
        <button class="icon-btn" id="theme-toggle" type="button" aria-expanded="false" title="外观与排版模板">外观</button>
        ${appearancePanelHtml}
      </div>
      <button class="icon-btn icon-btn-circle" id="mode-toggle" type="button" aria-label="切换明暗模式" title="切换明暗模式">☀</button>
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
        <div class="prose">
          ${page.html}
          ${opts.homeCardsHtml ?? ""}
        </div>
        ${backlinksHtml}
        ${pagerHtml}
      </div>
    </main>

    ${tocHtml}
  </div>

  <button class="back-to-top" id="back-to-top" type="button" aria-label="返回顶部" title="返回顶部">↑</button>

  <div class="search-backdrop" id="search-backdrop" role="dialog" aria-modal="true" aria-label="全站搜索">
    <div class="search-dialog">
      <div class="search-input-wrap">
        <span>⌕</span>
        <input class="search-input" id="search-input" type="search" placeholder="搜索标题、日期、章节或正文关键词…" autocomplete="off" />
      </div>
      <div class="search-results" id="search-results"></div>
    </div>
  </div>

  ${templateStudioModalHtml}

  <script src="${escapeHtml(joinBase(base, "assets/client.js"))}" defer></script>
  ${liveReloadScript}
</body>
</html>
`;
}
