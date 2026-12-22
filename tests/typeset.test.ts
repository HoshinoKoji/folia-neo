import { expect, test } from "bun:test";
import { parseHTML } from "linkedom";
import { readFileSync } from "node:fs";
import { defaultMacros } from "../src/config.ts";
import { renderMarkdown } from "../src/markdown.ts";

const { tokenize, solve, hyphenate, classifyMathBreak } = require("../src/theme/typeset.js");
const typesetScript = readFileSync(`${import.meta.dir}/../src/theme/typeset.js`, "utf8");
const measure = (s: string) => [...s].length;
const text = (s: string) => tokenize([{ text: s, em: 1 }], measure);

test("justification trades a greedy exact fit for a two-word final line", () => {
  // Greedy consumes six words and five spaces at width 11.
  const lines = solve(text("a a a a a a a"), 11, "justify");
  expect(lines).toHaveLength(2);
  expect(lines[0]).toMatchObject({ end: 5, width: 9, delta: 2 });
  expect(lines[1]).toMatchObject({ start: 5, width: 3, delta: 0 });
});

test("ragged balances widths without stretching or shrinking", () => {
  const lines = solve(text("aaaa bbbb cc ddd"), 12, "ragged");
  expect(lines.map(({ width }: { width: number }) => width)).toEqual([9, 6]);
  expect(lines.every(({ delta }: { delta: number }) => delta === 0)).toBe(true);
});

test("kinsoku survives narrow measures and emergency passes", () => {
  const boxes = text("天地（玄黄）宇宙，洪荒。「日月」星辰。");
  for (const mode of ["justify", "ragged"]) {
    for (const width of [2, 3, 4.5, 7]) {
      const lines = solve(boxes, width, mode);
      expect(lines.at(-1).end).toBe(boxes.length);
      for (const { start, end } of lines) {
        expect(boxes[start].kind).not.toBe("close");
        expect(boxes[end - 1].kind).not.toBe("open");
      }
    }
  }
});

test("adjacent punctuation compresses and can shrink further", () => {
  for (const pair of ["。”", "），", "：《", "（「"]) {
    const boxes = text(pair);
    expect(boxes[1].glue.width).toBeLessThan(0);
    expect(boxes[1].glue.shrink).toBeGreaterThan(0);
    expect(solve(boxes, 4, "ragged")[0].width).toBeCloseTo(1.75);
  }
});

test("optical ink overhang counts only on justified lines", () => {
  const boxes = text("甲乙，");
  expect(solve(boxes, 2.6)[0]).toMatchObject({ end: 3, width: 2.6, hang: 0.4 });
  expect(solve(boxes, 3, "ragged")[0]).toMatchObject({ width: 3, hang: 0 });
  expect(solve(text("abc academic"), 7.5)[0]).toMatchObject({ flag: true, width: 7.5, hang: 0.5 });
  expect(solve(text("abc academic"), 12)[0].flag).toBe(false);
});

test("punctuation glue uses local em widths, discards at breaks and never re-kerns halt", () => {
  for (const pair of ["——", "……"]) {
    expect(text(pair)[1]).toMatchObject({ penalty: Infinity, glue: { width: 0, stretch: 0, shrink: 0 } });
  }
  const boxes = tokenize([
    { text: "甲.", em: 20 }, { pause: 0.5, em: 20 },
    { text: "《", halt: true, em: 16 }, { text: "乙", em: 16 },
    { text: "》", halt: true, em: 16 }, { text: "、", halt: true, em: 16 },
    { pause: 0.25, em: 16 }, { text: "丙", em: 20 },
  ], (s: string) => s === "." ? 5 : 16);
  expect(boxes[2]).toMatchObject({ width: 8, glue: { type: "pause", width: 10 } });
  expect(boxes[3].penalty).toBe(Infinity);
  for (const i of [4, 5]) {
    expect(boxes[i]).toMatchObject({
      width: 8, hang: 4, penalty: Infinity, glue: { width: 0, stretch: 0, shrink: 0 },
    });
  }
  expect(boxes[6].glue).toMatchObject({ type: "pause", width: 4 });
  for (const mode of ["ragged", "justify"]) {
    const lines = solve(boxes, 40, mode);
    expect(lines.map((line: { start: number }) => line.start)).toEqual([0, 2, 6]);
    expect(lines[1].width).toBe(mode === "ragged" ? 40 : 36);
    expect(lines[2].width).toBe(16);
  }
});

test("hyphenation respects syllables, minimum fragments and protected tokens", () => {
  expect(hyphenate("Typography")).toEqual([5, 7]);
  expect(hyphenate("academic")).toEqual([3]);
  expect(hyphenate("internationalization")).toEqual([5, 7, 11, 13, 16]);
  expect(hyphenate("butterfly")).toContain(3);
  for (const s of ["tiny", "paper", "UNESCO", "OpenAI", "https://academic.org", "123456", "foo123bar"]) {
    expect(hyphenate(s)).toEqual([]);
    expect(text(s).some((box: { hyphen: boolean }) => box.hyphen)).toBe(false);
  }
});

test("mixed-script glue yields to explicit spaces; huge math stays indivisible", () => {
  expect(text("甲abc")[1].glue).toMatchObject({ type: "mixed", width: 0.2 });
  expect(text("甲 abc")[1].glue.type).toBe("word");
  expect(text("舒尔–外尔")[2].glue.type).not.toBe("mixed");
  const boxes = tokenize([
    { text: "甲乙", em: 1 }, { node: {}, em: 1, width: 1000 }, { text: "丙丁", em: 1 },
  ], measure);
  expect(boxes[2].glue.type).toBe("mixed");
  for (const mode of ["justify", "ragged"]) {
    const lines = solve(boxes, 2, mode);
    expect(lines).toHaveLength(3);
    expect(lines[1]).toMatchObject({ start: 2, end: 3, width: 1000 });
    expect(lines[2].end).toBe(5);
  }
});

test("ASCII hyphens joining math and CJK do not inject mixed-script glue or break before hyphen", () => {
  const boxes = tokenize([
    { text: "与 ", em: 1 },
    { node: {}, em: 1, width: 1 },
    { text: "-数乘", em: 1 },
  ], measure);
  const hyphenBox = boxes.find((b: { text: string }) => b.text === "-");
  const hanAfterHyphen = boxes[boxes.indexOf(hyphenBox) + 1];
  expect(hyphenBox.penalty).toBe(Infinity);
  expect(hyphenBox.glue.width).toBe(0);
  expect(hanAfterHyphen.glue.type).not.toBe("mixed");
  expect(hanAfterHyphen.glue.width).toBe(0);
});

test("typesetter breaks multi-base inline KaTeX at TeX-ranked boundaries and restores cleanly", () => {
  const rendered = renderMarkdown(
    "商阿贝尔群 $M/D$ 配备数乘 $r(m + D) := rm + D$ 后自然构成 $R$-模。",
    {
      filePath: "katex-break.md",
      pageSlug: "katex-break",
      pageUrl: "/katex-break/",
      pageTitle: "KaTeX Break",
      macros: defaultMacros,
      anchorIndex: new Map(),
      cacheDir: "/tmp",
      publicDir: "/tmp",
      collectOnly: false,
    },
  );
  const { document } = parseHTML(`<html><body><div class="prose">${rendered.html}</div></body></html>`);
  const p = document.querySelector("p")!;
  const originalHtml = p.innerHTML;
  const formula = p.querySelector('.math-inline[data-tex="r(m + D) := rm + D"]')!;
  const bases = [...formula.querySelectorAll(".katex-html > .base")];
  expect(bases.length).toBe(4);

  // Verify penalty ordering: inside-paren `+` > top-level `+` > top-level `:=`
  expect(classifyMathBreak(bases[0], 1, 16, 46, 42)).toBeGreaterThan(
    classifyMathBreak(bases[1], 0, 16, 46, 44),
  );
  expect(classifyMathBreak(bases[2], 0, 16, 44, 44)).toBeGreaterThan(
    classifyMathBreak(bases[1], 0, 16, 46, 44),
  );

  // Assign deterministic layout widths matching the 16.5px desktop measure where
  // the unbroken formula cannot fit on Line 1, but `r(m + D) :=` fits cleanly.
  const em = 16.5;
  p.getBoundingClientRect = () => ({ width: 292 } as DOMRect);
  (p.querySelector('.math-inline[data-tex="M/D"]') as HTMLElement).getBoundingClientRect = () =>
    ({ width: 40 } as DOMRect);
  (p.querySelector('.math-inline[data-tex="R"]') as HTMLElement).getBoundingClientRect = () =>
    ({ width: 13 } as DOMRect);
  // Override the 4 `.base` widths of `r(m + D) := rm + D` explicitly
  const widths = [46, 42, 44, 16];
  bases.forEach((b, idx) => {
    (b as HTMLElement).getBoundingClientRect = () => ({ width: widths[idx] } as DOMRect);
  });

  const load = new Function("document", "getComputedStyle", "window", "module", `${typesetScript};return window.FoliaTypeset`);
  const css = { paddingLeft: "0", paddingRight: "0", borderLeftWidth: "0", borderRightWidth: "0", fontSize: `${em}px` };
  const api = load(document, () => css, {}, undefined);
  const create = document.createElement.bind(document);
  document.createElement = ((tag: string) =>
    tag === "canvas"
      ? {
          getContext: () => ({
            measureText: (s: string) => ({
              width: [...s].reduce((acc, ch) => acc + (/[\u4e00-\u9fff]/.test(ch) ? em : ch === " " ? 4.2 : 6), 0),
            }),
          }),
        }
      : create(tag)) as typeof document.createElement;

  document.documentElement.dataset.typeset = "justify";
  api.refresh();

  const lines = [...p.querySelectorAll(".folia-ts-line")];
  expect(lines.length).toBeGreaterThanOrEqual(2);
  // Line 1 breaks right after `:=`, NOT inside `(m + D)` and NOT leaving the whole formula on Line 2
  const line1Math = lines[0].querySelector('.math-inline[data-tex="r(m + D) := rm + D"]');
  const line2Math = lines[1].querySelector('.math-inline[data-tex="r(m + D) := rm + D"]');
  expect(line1Math).not.toBeNull();
  expect(line2Math).not.toBeNull();
  expect(line1Math!.querySelectorAll(".base")).toHaveLength(2);
  expect(line2Math!.querySelectorAll(".base")).toHaveLength(2);
  // MathML stays single-instance on the first fragment; data-tex is preserved on both halves
  expect(line1Math!.querySelectorAll(".katex-mathml")).toHaveLength(1);
  expect(line2Math!.querySelectorAll(".katex-mathml")).toHaveLength(0);
  expect(p.querySelectorAll('.math-inline[data-tex="r(m + D) := rm + D"] .katex-mathml')).toHaveLength(1);

  // Turning typeset off restores the exact original DOM losslessly
  document.documentElement.dataset.typeset = "off";
  api.refresh();
  expect(p.innerHTML).toBe(originalHtml);
});
