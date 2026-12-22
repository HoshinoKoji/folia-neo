import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { xchacha20poly1305 } from "@noble/ciphers/chacha.js";
import { scrypt, scryptAsync } from "@noble/hashes/scrypt.js";
import yaml from "js-yaml";
import type { PageFrontmatter } from "./types.ts";

export interface ScryptParams {
  N: number;
  r: number;
  p: number;
}

export interface VaultEnvelope {
  v: 1;
  alg: "xchacha20poly1305";
  kdf: "scrypt";
  scrypt: ScryptParams;
  salt: string;
  nonce: string;
  ct: string;
}

export interface SealedSourcePayload {
  meta?: {
    subtitle?: string;
    description?: string;
    tags?: string[];
    bannerCaption?: string;
    macros?: Record<string, string>;
  };
  body: string;
}

export interface EncryptOptions {
  scrypt?: Partial<ScryptParams>;
}

export const DEFAULT_SCRYPT_PARAMS: ScryptParams = {
  N: 16384,
  r: 8,
  p: 1,
};

export const SOURCE_AAD = "folia-neo:v1:source";
export function pageAad(slug: string): string {
  return `folia-neo:v1:page:${slug}`;
}

export const SEALED_MARKER_PREFIX = "<!-- FOLIA-ENCRYPTED:v1";
const SEALED_BLOCK_RE = /^\s*<!--\s*FOLIA-ENCRYPTED:v1\r?\n([\s\S]*?)\r?\n-->\s*$/;

const SENSITIVE_FRONTMATTER_KEYS = [
  "subtitle",
  "description",
  "tags",
  "bannerCaption",
  "macros",
] as const;

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

function randomBytes(len: number): Uint8Array {
  const buf = new Uint8Array(len);
  globalThis.crypto.getRandomValues(buf);
  return buf;
}

export function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(bytes).toString("base64");
  }
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function base64ToBytes(b64: string): Uint8Array {
  const clean = b64.replace(/\s+/g, "");
  if (typeof Buffer !== "undefined") {
    return new Uint8Array(Buffer.from(clean, "base64"));
  }
  const binary = atob(clean);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function wrapBase64(b64: string, width = 76): string {
  const lines: string[] = [];
  for (let i = 0; i < b64.length; i += width) {
    lines.push(b64.slice(i, i + width));
  }
  return lines.join("\n");
}

function normalizeScryptParams(input?: Partial<ScryptParams>): ScryptParams {
  const N = input?.N ?? DEFAULT_SCRYPT_PARAMS.N;
  const r = input?.r ?? DEFAULT_SCRYPT_PARAMS.r;
  const p = input?.p ?? DEFAULT_SCRYPT_PARAMS.p;
  if (!Number.isInteger(N) || N < 1024 || N > 1048576 || (N & (N - 1)) !== 0) {
    throw new Error(`Invalid scrypt N parameter: ${N}`);
  }
  if (!Number.isInteger(r) || r < 1 || r > 64) {
    throw new Error(`Invalid scrypt r parameter: ${r}`);
  }
  if (!Number.isInteger(p) || p < 1 || p > 16) {
    throw new Error(`Invalid scrypt p parameter: ${p}`);
  }
  return { N, r, p };
}

export function validateEnvelope(raw: unknown): VaultEnvelope {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("Invalid vault envelope: expected object");
  }
  const obj = raw as Record<string, unknown>;
  if (obj.v !== 1 || obj.alg !== "xchacha20poly1305" || obj.kdf !== "scrypt") {
    throw new Error("Unsupported vault envelope format or algorithm");
  }
  const scryptRaw = obj.scrypt as Partial<ScryptParams> | undefined;
  const params = normalizeScryptParams(scryptRaw);
  if (typeof obj.salt !== "string" || typeof obj.nonce !== "string" || typeof obj.ct !== "string") {
    throw new Error("Invalid vault envelope fields");
  }
  return {
    v: 1,
    alg: "xchacha20poly1305",
    kdf: "scrypt",
    scrypt: params,
    salt: obj.salt,
    nonce: obj.nonce,
    ct: obj.ct,
  };
}

export function encryptBytes(
  plaintext: Uint8Array,
  passphrase: string,
  aad: string,
  opts?: EncryptOptions,
): VaultEnvelope {
  if (!passphrase) {
    throw new Error("Passphrase must not be empty");
  }
  const params = normalizeScryptParams(opts?.scrypt);
  const salt = randomBytes(16);
  const nonce = randomBytes(24);
  const key = scrypt(encoder.encode(passphrase), salt, {
    N: params.N,
    r: params.r,
    p: params.p,
    dkLen: 32,
  });
  const cipher = xchacha20poly1305(key, nonce, encoder.encode(aad));
  const ct = cipher.encrypt(plaintext);
  return {
    v: 1,
    alg: "xchacha20poly1305",
    kdf: "scrypt",
    scrypt: params,
    salt: bytesToBase64(salt),
    nonce: bytesToBase64(nonce),
    ct: bytesToBase64(ct),
  };
}

export function decryptBytes(
  rawEnvelope: VaultEnvelope,
  passphrase: string,
  aad: string,
): Uint8Array {
  if (!passphrase) {
    throw new Error("Passphrase must not be empty");
  }
  const env = validateEnvelope(rawEnvelope);
  const salt = base64ToBytes(env.salt);
  const nonce = base64ToBytes(env.nonce);
  const ct = base64ToBytes(env.ct);
  const key = scrypt(encoder.encode(passphrase), salt, {
    N: env.scrypt.N,
    r: env.scrypt.r,
    p: env.scrypt.p,
    dkLen: 32,
  });
  const cipher = xchacha20poly1305(key, nonce, encoder.encode(aad));
  return cipher.decrypt(ct);
}

export async function decryptBytesAsync(
  rawEnvelope: VaultEnvelope,
  passphrase: string,
  aad: string,
): Promise<Uint8Array> {
  if (!passphrase) {
    throw new Error("Passphrase must not be empty");
  }
  const env = validateEnvelope(rawEnvelope);
  const salt = base64ToBytes(env.salt);
  const nonce = base64ToBytes(env.nonce);
  const ct = base64ToBytes(env.ct);
  const key = await scryptAsync(encoder.encode(passphrase), salt, {
    N: env.scrypt.N,
    r: env.scrypt.r,
    p: env.scrypt.p,
    dkLen: 32,
  });
  const cipher = xchacha20poly1305(key, nonce, encoder.encode(aad));
  return cipher.decrypt(ct);
}

export function encryptString(
  plaintext: string,
  passphrase: string,
  aad: string,
  opts?: EncryptOptions,
): VaultEnvelope {
  return encryptBytes(encoder.encode(plaintext), passphrase, aad, opts);
}

export function decryptString(
  envelope: VaultEnvelope,
  passphrase: string,
  aad: string,
): string {
  return decoder.decode(decryptBytes(envelope, passphrase, aad));
}

export async function decryptStringAsync(
  envelope: VaultEnvelope,
  passphrase: string,
  aad: string,
): Promise<string> {
  return decoder.decode(await decryptBytesAsync(envelope, passphrase, aad));
}

export function isSealedBody(body: string): boolean {
  return SEALED_BLOCK_RE.test(body);
}

export function parseSealedEnvelope(body: string): VaultEnvelope | null {
  const m = SEALED_BLOCK_RE.exec(body);
  if (!m) return null;
  const b64 = m[1].replace(/\s+/g, "");
  const jsonText = decoder.decode(base64ToBytes(b64));
  return validateEnvelope(JSON.parse(jsonText));
}

export function formatSealedBody(envelope: VaultEnvelope): string {
  const jsonBytes = encoder.encode(JSON.stringify(envelope));
  const wrapped = wrapBase64(bytesToBase64(jsonBytes), 76);
  return `${SEALED_MARKER_PREFIX}\n${wrapped}\n-->\n`;
}

export function splitRawFrontmatter(raw: string): {
  hasFrontmatter: boolean;
  data: Record<string, unknown>;
  body: string;
} {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(raw);
  if (!m) {
    return { hasFrontmatter: false, data: {}, body: raw };
  }
  const parsed = yaml.load(m[1]);
  const data =
    parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? { ...(parsed as Record<string, unknown>) }
      : {};
  return { hasFrontmatter: true, data, body: m[2] };
}

export function serializeMarkdownWithFrontmatter(
  data: Record<string, unknown>,
  body: string,
): string {
  const cleaned: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(data)) {
    if (v !== undefined) cleaned[k] = v;
  }
  const fmYaml = yaml
    .dump(cleaned, {
      lineWidth: 120,
      noRefs: true,
      quotingType: '"',
    })
    .trimEnd();
  const normalizedBody = body.replace(/^\r?\n/, "");
  return `---\n${fmYaml}\n---\n\n${normalizedBody}${normalizedBody.endsWith("\n") ? "" : "\n"}`;
}

/**
 * Seal a Markdown source file in-place format:
 * keeps non-sensitive navigation frontmatter readable and encrypts sensitive
 * frontmatter fields + body into a `<!-- FOLIA-ENCRYPTED:v1 ... -->` block.
 * Idempotent: already-sealed files are returned unchanged.
 */
export function sealMarkdownSource(
  rawMarkdown: string,
  fallbackTitle: string,
  passphrase: string,
  opts?: { markEncrypted?: boolean; scrypt?: Partial<ScryptParams> },
): { content: string; alreadySealed: boolean } {
  const { data, body } = splitRawFrontmatter(rawMarkdown);
  if (isSealedBody(body)) {
    return { content: rawMarkdown, alreadySealed: true };
  }

  const publicData: Record<string, unknown> = { ...data };
  if (typeof publicData.title !== "string" || !publicData.title.trim()) {
    publicData.title = fallbackTitle;
  }
  if (opts?.markEncrypted) {
    publicData.encrypted = true;
  }

  const secretMeta: NonNullable<SealedSourcePayload["meta"]> = {};
  let hasSecretMeta = false;
  for (const key of SENSITIVE_FRONTMATTER_KEYS) {
    if (publicData[key] !== undefined) {
      (secretMeta as Record<string, unknown>)[key] = publicData[key];
      delete publicData[key];
      hasSecretMeta = true;
    }
  }

  const payload: SealedSourcePayload = hasSecretMeta
    ? { meta: secretMeta, body }
    : { body };
  const envelope = encryptString(JSON.stringify(payload), passphrase, SOURCE_AAD, {
    scrypt: opts?.scrypt,
  });

  return {
    content: serializeMarkdownWithFrontmatter(publicData, formatSealedBody(envelope)),
    alreadySealed: false,
  };
}

/**
 * Unseal a sealed Markdown source file back into editable plaintext Markdown.
 * Idempotent: already-plaintext files are returned unchanged.
 */
export function unsealMarkdownSource(
  rawMarkdown: string,
  passphrase: string,
): { content: string; wasSealed: boolean } {
  const { data, body } = splitRawFrontmatter(rawMarkdown);
  const envelope = parseSealedEnvelope(body);
  if (!envelope) {
    return { content: rawMarkdown, wasSealed: false };
  }

  const decryptedText = decryptString(envelope, passphrase, SOURCE_AAD);
  const payload = JSON.parse(decryptedText) as SealedSourcePayload;
  const mergedData: Record<string, unknown> = { ...data };
  if (payload.meta && typeof payload.meta === "object") {
    for (const key of SENSITIVE_FRONTMATTER_KEYS) {
      if (payload.meta[key] !== undefined) {
        mergedData[key] = payload.meta[key];
      }
    }
  }

  return {
    content: serializeMarkdownWithFrontmatter(mergedData, payload.body ?? ""),
    wasSealed: true,
  };
}

/**
 * Decrypt a sealed Markdown page in memory for `buildSite()`.
 * Plaintext files pass through untouched with `wasSealed: false`.
 */
export function decryptPageForBuild(
  frontmatter: PageFrontmatter,
  body: string,
  passphrase: string,
): { frontmatter: PageFrontmatter; body: string; wasSealed: boolean } {
  const envelope = parseSealedEnvelope(body);
  if (!envelope) {
    return { frontmatter, body, wasSealed: false };
  }
  const decryptedText = decryptString(envelope, passphrase, SOURCE_AAD);
  const payload = JSON.parse(decryptedText) as SealedSourcePayload;
  const merged: PageFrontmatter = { ...frontmatter };
  if (payload.meta && typeof payload.meta === "object") {
    for (const key of SENSITIVE_FRONTMATTER_KEYS) {
      if (payload.meta[key] !== undefined) {
        (merged as unknown as Record<string, unknown>)[key] = payload.meta[key];
      }
    }
  }
  return {
    frontmatter: merged,
    body: typeof payload.body === "string" ? payload.body : "",
    wasSealed: true,
  };
}

/**
 * Resolve vault passphrase from explicit arg, FOLIA_PASSPHRASE env var,
 * or local gitignored `<siteRoot>/.folia-passphrase` file.
 */
export function resolvePassphrase(siteRoot: string, explicit?: string): string | undefined {
  if (explicit && explicit.length > 0) return explicit;
  const envVal = process.env.FOLIA_PASSPHRASE;
  if (envVal && envVal.length > 0) return envVal;
  const keyFile = resolve(siteRoot, ".folia-passphrase");
  if (existsSync(keyFile)) {
    const raw = readFileSync(keyFile, "utf8")
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => line.length > 0 && !line.startsWith("#"));
    if (raw) return raw;
  }
  return undefined;
}
