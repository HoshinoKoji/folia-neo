export type PageLayout = "doc" | "timeline" | "home";
export type PageVisibility = "public" | "private";

export type TypesetMode = "off" | "justify" | "ragged";
export type PunctuationStyle = "fullwidth" | "halfwidth";
export type SurfacePreset = "editorial" | "boxed" | "paper";
export type CalloutSurfaceStyle = "editorial" | "boxed" | "tinted" | "plain";
export type MathSurfaceStyle = "editorial" | "boxed" | "tinted" | "plain";
export type TimelineSurfaceStyle = "editorial" | "boxed" | "tinted";
export type ContainerSurfaceStyle = "editorial" | "boxed" | "tinted" | "plain";
export type WikilinkSurfaceStyle = "pill" | "underline";
export type FontPreset = "serif" | "sans";
export type TextScalePreset = "compact" | "normal" | "relaxed";
export type MathTitlePreset = "plain" | "dot" | "paren";
export type MathLocale = "zh" | "en" | "la";
export type NumeralStyle = "arabic" | "roman" | "roman-lower";
export type DateFormatPreset = "iso" | "zh" | "dot" | "en";

export interface UnitSurfaceConfig {
  /** Callout cards (`::: note`, `::: claude`, etc.): "editorial" | "boxed" | "tinted" | "plain" */
  callout?: CalloutSurfaceStyle;
  /** Math environments (theorem, definition, problem, etc.): "editorial" | "boxed" | "tinted" | "plain" */
  mathEnv?: MathSurfaceStyle;
  /** Timeline entries & cards: "editorial" | "boxed" | "tinted" */
  timeline?: TimelineSurfaceStyle;
  /** Generic cards, columns, details, home/subpage cards & blockquotes: "editorial" | "boxed" | "tinted" | "plain" */
  container?: ContainerSurfaceStyle;
  /** WikiLink badge presentation: "pill" | "underline" */
  wikilink?: WikilinkSurfaceStyle;
}

export interface RuntimeTemplateConfig {
  /** Language for math environment labels: "zh" | "en" | "la" */
  mathLocale?: MathLocale;
  /** Numeral style for numbered math environments: "arabic" (1) | "roman" (I) | "roman-lower" (i) */
  mathNumeral?: NumeralStyle;
  /** Label template for math environments, e.g. "{label} {num}" or "{label} {num}." */
  mathLabel?: string;
  /** Optional custom title template, e.g. "({title})" or "— {title}". Empty defers to mathTitle preset. */
  mathTitle?: string;
  /** Header template for callouts, e.g. "{label} · {title}" */
  calloutHeader?: string;
  /** Proof terminator symbol, e.g. "□" | "∎" | "■" | "Q.E.D." */
  qedSymbol?: string;
  /** Timeline date display format: "iso" | "zh" | "dot" | "en" */
  dateFormat?: DateFormatPreset;
}

export interface AppearanceDefaults {
  typeset?: TypesetMode;
  punctuation?: PunctuationStyle;
  /** Card & block presentation macro preset: "editorial" | "boxed" | "paper" */
  surface?: SurfacePreset;
  /** Per-unit presentation overrides on top of the surface preset */
  units?: UnitSurfaceConfig;
  /** Default body font family: "serif" | "sans" */
  font?: FontPreset;
  /** Base body font size in px (13–22, default 16.5) */
  fontSize?: number;
  /** Reading density & measure: "compact" | "normal" | "relaxed" */
  scale?: TextScalePreset;
  /** Math environment title formatting: "plain" | "dot" | "paren" */
  mathTitle?: MathTitlePreset;
  /** Runtime semantic template defaults for math environments, callouts, and timeline dates */
  templates?: RuntimeTemplateConfig;
}

export interface ResolvedAppearanceConfig {
  typeset: TypesetMode;
  punctuation: PunctuationStyle;
  surface: SurfacePreset;
  units: Required<UnitSurfaceConfig>;
  font: FontPreset;
  fontSize: number;
  scale: TextScalePreset;
  mathTitle: MathTitlePreset;
  templates: Required<RuntimeTemplateConfig>;
}

export interface ThemeOption {
  id: string;
  label: string;
  swatch: [string, string];
}

export interface MascotConfig {
  enabled?: boolean;
  /** Path relative to site public root (e.g. "/assets/mascot.webp"). Omit to use built-in Folia Neo emblem. */
  image?: string;
  alt?: string;
  label?: string;
  sublabel?: string;
  quotes?: string[];
}

export interface CustomCalloutConfig {
  /** Display badge label shown in callout header */
  label: string;
  /** Light-mode accent color (CSS color value, e.g. "#7c6bc4") */
  color: string;
  /** Optional light-mode soft background color */
  bg?: string;
  /** Optional dark-mode accent color */
  darkColor?: string;
  /** Optional dark-mode soft background color */
  darkBg?: string;
}

export interface SiteConfig {
  title: string;
  subtitle: string;
  description: string;
  lang: string;
  /**
   * Deployed URL prefix (e.g. "/my-notes/" on R2/Worker or GitHub Pages, "/" in local dev).
   * Can be overridden via SITE_BASE_PATH or `--base-path`.
   */
  basePath: string;
  /**
   * URL path prefix used for pages with `visibility: "private"` (default "private",
   * producing URLs under `<basePath>private/...` suitable for Cloudflare Access rules).
   */
  privatePrefix: string;
  defaultTheme: string;
  themes: ThemeOption[];
  /** Default runtime appearance & layout template preferences */
  appearance: ResolvedAppearanceConfig;
  contentDir: string;
  publicDir: string;
  outDir: string;
  cacheDir: string;
  mascot?: MascotConfig | false;
  /** Optional user-defined custom callouts (`::: <key>`) merged on top of built-ins */
  callouts?: Record<string, CustomCalloutConfig>;
  fonts: {
    zhSerifSource?: string;
    enSerifDir?: string;
    jpSerifDir?: string;
    /** Optional CJK Kaiti font directory (e.g. LXGW WenKai) used for Chinese italics instead of faux-slanted serif */
    zhKaiDir?: string;
  };
}

export type UserSiteConfig = Partial<Omit<SiteConfig, "fonts" | "appearance">> & {
  fonts?: Partial<SiteConfig["fonts"]>;
  appearance?: AppearanceDefaults;
};

export interface PageFrontmatter {
  lang?: string;
  title: string;
  subtitle?: string;
  description?: string;
  order?: number;
  date?: string;
  updated?: string;
  tags?: string[];
  layout?: PageLayout;
  /** Override theme for this page: "pastel" | "classic" | "parchment" */
  theme?: string;
  /** Header banner image URL/relative path, "gradient" for soft pastel mesh, or omitted */
  banner?: string;
  /** CSS object-position for banner image, e.g. "center 35%" */
  bannerPosition?: string;
  /** "card" (rounded hero card) or "bleed" (full-width header wash) */
  bannerStyle?: "card" | "bleed";
  /** Optional caption shown subtly on banner */
  bannerCaption?: string;
  /** Hide page from sidebar navigation */
  hidden?: boolean;
  /** Route page under `<basePath><privatePrefix>/...` and exclude it from public navigation/indexes */
  visibility?: PageVisibility;
  /** Encrypt this page in repository source and built HTML output */
  encrypted?: boolean;
  /** Page-local KaTeX macros merged over global + section macros */
  macros?: Record<string, string>;
  /** Custom font style hint ("serif" | "sans") */
  fontStyle?: "serif" | "sans";
  /** Default callout border position on this page ("left" | "top") */
  calloutStyle?: "left" | "top";
  /** Collapse subpages under this folder/parent page by default in sidebar */
  collapsed?: boolean;
  /** Optional parent page slug to nest this page as a subpage */
  parent?: string;
  /** Control automatic subpage index cards on parent pages (default true when children exist) */
  showChildren?: boolean;
}

export interface SectionMeta {
  title: string;
  order: number;
  collapsed?: boolean;
  visibility?: PageVisibility;
  encrypted?: boolean;
  description?: string;
  macros?: Record<string, string>;
}

export interface BreadcrumbItem {
  title: string;
  url?: string;
}

export interface ChildPageSummary {
  title: string;
  url: string;
  description?: string;
  badge?: string;
  childCount?: number;
  visibility?: PageVisibility;
  encrypted?: boolean;
}

export interface TocItem {
  id: string;
  text: string;
  /** Pre-rendered safe HTML when the heading contains inline math */
  html?: string;
  level: number;
  dateLabel?: string;
}

export interface AnchorTarget {
  id: string;
  pageSlug: string;
  pageUrl: string;
  pageTitle: string;
  label: string;
  labelHtml?: string;
  /** Optional semantic kind (e.g. "page", "heading", "theorem", "definition", "callout") */
  kind?: string;
  excerpt?: string;
  excerptHtml?: string;
}

export interface LinkPreviewItem {
  id: string;
  pageSlug: string;
  pageUrl: string;
  pageTitle: string;
  label: string;
  labelHtml?: string;
  kind?: string;
  excerpt: string;
  excerptHtml?: string;
}

export interface BacklinkEntry {
  fromSlug: string;
  fromUrl: string;
  fromTitle: string;
  fromAnchor?: string;
  fromLabel?: string;
  fromLabelHtml?: string;
}

export interface NavItem {
  key: string;
  title: string;
  slug?: string;
  url?: string;
  order: number;
  badge?: string;
  collapsed?: boolean;
  visibility?: PageVisibility;
  encrypted?: boolean;
  children?: NavItem[];
}

export interface NavGroup {
  key: string;
  title: string;
  order: number;
  collapsed?: boolean;
  items: NavItem[];
}

export interface PageRecord {
  filePath: string;
  relPath: string;
  sectionKey: string;
  slug: string;
  url: string;
  frontmatter: PageFrontmatter;
  rawBody: string;
  macros: Record<string, string>;
  html: string;
  toc: TocItem[];
  plainText: string;
  outboundLinks: { targetId: string; fromAnchor?: string; fromLabel?: string; fromLabelHtml?: string }[];
  anchors: AnchorTarget[];
  backlinks: BacklinkEntry[];
  breadcrumbs: BreadcrumbItem[];
  childPages: ChildPageSummary[];
  wordCount: number;
  hasInlineNotes: boolean;
  hasRuby: boolean;
  visibility: PageVisibility;
  encrypted: boolean;
  wasSealed: boolean;
}

export interface EncryptedPagePayload {
  html: string;
  tocHtml: string;
  tocCount: number;
  subtitle?: string;
  tags?: string[];
  wordCount: number;
  hasInlineNotes: boolean;
  hasRuby: boolean;
  bannerCaption?: string;
  backlinksHtml?: string;
}

export interface SearchIndexItem {
  title: string;
  subtitle?: string;
  url: string;
  section: string;
  tags: string[];
  headings: { id: string; text: string }[];
  excerpt: string;
  content: string;
}
