import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type {
  CalloutSurfaceStyle,
  ContainerSurfaceStyle,
  MathSurfaceStyle,
  SiteConfig,
  SurfacePreset,
  TimelineSurfaceStyle,
  UnitSurfaceConfig,
  UserSiteConfig,
  WikilinkSurfaceStyle,
} from "./types.ts";

export const MIN_FONT_SIZE = 13;
export const MAX_FONT_SIZE = 22;
export const DEFAULT_FONT_SIZE = 16.5;

export const SURFACE_PRESET_UNITS: Record<SurfacePreset, Required<UnitSurfaceConfig>> = {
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

const VALID_CALLOUT_STYLES = new Set<CalloutSurfaceStyle>(["editorial", "boxed", "tinted", "plain"]);
const VALID_MATH_STYLES = new Set<MathSurfaceStyle>(["editorial", "boxed", "tinted", "plain"]);
const VALID_TIMELINE_STYLES = new Set<TimelineSurfaceStyle>(["editorial", "boxed", "tinted"]);
const VALID_CONTAINER_STYLES = new Set<ContainerSurfaceStyle>(["editorial", "boxed", "tinted", "plain"]);
const VALID_WIKILINK_STYLES = new Set<WikilinkSurfaceStyle>(["pill", "underline"]);

export function normalizeFontSize(raw?: number): number {
  if (typeof raw !== "number" || !Number.isFinite(raw)) return DEFAULT_FONT_SIZE;
  const clamped = Math.min(MAX_FONT_SIZE, Math.max(MIN_FONT_SIZE, raw));
  return Math.round(clamped * 2) / 2;
}

export function resolveUnitSurfaces(
  surface: SurfacePreset,
  overrides?: UnitSurfaceConfig,
): Required<UnitSurfaceConfig> {
  const base = SURFACE_PRESET_UNITS[surface] ?? SURFACE_PRESET_UNITS.editorial;
  return {
    callout:
      overrides?.callout && VALID_CALLOUT_STYLES.has(overrides.callout)
        ? overrides.callout
        : base.callout,
    mathEnv:
      overrides?.mathEnv && VALID_MATH_STYLES.has(overrides.mathEnv)
        ? overrides.mathEnv
        : base.mathEnv,
    timeline:
      overrides?.timeline && VALID_TIMELINE_STYLES.has(overrides.timeline)
        ? overrides.timeline
        : base.timeline,
    container:
      overrides?.container && VALID_CONTAINER_STYLES.has(overrides.container)
        ? overrides.container
        : base.container,
    wikilink:
      overrides?.wikilink && VALID_WIKILINK_STYLES.has(overrides.wikilink)
        ? overrides.wikilink
        : base.wikilink,
  };
}

export const defaultMacros: Record<string, string> = {
  "\\R": "\\mathbb{R}",
  "\\N": "\\mathbb{N}",
  "\\Z": "\\mathbb{Z}",
  "\\Q": "\\mathbb{Q}",
  "\\C": "\\mathbb{C}",
  "\\E": "\\mathbb{E}",
  "\\P": "\\mathbb{P}",
  "\\ind": "\\mathbb{1}",
  "\\b": "\\boldsymbol{#1}",
  "\\T": "^{\\top}",
  "\\ip": "\\langle #1, #2 \\rangle",
  "\\norm": "\\left\\lVert #1 \\right\\rVert",
  "\\abs": "\\left\\lvert #1 \\right\\rvert",
  "\\KL": "D_{\\mathrm{KL}}\\left(#1 \\,\\middle\\|\\, #2\\right)",
  "\\diag": "\\operatorname{diag}",
  "\\tr": "\\operatorname{tr}",
  "\\softmax": "\\operatorname{softmax}",
  "\\Var": "\\operatorname{Var}",
  "\\gets": "\\leftarrow",
};

export const defaultSiteConfig: SiteConfig = {
  title: "Folia Neo",
  subtitle: "Fluid Academic Notes & Mathematical Writing",
  description: "A lightweight Bun-powered fluid static notes engine.",
  lang: "zh-CN",
  basePath: "/",
  privatePrefix: "private",
  defaultTheme: "pastel",
  themes: [
    { id: "pastel", label: "柔雾粉蓝", swatch: ["#5b7fa6", "#c47c94"] },
    { id: "classic", label: "经典藏青", swatch: ["#273c75", "#c23616"] },
    { id: "parchment", label: "暖纸书卷", swatch: ["#6d5a47", "#a6564b"] },
  ],
  appearance: {
    typeset: "off",
    punctuation: "fullwidth",
    surface: "editorial",
    units: { ...SURFACE_PRESET_UNITS.editorial },
    font: "serif",
    fontSize: DEFAULT_FONT_SIZE,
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
  contentDir: "content",
  publicDir: "public",
  outDir: "_site",
  cacheDir: ".cache",
  callouts: {},
  mascot: {
    enabled: true,
    alt: "Folia Neo Mascot",
    label: "Folia Neo",
    sublabel: "Fluid Notes Engine",
    quotes: [
      "Folia Neo · 流式学术笔记本",
      "按 / 或 ⌘K 随时全文检索",
      "支持三层可复用 KaTeX 公式宏",
    ],
  },
  fonts: {
    zhSerifSource: process.env.FONT_ZH_SERIF_DIR,
    enSerifDir: process.env.FONT_EN_SERIF_DIR,
    jpSerifDir: process.env.FONT_JP_SERIF_DIR,
    zhKaiDir: process.env.FONT_ZH_KAI_DIR,
  },
};

export function normalizeBasePath(raw?: string): string {
  if (!raw || raw === "/") return "/";
  const trimmed = raw.replace(/^\/+|\/+$/g, "");
  return `/${trimmed}/`;
}

export function normalizePrivatePrefix(raw?: string): string {
  if (raw === undefined) return defaultSiteConfig.privatePrefix;
  const trimmed = raw.trim().replace(/^\/+|\/+$/g, "");
  return trimmed;
}

export function defineConfig(config: UserSiteConfig): UserSiteConfig {
  return config;
}

export function parseCliArgs(argv: string[]): {
  rootDir: string;
  basePath?: string;
  checkOnly: boolean;
  port?: number;
  passphrase?: string;
  requireSealed: boolean;
} {
  let rootArg = ".";
  let basePath: string | undefined;
  let checkOnly = false;
  let port: number | undefined;
  let passphrase: string | undefined;
  let requireSealed = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--root" && argv[i + 1]) {
      rootArg = argv[++i];
    } else if (arg.startsWith("--root=")) {
      rootArg = arg.slice("--root=".length);
    } else if (arg === "--base-path" && argv[i + 1]) {
      basePath = argv[++i];
    } else if (arg.startsWith("--base-path=")) {
      basePath = arg.slice("--base-path=".length);
    } else if (arg === "--check") {
      checkOnly = true;
    } else if (arg === "--port" && argv[i + 1]) {
      port = Number(argv[++i]);
    } else if (arg.startsWith("--port=")) {
      port = Number(arg.slice("--port=".length));
    } else if (arg === "--passphrase" && argv[i + 1]) {
      passphrase = argv[++i];
    } else if (arg.startsWith("--passphrase=")) {
      passphrase = arg.slice("--passphrase=".length);
    } else if (arg === "--require-sealed") {
      requireSealed = true;
    }
  }

  return {
    rootDir: resolve(process.cwd(), rootArg),
    basePath,
    checkOnly,
    port,
    passphrase,
    requireSealed,
  };
}

/**
 * Dynamically load user site config from `<siteRoot>/site.config.{ts,js,mjs}`.
 * Busts ESM cache on dev reloads via timestamp query string.
 */
export async function loadSiteConfig(
  siteRoot: string,
  basePathOverride?: string,
  bustCache = false,
): Promise<SiteConfig> {
  let userCfg: UserSiteConfig = {};
  for (const name of ["site.config.ts", "site.config.mts", "site.config.js", "site.config.mjs"]) {
    const full = resolve(siteRoot, name);
    if (!existsSync(full)) continue;
    const url = pathToFileURL(full).href + (bustCache ? `?t=${Date.now()}` : "");
    const mod = (await import(url)) as { default?: UserSiteConfig; siteConfig?: UserSiteConfig };
    userCfg = mod.default ?? mod.siteConfig ?? {};
    break;
  }

  const envBase = basePathOverride ?? process.env.SITE_BASE_PATH ?? userCfg.basePath ?? defaultSiteConfig.basePath;

  const mergedMascot =
    userCfg.mascot === false
      ? false
      : {
          ...(defaultSiteConfig.mascot || {}),
          ...(userCfg.mascot || {}),
        };

  const mergedCallouts: Record<string, import("./types.ts").CustomCalloutConfig> = {
    ...(defaultSiteConfig.callouts ?? {}),
  };
  if (userCfg.callouts) {
    for (const [rawKey, cfg] of Object.entries(userCfg.callouts)) {
      const key = rawKey.trim().toLowerCase().replace(/[^a-z0-9_-]/g, "");
      if (!key || !cfg || typeof cfg.label !== "string" || typeof cfg.color !== "string") continue;
      mergedCallouts[key] = cfg;
    }
  }

  const resolvedSurface: SurfacePreset =
    userCfg.appearance?.surface === "boxed" ||
    userCfg.appearance?.surface === "paper" ||
    userCfg.appearance?.surface === "editorial"
      ? userCfg.appearance.surface
      : defaultSiteConfig.appearance.surface;

  return {
    ...defaultSiteConfig,
    ...userCfg,
    basePath: normalizeBasePath(envBase),
    privatePrefix: normalizePrivatePrefix(userCfg.privatePrefix),
    themes: userCfg.themes ?? defaultSiteConfig.themes,
    appearance: {
      typeset: userCfg.appearance?.typeset === "justify" || userCfg.appearance?.typeset === "ragged"
        ? userCfg.appearance.typeset : defaultSiteConfig.appearance.typeset,
      punctuation: userCfg.appearance?.punctuation === "halfwidth" || userCfg.appearance?.punctuation === "fullwidth"
        ? userCfg.appearance.punctuation : defaultSiteConfig.appearance.punctuation,
      surface: resolvedSurface,
      units: resolveUnitSurfaces(resolvedSurface, userCfg.appearance?.units),
      font: userCfg.appearance?.font ?? defaultSiteConfig.appearance.font,
      fontSize: normalizeFontSize(userCfg.appearance?.fontSize),
      scale: userCfg.appearance?.scale ?? defaultSiteConfig.appearance.scale,
      mathTitle: userCfg.appearance?.mathTitle ?? defaultSiteConfig.appearance.mathTitle,
      templates: {
        mathLocale:
          userCfg.appearance?.templates?.mathLocale ??
          defaultSiteConfig.appearance.templates.mathLocale,
        mathNumeral:
          userCfg.appearance?.templates?.mathNumeral ??
          defaultSiteConfig.appearance.templates.mathNumeral,
        mathLabel:
          userCfg.appearance?.templates?.mathLabel ??
          defaultSiteConfig.appearance.templates.mathLabel,
        mathTitle:
          userCfg.appearance?.templates?.mathTitle ??
          defaultSiteConfig.appearance.templates.mathTitle,
        calloutHeader:
          userCfg.appearance?.templates?.calloutHeader ??
          defaultSiteConfig.appearance.templates.calloutHeader,
        qedSymbol:
          userCfg.appearance?.templates?.qedSymbol ??
          defaultSiteConfig.appearance.templates.qedSymbol,
        dateFormat:
          userCfg.appearance?.templates?.dateFormat ??
          defaultSiteConfig.appearance.templates.dateFormat,
      },
    },
    mascot: mergedMascot,
    callouts: mergedCallouts,
    fonts: {
      zhSerifSource:
        userCfg.fonts?.zhSerifSource ?? process.env.FONT_ZH_SERIF_DIR ?? defaultSiteConfig.fonts.zhSerifSource,
      enSerifDir:
        userCfg.fonts?.enSerifDir ?? process.env.FONT_EN_SERIF_DIR ?? defaultSiteConfig.fonts.enSerifDir,
      jpSerifDir: userCfg.fonts?.jpSerifDir ?? process.env.FONT_JP_SERIF_DIR ?? defaultSiteConfig.fonts.jpSerifDir,
      zhKaiDir:
        userCfg.fonts?.zhKaiDir ?? process.env.FONT_ZH_KAI_DIR ?? defaultSiteConfig.fonts.zhKaiDir,
    },
  };
}

/**
 * Dynamically load user global KaTeX macros from `<siteRoot>/macros.{ts,js,mjs}`
 * and merge on top of framework default macros.
 */
export async function loadGlobalMacros(
  siteRoot: string,
  bustCache = false,
): Promise<Record<string, string>> {
  const merged: Record<string, string> = { ...defaultMacros };
  for (const name of ["macros.ts", "macros.mts", "macros.js", "macros.mjs"]) {
    const full = resolve(siteRoot, name);
    if (!existsSync(full)) continue;
    const url = pathToFileURL(full).href + (bustCache ? `?t=${Date.now()}` : "");
    const mod = (await import(url)) as {
      default?: Record<string, string>;
      globalMacros?: Record<string, string>;
    };
    const userMacros = mod.default ?? mod.globalMacros ?? {};
    for (const [k, v] of Object.entries(userMacros)) {
      if (typeof v === "string") {
        merged[k.startsWith("\\") ? k : `\\${k}`] = v;
      }
    }
    break;
  }
  return merged;
}
