import { afterEach, expect, test } from "bun:test";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";
import { parseHTML } from "linkedom";
import { buildSite, collectJapaneseCorpus, ENGINE_ROOT } from "../src/build.ts";
import { defaultSiteConfig } from "../src/config.ts";
import { decryptString, pageAad } from "../src/crypto.ts";
import { buildSubsetFonts } from "../src/fonts.ts";
import { renderMarkdown } from "../src/markdown.ts";
import type { EncryptedPagePayload } from "../src/types.ts";

const render = (text: string) => renderMarkdown(text, {
  filePath: "song.md", pageSlug: "song", pageTitle: "Song", pageUrl: "/song/",
  anchorIndex: new Map(), macros: {}, cacheDir: ".", publicDir: ".",
});
const read = (path: string) => readFileSync(path, "utf8");
const dirs: string[] = [];
function fixture() {
  const root = mkdtempSync(join(ENGINE_ROOT, ".ruby-test-"));
  dirs.push(root);
  return root;
}
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

test("ruby pairs Unicode characters, escapes both fields and chooses language by reading", () => {
  const { html, hasRuby } = render("A{今日|きょう}{汉｜hàn}{一期一会|いち｜ご|いち|え}{𠮷野|ヨシ|ノ}{<&|<img>&}{三|さ|ん}");
  expect(hasRuby).toBe(true);
  expect(html).toContain('<ruby class="folia-ruby" lang="ja">今日<rp>(</rp><rt>きょう</rt><rp>)</rp></ruby>');
  expect(html).toContain('<ruby class="folia-ruby">汉<rp>(</rp><rt>hàn</rt><rp>)</rp></ruby>');
  expect(html).toContain("&lt;&amp;<rp>(</rp><rt>&lt;img&gt;&amp;</rt>");
  const rubies = parseHTML(html).document.querySelectorAll("ruby");
  expect(rubies[2].textContent).toBe("一(いち)期(ご)一(いち)会(え)");
  expect(rubies[3].textContent).toBe("𠮷(ヨシ)野(ノ)");
  expect(rubies[5].textContent).toBe("三(さん)");
  expect(render("<ruby>空<rt>そら</rt></ruby>").hasRuby).toBe(true);
});

test("anchors, incomplete syntax, code and math stay outside ruby parsing", () => {
  for (const input of [
    "## title {#anchor-id}", "{|a} {a|} { |b} {ab|a||b} {a|b", "{a|\nb}",
    "`{a|b}`", "```\n{a|b}\n```", "${x|y}$", "$ {x|y} $", "$$ {x|y} $$",
    "before $$ {x|y} $$ after", "$$\n{x|y}\n$$",
  ]) expect(render(input).hasRuby).toBe(false);
});

test("lyric stanzas, translation, scoped line breaks, clean anchors and Japanese prose", () => {
  const result = render(`## {空|そら} {#sky}

::: lyrics [栞 · MyGO!!!!!] collapsed compact #song
{青空|あお|ぞら}
風
> 译文

雲
:::

::: ja [物語] collapsed boxed
月
星
:::

outside
line`);
  const { document } = parseHTML(result.html);
  const song = document.querySelector("details.widget-lyrics.compact#song")!;
  expect(song.getAttribute("lang")).toBe("ja");
  expect(song.querySelector("summary span")?.textContent).toBe("栞 · MyGO!!!!!");
  expect(song.querySelector("button[data-lyrics-ruby-toggle]")?.getAttribute("aria-pressed")).toBe("false");
  expect(song.querySelectorAll(":scope > p")).toHaveLength(2);
  expect(song.innerHTML).toContain("<br>\n風");
  expect(song.querySelector("blockquote p")?.textContent).toBe("译文");
  expect(document.querySelector('details.widget-ja.widget-card-style-boxed[lang="ja"] summary')?.textContent).toBe("物語");
  expect(document.querySelectorAll("br")).toHaveLength(1);
  expect(result.toc[0].text).toBe("空");
  expect(result.anchors.find(a => a.id === "song")?.excerpt).toBe("青空 風 译文 雲");
  expect(result.anchors.find(a => a.id === "sky")?.excerpt).not.toContain("あお");
  for (const [name, lang] of [["song", "en"], ["lyric", "zh"], ["lyrics", "ja"]]) {
    expect(render(`::: ${name} ${lang}\na\nb\n:::`).html).toContain(`<section class="widget-lyrics" lang="${lang}">`);
  }
});

test("layout, search and sealed payload carry the correct ruby state", async () => {
  const root = fixture();
  mkdirSync(join(root, "content"));
  writeFileSync(join(root, "content/index.md"), "---\ntitle: Home\n---\nNo readings");
  writeFileSync(join(root, "content/sky.md"), "---\ntitle: Sky\nlang: ja\n---\n{天空|てんくう}");
  writeFileSync(join(root, "content/secret.md"), "---\ntitle: Hidden\nencrypted: true\n---\n::: song\n{秘密|ひみつ}\n:::");
  const passphrase = "test-ruby";
  const { outDir } = await buildSite({
    rootDir: root, skipFonts: true, passphrase, scryptParams: { N: 1024, r: 8, p: 1 },
  });
  expect(read(join(outDir, "index.html"))).not.toContain('id="ruby-toggle"');
  const sky = parseHTML(read(join(outDir, "sky/index.html"))).document;
  expect(sky.querySelector("#ruby-toggle:not([hidden])")?.textContent).toBe("注音");
  expect(sky.querySelector(".prose")?.getAttribute("lang")).toBe("ja");
  const search = read(join(outDir, "search-index.json"));
  expect(search).toContain("天空");
  expect(search).not.toContain("てんくう");
  const locked = parseHTML(read(join(outDir, "secret/index.html"))).document;
  expect(locked.querySelector("#ruby-toggle[hidden]")).toBeTruthy();
  const envelope = JSON.parse(locked.querySelector("#folia-vault-payload")!.textContent!);
  const payload: EncryptedPagePayload = JSON.parse(decryptString(envelope, passphrase, pageAad("secret")));
  expect(payload.hasRuby).toBe(true);
  expect(payload.html).toContain("data-lyrics-ruby-toggle");

  // Load the client before injecting the decrypted cards, as on a locked page.
  const { document, window } = parseHTML('<html><body><button id="ruby-toggle"></button><main></main></body></html>');
  const prefs = new Map([["folia-ruby-hidden", "true"]]);
  vm.runInNewContext(read(join(outDir, "assets/client.js")), {
    document, window: { matchMedia: () => ({ matches: false }), addEventListener() {} },
    HTMLInputElement: window.HTMLInputElement, HTMLSelectElement: window.HTMLSelectElement,
    HTMLTextAreaElement: window.HTMLTextAreaElement, Element: window.Element,
    HTMLButtonElement: window.HTMLButtonElement, HTMLImageElement: window.HTMLImageElement,
    HTMLElement: window.HTMLElement, SVGElement: window.SVGElement,
    localStorage: { getItem: (key: string) => prefs.get(key) ?? null,
      setItem: (key: string, value: string) => prefs.set(key, value) },
  });
  expect(document.body.classList.contains("ruby-hidden")).toBe(true);
  document.getElementById("ruby-toggle")!.click();
  expect(prefs.get("folia-ruby-hidden")).toBe("false");
  document.querySelector("main")!.innerHTML = payload.html.repeat(2);
  const button = document.querySelector<HTMLButtonElement>("[data-lyrics-ruby-toggle]")!;
  button.click();
  expect(button.getAttribute("aria-pressed")).toBe("true");
  expect(document.querySelectorAll(".widget-lyrics.ruby-hidden")).toHaveLength(1);
  expect(document.body.classList.contains("ruby-hidden")).toBe(false);
});

test("typesetter measures the intact ruby atom and leaves readings and lyrics untouched", () => {
  const { document } = parseHTML(`<html data-typeset="ragged" data-punctuation="halfwidth"><body>
    <div class="prose"><p>前，<ruby>空。<rt>そら！</rt></ruby>後</p>
    <section class="widget-lyrics"><p>雨，雲。</p></section><rt>音！</rt><rp>（</rp></div></body></html>`);
  const ruby = document.querySelector("ruby")!;
  const original = ruby.innerHTML;
  const create = document.createElement.bind(document);
  Object.assign(document, {
    createElement: (tag: string) => tag === "canvas"
      ? { getContext: () => ({ measureText: () => ({ width: 12 }) }) } : create(tag),
  });
  for (const el of document.querySelectorAll("p,ruby")) {
    Object.assign(el, { getBoundingClientRect: () => ({ width: el === ruby ? 32 : 160 }) });
  }
  const window = {} as { FoliaTypeset: { refresh(): void } };
  vm.runInNewContext(read(join(ENGINE_ROOT, "src/theme/typeset.js")), {
    window, document, performance, getComputedStyle: () => ({
      fontSize: "16px", paddingLeft: "0", paddingRight: "0", borderLeftWidth: "0", borderRightWidth: "0",
    }),
  });
  window.FoliaTypeset.refresh();
  expect(document.querySelector(".folia-ts-line ruby")).toBe(ruby);
  expect(ruby.innerHTML).toBe(original);
  expect(document.querySelector(".widget-lyrics p")?.innerHTML).toBe("雨，雲。");
  expect(document.querySelector("rt .folia-punct,rp .folia-punct")).toBeNull();
});

test("JP corpus follows language boundaries and adds kana only for Japanese content", () => {
  const page = (text: string, lang?: string) => ({ html: render(text).html, frontmatter: { title: "題", lang } });
  const other = page("::: lyrics zh\n简\n:::\n\n::: song en\nEnglish\n:::\n\n{汉|hàn}");
  expect(collectJapaneseCorpus([other])).toBe("");
  const corpus = collectJapaneseCorpus([
    other, page("鳥", "ja"), page("::: lyric [栞]\n歌\n:::\n\n::: ja\n桜\n:::"),
    page(`{翼|つばさ} <ruby lang='ja'>狐<rt>きつね</rt></ruby>`),
  ]);
  for (const char of "題鳥栞歌桜翼狐あんアヴー・々「」『』！？…") expect(corpus).toContain(char);
  expect(corpus).not.toMatch(/[简汉E]/);
});

// Exercise the real CLI with small local TTF fixtures when the optional toolchain is installed.
const python = ["uv", "run", "--offline", "--no-project", "--with", "fonttools", "--with", "brotli", "python"];
const haveFonts = Bun.which("uv") && Bun.spawnSync([...python, "-c", "import fontTools, brotli"]).success;
test.skipIf(!haveFonts)("JP CLI empty/omitted charset, weights and independent subset cache", () => {
  const dir = fixture();
  mkdirSync(join(dir, "assets"));
  for (const style of ["Regular", "Bold"]) {
    copyFileSync(join(ENGINE_ROOT, `node_modules/katex/dist/fonts/KaTeX_Main-${style}.ttf`),
      join(dir, `NotoSerifJP-${style}.ttf`));
  }
  const site = { ...defaultSiteConfig, fonts: {
    jpSerifDir: dir, zhSerifSource: dir, enSerifDir: dir, zhKaiDir: dir,
  } };
  for (const text of ["AA", "BB"]) {
    expect(buildSubsetFonts(ENGINE_ROOT, site, dir, dir, "C", text)).toBe(true);
    expect(read(join(dir, "jp-charset.txt"))).toBe(text[0]);
    const css = read(join(dir, "assets/fonts.css"));
    expect(css).toContain('font-family: "Folia Jp Serif"');
    expect(css).toContain("source-han-serif-jp-regular.woff2");
    expect(css).toContain("source-han-serif-jp-bold.woff2");
    const inspect = Bun.spawnSync([...python, "-c",
      "from fontTools.ttLib import TTFont; import sys; print(''.join(map(chr, TTFont(sys.argv[1]).getBestCmap())))",
      join(dir, "fonts/source-han-serif-jp-regular.woff2")]);
    expect(inspect.stdout.toString().trim()).toBe(text[0]);
  }
  const args = [...python, join(ENGINE_ROOT, "scripts/subset-fonts.py"), "--jp-dir", dir,
    "--text-file", join(dir, "charset.txt"), "--out-dir", dir, "--css-out", join(dir, "cli.css")];
  writeFileSync(join(dir, "empty"), "");
  expect(Bun.spawnSync([...args, "--jp-text-file", join(dir, "empty")]).exitCode).toBe(2);
  expect(Bun.spawnSync(args).success).toBe(true);
}, 20000);
