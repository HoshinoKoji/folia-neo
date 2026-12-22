import { existsSync, statSync, watch } from "node:fs";
import { extname, join, resolve } from "node:path";
import { buildSite, ENGINE_ROOT } from "./build.ts";
import { parseCliArgs } from "./config.ts";

const cli = parseCliArgs(process.argv.slice(2));
const SITE_ROOT = cli.rootDir;
const PORT = cli.port ?? Number(process.env.PORT ?? 4321);

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ttf": "font/ttf",
};

const clients = new Set<ReadableStreamDefaultController<Uint8Array>>();
const encoder = new TextEncoder();
let currentOutDir = resolve(SITE_ROOT, "_site");

function notifyReload(): void {
  const payload = encoder.encode(`data: reload\n\n`);
  for (const ctrl of clients) {
    try {
      ctrl.enqueue(payload);
    } catch {
      clients.delete(ctrl);
    }
  }
}

async function rebuild(): Promise<void> {
  try {
    const res = await buildSite({
      rootDir: SITE_ROOT,
      basePath: cli.basePath ?? "/",
      devLiveReload: true,
      bustConfigCache: true,
      passphrase: cli.passphrase,
      requireSealed: cli.requireSealed,
    });
    currentOutDir = res.outDir;
    console.log(`[folia-neo] Rebuilt ${res.pageCount} pages in ${res.elapsedMs.toFixed(0)}ms`);
    for (const w of res.warnings) console.warn(`  ${w}`);
    notifyReload();
  } catch (err) {
    console.error("[folia-neo] Build error:", err);
  }
}

await rebuild();

let timer: ReturnType<typeof setTimeout> | null = null;
const scheduleRebuild = () => {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => void rebuild(), 120);
};

const watchTargets = [
  resolve(SITE_ROOT, "content"),
  resolve(SITE_ROOT, "public"),
  resolve(SITE_ROOT, "site.config.ts"),
  resolve(SITE_ROOT, "macros.ts"),
  resolve(ENGINE_ROOT, "src"),
  resolve(ENGINE_ROOT, "assets"),
];

for (const abs of watchTargets) {
  if (!existsSync(abs)) continue;
  const isDir = statSync(abs).isDirectory();
  watch(abs, { recursive: isDir }, () => scheduleRebuild());
}

Bun.serve({
  port: PORT,
  idleTimeout: 0,
  fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === "/__reload") {
      let ctrlRef: ReadableStreamDefaultController<Uint8Array> | null = null;
      const stream = new ReadableStream<Uint8Array>({
        start(ctrl) {
          ctrlRef = ctrl;
          clients.add(ctrl);
          ctrl.enqueue(encoder.encode(": connected\n\n"));
        },
        cancel() {
          if (ctrlRef) clients.delete(ctrlRef);
        },
      });
      return new Response(stream, {
        headers: {
          "content-type": "text/event-stream",
          "cache-control": "no-cache",
          connection: "keep-alive",
        },
      });
    }

    const relPath = decodeURIComponent(url.pathname).replace(/^\/+/, "");
    let filePath = join(currentOutDir, relPath);
    if (existsSync(filePath) && statSync(filePath).isDirectory()) {
      filePath = join(filePath, "index.html");
    } else if (!existsSync(filePath) && existsSync(`${filePath}.html`)) {
      filePath = `${filePath}.html`;
    } else if (!existsSync(filePath) && existsSync(join(filePath, "index.html"))) {
      filePath = join(filePath, "index.html");
    }

    if (!existsSync(filePath) || statSync(filePath).isDirectory()) {
      return new Response("Not Found", { status: 404 });
    }

    const mime = MIME[extname(filePath).toLowerCase()] ?? "application/octet-stream";
    return new Response(Bun.file(filePath), {
      headers: { "content-type": mime, "cache-control": "no-store" },
    });
  },
});

console.log(`[folia-neo] Serving ${SITE_ROOT} at http://localhost:${PORT}`);
