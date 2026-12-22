import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import type { SiteConfig } from "./types.ts";

/**
 * Copy KaTeX CSS and woff2 math fonts from the engine's node_modules into
 * `<outDir>/assets/katex/` so math rendering is 100% self-hosted.
 */
export function copyKatexAssets(engineRoot: string, outDir: string): void {
  const katexDist = resolve(engineRoot, "node_modules/katex/dist");
  const targetDir = resolve(outDir, "assets/katex");
  const targetFonts = join(targetDir, "fonts");
  mkdirSync(targetFonts, { recursive: true });

  cpSync(join(katexDist, "katex.min.css"), join(targetDir, "katex.min.css"));

  const fontsDir = join(katexDist, "fonts");
  for (const file of readdirSync(fontsDir)) {
    if (file.endsWith(".woff2")) {
      cpSync(join(fontsDir, file), join(targetFonts, file));
    }
  }
}

function resolveFirstExistingDir(explicit: string | undefined, fallbacks: string[]): string {
  if (explicit && existsSync(explicit)) return explicit;
  for (const dir of fallbacks) {
    if (existsSync(dir)) return dir;
  }
  return "";
}

/**
 * Build self-hosted subset WOFF2 fonts (Source Han Serif SC, EB Garamond, and
 * optional LXGW WenKai / Kaiti for upright Chinese italics) when source font
 * files are available locally or in CI. Results are content-hashed in cacheDir.
 */
export function buildSubsetFonts(
  engineRoot: string,
  site: SiteConfig,
  outDir: string,
  cacheDir: string,
  corpusText: string,
  jpCorpusText = "",
): boolean {
  const home = homedir();
  const zhDir = resolveFirstExistingDir(site.fonts.zhSerifSource, [
    join(home, ".local/share/fonts/source-han-serif"),
    join(home, ".fonts/SourceHan"),
  ]);
  const enDir = resolveFirstExistingDir(site.fonts.enSerifDir, [
    join(home, ".local/share/fonts/eb-garamond"),
    join(home, ".fonts/EBGaramond"),
  ]);
  const zhKaiDir = resolveFirstExistingDir(site.fonts.zhKaiDir, [
    join(home, ".local/share/fonts/lxgw-wenkai"),
    join(home, ".fonts/LXGW"),
  ]);

  const jpDir = resolveFirstExistingDir(site.fonts.jpSerifDir, [
    join(home, ".local/share/fonts/source-han-serif-jp"),
    join(home, ".fonts/SourceHanJP"),
    join(home, ".fonts/SourceHan"),
  ]);
  if (!zhDir && !enDir && !zhKaiDir && !(jpDir && jpCorpusText)) {
    return false;
  }

  mkdirSync(cacheDir, { recursive: true });
  const uniqueChars = Array.from(new Set(corpusText)).sort().join("");
  const jpUniqueChars = Array.from(new Set(jpCorpusText)).sort().join("");
  const jpCharsetFile = join(cacheDir, "jp-charset.txt");
  if (jpUniqueChars) writeFileSync(jpCharsetFile, jpUniqueChars, "utf8");
  const scriptPath = resolve(engineRoot, "scripts/subset-fonts.py");
  const scriptHash = existsSync(scriptPath)
    ? createHash("sha256").update(readFileSync(scriptPath, "utf8")).digest("hex").slice(0, 16)
    : "0";

  const cacheKey = createHash("sha256")
    .update(JSON.stringify({ basePath: site.basePath, zhDir, enDir, zhKaiDir, jpDir, scriptHash, uniqueChars, jpUniqueChars }))
    .digest("hex")
    .slice(0, 16);

  const fontCacheRoot = resolve(cacheDir, "fonts-cache", cacheKey);
  const cachedFontsDir = join(fontCacheRoot, "fonts");
  const cachedCssPath = join(fontCacheRoot, "fonts.css");
  const fontsOutDir = resolve(outDir, "fonts");
  const cssOutPath = resolve(outDir, "assets/fonts.css");

  if (existsSync(cachedCssPath) && existsSync(cachedFontsDir)) {
    mkdirSync(fontsOutDir, { recursive: true });
    cpSync(cachedFontsDir, fontsOutDir, { recursive: true });
    cpSync(cachedCssPath, cssOutPath);
    return true;
  }

  const charsetFile = join(cacheDir, "charset.txt");
  writeFileSync(charsetFile, uniqueChars, "utf8");

  const args = [
    scriptPath,
    "--text-file",
    charsetFile,
    "--out-dir",
    cachedFontsDir,
    "--css-out",
    cachedCssPath,
    "--base-path",
    site.basePath,
  ];
  if (zhDir) args.push("--zh-dir", zhDir);
  if (jpDir && jpUniqueChars) args.push("--jp-dir", jpDir, "--jp-text-file", jpCharsetFile);
  if (enDir) args.push("--en-dir", enDir);
  if (zhKaiDir) args.push("--zh-kai-dir", zhKaiDir);

  const candidates: [string, string[]][] = [
    ["uv", ["run", "--no-project", "--with", "fonttools", "--with", "brotli", "python", ...args]],
    ["python3", args],
  ];

  for (const [cmd, cmdArgs] of candidates) {
    try {
      const res = Bun.spawnSync([cmd, ...cmdArgs], {
        stdout: "inherit",
        stderr: "pipe",
      });
      if (res.exitCode === 0 && existsSync(cachedCssPath)) {
        mkdirSync(fontsOutDir, { recursive: true });
        cpSync(cachedFontsDir, fontsOutDir, { recursive: true });
        cpSync(cachedCssPath, cssOutPath);
        return true;
      }
      if (res.exitCode === 2) {
        return false;
      }
    } catch {
      // try next candidate
    }
  }

  return false;
}
