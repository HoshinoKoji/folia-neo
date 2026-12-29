import { xchacha20poly1305 } from "@noble/ciphers/chacha.js";
import { scryptAsync } from "@noble/hashes/scrypt.js";

interface VaultEnvelope {
  v: 1;
  alg: "xchacha20poly1305";
  kdf: "scrypt";
  scrypt: { N: number; r: number; p: number };
  salt: string;
  nonce: string;
  ct: string;
}

interface EncryptedPagePayload {
  html: string;
  tocHtml: string;
  tocCount: number;
  subtitle?: string;
  tags?: string[];
  wordCount: number;
  hasInlineNotes: boolean;
  hasRuby: boolean;
  bannerCaption?: string;
  backlinksHtml?: string;
}

const SESSION_KEY = "folia-vault-passphrase";
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

function base64ToBytes(b64: string): Uint8Array {
  const clean = b64.replace(/\s+/g, "");
  const binary = atob(clean);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

async function decryptEnvelope(
  envelope: VaultEnvelope,
  passphrase: string,
  pageSlug: string,
): Promise<EncryptedPagePayload> {
  if (!envelope || envelope.v !== 1 || envelope.alg !== "xchacha20poly1305" || envelope.kdf !== "scrypt") {
    throw new Error("Unsupported envelope format");
  }
  const { N, r, p } = envelope.scrypt;
  if (!Number.isInteger(N) || N < 1024 || N > 1048576 || (N & (N - 1)) !== 0) {
    throw new Error("Invalid scrypt N");
  }
  const salt = base64ToBytes(envelope.salt);
  const nonce = base64ToBytes(envelope.nonce);
  const ct = base64ToBytes(envelope.ct);
  const key = await scryptAsync(encoder.encode(passphrase), salt, {
    N,
    r,
    p,
    dkLen: 32,
  });
  const aad = encoder.encode(`folia-neo:v1:page:${pageSlug}`);
  const plainBytes = xchacha20poly1305(key, nonce, aad).decrypt(ct);
  return JSON.parse(decoder.decode(plainBytes)) as EncryptedPagePayload;
}

function readSessionPassphrase(): string | null {
  try {
    return window.sessionStorage.getItem(SESSION_KEY);
  } catch {
    return null;
  }
}

function writeSessionPassphrase(passphrase: string): void {
  try {
    window.sessionStorage.setItem(SESSION_KEY, passphrase);
  } catch {
    // Ignore storage restrictions
  }
}

function clearSessionPassphrase(): void {
  try {
    window.sessionStorage.removeItem(SESSION_KEY);
  } catch {
    // Ignore storage restrictions
  }
}

function escapeHtml(s: string): string {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function initVault(): void {
  const root = document.documentElement;
  if (root.dataset.encrypted !== "true") return;

  const payloadScript = document.getElementById("folia-vault-payload");
  if (!payloadScript || !payloadScript.textContent) return;

  let envelope: VaultEnvelope;
  try {
    envelope = JSON.parse(payloadScript.textContent) as VaultEnvelope;
  } catch {
    return;
  }

  const pageSlug = root.dataset.pageSlug || "";
  const gateEl = document.querySelector<HTMLElement>("[data-vault-gate]");
  const formEl = document.querySelector<HTMLFormElement>("[data-vault-form]");
  const inputEl = document.querySelector<HTMLInputElement>("[data-vault-input]");
  const visBtn = document.querySelector<HTMLButtonElement>("[data-vault-toggle-vis]");
  const rememberEl = document.querySelector<HTMLInputElement>("[data-vault-remember]");
  const submitBtn = document.querySelector<HTMLButtonElement>("[data-vault-submit]");
  const errorEl = document.querySelector<HTMLElement>("[data-vault-error]");
  const bodyEl = document.querySelector<HTMLElement>("[data-vault-body]");
  const subtitleEl = document.querySelector<HTMLElement>("[data-vault-subtitle]");
  const captionEl = document.querySelector<HTMLElement>("[data-vault-caption]");
  const pillEl = document.querySelector<HTMLElement>("[data-vault-pill]");
  const wordCountEl = document.querySelector<HTMLElement>("[data-vault-wordcount]");
  const tagsEl = document.querySelector<HTMLElement>("[data-vault-tags]");
  const relockBtn = document.querySelector<HTMLButtonElement>("[data-vault-relock]");
  const backlinksSlot = document.querySelector<HTMLElement>("[data-vault-backlinks]");
  const tocCol = document.querySelector<HTMLElement>("[data-vault-toc-col]");
  const tocList = document.querySelector<HTMLElement>("[data-vault-toc-list]");
  const mobileToc = document.querySelector<HTMLElement>("[data-vault-mobile-toc]");
  const mobileTocLabel = document.querySelector<HTMLElement>("[data-vault-mobile-toc-label]");
  const mobileTocList = document.querySelector<HTMLElement>("[data-vault-mobile-toc-list]");
  const shellEl = document.querySelector<HTMLElement>(".shell");
  const notesToggleBtn = document.getElementById("notes-toggle");
  const rubyToggleBtn = document.getElementById("ruby-toggle");
  const tocToggleBtn = document.getElementById("toc-toggle");

  let busy = false;

  const setError = (msg: string) => {
    if (!errorEl) return;
    errorEl.textContent = msg;
    errorEl.hidden = !msg;
  };

  const applyUnlockedPayload = (payload: EncryptedPagePayload) => {
    if (bodyEl) {
      bodyEl.innerHTML = payload.html;
      bodyEl.hidden = false;
    }
    if (gateEl) gateEl.hidden = true;

    if (subtitleEl) {
      if (payload.subtitle) {
        subtitleEl.textContent = payload.subtitle;
        subtitleEl.hidden = false;
      } else {
        subtitleEl.textContent = "";
        subtitleEl.hidden = true;
      }
    }

    if (captionEl) {
      if (payload.bannerCaption) {
        captionEl.textContent = payload.bannerCaption;
        captionEl.hidden = false;
      } else {
        captionEl.textContent = "";
        captionEl.hidden = true;
      }
    }

    if (wordCountEl) {
      wordCountEl.textContent = `约 ${payload.wordCount} 字`;
      wordCountEl.hidden = false;
    }

    if (tagsEl) {
      if (Array.isArray(payload.tags) && payload.tags.length > 0) {
        tagsEl.innerHTML = payload.tags
          .map((t) => `<span class="tag-pill">${escapeHtml(t)}</span>`)
          .join("");
        tagsEl.hidden = false;
      } else {
        tagsEl.innerHTML = "";
        tagsEl.hidden = true;
      }
    }

    if (pillEl) {
      pillEl.textContent = "🔓 已解锁";
      pillEl.classList.add("is-unlocked");
    }
    if (relockBtn) relockBtn.hidden = false;

    if (backlinksSlot) {
      if (payload.backlinksHtml) {
        backlinksSlot.innerHTML = payload.backlinksHtml;
        backlinksSlot.hidden = false;
      } else {
        backlinksSlot.innerHTML = "";
        backlinksSlot.hidden = true;
      }
    }

    if (payload.tocCount > 0 && payload.tocHtml) {
      if (tocList) tocList.innerHTML = payload.tocHtml;
      if (tocCol) tocCol.hidden = false;
      if (tocToggleBtn) tocToggleBtn.hidden = false;
      if (mobileTocList) mobileTocList.innerHTML = payload.tocHtml;
      if (mobileTocLabel) mobileTocLabel.textContent = `本页目录（${payload.tocCount}）`;
      if (mobileToc) mobileToc.hidden = false;
      shellEl?.classList.remove("no-toc");
    } else {
      if (tocCol) tocCol.hidden = true;
      if (tocToggleBtn) tocToggleBtn.hidden = true;
      if (mobileToc) mobileToc.hidden = true;
      shellEl?.classList.add("no-toc");
    }

    if (rubyToggleBtn) rubyToggleBtn.hidden = !payload.hasRuby;
    if (notesToggleBtn) {
      notesToggleBtn.hidden = !payload.hasInlineNotes;
    }

    root.dataset.vaultState = "unlocked";
    document.dispatchEvent(new CustomEvent("folia:vault-unlocked", { detail: { pageSlug } }));
  };

  const relock = () => {
    clearSessionPassphrase();
    if (bodyEl) {
      bodyEl.innerHTML = "";
      bodyEl.hidden = true;
    }
    if (subtitleEl) {
      subtitleEl.textContent = "";
      subtitleEl.hidden = true;
    }
    if (captionEl) {
      captionEl.textContent = "";
      captionEl.hidden = true;
    }
    if (wordCountEl) {
      wordCountEl.textContent = "";
      wordCountEl.hidden = true;
    }
    if (tagsEl) {
      tagsEl.innerHTML = "";
      tagsEl.hidden = true;
    }
    if (backlinksSlot) {
      backlinksSlot.innerHTML = "";
      backlinksSlot.hidden = true;
    }
    if (tocList) tocList.innerHTML = "";
    if (tocCol) tocCol.hidden = true;
    if (tocToggleBtn) tocToggleBtn.hidden = true;
    if (mobileTocList) mobileTocList.innerHTML = "";
    if (mobileToc) {
      mobileToc.hidden = true;
      mobileToc.removeAttribute("open");
    }
    shellEl?.classList.add("no-toc");
    if (notesToggleBtn) notesToggleBtn.hidden = true;
    if (rubyToggleBtn) rubyToggleBtn.hidden = true;
    if (pillEl) {
      pillEl.textContent = "🔒 已加密";
      pillEl.classList.remove("is-unlocked");
    }
    if (relockBtn) relockBtn.hidden = true;
    if (gateEl) gateEl.hidden = false;
    setError("");
    if (inputEl) {
      inputEl.value = "";
      inputEl.type = "password";
      inputEl.focus?.();
    }
    root.dataset.vaultState = "locked";
    document.dispatchEvent(new CustomEvent("folia:vault-locked", { detail: { pageSlug } }));
  };

  const attemptUnlock = async (passphrase: string, opts: { silent?: boolean; remember?: boolean } = {}): Promise<boolean> => {
    if (busy || !passphrase) return false;
    busy = true;
    setError("");
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = "解密中…";
    }
    try {
      const payload = await decryptEnvelope(envelope, passphrase, pageSlug);
      if (opts.remember) {
        writeSessionPassphrase(passphrase);
      } else if (!opts.silent) {
        clearSessionPassphrase();
      }
      applyUnlockedPayload(payload);
      if (inputEl) inputEl.value = "";
      return true;
    } catch {
      if (opts.silent) {
        clearSessionPassphrase();
      } else {
        setError("口令不正确或密文已损坏，请检查后重试。");
        inputEl?.focus?.();
        inputEl?.select?.();
      }
      return false;
    } finally {
      busy = false;
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = "解锁阅读";
      }
    }
  };

  visBtn?.addEventListener("click", () => {
    if (!inputEl) return;
    const showing = inputEl.type === "text";
    inputEl.type = showing ? "password" : "text";
    visBtn.setAttribute("aria-pressed", showing ? "false" : "true");
  });

  formEl?.addEventListener("submit", (e) => {
    e.preventDefault();
    const val = inputEl?.value ?? "";
    if (!val) {
      setError("请输入解锁口令。");
      inputEl?.focus?.();
      return;
    }
    void attemptUnlock(val, { remember: rememberEl ? rememberEl.checked : true });
  });

  relockBtn?.addEventListener("click", relock);

  root.dataset.vaultState = "locked";
  (window as unknown as Record<string, unknown>).FoliaVault = {
    unlock: (passphrase: string, remember = true) => attemptUnlock(passphrase, { remember }),
    lock: relock,
    decryptEnvelope,
  };

  const cached = readSessionPassphrase();
  if (cached) {
    void attemptUnlock(cached, { silent: true, remember: true });
  } else {
    inputEl?.focus?.();
  }
}

initVault();
