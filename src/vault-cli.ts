import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, join, relative, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import yaml from "js-yaml";
import { loadSiteConfig } from "./config.ts";
import {
  isSealedBody,
  resolvePassphrase,
  sealMarkdownSource,
  splitRawFrontmatter,
  unsealMarkdownSource,
} from "./crypto.ts";
import type { SectionMeta } from "./types.ts";

export interface VaultFileStatus {
  filePath: string;
  relPath: string;
  encrypted: boolean;
  sealed: boolean;
  inheritedFromSection: boolean;
}

function walkMarkdownFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const results: string[] = [];
  for (const entry of readdirSync(dir)) {
    if (entry.startsWith(".") || entry.startsWith("_")) continue;
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      results.push(...walkMarkdownFiles(full));
    } else if (entry.endsWith(".md")) {
      results.push(full);
    }
  }
  return results.sort();
}

function loadSectionEncryptedMap(contentRoot: string): Map<string, boolean> {
  const map = new Map<string, boolean>();
  if (!existsSync(contentRoot)) return map;

  const walkDirs = (dir: string, prefix: string, parentEncrypted: boolean) => {
    for (const entry of readdirSync(dir)) {
      if (entry.startsWith(".") || entry.startsWith("_")) continue;
      const full = join(dir, entry);
      if (!statSync(full).isDirectory()) continue;
      const relKey = prefix ? `${prefix}/${entry}` : entry;
      const metaPath = join(full, "_section.yaml");
      let encrypted = parentEncrypted;
      if (existsSync(metaPath)) {
        const parsed = (yaml.load(readFileSync(metaPath, "utf8")) as Partial<SectionMeta>) ?? {};
        if (typeof parsed.encrypted === "boolean") {
          encrypted = parsed.encrypted;
        }
      }
      map.set(relKey, encrypted);
      walkDirs(full, relKey, encrypted);
    }
  };

  walkDirs(contentRoot, "", false);
  return map;
}

export function isSectionEncrypted(
  relPath: string,
  sectionEncryptedMap: Map<string, boolean>,
): boolean {
  const normalized = relPath.replace(/\\/g, "/");
  const parts = normalized.split("/");
  if (parts.length <= 1) return false;
  const folderKey = parts.slice(0, -1).join("/");
  return sectionEncryptedMap.get(folderKey) === true;
}

export async function inspectVaultStatus(rootDir: string): Promise<VaultFileStatus[]> {
  const siteRoot = resolve(rootDir);
  const site = await loadSiteConfig(siteRoot);
  const contentRoot = resolve(siteRoot, site.contentDir);
  const sectionMap = loadSectionEncryptedMap(contentRoot);
  const files = walkMarkdownFiles(contentRoot);

  const statuses: VaultFileStatus[] = [];
  for (const filePath of files) {
    const relPath = relative(contentRoot, filePath).replace(/\\/g, "/");
    const raw = readFileSync(filePath, "utf8");
    const { data, body } = splitRawFrontmatter(raw);
    const inheritedFromSection = isSectionEncrypted(relPath, sectionMap);
    const fmEncrypted = data.encrypted;
    const encrypted =
      fmEncrypted === false
        ? false
        : fmEncrypted === true || inheritedFromSection;
    const sealed = isSealedBody(body);

    if (encrypted || sealed) {
      statuses.push({
        filePath,
        relPath,
        encrypted,
        sealed,
        inheritedFromSection,
      });
    }
  }
  return statuses;
}

async function promptHiddenPassphrase(promptText: string): Promise<string> {
  if (!process.stdin.isTTY) {
    throw new Error(
      "Missing vault passphrase. Set FOLIA_PASSPHRASE, create .folia-passphrase, or pass --passphrase.",
    );
  }
  process.stdout.write(promptText);
  let restored = false;
  const restoreEcho = () => {
    if (restored) return;
    restored = true;
    try {
      execFileSync("stty", ["echo"], { stdio: ["inherit", "ignore", "ignore"] });
    } catch {
      // Ignore if stty unavailable
    }
  };
  try {
    execFileSync("stty", ["-echo"], { stdio: ["inherit", "ignore", "ignore"] });
  } catch {
    // Fallback to visible read if stty unavailable
  }
  try {
    const chunks: string[] = [];
    for await (const chunk of process.stdin) {
      const s = Buffer.from(chunk).toString("utf8");
      const nl = s.search(/[\r\n]/);
      if (nl !== -1) {
        chunks.push(s.slice(0, nl));
        break;
      }
      chunks.push(s);
    }
    return chunks.join("");
  } finally {
    restoreEcho();
    process.stdout.write("\n");
  }
}

export interface VaultCliResult {
  sealedCount: number;
  unsealedCount: number;
  skippedCount: number;
  files: string[];
}

export async function runVaultCommand(opts: {
  command: "encrypt" | "decrypt" | "status";
  rootDir: string;
  targets?: string[];
  passphrase?: string;
  strict?: boolean;
}): Promise<VaultCliResult> {
  const siteRoot = resolve(opts.rootDir);
  const site = await loadSiteConfig(siteRoot);
  const contentRoot = resolve(siteRoot, site.contentDir);
  const sectionMap = loadSectionEncryptedMap(contentRoot);

  if (opts.command === "status") {
    const statuses = await inspectVaultStatus(siteRoot);
    const sealedCount = statuses.filter((s) => s.sealed).length;
    const unsealedCount = statuses.filter((s) => s.encrypted && !s.sealed).length;
    return {
      sealedCount,
      unsealedCount,
      skippedCount: 0,
      files: statuses.map((s) => s.relPath),
    };
  }

  let passphrase = resolvePassphrase(siteRoot, opts.passphrase);
  if (!passphrase) {
    passphrase = await promptHiddenPassphrase(
      opts.command === "encrypt" ? "Enter Folia vault passphrase: " : "Enter Folia vault passphrase to decrypt: ",
    );
  }
  if (!passphrase) {
    throw new Error("Vault passphrase cannot be empty.");
  }

  let targetFiles: { filePath: string; relPath: string; explicit: boolean }[] = [];
  if (opts.targets && opts.targets.length > 0) {
    for (const rawTarget of opts.targets) {
      const candidateA = resolve(process.cwd(), rawTarget);
      const candidateB = resolve(siteRoot, rawTarget);
      const candidateC = resolve(contentRoot, rawTarget);
      const resolved = existsSync(candidateA)
        ? candidateA
        : existsSync(candidateB)
          ? candidateB
          : candidateC;
      if (!existsSync(resolved)) {
        throw new Error(`Target file not found: ${rawTarget}`);
      }
      const st = statSync(resolved);
      if (st.isDirectory()) {
        for (const f of walkMarkdownFiles(resolved)) {
          targetFiles.push({
            filePath: f,
            relPath: relative(contentRoot, f).replace(/\\/g, "/"),
            explicit: true,
          });
        }
      } else {
        targetFiles.push({
          filePath: resolved,
          relPath: relative(contentRoot, resolved).replace(/\\/g, "/"),
          explicit: true,
        });
      }
    }
  } else {
    const statuses = await inspectVaultStatus(siteRoot);
    targetFiles = statuses.map((s) => ({
      filePath: s.filePath,
      relPath: s.relPath,
      explicit: false,
    }));
  }

  let sealedCount = 0;
  let unsealedCount = 0;
  let skippedCount = 0;
  const touched: string[] = [];

  for (const item of targetFiles) {
    const raw = readFileSync(item.filePath, "utf8");
    if (opts.command === "encrypt") {
      const inherited = isSectionEncrypted(item.relPath, sectionMap);
      const res = sealMarkdownSource(raw, basename(item.filePath, ".md"), passphrase, {
        markEncrypted: item.explicit && !inherited,
      });
      if (res.alreadySealed) {
        skippedCount++;
      } else {
        writeFileSync(item.filePath, res.content, "utf8");
        sealedCount++;
        touched.push(item.relPath);
      }
    } else {
      const res = unsealMarkdownSource(raw, passphrase);
      if (!res.wasSealed) {
        skippedCount++;
      } else {
        writeFileSync(item.filePath, res.content, "utf8");
        unsealedCount++;
        touched.push(item.relPath);
      }
    }
  }

  return { sealedCount, unsealedCount, skippedCount, files: touched };
}

function parseVaultCliArgs(argv: string[]) {
  let command: "encrypt" | "decrypt" | "status" | undefined;
  let rootDir = ".";
  let passphrase: string | undefined;
  let strict = false;
  const targets: string[] = [];

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!command && (arg === "encrypt" || arg === "decrypt" || arg === "status")) {
      command = arg;
    } else if (arg === "--root" && argv[i + 1]) {
      rootDir = argv[++i];
    } else if (arg.startsWith("--root=")) {
      rootDir = arg.slice("--root=".length);
    } else if (arg === "--passphrase" && argv[i + 1]) {
      passphrase = argv[++i];
    } else if (arg.startsWith("--passphrase=")) {
      passphrase = arg.slice("--passphrase=".length);
    } else if (arg === "--strict") {
      strict = true;
    } else if (arg === "-h" || arg === "--help") {
      console.log(
        [
          "Usage: bun run src/vault-cli.ts <encrypt|decrypt|status> [--root DIR] [--passphrase KEY] [--strict] [files...]",
          "",
          "Commands:",
          "  status   Show sealed/plaintext status of all encrypted notes (exit 1 with --strict if plaintext exists)",
          "  encrypt  Seal plaintext notes marked `encrypted: true` (or explicit target files) in place",
          "  decrypt  Unseal sealed notes in place for local editing",
        ].join("\n"),
      );
      process.exit(0);
    } else if (!arg.startsWith("-")) {
      targets.push(arg);
    }
  }

  return { command, rootDir, passphrase, strict, targets };
}

if (import.meta.main) {
  const args = parseVaultCliArgs(process.argv.slice(2));
  if (!args.command) {
    console.error("Missing command: expected `encrypt`, `decrypt`, or `status`.");
    process.exit(1);
  }

  if (args.command === "status") {
    const statuses = await inspectVaultStatus(args.rootDir);
    if (statuses.length === 0) {
      console.log("[folia-vault] No encrypted notes found.");
      process.exit(0);
    }
    let hasPlaintext = false;
    for (const s of statuses) {
      const state = s.sealed ? "SEALED   🔒" : "PLAINTEXT ⚠";
      if (s.encrypted && !s.sealed) hasPlaintext = true;
      const src = s.inheritedFromSection ? " (section)" : "";
      console.log(`  ${state}  ${s.relPath}${src}`);
    }
    if (args.strict && hasPlaintext) {
      console.error("[folia-vault] Error: unsealed plaintext detected in encrypted notes.");
      process.exit(1);
    }
    process.exit(0);
  }

  try {
    const res = await runVaultCommand({
      command: args.command,
      rootDir: args.rootDir,
      targets: args.targets,
      passphrase: args.passphrase,
      strict: args.strict,
    });
    if (args.command === "encrypt") {
      console.log(
        `[folia-vault] Sealed ${res.sealedCount} file(s), skipped ${res.skippedCount} already-sealed file(s).`,
      );
    } else {
      console.log(
        `[folia-vault] Decrypted ${res.unsealedCount} file(s), skipped ${res.skippedCount} already-plaintext file(s).`,
      );
    }
    for (const f of res.files) {
      console.log(`  • ${f}`);
    }
  } catch (err) {
    console.error(`[folia-vault] ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}
