<p align="center">
  <img src="./assets/mascot-default.webp" alt="Folia Neo Mascot" width="160" />
</p>

<h1 align="center">Folia Neo</h1>

<p align="center">
  <em>Lightweight Bun-powered fluid static notes engine for mathematical writing, research timelines, and multilingual prose.</em>
</p>

## Highlights

- **Fluid responsive typography** with three built-in light/dark color palettes: default low-saturation pastel blue-pink (`pastel`), classic navy & cinnabar (`classic`), and warm `parchment`.
- **Three-tier reusable KaTeX macros**: global `macros.ts` → directory `_macros.yaml` → per-page YAML frontmatter `macros`, pre-rendered at build time with self-hosted KaTeX fonts.
- **Flexible layouts & banners**: standard documents, automatic `layout: timeline` chronological logs, plus `card` / `bleed` hero banners (image or gradient).
- **Extensible fenced widgets**:
  - Callout cards (`::: note`, `::: tip`, `::: warn`, `::: claude`, `::: deepseek`) with `left` / `top` accent border modes (automatic `top` inside timelines) and `collapsed` toggles.
  - Inline timelines (`:::: timeline` + `::: item`), multi-column / bilingual `:::: parallel`, collapsible `::: details`, and classical inline annotations `〈…〉`.
  - Cross-page `[[wikilinks]]` with build-time validation and automatic backlinks.
  - Framed embedded ` ```cetz ` / ` ```typst ` SVG diagrams with SHA-256 caching.
- **Self-hosted subset fonts**: optional `fonttools` pipeline to subset Source Han Serif SC and EB Garamond to exact-charset WOFF2 files.
- **Customizable sidebar mascot**: ships with an original pastel chibi catgirl sticker & favicon and supports full override (or disabling) via `site.config.ts`.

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
    "build": "bun run engine/src/build.ts --root ."
  }
}
```

Override defaults cleanly in your notes repo's `site.config.ts` and `macros.ts`:

```ts
export default {
  title: "My Research Notes",
  defaultTheme: "pastel",
  mascot: {
    image: "/assets/my-sticker.webp",
    label: "Crafted with Folia Neo",
    quotes: ["Hello from my notes!"],
  },
};
```

## Local Demo

```bash
bun install
bun run dev      # preview demo/ at http://localhost:4321
bun run check    # verify demo Markdown, KaTeX macros, and wikilinks
bun run build    # build demo/_site/
```

## License

MIT
