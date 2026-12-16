import { existsSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import yaml from "js-yaml";

/**
 * Resolve 3-tier macro inheritance for a Markdown file:
 * 1. Framework + site global macros (`baseMacros`)
 * 2. Section-level `_macros.yaml` or `_section.yaml#macros` from content root down to file dir
 * 3. Page-local YAML frontmatter `macros`
 */
export function resolveMacrosForFile(
  contentRoot: string,
  filePath: string,
  baseMacros: Record<string, string>,
  pageMacros?: Record<string, string>,
): Record<string, string> {
  const merged: Record<string, string> = { ...baseMacros };
  const absRoot = resolve(contentRoot);
  const absDir = dirname(resolve(filePath));
  const relDir = relative(absRoot, absDir);
  const segments = relDir && relDir !== "." ? relDir.split("/") : [];

  let cursor = absRoot;
  const dirsToCheck = [absRoot];
  for (const seg of segments) {
    cursor = join(cursor, seg);
    dirsToCheck.push(cursor);
  }

  for (const dir of dirsToCheck) {
    const sectionMetaPath = join(dir, "_section.yaml");
    if (existsSync(sectionMetaPath)) {
      const parsed = yaml.load(readFileSync(sectionMetaPath, "utf8")) as
        | { macros?: Record<string, string> }
        | undefined;
      if (parsed?.macros && typeof parsed.macros === "object") {
        Object.assign(merged, normalizeMacroKeys(parsed.macros));
      }
    }

    const dirMacroPath = join(dir, "_macros.yaml");
    if (existsSync(dirMacroPath)) {
      const parsed = yaml.load(readFileSync(dirMacroPath, "utf8")) as
        | Record<string, string>
        | undefined;
      if (parsed && typeof parsed === "object") {
        Object.assign(merged, normalizeMacroKeys(parsed));
      }
    }
  }

  if (pageMacros && typeof pageMacros === "object") {
    Object.assign(merged, normalizeMacroKeys(pageMacros));
  }

  return merged;
}

function normalizeMacroKeys(input: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(input)) {
    if (typeof value !== "string") continue;
    const normalized = key.startsWith("\\") ? key : `\\${key}`;
    out[normalized] = value;
  }
  return out;
}
