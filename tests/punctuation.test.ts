import { expect, test } from "bun:test";
import { parseHTML } from "linkedom";
import { readFileSync } from "node:fs";

const { applyPunctuation, tokenize, solve } = require("../src/theme/typeset.js");
const documentFor = (html: string) => parseHTML(`<html><body>${html}</body></html>`).document;
const script = (name: string) => readFileSync(`${import.meta.dir}/../src/theme/${name}.js`, "utf8");

test("fullwidth marks convert across inline runs without duplicating whitespace or crossing blocks", () => {
  const cases = [
    ["甲，乙。丙？丁！戊：己；庚（辛）壬", "甲, 乙. 丙? 丁! 戊: 己; 庚 （辛） 壬"],
    ["、 《》〈〉「」『』【】“”‘’——……", "、 《》 〈〉 「」 『』 【】 “” ‘’——……"],
    ["（A）2，B。3： （甲）\t乙，\n丙！", "（A） 2, B. 3: （甲）\t乙,\n丙!"],
    ["“（甲）。”「乙？！」丙：《书》；（注）", "“（甲）.” 「乙?!」 丙: 《书》; （注）"],
    ["甲［乙｛丙｝］丁～戊", "甲 ［乙 ｛丙｝］ 丁~戊"],
    ["甲《乙》：丙“丁”。戊（己），庚", "甲 《乙》: 丙 “丁”. 戊 （己）, 庚"],
    ["甲，<em>《乙》</em>「<strong>丙</strong>」<a>丁</a>", "甲, 《乙》 「丙」 丁"],
    ["a,b.1 (x)（（甲）），  乙", "a,b.1 (x)（（甲））,  乙"],
    ["甲，<br>乙。<em> </em>丙（丁）", "甲,乙. 丙 （丁）"],
    ["<p>甲，</p><p>（乙）</p><p>丙</p>", "甲,（乙）丙"],
    ...[...")）”’》」』】〉、]"].map(c => [`甲，${c}`, `甲,${c}`]),
  ];
  for (const [source, expected] of cases) {
    const root = documentFor(source).body;
    const original = root.innerHTML;
    const first = root.firstChild;
    let converted;
    for (const style of ["halfwidth", "halfwidth", "fullwidth", "fullwidth", "halfwidth", "fullwidth"]) {
      applyPunctuation(root, style);
      if (style === "halfwidth") {
        expect(root.textContent).toBe(expected);
        converted ??= root.innerHTML;
        expect(root.innerHTML).toBe(converted);
      } else {
        expect(root.innerHTML).toBe(original);
        expect(root.firstChild).toBe(first);
      }
    }
  }
});

test("maps non-bracket fullwidth ASCII symbols to .folia-half and keeps brackets on .folia-halt", () => {
  const ascii = [...`!"#$%&'()*+,-./:;<=>?@[\\]^_\`{|}~`];
  const source = ascii.map(c => String.fromCharCode(c.charCodeAt(0) + 0xfee0)).join(" ");
  const expected = ascii
    .map(c => ("()[]{}".includes(c) ? String.fromCharCode(c.charCodeAt(0) + 0xfee0) : c))
    .join(" ");
  const root = documentFor(`${source} Ａｚ０９。`).body;
  applyPunctuation(root, "halfwidth");
  expect(root.textContent).toBe(`${expected} Ａｚ０９.`);
  expect([...root.querySelectorAll(".folia-halt")].map(el => el.textContent).join("")).toBe("（）［］｛｝");
  expect(root.querySelectorAll(".folia-half")).toHaveLength(ascii.length - 6 + 1);
  expect(root.querySelector(".folia-pause")).toBeNull();
});

test("CJK brackets and enumeration use halt, with distinct clause and sentence pauses", () => {
  const native = "、（）［］｛｝《》〈〉「」『』【】〔〕“”‘’";
  const root = documentFor(`甲，乙。丙？丁！戊：己；庚、辛（壬）［癸］｛子｝《丑》寅〈〉「」『』【】〔〕“”‘’——……`).body;
  applyPunctuation(root, "halfwidth");
  expect([...root.querySelectorAll(".folia-halt")].map(el => el.textContent).join("")).toBe(native);
  expect([...root.querySelectorAll(".folia-half")].map(el => el.textContent).join("")).toBe(",.?!:;");
  expect(root.textContent!.endsWith("‘’——……")).toBe(true);
  const gaps = [...root.querySelectorAll<HTMLElement>(".folia-pause")];
  expect(gaps.map(el => el.style.getPropertyValue("--pause"))).toEqual([
    "0.25em", "0.5em", "0.5em", "0.5em", "0.25em", "0.25em", "0.25em",
    ...Array(12).fill("0.25em"),
  ]);
  expect(gaps.every(el => el.textContent === " ")).toBe(true);
});

test("spacing crosses nested inline boundaries and treats math as opaque", () => {
  const math = `<span data-tex="，"><span class="katex">式，。</span></span>`;
  const body = documentFor(`<strong>甲，</strong><em><a>乙</a></em>（${math}）${math}（注），${math}。${math}《例》${math}`).body;
  const original = body.innerHTML;
  const atom = body.querySelector(".katex");
  applyPunctuation(body, "halfwidth");
  expect(body.textContent).toBe("甲, 乙 （式，。） 式，。 （注）, 式，。. 式，。 《例》 式，。");
  applyPunctuation(body, "fullwidth");
  expect(body.innerHTML).toBe(original);
  expect(body.querySelector(".katex")).toBe(atom);
});

test("protected subtrees and UI controls are untouched", () => {
  const body = documentFor(`
    <code>，《例》。！？［］</code><pre>，。</pre><kbd>，。</kbd><samp>，。</samp>
    <span class="katex">，。</span><div class="katex-display">，。</div>
    <script>，。</script><style>，。</style><svg><text>，。</text></svg>
    <textarea>，。</textarea><input value="，。"><span data-tex>，。</span>
    <button>，。</button><div class="appearance-panel"><p>，。</p></div>
    <div class="timeline-toolbar">，。</div>`).body;
  const original = body.innerHTML;
  applyPunctuation(body, "halfwidth");
  expect(body.innerHTML).toBe(original);
});

test("narrow punctuation hangs without fullwidth compression or illegal breaks", () => {
  const boxes = tokenize([{ text: "甲, 乙. 丙? 丁! 戊: 己; (庚), 辛", em: 1 }], () => 1);
  for (const [i, box] of boxes.entries()) {
    if (box.kind === "close") {
      expect(box.penalty).toBe(Infinity);
      expect(box.hang).toBeGreaterThan(0);
      expect(box.glue.width).toBe(0);
    } else if (box.kind === "open") {
      expect(boxes[i + 1].penalty).toBe(Infinity);
    }
  }
  for (const mode of ["justify", "ragged"]) {
    for (const line of solve(boxes, 3, mode)) {
      expect(boxes[line.start].text).not.toMatch(/^[,.;:!?)]$/);
      expect(boxes[line.end - 1].text).not.toBe("(");
    }
  }
});

test("refresh restores live atoms before punctuation changes and line reconstruction", () => {
  const document = documentFor(`<aside>侧，栏</aside><header class="page-header">题，名</header>
    <div class="prose"><p>甲，<strong>乙<span data-tex>式。</span></strong>（丙）丁。《例》</p></div>
    <li class="toc-item"><a>章，节</a></li><div class="wikilink-popover">摘，要</div>`);
  const p = document.querySelector("p")!;
  const atom = p.querySelector("span")!;
  const original = document.body.innerHTML;
  const dataset = document.documentElement.dataset;
  // Run the shipped browser script with deterministic font and layout metrics.
  const load = new Function("document", "getComputedStyle", "window", "module", `${script("typeset")};return window.FoliaTypeset`);
  const css = { paddingLeft: "0", paddingRight: "0", borderLeftWidth: "0", borderRightWidth: "0", fontSize: "1px" };
  const api = load(document, () => css, {}, undefined);
  p.getBoundingClientRect = () => ({ width: 6 } as DOMRect);
  const create = document.createElement.bind(document);
  document.createElement = ((tag: string) => tag === "canvas"
    ? { getContext: () => ({ measureText: (s: string) => ({ width: s.length }) }) }
    : create(tag)) as typeof document.createElement;
  for (const typeset of ["justify", "ragged", "off"]) {
    dataset.typeset = typeset;
    for (const style of ["fullwidth", "halfwidth", "halfwidth", "fullwidth"]) {
      dataset.punctuation = style;
      api.refresh();
      const half = style === "halfwidth";
      expect(p.textContent).toBe(half ? "甲, 乙式。 （丙） 丁. 《例》" : "甲，乙式。（丙）丁。《例》");
      expect(p.querySelectorAll(".folia-halt")).toHaveLength(half ? 4 : 0);
      expect(p.querySelectorAll(".folia-half")).toHaveLength(half ? 2 : 0);
      expect(p.querySelector("[data-tex]")).toBe(atom);
      expect(!!p.querySelector(".folia-ts-line")).toBe(typeset !== "off");
      expect(document.querySelector("aside")!.textContent).toBe("侧，栏");
      expect(document.querySelector("header")!.textContent).toBe(half ? "题, 名" : "题，名");
      expect(document.querySelector("a")!.textContent).toBe(half ? "章, 节" : "章，节");
      expect(document.querySelector(".wikilink-popover")!.textContent).toBe(half ? "摘, 要" : "摘，要");
    }
  }
  expect(document.body.innerHTML).toBe(original);
});

test("appearance controls persist, export and reset punctuation even with typesetting off", async () => {
  const document = documentFor(`<header class="page-banner"><nav class="breadcrumbs">路，径</nav><h1>题，名</h1></header>
    <button data-punctuation-option="fullwidth"></button><button data-punctuation-option="halfwidth"></button>
    <button id="appearance-reset"></button><button id="template-copy-config"></button>
    <textarea id="template-import-input"></textarea><button id="template-import-apply"></button>`);
  const { HTMLInputElement, HTMLButtonElement, HTMLImageElement, Element, MutationObserver } = document.defaultView;
  const prefs = new Map([["folia-punctuation", "halfwidth"]]);
  let copied = "";
  const env = {
    document, HTMLInputElement, HTMLButtonElement, HTMLImageElement, Element, MutationObserver,
    HTMLTextAreaElement: document.defaultView.HTMLTextAreaElement,
    module: undefined, setTimeout: () => 0,
    window: { isSecureContext: true, matchMedia: () => ({ matches: false }), addEventListener() {} },
    navigator: { clipboard: { writeText: (text: string) => { copied = text; } } },
    localStorage: {
      getItem: (key: string) => prefs.get(key) ?? null,
      setItem: (key: string, value: string) => prefs.set(key, value),
      removeItem: (key: string) => prefs.delete(key),
    },
  };
  new Function(...Object.keys(env), `${script("typeset")}\n${script("client")}`)(...Object.values(env));
  const title = document.querySelector("h1")!;
  const full = document.querySelector<HTMLButtonElement>('[data-punctuation-option="fullwidth"]')!;
  expect(title.textContent).toBe("题, 名");
  expect(document.querySelector("nav")!.textContent).toBe("路，径");
  document.getElementById("template-copy-config")!.click();
  expect(copied).toContain('punctuation: "halfwidth"');
  full.click();
  await Promise.resolve();
  expect(full.getAttribute("aria-pressed")).toBe("true");
  expect(prefs.get("folia-punctuation")).toBe("fullwidth");
  expect(title.textContent).toBe("题，名");
  document.querySelector<HTMLButtonElement>('[data-punctuation-option="halfwidth"]')!.click();
  await Promise.resolve();
  expect(title.textContent).toBe("题, 名");
  document.getElementById("appearance-reset")!.click();
  await Promise.resolve();
  expect(prefs.has("folia-punctuation")).toBe(false);
  expect(title.textContent).toBe("题，名");
  const input = document.querySelector("textarea")!;
  input.value = '{"appearance":{"punctuation":"halfwidth"}}';
  document.getElementById("template-import-apply")!.click();
  await Promise.resolve();
  expect(prefs.get("folia-punctuation")).toBe("halfwidth");
  expect(title.textContent).toBe("题, 名");
});
