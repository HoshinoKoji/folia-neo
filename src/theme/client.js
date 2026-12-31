(() => {
  const root = document.documentElement;
  const body = document.body;
  const pageTheme = root.dataset.pageTheme || "";
  const defaultTheme = root.dataset.defaultTheme || "pastel";
  const defaultSurface = root.dataset.defaultSurface || "editorial";
  const defaultTypeset = root.dataset.defaultTypeset || "off";
  const typesetModes = new Set(["off", "justify", "ragged"]);
  const defaultPunctuation = root.dataset.defaultPunctuation || "fullwidth";
  const punctuationStyles = new Set(["fullwidth", "halfwidth"]);
  const pageFont = root.dataset.pageFont || "";
  const defaultFont = root.dataset.defaultFont || "serif";
  const MIN_FONT_SIZE = 13;
  const MAX_FONT_SIZE = 22;
  const clampFontSize = (v) => {
    const n = Number(v);
    if (!Number.isFinite(n)) return 16.5;
    return Math.round(Math.min(MAX_FONT_SIZE, Math.max(MIN_FONT_SIZE, n)) * 2) / 2;
  };
  const defaultFontSize = clampFontSize(root.dataset.defaultFontSize || 16.5);
  const defaultScale = root.dataset.defaultScale || "normal";
  const defaultMathTitle = root.dataset.defaultMathTitle || "plain";
  const basePath = root.dataset.basePath || "/";
  const indexBase = root.dataset.indexBase || basePath;

  // Storage helpers with graceful one-time fallback from legacy hoshino-* keys
  const readPref = (key, legacyKey) => {
    try {
      const value = localStorage.getItem(key);
      if (value !== null) return value;
      if (legacyKey) {
        const legacyValue = localStorage.getItem(legacyKey);
        if (legacyValue !== null) {
          localStorage.setItem(key, legacyValue);
          return legacyValue;
        }
      }
    } catch {
      // Ignore storage access restrictions
    }
    return null;
  };

  const writePref = (key, value) => {
    try {
      localStorage.setItem(key, value);
    } catch {
      // Ignore storage access restrictions
    }
  };

  const removePref = (key) => {
    try {
      localStorage.removeItem(key);
    } catch {
      // Ignore storage access restrictions
    }
  };

  const escapeHtml = (s) =>
    String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  // Clipboard & toast helpers
  const copyText = async (text) => {
    if (!text) return false;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      // Fallback below
    }
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.left = "-9999px";
      ta.style.top = "0";
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  };

  let toastEl = null;
  let toastTimer = null;
  const showToast = (message) => {
    if (!toastEl) {
      toastEl = document.createElement("div");
      toastEl.className = "copy-toast";
      toastEl.setAttribute("role", "status");
      toastEl.setAttribute("aria-live", "polite");
      document.body.appendChild(toastEl);
    }
    toastEl.textContent = message;
    toastEl.classList.add("visible");
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl?.classList.remove("visible");
    }, 1800);
  };

  const flashCopyButton = (btn, doneLabel = "已复制 ✓") => {
    if (!btn.dataset.origLabel) {
      btn.dataset.origLabel = btn.textContent || "复制";
    }
    btn.textContent = doneLabel;
    btn.classList.add("copied");
    if (btn._copyTimer) clearTimeout(btn._copyTimer);
    btn._copyTimer = setTimeout(() => {
      btn.textContent = btn.dataset.origLabel || "复制";
      btn.classList.remove("copied");
    }, 1600);
  };

  // Delegate card controls so unlocked lyrics work without rebinding.
  const rubyToggle = document.getElementById("ruby-toggle");
  const setRubyHidden = hidden => {
    document.body.classList.toggle("ruby-hidden", hidden);
    rubyToggle?.setAttribute("aria-pressed", String(hidden));
  };
  setRubyHidden(readPref("folia-ruby-hidden") === "true");
  rubyToggle?.addEventListener("click", () => {
    const hidden = !document.body.classList.contains("ruby-hidden");
    setRubyHidden(hidden);
    writePref("folia-ruby-hidden", String(hidden));
  });
  document.addEventListener("click", event => {
    if (!(event.target instanceof Element)) return;
    const button = event.target.closest("[data-lyrics-ruby-toggle]");
    const card = button?.closest(".widget-lyrics");
    if (!card) return;
    event.preventDefault(); // Don't toggle the surrounding summary.
    button.setAttribute("aria-pressed", String(card.classList.toggle("ruby-hidden")));
  });

  // 1. Dark / Light mode persistence
  const savedMode = readPref("folia-mode", "hoshino-mode");
  const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  const applyMode = (mode) => {
    root.dataset.mode = mode;
    const btn = document.getElementById("mode-toggle");
    if (btn) {
      btn.title = mode === "dark" ? "切换到浅色模式" : "切换到深色模式";
    }
  };
  applyMode(
    savedMode === "dark" || savedMode === "light"
      ? savedMode
      : prefersDark
        ? "dark"
        : "light",
  );

  document.getElementById("mode-toggle")?.addEventListener("click", () => {
    const next = root.dataset.mode === "dark" ? "light" : "dark";
    writePref("folia-mode", next);
    applyMode(next);
  });

  // 2. Appearance & Runtime Layout Template Switcher
  const themeBtn = document.getElementById("theme-toggle");
  const themeMenu = document.getElementById("theme-menu");

  const setAppearanceOpen = (open) => {
    themeMenu?.classList.toggle("open", open);
    themeBtn?.setAttribute("aria-expanded", open ? "true" : "false");
  };

  const applyTheme = (themeId) => {
    root.dataset.theme = themeId;
    document.querySelectorAll("[data-theme-option]").forEach((el) => {
      const active = el.dataset.themeOption === themeId;
      el.classList.toggle("active", active);
      el.setAttribute("aria-pressed", active ? "true" : "false");
    });
  };

  const SURFACE_PRESET_UNITS = {
    editorial: {
      callout: "editorial",
      mathEnv: "editorial",
      timeline: "editorial",
      container: "editorial",
      wikilink: "pill",
    },
    boxed: {
      callout: "boxed",
      mathEnv: "boxed",
      timeline: "boxed",
      container: "boxed",
      wikilink: "pill",
    },
    paper: {
      callout: "plain",
      mathEnv: "plain",
      timeline: "editorial",
      container: "plain",
      wikilink: "underline",
    },
  };

  const VALID_CALLOUT_UNITS = new Set(["editorial", "boxed", "tinted", "plain"]);
  const VALID_MATH_UNITS = new Set(["editorial", "boxed", "tinted", "plain"]);
  const VALID_TIMELINE_UNITS = new Set(["editorial", "boxed", "tinted"]);
  const VALID_CONTAINER_UNITS = new Set(["editorial", "boxed", "tinted", "plain"]);
  const VALID_WIKILINK_UNITS = new Set(["pill", "underline"]);

  const sanitizeUnits = (raw, base) => {
    const out = { ...base };
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
    if (typeof raw.callout === "string" && VALID_CALLOUT_UNITS.has(raw.callout)) {
      out.callout = raw.callout;
    }
    if (typeof raw.mathEnv === "string" && VALID_MATH_UNITS.has(raw.mathEnv)) {
      out.mathEnv = raw.mathEnv;
    }
    if (typeof raw.timeline === "string" && VALID_TIMELINE_UNITS.has(raw.timeline)) {
      out.timeline = raw.timeline;
    }
    if (typeof raw.container === "string" && VALID_CONTAINER_UNITS.has(raw.container)) {
      out.container = raw.container;
    }
    if (typeof raw.wikilink === "string" && VALID_WIKILINK_UNITS.has(raw.wikilink)) {
      out.wikilink = raw.wikilink;
    }
    return out;
  };

  const defaultUnits = sanitizeUnits(
    {
      callout: root.dataset.defaultUnitCallout,
      mathEnv: root.dataset.defaultUnitMath,
      timeline: root.dataset.defaultUnitTimeline,
      container: root.dataset.defaultUnitContainer,
      wikilink: root.dataset.defaultUnitWikilink,
    },
    SURFACE_PRESET_UNITS[defaultSurface] || SURFACE_PRESET_UNITS.editorial,
  );

  const detectMatchingSurface = (units) => {
    for (const [presetName, presetUnits] of Object.entries(SURFACE_PRESET_UNITS)) {
      if (
        units.callout === presetUnits.callout &&
        units.mathEnv === presetUnits.mathEnv &&
        units.timeline === presetUnits.timeline &&
        units.container === presetUnits.container &&
        units.wikilink === presetUnits.wikilink
      ) {
        return presetName;
      }
    }
    return "custom";
  };

  const loadSavedUnits = () => {
    const savedSurface = readPref("folia-surface");
    const base =
      savedSurface && SURFACE_PRESET_UNITS[savedSurface]
        ? { ...SURFACE_PRESET_UNITS[savedSurface] }
        : { ...defaultUnits };
    const rawUnits = readPref("folia-units");
    if (!rawUnits) return base;
    try {
      return sanitizeUnits(JSON.parse(rawUnits), base);
    } catch {
      return base;
    }
  };

  let currentUnits = loadSavedUnits();
  let currentFontSize = (() => {
    const raw = readPref("folia-font-size");
    if (raw === null) return defaultFontSize;
    const n = Number(raw);
    return Number.isFinite(n) && n >= MIN_FONT_SIZE && n <= MAX_FONT_SIZE
      ? clampFontSize(n)
      : defaultFontSize;
  })();

  const applyUnits = (units) => {
    currentUnits = sanitizeUnits(units, defaultUnits);
    const matchedSurface = detectMatchingSurface(currentUnits);
    root.dataset.surface = matchedSurface;
    root.dataset.unitCallout = currentUnits.callout;
    root.dataset.unitMath = currentUnits.mathEnv;
    root.dataset.unitTimeline = currentUnits.timeline;
    root.dataset.unitContainer = currentUnits.container;
    root.dataset.unitWikilink = currentUnits.wikilink;

    document.querySelectorAll("[data-surface-option]").forEach((el) => {
      const active = el.dataset.surfaceOption === matchedSurface;
      el.classList.toggle("active", active);
      el.setAttribute("aria-pressed", active ? "true" : "false");
    });

    const unitSelectors = [
      ["[data-unit-callout-option]", "unitCalloutOption", currentUnits.callout],
      ["[data-unit-math-option]", "unitMathOption", currentUnits.mathEnv],
      ["[data-unit-timeline-option]", "unitTimelineOption", currentUnits.timeline],
      ["[data-unit-container-option]", "unitContainerOption", currentUnits.container],
      ["[data-unit-wikilink-option]", "unitWikilinkOption", currentUnits.wikilink],
    ];
    for (const [sel, dataKey, val] of unitSelectors) {
      document.querySelectorAll(sel).forEach((el) => {
        const active = el.dataset[dataKey] === val;
        el.classList.toggle("active", active);
        el.setAttribute("aria-pressed", active ? "true" : "false");
      });
    }
  };

  const applySurface = (surfaceId) => {
    const preset = SURFACE_PRESET_UNITS[surfaceId] || SURFACE_PRESET_UNITS.editorial;
    applyUnits(preset);
  };

  const applyFont = (fontId) => {
    root.dataset.font = fontId;
    document.querySelectorAll("[data-font-option]").forEach((el) => {
      const active = el.dataset.fontOption === fontId;
      el.classList.toggle("active", active);
      el.setAttribute("aria-pressed", active ? "true" : "false");
    });
  };

  const applyFontSize = (sizePx) => {
    const next = clampFontSize(sizePx);
    currentFontSize = next;
    root.dataset.fontSize = String(next);
    root.style.setProperty("--font-size", `${next}px`);
    document.querySelectorAll("[data-fontsize-slider]").forEach((el) => {
      if (el instanceof HTMLInputElement && Number(el.value) !== next) {
        el.value = String(next);
      }
    });
    document.querySelectorAll("[data-fontsize-value]").forEach((el) => {
      el.textContent = `${next}px`;
    });
  };

  const applyScale = (scaleId) => {
    root.dataset.scale = scaleId;
    document.querySelectorAll("[data-scale-option]").forEach((el) => {
      const active = el.dataset.scaleOption === scaleId;
      el.classList.toggle("active", active);
      el.setAttribute("aria-pressed", active ? "true" : "false");
    });
  };

  const applyMathTitle = (mathTitleId) => {
    currentMathTitlePreset = mathTitleId;
    const hasCustomTitle = Boolean(currentTemplates.mathTitle.trim());
    root.dataset.mathTitle = hasCustomTitle ? "custom" : mathTitleId;
    document.querySelectorAll("[data-math-title-option]").forEach((el) => {
      const active = !hasCustomTitle && el.dataset.mathTitleOption === mathTitleId;
      el.classList.toggle("active", active);
      el.setAttribute("aria-pressed", active ? "true" : "false");
    });
  };

  // 2b. Runtime Semantic Template Engine & Template Studio
  const FALLBACK_TEMPLATES = {
    mathLocale: "zh",
    mathNumeral: "arabic",
    mathLabel: "{label} {num}",
    mathTitle: "",
    calloutHeader: "{label} · {title}",
    qedSymbol: "□",
    dateFormat: "iso",
  };

  const VALID_MODES = new Set(["light", "dark"]);
  const VALID_SURFACES = new Set(["editorial", "boxed", "paper"]);
  const VALID_FONTS = new Set(["serif", "sans"]);
  const VALID_SCALES = new Set(["compact", "normal", "relaxed"]);
  const VALID_MATH_TITLES = new Set(["plain", "dot", "paren"]);
  const VALID_MATH_LOCALES = new Set(["zh", "en", "la"]);
  const VALID_MATH_NUMERALS = new Set(["arabic", "roman", "roman-lower"]);
  const VALID_DATE_FORMATS = new Set(["iso", "zh", "dot", "en"]);
  const MAX_TPL_LEN = 48;

  const validThemes = new Set(
    Array.from(document.querySelectorAll("[data-theme-option]"))
      .map((el) => el.dataset.themeOption)
      .filter(Boolean),
  );
  if (validThemes.size === 0) {
    validThemes.add("pastel");
    validThemes.add("classic");
    validThemes.add("parchment");
  }
  validThemes.add(defaultTheme);

  const MATH_LOCALE_LABELS = {
    zh: {
      theorem: "定理",
      lemma: "引理",
      proposition: "命题",
      corollary: "推论",
      definition: "定义",
      remark: "注记",
      example: "例",
      problem: "习题",
      proof: "证明",
      solution: "解答",
    },
    en: {
      theorem: "Theorem",
      lemma: "Lemma",
      proposition: "Proposition",
      corollary: "Corollary",
      definition: "Definition",
      remark: "Remark",
      example: "Example",
      problem: "Exercise",
      proof: "Proof",
      solution: "Solution",
    },
    la: {
      theorem: "Theorema",
      lemma: "Lemma",
      proposition: "Propositio",
      corollary: "Corollarium",
      definition: "Definitio",
      remark: "Nota",
      example: "Exemplum",
      problem: "Exercitium",
      proof: "Demonstratio",
      solution: "Solutio",
    },
  };

  const MONTHS_EN = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun",
    "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
  ];

  const TEMPLATE_PRESETS = {
    "editorial-zh": {
      label: "柔雾书页",
      theme: "pastel",
      surface: "editorial",
      font: "serif",
      scale: "normal",
      mathTitle: "plain",
      templates: {
        mathLocale: "zh",
        mathNumeral: "arabic",
        mathLabel: "{label} {num}",
        mathTitle: "",
        calloutHeader: "{label} · {title}",
        qedSymbol: "□",
        dateFormat: "iso",
      },
    },
    "latin-manuscript": {
      label: "拉丁手稿",
      theme: "parchment",
      surface: "editorial",
      font: "serif",
      scale: "relaxed",
      mathTitle: "paren",
      templates: {
        mathLocale: "la",
        mathNumeral: "roman",
        mathLabel: "{label} {num}.",
        mathTitle: "({title})",
        calloutHeader: "{label} — {title}",
        qedSymbol: "Q.E.D.",
        dateFormat: "dot",
      },
    },
    "academic-en": {
      label: "英式论文",
      theme: "classic",
      surface: "paper",
      font: "serif",
      scale: "normal",
      mathTitle: "paren",
      templates: {
        mathLocale: "en",
        mathNumeral: "arabic",
        mathLabel: "{label} {num}.",
        mathTitle: "({title})",
        calloutHeader: "{label}: {title}",
        qedSymbol: "∎",
        dateFormat: "en",
      },
    },
    "modern-boxed": {
      label: "现代卡片",
      theme: "pastel",
      surface: "boxed",
      font: "sans",
      scale: "normal",
      mathTitle: "dot",
      templates: {
        mathLocale: "zh",
        mathNumeral: "arabic",
        mathLabel: "{label} {num}",
        mathTitle: "",
        calloutHeader: "{label} · {title}",
        qedSymbol: "■",
        dateFormat: "zh",
      },
    },
  };

  const sanitizeTemplates = (raw, base) => {
    const out = { ...base };
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
    if (typeof raw.mathLocale === "string" && VALID_MATH_LOCALES.has(raw.mathLocale)) {
      out.mathLocale = raw.mathLocale;
    }
    if (typeof raw.mathNumeral === "string" && VALID_MATH_NUMERALS.has(raw.mathNumeral)) {
      out.mathNumeral = raw.mathNumeral;
    }
    if (typeof raw.mathLabel === "string" && raw.mathLabel.length <= MAX_TPL_LEN) {
      out.mathLabel = raw.mathLabel;
    }
    if (typeof raw.mathTitle === "string" && raw.mathTitle.length <= MAX_TPL_LEN) {
      out.mathTitle = raw.mathTitle;
    }
    if (typeof raw.calloutHeader === "string" && raw.calloutHeader.length <= MAX_TPL_LEN) {
      out.calloutHeader = raw.calloutHeader;
    }
    if (typeof raw.qedSymbol === "string" && raw.qedSymbol.length <= MAX_TPL_LEN) {
      out.qedSymbol = raw.qedSymbol;
    }
    if (typeof raw.dateFormat === "string" && VALID_DATE_FORMATS.has(raw.dateFormat)) {
      out.dateFormat = raw.dateFormat;
    }
    return out;
  };

  const readDefaultTemplates = () => {
    const el = document.getElementById("folia-default-templates");
    if (!el || !el.textContent) return { ...FALLBACK_TEMPLATES };
    try {
      return sanitizeTemplates(JSON.parse(el.textContent), FALLBACK_TEMPLATES);
    } catch {
      return { ...FALLBACK_TEMPLATES };
    }
  };

  const defaultTemplates = readDefaultTemplates();

  const loadSavedTemplates = () => {
    const raw = readPref("folia-templates");
    if (!raw) return { ...defaultTemplates };
    try {
      return sanitizeTemplates(JSON.parse(raw), defaultTemplates);
    } catch {
      return { ...defaultTemplates };
    }
  };

  const saveTemplates = (tpl) => {
    writePref("folia-templates", JSON.stringify(tpl));
  };

  const savedMathTitle = readPref("folia-math-title");
  let currentMathTitlePreset =
    savedMathTitle && VALID_MATH_TITLES.has(savedMathTitle) ? savedMathTitle : defaultMathTitle;
  let currentTemplates = loadSavedTemplates();

  const toRoman = (num) => {
    let n = Math.floor(Number(num));
    if (!Number.isFinite(n) || n <= 0 || n >= 4000) return String(num);
    const table = [
      [1000, "M"], [900, "CM"], [500, "D"], [400, "CD"],
      [100, "C"], [90, "XC"], [50, "L"], [40, "XL"],
      [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"],
    ];
    let out = "";
    for (const [val, sym] of table) {
      while (n >= val) {
        out += sym;
        n -= val;
      }
    }
    return out;
  };

  const formatMathNum = (rawNum, style) => {
    const trimmed = String(rawNum || "").trim();
    if (!trimmed) return "";
    if (style === "roman") return toRoman(trimmed);
    if (style === "roman-lower") return toRoman(trimmed).toLowerCase();
    return trimmed;
  };

  const formatMathLabel = (tpl, label, num) => {
    const pattern = tpl && tpl.trim() ? tpl : "{label} {num}";
    const safeLabel = String(label || "");
    const safeNum = String(num || "").trim();
    if (safeNum) {
      return pattern
        .replace(/\{label\}/g, safeLabel)
        .replace(/\{num\}/g, safeNum)
        .replace(/\s{2,}/g, " ")
        .trim();
    }
    return pattern
      .replace(/\{label\}/g, safeLabel)
      .replace(/\{num\}/g, "")
      .replace(/\s{2,}/g, " ")
      .replace(/\s+([.,;:!?。，；：)\]）】])/g, "$1")
      .trim();
  };

  const formatCalloutHeader = (tpl, label, title) => {
    const safeLabel = String(label || "").trim();
    const safeTitle = String(title || "").trim();
    if (!safeTitle) return safeLabel;
    const pattern = tpl && tpl.trim() ? tpl : "{label} · {title}";
    return pattern
      .replace(/\{label\}/g, safeLabel)
      .replace(/\{title\}/g, safeTitle)
      .replace(/\s{2,}/g, " ")
      .trim();
  };

  const formatTimelineDate = (iso, fmt) => {
    const raw = String(iso || "").trim();
    const match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(raw);
    if (!match) return raw;
    const y = match[1];
    const mNum = Number(match[2]);
    const dNum = Number(match[3]);
    if (mNum < 1 || mNum > 12 || dNum < 1 || dNum > 31) return raw;
    const m = String(mNum).padStart(2, "0");
    const d = String(dNum).padStart(2, "0");
    if (fmt === "zh") return `${y}年${mNum}月${dNum}日`;
    if (fmt === "dot") return `${y}.${m}.${d}`;
    if (fmt === "en") return `${MONTHS_EN[mNum - 1]} ${dNum}, ${y}`;
    return `${y}-${m}-${d}`;
  };

  const templateBackdrop = document.getElementById("template-backdrop");
  const tplMathLabelInput = document.getElementById("tpl-math-label");
  const tplMathTitleInput = document.getElementById("tpl-math-title");
  const tplCalloutHeaderInput = document.getElementById("tpl-callout-header");
  const tplQedSymbolInput = document.getElementById("tpl-qed-symbol");
  const tplImportToggle = document.getElementById("template-import-toggle");
  const tplImportBox = document.getElementById("template-import-box");
  const tplImportInput = document.getElementById("template-import-input");
  const tplImportError = document.getElementById("template-import-error");

  const syncActivePreset = () => {
    const curTheme = root.dataset.theme || defaultTheme;
    const curSurface = root.dataset.surface || defaultSurface;
    const curFont = root.dataset.font || defaultFont;
    const curScale = root.dataset.scale || defaultScale;
    document.querySelectorAll("[data-preset-id]").forEach((btn) => {
      const id = btn.dataset.presetId;
      const p = id ? TEMPLATE_PRESETS[id] : null;
      const matched = Boolean(
        p &&
          curTheme === p.theme &&
          curSurface === p.surface &&
          curFont === p.font &&
          curScale === p.scale &&
          currentMathTitlePreset === p.mathTitle &&
          currentTemplates.mathLocale === p.templates.mathLocale &&
          currentTemplates.mathNumeral === p.templates.mathNumeral &&
          currentTemplates.mathLabel === p.templates.mathLabel &&
          currentTemplates.mathTitle === p.templates.mathTitle &&
          currentTemplates.calloutHeader === p.templates.calloutHeader &&
          currentTemplates.qedSymbol === p.templates.qedSymbol &&
          currentTemplates.dateFormat === p.templates.dateFormat,
      );
      btn.classList.toggle("active", matched);
      btn.setAttribute("aria-pressed", matched ? "true" : "false");
    });
  };

  const syncTemplateControls = (tpl) => {
    document.querySelectorAll("[data-tpl-locale]").forEach((el) => {
      const active = el.dataset.tplLocale === tpl.mathLocale;
      el.classList.toggle("active", active);
      el.setAttribute("aria-pressed", active ? "true" : "false");
    });

    document.querySelectorAll("[data-tpl-numeral]").forEach((el) => {
      const active = el.dataset.tplNumeral === tpl.mathNumeral;
      el.classList.toggle("active", active);
      el.setAttribute("aria-pressed", active ? "true" : "false");
    });

    if (tplMathLabelInput instanceof HTMLInputElement && tplMathLabelInput.value !== tpl.mathLabel) {
      tplMathLabelInput.value = tpl.mathLabel;
    }
    if (tplMathTitleInput instanceof HTMLInputElement && tplMathTitleInput.value !== tpl.mathTitle) {
      tplMathTitleInput.value = tpl.mathTitle;
    }
    if (
      tplCalloutHeaderInput instanceof HTMLInputElement &&
      tplCalloutHeaderInput.value !== tpl.calloutHeader
    ) {
      tplCalloutHeaderInput.value = tpl.calloutHeader;
    }
    if (tplQedSymbolInput instanceof HTMLInputElement && tplQedSymbolInput.value !== tpl.qedSymbol) {
      tplQedSymbolInput.value = tpl.qedSymbol;
    }

    document.querySelectorAll("[data-tpl-qed]").forEach((el) => {
      const active = el.dataset.tplQed === tpl.qedSymbol;
      el.classList.toggle("active", active);
      el.setAttribute("aria-pressed", active ? "true" : "false");
    });

    document.querySelectorAll("[data-tpl-date]").forEach((el) => {
      const active = el.dataset.tplDate === tpl.dateFormat;
      el.classList.toggle("active", active);
      el.setAttribute("aria-pressed", active ? "true" : "false");
    });

    syncActivePreset();
  };

  const envTitleHtmlCache = new WeakMap();
  const calloutTitleHtmlCache = new WeakMap();

  const escapeAttrText = (str) =>
    String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  const createFragmentFromHtml = (html) => {
    const tpl = document.createElement("template");
    tpl.innerHTML = html;
    return tpl.content;
  };

  const renderPatternWithHtml = (targetEl, pattern, tokens) => {
    const frag = document.createDocumentFragment();
    const re = /\{(label|title)\}/g;
    let last = 0;
    let match;
    while ((match = re.exec(pattern)) !== null) {
      if (match.index > last) frag.append(pattern.slice(last, match.index));
      const val = tokens[match[1]];
      if (val && typeof val === "object" && "html" in val) {
        frag.append(createFragmentFromHtml(val.html));
      } else if (val) {
        frag.append(String(val));
      }
      last = re.lastIndex;
    }
    if (last < pattern.length) frag.append(pattern.slice(last));
    targetEl.replaceChildren(frag);
  };

  const applyTemplates = (tpl) => {
    currentTemplates = sanitizeTemplates(tpl, defaultTemplates);
    const localeMap = MATH_LOCALE_LABELS[currentTemplates.mathLocale] || MATH_LOCALE_LABELS.zh;
    const customTitlePattern = currentTemplates.mathTitle.trim();

    document.querySelectorAll(".math-env[data-env-kind]").forEach((el) => {
      const kind = el.dataset.envKind || "";
      const locLabel = localeMap[kind] || el.dataset.envLabel || kind;
      const envNum = formatMathNum(el.dataset.envNum || "", currentTemplates.mathNumeral);
      const labelEl = el.querySelector(
        ":scope > .math-env-head > .math-env-label, :scope > .math-env-header > .math-env-label",
      );
      if (labelEl) {
        labelEl.textContent = formatMathLabel(currentTemplates.mathLabel, locLabel, envNum);
      }

      const rawTitle = el.dataset.envTitle || "";
      const titleEl = el.querySelector(
        ":scope > .math-env-head > .math-env-title, :scope > .math-env-header > .math-env-title",
      );
      if (titleEl && rawTitle) {
        if (!envTitleHtmlCache.has(el)) {
          envTitleHtmlCache.set(el, titleEl.innerHTML);
        }
        const titleHtml = envTitleHtmlCache.get(el);
        if (customTitlePattern) {
          renderPatternWithHtml(titleEl, customTitlePattern, { title: { html: titleHtml } });
        } else {
          titleEl.replaceChildren(createFragmentFromHtml(titleHtml));
        }
      }

      const qedEl = el.querySelector(":scope > .math-env-body > .math-env-qed");
      if (qedEl) {
        qedEl.textContent = currentTemplates.qedSymbol.trim() || "□";
      }
    });

    applyMathTitle(currentMathTitlePreset);

    document.querySelectorAll(".callout[data-callout-label]").forEach((el) => {
      const badgeEl = el.querySelector(":scope > .callout-header > .callout-badge");
      if (!badgeEl) return;
      const textEl = badgeEl.querySelector(":scope > .callout-badge-text") || badgeEl;
      const label = (el.dataset.calloutLabel || "").trim();
      const rawTitle = (el.dataset.calloutTitle || "").trim();
      if (!calloutTitleHtmlCache.has(el)) {
        let titleHtml = "";
        if (rawTitle) {
          const escapedPrefix = `${escapeAttrText(label)} · `;
          const currentHtml = textEl.innerHTML;
          titleHtml = currentHtml.startsWith(escapedPrefix)
            ? currentHtml.slice(escapedPrefix.length)
            : "";
        }
        calloutTitleHtmlCache.set(el, titleHtml);
      }
      if (!rawTitle) {
        textEl.textContent = label;
        return;
      }
      const pattern =
        currentTemplates.calloutHeader && currentTemplates.calloutHeader.trim()
          ? currentTemplates.calloutHeader.trim()
          : "{label} · {title}";
      const cachedTitleHtml = calloutTitleHtmlCache.get(el);
      if (cachedTitleHtml) {
        renderPatternWithHtml(textEl, pattern, {
          label,
          title: { html: cachedTitleHtml },
        });
      } else {
        textEl.textContent = formatCalloutHeader(pattern, label, rawTitle);
      }
    });

    document.querySelectorAll(".timeline-entry[data-date]").forEach((el) => {
      const pillEl = el.querySelector(
        ":scope > .timeline-card > .timeline-entry-head > .timeline-date-pill",
      );
      if (!pillEl) return;
      pillEl.textContent = formatTimelineDate(el.dataset.date || "", currentTemplates.dateFormat);
    });

    // Template edits replace text nodes, including the original theorem title.
    if (root.dataset.punctuation === "halfwidth") {
      document.querySelectorAll(".prose .math-env-head, .prose .math-env-header, .prose .math-env-qed, .prose .callout-badge, .prose .timeline-date-pill")
        .forEach(el => window.FoliaTypeset?.applyPunctuation(el));
    }
    syncTemplateControls(currentTemplates);
  };

  const applyPunctuation = (style) => {
    root.dataset.punctuation = punctuationStyles.has(style) ? style : defaultPunctuation;
    document.querySelectorAll("[data-punctuation-option]").forEach((btn) => {
      const active = btn.dataset.punctuationOption === root.dataset.punctuation;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-pressed", String(active));
    });
  };
  document.querySelectorAll("[data-punctuation-option]").forEach((btn) => {
    btn.addEventListener("click", () => {
      applyPunctuation(btn.dataset.punctuationOption);
      writePref("folia-punctuation", root.dataset.punctuation);
    });
  });
  applyPunctuation(readPref("folia-punctuation"));

  const applyTypeset = (mode) => {
    root.dataset.typeset = typesetModes.has(mode) ? mode : defaultTypeset;
    document.querySelectorAll("[data-typeset-option]").forEach((btn) => {
      const active = btn.dataset.typesetOption === root.dataset.typeset;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-pressed", String(active));
    });
  };
  document.querySelectorAll("[data-typeset-option]").forEach((btn) => {
    btn.addEventListener("click", () => {
      applyTypeset(btn.dataset.typesetOption);
      writePref("folia-typeset", root.dataset.typeset);
    });
  });
  applyTypeset(readPref("folia-typeset"));
  applyTheme(pageTheme || readPref("folia-theme", "hoshino-theme") || defaultTheme);
  applyUnits(currentUnits);
  applyFont(pageFont || readPref("folia-font") || defaultFont);
  applyFontSize(currentFontSize);
  applyScale(readPref("folia-scale") || defaultScale);
  applyTemplates(currentTemplates);
  window.FoliaTypeset?.observe();

  themeBtn?.addEventListener("click", (e) => {
    e.stopPropagation();
    setAppearanceOpen(!themeMenu?.classList.contains("open"));
  });
  themeMenu?.addEventListener("click", (e) => {
    e.stopPropagation();
  });
  document.addEventListener("click", () => setAppearanceOpen(false));

  document.querySelectorAll("[data-theme-option]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.dataset.themeOption;
      if (!id) return;
      writePref("folia-theme", id);
      applyTheme(id);
      syncActivePreset();
    });
  });

  document.querySelectorAll("[data-surface-option]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.dataset.surfaceOption;
      if (!id || !SURFACE_PRESET_UNITS[id]) return;
      const presetUnits = { ...SURFACE_PRESET_UNITS[id] };
      writePref("folia-surface", id);
      writePref("folia-units", JSON.stringify(presetUnits));
      applyUnits(presetUnits);
      syncActivePreset();
    });
  });

  const bindUnitButtons = (selector, dataKey, unitKey) => {
    document.querySelectorAll(selector).forEach((btn) => {
      btn.addEventListener("click", () => {
        const val = btn.dataset[dataKey];
        if (!val) return;
        const nextUnits = { ...currentUnits, [unitKey]: val };
        applyUnits(nextUnits);
        writePref("folia-units", JSON.stringify(currentUnits));
        writePref("folia-surface", detectMatchingSurface(currentUnits));
        syncActivePreset();
      });
    });
  };

  bindUnitButtons("[data-unit-callout-option]", "unitCalloutOption", "callout");
  bindUnitButtons("[data-unit-math-option]", "unitMathOption", "mathEnv");
  bindUnitButtons("[data-unit-timeline-option]", "unitTimelineOption", "timeline");
  bindUnitButtons("[data-unit-container-option]", "unitContainerOption", "container");
  bindUnitButtons("[data-unit-wikilink-option]", "unitWikilinkOption", "wikilink");

  document.querySelectorAll("[data-font-option]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.dataset.fontOption;
      if (!id) return;
      writePref("folia-font", id);
      applyFont(id);
      syncActivePreset();
    });
  });

  document.querySelectorAll("[data-fontsize-slider]").forEach((slider) => {
    slider.addEventListener("input", () => {
      if (!(slider instanceof HTMLInputElement)) return;
      const next = clampFontSize(slider.value);
      writePref("folia-font-size", String(next));
      applyFontSize(next);
    });
  });

  document.querySelectorAll("[data-fontsize-step]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const delta = Number(btn.dataset.fontsizeStep);
      if (!Number.isFinite(delta)) return;
      const next = clampFontSize(currentFontSize + delta);
      writePref("folia-font-size", String(next));
      applyFontSize(next);
    });
  });

  document.querySelectorAll("[data-scale-option]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.dataset.scaleOption;
      if (!id) return;
      writePref("folia-scale", id);
      applyScale(id);
      syncActivePreset();
    });
  });

  document.querySelectorAll("[data-math-title-option]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.dataset.mathTitleOption;
      if (!id) return;
      writePref("folia-math-title", id);
      currentTemplates = { ...currentTemplates, mathTitle: "" };
      saveTemplates(currentTemplates);
      applyMathTitle(id);
      applyTemplates(currentTemplates);
    });
  });

  const resetAllAppearance = () => {
    removePref("folia-theme");
    removePref("hoshino-theme");
    removePref("folia-surface");
    removePref("folia-typeset");
    applyTypeset(defaultTypeset);
    removePref("folia-punctuation");
    applyPunctuation(defaultPunctuation);
    removePref("folia-units");
    removePref("folia-font");
    removePref("folia-font-size");
    removePref("folia-scale");
    removePref("folia-math-title");
    removePref("folia-templates");
    currentMathTitlePreset = defaultMathTitle;
    currentTemplates = { ...defaultTemplates };
    applyTheme(pageTheme || defaultTheme);
    applyUnits(defaultUnits);
    applyFont(pageFont || defaultFont);
    applyFontSize(defaultFontSize);
    applyScale(defaultScale);
    applyTemplates(currentTemplates);
    showToast("已恢复默认外观与模板");
  };

  document.getElementById("appearance-reset")?.addEventListener("click", resetAllAppearance);
  document.getElementById("template-reset")?.addEventListener("click", resetAllAppearance);

  const setImportBoxOpen = (open) => {
    if (!tplImportBox) return;
    tplImportBox.hidden = !open;
    tplImportBox.classList.toggle("open", open);
    tplImportToggle?.setAttribute("aria-expanded", open ? "true" : "false");
    if (tplImportError) tplImportError.textContent = "";
    if (open && tplImportInput instanceof HTMLTextAreaElement) {
      tplImportInput.focus();
    }
  };

  const openTemplateStudio = () => {
    setAppearanceOpen(false);
    if (!templateBackdrop) return;
    syncTemplateControls(currentTemplates);
    if (tplImportError) tplImportError.textContent = "";
    templateBackdrop.classList.add("open");
    document.getElementById("template-close")?.focus({ preventScroll: true });
  };

  const closeTemplateStudio = () => {
    if (!templateBackdrop || !templateBackdrop.classList.contains("open")) return;
    templateBackdrop.classList.remove("open");
    setImportBoxOpen(false);
  };

  document.getElementById("template-studio-open")?.addEventListener("click", openTemplateStudio);
  document.getElementById("template-close")?.addEventListener("click", closeTemplateStudio);
  templateBackdrop?.addEventListener("click", (e) => {
    if (e.target === templateBackdrop) closeTemplateStudio();
  });

  document.querySelectorAll("[data-preset-id]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.dataset.presetId;
      const preset = id ? TEMPLATE_PRESETS[id] : null;
      if (!preset) return;
      const presetUnits = { ...(SURFACE_PRESET_UNITS[preset.surface] || SURFACE_PRESET_UNITS.editorial) };
      writePref("folia-theme", preset.theme);
      writePref("folia-surface", preset.surface);
      writePref("folia-units", JSON.stringify(presetUnits));
      writePref("folia-font", preset.font);
      writePref("folia-scale", preset.scale);
      writePref("folia-math-title", preset.mathTitle);
      currentMathTitlePreset = preset.mathTitle;
      currentTemplates = { ...preset.templates };
      saveTemplates(currentTemplates);
      applyTheme(preset.theme);
      applyUnits(presetUnits);
      applyFont(preset.font);
      applyScale(preset.scale);
      applyTemplates(currentTemplates);
      showToast(`已切换预设：${preset.label}`);
    });
  });

  document.querySelectorAll("[data-tpl-locale]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const locale = btn.dataset.tplLocale;
      if (!locale || !VALID_MATH_LOCALES.has(locale)) return;
      currentTemplates = { ...currentTemplates, mathLocale: locale };
      saveTemplates(currentTemplates);
      applyTemplates(currentTemplates);
    });
  });

  tplMathLabelInput?.addEventListener("input", () => {
    if (!(tplMathLabelInput instanceof HTMLInputElement)) return;
    currentTemplates = {
      ...currentTemplates,
      mathLabel: tplMathLabelInput.value.slice(0, MAX_TPL_LEN),
    };
    saveTemplates(currentTemplates);
    applyTemplates(currentTemplates);
  });

  tplMathTitleInput?.addEventListener("input", () => {
    if (!(tplMathTitleInput instanceof HTMLInputElement)) return;
    currentTemplates = {
      ...currentTemplates,
      mathTitle: tplMathTitleInput.value.slice(0, MAX_TPL_LEN),
    };
    saveTemplates(currentTemplates);
    applyTemplates(currentTemplates);
  });

  tplCalloutHeaderInput?.addEventListener("input", () => {
    if (!(tplCalloutHeaderInput instanceof HTMLInputElement)) return;
    currentTemplates = {
      ...currentTemplates,
      calloutHeader: tplCalloutHeaderInput.value.slice(0, MAX_TPL_LEN),
    };
    saveTemplates(currentTemplates);
    applyTemplates(currentTemplates);
  });

  tplQedSymbolInput?.addEventListener("input", () => {
    if (!(tplQedSymbolInput instanceof HTMLInputElement)) return;
    currentTemplates = {
      ...currentTemplates,
      qedSymbol: tplQedSymbolInput.value.slice(0, MAX_TPL_LEN),
    };
    saveTemplates(currentTemplates);
    applyTemplates(currentTemplates);
  });

  document.querySelectorAll("[data-tpl-qed]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const sym = btn.dataset.tplQed;
      if (!sym) return;
      currentTemplates = { ...currentTemplates, qedSymbol: sym };
      saveTemplates(currentTemplates);
      applyTemplates(currentTemplates);
    });
  });

  document.querySelectorAll("[data-tpl-date]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const fmt = btn.dataset.tplDate;
      if (!fmt || !VALID_DATE_FORMATS.has(fmt)) return;
      currentTemplates = { ...currentTemplates, dateFormat: fmt };
      saveTemplates(currentTemplates);
      applyTemplates(currentTemplates);
    });
  });

  document.querySelectorAll("[data-tpl-numeral]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const numeral = btn.dataset.tplNumeral;
      if (!numeral || !VALID_MATH_NUMERALS.has(numeral)) return;
      currentTemplates = { ...currentTemplates, mathNumeral: numeral };
      saveTemplates(currentTemplates);
      applyTemplates(currentTemplates);
    });
  });

  const buildExportPayload = () => {
    const matched = detectMatchingSurface(currentUnits);
    return {
      theme: root.dataset.theme || defaultTheme,
      mode: root.dataset.mode === "dark" ? "dark" : "light",
      appearance: {
        surface: matched === "custom" ? defaultSurface : matched,
        typeset: root.dataset.typeset,
        punctuation: root.dataset.punctuation,
        units: {
          callout: currentUnits.callout,
          mathEnv: currentUnits.mathEnv,
          timeline: currentUnits.timeline,
          container: currentUnits.container,
          wikilink: currentUnits.wikilink,
        },
        font: root.dataset.font || defaultFont,
        fontSize: currentFontSize,
        scale: root.dataset.scale || defaultScale,
        mathTitle: currentMathTitlePreset,
        templates: {
          mathLocale: currentTemplates.mathLocale,
          mathNumeral: currentTemplates.mathNumeral,
          mathLabel: currentTemplates.mathLabel,
          mathTitle: currentTemplates.mathTitle,
          calloutHeader: currentTemplates.calloutHeader,
          qedSymbol: currentTemplates.qedSymbol,
          dateFormat: currentTemplates.dateFormat,
        },
      },
    };
  };

  const buildSiteConfigSnippet = () => {
    const p = buildExportPayload();
    const u = p.appearance.units;
    const t = p.appearance.templates;
    const q = (v) => JSON.stringify(v);
    return [
      `defaultTheme: ${q(p.theme)},`,
      `appearance: {`,
      `  surface: ${q(p.appearance.surface)},`,
      `  typeset: ${q(p.appearance.typeset)},`,
      `  punctuation: ${q(p.appearance.punctuation)},`,
      `  units: {`,
      `    callout: ${q(u.callout)},`,
      `    mathEnv: ${q(u.mathEnv)},`,
      `    timeline: ${q(u.timeline)},`,
      `    container: ${q(u.container)},`,
      `    wikilink: ${q(u.wikilink)},`,
      `  },`,
      `  font: ${q(p.appearance.font)},`,
      `  fontSize: ${p.appearance.fontSize},`,
      `  scale: ${q(p.appearance.scale)},`,
      `  mathTitle: ${q(p.appearance.mathTitle)},`,
      `  templates: {`,
      `    mathLocale: ${q(t.mathLocale)},`,
      `    mathNumeral: ${q(t.mathNumeral)},`,
      `    mathLabel: ${q(t.mathLabel)},`,
      `    mathTitle: ${q(t.mathTitle)},`,
      `    calloutHeader: ${q(t.calloutHeader)},`,
      `    qedSymbol: ${q(t.qedSymbol)},`,
      `    dateFormat: ${q(t.dateFormat)},`,
      `  },`,
      `},`,
    ].join("\n");
  };

  document.getElementById("template-copy-json")?.addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    const json = JSON.stringify(buildExportPayload(), null, 2);
    if (await copyText(json)) {
      if (btn instanceof HTMLButtonElement) flashCopyButton(btn);
      showToast("已复制预设 JSON");
    } else {
      showToast("复制失败，请检查剪贴板权限");
    }
  });

  document.getElementById("template-copy-config")?.addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    const snippet = buildSiteConfigSnippet();
    if (await copyText(snippet)) {
      if (btn instanceof HTMLButtonElement) flashCopyButton(btn);
      showToast("已复制 site.config.ts 配置片段");
    } else {
      showToast("复制失败，请检查剪贴板权限");
    }
  });

  tplImportToggle?.addEventListener("click", () => {
    const isOpen = Boolean(tplImportBox && !tplImportBox.hidden);
    setImportBoxOpen(!isOpen);
  });

  const showImportError = (msg) => {
    if (tplImportError) tplImportError.textContent = msg;
  };

  const isPlainObject = (v) => Boolean(v && typeof v === "object" && !Array.isArray(v));

  document.getElementById("template-import-apply")?.addEventListener("click", () => {
    if (!(tplImportInput instanceof HTMLTextAreaElement)) return;
    const raw = tplImportInput.value.trim();
    if (!raw) {
      showImportError("请先粘贴预设 JSON");
      return;
    }

    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      showImportError("JSON 语法错误，请检查引号与括号");
      return;
    }

    if (!isPlainObject(parsed)) {
      showImportError("导入内容必须是 JSON 对象");
      return;
    }

    if (parsed.appearance !== undefined && !isPlainObject(parsed.appearance)) {
      showImportError("appearance 字段必须是对象");
      return;
    }

    const appObj = parsed.appearance !== undefined ? parsed.appearance : parsed;
    const next = {};
    let recognizedCount = 0;

    if (parsed.theme !== undefined) {
      if (typeof parsed.theme !== "string" || !validThemes.has(parsed.theme)) {
        showImportError("无效的色板 theme");
        return;
      }
      next.theme = parsed.theme;
      recognizedCount++;
    }

    if (parsed.mode !== undefined) {
      if (typeof parsed.mode !== "string" || !VALID_MODES.has(parsed.mode)) {
        showImportError("无效的明暗模式 mode（仅支持 light / dark）");
        return;
      }
      next.mode = parsed.mode;
      recognizedCount++;
    }

    if (appObj.punctuation !== undefined) {
      if (!punctuationStyles.has(appObj.punctuation)) {
        showImportError("无效的标点风格 punctuation");
        return;
      }
      next.punctuation = appObj.punctuation;
      recognizedCount++;
    }
    if (appObj.typeset !== undefined) {
      if (!typesetModes.has(appObj.typeset)) {
        showImportError("无效的精排模式 typeset");
        return;
      }
      next.typeset = appObj.typeset;
      recognizedCount++;
    }
    if (appObj.surface !== undefined) {
      if (typeof appObj.surface !== "string" || !VALID_SURFACES.has(appObj.surface)) {
        showImportError("无效的版面模板 surface");
        return;
      }
      next.surface = appObj.surface;
      recognizedCount++;
    }

    if (appObj.units !== undefined) {
      if (!isPlainObject(appObj.units)) {
        showImportError("units 字段必须是对象");
        return;
      }
      const rawUnits = appObj.units;
      const nextUnits = {};
      if (rawUnits.callout !== undefined) {
        if (typeof rawUnits.callout !== "string" || !VALID_CALLOUT_UNITS.has(rawUnits.callout)) {
          showImportError("无效的提示卡片样式 units.callout");
          return;
        }
        nextUnits.callout = rawUnits.callout;
        recognizedCount++;
      }
      if (rawUnits.mathEnv !== undefined) {
        if (typeof rawUnits.mathEnv !== "string" || !VALID_MATH_UNITS.has(rawUnits.mathEnv)) {
          showImportError("无效的数学环境样式 units.mathEnv");
          return;
        }
        nextUnits.mathEnv = rawUnits.mathEnv;
        recognizedCount++;
      }
      if (rawUnits.timeline !== undefined) {
        if (typeof rawUnits.timeline !== "string" || !VALID_TIMELINE_UNITS.has(rawUnits.timeline)) {
          showImportError("无效的时间线样式 units.timeline");
          return;
        }
        nextUnits.timeline = rawUnits.timeline;
        recognizedCount++;
      }
      if (rawUnits.container !== undefined) {
        if (typeof rawUnits.container !== "string" || !VALID_CONTAINER_UNITS.has(rawUnits.container)) {
          showImportError("无效的通用容器样式 units.container");
          return;
        }
        nextUnits.container = rawUnits.container;
        recognizedCount++;
      }
      if (rawUnits.wikilink !== undefined) {
        if (typeof rawUnits.wikilink !== "string" || !VALID_WIKILINK_UNITS.has(rawUnits.wikilink)) {
          showImportError("无效的双链样式 units.wikilink");
          return;
        }
        nextUnits.wikilink = rawUnits.wikilink;
        recognizedCount++;
      }
      next.units = nextUnits;
    }

    if (appObj.font !== undefined) {
      if (typeof appObj.font !== "string" || !VALID_FONTS.has(appObj.font)) {
        showImportError("无效的正文字体 font");
        return;
      }
      next.font = appObj.font;
      recognizedCount++;
    }

    if (appObj.fontSize !== undefined) {
      if (
        typeof appObj.fontSize !== "number" ||
        !Number.isFinite(appObj.fontSize) ||
        appObj.fontSize < MIN_FONT_SIZE ||
        appObj.fontSize > MAX_FONT_SIZE
      ) {
        showImportError(`无效的正文字号 fontSize（范围 ${MIN_FONT_SIZE}–${MAX_FONT_SIZE}）`);
        return;
      }
      next.fontSize = clampFontSize(appObj.fontSize);
      recognizedCount++;
    }

    if (appObj.scale !== undefined) {
      if (typeof appObj.scale !== "string" || !VALID_SCALES.has(appObj.scale)) {
        showImportError("无效的排版舒展度 scale");
        return;
      }
      next.scale = appObj.scale;
      recognizedCount++;
    }

    if (appObj.mathTitle !== undefined) {
      if (typeof appObj.mathTitle !== "string" || !VALID_MATH_TITLES.has(appObj.mathTitle)) {
        showImportError("无效的定理标题样式 mathTitle");
        return;
      }
      next.mathTitle = appObj.mathTitle;
      recognizedCount++;
    }

    if (appObj.templates !== undefined) {
      if (!isPlainObject(appObj.templates)) {
        showImportError("templates 字段必须是对象");
        return;
      }
      const rawTpl = appObj.templates;
      const nextTpl = {};
      if (rawTpl.mathLocale !== undefined) {
        if (typeof rawTpl.mathLocale !== "string" || !VALID_MATH_LOCALES.has(rawTpl.mathLocale)) {
          showImportError("无效的数学环境语言 mathLocale（支持 zh / en / la）");
          return;
        }
        nextTpl.mathLocale = rawTpl.mathLocale;
        recognizedCount++;
      }
      if (rawTpl.mathNumeral !== undefined) {
        if (typeof rawTpl.mathNumeral !== "string" || !VALID_MATH_NUMERALS.has(rawTpl.mathNumeral)) {
          showImportError("无效的编号数字 mathNumeral（支持 arabic / roman / roman-lower）");
          return;
        }
        nextTpl.mathNumeral = rawTpl.mathNumeral;
        recognizedCount++;
      }
      if (rawTpl.dateFormat !== undefined) {
        if (typeof rawTpl.dateFormat !== "string" || !VALID_DATE_FORMATS.has(rawTpl.dateFormat)) {
          showImportError("无效的日期格式 dateFormat（支持 iso / zh / dot / en）");
          return;
        }
        nextTpl.dateFormat = rawTpl.dateFormat;
        recognizedCount++;
      }
      for (const field of ["mathLabel", "mathTitle", "calloutHeader", "qedSymbol"]) {
        if (rawTpl[field] !== undefined) {
          if (typeof rawTpl[field] !== "string") {
            showImportError(`模板字段 ${field} 必须是字符串`);
            return;
          }
          if (rawTpl[field].length > MAX_TPL_LEN) {
            showImportError(`模板字段 ${field} 长度不能超过 ${MAX_TPL_LEN} 个字符`);
            return;
          }
          nextTpl[field] = rawTpl[field];
          recognizedCount++;
        }
      }
      next.templates = nextTpl;
    }

    if (recognizedCount === 0) {
      showImportError("未找到可识别的外观或模板配置字段");
      return;
    }

    if (next.mode) {
      writePref("folia-mode", next.mode);
      applyMode(next.mode);
    }
    if (next.theme) {
      writePref("folia-theme", next.theme);
      applyTheme(next.theme);
    }
    if (next.punctuation) {
      applyPunctuation(next.punctuation);
      writePref("folia-punctuation", next.punctuation);
    }
    if (next.typeset) {
      applyTypeset(next.typeset);
      writePref("folia-typeset", next.typeset);
    }
    if (next.surface || next.units) {
      const baseUnits = next.surface
        ? { ...SURFACE_PRESET_UNITS[next.surface] }
        : { ...currentUnits };
      const mergedUnits = { ...baseUnits, ...(next.units || {}) };
      applyUnits(mergedUnits);
      writePref("folia-units", JSON.stringify(currentUnits));
      writePref("folia-surface", detectMatchingSurface(currentUnits));
    }
    if (next.font) {
      writePref("folia-font", next.font);
      applyFont(next.font);
    }
    if (next.fontSize !== undefined) {
      writePref("folia-font-size", String(next.fontSize));
      applyFontSize(next.fontSize);
    }
    if (next.scale) {
      writePref("folia-scale", next.scale);
      applyScale(next.scale);
    }
    if (next.mathTitle) {
      writePref("folia-math-title", next.mathTitle);
      currentMathTitlePreset = next.mathTitle;
      if (!next.templates || next.templates.mathTitle === undefined) {
        currentTemplates = { ...currentTemplates, mathTitle: "" };
      }
    }
    if (next.templates) {
      currentTemplates = { ...currentTemplates, ...next.templates };
    }
    if (next.templates || next.mathTitle) {
      saveTemplates(currentTemplates);
    }

    applyTemplates(currentTemplates);
    tplImportInput.value = "";
    setImportBoxOpen(false);
    showToast("已导入并应用预设");
  });

  // 3. Responsive sidebar toggle (desktop collapse + mobile drawer)
  const menuBtn = document.getElementById("menu-toggle");
  const scrim = document.getElementById("sidebar-scrim");
  const mobileNavMq = window.matchMedia("(max-width: 840px)");
  const syncMenuBtnState = () => {
    if (!menuBtn) return;
    if (mobileNavMq.matches) {
      const open = body.classList.contains("nav-open");
      menuBtn.setAttribute("aria-expanded", open ? "true" : "false");
      menuBtn.title = open ? "收起导航菜单" : "打开导航菜单";
    } else {
      const collapsed = root.dataset.sidebar === "collapsed";
      menuBtn.setAttribute("aria-expanded", collapsed ? "false" : "true");
      menuBtn.title = collapsed ? "展开侧边栏" : "收起侧边栏";
    }
  };
  const closeNav = () => {
    body.classList.remove("nav-open");
    syncMenuBtnState();
  };
  menuBtn?.addEventListener("click", () => {
    if (mobileNavMq.matches) {
      body.classList.toggle("nav-open");
    } else {
      const nextCollapsed = root.dataset.sidebar !== "collapsed";
      if (nextCollapsed) {
        root.dataset.sidebar = "collapsed";
      } else {
        delete root.dataset.sidebar;
      }
      writePref("folia-sidebar", nextCollapsed ? "collapsed" : "expanded");
    }
    syncMenuBtnState();
  });
  scrim?.addEventListener("click", closeNav);
  mobileNavMq.addEventListener?.("change", syncMenuBtnState);
  syncMenuBtnState();

  // 3b. Desktop right-side TOC toggle
  const tocToggleBtn = document.getElementById("toc-toggle");
  const syncTocBtnState = () => {
    if (!tocToggleBtn) return;
    const collapsed = root.dataset.toc === "collapsed";
    tocToggleBtn.setAttribute("aria-expanded", collapsed ? "false" : "true");
    tocToggleBtn.title = collapsed ? "展开本页目录" : "收起本页目录";
  };
  const setTocCollapsed = (collapsed) => {
    if (collapsed) {
      root.dataset.toc = "collapsed";
    } else {
      delete root.dataset.toc;
    }
    writePref("folia-toc", collapsed ? "collapsed" : "expanded");
    syncTocBtnState();
  };
  if (readPref("folia-toc") === "collapsed") {
    root.dataset.toc = "collapsed";
  }
  tocToggleBtn?.addEventListener("click", () => {
    setTocCollapsed(root.dataset.toc !== "collapsed");
  });
  document.querySelectorAll("[data-toc-collapse]").forEach((btn) => {
    btn.addEventListener("click", () => {
      setTocCollapsed(true);
    });
  });
  syncTocBtnState();

  // 4. Sidebar collapsible section groups & nested subpage branches
  const navGroups = Array.from(document.querySelectorAll(".nav-group[data-nav-group]"));
  const navBranches = Array.from(document.querySelectorAll(".nav-branch[data-nav-branch]"));
  if (navGroups.length > 0 || navBranches.length > 0) {
    let navCollapsedMap = {};
    try {
      const raw = readPref("folia-nav-collapsed");
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          navCollapsedMap = parsed;
        }
      }
    } catch {
      navCollapsedMap = {};
    }

    const bindCollapsibleNav = (containerEl, key, toggleBtn) => {
      if (!key || !toggleBtn) return;
      const hasActive = containerEl.dataset.hasActive === "true";
      if (hasActive) {
        containerEl.classList.remove("is-collapsed");
        toggleBtn.setAttribute("aria-expanded", "true");
      } else if (Object.prototype.hasOwnProperty.call(navCollapsedMap, key)) {
        const collapsed = Boolean(navCollapsedMap[key]);
        containerEl.classList.toggle("is-collapsed", collapsed);
        toggleBtn.setAttribute("aria-expanded", collapsed ? "false" : "true");
      }

      toggleBtn.addEventListener("click", () => {
        const collapsed = containerEl.classList.toggle("is-collapsed");
        toggleBtn.setAttribute("aria-expanded", collapsed ? "false" : "true");
        navCollapsedMap[key] = collapsed;
        writePref("folia-nav-collapsed", JSON.stringify(navCollapsedMap));
      });
    };

    for (const groupEl of navGroups) {
      const key = groupEl.dataset.navGroup;
      const toggleBtn = groupEl.querySelector(":scope > .nav-group-toggle");
      bindCollapsibleNav(groupEl, key, toggleBtn);
    }

    for (const branchEl of navBranches) {
      const key = branchEl.dataset.navBranch;
      const toggleBtn =
        branchEl.querySelector(":scope > .nav-branch-row > .nav-branch-toggle") ||
        branchEl.querySelector(":scope > .nav-branch-folder");
      bindCollapsibleNav(branchEl, key, toggleBtn);
    }
  }

  // 5. Mobile collapsible TOC
  const mobileToc = document.getElementById("mobile-toc");
  if (mobileToc) {
    mobileToc.addEventListener("click", (e) => {
      const target = e.target;
      if (target instanceof Element && target.closest("a")) {
        mobileToc.removeAttribute("open");
      }
    });
  }

  // 6. Classical inline notes 〈…〉 toggle
  const notesBtn = document.getElementById("notes-toggle");
  if (notesBtn) {
    const savedNotes = readPref("folia-notes-collapsed", "hoshino-notes-collapsed") === "true";
    if (savedNotes) {
      body.classList.add("notes-collapsed");
      notesBtn.setAttribute("aria-pressed", "true");
    }
    notesBtn.addEventListener("click", () => {
      const collapsed = body.classList.toggle("notes-collapsed");
      writePref("folia-notes-collapsed", String(collapsed));
      notesBtn.setAttribute("aria-pressed", String(collapsed));
    });
    document.addEventListener("click", (e) => {
      if (!body.classList.contains("notes-collapsed")) return;
      const target = e.target;
      if (!(target instanceof Element)) return;
      const noteEl = target.closest("[data-inline-note]");
      if (noteEl) noteEl.classList.toggle("expanded");
    });
  }

  // 7. Sidebar mascot click bubble Easter egg
  const mascotWrap = document.querySelector("[data-mascot]");
  if (mascotWrap) {
    const btn = mascotWrap.querySelector(".mascot-btn");
    const bubble = mascotWrap.querySelector(".mascot-bubble");
    let quotes = [];
    try {
      quotes = JSON.parse(mascotWrap.getAttribute("data-quotes") || "[]");
    } catch {
      quotes = [];
    }
    let idx = 0;
    let hideTimer = null;
    btn?.addEventListener("click", () => {
      if (!bubble || quotes.length === 0) return;
      bubble.textContent = quotes[idx % quotes.length];
      idx++;
      bubble.classList.add("visible");
      btn.classList.remove("boop");
      void btn.offsetWidth;
      btn.classList.add("boop");
      if (hideTimer) clearTimeout(hideTimer);
      hideTimer = setTimeout(() => bubble.classList.remove("visible"), 2800);
    });
  }

  // 8. TOC scroll spy
  let tocObserver = null;
  const bindTocScrollSpy = () => {
    if (tocObserver) {
      tocObserver.disconnect();
      tocObserver = null;
    }
    const tocLinks = Array.from(document.querySelectorAll(".toc-col .toc-item a"));
    if (tocLinks.length > 0 && "IntersectionObserver" in window) {
      const targets = tocLinks
        .map((a) => {
          const id = decodeURIComponent((a.getAttribute("href") || "").slice(1));
          return { link: a, el: document.getElementById(id) };
        })
        .filter((x) => x.el);

      tocObserver = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (entry.isIntersecting) {
              tocLinks.forEach((l) => l.classList.remove("active"));
              const match = targets.find((t) => t.el === entry.target);
              match?.link.classList.add("active");
            }
          }
        },
        { rootMargin: "-72px 0px -70% 0px" },
      );
      targets.forEach((t) => t.el && tocObserver.observe(t.el));
    }
  };
  bindTocScrollSpy();

  // 9. Back-to-top button
  const backToTopBtn = document.getElementById("back-to-top");
  if (backToTopBtn) {
    const updateBackToTop = () => {
      backToTopBtn.classList.toggle("visible", window.scrollY > 480);
    };
    window.addEventListener("scroll", updateBackToTop, { passive: true });
    updateBackToTop();
    backToTopBtn.addEventListener("click", () => {
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  }

  // 10. Code block copy & Math LaTeX copy
  document.addEventListener("click", async (e) => {
    const target = e.target;
    if (!(target instanceof Element)) return;

    const codeBtn = target.closest(".code-copy-btn");
    if (codeBtn instanceof HTMLButtonElement) {
      const block = codeBtn.closest(".code-block");
      const codeEl = block?.querySelector("pre code") || block?.querySelector("pre");
      const text = codeEl?.textContent ?? "";
      if (await copyText(text)) {
        flashCopyButton(codeBtn);
      }
      return;
    }

    const mathBtn = target.closest(".math-copy-btn");
    if (mathBtn instanceof HTMLButtonElement) {
      const mathBlock = mathBtn.closest(".math-block[data-tex]");
      const tex = mathBlock?.getAttribute("data-tex") ?? "";
      if (tex && (await copyText(tex))) {
        flashCopyButton(mathBtn);
        showToast("已复制 LaTeX 源码");
      }
      return;
    }

    const tappedMath = target.closest(".math-block[data-tex]");
    document.querySelectorAll(".math-block.is-active").forEach((el) => {
      if (el !== tappedMath) el.classList.remove("is-active");
    });
    if (tappedMath) {
      tappedMath.classList.toggle("is-active");
    }
  });

  document.addEventListener("dblclick", async (e) => {
    const target = e.target;
    if (!(target instanceof Element)) return;
    const inlineMath = target.closest(".math-inline[data-tex]");
    if (!inlineMath) return;
    const tex = inlineMath.getAttribute("data-tex") ?? "";
    if (tex && (await copyText(tex))) {
      showToast("已复制 LaTeX 源码");
    }
  });

  // 11. Image & Diagram Lightbox
  let lightboxEl = null;
  let lightboxStage = null;
  let lightboxCaption = null;
  let lightboxTrigger = null;

  const ensureLightbox = () => {
    if (lightboxEl) return lightboxEl;
    lightboxEl = document.createElement("div");
    lightboxEl.className = "lightbox-backdrop";
    lightboxEl.setAttribute("role", "dialog");
    lightboxEl.setAttribute("aria-modal", "true");
    lightboxEl.setAttribute("aria-label", "图片与图表预览");
    lightboxEl.innerHTML =
      `<div class="lightbox-content">` +
      `<button class="lightbox-close" type="button" aria-label="关闭预览"><svg class="icon-svg" viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true" focusable="false"><line x1="4" y1="4" x2="12" y2="12" /><line x1="12" y1="4" x2="4" y2="12" /></svg></button>` +
      `<div class="lightbox-stage"></div>` +
      `<div class="lightbox-caption"></div>` +
      `</div>`;
    document.body.appendChild(lightboxEl);
    lightboxStage = lightboxEl.querySelector(".lightbox-stage");
    lightboxCaption = lightboxEl.querySelector(".lightbox-caption");

    lightboxEl.addEventListener("click", (e) => {
      if (e.target === lightboxEl) closeLightbox();
    });
    lightboxEl.querySelector(".lightbox-close")?.addEventListener("click", closeLightbox);
    return lightboxEl;
  };

  const closeLightbox = () => {
    if (!lightboxEl || !lightboxEl.classList.contains("open")) return;
    lightboxEl.classList.remove("open");
    body.classList.remove("lightbox-open");
    if (lightboxStage) {
      lightboxStage.innerHTML = "";
      lightboxStage.classList.remove("is-diagram");
    }
    if (lightboxTrigger instanceof HTMLElement) {
      lightboxTrigger.focus({ preventScroll: true });
    }
    lightboxTrigger = null;
  };

  const openLightbox = (node, captionSource, isDiagram, trigger) => {
    const el = ensureLightbox();
    if (!lightboxStage || !lightboxCaption) return;
    lightboxTrigger = trigger || null;
    lightboxStage.innerHTML = "";
    lightboxStage.classList.toggle("is-diagram", Boolean(isDiagram));
    lightboxStage.appendChild(node);
    lightboxCaption.innerHTML = "";
    let hasCaption = false;
    if (captionSource instanceof Element) {
      const cloned = captionSource.cloneNode(true);
      if (cloned instanceof Element) {
        while (cloned.firstChild) {
          lightboxCaption.appendChild(cloned.firstChild);
        }
        hasCaption = Boolean(lightboxCaption.textContent?.trim());
      }
    } else if (typeof captionSource === "string" && captionSource.trim()) {
      lightboxCaption.textContent = captionSource.trim();
      hasCaption = true;
    }
    lightboxCaption.style.display = hasCaption ? "" : "none";
    el.classList.add("open");
    body.classList.add("lightbox-open");
    el.querySelector(".lightbox-close")?.focus({ preventScroll: true });
  };

  document.addEventListener("click", (e) => {
    const target = e.target;
    if (!(target instanceof Element)) return;

    const diagramCanvas = target.closest(".diagram-frame .diagram-canvas");
    if (diagramCanvas) {
      const svg = diagramCanvas.querySelector("svg");
      if (!svg) return;
      const clone = svg.cloneNode(true);
      if (clone instanceof SVGElement) {
        clone.classList.add("lightbox-svg");
        clone.removeAttribute("style");
        if (!clone.getAttribute("viewBox")) {
          const rect = svg.getBoundingClientRect();
          if (rect.width > 0 && rect.height > 0) {
            clone.setAttribute("viewBox", `0 0 ${rect.width} ${rect.height}`);
          }
        }
      }
      const captionEl = diagramCanvas.closest(".diagram-frame")?.querySelector(".diagram-caption") || "";
      openLightbox(clone, captionEl, true, diagramCanvas);
      return;
    }

    const proseImg = target.closest(".prose img:not(.no-lightbox)");
    if (proseImg instanceof HTMLImageElement) {
      const enlarged = document.createElement("img");
      enlarged.src = proseImg.currentSrc || proseImg.src;
      enlarged.alt = proseImg.alt || "";
      enlarged.className = "lightbox-img";
      const figcaptionEl = proseImg.closest("figure")?.querySelector("figcaption");
      const caption = figcaptionEl || proseImg.alt?.trim() || "";
      openLightbox(enlarged, caption, false, proseImg);
    }
  });

  // 12. WikiLink Hover Preview Card
  const KIND_LABELS = {
    theorem: "定理",
    lemma: "引理",
    proposition: "命题",
    corollary: "推论",
    definition: "定义",
    remark: "注记",
    example: "例",
    problem: "习题",
    proof: "证明",
    solution: "解答",
    heading: "章节",
    page: "笔记",
    encrypted: "加密笔记",
    callout: "批注",
    timeline: "日志",
    anchor: "锚点",
  };

  let previewsData = null;
  let previewsPromise = null;
  let popoverEl = null;
  let popoverOpenTimer = null;
  let popoverCloseTimer = null;
  let activePreviewLink = null;

  const loadPreviews = async () => {
    if (previewsData !== null) return previewsData;
    if (!previewsPromise) {
      previewsPromise = fetch(`${indexBase}link-previews.json`)
        .then((res) => (res.ok ? res.json() : {}))
        .then((data) => {
          previewsData = data && typeof data === "object" ? data : {};
          return previewsData;
        })
        .catch(() => {
          previewsData = {};
          return previewsData;
        });
    }
    return previewsPromise;
  };

  const ensurePopover = () => {
    if (popoverEl) return popoverEl;
    popoverEl = document.createElement("div");
    popoverEl.className = "wikilink-popover";
    popoverEl.setAttribute("role", "tooltip");
    document.body.appendChild(popoverEl);
    popoverEl.addEventListener("mouseenter", () => {
      if (popoverCloseTimer) {
        clearTimeout(popoverCloseTimer);
        popoverCloseTimer = null;
      }
    });
    popoverEl.addEventListener("mouseleave", () => {
      scheduleHidePopover();
    });
    return popoverEl;
  };

  const hidePopoverImmediate = () => {
    if (popoverOpenTimer) {
      clearTimeout(popoverOpenTimer);
      popoverOpenTimer = null;
    }
    if (popoverCloseTimer) {
      clearTimeout(popoverCloseTimer);
      popoverCloseTimer = null;
    }
    activePreviewLink = null;
    popoverEl?.classList.remove("visible");
  };

  const scheduleHidePopover = () => {
    if (popoverOpenTimer) {
      clearTimeout(popoverOpenTimer);
      popoverOpenTimer = null;
    }
    if (popoverCloseTimer) clearTimeout(popoverCloseTimer);
    popoverCloseTimer = setTimeout(() => {
      activePreviewLink = null;
      popoverEl?.classList.remove("visible");
    }, 140);
  };

  const positionPopover = (linkEl, pop) => {
    const rect = linkEl.getBoundingClientRect();
    const margin = 12;
    const gap = 10;
    const popRect = pop.getBoundingClientRect();
    const popW = popRect.width || 310;
    const popH = popRect.height || 120;

    let left = rect.left + rect.width / 2 - popW / 2;
    left = Math.max(margin, Math.min(left, window.innerWidth - popW - margin));

    const spaceBelow = window.innerHeight - rect.bottom;
    const spaceAbove = rect.top;
    let top;
    if (spaceBelow >= popH + gap + margin || spaceBelow >= spaceAbove) {
      top = Math.min(rect.bottom + gap, window.innerHeight - popH - margin);
    } else {
      top = Math.max(margin, rect.top - popH - gap);
    }

    pop.style.left = `${Math.round(left)}px`;
    pop.style.top = `${Math.round(top)}px`;
  };

  const showPopoverForLink = async (linkEl) => {
    const targetId = linkEl.getAttribute("data-target");
    if (!targetId) return;
    const previews = await loadPreviews();
    if (activePreviewLink !== linkEl) return;
    const item = previews?.[targetId];
    if (!item) return;

    const pop = ensurePopover();
    const kindKey = item.kind ? String(item.kind).toLowerCase() : "";
    const kindLabel = kindKey ? KIND_LABELS[kindKey] || item.kind : "";
    const kindHtml = kindLabel
      ? `<span class="wikilink-popover-kind">${escapeHtml(kindLabel)}</span>`
      : "";
    const labelHtml = item.labelHtml
      ? item.labelHtml
      : escapeHtml(item.label || targetId);
    const excerptHtml = item.excerptHtml
      ? `<div class="wikilink-popover-excerpt">${item.excerptHtml}</div>`
      : item.excerpt
        ? `<div class="wikilink-popover-excerpt">${escapeHtml(item.excerpt)}</div>`
        : "";

    pop.innerHTML =
      `<div class="wikilink-popover-meta">` +
      `<span class="wikilink-popover-page">${escapeHtml(item.pageTitle || "")}</span>` +
      kindHtml +
      `</div>` +
      `<div class="wikilink-popover-label">${labelHtml}</div>` +
      excerptHtml;

    window.FoliaTypeset?.applyPunctuation(pop);
    pop.classList.add("visible");
    positionPopover(linkEl, pop);
  };

  const bindWikilinkPreviews = () => {
    if (window.matchMedia("(hover: none)").matches) return;
    const handleEnter = (linkEl) => {
      if (popoverCloseTimer) {
        clearTimeout(popoverCloseTimer);
        popoverCloseTimer = null;
      }
      if (popoverOpenTimer) {
        clearTimeout(popoverOpenTimer);
        popoverOpenTimer = null;
      }
      activePreviewLink = linkEl;
      popoverOpenTimer = setTimeout(() => {
        showPopoverForLink(linkEl);
      }, 180);
    };

    document.querySelectorAll("a.wikilink[data-target]").forEach((link) => {
      if (link.dataset.previewBound === "true") return;
      link.dataset.previewBound = "true";
      link.addEventListener("mouseenter", () => handleEnter(link));
      link.addEventListener("focusin", () => handleEnter(link));
      link.addEventListener("mouseleave", scheduleHidePopover);
      link.addEventListener("focusout", scheduleHidePopover);
    });
  };

  if (!window.matchMedia("(hover: none)").matches) {
    bindWikilinkPreviews();
    window.addEventListener("scroll", hidePopoverImmediate, { passive: true });
  }

  // 13. Timeline Toolbar (sort & month jump)
  const bindTimelineToolbars = () => {
    document.querySelectorAll("[data-timeline-toolbar]").forEach((toolbar) => {
      if (toolbar.dataset.timelineBound === "true") return;
      toolbar.dataset.timelineBound = "true";
      const container = toolbar.closest(".page-timeline, .widget-timeline") || toolbar.parentElement;
      const track =
        container?.querySelector(".timeline-track") ||
        (toolbar.nextElementSibling?.classList.contains("timeline-track")
          ? toolbar.nextElementSibling
          : null);
      if (!track) return;

      const sortBtn = toolbar.querySelector("[data-timeline-sort]");
      if (sortBtn) {
        sortBtn.addEventListener("click", () => {
          const entries = Array.from(track.children).filter((el) =>
            el.classList.contains("timeline-entry"),
          );
          if (entries.length > 1) {
            const frag = document.createDocumentFragment();
            for (let i = entries.length - 1; i >= 0; i--) {
              frag.appendChild(entries[i]);
            }
            track.appendChild(frag);
          }
          const wasPressed = sortBtn.getAttribute("aria-pressed") === "true";
          const nextPressed = !wasPressed;
          sortBtn.setAttribute("aria-pressed", String(nextPressed));
          sortBtn.textContent = nextPressed ? "切换正序 ⇅" : "切换倒序 ⇅";
        });
      }

      const jumpSelect = toolbar.querySelector("[data-timeline-jump]");
      if (jumpSelect instanceof HTMLSelectElement) {
        jumpSelect.addEventListener("change", () => {
          const monthVal = jumpSelect.value;
          if (!monthVal) return;
          const target = Array.from(track.querySelectorAll(".timeline-entry")).find(
            (el) => el.getAttribute("data-month") === monthVal,
          );
          if (target) {
            target.scrollIntoView({ behavior: "smooth", block: "start" });
            target.classList.remove("timeline-flash");
            void target.offsetWidth;
            target.classList.add("timeline-flash");
            if (target._flashTimer) clearTimeout(target._flashTimer);
            target._flashTimer = setTimeout(() => {
              target.classList.remove("timeline-flash");
            }, 1600);
          }
          jumpSelect.selectedIndex = 0;
        });
      }
    });
  };
  bindTimelineToolbars();

  // Re-hydrate dynamic content after encrypted vault pages unlock
  document.addEventListener("folia:vault-unlocked", () => {
    applyTemplates(currentTemplates);
    bindTocScrollSpy();
    bindWikilinkPreviews();
    bindTimelineToolbars();
    window.FoliaTypeset?.refresh(true);
  });

  document.addEventListener("folia:vault-locked", () => {
    if (tocObserver) {
      tocObserver.disconnect();
      tocObserver = null;
    }
    showToast("已重新锁定并清除会话口令");
  });

  // 14. Local search modal (⌘K / /) with token highlighting, heading matches, & keyboard nav
  const backdrop = document.getElementById("search-backdrop");
  const input = document.getElementById("search-input");
  const resultsEl = document.getElementById("search-results");
  let searchData = null;
  let selectedIndex = -1;

  const loadIndex = async () => {
    if (searchData) return searchData;
    try {
      const res = await fetch(`${indexBase}search-index.json`);
      searchData = await res.json();
    } catch {
      searchData = [];
    }
    return searchData;
  };

  const highlightTokens = (text, tokens) => {
    if (!text) return "";
    if (!tokens || tokens.length === 0) return escapeHtml(text);
    const unique = Array.from(new Set(tokens.filter(Boolean))).sort((a, b) => b.length - a.length);
    if (unique.length === 0) return escapeHtml(text);
    const pattern = new RegExp(unique.map(escapeRegex).join("|"), "gi");
    let out = "";
    let lastIndex = 0;
    let match;
    while ((match = pattern.exec(text)) !== null) {
      if (match.index > lastIndex) {
        out += escapeHtml(text.slice(lastIndex, match.index));
      }
      out += `<mark class="search-mark">${escapeHtml(match[0])}</mark>`;
      lastIndex = match.index + match[0].length;
      if (match[0].length === 0) pattern.lastIndex++;
    }
    if (lastIndex < text.length) {
      out += escapeHtml(text.slice(lastIndex));
    }
    return out;
  };

  const updateSelectedResult = (nextIdx) => {
    if (!resultsEl) return;
    const items = Array.from(resultsEl.querySelectorAll(".search-result-item"));
    if (items.length === 0) {
      selectedIndex = -1;
      return;
    }
    selectedIndex = ((nextIdx % items.length) + items.length) % items.length;
    items.forEach((el, i) => {
      el.classList.toggle("selected", i === selectedIndex);
    });
    items[selectedIndex]?.scrollIntoView({ block: "nearest" });
  };

  const renderSearch = (q) => {
    if (!resultsEl || !searchData) return;
    const query = q.trim().toLowerCase();
    if (!query) {
      selectedIndex = -1;
      resultsEl.innerHTML = `<div class="search-empty">输入关键词搜索笔记标题、章节、日期或正文…</div>`;
      return;
    }
    const tokens = query.split(/\s+/).filter(Boolean);
    const hits = [];

    for (const item of searchData) {
      const titleLower = (item.title || "").toLowerCase();
      const subtitleLower = (item.subtitle || "").toLowerCase();
      const tagsLower = Array.isArray(item.tags) ? item.tags.join(" ").toLowerCase() : "";
      const content = item.content || "";
      const contentLower = content.toLowerCase();
      const hay = `${titleLower} ${subtitleLower} ${tagsLower} ${contentLower}`;

      if (tokens.every((t) => hay.includes(t))) {
        let snippet = item.excerpt || "";
        const firstPos = contentLower.indexOf(tokens[0]);
        if (firstPos !== -1) {
          const start = Math.max(0, firstPos - 36);
          const end = Math.min(content.length, firstPos + 110);
          snippet =
            (start > 0 ? "…" : "") +
            content.slice(start, end) +
            (end < content.length ? "…" : "");
        }
        const titleMatched = tokens.every((t) => titleLower.includes(t));
        hits.push({
          rank: titleMatched ? 0 : 2,
          url: item.url,
          titleHtml: highlightTokens(item.title, tokens),
          metaText: item.section,
          badgeText: "",
          snippetHtml: highlightTokens(snippet, tokens),
        });
      }

      if (Array.isArray(item.headings)) {
        for (const h of item.headings) {
          if (!h || !h.id || !h.text) continue;
          const hLower = h.text.toLowerCase();
          const combined = `${titleLower} ${hLower}`;
          if (tokens.every((t) => combined.includes(t)) && tokens.some((t) => hLower.includes(t))) {
            hits.push({
              rank: 1,
              url: `${item.url}#${h.id}`,
              titleHtml: `${highlightTokens(item.title, tokens)} <span class="search-result-sep">›</span> ${highlightTokens(h.text, tokens)}`,
              metaText: item.section,
              badgeText: "章节",
              snippetHtml: item.subtitle ? highlightTokens(item.subtitle, tokens) : "",
            });
          }
        }
      }
    }

    if (hits.length === 0) {
      selectedIndex = -1;
      resultsEl.innerHTML = `<div class="search-empty">没有找到与 “${escapeHtml(q)}” 匹配的笔记</div>`;
      return;
    }

    hits.sort((a, b) => a.rank - b.rank);
    const sliced = hits.slice(0, 20);

    resultsEl.innerHTML = sliced
      .map(
        (hit, idx) =>
          `<a class="search-result-item${idx === 0 ? " selected" : ""}" href="${escapeHtml(hit.url)}" data-result-index="${idx}">` +
          `<div class="search-result-head">` +
          `<span class="search-result-title">${hit.titleHtml}</span>` +
          (hit.badgeText ? `<span class="search-result-badge">${escapeHtml(hit.badgeText)}</span>` : "") +
          (hit.metaText ? `<span class="search-result-section">${escapeHtml(hit.metaText)}</span>` : "") +
          `</div>` +
          (hit.snippetHtml ? `<div class="search-result-snippet">${hit.snippetHtml}</div>` : "") +
          `</a>`,
      )
      .join("");
    selectedIndex = 0;
  };

  resultsEl?.addEventListener("mousemove", (e) => {
    const target = e.target;
    if (!(target instanceof Element)) return;
    const item = target.closest(".search-result-item");
    if (!item) return;
    const idx = Number(item.getAttribute("data-result-index"));
    if (!Number.isNaN(idx) && idx !== selectedIndex) {
      const items = resultsEl.querySelectorAll(".search-result-item");
      items.forEach((el, i) => el.classList.toggle("selected", i === idx));
      selectedIndex = idx;
    }
  });

  resultsEl?.addEventListener("click", (e) => {
    const target = e.target;
    if (target instanceof Element && target.closest(".search-result-item")) {
      closeSearch();
    }
  });

  const openSearch = async () => {
    if (!backdrop || !input) return;
    backdrop.classList.add("open");
    await loadIndex();
    renderSearch(input.value);
    input.focus();
  };

  const closeSearch = () => backdrop?.classList.remove("open");

  document.getElementById("search-trigger")?.addEventListener("click", openSearch);
  backdrop?.addEventListener("click", (e) => {
    if (e.target === backdrop) closeSearch();
  });
  input?.addEventListener("input", () => renderSearch(input.value));

  document.addEventListener("keydown", (e) => {
    const searchOpen = backdrop?.classList.contains("open");
    if (searchOpen) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        updateSelectedResult(selectedIndex + 1);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        updateSelectedResult(selectedIndex - 1);
        return;
      }
      if (e.key === "Enter" && selectedIndex >= 0 && resultsEl) {
        const activeItem = resultsEl.querySelector(".search-result-item.selected");
        const href = activeItem?.getAttribute("href");
        if (href) {
          e.preventDefault();
          closeSearch();
          window.location.href = href;
          return;
        }
      }
    }

    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      closeTemplateStudio();
      openSearch();
    } else if (
      e.key === "/" &&
      !templateBackdrop?.classList.contains("open") &&
      document.activeElement?.tagName !== "INPUT" &&
      document.activeElement?.tagName !== "TEXTAREA" &&
      document.activeElement?.tagName !== "SELECT" &&
      !(document.activeElement instanceof HTMLElement && document.activeElement.isContentEditable)
    ) {
      e.preventDefault();
      openSearch();
    } else if (e.key === "Escape") {
      closeLightbox();
      hidePopoverImmediate();
      closeSearch();
      closeTemplateStudio();
      closeNav();
      setAppearanceOpen(false);
    }
  });
})();
