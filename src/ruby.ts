// Keep inline parsing and source-based search/excerpt extraction in sync.
const inlineRuby = /\{([^{}|｜\r\n]+)[|｜]([^{}\r\n]+)\}/y;
// Source excerpts can still contain literal examples or TeX groups.
const excerptPattern = new RegExp(
  /`[^`\n]*`|\$\$[\s\S]*?\$\$|\$[^$\n]+\$/.source + "|" + inlineRuby.source, "g",
);

export function parseRuby(source: string, start: number) {
  if (source[start] !== "{") return;
  inlineRuby.lastIndex = start;
  const match = inlineRuby.exec(source);
  if (!match) return;
  const base = match[1].trim();
  const readings = match[2].split(/[|｜]/).map(part => part.trim());
  if (!base || readings.includes("")) return;
  return { base, readings, length: match[0].length };
}

export function stripRuby(source: string): string {
  return source.replace(excerptPattern, raw => parseRuby(raw, 0)?.base ?? raw);
}
