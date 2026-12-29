(() => {
  "use strict";

  const open = /^[（［｛【《「『“‘〈〔〖〘〚〝([{]$/u;
  const close = /^[，。、；：！？）］｝】》」』”’〉〕〗〙〛〞〟,.;:!?)\]}]$/u;
  // The four FFxx ranges omit fullwidth letters and numerals.
  const marks = /[！-／：-＠［-｀｛-～。、【】《》「」『』“”‘’〈〉〔〕〖〗〘〙〚〛〝〞〟・]/gu;
  // Keep fullwidth brackets as CJK `halt` glyphs (0.50em) so their vertical
  // center matches CJK ideographs instead of hanging low for Latin descenders.
  const haltBrackets = /[（）［］｛｝]/;
  const sentencePause = 0.5;
  const shortPause = 0.25;
  const sources = new WeakMap();
  const content = ".prose,.page-header,.page-banner,.timeline-entry,.toc-link,.toc-item > a,.wikilink-popover";
  const excluded = [
    "ruby,rt,rp,.widget-lyrics",
    "code,pre,kbd,samp,.katex,.katex-display,script,style,svg,textarea,input,[data-tex]",
    "button,select,label,[role=button],[role=dialog],[contenteditable]",
    ".appearance-panel,.timeline-toolbar,.home-grid,.subpages-panel,.breadcrumbs,.vault-gate",
  ].join(",");
  const block = "address,article,aside,blockquote,br,caption,dd,details,div,dl,dt,figcaption,figure,footer,h1,h2,h3,h4,h5,h6,header,hr,li,main,nav,ol,p,section,summary,table,td,th,tr,ul,.inline-note";
  const endsWord = /[\p{L}\p{N}\p{M}]$/u;
  const startsWord = /^[\p{L}\p{N}\p{M}]/u;
  function pause(doc, width) {
    const gap = doc.createElement("span");
    gap.className = "folia-pause";
    gap.style.setProperty("--pause", width);
    gap.textContent = " ";
    return gap;
  }

  function convertRun(runs, i) {
    const { node, text } = runs[i];
    const doc = node.ownerDocument;
    let wrapper, end = 0;
    for (const match of text.matchAll(marks)) {
      const mark = match[0], offset = match.index;
      const before = offset ? text.slice(0, offset) : runs[i - 1]?.text || "";
      const after = text.slice(offset + 1) || runs[i + 1]?.text || "";
      const glyph = mark === "。" ? "." :
        mark >= "！" && !haltBrackets.test(mark)
          ? String.fromCharCode(mark.charCodeAt(0) - 0xfee0)
          : mark;
      if (!wrapper) {
        wrapper = doc.createElement("span");
        wrapper.className = "folia-punct";
      }
      if (offset > end) wrapper.append(text.slice(end, offset));
      if (open.test(glyph) && endsWord.test(before)) wrapper.append(pause(doc, `${shortPause}em`));
      const span = doc.createElement("span");
      if (glyph === mark) {
        span.className = "folia-halt";
        if (/[“”‘’]/.test(mark)) span.classList.add("folia-quote");
      } else {
        span.className = "folia-half";
      }
      span.textContent = glyph;
      wrapper.append(span);
      if (close.test(glyph) && (startsWord.test(after) || open.test(after[0]))) {
        wrapper.append(pause(doc, `${/[.?!]/.test(glyph) ? sentencePause : shortPause}em`));
      }
      end = offset + 1;
    }
    if (wrapper) {
      if (end < text.length) wrapper.append(text.slice(end));
      sources.set(wrapper, node);
      node.replaceWith(wrapper);
    }
  }

  // Unwrap before scanning so neighbours always see source text, including
  // when a template replaces just one part of a previously converted header.
  function applyPunctuation(root, style = document.documentElement.dataset.punctuation) {
    if (root.closest(excluded)) return;
    for (const wrapper of root.querySelectorAll(".folia-punct")) {
      const source = sources.get(wrapper);
      if (source) wrapper.replaceWith(source);
    }
    if (style !== "halfwidth") return;
    let runs = [];
    function flush() {
      for (let i = 0; i < runs.length; i++) if (runs[i].node) convertRun(runs, i);
      runs = [];
    }
    function walk(parent) {
      for (const node of parent.childNodes) {
        if (node.nodeType === 3) {
          if (node.data) runs.push({ node, text: node.data });
        } else if (node.nodeType === 1) {
          if (node.matches(excluded)) {
            if (node.matches("ruby,.katex,[data-tex],code,kbd,samp") && !node.matches(".math-block,.katex-display,pre,div")) {
              runs.push({ text: "x" }); // opaque inline atom
            } else flush();
          } else if (node.matches(block)) {
            flush();
            walk(node);
            flush();
          } else walk(node);
        }
      }
    }
    walk(root);
    flush();
  }
  const cjk = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
  const tokens = /(?:https?:\/\/|www\.)[^\s\p{Script=Han}，。！？]+|[\w@]+(?:[.'’/@:+-][\w@]+)*|[ \t\r\n]+|./giu;
  const syllables = {
    academic: "aca-dem-ic", mathematics: "math-e-mat-ics", mathematical: "math-e-mat-i-cal",
    typography: "ty-pog-ra-phy", typographic: "ty-po-graph-ic", algorithm: "al-go-rithm",
    internationalization: "in-ter-na-tion-al-iza-tion", justification: "jus-ti-fi-ca-tion",
    optimization: "op-ti-mi-za-tion", hyphenation: "hy-phen-ation",
    representation: "rep-re-sen-ta-tion", computation: "com-pu-ta-tion",
    computational: "com-pu-ta-tion-al", information: "in-for-ma-tion",
    extraordinary: "ex-traor-di-nary", experimental: "ex-per-i-men-tal",
  };

  function hyphenate(word) {
    if (!/^[A-Za-z][a-z]{5,}$/.test(word)) return [];
    const w = word.toLowerCase();
    const points = [];
    const known = Object.hasOwn(syllables, w) && syllables[w];
    if (known) {
      let i = 0;
      for (const part of known.split("-")) points.push(i += part.length);
    } else {
      const prefix = /^(?:inter|trans|under|over|anti|multi|micro|macro|super|hyper|non|pre|sub|con|dis)/.exec(w);
      const suffix = /(?:ability|ology|ment|ness|tion|sion|able|ible|less|ful|ship|ing|ism|ist)$/.exec(w);
      if (prefix) points.push(prefix[0].length);
      for (let i = 3; i <= w.length - 3; i++) {
        if (i < (prefix?.[0].length || 0) + 2 || i > (suffix?.index ?? w.length) - 2) continue;
        const seam = w.slice(i - 2, i + 2);
        if (/^[aeiouy]([bcdfglmnprst])\1[aeiouy]$/.test(seam) ||
            /^[aeiouy][lmnrs][bcdfgklmnpstv][aeiouy]$/.test(seam)) points.push(i);
      }
      if (suffix) points.push(suffix.index);
    }
    return points.filter(i => i >= 3 && i <= w.length - 3);
  }

  // Each box owns its preceding glue and break penalty. Breaking discards
  // that glue; a discretionary hyphen belongs to the preceding line only.
  function tokenize(runs, measure) {
    const boxes = [];
    let space = null;
    function add(run, text, kind, hyphen = false) {
      const prev = boxes.at(-1);
      const em = run.em;
      const narrow = run.halt || /^[()[\]{},.;:!?]$/.test(text);
      let type = "none", width = 0, stretch = 0, shrink = 0;
      let penalty = Infinity;
      if (prev) {
        const left = prev.kind;
        if (run.mathBreak !== undefined) {
          penalty = run.mathBreak;
        } else if (hyphen) {
          penalty = 48;
        } else if (space) {
          type = space.pause ? "pause" : "word";
          width = space.width;
          if (!space.pause) {
            stretch = width * 0.65;
            shrink = width * 0.3;
          }
          penalty = 0;
        } else if ((left === "open" && prev.narrow) || (kind === "close" && narrow) ||
                   (left === "dash" && kind === "dash") || text === "-") {
          // Neither stretch nor compress narrow marks, or split paired dashes / leading hyphens.
          penalty = Infinity;
        } else if ((left === "close" && ["open", "close"].includes(kind)) ||
                   (left === "open" && kind === "open")) {
          // Only fullwidth pairs have spare side bearings to compress.
          if (!prev.narrow && !narrow) {
            type = "kern";
            width = -0.25 * em;
            shrink = 0.2 * em;
          }
          penalty = 0;
        } else if ((left === "han" && ["latin", "atom"].includes(kind)) ||
                   (kind === "han" && ["latin", "atom"].includes(left))) {
          type = "mixed";
          width = stretch = 0.2 * em;
          shrink = 0.15 * em;
          penalty = 0;
        } else if (left !== "latin" || kind !== "latin") {
          type = "char";
          stretch = 0.085 * em;
          shrink = 0.025 * em;
          penalty = 0;
        }
        if (left === "open" || kind === "close" || text === "%") penalty = Infinity;
      }
      // Canvas does not shape the CSS `halt` feature.
      const size = run.node ? run.width : run.halt ? 0.5 * em : measure(text, run);
      boxes.push({
        run, text, kind, narrow, width: size, penalty, hyphen,
        hyphenWidth: hyphen ? measure("-", run) : 0,
        hang: kind === "close" ? Math.min(size / 2, em * 0.4) : text === "-" ? size / 2 : 0,
        glue: { type, width, stretch, shrink },
      });
      space = null;
    }
    for (const run of runs) {
      if (run.pause) {
        space = { width: run.pause * run.em, pause: true };
        continue;
      }
      if (run.node) {
        add(run, "", "atom");
        continue;
      }
      for (const [text] of run.text.matchAll(tokens)) {
        if (/^[ \t\r\n]/.test(text)) {
          space = { width: measure(" ", run) };
        } else if (text.length > 1 && /^[a-zA-Z]/.test(text)) {
          let start = 0;
          for (const end of [...hyphenate(text), text.length]) {
            add(run, text.slice(start, end), "latin", start > 0);
            start = end;
          }
        } else {
          const kind = open.test(text) ? "open" : close.test(text) ? "close" :
            cjk.test(text) ? "han" : /[-·・—–…]/.test(text) ? "dash" : "latin";
          add(run, text, kind);
        }
      }
    }
    return boxes;
  }

  // Active nodes accumulate metrics as the right edge advances. A node
  // expires when even maximum shrink cannot fit its unbroken content.
  function solve(boxes, target, mode = "justify") {
    if (!boxes.length || !(target > 0)) return [];
    const justify = mode === "justify";
    for (const tolerance of [1, 2, Infinity]) {
      const emergency = tolerance === Infinity;
      let active = [{ end: 0, cost: 0, fitness: 1, natural: 0, plus: 0, minus: 0 }];
      for (let end = 1; end <= boxes.length && active.length; end++) {
        const box = boxes[end - 1], next = boxes[end];
        const flag = !!next?.hyphen;
        const hang = justify ? (flag ? next.hyphenWidth / 2 : box.hang) : 0;
        const best = new Map();
        const remaining = [];
        for (const a of active) {
          if (end > a.end + 1) {
            a.natural += box.glue.width;
            a.plus += box.glue.stretch;
            a.minus += box.glue.shrink;
          }
          a.natural += box.width;
          const min = a.natural - (justify ? a.minus : 0);
          if (min <= target || next?.penalty === Infinity) remaining.push(a);
          if (next?.penalty === Infinity) continue;
          const width = a.natural + (flag ? next.hyphenWidth : 0) - hang;
          const slack = target - width;
          const over = slack < -(justify ? a.minus : 0) - 0.001;
          if (over && (!emergency || a.hadBreak)) continue;
          a.hadBreak = true;
          const delta = justify ? Math.max(-a.minus, Math.min(a.plus, next ? slack : Math.min(0, slack))) : 0;
          const stretch = a.plus + (emergency ? target * 0.12 : 0);
          let r = !justify || (!next && slack >= 0) ? 0 :
            slack / Math.max(0.001, slack < 0 ? a.minus : stretch);
          if (r > tolerance) continue;
          r = Math.max(-1, Math.min(2, r));
          const fitness = r < -0.5 ? 0 : r <= 0.5 ? 1 : r <= 1 ? 2 : 3;
          const badness = 100 * Math.abs(r) ** 3;
          let cost = a.cost + (10 + badness) ** 2 + (next?.penalty || 0) ** 2;
          if (Math.abs(a.fitness - fitness) > 1) cost += 3000;
          if (flag && a.flag) cost += 8000;
          if (over) cost += 1e8;
          if (justify && next && slack > delta) cost += 1e6 * ((slack - delta) / target) ** 2;
          if (!justify) {
            cost += (next ? 40000 : 4000) * (slack / target) ** 2;
            if (a.end) cost += (next ? 16000 : 2500) * ((width - a.width) / target) ** 2;
          }
          if (!next && a.end && (width < target * 0.22 ||
              boxes.slice(a.end, end).every((b, i) => !i || b.hyphen))) cost += 12000;
          // Ragged costs depend on the previous width, so retain distinct
          // widths rather than collapsing all paths into one fitness class.
          const key = justify ? fitness : Math.round(20 * width / target);
          if (!best.has(key) || cost < best.get(key).cost) {
            best.set(key, { start: a.end, end, width, delta, hang, flag, fitness, cost,
              prev: a, natural: 0, plus: 0, minus: 0 });
          }
        }
        if (!next && best.size) {
          let winner = [...best.values()].reduce((a, b) => a.cost < b.cost ? a : b);
          const lines = [];
          while (winner.end) {
            const { start, end, width, delta, hang, flag } = winner;
            lines.push({ start, end, width, delta, hang, flag });
            winner = winner.prev;
          }
          return lines.reverse();
        }
        active = remaining.concat([...best.values()]);
      }
    }
    return [];
  }

  const originals = new WeakMap();
  const widths = new Map();
  let context;
  function measure(text, run) {
    const key = `${run.font}\n${text}`;
    if (!widths.has(key)) {
      context.font = run.font;
      widths.set(key, context.measureText(text).width);
    }
    return widths.get(key);
  }

  function classifyMathBreak(prevBase, parenDepth, em, leadWidth, trailWidth) {
    const kids = prevBase?.children || [];
    let hasAllowBreak = false;
    let last = null;
    for (let i = kids.length - 1; i >= 0; i--) {
      const cls = kids[i].classList;
      if (cls?.contains("mspace")) {
        if (cls.contains("allowbreak")) hasAllowBreak = true;
        continue;
      }
      last = kids[i];
      break;
    }
    let penalty;
    if (hasAllowBreak) {
      penalty = parenDepth > 0 ? 45 : 35;
    } else if (last?.classList?.contains("mrel")) {
      penalty = parenDepth > 0 ? 130 : 80;
    } else if (last?.classList?.contains("mbin")) {
      penalty = parenDepth > 0 ? 170 : 110;
    } else {
      penalty = parenDepth > 0 ? 150 : 95;
    }
    if (!hasAllowBreak && (leadWidth < 1.8 * em || trailWidth < 1.8 * em)) {
      penalty += 35;
    }
    return penalty;
  }

  function readParagraph(p) {
    if (p.matches(".task-list-item") ||
        p.closest("ruby,rt,rp,.widget-lyrics,pre,table,button,.inline-note,[contenteditable],nav,.home-grid,.subpages-panel,.timeline-toolbar") ||
        p.querySelector(".inline-note,.inline-note-trigger,.katex-display,button,input,textarea,select,img,table,pre,[contenteditable],p,ul,ol,div,blockquote,hr,h1,h2,h3,h4,h5,h6,figure,details,section,article,aside,header,footer")) return;
    const css = getComputedStyle(p);
    const target = p.getBoundingClientRect().width - parseFloat(css.paddingLeft) -
      parseFloat(css.paddingRight) - parseFloat(css.borderLeftWidth) - parseFloat(css.borderRightWidth);
    if (!(target > 0) || css.direction === "rtl") return;
    const runs = [];
    const snapshot = new Map([[p, [...p.childNodes]]]);
    function pushMathRuns(node, parent, path, em) {
      if (!node.matches(".math-inline, .katex") || node.matches(".katex-display, .math-block")) return false;
      const katex = node.matches(".katex") ? node : node.querySelector(":scope > .katex");
      const katexHtml = katex?.querySelector(":scope > .katex-html");
      if (!katex || !katexHtml) return false;
      const bases = [...katexHtml.children];
      if (bases.length <= 1 || !bases.every(el => el.matches(".base"))) return false;
      if (parent !== p && !snapshot.has(parent)) snapshot.set(parent, [...parent.childNodes]);
      if (node !== katex && !snapshot.has(node)) snapshot.set(node, [...node.childNodes]);
      if (!snapshot.has(katex)) snapshot.set(katex, [...katex.childNodes]);
      if (!snapshot.has(katexHtml)) snapshot.set(katexHtml, [...katexHtml.childNodes]);
      const basePath = node === katex ? [...path, katex, katexHtml] : [...path, node, katex, katexHtml];
      const mathml = katex.querySelector(":scope > .katex-mathml");
      const baseWidths = bases.map(el => el.getBoundingClientRect().width);
      let parenDepth = 0;
      for (let i = 0; i < bases.length; i++) {
        let mathBreak;
        if (i > 0) {
          mathBreak = classifyMathBreak(
            bases[i - 1],
            parenDepth,
            em,
            i === 1 ? baseWidths[0] : Infinity,
            i === bases.length - 1 ? baseWidths[i] : Infinity,
          );
        }
        for (const child of bases[i].children) {
          if (child.classList.contains("mopen")) parenDepth++;
          else if (child.classList.contains("mclose")) parenDepth = Math.max(0, parenDepth - 1);
        }
        const run = { path: basePath, em, node: bases[i], width: baseWidths[i] };
        if (i === 0 && mathml) {
          run.katex = katex;
          run.mathml = mathml;
        }
        if (mathBreak !== undefined) run.mathBreak = mathBreak;
        runs.push(run);
      }
      return true;
    }
    function walk(parent, path) {
      const style = getComputedStyle(parent);
      const em = parseFloat(style.fontSize);
      const font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      for (const node of parent.childNodes) {
        if (node.nodeType === 3) runs.push({ path, font, em, text: node.data, halt: parent.matches(".folia-halt") });
        else if (node.nodeType === 1) {
          if (node.matches(".folia-pause")) {
            runs.push({ em, pause: parseFloat(node.style.getPropertyValue("--pause")) });
          } else if (pushMathRuns(node, parent, path, em)) {
            continue;
          } else if (node.matches("ruby,.katex,[data-tex],code,.wikilink,sup,sub,kbd")) {
            if (parent !== p && !snapshot.has(parent)) snapshot.set(parent, [...parent.childNodes]);
            runs.push({ path, em, node, width: node.getBoundingClientRect().width });
          } else if (!node.matches("a,strong,b,i,em,del,s,span,mark,u,small,abbr") ||
                     node.id || !walk(node, [...path, node])) return false;
        }
      }
      return true;
    }
    if (!walk(p, [])) return;
    const boxes = tokenize(runs, measure);
    if (boxes.length) return { p, boxes, target, snapshot };
  }

  function adjustments(boxes, line) {
    const amounts = {};
    let rest = line.delta;
    const field = rest < 0 ? "shrink" : "stretch";
    for (const type of ["kern", "mixed", "char", "word"]) {
      let capacity = 0;
      for (let i = line.start + 1; i < line.end; i++) {
        const glue = boxes[i].glue;
        if (glue.type === type) capacity += glue[field];
      }
      const fraction = capacity ? Math.max(-1, Math.min(1, rest / capacity)) : 0;
      amounts[type] = fraction;
      rest -= fraction * capacity;
    }
    return glue => amounts[glue.type] * glue[field] || 0;
  }

  function span(name) {
    const el = document.createElement("span");
    el.className = `folia-ts-${name}`;
    return el;
  }

  function renderLine(boxes, line, target) {
    const el = span("line");
    if (line.width + line.delta > target + 0.001) el.classList.add("folia-ts-emergency");
    const adjustment = adjustments(boxes, line);
    let path = [], parents = [el];
    for (let i = line.start; i < line.end; i++) {
      const { run, glue } = boxes[i];
      let depth = 0;
      while (depth < path.length && path[depth] === run.path[depth]) depth++;
      parents.length = depth + 1;
      path = run.path;
      if (i > line.start && glue.type !== "none") {
        const extra = adjustment(glue);
        if (glue.type === "pause") {
          parents.at(-1).append(pause(document, `${glue.width}px`));
        } else if (glue.type === "word" && !extra) {
          parents.at(-1).append(" ");
        } else if (glue.type === "word") {
          const space = span("space");
          space.textContent = " ";
          space.style.width = `${glue.width + extra}px`;
          parents.at(-1).append(space);
        } else if (glue.width + extra) {
          const gap = span(glue.type);
          gap.style.marginLeft = `${glue.width + extra}px`;
          parents.at(-1).append(gap);
        }
      }
      for (; depth < path.length; depth++) {
        const clone = path[depth].cloneNode(false);
        if (run.mathml && path[depth] === run.katex) clone.append(run.mathml);
        parents.at(-1).append(clone);
        parents.push(clone);
      }
      const parent = parents.at(-1);
      if (run.node) {
        parent.append(run.node);
        continue;
      }
      let text = boxes[i].text;
      // Coalesce uniform character glue into a single tracked text run.
      const tracking = i + 1 < line.end ? adjustment(boxes[i + 1].glue) : 0;
      const start = i;
      while (i + 1 < line.end) {
        const b = boxes[i + 1];
        if (b.run !== run || !["none", "char"].includes(b.glue.type) ||
            (tracking && (boxes[i].kind === "latin" || b.kind === "latin")) ||
            adjustment(b.glue) !== tracking) break;
        text += b.text;
        i++;
      }
      if ((tracking && i > start) || (i === line.end - 1 && line.hang && !line.flag)) {
        const chunk = span(i === line.end - 1 && line.hang ? "hang" : "tracked");
        const spacing = i > start ? tracking : 0;
        chunk.style.letterSpacing = `${spacing}px`;
        chunk.style.marginRight = `${-spacing - (i === line.end - 1 ? line.hang : 0)}px`;
        chunk.textContent = text;
        parent.append(chunk);
      } else parent.append(text);
    }
    // Generated hyphens should not become part of searchable paragraph text.
    if (line.flag) {
      const hyphen = span("hyphen");
      hyphen.style.marginRight = `${-line.hang}px`;
      parents.at(-1).append(hyphen);
    } else if (["word", "pause"].includes(boxes[line.end]?.glue.type)) el.append(" ");
    return el;
  }

  function restore(p) {
    const snapshot = originals.get(p);
    if (!snapshot) return;
    for (const [parent, children] of snapshot) parent.replaceChildren(...children);
    originals.delete(p);
  }

  let punctuation = "fullwidth";
  function refresh(forcePunctuation = false) {
    const mode = document.documentElement.dataset.typeset;
    const stats = document.querySelector("[data-typeset-stats]");
    const start = performance.now();
    const paragraphs = [...document.querySelectorAll(".prose p, .prose li")];
    // Restore the entire measuring tree first, then perform all layout reads
    // before moving any live atoms into the new line fragments.
    paragraphs.forEach(restore);
    const style = document.documentElement.dataset.punctuation || "fullwidth";
    if (forcePunctuation || style !== punctuation) {
      document.querySelectorAll(content).forEach(el => {
        if (!el.parentElement?.closest(content)) applyPunctuation(el, style);
      });
      punctuation = style;
    }
    if (stats) stats.hidden = mode === "off";
    if (mode === "off") return;
    context ??= document.createElement("canvas").getContext("2d");
    if (!context) {
      if (stats) stats.textContent = "当前浏览器不支持文字测量";
      return;
    }
    const plans = paragraphs.map(readParagraph).filter(Boolean);
    let count = 0;
    for (const { p, boxes, target, snapshot } of plans) {
      const lines = solve(boxes, target, mode);
      if (!lines.length) continue;
      originals.set(p, snapshot);
      p.replaceChildren(...lines.map(line => renderLine(boxes, line, target)));
      count++;
    }
    if (stats) stats.textContent = `已精排 ${count} 段 · ${(performance.now() - start).toFixed(1)}ms`;
  }

  function observe() {
    let timer;
    let active = false;
    const root = document.documentElement;
    function schedule() {
      clearTimeout(timer);
      if ((root.dataset.punctuation || "fullwidth") !== punctuation) {
        active = root.dataset.typeset !== "off";
        refresh();
      } else if (root.dataset.typeset === "off") {
        if (active) refresh();
        active = false;
      } else {
        active = true;
        timer = setTimeout(refresh, 85);
      }
    }
    new MutationObserver(schedule).observe(root, { attributes: true, attributeFilter: [
      "data-typeset", "data-punctuation", "data-theme", "data-font", "data-font-size", "data-scale", "data-sidebar", "data-toc",
      "data-surface", "data-unit-math", "data-unit-callout", "data-unit-container", "data-unit-wikilink",
    ] });
    const sizes = new WeakMap();
    if (typeof ResizeObserver !== "undefined") {
      const observer = new ResizeObserver(entries => {
        for (const { target, contentRect } of entries) {
          const old = sizes.get(target);
          sizes.set(target, contentRect.width);
          if (old !== undefined && old !== contentRect.width && root.dataset.typeset !== "off") schedule();
        }
      });
      document.querySelectorAll(".prose").forEach(el => observer.observe(el));
    } else window.addEventListener("resize", schedule);
    const loaded = () => {
      widths.clear();
      schedule();
    };
    document.fonts?.ready.then(loaded);
    document.fonts?.addEventListener("loadingdone", loaded);
    schedule();
  }

  const api = { hyphenate, tokenize, solve, classifyMathBreak, refresh, observe, applyPunctuation };
  if (typeof window !== "undefined") window.FoliaTypeset = api;
  if (typeof module !== "undefined") module.exports = api;
})();
