import hljs from "highlight.js";
import katex from "katex";
import MarkdownIt from "markdown-it";
import type StateBlock from "markdown-it/lib/rules_block/state_block.mjs";
import type StateInline from "markdown-it/lib/rules_inline/state_inline.mjs";
import type Token from "markdown-it/lib/token.mjs";
import { parseDiagramInfo, renderDiagramBlock } from "./cetz.ts";
import { registerComponentsPlugin } from "./components/index.ts";
import { parseRuby, stripRuby } from "./ruby.ts";
import type { AnchorTarget, CustomCalloutConfig, TocItem } from "./types.ts";

export interface RenderMarkdownOptions {
  filePath: string;
  pageSlug: string;
  pageUrl: string;
  pageTitle: string;
  macros: Record<string, string>;
  anchorIndex: Map<string, AnchorTarget>;
  cacheDir: string;
  publicDir: string;
  customCallouts?: Record<string, CustomCalloutConfig>;
  isTimelineLayout?: boolean;
  /** Pass 1 collects anchors only; Pass 2 resolves links & warnings */
  collectOnly?: boolean;
}

export interface RenderMarkdownResult {
  html: string;
  toc: TocItem[];
  anchors: AnchorTarget[];
  outboundLinks: { targetId: string; fromAnchor?: string; fromLabel?: string; fromLabelHtml?: string }[];
  hasInlineNotes: boolean;
  hasRuby: boolean;
  warnings: string[];
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Extract Chinese/ISO date ID from heading text like "【2026年1月29日】" or "2026-01-29".
 */
export function extractDateId(text: string): { id: string; display: string } | null {
  const zh = /(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日/.exec(text);
  if (zh) {
    const y = zh[1];
    const m = zh[2].padStart(2, "0");
    const d = zh[3].padStart(2, "0");
    return { id: `${y}${m}${d}`, display: `${y}-${m}-${d}` };
  }
  const iso = /\b(\d{4})[-/](\d{1,2})[-/](\d{1,2})\b/.exec(text);
  if (iso) {
    const y = iso[1];
    const m = iso[2].padStart(2, "0");
    const d = iso[3].padStart(2, "0");
    return { id: `${y}${m}${d}`, display: `${y}-${m}-${d}` };
  }
  return null;
}

export /**
 * Clean bracketed heading prefixes like `【2026年1月29日】` or `【2026年12月19日】标题`
 * without leaving an unmatched `】` behind when extra title text follows.
 */
function cleanBracketedHeading(raw: string): string {
  const m = /^【([^】]+)】(.*)$/.exec(raw.trim());
  if (m) {
    const inside = m[1].trim();
    const rest = m[2].trim();
    return rest ? `${inside} · ${rest}` : inside;
  }
  return raw.trim();
}

function slugifyHeading(text: string): string {
  const dateInfo = extractDateId(text);
  if (dateInfo) return dateInfo.id;
  const cleaned = text
    .trim()
    .toLowerCase()
    .replace(/[`*_~<>【】\[\]()"'.,:;!?/\\]+/g, "")
    .replace(/\s+/g, "-");
  return cleaned || "section";
}

/**
 * Inject `\allowbreak ` after top-level `,` and `;` in inline LaTeX so KaTeX
 * splits `.base` chunks at punctuation and wraps gracefully on narrow screens.
 * Preserves `{...}` groups, `\left...\right`, `\begin...\end`, spacing commands
 * (`\,`, `\;`), digit separators (`1,000`), and trailing punctuation untouched.
 */
export function injectInlineMathLineBreaks(latex: string): string {
  const src = latex;
  const len = src.length;
  let out = "";
  let braceDepth = 0;
  let leftRightDepth = 0;
  let envDepth = 0;
  let i = 0;

  while (i < len) {
    const ch = src[i];

    // Skip LaTeX line comments
    if (ch === "%") {
      const nl = src.indexOf("\n", i);
      if (nl === -1) {
        out += src.slice(i);
        break;
      }
      out += src.slice(i, nl + 1);
      i = nl + 1;
      continue;
    }

    // Parse control sequences (`\,`, `\;`, `\{`, `\left`, `\begin`, etc.)
    if (ch === "\\") {
      if (i + 1 >= len) {
        out += ch;
        i++;
        continue;
      }
      const next = src[i + 1];
      if (/[A-Za-z]/.test(next)) {
        let j = i + 2;
        while (j < len && /[A-Za-z]/.test(src[j])) j++;
        const cmd = src.slice(i + 1, j);
        if (cmd === "left") leftRightDepth++;
        else if (cmd === "right") leftRightDepth = Math.max(0, leftRightDepth - 1);
        else if (cmd === "begin") envDepth++;
        else if (cmd === "end") envDepth = Math.max(0, envDepth - 1);
        out += src.slice(i, j);
        i = j;
      } else {
        // Control symbol such as `\,`, `\;`, `\{`, `\}`, `\\`, `\%`
        out += src.slice(i, i + 2);
        i += 2;
      }
      continue;
    }

    if (ch === "{") {
      braceDepth++;
      out += ch;
      i++;
      continue;
    }

    if (ch === "}") {
      braceDepth = Math.max(0, braceDepth - 1);
      out += ch;
      i++;
      continue;
    }

    if ((ch === "," || ch === ";") && braceDepth === 0 && leftRightDepth === 0 && envDepth === 0) {
      out += ch;
      const rest = src.slice(i + 1);
      const isDigitSep =
        ch === "," &&
        i > 0 &&
        /[0-9]/.test(src[i - 1]) &&
        i + 1 < len &&
        /[0-9]/.test(src[i + 1]);
      const hasTrailingContent = /\S/.test(rest);
      const nextStartsWithBreakOrScript =
        /^\s*(?:\\(?:allowbreak|nobreak|newline|\\)(?![A-Za-z])|[_^])/.test(rest);

      if (!isDigitSep && hasTrailingContent && !nextStartsWithBreakOrScript) {
        out += "\\allowbreak ";
      }
      i++;
      continue;
    }

    out += ch;
    i++;
  }

  return out;
}

function renderLatex(
  latex: string,
  displayMode: boolean,
  macros: Record<string, string>,
  filePath: string,
  warnings: string[],
  collectOnly: boolean,
): string {
  if (collectOnly) return "";
  const trimmed = latex.trim();
  const prepared = displayMode ? trimmed : injectInlineMathLineBreaks(trimmed);
  try {
    // Clone macros per render so \gdef cannot leak unexpectedly across unrelated pages
    const html = katex.renderToString(prepared, {
      displayMode,
      macros: { ...macros },
      throwOnError: true,
      strict: "ignore",
      trust: true,
    });
    if (!displayMode && prepared !== trimmed) {
      return html.replace(
        /<annotation encoding="application\/x-tex">[\s\S]*?<\/annotation>/,
        () => `<annotation encoding="application/x-tex">${escapeHtml(trimmed)}</annotation>`,
      );
    }
    return html;
  } catch (err) {
    if (!displayMode && prepared !== trimmed) {
      try {
        return katex.renderToString(trimmed, {
          displayMode: false,
          macros: { ...macros },
          throwOnError: true,
          strict: "ignore",
          trust: true,
        });
      } catch {
        // Fall through to warning with original error below.
      }
    }
    const msg = err instanceof Error ? err.message : String(err);
    warnings.push(`[katex] ${filePath}: ${msg} | tex="${trimmed.slice(0, 80)}"`);
    return katex.renderToString(trimmed, {
      displayMode,
      macros: { ...macros },
      throwOnError: false,
      strict: "ignore",
      trust: true,
    });
  }
}

/**
 * Inline & block KaTeX plugin tuned for CJK + English academic prose.
 */
function registerMathPlugin(
  md: MarkdownIt,
  macros: Record<string, string>,
  filePath: string,
  warnings: string[],
  collectOnly: boolean,
): void {
  // Block math: $$ ... $$ (single-line or multi-line)
  md.block.ruler.before(
    "fence",
    "math_block",
    (state: StateBlock, startLine: number, endLine: number, silent: boolean) => {
      if (state.sCount[startLine] - state.blkIndent >= 4) return false;

      const startPos = state.bMarks[startLine] + state.tShift[startLine];
      const maxPos = state.eMarks[startLine];
      const firstLine = state.src.slice(startPos, maxPos).trim();

      if (!firstLine.startsWith("$$")) return false;

      // Single-line $$ ... $$
      if (firstLine.length > 4 && firstLine.endsWith("$$")) {
        if (silent) return true;
        const token = state.push("math_block", "div", 0);
        token.block = true;
        token.content = firstLine.slice(2, -2);
        token.map = [startLine, startLine + 1];
        state.line = startLine + 1;
        return true;
      }

      let nextLine = startLine + 1;
      let foundClose = false;
      const lines: string[] = [];
      const afterOpen = firstLine.slice(2).trim();
      if (afterOpen) lines.push(afterOpen);

      while (nextLine < endLine) {
        const pos = state.bMarks[nextLine] + state.tShift[nextLine];
        const max = state.eMarks[nextLine];
        const line = state.src.slice(pos, max);
        const trimmed = line.trim();

        if (trimmed.endsWith("$$")) {
          const beforeClose = trimmed.slice(0, -2).trim();
          if (beforeClose) lines.push(beforeClose);
          foundClose = true;
          break;
        }
        lines.push(line);
        nextLine++;
      }

      if (!foundClose) return false;
      if (silent) return true;

      const token = state.push("math_block", "div", 0);
      token.block = true;
      token.content = lines.join("\n");
      token.map = [startLine, nextLine + 1];
      state.line = nextLine + 1;
      return true;
    },
    { alt: ["paragraph", "reference", "blockquote", "list"] },
  );

  // Inline math: $ ... $
  md.inline.ruler.after("escape", "math_inline", (state: StateInline, silent: boolean) => {
    const start = state.pos;
    if (state.src.charCodeAt(start) !== 0x24 /* $ */) return false;
    // Display delimiters embedded in a paragraph never reach the block rule.
    if (state.src.charCodeAt(start + 1) === 0x24) {
      const end = state.src.indexOf("$$", start + 2);
      if (end < 0 || end + 2 > state.posMax) return false;
      if (!silent) state.push("math_inline", "span", 0).content = state.src.slice(start + 2, end);
      state.pos = end + 2;
      return true;
    }

    const prevChar = start > 0 ? state.src[start - 1] : "";
    if (prevChar === "\\") return false;

    let pos = start + 1;
    // Retain the currency heuristic, but allow spaced TeX groups such as $ {x|y} $.
    const spacedGroup = /^\s*\{/.test(state.src.slice(pos, state.posMax));
    if (!spacedGroup && pos < state.posMax && /\s/.test(state.src[pos])) return false;

    while (pos < state.posMax) {
      const ch = state.src.charCodeAt(pos);
      if (ch === 0x5c /* \ */) {
        pos += 2;
        continue;
      }
      if (ch === 0x24 /* $ */) {
        // Avoid matching before a space right inside closing $
        if (pos > start + 1 && (spacedGroup || !/\s/.test(state.src[pos - 1]))) {
          const content = state.src.slice(start + 1, pos);
          // Heuristic: avoid "$10 ... $20" currency pair when purely digits at start
          if (/^\d+(?:\.\d+)?\s/.test(content) && !/[\\_^={}]/.test(content)) {
            return false;
          }
          if (!silent) {
            const token = state.push("math_inline", "span", 0);
            token.content = content;
          }
          state.pos = pos + 1;
          return true;
        }
      }
      pos++;
    }
    return false;
  });

  md.renderer.rules.math_inline = (tokens, idx) => {
    const tex = tokens[idx].content.trim();
    const rendered = renderLatex(
      tokens[idx].content,
      false,
      macros,
      filePath,
      warnings,
      collectOnly,
    );
    return `<span class="math-inline" data-tex="${escapeHtml(tex)}" title="双击复制 LaTeX 源码">${rendered}</span>`;
  };

  md.renderer.rules.math_block = (tokens, idx) => {
    const tex = tokens[idx].content.trim();
    const rendered = renderLatex(
      tokens[idx].content,
      true,
      macros,
      filePath,
      warnings,
      collectOnly,
    );
    return `<div class="math-block" data-tex="${escapeHtml(tex)}"><button class="math-copy-btn" type="button" aria-label="复制 LaTeX 源码" title="复制 LaTeX 源码">TeX</button><div class="math-block-inner">${rendered}</div></div>\n`;
  };
}

function addTokenClass(tok: Token, cls: string): void {
  const existing = tok.attrGet("class");
  if (!existing) {
    tok.attrSet("class", cls);
  } else if (!existing.split(/\s+/).includes(cls)) {
    tok.attrSet("class", `${existing} ${cls}`);
  }
}

/**
 * GFM task list core rule: converts `- [ ] ...`, `- [x] ...`, `- [X] ...`
 * while preserving native inline Markdown (links, bold, code, math).
 */
function registerTaskListPlugin(md: MarkdownIt): void {
  md.core.ruler.after("inline", "task_lists", (state) => {
    const tokens = state.tokens;
    const listStack: Token[] = [];

    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      if (tok.type === "bullet_list_open" || tok.type === "ordered_list_open") {
        listStack.push(tok);
        continue;
      }
      if (tok.type === "bullet_list_close" || tok.type === "ordered_list_close") {
        listStack.pop();
        continue;
      }
      if (tok.type !== "list_item_open") continue;

      const paraTok = tokens[i + 1];
      const inlineTok = tokens[i + 2];
      if (
        !paraTok ||
        paraTok.type !== "paragraph_open" ||
        !inlineTok ||
        inlineTok.type !== "inline" ||
        !inlineTok.children ||
        inlineTok.children.length === 0
      ) {
        continue;
      }

      const firstChild = inlineTok.children[0];
      if (firstChild.type !== "text") continue;

      const match = /^\[([ xX])\] /.exec(firstChild.content);
      if (!match) continue;

      const checked = match[1].toLowerCase() === "x";
      firstChild.content = firstChild.content.slice(match[0].length);
      if (firstChild.content.length === 0) {
        inlineTok.children.shift();
      }

      const checkboxTok = new state.Token("html_inline", "", 0);
      checkboxTok.content = `<input class="task-checkbox" type="checkbox" disabled${checked ? " checked" : ""} aria-label="${checked ? "已完成" : "未完成"}" />`;
      inlineTok.children.unshift(checkboxTok);

      addTokenClass(tok, "task-list-item");
      if (checked) {
        addTokenClass(tok, "is-checked");
      }

      const parentList = listStack[listStack.length - 1];
      if (parentList && parentList.type === "bullet_list_open") {
        addTokenClass(parentList, "task-list");
      }
    }
  });
}

function truncateExcerpt(text: string, maxLen = 180): string {
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, maxLen - 1).trimEnd()}…`;
}

function truncateExcerptPreservingMath(text: string, maxLen = 180): string {
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (cleaned.length <= maxLen) return cleaned;
  let out = "";
  let visible = 0;
  let i = 0;
  while (i < cleaned.length && visible < maxLen - 1) {
    if (cleaned[i] === "$") {
      let j = i + 1;
      let found = -1;
      while (j < cleaned.length) {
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
  return i < cleaned.length ? `${trimmed}…` : trimmed;
}

/**
 * Render an excerpt or label containing inline `$...$` math into safe HTML
 * with build-time KaTeX (using the page's 3-tier macros). Returns `undefined`
 * when no inline math is present so `link-previews.json` stays compact.
 */
export function renderInlineMathPreview(
  source: string,
  macros: Record<string, string>,
): string | undefined {
  if (!source || !source.includes("$")) return undefined;
  let out = "";
  let hasMath = false;
  let i = 0;
  const len = source.length;
  while (i < len) {
    if (source[i] === "$") {
      let j = i + 1;
      let found = -1;
      while (j < len) {
        if (source[j] === "\\") {
          j += 2;
          continue;
        }
        if (source[j] === "$") {
          found = j;
          break;
        }
        j++;
      }
      if (found > i + 1) {
        const expr = source.slice(i + 1, found).trim();
        if (expr) {
          hasMath = true;
          const prepared = injectInlineMathLineBreaks(expr);
          let rendered: string;
          try {
            rendered = katex.renderToString(prepared, {
              displayMode: false,
              macros: { ...macros },
              throwOnError: true,
              strict: "ignore",
              trust: true,
            });
          } catch {
            rendered = katex.renderToString(expr, {
              displayMode: false,
              macros: { ...macros },
              throwOnError: false,
              strict: "ignore",
              trust: true,
            });
          }
          if (prepared !== expr) {
            rendered = rendered.replace(
              /<annotation encoding="application\/x-tex">[\s\S]*?<\/annotation>/,
              () => `<annotation encoding="application/x-tex">${escapeHtml(expr)}</annotation>`,
            );
          }
          out += rendered;
          i = found + 1;
          continue;
        }
      }
    }
    let next = source.indexOf("$", i + 1);
    if (next === -1) next = len;
    out += escapeHtml(source.slice(i, next));
    i = next;
  }
  return hasMath ? out : undefined;
}

function extractInlinePlainText(inlineTok: Token, preserveMath = false): string {
  if (!inlineTok.children || inlineTok.children.length === 0) {
    return stripRuby(inlineTok.content)
      .replace(/\{#[a-zA-Z0-9_-]+\}/g, "")
      .replace(/\[\[([^|\]]+)\|([^\]]+)\]\]/g, "$2")
      .replace(/\[\[#?([^\]]+)\]\]/g, "$1")
      .replace(/\s+/g, " ")
      .trim();
  }
  const parts: string[] = [];
  for (const child of inlineTok.children) {
    switch (child.type) {
      case "text":
      case "folia_ruby":
      case "code_inline":
        parts.push(child.content);
        break;
      case "math_inline": {
        const inner = child.content.trim();
        if (inner) parts.push(preserveMath ? `$${inner}$` : inner);
        break;
      }
      case "wikilink": {
        const pipeIdx = child.content.indexOf("|");
        const label =
          pipeIdx === -1
            ? child.content.trim().replace(/^#/, "")
            : child.content.slice(pipeIdx + 1).trim();
        parts.push(label);
        break;
      }
      case "classical_inline_note":
        parts.push(`〈${child.content}〉`);
        break;
      case "image":
        if (child.content) parts.push(child.content);
        break;
      case "softbreak":
      case "hardbreak":
        parts.push(" ");
        break;
      default:
        break;
    }
  }
  return parts.join("").replace(/\s+/g, " ").trim();
}

function extractHeadingExcerpt(
  tokens: Token[],
  headingOpenIdx: number,
  maxLen = 180,
  preserveMath = false,
): string {
  let j = headingOpenIdx + 1;
  while (j < tokens.length && tokens[j].type !== "heading_close") {
    j++;
  }
  j++; // move past heading_close

  const parts: string[] = [];
  let totalLen = 0;

  while (j < tokens.length && tokens[j].type !== "heading_open") {
    const tok = tokens[j];
    if (tok.type === "inline") {
      const text = extractInlinePlainText(tok, preserveMath);
      if (text) {
        parts.push(text);
        totalLen += text.length + 1;
      }
    } else if (tok.type === "math_block") {
      const text = tok.content.replace(/\s+/g, " ").trim();
      if (text) {
        parts.push(preserveMath ? `$${text}$` : text);
        totalLen += text.length + 1;
      }
    }
    if (totalLen >= maxLen + (preserveMath ? 80 : 20)) break;
    j++;
  }

  return preserveMath
    ? truncateExcerptPreservingMath(parts.join(" "), maxLen)
    : truncateExcerpt(parts.join(" "), maxLen);
}

/**
 * Inline note plugin for classical Chinese annotations: `〈...〉`.
 * Runs as a core pass over plain `text` tokens so inline code and math are untouched.
 */
function registerInlineNotePlugin(
  md: MarkdownIt,
  onFound: () => void,
): void {
  md.core.ruler.after("inline", "classical_inline_note", (state) => {
    for (const blockTok of state.tokens) {
      if (blockTok.type !== "inline" || !blockTok.children) continue;
      const nextChildren: typeof blockTok.children = [];

      for (const child of blockTok.children) {
        if (child.type !== "text" || !child.content.includes("〈")) {
          nextChildren.push(child);
          continue;
        }

        const src = child.content;
        let cursor = 0;
        while (cursor < src.length) {
          const openIdx = src.indexOf("〈", cursor);
          if (openIdx === -1) {
            const tail = new state.Token("text", "", 0);
            tail.content = src.slice(cursor);
            nextChildren.push(tail);
            break;
          }

          if (openIdx > cursor) {
            const head = new state.Token("text", "", 0);
            head.content = src.slice(cursor, openIdx);
            nextChildren.push(head);
          }

          let depth = 1;
          let pos = openIdx + 1;
          while (pos < src.length && depth > 0) {
            if (src[pos] === "〈") depth++;
            else if (src[pos] === "〉") depth--;
            pos++;
          }

          if (depth !== 0) {
            const rest = new state.Token("text", "", 0);
            rest.content = src.slice(openIdx);
            nextChildren.push(rest);
            break;
          }

          onFound();
          const noteTok = new state.Token("classical_inline_note", "span", 0);
          noteTok.content = src.slice(openIdx + 1, pos - 1);
          nextChildren.push(noteTok);
          cursor = pos;
        }
      }

      blockTok.children = nextChildren;
    }
  });

  md.renderer.rules.classical_inline_note = (tokens, idx) => {
    const body = escapeHtml(tokens[idx].content);
    return `<span class="inline-note" data-inline-note title="点击切换展开/收起夹注"><span class="inline-note-marker" aria-hidden="true">注</span><span class="inline-note-text">〈${body}〉</span></span>`;
  };
}

/**
 * Footnotes: inline `[^id]` and block definitions `[^id]: text`.
 */
function extractFootnotes(raw: string): {
  body: string;
  footnotes: Map<string, string>;
} {
  const footnotes = new Map<string, string>();
  const lines = raw.split("\n");
  const kept: string[] = [];
  let inFence = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      kept.push(line);
      continue;
    }
    if (!inFence) {
      const defMatch = /^\[\^([a-zA-Z0-9_-]+)\]:\s*(.*)$/.exec(line);
      if (defMatch) {
        const id = defMatch[1];
        const parts = [defMatch[2]];
        while (i + 1 < lines.length && /^(?: {2,}|\t)\S/.test(lines[i + 1])) {
          i++;
          parts.push(lines[i].trim());
        }
        footnotes.set(id, parts.join(" "));
        continue;
      }
    }
    kept.push(line);
  }

  return { body: kept.join("\n"), footnotes };
}

/**
 * Convert `layout: timeline` HTML where `<h2>` entries become visual timeline nodes.
 */
function wrapTimelineEntries(html: string): string {
  // Split at top-level <h2> tags while keeping any intro content before the first <h2>
  const parts = html.split(/(?=<h2\b[^>]*>)/);
  const hasLeadingIntro = parts.length > 0 && !/^<h2\b/.test(parts[0].trimStart());
  const intro = hasLeadingIntro ? parts[0].trim() : "";
  const rawEntries = hasLeadingIntro ? parts.slice(1) : parts;
  if (rawEntries.length === 0) return html;

  const monthCounts = new Map<string, number>();

  const entries = rawEntries.map((chunk) => {
    const headMatch = /^<h2\b([^>]*)>([\s\S]*?)<\/h2>([\s\S]*)$/.exec(chunk);
    if (!headMatch) return chunk;
    const attrs = headMatch[1];
    const headingInner = headMatch[2];
    const bodyHtml = headMatch[3].trim();

    const idMatch = /\bid="([^"]+)"/.exec(attrs);
    const entryId = idMatch ? idMatch[1] : "";
    const plainHeading = headingInner.replace(/<[^>]+>/g, "").trim();
    const dateInfo = extractDateId(plainHeading);
    const pill = dateInfo ? dateInfo.display : cleanBracketedHeading(plainHeading);
    const extraTitle =
      dateInfo && plainHeading.replace(/【?\d{4}年\d{1,2}月\d{1,2}日】?|【?\d{4}[-/.]\d{1,2}[-/.]\d{1,2}】?/, "").trim()
        ? plainHeading.replace(/【?\d{4}年\d{1,2}月\d{1,2}日】?|【?\d{4}[-/.]\d{1,2}[-/.]\d{1,2}】?/, "").trim()
        : "";

    let dateAttrs = "";
    if (dateInfo) {
      const ym = dateInfo.display.slice(0, 7);
      monthCounts.set(ym, (monthCounts.get(ym) ?? 0) + 1);
      dateAttrs = ` data-date="${escapeHtml(dateInfo.display)}" data-month="${escapeHtml(ym)}"`;
    }

    const anchorLink = entryId
      ? `<a class="heading-anchor" href="#${entryId}" aria-label="锚点链接">#</a>`
      : "";

    return [
      `<article class="timeline-entry"${entryId ? ` id="${entryId}"` : ""}${dateAttrs}>`,
      `<div class="timeline-dot" aria-hidden="true"></div>`,
      `<div class="timeline-card">`,
      `<header class="timeline-entry-head">`,
      `<span class="timeline-date-pill">${escapeHtml(pill)}</span>`,
      extraTitle ? `<span class="timeline-item-title">${escapeHtml(extraTitle)}</span>` : "",
      anchorLink,
      `</header>`,
      `<div class="timeline-entry-body">${bodyHtml}</div>`,
      `</div>`,
      `</article>`,
    ].join("");
  });

  let toolbarHtml = "";
  if (entries.length >= 2) {
    let monthSelectHtml = "";
    if (monthCounts.size >= 2) {
      const monthOptions = Array.from(monthCounts.entries())
        .map(
          ([ym, count]) =>
            `<option value="${escapeHtml(ym)}">${escapeHtml(ym)}（${count} 条）</option>`,
        )
        .join("");
      monthSelectHtml = `<select class="timeline-jump" data-timeline-jump aria-label="按月份快速跳转"><option value="">按月份跳转…</option>${monthOptions}</select>`;
    }
    toolbarHtml =
      `<div class="timeline-toolbar" data-timeline-toolbar>` +
      `<div class="timeline-toolbar-left"><span class="timeline-count">共 ${entries.length} 条记录</span>${monthSelectHtml}</div>` +
      `<div class="timeline-toolbar-right"><button class="timeline-sort-btn" type="button" data-timeline-sort aria-pressed="false">切换倒序 ⇅</button></div>` +
      `</div>`;
  }

  return [
    intro ? `<div class="timeline-intro">${intro}</div>` : "",
    `<div class="page-timeline">${toolbarHtml}<div class="timeline-track">${entries.join("\n")}</div></div>`,
  ].join("\n");
}

export function renderMarkdown(
  rawBody: string,
  options: RenderMarkdownOptions,
): RenderMarkdownResult {
  const warnings: string[] = [];
  const toc: TocItem[] = [];
  const anchors: AnchorTarget[] = [];
  const outboundLinks: { targetId: string; fromAnchor?: string; fromLabel?: string; fromLabelHtml?: string }[] = [];
  const usedIds = new Set<string>();
  let hasInlineNotes = false;

  const { body, footnotes } = extractFootnotes(rawBody);
  const footnoteOrder: string[] = [];

  const md = new MarkdownIt({
    html: true,
    linkify: true,
    typographer: false,
    highlight(code, lang) {
      if (lang && hljs.getLanguage(lang)) {
        try {
          return hljs.highlight(code, { language: lang, ignoreIllegals: true }).value;
        } catch {
          // fall through
        }
      }
      return escapeHtml(code);
    },
  });

  registerComponentsPlugin(md, {
    customCallouts: options.customCallouts,
    onRegisterAnchor(anchor) {
      usedIds.add(anchor.id);
      const labelHtml = options.collectOnly
        ? undefined
        : renderInlineMathPreview(anchor.label, options.macros);
      const excerptHtml = options.collectOnly
        ? undefined
        : renderInlineMathPreview(anchor.excerptMath ?? anchor.excerpt, options.macros);
      anchors.push({
        id: anchor.id,
        pageSlug: options.pageSlug,
        pageUrl: options.pageUrl,
        pageTitle: options.pageTitle,
        label: anchor.label,
        ...(labelHtml ? { labelHtml } : {}),
        kind: anchor.kind,
        excerpt: anchor.excerpt,
        ...(excerptHtml ? { excerptHtml } : {}),
      });
    },
  });
  registerMathPlugin(md, options.macros, options.filePath, warnings, !!options.collectOnly);
  registerTaskListPlugin(md);
  registerInlineNotePlugin(md, () => {
    hasInlineNotes = true;
  });

  md.inline.ruler.before("link", "folia_ruby", (state, silent) => {
    const ruby = parseRuby(state.src, state.pos);
    if (!ruby || state.pos + ruby.length > state.posMax) return false;
    if (!silent) {
      const token = state.push("folia_ruby", "ruby", 0);
      token.content = ruby.base;
      token.meta = ruby.readings;
    }
    state.pos += ruby.length;
    return true;
  });
  md.renderer.rules.folia_ruby = (tokens, idx) => {
    const base = tokens[idx].content;
    const readings: string[] = tokens[idx].meta;
    const lang = readings.some(r => /[\u3040-\u30ff]/.test(r)) ? ' lang="ja"' : "";
    const pair = (text: string, reading: string) =>
      `${escapeHtml(text)}<rp>(</rp><rt>${escapeHtml(reading)}</rt><rp>)</rp>`;
    const chars = [...base];
    const inner = readings.length > 1 && readings.length === chars.length
      ? chars.map((char, i) => pair(char, readings[i])).join("")
      : pair(base, readings.join(""));
    return `<ruby class="folia-ruby"${lang}>${inner}</ruby>`;
  };

  // Inline wikilink [[target]] or [[target|label]]
  md.inline.ruler.before("link", "wikilink", (state: StateInline, silent: boolean) => {
    const start = state.pos;
    if (state.src.slice(start, start + 2) !== "[[") return false;
    const end = state.src.indexOf("]]", start + 2);
    if (end === -1) return false;
    const inner = state.src.slice(start + 2, end).trim();
    if (!inner || inner.includes("\n")) return false;

    if (!silent) {
      const token = state.push("wikilink", "a", 0);
      token.content = inner;
    }
    state.pos = end + 2;
    return true;
  });

  // Inline anchor marker `{#custom-id}` inside list items / paragraphs
  md.inline.ruler.after("emphasis", "inline_anchor", (state: StateInline, silent: boolean) => {
    const start = state.pos;
    if (state.src.slice(start, start + 2) !== "{#") return false;
    const m = /^\{#([a-zA-Z0-9_-]+)\}/.exec(state.src.slice(start));
    if (!m) return false;
    if (!silent) {
      const token = state.push("inline_anchor", "span", 0);
      token.content = m[1];
    }
    state.pos = start + m[0].length;
    return true;
  });

  // Inline footnote ref `[^id]`
  md.inline.ruler.after("inline_anchor", "footnote_ref", (state: StateInline, silent: boolean) => {
    const start = state.pos;
    if (state.src.slice(start, start + 2) !== "[^") return false;
    const m = /^\[\^([a-zA-Z0-9_-]+)\]/.exec(state.src.slice(start));
    if (!m) return false;
    const id = m[1];
    if (!footnotes.has(id)) return false;
    if (!silent) {
      if (!footnoteOrder.includes(id)) footnoteOrder.push(id);
      const token = state.push("footnote_ref", "sup", 0);
      token.content = id;
    }
    state.pos = start + m[0].length;
    return true;
  });

  // Wrap wide Markdown tables in a scrollable container
  const defaultTableOpen = md.renderer.rules.table_open;
  md.renderer.rules.table_open = (tokens, idx, mdOpts, envArg, self) => {
    const rendered = defaultTableOpen
      ? defaultTableOpen(tokens, idx, mdOpts, envArg, self)
      : self.renderToken(tokens, idx, mdOpts);
    return `<div class="table-wrap">${rendered}`;
  };
  const defaultTableClose = md.renderer.rules.table_close;
  md.renderer.rules.table_close = (tokens, idx, mdOpts, envArg, self) => {
    const rendered = defaultTableClose
      ? defaultTableClose(tokens, idx, mdOpts, envArg, self)
      : self.renderToken(tokens, idx, mdOpts);
    return `${rendered}</div>\n`;
  };

  // Intercept fenced blocks for cetz / typst diagrams
  const defaultFence = md.renderer.rules.fence;
  md.renderer.rules.fence = (tokens, idx, mdOpts, env, self) => {
    const token = tokens[idx];
    const diagramMeta = parseDiagramInfo(token.info);
    if (diagramMeta) {
      if (options.collectOnly) return "";
      return renderDiagramBlock(diagramMeta, token.content, {
        cacheDir: options.cacheDir,
        publicDir: options.publicDir,
        filePath: options.filePath,
      });
    }
    const langLabel = token.info.trim().split(/\s+/)[0];
    const rendered = defaultFence
      ? defaultFence(tokens, idx, mdOpts, env, self)
      : self.renderToken(tokens, idx, mdOpts);
    return `<div class="code-block"${langLabel ? ` data-lang="${escapeHtml(langLabel)}"` : ""}><div class="code-block-bar">${langLabel ? `<span class="code-lang">${escapeHtml(langLabel)}</span>` : "<span></span>"}<button class="code-copy-btn" type="button" aria-label="复制代码" title="复制代码">复制</button></div>${rendered}</div>`;
  };

  // Track current heading section so outbound links know which entry cited them
  let currentSectionAnchor: string | undefined;
  let currentSectionLabel: string | undefined;
  let currentSectionLabelHtml: string | undefined;

  const ensureUniqueId = (base: string): string => {
    let candidate = base;
    let n = 2;
    while (usedIds.has(candidate)) {
      candidate = `${base}-${n++}`;
    }
    usedIds.add(candidate);
    return candidate;
  };

  // Pre-scan tokens for headings + inline anchors
  const env: Record<string, unknown> = {};
  const tokens = md.parse(body, env);

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (tok.type === "heading_open") {
      const level = Number(tok.tag.slice(1));
      const inlineTok = tokens[i + 1];
      if (inlineTok && inlineTok.type === "inline") {
        let customId: string | undefined;
        const explicitMatch = /\s*\{#([a-zA-Z0-9_-]+)\}\s*$/.exec(inlineTok.content);
        if (explicitMatch) {
          customId = explicitMatch[1];
          inlineTok.content = inlineTok.content.slice(0, explicitMatch.index).trim();
          // Re-tokenize heading children without the trailing {#id}
          inlineTok.children = [];
          md.inline.parse(inlineTok.content, md, env, inlineTok.children);
        }

        const plainText = stripRuby(inlineTok.content)
          .replace(/\$[^$]+\$/g, (m) => m.slice(1, -1))
          .replace(/[*_`]/g, "")
          .trim();
        const dateInfo = extractDateId(plainText);
        const primaryId = ensureUniqueId(customId ?? slugifyHeading(plainText));

        tok.attrSet("id", primaryId);
        tok.meta = { headingId: primaryId, plainText, level };

        const displayLabel = dateInfo ? dateInfo.display : plainText;
        const headingLabelHtml = options.collectOnly
          ? undefined
          : renderInlineMathPreview(
              dateInfo ? dateInfo.display : extractInlinePlainText(inlineTok, true),
              options.macros,
            );
        const headingExcerpt = extractHeadingExcerpt(tokens, i, 180, false);
        const headingExcerptHtml = options.collectOnly
          ? undefined
          : renderInlineMathPreview(extractHeadingExcerpt(tokens, i, 180, true), options.macros);
        const cleanedTocText = cleanBracketedHeading(plainText);
        const tocHtml = options.collectOnly
          ? undefined
          : renderInlineMathPreview(
              cleanBracketedHeading(extractInlinePlainText(inlineTok, true)),
              options.macros,
            );
        tok.meta = { headingId: primaryId, plainText, level, ...(tocHtml ? { labelHtml: tocHtml } : {}) };
        toc.push({
          id: primaryId,
          text: cleanedTocText,
          ...(tocHtml ? { html: tocHtml } : {}),
          level,
          dateLabel: dateInfo?.display,
        });

        anchors.push({
          id: primaryId,
          pageSlug: options.pageSlug,
          pageUrl: options.pageUrl,
          pageTitle: options.pageTitle,
          label: displayLabel,
          ...(headingLabelHtml ? { labelHtml: headingLabelHtml } : {}),
          kind: "heading",
          excerpt: headingExcerpt,
          ...(headingExcerptHtml ? { excerptHtml: headingExcerptHtml } : {}),
        });

        // Also register standardized date alias if customId differs from YYYYMMDD
        if (dateInfo && dateInfo.id !== primaryId) {
          anchors.push({
            id: dateInfo.id,
            pageSlug: options.pageSlug,
            pageUrl: `${options.pageUrl}#${primaryId}`,
            pageTitle: options.pageTitle,
            label: dateInfo.display,
            kind: "heading",
            excerpt: headingExcerpt,
            ...(headingExcerptHtml ? { excerptHtml: headingExcerptHtml } : {}),
          });
        }
      }
    } else if (tok.type === "inline" && tok.children) {
      for (const child of tok.children) {
        if (child.type === "inline_anchor") {
          const anchorId = child.content;
          const plainInline = extractInlinePlainText(tok, false);
          const mathInline = extractInlinePlainText(tok, true);
          const cleanLabel = plainInline.slice(0, 48);
          const excerptHtml = options.collectOnly
            ? undefined
            : renderInlineMathPreview(truncateExcerptPreservingMath(mathInline, 180), options.macros);
          anchors.push({
            id: anchorId,
            pageSlug: options.pageSlug,
            pageUrl: options.pageUrl,
            pageTitle: options.pageTitle,
            label: cleanLabel || anchorId,
            kind: "anchor",
            excerpt: truncateExcerpt(plainInline, 180),
            ...(excerptHtml ? { excerptHtml } : {}),
          });
        }
      }
    }
  }

  // Heading renderer with anchor link + section context tracking
  md.renderer.rules.heading_open = (toks, idx, mdOpts, _env, self) => {
    const tok = toks[idx];
    const meta = tok.meta as
      | { headingId?: string; plainText?: string; level?: number; labelHtml?: string }
      | undefined;
    if (meta?.headingId) {
      currentSectionAnchor = meta.headingId;
      currentSectionLabel = meta.plainText ? cleanBracketedHeading(meta.plainText) : undefined;
      currentSectionLabelHtml = meta.labelHtml;
    }
    return self.renderToken(toks, idx, mdOpts);
  };

  md.renderer.rules.heading_close = (toks, idx, mdOpts, _env, self) => {
    // Walk back to matching heading_open
    let openIdx = idx - 1;
    while (openIdx >= 0 && toks[openIdx].type !== "heading_open") openIdx--;
    const openTok = toks[openIdx];
    const id = openTok?.attrGet("id");
    const level = openTok ? Number(openTok.tag.slice(1)) : 2;
    const anchorHtml =
      id && !(options.isTimelineLayout && level === 2)
        ? ` <a class="heading-anchor" href="#${escapeHtml(id)}" aria-label="锚点链接">#</a>`
        : "";
    return `${anchorHtml}${self.renderToken(toks, idx, mdOpts)}`;
  };

  md.renderer.rules.inline_anchor = (toks, idx) => {
    const id = escapeHtml(toks[idx].content);
    return `<span class="inline-anchor" id="${id}"></span>`;
  };

  md.renderer.rules.footnote_ref = (toks, idx) => {
    const id = toks[idx].content;
    const num = footnoteOrder.indexOf(id) + 1;
    return `<sup class="footnote-ref" id="fnref-${escapeHtml(id)}"><a href="#fn-${escapeHtml(id)}">[${num}]</a></sup>`;
  };

  md.renderer.rules.wikilink = (toks, idx) => {
    const raw = toks[idx].content;
    const pipeIdx = raw.indexOf("|");
    const rawTarget = (pipeIdx === -1 ? raw : raw.slice(0, pipeIdx)).trim();
    const targetId = rawTarget.replace(/^#/, "");
    const customLabel = pipeIdx === -1 ? undefined : raw.slice(pipeIdx + 1).trim();

    outboundLinks.push({
      targetId,
      fromAnchor: currentSectionAnchor,
      fromLabel: currentSectionLabel,
      ...(currentSectionLabelHtml ? { fromLabelHtml: currentSectionLabelHtml } : {}),
    });

    if (options.collectOnly) return "";

    const resolved = options.anchorIndex.get(targetId);
    if (!resolved) {
      warnings.push(`[wikilink] ${options.filePath}: unresolved target "[[${raw}]]"`);
      return `<span class="wikilink wikilink-broken" title="未找到目标 ${escapeHtml(targetId)}">${escapeHtml(customLabel ?? targetId)}</span>`;
    }

    const href = resolved.pageUrl.includes("#")
      ? resolved.pageUrl
      : resolved.pageSlug === options.pageSlug
        ? `#${resolved.id}`
        : `${resolved.pageUrl}#${resolved.id}`;
    const label = customLabel ?? resolved.label;
    return `<a class="wikilink" href="${escapeHtml(href)}" data-target="${escapeHtml(resolved.id)}">${escapeHtml(label)}</a>`;
  };

  let html = md.renderer.render(tokens, md.options, env);

  if (options.isTimelineLayout && !options.collectOnly) {
    html = wrapTimelineEntries(html);
  }

  // Render footnotes section if any were referenced
  if (!options.collectOnly && footnoteOrder.length > 0) {
    const items = footnoteOrder
      .map((id, i) => {
        const fnContent = footnotes.get(id) ?? "";
        const rendered = md.renderInline(fnContent);
        return `<li id="fn-${escapeHtml(id)}"><span class="fn-num">${i + 1}.</span> <span class="fn-body">${rendered}</span> <a class="fn-backref" href="#fnref-${escapeHtml(id)}" aria-label="返回正文">↩</a></li>`;
      })
      .join("\n");
    html += `\n<section class="footnotes-block" aria-label="脚注"><h3>脚注</h3><ol>${items}</ol></section>\n`;
  }

  return {
    html,
    toc,
    anchors,
    outboundLinks,
    hasInlineNotes,
    hasRuby: /<ruby(?=[\s>])/i.test(html),
    warnings,
  };
}
