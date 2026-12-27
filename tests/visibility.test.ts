import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildSite } from "../src/build.ts";

const FAST_SCRYPT = { N: 1024, r: 8, p: 1 };
const tempDirs: string[] = [];

function makeTempSite(): string {
  const dir = mkdtempSync(join(tmpdir(), "folia-visibility-test-"));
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

describe("public/private visibility URL separation", () => {
  test("routes private pages under privatePrefix without leaking into public nav, indexes, previews, or backlinks", async () => {
    const root = makeTempSite();
    mkdirSync(join(root, "content/math"), { recursive: true });
    mkdirSync(join(root, "content/cdlab"), { recursive: true });
    mkdirSync(join(root, "content/private"), { recursive: true });

    writeFileSync(
      join(root, "content/index.md"),
      `---\ntitle: 测试站点\nlayout: home\norder: 0\n---\n\n公开首页简介。\n`,
      "utf8",
    );
    writeFileSync(
      join(root, "content/math/_section.yaml"),
      `title: 数学\norder: 10\n`,
      "utf8",
    );
    writeFileSync(
      join(root, "content/math/public-note.md"),
      `---\ntitle: 公开数学讲义\norder: 10\n---\n\n## 公开定理 {#pub-thm}\n\n公开正文内容。\n`,
      "utf8",
    );
    writeFileSync(
      join(root, "content/math/secret-draft.md"),
      `---\ntitle: 数学私密草稿\nvisibility: private\norder: 20\n---\n\n引用 [[pub-thm|公开定理]] 与 [[cdlab-log-1|实验记录]]。\n`,
      "utf8",
    );

    // Private section with one explicitly public override
    writeFileSync(
      join(root, "content/cdlab/_section.yaml"),
      `title: CDLab 研究记录\norder: 20\nvisibility: private\n`,
      "utf8",
    );
    writeFileSync(
      join(root, "content/cdlab/2026-q1.md"),
      `---\ntitle: 2026 Q1 实验记录\norder: 10\n---\n\n## 讨论 {#cdlab-log-1}\n\n仅限本人可见的实验细节。\n`,
      "utf8",
    );
    writeFileSync(
      join(root, "content/cdlab/public-summary.md"),
      `---\ntitle: 公开阶段摘要\nvisibility: public\norder: 20\n---\n\n可对外分享的研究摘要。\n`,
      "utf8",
    );

    // Private + encrypted folder whose folder name matches privatePrefix ("private")
    writeFileSync(
      join(root, "content/private/_section.yaml"),
      `title: 私密手札\norder: 30\nvisibility: private\nencrypted: true\n`,
      "utf8",
    );
    writeFileSync(
      join(root, "content/private/letter.md"),
      `---\ntitle: 年末长信\norder: 10\n---\n\n## 秘密正文\n\n端到端加密的极密段落。\n`,
      "utf8",
    );

    // Orthogonal case: encrypted page on public path (no visibility: private)
    writeFileSync(
      join(root, "content/public-vault.md"),
      `---\ntitle: 公开路径加密页\nencrypted: true\norder: 5\n---\n\n## 公开路径密文\n\n公开链接上需要口令解锁的正文。\n`,
      "utf8",
    );

    const res = await buildSite({
      rootDir: root,
      skipFonts: true,
      passphrase: "test-passphrase-visibility",
      scryptParams: FAST_SCRYPT,
    });

    // Expected URL routing on disk
    expect(existsSync(join(res.outDir, "index.html"))).toBe(true);
    expect(existsSync(join(res.outDir, "math/public-note/index.html"))).toBe(true);
    expect(existsSync(join(res.outDir, "cdlab/public-summary/index.html"))).toBe(true);
    expect(existsSync(join(res.outDir, "public-vault/index.html"))).toBe(true);

    // Private pages live under /private/... without double /private/private/...
    expect(existsSync(join(res.outDir, "private/index.html"))).toBe(true);
    expect(existsSync(join(res.outDir, "private/cdlab/2026-q1/index.html"))).toBe(true);
    expect(existsSync(join(res.outDir, "private/math/secret-draft/index.html"))).toBe(true);
    expect(existsSync(join(res.outDir, "private/letter/index.html"))).toBe(true);
    expect(existsSync(join(res.outDir, "private/private/letter/index.html"))).toBe(false);
    expect(existsSync(join(res.outDir, "cdlab/2026-q1/index.html"))).toBe(false);
    expect(existsSync(join(res.outDir, "math/secret-draft/index.html"))).toBe(false);

    // Public pages must leak zero private titles, URLs, or backlinks
    const publicHomeHtml = readFileSync(join(res.outDir, "index.html"), "utf8");
    expect(publicHomeHtml).toContain('data-visibility="public"');
    expect(publicHomeHtml).toContain('data-index-base="/"');
    expect(publicHomeHtml).not.toContain('name="robots"');
    expect(publicHomeHtml).toContain("公开数学讲义");
    expect(publicHomeHtml).toContain("公开阶段摘要");
    expect(publicHomeHtml).toContain("公开路径加密页");
    expect(publicHomeHtml).not.toContain("2026 Q1 实验记录");
    expect(publicHomeHtml).not.toContain("数学私密草稿");
    expect(publicHomeHtml).not.toContain("年末长信");
    expect(publicHomeHtml).not.toContain("/private/");

    const publicMathHtml = readFileSync(join(res.outDir, "math/public-note/index.html"), "utf8");
    expect(publicMathHtml).not.toContain("数学私密草稿");
    expect(publicMathHtml).not.toContain("backlinks-panel");

    // Public search index & link previews exclude all private pages, keep public encrypted lock card only
    const publicSearch = JSON.parse(readFileSync(join(res.outDir, "search-index.json"), "utf8"));
    const publicSearchUrls = publicSearch.map((item: { url: string }) => item.url);
    expect(publicSearchUrls).toContain("/math/public-note/");
    expect(publicSearchUrls).toContain("/cdlab/public-summary/");
    expect(publicSearchUrls).not.toContain("/public-vault/");
    expect(publicSearchUrls.some((u: string) => u.startsWith("/private/"))).toBe(false);
    expect(JSON.stringify(publicSearch)).not.toContain("仅限本人可见的实验细节");

    const publicPreviews = JSON.parse(readFileSync(join(res.outDir, "link-previews.json"), "utf8"));
    expect(publicPreviews["pub-thm"]).toBeDefined();
    expect(publicPreviews["public-vault"]?.kind).toBe("encrypted");
    expect(publicPreviews["cdlab-log-1"]).toBeUndefined();
    expect(publicPreviews["cdlab/2026-q1"]).toBeUndefined();
    expect(publicPreviews["private/letter"]).toBeUndefined();

    // Private landing page & private pages use full view, /private/ index base, and noindex
    const privateHomeHtml = readFileSync(join(res.outDir, "private/index.html"), "utf8");
    expect(privateHomeHtml).toContain('data-visibility="private"');
    expect(privateHomeHtml).toContain('data-index-base="/private/"');
    expect(privateHomeHtml).toContain('<meta name="robots" content="noindex, nofollow" />');
    expect(privateHomeHtml).toContain('<a class="brand" href="/private/">');
    expect(privateHomeHtml).toContain("2026 Q1 实验记录");
    expect(privateHomeHtml).toContain("数学私密草稿");
    expect(privateHomeHtml).toContain("年末长信");
    expect(privateHomeHtml).toContain("公开数学讲义");

    // Private page wikilinks resolve across both public and private targets
    const draftHtml = readFileSync(join(res.outDir, "private/math/secret-draft/index.html"), "utf8");
    expect(draftHtml).toContain('href="/math/public-note/#pub-thm"');
    expect(draftHtml).toContain('href="/private/cdlab/2026-q1/#cdlab-log-1"');

    // Private search index & previews live under /private/ and include non-encrypted private pages
    const privateSearch = JSON.parse(
      readFileSync(join(res.outDir, "private/search-index.json"), "utf8"),
    );
    const privateSearchUrls = privateSearch.map((item: { url: string }) => item.url);
    expect(privateSearchUrls).toContain("/private/cdlab/2026-q1/");
    expect(privateSearchUrls).toContain("/private/math/secret-draft/");
    expect(privateSearchUrls).toContain("/math/public-note/");
    expect(privateSearchUrls).not.toContain("/private/letter/");
    expect(JSON.stringify(privateSearch)).not.toContain("端到端加密的极密段落");

    const privatePreviews = JSON.parse(
      readFileSync(join(res.outDir, "private/link-previews.json"), "utf8"),
    );
    expect(privatePreviews["cdlab-log-1"]?.pageUrl).toBe("/private/cdlab/2026-q1/");
    expect(privatePreviews["private/letter"]?.kind).toBe("encrypted");
    expect(privatePreviews["pub-thm"]?.pageUrl).toBe("/math/public-note/");
  });

  test("warns and withholds link URL when a public page links to a private target, and supports custom privatePrefix", async () => {
    const root = makeTempSite();
    mkdirSync(join(root, "content/cdlab"), { recursive: true });
    writeFileSync(
      join(root, "site.config.ts"),
      `export default { privatePrefix: "internal" };\n`,
      "utf8",
    );
    writeFileSync(
      join(root, "content/index.md"),
      `---\ntitle: 公开首页\nlayout: home\n---\n\n尝试链接 [[secret-anchor|私密锚点]]。\n`,
      "utf8",
    );
    writeFileSync(
      join(root, "content/cdlab/secret.md"),
      `---\ntitle: 内部记录\nvisibility: private\n---\n\n## 内部章节 {#secret-anchor}\n\n不可对外暴露。\n`,
      "utf8",
    );

    const res = await buildSite({
      rootDir: root,
      skipFonts: true,
      bustConfigCache: true,
    });

    expect(res.warnings.some((w) => w.includes("[visibility]") && w.includes("secret-anchor"))).toBe(
      true,
    );
    expect(existsSync(join(res.outDir, "internal/index.html"))).toBe(true);
    expect(existsSync(join(res.outDir, "internal/cdlab/secret/index.html"))).toBe(true);
    expect(existsSync(join(res.outDir, "internal/search-index.json"))).toBe(true);
    expect(existsSync(join(res.outDir, "internal/link-previews.json"))).toBe(true);

    const homeHtml = readFileSync(join(res.outDir, "index.html"), "utf8");
    expect(homeHtml).not.toContain("/internal/cdlab/secret/");
    expect(homeHtml).toContain("wikilink-broken");
  });
});
