import type MarkdownIt from "markdown-it";
import type StateBlock from "markdown-it/lib/rules_block/state_block.mjs";
import type { CustomCalloutConfig } from "../types.ts";
import { stripRuby } from "../ruby.ts";

const lyricsNames = ["lyrics", "lyric", "song"];

export interface ComponentMeta {
  name: string;
  args: string;
  title?: string;
  flags: Set<string>;
  id?: string;
  date?: string;
  /** Computed display label for numbered/unnumbered environments (e.g. "定理 1") */
  numberedLabel?: string;
  /** Numeric index for numbered math environments */
  envNumber?: number;
}

export type InlineTitleRenderer = (text: string) => string;

export interface ComponentDefinition {
  names: string[];
  renderOpen: (meta: ComponentMeta, renderTitle?: InlineTitleRenderer) => string;
  renderClose: (meta: ComponentMeta) => string;
}

export interface RegisteredBlockAnchor {
  id: string;
  label: string;
  kind: string;
  excerpt: string;
  /** Excerpt with inline `$...$` math preserved for build-time KaTeX preview rendering */
  excerptMath?: string;
}

export interface RegisterComponentsOptions {
  customCallouts?: Record<string, CustomCalloutConfig>;
  onRegisterAnchor?: (anchor: RegisteredBlockAnchor) => void;
}

interface RuntimeComponentDefinition {
  renderOpen: (meta: ComponentMeta, renderTitle: InlineTitleRenderer) => string;
  renderClose: (meta: ComponentMeta) => string;
  prepare?: (meta: ComponentMeta, excerpt: string, excerptMath: string) => ComponentMeta;
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function truncateKeepingMath(src: string, maxLen = 180): string {
  const cleaned = src.replace(/\s+/g, " ").trim();
  if (cleaned.length <= maxLen) return cleaned;
  let out = "";
  let visible = 0;
  let i = 0;
  const len = cleaned.length;
  while (i < len && visible < maxLen - 1) {
    if (cleaned[i] === "$") {
      let j = i + 1;
      let found = -1;
      while (j < len) {
        if (cleaned[j] === "\\") {
          j += 2;
          continue;
        }
        if (cleaned[j] === "$") {
          found = j;
          break;
        }
        j++;
      }
      if (found > i + 1) {
        const token = cleaned.slice(i, found + 1);
        const approxWeight = Math.max(2, Math.ceil((found - i - 1) * 0.65));
        if (visible > 0 && visible + approxWeight > maxLen + 24) break;
        out += token;
        visible += approxWeight;
        i = found + 1;
        continue;
      }
    }
    out += cleaned[i];
    visible++;
    i++;
  }
  const trimmed = out.trimEnd();
  return i < len ? `${trimmed}…` : trimmed;
}

function stripContainerMarkdown(lines: string[]): string {
  return lines
    .filter((line) => !/^\s*:{3,}/.test(line) && !/^\s*```/.test(line))
    .map((line) =>
      stripRuby(line)
        .replace(/^\s{0,3}#{1,6}\s+/, "")
        .replace(/^\s*>\s?/, "")
        .replace(/^\s*(?:[-*+]|\d+\.)\s+(?:\[[ xX]\]\s+)?/, ""),
    )
    .join(" ")
    .replace(/\{#[a-zA-Z0-9_-]+\}/g, "")
    .replace(/\[\[([^|\]]+)\|([^\]]+)\]\]/g, "$2")
    .replace(/\[\[#?([^\]]+)\]\]/g, "$1")
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/<[^>]+>/g, " ");
}

function extractPlainExcerpt(lines: string[], maxLen = 180): string {
  const cleaned = stripContainerMarkdown(lines)
    .replace(/\$\$([\s\S]*?)\$\$/g, "$1")
    .replace(/\$([^$\n]+)\$/g, "$1")
    .replace(/\*\*|__|~~|`/g, "")
    .replace(/(^|\s)[*_](?=\S)|(?<=\S)[*_](?=\s|$|[.,;:!?，。；：！？])/g, "$1")
    .replace(/\s+/g, " ")
    .trim();

  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, maxLen - 1).trimEnd()}…`;
}

function extractMathExcerpt(lines: string[], maxLen = 180): string {
  const base = stripContainerMarkdown(lines).replace(
    /\$\$([\s\S]*?)\$\$/g,
    (_m, inner: string) => {
      const compact = inner.replace(/\s+/g, " ").trim();
      return compact ? `$${compact}$` : "";
    },
  );
  let out = "";
  let i = 0;
  while (i < base.length) {
    if (base[i] === "$") {
      let j = i + 1;
      let found = -1;
      while (j < base.length) {
        if (base[j] === "\\") {
          j += 2;
          continue;
        }
        if (base[j] === "$") {
          found = j;
          break;
        }
        j++;
      }
      if (found > i + 1) {
        out += base.slice(i, found + 1);
        i = found + 1;
        continue;
      }
    }
    let nextDollar = base.indexOf("$", i + 1);
    if (nextDollar === -1) nextDollar = base.length;
    const seg = base
      .slice(i, nextDollar)
      .replace(/\*\*|__|~~|`/g, "")
      .replace(/(^|\s)[*_](?=\S)|(?<=\S)[*_](?=\s|$|[.,;:!?，。；：！？])/g, "$1");
    out += seg;
    i = nextDollar;
  }
  return truncateKeepingMath(out, maxLen);
}

function extractBracketTitle(src: string): { title: string; rest: string } | null {
  const start = src.indexOf("[");
  if (start === -1) return null;
  let depth = 0;
  for (let i = start; i < src.length; i++) {
    const ch = src[i];
    if (ch === "\\" && i + 1 < src.length) {
      i++;
      continue;
    }
    if (ch === "$" && depth > 0) {
      let j = i + 1;
      let found = -1;
      while (j < src.length) {
        if (src[j] === "\\" && j + 1 < src.length) {
          j += 2;
          continue;
        }
        if (src[j] === "$") {
          found = j;
          break;
        }
        j++;
      }
      if (found !== -1) {
        i = found;
        continue;
      }
    }
    if (ch === "[") {
      depth++;
    } else if (ch === "]") {
      depth--;
      if (depth === 0) {
        const title = src.slice(start + 1, i).trim();
        if (!title) return null;
        const rest = `${src.slice(0, start)} ${src.slice(i + 1)}`.trim();
        return { title, rest };
      }
    }
  }
  return null;
}

function parseContainerHeader(raw: string): ComponentMeta | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const firstSpace = trimmed.search(/\s/);
  const name = (firstSpace === -1 ? trimmed : trimmed.slice(0, firstSpace)).toLowerCase();
  let rest = firstSpace === -1 ? "" : trimmed.slice(firstSpace + 1).trim();

  let title: string | undefined;
  const bracketTitle = extractBracketTitle(rest);
  if (bracketTitle) {
    title = bracketTitle.title;
    rest = bracketTitle.rest;
  }

  let id: string | undefined;
  const idMatch = /#([a-zA-Z0-9_-]+)/.exec(rest);
  if (idMatch) {
    id = idMatch[1];
    rest = rest.replace(idMatch[0], "").trim();
  }

  const flags = new Set<string>();
  const leftover: string[] = [];
  let date: string | undefined;

  for (const token of rest.split(/\s+/).filter(Boolean)) {
    if (
      (lyricsNames.includes(name) && ["ja", "zh", "en"].includes(token)) ||
      token === "collapsed" ||
      token === "open" ||
      token === "compact" ||
      token === "top" ||
      token === "left" ||
      token === "tinted" ||
      token === "borderless" ||
      token === "plain" ||
      token === "nobg" ||
      token === "boxed" ||
      token === "editorial"
    ) {
      flags.add(token);
    } else if (/^\d{4}[-/.]\d{1,2}(?:[-/.]\d{1,2})?$/.test(token) && !date) {
      date = token;
    } else {
      leftover.push(token);
    }
  }

  if (!title && leftover.length > 0) {
    title = leftover.join(" ");
  }

  return { name, args: rest, title, flags, id, date };
}

const CALLOUT_LABELS: Record<string, { label: string; kind: string }> = {
  claude: { label: "Claude", kind: "claude" },
  deepseek: { label: "DeepSeek", kind: "deepseek" },
  gemini: { label: "Gemini", kind: "gemini" },
  gpt: { label: "GPT", kind: "gpt" },
  note: { label: "笔记", kind: "note" },
  tip: { label: "提示", kind: "tip" },
  warn: { label: "注意", kind: "warn" },
  warning: { label: "注意", kind: "warn" },
  quote: { label: "摘录", kind: "quote" },
};

const MATH_ENV_CONFIG: Record<string, { label: string; numbered: boolean }> = {
  theorem: { label: "定理", numbered: true },
  lemma: { label: "引理", numbered: true },
  proposition: { label: "命题", numbered: true },
  corollary: { label: "推论", numbered: true },
  definition: { label: "定义", numbered: true },
  remark: { label: "注记", numbered: true },
  example: { label: "例", numbered: true },
  problem: { label: "习题", numbered: true },
  proof: { label: "证明", numbered: false },
  solution: { label: "解答", numbered: false },
};

function resolveCardSurfaceFlag(flags: Set<string>): string | undefined {
  if (flags.has("tinted") || flags.has("borderless")) return "tinted";
  if (flags.has("plain") || flags.has("nobg")) return "plain";
  if (flags.has("boxed")) return "boxed";
  if (flags.has("editorial")) return "editorial";
  return undefined;
}

function renderCalloutOpen(
  meta: ComponentMeta,
  label: string,
  classSuffix: string,
  isCustom = false,
  renderTitle: InlineTitleRenderer = escapeHtml,
): string {
  const badgeContent = meta.title
    ? `${escapeHtml(label)} · ${renderTitle(meta.title)}`
    : escapeHtml(label);
  const idAttr = meta.id ? ` id="${escapeHtml(meta.id)}"` : "";
  const customClass = isCustom ? " callout-custom" : "";
  const accentClass = meta.flags.has("top")
    ? " callout-accent-top"
    : meta.flags.has("left")
      ? " callout-accent-left"
      : "";
  const surfaceFlag = resolveCardSurfaceFlag(meta.flags);
  const surfaceClass = surfaceFlag ? ` callout-style-${surfaceFlag}` : "";
  const dataAttrs =
    ` data-callout-kind="${escapeHtml(classSuffix)}"` +
    ` data-callout-label="${escapeHtml(label)}"` +
    (meta.title ? ` data-callout-title="${escapeHtml(meta.title)}"` : "");
  if (meta.flags.has("collapsed")) {
    return `<details class="callout callout-${classSuffix}${customClass}${accentClass}${surfaceClass}"${idAttr}${dataAttrs}><summary class="callout-header"><span class="callout-badge"><span class="callout-badge-text">${badgeContent}</span></span><span class="callout-chevron" aria-hidden="true"></span></summary><div class="callout-body">\n`;
  }
  return `<aside class="callout callout-${classSuffix}${customClass}${accentClass}${surfaceClass}"${idAttr}${dataAttrs}><div class="callout-header"><span class="callout-badge"><span class="callout-badge-text">${badgeContent}</span></span></div><div class="callout-body">\n`;
}

function renderCalloutClose(meta: ComponentMeta): string {
  if (meta.flags.has("collapsed")) {
    return `</div></details>\n`;
  }
  return `</div></aside>\n`;
}

/**
 * Extensible component registry.
 * Add a new entry here to support custom fenced containers like `::: my-widget`.
 */
export const componentRegistry: ComponentDefinition[] = [
  {
    names: lyricsNames,
    renderOpen({ flags, title, id }, renderTitle = escapeHtml) {
      const collapsed = flags.has("collapsed");
      const lang = flags.has("zh") ? "zh" : flags.has("en") ? "en" : "ja";
      const header = collapsed ? "summary" : "header";
      const toggle = '<button class="lyrics-ruby-toggle" type="button" data-lyrics-ruby-toggle aria-pressed="false">注音</button>';
      return `<${collapsed ? "details" : "section"} class="widget-lyrics${flags.has("compact") ? " compact" : ""}" lang="${lang}"${id ? ` id="${id}"` : ""}>` +
        `<${header} class="lyrics-header"><span>${title ? renderTitle(title) : "Lyrics"}</span>${toggle}</${header}>\n`;
    },
    renderClose: meta => meta.flags.has("collapsed") ? "</details>\n" : "</section>\n",
  },
  {
    names: ["ja"],
    renderOpen({ flags, title, id }, renderTitle = escapeHtml) {
      const collapsed = flags.has("collapsed");
      const surface = resolveCardSurfaceFlag(flags);
      const header = collapsed ? "summary" : "div";
      const heading = title || collapsed
        ? `<${header} class="widget-card-title">${title ? renderTitle(title) : "日本語"}</${header}>` : "";
      return `<${collapsed ? "details" : "section"} class="widget-ja widget-card${surface ? ` widget-card-style-${surface}` : ""}" lang="ja"${id ? ` id="${id}"` : ""}>${heading}<div class="widget-card-body">\n`;
    },
    renderClose: meta => meta.flags.has("collapsed") ? "</div></details>\n" : "</div></section>\n",
  },
  // 1. Callout / AI Note cards (supports `collapsed`, `top`, `left`)
  {
    names: Object.keys(CALLOUT_LABELS),
    renderOpen(meta, renderTitle = escapeHtml) {
      const preset = CALLOUT_LABELS[meta.name] ?? { label: meta.name, kind: "note" };
      return renderCalloutOpen(meta, preset.label, preset.kind, false, renderTitle);
    },
    renderClose: renderCalloutClose,
  },

  // 2. Inline Timeline container (`:::: timeline` + `::: item 2026-01-29 [Title]`)
  {
    names: ["timeline"],
    renderOpen(meta, renderTitle = escapeHtml) {
      const idAttr = meta.id ? ` id="${escapeHtml(meta.id)}"` : "";
      const titleHtml = meta.title
        ? `<div class="widget-timeline-title">${renderTitle(meta.title)}</div>`
        : "";
      return `<section class="widget-timeline"${idAttr}>${titleHtml}<div class="timeline-track">\n`;
    },
    renderClose() {
      return `</div></section>\n`;
    },
  },

  {
    names: ["item", "entry"],
    renderOpen(meta, renderTitle = escapeHtml) {
      const autoId =
        meta.id ?? (meta.date ? `t-${meta.date.replace(/[^0-9a-zA-Z]/g, "")}` : undefined);
      const idAttr = autoId ? ` id="${escapeHtml(autoId)}"` : "";
      let dateDataAttr = "";
      if (meta.date) {
        const dm = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(meta.date);
        if (dm) {
          const iso = `${dm[1]}-${dm[2].padStart(2, "0")}-${dm[3].padStart(2, "0")}`;
          dateDataAttr = ` data-date="${iso}" data-month="${iso.slice(0, 7)}"`;
        }
      }
      const dateHtml = meta.date
        ? `<span class="timeline-date-pill">${escapeHtml(meta.date)}</span>`
        : "";
      const titleHtml = meta.title
        ? `<span class="timeline-item-title">${renderTitle(meta.title)}</span>`
        : "";
      return `<article class="timeline-entry"${idAttr}${dateDataAttr}><div class="timeline-dot" aria-hidden="true"></div><div class="timeline-card"><header class="timeline-entry-head">${dateHtml}${titleHtml}</header><div class="timeline-entry-body">\n`;
    },
    renderClose() {
      return `</div></div></article>\n`;
    },
  },

  // 3. Multi-column / Parallel text (great for Latin original + translation or model comparison)
  {
    names: ["columns", "parallel"],
    renderOpen(meta) {
      const extraClass = meta.name === "parallel" ? " widget-parallel" : "";
      return `<div class="widget-columns${extraClass}">\n`;
    },
    renderClose() {
      return `</div>\n`;
    },
  },

  {
    names: ["col", "column"],
    renderOpen(meta, renderTitle = escapeHtml) {
      const labelHtml = meta.title
        ? `<div class="widget-col-label">${renderTitle(meta.title)}</div>`
        : "";
      return `<div class="widget-col">${labelHtml}<div class="widget-col-body">\n`;
    },
    renderClose() {
      return `</div></div>\n`;
    },
  },

  // 4. Native collapsible details widget
  {
    names: ["details"],
    renderOpen(meta, renderTitle = escapeHtml) {
      const openAttr = meta.flags.has("open") ? " open" : "";
      const titleHtml = meta.title ? renderTitle(meta.title) : "展开详情";
      return `<details class="widget-details"${openAttr}><summary>${titleHtml}</summary><div class="widget-details-body">\n`;
    },
    renderClose() {
      return `</div></details>\n`;
    },
  },

  // 5. Generic card widget
  {
    names: ["card"],
    renderOpen(meta, renderTitle = escapeHtml) {
      const surfaceFlag = resolveCardSurfaceFlag(meta.flags);
      const surfaceClass = surfaceFlag ? ` widget-card-style-${surfaceFlag}` : "";
      const titleHtml = meta.title
        ? `<div class="widget-card-title">${renderTitle(meta.title)}</div>`
        : "";
      return `<div class="widget-card${surfaceClass}">${titleHtml}<div class="widget-card-body">\n`;
    },
    renderClose() {
      return `</div></div>\n`;
    },
  },
];

const componentMap = new Map<string, RuntimeComponentDefinition>();
for (const def of componentRegistry) {
  for (const name of def.names) {
    componentMap.set(name, def);
  }
}

/**
 * Markdown-it block rule for nested fenced containers (`:::`, `::::`, ...).
 */
export function registerComponentsPlugin(
  md: MarkdownIt,
  opts?: RegisterComponentsOptions,
): void {
  const localMap = new Map<string, RuntimeComponentDefinition>(componentMap);
  const mathCounters = new Map<string, number>();
  const onRegisterAnchor = opts?.onRegisterAnchor;

  // Register built-in callouts with optional anchor registration
  for (const [key, preset] of Object.entries(CALLOUT_LABELS)) {
    localMap.set(key, {
      prepare(meta, excerpt, excerptMath) {
        if (meta.id && onRegisterAnchor) {
          const tagText = meta.title ? `${preset.label} · ${meta.title}` : preset.label;
          onRegisterAnchor({
            id: meta.id,
            label: tagText,
            kind: "callout",
            excerpt,
            excerptMath,
          });
        }
        return meta;
      },
      renderOpen: (meta, renderTitle) =>
        renderCalloutOpen(meta, preset.label, preset.kind, false, renderTitle),
      renderClose: renderCalloutClose,
    });
  }

  // Register user-configured custom callouts (may extend or override built-ins)
  if (opts?.customCallouts) {
    for (const [rawKey, cfg] of Object.entries(opts.customCallouts)) {
      const normalizedKey = rawKey.trim().toLowerCase();
      if (!normalizedKey) continue;
      const safeKey =
        normalizedKey.replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "") || "custom";

      localMap.set(normalizedKey, {
        prepare(meta, excerpt, excerptMath) {
          if (meta.id && onRegisterAnchor) {
            const tagText = meta.title ? `${cfg.label} · ${meta.title}` : cfg.label;
            onRegisterAnchor({
              id: meta.id,
              label: tagText,
              kind: "callout",
              excerpt,
              excerptMath,
            });
          }
          return meta;
        },
        renderOpen: (meta, renderTitle) =>
          renderCalloutOpen(meta, cfg.label, safeKey, true, renderTitle),
        renderClose: renderCalloutClose,
      });
    }
  }

  // Register theorem / definition / problem / proof / solution math environments with per-page counters
  for (const [kind, cfg] of Object.entries(MATH_ENV_CONFIG)) {
    const hasQed = kind === "proof" || kind === "solution";
    localMap.set(kind, {
      prepare(meta, excerpt, excerptMath) {
        let numberedLabel = cfg.label;
        let envNumber: number | undefined;
        if (cfg.numbered) {
          const nextNum = (mathCounters.get(kind) ?? 0) + 1;
          mathCounters.set(kind, nextNum);
          envNumber = nextNum;
          numberedLabel = `${cfg.label} ${nextNum}`;
        }
        const preparedMeta: ComponentMeta = { ...meta, numberedLabel, envNumber };
        if (meta.id && onRegisterAnchor) {
          onRegisterAnchor({
            id: meta.id,
            label: meta.title ? `${numberedLabel} · ${meta.title}` : numberedLabel,
            kind,
            excerpt,
            excerptMath,
          });
        }
        return preparedMeta;
      },
      renderOpen(meta, renderTitle) {
        const numberedLabel = meta.numberedLabel ?? cfg.label;
        const idAttr = meta.id ? ` id="${escapeHtml(meta.id)}"` : "";
        const dataAttrs =
          ` data-env-kind="${escapeHtml(kind)}"` +
          ` data-env-label="${escapeHtml(cfg.label)}"` +
          (meta.envNumber !== undefined ? ` data-env-num="${meta.envNumber}"` : "") +
          (meta.title ? ` data-env-title="${escapeHtml(meta.title)}"` : "");
        const titleSpan = meta.title
          ? `<span class="math-env-title">${renderTitle(meta.title)}</span>`
          : "";
        if (meta.flags.has("collapsed")) {
          return `<details class="math-env math-env-${kind}"${idAttr}${dataAttrs}><summary class="math-env-head"><span class="math-env-label">${escapeHtml(numberedLabel)}</span>${titleSpan}<span class="callout-chevron" aria-hidden="true"></span></summary><div class="math-env-body">\n`;
        }
        const anchorLink = meta.id
          ? `<a class="heading-anchor" href="#${escapeHtml(meta.id)}" aria-label="锚点链接">#</a>`
          : "";
        return `<section class="math-env math-env-${kind}"${idAttr}${dataAttrs}><div class="math-env-head"><span class="math-env-label">${escapeHtml(numberedLabel)}</span>${titleSpan}${anchorLink}</div><div class="math-env-body">\n`;
      },
      renderClose(meta) {
        const qed = hasQed ? '<span class="math-env-qed" aria-hidden="true">□</span>' : "";
        if (meta.flags.has("collapsed")) {
          return `\n${qed}</div></details>\n`;
        }
        return `\n${qed}</div></section>\n`;
      },
    });
  }

  md.block.ruler.before(
    "fence",
    "folia_container",
    (state: StateBlock, startLine: number, endLine: number, silent: boolean) => {
      const startPos = state.bMarks[startLine] + state.tShift[startLine];
      const maxPos = state.eMarks[startLine];
      const lineText = state.src.slice(startPos, maxPos);

      const openMatch = /^(:{3,})\s*(.+)$/.exec(lineText);
      if (!openMatch) return false;

      const markerLen = openMatch[1].length;
      const meta = parseContainerHeader(openMatch[2]);
      if (!meta) return false;

      const def = localMap.get(meta.name);
      if (!def) return false;

      if (silent) return true;

      let nextLine = startLine + 1;
      let autoClosed = false;
      let depth = 1;

      while (nextLine < endLine) {
        const pos = state.bMarks[nextLine] + state.tShift[nextLine];
        const max = state.eMarks[nextLine];
        const current = state.src.slice(pos, max).trim();

        const nestedOpen = /^(:{3,})\s*\S/.exec(current);
        const closeMatch = /^(:{3,})\s*$/.exec(current);

        if (nestedOpen && nestedOpen[1].length >= markerLen) {
          depth++;
        } else if (closeMatch && closeMatch[1].length >= markerLen) {
          depth--;
          if (depth === 0) {
            autoClosed = true;
            break;
          }
        }
        nextLine++;
      }

      let preparedMeta = meta;
      const book = lyricsNames.includes(meta.name) || meta.name === "ja";
      if (def.prepare || (book && meta.id && onRegisterAnchor)) {
        const innerLines: string[] = [];
        for (let ln = startLine + 1; ln < nextLine; ln++) {
          innerLines.push(state.src.slice(state.bMarks[ln] + state.tShift[ln], state.eMarks[ln]));
        }
        const excerpt = extractPlainExcerpt(innerLines, 180);
        const excerptMath = extractMathExcerpt(innerLines, 180);
        if (def.prepare) preparedMeta = def.prepare(meta, excerpt, excerptMath);
        else if (meta.id) onRegisterAnchor?.({
          id: meta.id, label: meta.title ?? meta.id, kind: meta.name, excerpt, excerptMath,
        });
      }

      const oldParent = state.parentType;
      const oldLineMax = state.lineMax;
      state.parentType = "container" as StateBlock["parentType"];
      state.lineMax = nextLine;

      const openToken = state.push("folia_container_open", "div", 1);
      openToken.markup = openMatch[1];
      openToken.block = true;
      openToken.meta = { def, meta: preparedMeta };
      openToken.map = [startLine, nextLine];

      state.md.block.tokenize(state, startLine + 1, nextLine);

      const closeToken = state.push("folia_container_close", "div", -1);
      closeToken.markup = openMatch[1];
      closeToken.block = true;
      closeToken.meta = { def, meta: preparedMeta };

      state.parentType = oldParent;
      state.lineMax = oldLineMax;
      state.line = nextLine + (autoClosed ? 1 : 0);
      return true;
    },
  );

  md.core.ruler.after("inline", "lyrics_breaks", state => {
    let depth = 0;
    for (const token of state.tokens) {
      if (token.type === "folia_container_open" || token.type === "folia_container_close") {
        if (lyricsNames.includes(token.meta.meta.name)) depth += token.nesting;
      } else if (depth && token.type === "inline") {
        for (const child of token.children ?? []) {
          if (child.type === "softbreak") child.type = "hardbreak";
        }
      }
    }
  });

  const renderTitle: InlineTitleRenderer = (text) => md.renderInline(text);

  md.renderer.rules.folia_container_open = (tokens, idx) => {
    const { def, meta } = tokens[idx].meta as {
      def: RuntimeComponentDefinition;
      meta: ComponentMeta;
    };
    return def.renderOpen(meta, renderTitle);
  };

  md.renderer.rules.folia_container_close = (tokens, idx) => {
    const { def, meta } = tokens[idx].meta as {
      def: RuntimeComponentDefinition;
      meta: ComponentMeta;
    };
    return def.renderClose(meta);
  };
}
