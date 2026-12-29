import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import vm from "node:vm";
import { parseHTML } from "linkedom";
import { buildSite } from "../src/build.ts";
import {
  decryptString,
  decryptStringAsync,
  encryptString,
  isSealedBody,
  pageAad,
  sealMarkdownSource,
  SOURCE_AAD,
  unsealMarkdownSource,
} from "../src/crypto.ts";
import { inspectVaultStatus, runVaultCommand } from "../src/vault-cli.ts";

const FAST_SCRYPT = { N: 1024, r: 8, p: 1 };
const tempDirs: string[] = [];

function makeTempSite(): string {
  const dir = mkdtempSync(join(tmpdir(), "folia-vault-test-"));
  tempDirs.push(dir);
  mkdirSync(join(dir, "content"), { recursive: true });
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("vault crypto core", () => {
  test("round-trips UTF-8 text and rejects wrong passphrase, tampered ciphertext, or mismatched AAD", async () => {
    const secret = "2026 年末秘密信件 · Quisquis te novit, scit quam cara sis.";
    const env = encryptString(secret, "neon-pass-2026", SOURCE_AAD, { scrypt: FAST_SCRYPT });

    expect(decryptString(env, "neon-pass-2026", SOURCE_AAD)).toBe(secret);
    expect(await decryptStringAsync(env, "neon-pass-2026", SOURCE_AAD)).toBe(secret);

    expect(() => decryptString(env, "wrong-pass", SOURCE_AAD)).toThrow();
    expect(() => decryptString(env, "neon-pass-2026", pageAad("other-slug"))).toThrow();

    const tampered = { ...env, ct: `${env.ct.slice(0, -2)}AA` };
    expect(() => decryptString(tampered, "neon-pass-2026", SOURCE_AAD)).toThrow();
  });

  test("seals and unseals Markdown sources idempotently while protecting sensitive frontmatter", () => {
    const raw = `---
title: 写给 2026 年末的你
subtitle: 一封仅限本人的年末长信
description: 绝对不能泄漏的摘要内容
date: "2026-12-22"
tags:
  - 私密
  - 年末回信
macros:
  '\\mysecret': '\\mathcal{S}'
encrypted: true
---

## 秘密章节

正文明文包含公式 $\\mysecret$ 与核心感悟。
`;

    const sealed = sealMarkdownSource(raw, "fallback", "secret-key", { scrypt: FAST_SCRYPT });
    expect(sealed.alreadySealed).toBe(false);
    expect(sealed.content).toContain("title: 写给 2026 年末的你");
    expect(sealed.content).toContain("encrypted: true");
    expect(sealed.content).toContain("<!-- FOLIA-ENCRYPTED:v1");
    expect(sealed.content).not.toContain("一封仅限本人的年末长信");
    expect(sealed.content).not.toContain("绝对不能泄漏的摘要内容");
    expect(sealed.content).not.toContain("年末回信");
    expect(sealed.content).not.toContain("\\mysecret");
    expect(sealed.content).not.toContain("正文明文包含公式");

    // Sealing again must be a strict no-op (no git diff churn)
    const sealedAgain = sealMarkdownSource(sealed.content, "fallback", "secret-key", {
      scrypt: FAST_SCRYPT,
    });
    expect(sealedAgain.alreadySealed).toBe(true);
    expect(sealedAgain.content).toBe(sealed.content);

    // Unsealing restores sensitive frontmatter and body
    const unsealed = unsealMarkdownSource(sealed.content, "secret-key");
    expect(unsealed.wasSealed).toBe(true);
    expect(unsealed.content).toContain("subtitle: 一封仅限本人的年末长信");
    expect(unsealed.content).toContain("description: 绝对不能泄漏的摘要内容");
    expect(unsealed.content).toContain("年末回信");
    expect(unsealed.content).toContain("\\mysecret");
    expect(unsealed.content).toContain("正文明文包含公式");
  });
});

describe("vault CLI, zero-leakage build, and browser unlock flow", () => {
  test("seals section-inherited and frontmatter encrypted notes, enforces strict mode, leaks zero plaintext, and decrypts in browser DOM", async () => {
    const root = makeTempSite();
    const pass = "hakimi-2026-secret";

    writeFileSync(
      join(root, "content/index.md"),
      `---
title: 首页
layout: home
---

欢迎来到测试站，参见 [[letters/2026-letter]]。
`,
    );

    writeFileSync(
      join(root, "content/public-note.md"),
      `---
title: 公开笔记
order: 1
---

这是公开正文，带一个普通锚点 {#pub-anchor}。
`,
    );

    mkdirSync(join(root, "content/letters"), { recursive: true });
    writeFileSync(
      join(root, "content/letters/_section.yaml"),
      `title: 私密信件
order: 2
encrypted: true
`,
    );

    writeFileSync(
      join(root, "content/letters/2026-letter.md"),
      `---
title: 2026 年末回信
subtitle: 仅限本人可见的副标题
description: 机密描述片段
date: "2026-12-22"
tags:
  - 机密标签
macros:
  '\\QEO': '\\mathrm{Q.E.O.}'
---

## 心底的秘密小节 {#secret-heading}

这是高度私密的正文，引用公开锚点 [[pub-anchor]]，并且包含公式 $\\QEO$。
`,
    );

    writeFileSync(
      join(root, "content/hidden-secret.md"),
      `---
title: 隐身绝密页
encrypted: true
hidden: true
---

只有直达链接才能访问的绝密内容。
`,
    );

    // 1. Status detects both section-inherited and frontmatter encrypted plaintext files
    const statusBefore = await inspectVaultStatus(root);
    expect(statusBefore.length).toBe(2);
    expect(statusBefore.every((s) => s.encrypted && !s.sealed)).toBe(true);

    // 2. Missing passphrase fails loudly
    await expect(
      buildSite({ rootDir: root, skipFonts: true, scryptParams: FAST_SCRYPT }),
    ).rejects.toThrow(/FOLIA_PASSPHRASE/);

    // 3. Strict mode rejects unsealed plaintext
    await expect(
      buildSite({
        rootDir: root,
        skipFonts: true,
        passphrase: pass,
        requireSealed: true,
        scryptParams: FAST_SCRYPT,
      }),
    ).rejects.toThrow(/Unsealed plaintext/);

    // 4. Seal all encrypted sources via CLI command
    const encRes = await runVaultCommand({
      command: "encrypt",
      rootDir: root,
      passphrase: pass,
    });
    expect(encRes.sealedCount).toBe(2);
    expect(isSealedBody(readFileSync(join(root, "content/letters/2026-letter.md"), "utf8").split("---")[2]!)).toBe(
      true,
    );

    const statusAfter = await inspectVaultStatus(root);
    expect(statusAfter.every((s) => s.sealed)).toBe(true);

    // 5. Build in strict mode succeeds with zero warnings
    const res = await buildSite({
      rootDir: root,
      skipFonts: true,
      passphrase: pass,
      requireSealed: true,
      scryptParams: FAST_SCRYPT,
    });
    expect(res.warnings).toEqual([]);
    expect(existsSync(join(res.outDir, "assets/vault.js"))).toBe(true);

    // Pure-JS vault bundle must not depend on WebCrypto crypto.subtle (works on HTTP LAN IPs)
    const vaultBundle = readFileSync(join(res.outDir, "assets/vault.js"), "utf8");
    expect(vaultBundle).not.toContain("crypto.subtle");

    // 6. Zero plaintext leakage across HTML, home page, public page backlinks, search-index, link-previews
    const letterHtml = readFileSync(join(res.outDir, "letters/2026-letter/index.html"), "utf8");
    const homeHtml = readFileSync(join(res.outDir, "index.html"), "utf8");
    const publicHtml = readFileSync(join(res.outDir, "public-note/index.html"), "utf8");
    const searchJson = readFileSync(join(res.outDir, "search-index.json"), "utf8");
    const previewsJson = readFileSync(join(res.outDir, "link-previews.json"), "utf8");

    for (const secretSnippet of [
      "仅限本人可见的副标题",
      "机密描述片段",
      "机密标签",
      "心底的秘密小节",
      "高度私密的正文",
      "只有直达链接才能访问的绝密内容",
    ]) {
      expect(letterHtml).not.toContain(secretSnippet);
      expect(homeHtml).not.toContain(secretSnippet);
      expect(publicHtml).not.toContain(secretSnippet);
      expect(searchJson).not.toContain(secretSnippet);
      expect(previewsJson).not.toContain(secretSnippet);
    }

    // Sidebar & home keep title + lock badge for non-hidden encrypted page, and omit hidden encrypted page
    expect(homeHtml).toContain("2026 年末回信");
    expect(homeHtml).toContain("🔒");
    expect(homeHtml).toContain("已加密笔记 · 输入口令解锁阅读");
    expect(homeHtml).not.toContain("隐身绝密页");
    expect(letterHtml).not.toContain("隐身绝密页");

    // Public page sidebar shows encrypted title + lock, while backlinks panel must NOT leak reference from encrypted page
    expect(publicHtml).toContain("2026 年末回信");
    expect(publicHtml).not.toContain("backlinks-panel");

    // Search index excludes encrypted pages completely
    const searchItems = JSON.parse(searchJson) as { url: string }[];
    expect(searchItems.some((i) => i.url.includes("2026-letter"))).toBe(false);
    expect(searchItems.some((i) => i.url.includes("hidden-secret"))).toBe(false);
    expect(searchItems.some((i) => i.url.includes("public-note"))).toBe(true);

    // Link previews omit internal encrypted heading anchors and keep locked placeholder for page slug
    const previews = JSON.parse(previewsJson) as Record<string, { kind?: string; excerpt?: string }>;
    expect(previews["secret-heading"]).toBeUndefined();
    expect(previews["letters/2026-letter"]?.kind).toBe("encrypted");
    expect(previews["letters/2026-letter"]?.excerpt).toContain("已加密笔记");

    // 7. Execute real bundled vault.js + typeset.js in linkedom browser DOM
    const typesetSource = readFileSync(join(res.outDir, "assets/typeset.js"), "utf8");
    const sessionMap = new Map<string, string>();
    const makeDom = (html: string) => {
      const { window, document } = parseHTML(html);
      const storage = {
        getItem: (k: string) => sessionMap.get(k) ?? null,
        setItem: (k: string, v: string) => {
          sessionMap.set(k, String(v));
        },
        removeItem: (k: string) => {
          sessionMap.delete(k);
        },
      };
      Object.defineProperty(window, "sessionStorage", { value: storage, configurable: true });
      const ctx = vm.createContext({
        window,
        document,
        Element: window.Element,
        HTMLElement: window.HTMLElement,
        HTMLInputElement: window.HTMLInputElement,
        HTMLButtonElement: window.HTMLButtonElement,
        HTMLFormElement: window.HTMLFormElement,
        CustomEvent: window.CustomEvent,
        MutationObserver: window.MutationObserver,
        sessionStorage: storage,
        TextEncoder,
        TextDecoder,
        atob,
        btoa,
        crypto: globalThis.crypto,
        performance,
        console,
        setTimeout,
        clearTimeout,
        Uint8Array,
        Uint32Array,
        Int32Array,
        ArrayBuffer,
        DataView,
        Math,
      });
      vm.runInContext(typesetSource, ctx);
      vm.runInContext(vaultBundle, ctx);
      return { window, document };
    };

    const dom1 = makeDom(letterHtml);
    const vaultApi = (dom1.window as unknown as { FoliaVault: { unlock: (p: string, r?: boolean) => Promise<boolean>; lock: () => void } }).FoliaVault;
    expect((dom1.document.getElementById("toc-toggle") as HTMLElement | null)?.hidden).toBe(true);

    // Wrong passphrase stays locked and shows error
    expect(await vaultApi.unlock("wrong-key", true)).toBe(false);
    expect(dom1.document.documentElement.dataset.vaultState).toBe("locked");
    expect(dom1.document.querySelector("[data-vault-error]")?.textContent).toContain("口令不正确");

    // Correct passphrase unlocks HTML, KaTeX, TOC, subtitle, tags, word count, and remembers session
    let unlockedEventFired = false;
    dom1.document.addEventListener("folia:vault-unlocked", () => {
      unlockedEventFired = true;
    });
    expect(await vaultApi.unlock(pass, true)).toBe(true);
    expect(unlockedEventFired).toBe(true);
    expect(dom1.document.documentElement.dataset.vaultState).toBe("unlocked");
    expect(dom1.document.querySelector("[data-vault-body]")?.textContent).toContain("高度私密的正文");
    expect(dom1.document.querySelector("[data-vault-body]")?.innerHTML).toContain("katex");
    expect(dom1.document.querySelector("[data-vault-subtitle]")?.textContent).toBe("仅限本人可见的副标题");
    expect(dom1.document.querySelector("[data-vault-tags]")?.textContent).toContain("机密标签");
    expect(dom1.document.querySelector("[data-vault-toc-list]")?.textContent).toContain("心底的秘密小节");
    expect((dom1.document.getElementById("toc-toggle") as HTMLElement | null)?.hidden).toBe(false);
    expect(dom1.document.querySelector(".shell")?.classList.contains("no-toc")).toBe(false);
    expect(sessionMap.get("folia-vault-passphrase")).toBe(pass);

    // Opening another encrypted page in the same session auto-unlocks silently!
    const hiddenHtml = readFileSync(join(res.outDir, "hidden-secret/index.html"), "utf8");
    const dom2 = makeDom(hiddenHtml);
    await new Promise((r) => setTimeout(r, 80));
    expect(dom2.document.documentElement.dataset.vaultState).toBe("unlocked");
    expect((dom2.document.getElementById("toc-toggle") as HTMLElement | null)?.hidden).toBe(true);
    expect(dom2.document.querySelector("[data-vault-body]")?.textContent).toContain(
      "只有直达链接才能访问的绝密内容",
    );

    // One-click re-lock wipes decrypted body and clears sessionStorage
    const relockBtn = dom2.document.querySelector<HTMLButtonElement>("[data-vault-relock]");
    relockBtn?.click();
    expect(dom2.document.documentElement.dataset.vaultState).toBe("locked");
    expect(dom2.document.querySelector("[data-vault-body]")?.innerHTML).toBe("");
    expect(sessionMap.has("folia-vault-passphrase")).toBe(false);

    // Re-locking a page with TOC hides #toc-toggle again
    dom1.document.querySelector<HTMLButtonElement>("[data-vault-relock]")?.click();
    expect((dom1.document.getElementById("toc-toggle") as HTMLElement | null)?.hidden).toBe(true);

    // 8. CLI decrypt restores editable plaintext
    const decRes = await runVaultCommand({
      command: "decrypt",
      rootDir: root,
      passphrase: pass,
    });
    expect(decRes.unsealedCount).toBe(2);
    expect(readFileSync(join(root, "content/letters/2026-letter.md"), "utf8")).toContain("高度私密的正文");
  });
});
