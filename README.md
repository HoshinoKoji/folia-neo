<p align="center">
  <img src="./assets/mascot-default.webp" alt="Folia Neo Mascot" width="160" />
</p>

<h1 align="center">Folia Neo</h1>

<p align="center">
  <em>Lightweight Bun-powered fluid static notes engine for mathematical writing, research timelines, and multilingual prose.</em>
</p>

## Highlights

- **Fluid responsive typography & Runtime Template Studio**: three built-in light/dark palettes (`pastel`, `classic`, `parchment`), live surface presets (`editorial` / `boxed` / `paper`), serif/sans font, reading scale, and math-title styles (`plain` / `dot` / `paren`), plus a built-in **Template Studio** modal with `zh`/`en`/`la` math locales, custom math/callout header, timeline date & QED templates, 4 one-click style presets, JSON / `site.config.ts` export/import, upright CJK Kaiti italics (`font-synthesis-style: none` + optional LXGW WenKai subsetting), and anti-FOUC restoration before first paint.
- **Three-tier reusable KaTeX macros**: global `macros.ts` → directory `_macros.yaml` → per-page YAML frontmatter `macros`, pre-rendered at build time with self-hosted KaTeX fonts and click-to-copy LaTeX source.
- **Numbered academic math environments**: built-in `theorem`, `lemma`, `proposition`, `corollary`, `definition`, `remark`, `example`, and `proof` containers with automatic per-page numbering, optional `collapsed` folding, and `#id` cross-references.
- **Extensible callouts & fenced widgets**:
  - Built-in callouts (`note`, `tip`, `warn`, `quote`, `claude`, `deepseek`, `gemini`, `gpt`) with `left` / `top` accent border modes (automatic `top` inside timelines) and `collapsed` toggles, plus user-extensible `callouts` in `site.config.ts`.
  - Inline timelines (`:::: timeline` + `::: item`), multi-column / bilingual `:::: parallel`, collapsible `::: details`, classical inline annotations `〈…〉`, GFM task lists (`- [x]` / `- [ ]`), and responsive horizontally scrollable table wrappers.
  - Framed embedded ` ```cetz ` / ` ```typst ` SVG diagrams with SHA-256 caching.
- **WikiLinks, hover previews & backlinks**: cross-page `[[wikilinks]]` with build-time validation, automatic backlink panels, and instant hover preview cards backed by `link-previews.json`.
- **Navigation, timelines & reading UX**:
  - Collapsible sidebar sections via `_section.yaml` (`collapsed: true`), mobile collapsible TOC, and flexible `card` / `bleed` hero banners (image or gradient).
  - Full-page `layout: timeline` chronological logs with chronological sort toggle and month quick-jump dropdown.
  - Zero-backend keyboard-navigable search (`/` or `⌘K`) with match highlights and direct heading jumps, one-click code copy buttons, and an interactive image/diagram lightbox.
- **Self-hosted subset fonts & customizable mascot**: optional `fonttools` pipeline (content-hashed cache) to subset Source Han Serif SC, EB Garamond, and LXGW WenKai (upright Chinese italics) to exact-charset WOFF2 files, plus a pastel chibi catgirl sticker & favicon overridable (or removable) via `site.config.ts`.
- **End-to-end encrypted notes (pure-JS vault)**: mark individual pages (`encrypted: true`) or whole folders (`_section.yaml` `encrypted: true`) to seal Markdown sources in Git (`<!-- FOLIA-ENCRYPTED:v1 ... -->`) and decrypt/re-encrypt built HTML payloads with pure-JS XChaCha20-Poly1305 + scrypt (~11 KB gzipped, no `crypto.subtle` / HTTPS requirement on local LAN previews). Encrypted pages keep their navigation title with a 🔒 badge (or hide completely via `hidden: true`), stay excluded from search indexes, hover previews, home excerpts, and public backlinks, and unlock seamlessly per browser session with one-click re-lock.

## Using as a Git Submodule

In your own notes repository:

```bash
git submodule add <your-folia-neo-repo-url> engine
bun install --cwd engine
```

Add scripts to your notes repo's `package.json`:

```json
{
  "scripts": {
    "dev": "bun run engine/src/dev.ts --root .",
    "check": "bun run engine/src/build.ts --root . --check",
    "build": "bun run engine/src/build.ts --root .",
    "encrypt": "bun run engine/src/vault-cli.ts encrypt --root .",
    "decrypt": "bun run engine/src/vault-cli.ts decrypt --root .",
    "vault:status": "bun run engine/src/vault-cli.ts status --root ."
  }
}
```

Override defaults cleanly in your notes repo's `site.config.ts` and `macros.ts`:

```ts
export default {
  title: "My Research Notes",
  defaultTheme: "pastel",
  appearance: {
    surface: "editorial", // "editorial" | "boxed" | "paper"
    font: "serif",        // "serif" | "sans"
    scale: "normal",      // "compact" | "normal" | "relaxed"
    mathTitle: "plain",   // "plain" | "dot" | "paren"
    templates: {
      mathLocale: "zh",   // "zh" | "en" | "la"
      mathLabel: "{label} {num}",
      mathTitle: "",
      calloutHeader: "{label} · {title}",
      qedSymbol: "□",
      dateFormat: "iso",  // "iso" | "zh" | "dot" | "en"
    },
  },
  callouts: {
    insight: {
      label: "Insight",
      color: "#8c6bb1",
      darkColor: "#b698df",
    },
  },
  mascot: {
    image: "/assets/my-sticker.webp",
    label: "Crafted with Folia Neo",
    quotes: ["Hello from my notes!"],
  },
};
```

## Ruby & lyrics

Write `{今日|きょう}`, `{一期一会|いち|ご|いち|え}` or `{汉｜hàn}`. Kana readings
select Japanese glyphs automatically. The **注音** toolbar button remembers
whether to hide readings; each song also has its own button.

```markdown
::: lyrics [栞 · MyGO!!!!!] #shiori compact
{今日|きょう}の空
海の色
> 今天的天空，海的颜色

次の節
:::

::: ja [手紙] editorial
日本語の文章。
:::
```

Lyrics (`lyric` / `song`) preserve line breaks; blank lines start stanzas.
Use `ja` (default), `zh` or `en` for the language. Both containers accept
`collapsed`; `ja` also supports `plain`, `tinted`, `boxed` and `editorial`.
Set `lang: ja` in frontmatter for a whole page. For self-hosted subsets, point
`fonts.jpSerifDir` or `FONT_JP_SERIF_DIR` at Source Han Serif JP (OTF) or
Noto Serif JP (OTF/TTF) Regular and Bold files.

## Local Demo & Development

```bash
bun install
bun run dev        # preview demo/ at http://localhost:4321
bun run typecheck  # run TypeScript type checks
bun test           # run unit and integration tests
bun run check      # verify demo Markdown, KaTeX macros, and wikilinks
bun run build      # build demo/_site/
```

## License

MIT
