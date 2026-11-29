(() => {
  const STORE_KEY = "fpga_notes_state_v2";
  const THEMES = ["light", "dark", "sepia"];
  const FULL_LABELS = { light: "☀️ 日间", dark: "🌙 暗黑", sepia: "📜 护眼" };
  const SHORT_LABELS = { light: "☀️", dark: "🌙", sepia: "📜" };
  const isCode = location.pathname.includes("tellme-rtl");

  function readState() {
    try { return JSON.parse(localStorage.getItem(STORE_KEY) || "{}"); } catch { return {}; }
  }
  function writeState(patch) {
    try {
      const cur = readState();
      localStorage.setItem(STORE_KEY, JSON.stringify({ ...cur, ...patch }));
    } catch {}
  }

  function themeLabel(t) {
    return window.innerWidth <= 520 ? (SHORT_LABELS[t] || "☀️") : (FULL_LABELS[t] || "☀️ 日间");
  }

  function applyTheme(t, persist) {
    if (!THEMES.includes(t)) t = "light";
    document.documentElement.setAttribute("data-theme", t);
    const tb = document.getElementById("themeBtn");
    if (tb) tb.textContent = themeLabel(t);
    if (persist) writeState({ theme: t });
  }

  function currentFont() {
    const raw = getComputedStyle(document.documentElement).getPropertyValue("--fs").trim();
    const n = parseFloat(raw);
    return Number.isFinite(n) ? n : (isCode ? 13.5 : 15.5);
  }

  function applyFont(px, persist) {
    const minPx = isCode ? 10.5 : 12.5;
    const maxPx = isCode ? 19 : 21;
    const clamped = Math.max(minPx, Math.min(maxPx, px));
    document.documentElement.style.setProperty("--fs", clamped + "px");
    if (persist) {
      const mainFs = isCode ? Math.min(21, Math.max(12.5, clamped + 2)) : clamped;
      writeState({ fontSize: mainFs });
    }
  }

  // 1. Sync initial theme & font size from main App
  const st = readState();
  const initialTheme = THEMES.includes(st.theme)
    ? st.theme
    : (document.documentElement.getAttribute("data-theme") || (isCode ? "dark" : "light"));
  applyTheme(initialTheme, false);

  if (typeof st.fontSize === "number") {
    const mapped = isCode ? st.fontSize - 2 : st.fontSize;
    applyFont(mapped, false);
  }

  // 2. Override legacy globals so first-click theme/font toggles never desync
  window.cycleTheme = function () {
    const cur = document.documentElement.getAttribute("data-theme") || "light";
    const next = THEMES[(THEMES.indexOf(cur) + 1) % THEMES.length];
    applyTheme(next, true);
  };

  window.adjFont = function (delta) {
    applyFont(currentFont() + delta, true);
  };

  window.addEventListener("resize", () => {
    const cur = document.documentElement.getAttribute("data-theme") || "light";
    const tb = document.getElementById("themeBtn");
    if (tb) tb.textContent = themeLabel(cur);
  });

  // 3. Slim topbar layout: single back button + secondary controls grouped with search row
  const topbar = document.querySelector(".topbar");
  if (topbar) {
    const back = document.createElement("button");
    back.className = "btn back-app-btn";
    back.textContent = "‹ 项目";
    back.setAttribute("aria-label", "返回项目首页");
    back.onclick = () => { location.href = "../index.html"; };
    topbar.insertBefore(back, topbar.firstChild);

    // Move secondary controls (A-, A+, 全折) into the search bar row so row 1 stays crisp on 390px phones
    const searchBar = topbar.querySelector(".search-bar");
    const secondaryBtns = [];
    topbar.querySelectorAll(".btn").forEach(b => {
      const t = (b.textContent || "").trim();
      if (t === "A-" || t === "A+" || t.includes("全折") || t.includes("全展")) {
        b.classList.add("secondary-ctrl");
        secondaryBtns.push(b);
      }
    });
    if (searchBar && secondaryBtns.length) {
      secondaryBtns.forEach(b => searchBar.appendChild(b));
    }

    // Shorten wrap button label slightly on ultra-narrow screens if needed
    const wrapBtn = document.getElementById("wrapBtn");
    if (wrapBtn && window.innerWidth <= 400) {
      wrapBtn.textContent = "↔ 滑";
      const origToggleWrap = window.toggleWrap;
      if (typeof origToggleWrap === "function") {
        window.toggleWrap = function () {
          origToggleWrap();
          if (window.innerWidth <= 400) {
            const on = document.body.classList.contains("wrap-on");
            wrapBtn.textContent = on ? "↩ 折" : "↔ 滑";
          }
        };
      }
    }

    let lastY = window.scrollY;
    window.addEventListener("scroll", () => {
      const y = window.scrollY;
      if (y > 100 && y > lastY + 12) {
        topbar.classList.add("compact-scroll");
      } else if (y < 50 || y < lastY - 14) {
        topbar.classList.remove("compact-scroll");
      }
      lastY = y;
    }, { passive: true });
  }

  // 4. Support deep-link anchor jump (#doc_xxx or #live_xxx) from main App search/shortcuts
  function jumpHash() {
    const id = decodeURIComponent((location.hash || "").replace(/^#/, ""));
    if (!id) return;
    if (typeof window.openDoc === "function") {
      window.openDoc(id);
    } else {
      const el = document.getElementById(id);
      if (el) {
        if (el.tagName === "DETAILS") el.open = true;
        setTimeout(() => el.scrollIntoView({ behavior: "smooth", block: "start" }), 80);
      }
    }
  }
  window.addEventListener("hashchange", jumpHash);
  setTimeout(jumpHash, 100);
})();
