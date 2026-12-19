(() => {
  const root = document.documentElement;
  const body = document.body;
  const pageTheme = root.dataset.pageTheme || "";
  const defaultTheme = root.dataset.defaultTheme || "pastel";
  const defaultSurface = root.dataset.defaultSurface || "editorial";
  const pageFont = root.dataset.pageFont || "";
  const defaultFont = root.dataset.defaultFont || "serif";
  const defaultScale = root.dataset.defaultScale || "normal";
  const defaultMathTitle = root.dataset.defaultMathTitle || "plain";
  const basePath = root.dataset.basePath || "/";

  // Storage helpers with graceful one-time fallback from legacy hoshino-* keys
  const readPref = (key, legacyKey) => {
    try {
      const value = localStorage.getItem(key);
      if (value !== null) return value;
      if (legacyKey) {
        const legacyValue = localStorage.getItem(legacyKey);
        if (legacyValue !== null) {
          localStorage.setItem(key, legacyValue);
          return legacyValue;
        }
      }
    } catch {
      // Ignore storage access restrictions
    }
    return null;
  };

  const writePref = (key, value) => {
    try {
      localStorage.setItem(key, value);
    } catch {
      // Ignore storage access restrictions
    }
  };

  const removePref = (key) => {
    try {
      localStorage.removeItem(key);
    } catch {
      // Ignore storage access restrictions
    }
  };

  const escapeHtml = (s) =>
    String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  // Clipboard & toast helpers
  const copyText = async (text) => {
    if (!text) return false;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      // Fallback below
    }
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.left = "-9999px";
      ta.style.top = "0";
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  };

  let toastEl = null;
  let toastTimer = null;
  const showToast = (message) => {
    if (!toastEl) {
      toastEl = document.createElement("div");
      toastEl.className = "copy-toast";
      toastEl.setAttribute("role", "status");
      toastEl.setAttribute("aria-live", "polite");
      document.body.appendChild(toastEl);
    }
    toastEl.textContent = message;
    toastEl.classList.add("visible");
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl?.classList.remove("visible");
    }, 1800);
  };

  const flashCopyButton = (btn, doneLabel = "已复制 ✓") => {
    if (!btn.dataset.origLabel) {
      btn.dataset.origLabel = btn.textContent || "复制";
    }
    btn.textContent = doneLabel;
    btn.classList.add("copied");
    if (btn._copyTimer) clearTimeout(btn._copyTimer);
    btn._copyTimer = setTimeout(() => {
      btn.textContent = btn.dataset.origLabel || "复制";
      btn.classList.remove("copied");
    }, 1600);
  };

  // 1. Dark / Light mode persistence
  const savedMode = readPref("folia-mode", "hoshino-mode");
  const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  const applyMode = (mode) => {
    root.dataset.mode = mode;
    const btn = document.getElementById("mode-toggle");
    if (btn) btn.textContent = mode === "dark" ? "☾" : "☀";
  };
  applyMode(
    savedMode === "dark" || savedMode === "light"
      ? savedMode
      : prefersDark
        ? "dark"
        : "light",
  );

  document.getElementById("mode-toggle")?.addEventListener("click", () => {
    const next = root.dataset.mode === "dark" ? "light" : "dark";
    writePref("folia-mode", next);
    applyMode(next);
  });

  // 2. Appearance & Runtime Layout Template Switcher
  const themeBtn = document.getElementById("theme-toggle");
  const themeMenu = document.getElementById("theme-menu");

  const setAppearanceOpen = (open) => {
    themeMenu?.classList.toggle("open", open);
    themeBtn?.setAttribute("aria-expanded", open ? "true" : "false");
  };

  const applyTheme = (themeId) => {
    root.dataset.theme = themeId;
    document.querySelectorAll("[data-theme-option]").forEach((el) => {
      const active = el.dataset.themeOption === themeId;
      el.classList.toggle("active", active);
      el.setAttribute("aria-pressed", active ? "true" : "false");
    });
  };

  const applySurface = (surfaceId) => {
    root.dataset.surface = surfaceId;
    document.querySelectorAll("[data-surface-option]").forEach((el) => {
      const active = el.dataset.surfaceOption === surfaceId;
      el.classList.toggle("active", active);
      el.setAttribute("aria-pressed", active ? "true" : "false");
    });
  };

  const applyFont = (fontId) => {
    root.dataset.font = fontId;
    document.querySelectorAll("[data-font-option]").forEach((el) => {
      const active = el.dataset.fontOption === fontId;
      el.classList.toggle("active", active);
      el.setAttribute("aria-pressed", active ? "true" : "false");
    });
  };

  const applyScale = (scaleId) => {
    root.dataset.scale = scaleId;
    document.querySelectorAll("[data-scale-option]").forEach((el) => {
      const active = el.dataset.scaleOption === scaleId;
      el.classList.toggle("active", active);
      el.setAttribute("aria-pressed", active ? "true" : "false");
    });
  };

  const applyMathTitle = (mathTitleId) => {
    root.dataset.mathTitle = mathTitleId;
    document.querySelectorAll("[data-math-title-option]").forEach((el) => {
      const active = el.dataset.mathTitleOption === mathTitleId;
      el.classList.toggle("active", active);
      el.setAttribute("aria-pressed", active ? "true" : "false");
    });
  };

  applyTheme(pageTheme || readPref("folia-theme", "hoshino-theme") || defaultTheme);
  applySurface(readPref("folia-surface") || defaultSurface);
  applyFont(pageFont || readPref("folia-font") || defaultFont);
  applyScale(readPref("folia-scale") || defaultScale);
  applyMathTitle(readPref("folia-math-title") || defaultMathTitle);

  themeBtn?.addEventListener("click", (e) => {
    e.stopPropagation();
    setAppearanceOpen(!themeMenu?.classList.contains("open"));
  });
  themeMenu?.addEventListener("click", (e) => {
    e.stopPropagation();
  });
  document.addEventListener("click", () => setAppearanceOpen(false));

  document.querySelectorAll("[data-theme-option]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.dataset.themeOption;
      if (!id) return;
      writePref("folia-theme", id);
      applyTheme(id);
    });
  });

  document.querySelectorAll("[data-surface-option]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.dataset.surfaceOption;
      if (!id) return;
      writePref("folia-surface", id);
      applySurface(id);
    });
  });

  document.querySelectorAll("[data-font-option]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.dataset.fontOption;
      if (!id) return;
      writePref("folia-font", id);
      applyFont(id);
    });
  });

  document.querySelectorAll("[data-scale-option]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.dataset.scaleOption;
      if (!id) return;
      writePref("folia-scale", id);
      applyScale(id);
    });
  });

  document.querySelectorAll("[data-math-title-option]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.dataset.mathTitleOption;
      if (!id) return;
      writePref("folia-math-title", id);
      applyMathTitle(id);
    });
  });

  document.getElementById("appearance-reset")?.addEventListener("click", () => {
    removePref("folia-theme");
    removePref("hoshino-theme");
    removePref("folia-surface");
    removePref("folia-font");
    removePref("folia-scale");
    removePref("folia-math-title");
    applyTheme(pageTheme || defaultTheme);
    applySurface(defaultSurface);
    applyFont(pageFont || defaultFont);
    applyScale(defaultScale);
    applyMathTitle(defaultMathTitle);
    showToast("已恢复默认外观");
  });

  // 3. Mobile sidebar drawer
  const menuBtn = document.getElementById("menu-toggle");
  const scrim = document.getElementById("sidebar-scrim");
  const closeNav = () => body.classList.remove("nav-open");
  menuBtn?.addEventListener("click", () => body.classList.toggle("nav-open"));
  scrim?.addEventListener("click", closeNav);

  // 4. Sidebar collapsible section groups
  const navGroups = Array.from(document.querySelectorAll(".nav-group[data-nav-group]"));
  if (navGroups.length > 0) {
    let navCollapsedMap = {};
    try {
      const raw = readPref("folia-nav-collapsed");
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          navCollapsedMap = parsed;
        }
      }
    } catch {
      navCollapsedMap = {};
    }

    for (const groupEl of navGroups) {
      const key = groupEl.dataset.navGroup;
      const toggleBtn = groupEl.querySelector(":scope > .nav-group-toggle");
      if (!key || !toggleBtn) continue;

      const hasActive = groupEl.dataset.hasActive === "true";
      if (hasActive) {
        groupEl.classList.remove("is-collapsed");
        toggleBtn.setAttribute("aria-expanded", "true");
      } else if (Object.prototype.hasOwnProperty.call(navCollapsedMap, key)) {
        const collapsed = Boolean(navCollapsedMap[key]);
        groupEl.classList.toggle("is-collapsed", collapsed);
        toggleBtn.setAttribute("aria-expanded", collapsed ? "false" : "true");
      }

      toggleBtn.addEventListener("click", () => {
        const collapsed = groupEl.classList.toggle("is-collapsed");
        toggleBtn.setAttribute("aria-expanded", collapsed ? "false" : "true");
        navCollapsedMap[key] = collapsed;
        writePref("folia-nav-collapsed", JSON.stringify(navCollapsedMap));
      });
    }
  }

  // 5. Mobile collapsible TOC
  const mobileToc = document.getElementById("mobile-toc");
  if (mobileToc) {
    mobileToc.addEventListener("click", (e) => {
      const target = e.target;
      if (target instanceof Element && target.closest("a")) {
        mobileToc.removeAttribute("open");
      }
    });
  }

  // 6. Classical inline notes 〈…〉 toggle
  const notesBtn = document.getElementById("notes-toggle");
  if (notesBtn) {
    const savedNotes = readPref("folia-notes-collapsed", "hoshino-notes-collapsed") === "true";
    if (savedNotes) {
      body.classList.add("notes-collapsed");
      notesBtn.setAttribute("aria-pressed", "true");
    }
    notesBtn.addEventListener("click", () => {
      const collapsed = body.classList.toggle("notes-collapsed");
      writePref("folia-notes-collapsed", String(collapsed));
      notesBtn.setAttribute("aria-pressed", String(collapsed));
    });
    document.querySelectorAll("[data-inline-note]").forEach((el) => {
      el.addEventListener("click", () => {
        if (body.classList.contains("notes-collapsed")) {
          el.classList.toggle("expanded");
        }
      });
    });
  }

  // 7. Sidebar mascot click bubble Easter egg
  const mascotWrap = document.querySelector("[data-mascot]");
  if (mascotWrap) {
    const btn = mascotWrap.querySelector(".mascot-btn");
    const bubble = mascotWrap.querySelector(".mascot-bubble");
    let quotes = [];
    try {
      quotes = JSON.parse(mascotWrap.getAttribute("data-quotes") || "[]");
    } catch {
      quotes = [];
    }
    let idx = 0;
    let hideTimer = null;
    btn?.addEventListener("click", () => {
      if (!bubble || quotes.length === 0) return;
      bubble.textContent = quotes[idx % quotes.length];
      idx++;
      bubble.classList.add("visible");
      btn.classList.remove("boop");
      void btn.offsetWidth;
      btn.classList.add("boop");
      if (hideTimer) clearTimeout(hideTimer);
      hideTimer = setTimeout(() => bubble.classList.remove("visible"), 2800);
    });
  }

  // 8. TOC scroll spy
  const tocLinks = Array.from(document.querySelectorAll(".toc-col .toc-item a"));
  if (tocLinks.length > 0 && "IntersectionObserver" in window) {
    const targets = tocLinks
      .map((a) => {
        const id = decodeURIComponent((a.getAttribute("href") || "").slice(1));
        return { link: a, el: document.getElementById(id) };
      })
      .filter((x) => x.el);

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            tocLinks.forEach((l) => l.classList.remove("active"));
            const match = targets.find((t) => t.el === entry.target);
            match?.link.classList.add("active");
          }
        }
      },
      { rootMargin: "-72px 0px -70% 0px" },
    );
    targets.forEach((t) => t.el && observer.observe(t.el));
  }

  // 9. Back-to-top button
  const backToTopBtn = document.getElementById("back-to-top");
  if (backToTopBtn) {
    const updateBackToTop = () => {
      backToTopBtn.classList.toggle("visible", window.scrollY > 480);
    };
    window.addEventListener("scroll", updateBackToTop, { passive: true });
    updateBackToTop();
    backToTopBtn.addEventListener("click", () => {
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  }

  // 10. Code block copy & Math LaTeX copy
  document.addEventListener("click", async (e) => {
    const target = e.target;
    if (!(target instanceof Element)) return;

    const codeBtn = target.closest(".code-copy-btn");
    if (codeBtn instanceof HTMLButtonElement) {
      const block = codeBtn.closest(".code-block");
      const codeEl = block?.querySelector("pre code") || block?.querySelector("pre");
      const text = codeEl?.textContent ?? "";
      if (await copyText(text)) {
        flashCopyButton(codeBtn);
      }
      return;
    }

    const mathBtn = target.closest(".math-copy-btn");
    if (mathBtn instanceof HTMLButtonElement) {
      const mathBlock = mathBtn.closest(".math-block[data-tex]");
      const tex = mathBlock?.getAttribute("data-tex") ?? "";
      if (tex && (await copyText(tex))) {
        flashCopyButton(mathBtn);
        showToast("已复制 LaTeX 源码");
      }
      return;
    }

    const tappedMath = target.closest(".math-block[data-tex]");
    document.querySelectorAll(".math-block.is-active").forEach((el) => {
      if (el !== tappedMath) el.classList.remove("is-active");
    });
    if (tappedMath) {
      tappedMath.classList.toggle("is-active");
    }
  });

  document.addEventListener("dblclick", async (e) => {
    const target = e.target;
    if (!(target instanceof Element)) return;
    const inlineMath = target.closest(".math-inline[data-tex]");
    if (!inlineMath) return;
    const tex = inlineMath.getAttribute("data-tex") ?? "";
    if (tex && (await copyText(tex))) {
      showToast("已复制 LaTeX 源码");
    }
  });

  // 11. Image & Diagram Lightbox
  let lightboxEl = null;
  let lightboxStage = null;
  let lightboxCaption = null;
  let lightboxTrigger = null;

  const ensureLightbox = () => {
    if (lightboxEl) return lightboxEl;
    lightboxEl = document.createElement("div");
    lightboxEl.className = "lightbox-backdrop";
    lightboxEl.setAttribute("role", "dialog");
    lightboxEl.setAttribute("aria-modal", "true");
    lightboxEl.setAttribute("aria-label", "图片与图表预览");
    lightboxEl.innerHTML =
      `<div class="lightbox-content">` +
      `<button class="lightbox-close" type="button" aria-label="关闭预览">×</button>` +
      `<div class="lightbox-stage"></div>` +
      `<div class="lightbox-caption"></div>` +
      `</div>`;
    document.body.appendChild(lightboxEl);
    lightboxStage = lightboxEl.querySelector(".lightbox-stage");
    lightboxCaption = lightboxEl.querySelector(".lightbox-caption");

    lightboxEl.addEventListener("click", (e) => {
      if (e.target === lightboxEl) closeLightbox();
    });
    lightboxEl.querySelector(".lightbox-close")?.addEventListener("click", closeLightbox);
    return lightboxEl;
  };

  const closeLightbox = () => {
    if (!lightboxEl || !lightboxEl.classList.contains("open")) return;
    lightboxEl.classList.remove("open");
    body.classList.remove("lightbox-open");
    if (lightboxStage) {
      lightboxStage.innerHTML = "";
      lightboxStage.classList.remove("is-diagram");
    }
    if (lightboxTrigger instanceof HTMLElement) {
      lightboxTrigger.focus({ preventScroll: true });
    }
    lightboxTrigger = null;
  };

  const openLightbox = (node, captionText, isDiagram, trigger) => {
    const el = ensureLightbox();
    if (!lightboxStage || !lightboxCaption) return;
    lightboxTrigger = trigger || null;
    lightboxStage.innerHTML = "";
    lightboxStage.classList.toggle("is-diagram", Boolean(isDiagram));
    lightboxStage.appendChild(node);
    lightboxCaption.textContent = captionText || "";
    lightboxCaption.style.display = captionText ? "" : "none";
    el.classList.add("open");
    body.classList.add("lightbox-open");
    el.querySelector(".lightbox-close")?.focus({ preventScroll: true });
  };

  document.addEventListener("click", (e) => {
    const target = e.target;
    if (!(target instanceof Element)) return;

    const diagramCanvas = target.closest(".diagram-frame .diagram-canvas");
    if (diagramCanvas) {
      const svg = diagramCanvas.querySelector("svg");
      if (!svg) return;
      const clone = svg.cloneNode(true);
      if (clone instanceof SVGElement) {
        clone.classList.add("lightbox-svg");
        clone.removeAttribute("style");
        if (!clone.getAttribute("viewBox")) {
          const rect = svg.getBoundingClientRect();
          if (rect.width > 0 && rect.height > 0) {
            clone.setAttribute("viewBox", `0 0 ${rect.width} ${rect.height}`);
          }
        }
      }
      const caption =
        diagramCanvas.closest(".diagram-frame")?.querySelector(".diagram-caption")?.textContent?.trim() || "";
      openLightbox(clone, caption, true, diagramCanvas);
      return;
    }

    const proseImg = target.closest(".prose img:not(.no-lightbox)");
    if (proseImg instanceof HTMLImageElement) {
      const enlarged = document.createElement("img");
      enlarged.src = proseImg.currentSrc || proseImg.src;
      enlarged.alt = proseImg.alt || "";
      enlarged.className = "lightbox-img";
      const figcaption = proseImg.closest("figure")?.querySelector("figcaption")?.textContent?.trim();
      const caption = figcaption || proseImg.alt?.trim() || "";
      openLightbox(enlarged, caption, false, proseImg);
    }
  });

  // 12. WikiLink Hover Preview Card
  const KIND_LABELS = {
    theorem: "定理",
    lemma: "引理",
    proposition: "命题",
    corollary: "推论",
    definition: "定义",
    remark: "注记",
    example: "例",
    proof: "证明",
    heading: "章节",
    page: "笔记",
    callout: "批注",
    timeline: "日志",
    anchor: "锚点",
  };

  let previewsData = null;
  let previewsPromise = null;
  let popoverEl = null;
  let popoverOpenTimer = null;
  let popoverCloseTimer = null;
  let activePreviewLink = null;

  const loadPreviews = async () => {
    if (previewsData !== null) return previewsData;
    if (!previewsPromise) {
      previewsPromise = fetch(`${basePath}link-previews.json`)
        .then((res) => (res.ok ? res.json() : {}))
        .then((data) => {
          previewsData = data && typeof data === "object" ? data : {};
          return previewsData;
        })
        .catch(() => {
          previewsData = {};
          return previewsData;
        });
    }
    return previewsPromise;
  };

  const ensurePopover = () => {
    if (popoverEl) return popoverEl;
    popoverEl = document.createElement("div");
    popoverEl.className = "wikilink-popover";
    popoverEl.setAttribute("role", "tooltip");
    document.body.appendChild(popoverEl);
    popoverEl.addEventListener("mouseenter", () => {
      if (popoverCloseTimer) {
        clearTimeout(popoverCloseTimer);
        popoverCloseTimer = null;
      }
    });
    popoverEl.addEventListener("mouseleave", () => {
      scheduleHidePopover();
    });
    return popoverEl;
  };

  const hidePopoverImmediate = () => {
    if (popoverOpenTimer) {
      clearTimeout(popoverOpenTimer);
      popoverOpenTimer = null;
    }
    if (popoverCloseTimer) {
      clearTimeout(popoverCloseTimer);
      popoverCloseTimer = null;
    }
    activePreviewLink = null;
    popoverEl?.classList.remove("visible");
  };

  const scheduleHidePopover = () => {
    if (popoverOpenTimer) {
      clearTimeout(popoverOpenTimer);
      popoverOpenTimer = null;
    }
    if (popoverCloseTimer) clearTimeout(popoverCloseTimer);
    popoverCloseTimer = setTimeout(() => {
      activePreviewLink = null;
      popoverEl?.classList.remove("visible");
    }, 140);
  };

  const positionPopover = (linkEl, pop) => {
    const rect = linkEl.getBoundingClientRect();
    const margin = 12;
    const gap = 10;
    const popRect = pop.getBoundingClientRect();
    const popW = popRect.width || 310;
    const popH = popRect.height || 120;

    let left = rect.left + rect.width / 2 - popW / 2;
    left = Math.max(margin, Math.min(left, window.innerWidth - popW - margin));

    const spaceBelow = window.innerHeight - rect.bottom;
    const spaceAbove = rect.top;
    let top;
    if (spaceBelow >= popH + gap + margin || spaceBelow >= spaceAbove) {
      top = Math.min(rect.bottom + gap, window.innerHeight - popH - margin);
    } else {
      top = Math.max(margin, rect.top - popH - gap);
    }

    pop.style.left = `${Math.round(left)}px`;
    pop.style.top = `${Math.round(top)}px`;
  };

  const showPopoverForLink = async (linkEl) => {
    const targetId = linkEl.getAttribute("data-target");
    if (!targetId) return;
    const previews = await loadPreviews();
    if (activePreviewLink !== linkEl) return;
    const item = previews?.[targetId];
    if (!item) return;

    const pop = ensurePopover();
    const kindKey = item.kind ? String(item.kind).toLowerCase() : "";
    const kindLabel = kindKey ? KIND_LABELS[kindKey] || item.kind : "";
    const kindHtml = kindLabel
      ? `<span class="wikilink-popover-kind">${escapeHtml(kindLabel)}</span>`
      : "";
    const excerptHtml = item.excerpt
      ? `<div class="wikilink-popover-excerpt">${escapeHtml(item.excerpt)}</div>`
      : "";

    pop.innerHTML =
      `<div class="wikilink-popover-meta">` +
      `<span class="wikilink-popover-page">${escapeHtml(item.pageTitle || "")}</span>` +
      kindHtml +
      `</div>` +
      `<div class="wikilink-popover-label">${escapeHtml(item.label || targetId)}</div>` +
      excerptHtml;

    pop.classList.add("visible");
    positionPopover(linkEl, pop);
  };

  if (!window.matchMedia("(hover: none)").matches) {
    const handleEnter = (linkEl) => {
      if (popoverCloseTimer) {
        clearTimeout(popoverCloseTimer);
        popoverCloseTimer = null;
      }
      if (popoverOpenTimer) {
        clearTimeout(popoverOpenTimer);
        popoverOpenTimer = null;
      }
      activePreviewLink = linkEl;
      popoverOpenTimer = setTimeout(() => {
        showPopoverForLink(linkEl);
      }, 180);
    };

    document.querySelectorAll("a.wikilink[data-target]").forEach((link) => {
      link.addEventListener("mouseenter", () => handleEnter(link));
      link.addEventListener("focusin", () => handleEnter(link));
      link.addEventListener("mouseleave", scheduleHidePopover);
      link.addEventListener("focusout", scheduleHidePopover);
    });

    window.addEventListener("scroll", hidePopoverImmediate, { passive: true });
  }

  // 13. Timeline Toolbar (sort & month jump)
  document.querySelectorAll("[data-timeline-toolbar]").forEach((toolbar) => {
    const container = toolbar.closest(".page-timeline, .widget-timeline") || toolbar.parentElement;
    const track =
      container?.querySelector(".timeline-track") ||
      (toolbar.nextElementSibling?.classList.contains("timeline-track")
        ? toolbar.nextElementSibling
        : null);
    if (!track) return;

    const sortBtn = toolbar.querySelector("[data-timeline-sort]");
    if (sortBtn) {
      sortBtn.addEventListener("click", () => {
        const entries = Array.from(track.children).filter((el) =>
          el.classList.contains("timeline-entry"),
        );
        if (entries.length > 1) {
          const frag = document.createDocumentFragment();
          for (let i = entries.length - 1; i >= 0; i--) {
            frag.appendChild(entries[i]);
          }
          track.appendChild(frag);
        }
        const wasPressed = sortBtn.getAttribute("aria-pressed") === "true";
        const nextPressed = !wasPressed;
        sortBtn.setAttribute("aria-pressed", String(nextPressed));
        sortBtn.textContent = nextPressed ? "切换正序 ⇅" : "切换倒序 ⇅";
      });
    }

    const jumpSelect = toolbar.querySelector("[data-timeline-jump]");
    if (jumpSelect instanceof HTMLSelectElement) {
      jumpSelect.addEventListener("change", () => {
        const monthVal = jumpSelect.value;
        if (!monthVal) return;
        const target = Array.from(track.querySelectorAll(".timeline-entry")).find(
          (el) => el.getAttribute("data-month") === monthVal,
        );
        if (target) {
          target.scrollIntoView({ behavior: "smooth", block: "start" });
          target.classList.remove("timeline-flash");
          void target.offsetWidth;
          target.classList.add("timeline-flash");
          if (target._flashTimer) clearTimeout(target._flashTimer);
          target._flashTimer = setTimeout(() => {
            target.classList.remove("timeline-flash");
          }, 1600);
        }
        jumpSelect.selectedIndex = 0;
      });
    }
  });

  // 14. Local search modal (⌘K / /) with token highlighting, heading matches, & keyboard nav
  const backdrop = document.getElementById("search-backdrop");
  const input = document.getElementById("search-input");
  const resultsEl = document.getElementById("search-results");
  let searchData = null;
  let selectedIndex = -1;

  const loadIndex = async () => {
    if (searchData) return searchData;
    try {
      const res = await fetch(`${basePath}search-index.json`);
      searchData = await res.json();
    } catch {
      searchData = [];
    }
    return searchData;
  };

  const highlightTokens = (text, tokens) => {
    if (!text) return "";
    if (!tokens || tokens.length === 0) return escapeHtml(text);
    const unique = Array.from(new Set(tokens.filter(Boolean))).sort((a, b) => b.length - a.length);
    if (unique.length === 0) return escapeHtml(text);
    const pattern = new RegExp(unique.map(escapeRegex).join("|"), "gi");
    let out = "";
    let lastIndex = 0;
    let match;
    while ((match = pattern.exec(text)) !== null) {
      if (match.index > lastIndex) {
        out += escapeHtml(text.slice(lastIndex, match.index));
      }
      out += `<mark class="search-mark">${escapeHtml(match[0])}</mark>`;
      lastIndex = match.index + match[0].length;
      if (match[0].length === 0) pattern.lastIndex++;
    }
    if (lastIndex < text.length) {
      out += escapeHtml(text.slice(lastIndex));
    }
    return out;
  };

  const updateSelectedResult = (nextIdx) => {
    if (!resultsEl) return;
    const items = Array.from(resultsEl.querySelectorAll(".search-result-item"));
    if (items.length === 0) {
      selectedIndex = -1;
      return;
    }
    selectedIndex = ((nextIdx % items.length) + items.length) % items.length;
    items.forEach((el, i) => {
      el.classList.toggle("selected", i === selectedIndex);
    });
    items[selectedIndex]?.scrollIntoView({ block: "nearest" });
  };

  const renderSearch = (q) => {
    if (!resultsEl || !searchData) return;
    const query = q.trim().toLowerCase();
    if (!query) {
      selectedIndex = -1;
      resultsEl.innerHTML = `<div class="search-empty">输入关键词搜索笔记标题、章节、日期或正文…</div>`;
      return;
    }
    const tokens = query.split(/\s+/).filter(Boolean);
    const hits = [];

    for (const item of searchData) {
      const titleLower = (item.title || "").toLowerCase();
      const subtitleLower = (item.subtitle || "").toLowerCase();
      const tagsLower = Array.isArray(item.tags) ? item.tags.join(" ").toLowerCase() : "";
      const content = item.content || "";
      const contentLower = content.toLowerCase();
      const hay = `${titleLower} ${subtitleLower} ${tagsLower} ${contentLower}`;

      if (tokens.every((t) => hay.includes(t))) {
        let snippet = item.excerpt || "";
        const firstPos = contentLower.indexOf(tokens[0]);
        if (firstPos !== -1) {
          const start = Math.max(0, firstPos - 36);
          const end = Math.min(content.length, firstPos + 110);
          snippet =
            (start > 0 ? "…" : "") +
            content.slice(start, end) +
            (end < content.length ? "…" : "");
        }
        const titleMatched = tokens.every((t) => titleLower.includes(t));
        hits.push({
          rank: titleMatched ? 0 : 2,
          url: item.url,
          titleHtml: highlightTokens(item.title, tokens),
          metaText: item.section,
          badgeText: "",
          snippetHtml: highlightTokens(snippet, tokens),
        });
      }

      if (Array.isArray(item.headings)) {
        for (const h of item.headings) {
          if (!h || !h.id || !h.text) continue;
          const hLower = h.text.toLowerCase();
          const combined = `${titleLower} ${hLower}`;
          if (tokens.every((t) => combined.includes(t)) && tokens.some((t) => hLower.includes(t))) {
            hits.push({
              rank: 1,
              url: `${item.url}#${h.id}`,
              titleHtml: `${highlightTokens(item.title, tokens)} <span class="search-result-sep">›</span> ${highlightTokens(h.text, tokens)}`,
              metaText: item.section,
              badgeText: "章节",
              snippetHtml: item.subtitle ? highlightTokens(item.subtitle, tokens) : "",
            });
          }
        }
      }
    }

    if (hits.length === 0) {
      selectedIndex = -1;
      resultsEl.innerHTML = `<div class="search-empty">没有找到与 “${escapeHtml(q)}” 匹配的笔记</div>`;
      return;
    }

    hits.sort((a, b) => a.rank - b.rank);
    const sliced = hits.slice(0, 20);

    resultsEl.innerHTML = sliced
      .map(
        (hit, idx) =>
          `<a class="search-result-item${idx === 0 ? " selected" : ""}" href="${escapeHtml(hit.url)}" data-result-index="${idx}">` +
          `<div class="search-result-head">` +
          `<span class="search-result-title">${hit.titleHtml}</span>` +
          (hit.badgeText ? `<span class="search-result-badge">${escapeHtml(hit.badgeText)}</span>` : "") +
          (hit.metaText ? `<span class="search-result-section">${escapeHtml(hit.metaText)}</span>` : "") +
          `</div>` +
          (hit.snippetHtml ? `<div class="search-result-snippet">${hit.snippetHtml}</div>` : "") +
          `</a>`,
      )
      .join("");
    selectedIndex = 0;
  };

  resultsEl?.addEventListener("mousemove", (e) => {
    const target = e.target;
    if (!(target instanceof Element)) return;
    const item = target.closest(".search-result-item");
    if (!item) return;
    const idx = Number(item.getAttribute("data-result-index"));
    if (!Number.isNaN(idx) && idx !== selectedIndex) {
      const items = resultsEl.querySelectorAll(".search-result-item");
      items.forEach((el, i) => el.classList.toggle("selected", i === idx));
      selectedIndex = idx;
    }
  });

  resultsEl?.addEventListener("click", (e) => {
    const target = e.target;
    if (target instanceof Element && target.closest(".search-result-item")) {
      closeSearch();
    }
  });

  const openSearch = async () => {
    if (!backdrop || !input) return;
    backdrop.classList.add("open");
    await loadIndex();
    renderSearch(input.value);
    input.focus();
  };

  const closeSearch = () => backdrop?.classList.remove("open");

  document.getElementById("search-trigger")?.addEventListener("click", openSearch);
  backdrop?.addEventListener("click", (e) => {
    if (e.target === backdrop) closeSearch();
  });
  input?.addEventListener("input", () => renderSearch(input.value));

  document.addEventListener("keydown", (e) => {
    const searchOpen = backdrop?.classList.contains("open");
    if (searchOpen) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        updateSelectedResult(selectedIndex + 1);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        updateSelectedResult(selectedIndex - 1);
        return;
      }
      if (e.key === "Enter" && selectedIndex >= 0 && resultsEl) {
        const activeItem = resultsEl.querySelector(".search-result-item.selected");
        const href = activeItem?.getAttribute("href");
        if (href) {
          e.preventDefault();
          closeSearch();
          window.location.href = href;
          return;
        }
      }
    }

    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      openSearch();
    } else if (
      e.key === "/" &&
      document.activeElement?.tagName !== "INPUT" &&
      document.activeElement?.tagName !== "TEXTAREA" &&
      document.activeElement?.tagName !== "SELECT" &&
      !(document.activeElement instanceof HTMLElement && document.activeElement.isContentEditable)
    ) {
      e.preventDefault();
      openSearch();
    } else if (e.key === "Escape") {
      closeLightbox();
      hidePopoverImmediate();
      closeSearch();
      closeNav();
      setAppearanceOpen(false);
    }
  });
})();
