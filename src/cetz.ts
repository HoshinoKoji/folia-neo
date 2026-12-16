import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

export interface DiagramMeta {
  lang: "cetz" | "typst";
  caption?: string;
  id?: string;
  width?: string;
}

export interface DiagramRenderContext {
  cacheDir: string;
  publicDir: string;
  filePath: string;
}

let typstAvailableCache: boolean | null = null;

export function isTypstAvailable(): boolean {
  if (typstAvailableCache !== null) return typstAvailableCache;
  try {
    const res = Bun.spawnSync(["typst", "--version"], {
      stdout: "pipe",
      stderr: "pipe",
    });
    typstAvailableCache = res.exitCode === 0;
  } catch {
    typstAvailableCache = false;
  }
  return typstAvailableCache;
}

/**
 * Parse info string such as:
 *   cetz id="hypernet" caption="超网络架构示意图"
 */
export function parseDiagramInfo(info: string): DiagramMeta | null {
  const trimmed = info.trim();
  const match = /^(cetz|typst)(?:\s+(.*))?$/i.exec(trimmed);
  if (!match) return null;

  const lang = match[1].toLowerCase() as "cetz" | "typst";
  const rest = match[2] ?? "";
  const attrs: Record<string, string> = {};
  const attrRe = /(\w+)\s*=\s*(?:"([^"]*)"|'([^']*)'|(\S+))/g;
  let m: RegExpExecArray | null;
  while ((m = attrRe.exec(rest)) !== null) {
    attrs[m[1]] = m[2] ?? m[3] ?? m[4] ?? "";
  }

  return {
    lang,
    caption: attrs.caption,
    id: attrs.id,
    width: attrs.width,
  };
}

function buildTypstDocument(lang: "cetz" | "typst", source: string): string {
  const preamble = [
    '#set page(width: auto, height: auto, margin: 10pt, fill: none)',
    '#set text(font: ("EB Garamond", "Source Han Serif SC", "Noto Serif CJK SC", "DejaVu Serif"), size: 10.5pt, fill: rgb("#2c3440"))',
  ];

  if (lang === "cetz") {
    const trimmed = source.trim();
    const alreadyImportsCetz = trimmed.includes("@preview/cetz");
    if (alreadyImportsCetz) {
      return [...preamble, trimmed].join("\n");
    }
    return [
      ...preamble,
      '#import "@preview/cetz:0.4.2"',
      "#cetz.canvas({",
      "  import cetz.draw: *",
      trimmed
        .split("\n")
        .map((line) => `  ${line}`)
        .join("\n"),
      "})",
    ].join("\n");
  }

  return [...preamble, source].join("\n");
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function normalizeInlineSvg(svg: string): string {
  return svg
    .replace(/<\?xml[\s\S]*?\?>\s*/i, "")
    .replace(/<!DOCTYPE[\s\S]*?>\s*/i, "")
    .replace(/<svg\b([^>]*)>/i, (_m, attrs: string) => {
      const cleaned = attrs.replace(/\sclass="[^"]*"/g, "");
      return `<svg class="diagram-svg"${cleaned}>`;
    });
}

export function renderDiagramBlock(
  meta: DiagramMeta,
  source: string,
  ctx: DiagramRenderContext,
): string {
  const fullTypst = buildTypstDocument(meta.lang, source);
  const hash = createHash("sha256").update(fullTypst).digest("hex").slice(0, 16);
  const svgCacheDir = resolve(ctx.cacheDir, "svg");
  mkdirSync(svgCacheDir, { recursive: true });

  const cachedSvgPath = join(svgCacheDir, `${hash}.svg`);
  const fallbackSvgPath = meta.id
    ? resolve(ctx.publicDir, "diagrams", `${meta.id}.svg`)
    : null;

  let svgContent: string | null = null;

  if (existsSync(cachedSvgPath)) {
    svgContent = readFileSync(cachedSvgPath, "utf8");
  } else if (isTypstAvailable()) {
    const tmpTypPath = join(svgCacheDir, `${hash}.typ`);
    writeFileSync(tmpTypPath, fullTypst, "utf8");
    const res = Bun.spawnSync(
      ["typst", "compile", "--format", "svg", tmpTypPath, cachedSvgPath],
      { stdout: "pipe", stderr: "pipe" },
    );
    if (res.exitCode === 0 && existsSync(cachedSvgPath)) {
      svgContent = readFileSync(cachedSvgPath, "utf8");
    } else {
      const stderr = new TextDecoder().decode(res.stderr).trim();
      console.warn(`[diagram] Typst compile failed in ${ctx.filePath}:\n${stderr}`);
    }
  }

  if (!svgContent && fallbackSvgPath && existsSync(fallbackSvgPath)) {
    svgContent = readFileSync(fallbackSvgPath, "utf8");
  }

  const captionHtml = meta.caption
    ? `<figcaption class="diagram-caption">${escapeHtml(meta.caption)}</figcaption>`
    : "";
  const idAttr = meta.id ? ` id="fig-${escapeHtml(meta.id)}"` : "";
  const widthStyle = meta.width ? ` style="max-width:${escapeHtml(meta.width)}"` : "";

  if (svgContent) {
    return `<figure class="diagram-frame"${idAttr}${widthStyle}><div class="diagram-canvas">${normalizeInlineSvg(svgContent)}</div>${captionHtml}</figure>`;
  }

  return [
    `<figure class="diagram-frame diagram-placeholder"${idAttr}>`,
    `<div class="diagram-placeholder-head">`,
    `<span class="diagram-badge">${meta.lang.toUpperCase()} 矢量图</span>`,
    `<span class="diagram-hint">安装 Typst CLI（或推送至 CI）后将自动编译为矢量 SVG</span>`,
    `</div>`,
    `<details class="diagram-source"><summary>查看 ${meta.lang} 源码</summary><pre><code>${escapeHtml(source.trim())}</code></pre></details>`,
    captionHtml,
    `</figure>`,
  ].join("");
}
