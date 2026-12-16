export type PageLayout = "doc" | "timeline" | "home";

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

export interface SiteConfig {
  title: string;
  subtitle: string;
  description: string;
  lang: string;
  /**
   * Deployed URL prefix (e.g. "/hoshino-typst-notes/" on R2/Worker, "/" in local dev).
   * Can be overridden via SITE_BASE_PATH or `--base-path`.
   */
  basePath: string;
  defaultTheme: string;
  themes: ThemeOption[];
  contentDir: string;
  publicDir: string;
  outDir: string;
  cacheDir: string;
  mascot?: MascotConfig | false;
  fonts: {
    zhSerifSource?: string;
    enSerifDir?: string;
  };
}

export type UserSiteConfig = Partial<Omit<SiteConfig, "fonts">> & {
  fonts?: Partial<SiteConfig["fonts"]>;
};

export interface PageFrontmatter {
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
  /** Page-local KaTeX macros merged over global + section macros */
  macros?: Record<string, string>;
  /** Custom font style hint ("serif" | "sans") */
  fontStyle?: "serif" | "sans";
  /** Default callout border position on this page ("left" | "top") */
  calloutStyle?: "left" | "top";
}

export interface SectionMeta {
  title: string;
  order: number;
  collapsed?: boolean;
  description?: string;
  macros?: Record<string, string>;
}

export interface TocItem {
  id: string;
  text: string;
  level: number;
  dateLabel?: string;
}

export interface AnchorTarget {
  id: string;
  pageSlug: string;
  pageUrl: string;
  pageTitle: string;
  label: string;
  excerpt?: string;
}

export interface BacklinkEntry {
  fromSlug: string;
  fromUrl: string;
  fromTitle: string;
  fromAnchor?: string;
  fromLabel?: string;
}

export interface NavGroup {
  key: string;
  title: string;
  order: number;
  items: {
    title: string;
    slug: string;
    url: string;
    order: number;
    badge?: string;
  }[];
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
  outboundLinks: { targetId: string; fromAnchor?: string; fromLabel?: string }[];
  anchors: AnchorTarget[];
  backlinks: BacklinkEntry[];
  wordCount: number;
  hasInlineNotes: boolean;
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
