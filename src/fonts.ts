import { cpSync, existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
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

/**
 * Build self-hosted subset WOFF2 fonts (Source Han Serif SC + EB Garamond)
 * when source font files are available locally or in CI.
 */
export function buildSubsetFonts(
  engineRoot: string,
  site: SiteConfig,
  outDir: string,
  cacheDir: string,
  corpusText: string,
): boolean {
  const defaultZhDir = join(homedir(), ".local/share/fonts/source-han-serif");
  const defaultEnDir = join(homedir(), ".local/share/fonts/eb-garamond");

  const zhDir = site.fonts.zhSerifSource ?? (existsSync(defaultZhDir) ? defaultZhDir : "");
  const enDir = site.fonts.enSerifDir ?? (existsSync(defaultEnDir) ? defaultEnDir : "");

  if (!zhDir && !enDir) {
    return false;
  }

  mkdirSync(cacheDir, { recursive: true });
  const uniqueChars = Array.from(new Set(corpusText)).join("");
  const charsetFile = join(cacheDir, "charset.txt");
  writeFileSync(charsetFile, uniqueChars, "utf8");

  const scriptPath = resolve(engineRoot, "scripts/subset-fonts.py");
  const fontsOutDir = resolve(outDir, "fonts");
  const cssOutPath = resolve(outDir, "assets/fonts.css");

  const args = [
    scriptPath,
    "--text-file",
    charsetFile,
    "--out-dir",
    fontsOutDir,
    "--css-out",
    cssOutPath,
    "--base-path",
    site.basePath,
  ];
  if (zhDir) args.push("--zh-dir", zhDir);
  if (enDir) args.push("--en-dir", enDir);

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
      if (res.exitCode === 0 && existsSync(cssOutPath)) {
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
