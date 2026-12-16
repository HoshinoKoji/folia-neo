(() => {
  const root = document.documentElement;
  const body = document.body;
  const pageTheme = root.dataset.pageTheme || "";
  const defaultTheme = root.dataset.defaultTheme || "pastel";
  const basePath = root.dataset.basePath || "/";

  // 1. Dark / Light mode persistence
  const savedMode = localStorage.getItem("hoshino-mode");
  const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  const applyMode = (mode) => {
    root.dataset.mode = mode;
    const btn = document.getElementById("mode-toggle");
    if (btn) btn.textContent = mode === "dark" ? "☾" : "☀";
  };
  applyMode(savedMode || (prefersDark ? "dark" : "light"));

  document.getElementById("mode-toggle")?.addEventListener("click", () => {
    const next = root.dataset.mode === "dark" ? "light" : "dark";
    localStorage.setItem("hoshino-mode", next);
    applyMode(next);
  });

  // 2. Theme switcher
  const savedTheme = localStorage.getItem("hoshino-theme");
  const applyTheme = (themeId) => {
    root.dataset.theme = themeId;
    document.querySelectorAll(".theme-option").forEach((el) => {
      el.classList.toggle("active", el.dataset.themeOption === themeId);
    });
  };
  applyTheme(pageTheme || savedTheme || defaultTheme);

  const themeBtn = document.getElementById("theme-toggle");
  const themeMenu = document.getElementById("theme-menu");
  themeBtn?.addEventListener("click", (e) => {
    e.stopPropagation();
    themeMenu?.classList.toggle("open");
  });
  document.addEventListener("click", () => themeMenu?.classList.remove("open"));
  document.querySelectorAll(".theme-option").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.dataset.themeOption;
      if (!id) return;
      localStorage.setItem("hoshino-theme", id);
      applyTheme(id);
      themeMenu?.classList.remove("open");
    });
  });

  // 3. Mobile sidebar drawer
  const menuBtn = document.getElementById("menu-toggle");
  const scrim = document.getElementById("sidebar-scrim");
  const closeNav = () => body.classList.remove("nav-open");
  menuBtn?.addEventListener("click", () => body.classList.toggle("nav-open"));
  scrim?.addEventListener("click", closeNav);

  // 4. Classical inline notes 〈…〉 toggle
  const notesBtn = document.getElementById("notes-toggle");
  if (notesBtn) {
    const savedNotes = localStorage.getItem("hoshino-notes-collapsed") === "true";
    if (savedNotes) {
      body.classList.add("notes-collapsed");
      notesBtn.setAttribute("aria-pressed", "true");
    }
    notesBtn.addEventListener("click", () => {
      const collapsed = body.classList.toggle("notes-collapsed");
      localStorage.setItem("hoshino-notes-collapsed", String(collapsed));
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

  // 5. Sidebar mascot click bubble Easter egg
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

  // 6. TOC scroll spy
  const tocLinks = Array.from(document.querySelectorAll(".toc-item a"));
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

  // 7. Local search modal (⌘K / /)
  const backdrop = document.getElementById("search-backdrop");
  const input = document.getElementById("search-input");
  const resultsEl = document.getElementById("search-results");
  let searchData = null;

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

  const escapeHtml = (s) =>
    s
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  const renderSearch = (q) => {
    if (!resultsEl || !searchData) return;
    const query = q.trim().toLowerCase();
    if (!query) {
      resultsEl.innerHTML = `<div class="search-empty">输入关键词搜索笔记标题、日期或正文…</div>`;
      return;
    }
    const tokens = query.split(/\s+/).filter(Boolean);
    const hits = [];

    for (const item of searchData) {
      const hay = `${item.title} ${item.subtitle || ""} ${item.tags.join(" ")} ${item.content}`.toLowerCase();
      if (!tokens.every((t) => hay.includes(t))) continue;

      let snippet = item.excerpt;
      const firstPos = item.content.toLowerCase().indexOf(tokens[0]);
      if (firstPos !== -1) {
        const start = Math.max(0, firstPos - 36);
        const end = Math.min(item.content.length, firstPos + 110);
        snippet = (start > 0 ? "…" : "") + item.content.slice(start, end) + (end < item.content.length ? "…" : "");
      }
      hits.push({ item, snippet });
    }

    if (hits.length === 0) {
      resultsEl.innerHTML = `<div class="search-empty">没有找到与 “${escapeHtml(q)}” 匹配的笔记</div>`;
      return;
    }

    resultsEl.innerHTML = hits
      .slice(0, 16)
      .map(
        ({ item, snippet }) =>
          `<a class="search-result-item" href="${escapeHtml(item.url)}">` +
          `<div><span class="search-result-title">${escapeHtml(item.title)}</span>` +
          `<span class="search-result-section">${escapeHtml(item.section)}</span></div>` +
          `<div class="search-result-snippet">${escapeHtml(snippet)}</div>` +
          `</a>`,
      )
      .join("");
  };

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
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      openSearch();
    } else if (
      e.key === "/" &&
      document.activeElement?.tagName !== "INPUT" &&
      document.activeElement?.tagName !== "TEXTAREA"
    ) {
      e.preventDefault();
      openSearch();
    } else if (e.key === "Escape") {
      closeSearch();
      closeNav();
    }
  });
})();
