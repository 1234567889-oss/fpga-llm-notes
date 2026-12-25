(() => {
  const STORE_KEY = "fpga_notes_state_v2";
  const THEMES = ["light", "dark", "sepia"];
  const THEME_ICON = { light: "☀️", dark: "🌙", sepia: "📜" };
  const THEME_COLOR = { light: "#ffffff", dark: "#161b22", sepia: "#fbf6e9" };

  let catalog = null;
  let studyData = null;
  let reportData = null;
  let rotQuantData = null;
  let uniLogData = null;
  let quizzes = [];
  let searchIndex = [];
  let deferredInstall = null;

  let curTab = "home";
  let inReader = false;
  let curReaderKind = "study";
  let quizFilter = "all";
  let quizIdx = 0;
  let quizOrder = [];
  let quizFlipped = false;
  let lbZoom = 1;
  let toastTimer = null;

  const state = loadState();

  function loadState() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORE_KEY) || "{}");
      return {
        theme: THEMES.includes(raw.theme) ? raw.theme : "light",
        fontSize: typeof raw.fontSize === "number" ? Math.min(21, Math.max(12.5, raw.fontSize)) : 15.5,
        quizStatus: raw.quizStatus && typeof raw.quizStatus === "object" ? raw.quizStatus : {},
        lastRead: raw.lastRead || null
      };
    } catch {
      return { theme: "light", fontSize: 15.5, quizStatus: {}, lastRead: null };
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(state));
    } catch {}
  }

  function applyThemeAndFont() {
    document.documentElement.setAttribute("data-theme", state.theme);
    document.documentElement.style.setProperty("--fs", state.fontSize + "px");
    const btn = document.getElementById("btn-theme");
    if (btn) btn.textContent = THEME_ICON[state.theme];
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", THEME_COLOR[state.theme]);
  }

  function showToast(msg, ms = 2200) {
    const el = document.getElementById("toast");
    if (!el) return;
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), ms);
  }

  function escHtml(s) {
    return String(s || "").replace(/[&<>"']/g, m => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
  }

  async function fetchJson(url) {
    const res = await fetch(url, { cache: "no-cache" });
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${url}`);
    return res.json();
  }

  // ==================== Navigation & Topbar ====================
  function updateTopbar() {
    const left = document.getElementById("topbar-left");
    const tocBtn = document.getElementById("btn-toc");
    if (inReader) {
      const title = curReaderKind === "unilog"
        ? "UniLog-BF16 · 零乘法引擎"
        : curReaderKind === "report"
          ? "VCU118 工程签核笔记"
          : curReaderKind === "rotquant"
            ? "RotationQuant · RoPE+FSA"
            : "2B-4T 预备周精讲";
      left.innerHTML = `<button class="back-btn" id="btn-back-home">‹ 项目</button><span class="brand-title">${title}</span>`;
      document.getElementById("btn-back-home").onclick = () => {
        inReader = false;
        showView("home");
      };
      tocBtn.hidden = false;
    } else {
      left.innerHTML = `<img class="brand-icon" src="./assets/icon.svg" alt="" width="24" height="24"><span class="brand-title">FPGA · LLM 研学笔记</span>`;
      tocBtn.hidden = true;
    }
  }

  function showView(name) {
    const views = ["home", "reader", "quiz", "search", "settings"];
    views.forEach(v => {
      const el = document.getElementById("view-" + v);
      if (el) el.hidden = v !== name;
    });
    inReader = (name === "reader");
    if (name !== "reader") curTab = name;
    document.querySelectorAll(".tab-btn").forEach(b => {
      const on = b.dataset.tab === (inReader ? "home" : curTab);
      b.classList.toggle("active", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
    });
    updateTopbar();
    if (name === "home") renderHome();
    if (name === "quiz") renderQuiz();
    if (name === "search") renderSearch();
    if (name === "settings") renderSettings();
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  // ==================== View 1: Project-Grouped Home ====================
  function renderHome() {
    const root = document.getElementById("view-home");
    if (!catalog) return;

    const doneDays = catalog.days.filter(d => d.status === "done").length;
    const totalDays = catalog.days.length;
    const pct = Math.round((doneDays / Math.max(1, totalDays)) * 100);

    const resumeHtml = state.lastRead ? `
      <div class="resume-bar" id="resume-bar">
        <div class="resume-meta">
          <div class="resume-kicker">上次读到</div>
          <div class="resume-title">${escHtml(state.lastRead.label)}</div>
        </div>
        <span class="resume-cta">继续阅读 ›</span>
      </div>
    ` : "";

    const dayPills = catalog.days.map(d => {
      if (d.status === "done") {
        return `<button class="day-pill done" data-day="${d.id}">✓ ${escHtml(d.chip)}</button>`;
      }
      return `<span class="day-pill pending">${escHtml(d.chip)}</span>`;
    }).join("");

    const rtlBook = catalog.archives.find(a => a.id === "rtl");
    const collabBook = catalog.archives.find(a => a.id === "collab");
    const ulDoc = catalog.uniLog || null;
    const mRep = catalog.milestoneReport || null;
    const rqDoc = catalog.rotationQuant || null;
    const ulQuizCnt = quizzes.filter(q => q.group === "unilog").length;

    const uniLogSectionHtml = ulDoc ? `
      <section class="proj-section">
        <div class="proj-head">
          <h2 class="proj-title">⚡ 当前主线 · UniLog-BF16（研一独立一作）</h2>
          <span class="proj-badge wip">V3.6 进行中 · TVLSI</span>
        </div>
        <div class="hero-card unilog" id="unilog-card">
          <div class="hero-top">
            <div>
              <div class="hero-kicker">IEEE TVLSI · 8 合 1 零乘法 BF16 对数向量引擎 · 0 DSP · 341 MHz</div>
              <h3 class="hero-title">${escHtml(ulDoc.title)}</h3>
              <p class="hero-sub">${escHtml(ulDoc.meta)}</p>
            </div>
          </div>
          ${(ulDoc.shortcuts && ulDoc.shortcuts.length) ? `
            <div class="unilog-chip-row">
              ${ulDoc.shortcuts.map(sc =>
                `<a class="unilog-chip" href="#unilog/${escHtml(sc.anchor)}" data-unilog-jump="${escHtml(sc.anchor)}">${escHtml(sc.title)}</a>`
              ).join("")}
            </div>
          ` : ""}
          <div class="hero-cta-row">
            <button class="hero-btn" id="open-unilog-doc">⚡ 从零全文精读</button>
            <button class="hero-btn ghost" id="open-unilog-quiz">🧠 UniLog 刷题 (${ulQuizCnt} 题)</button>
          </div>
        </div>
      </section>
    ` : "";

    const milestoneCardHtml = mRep ? `
      <div class="book-card" id="milestone-card">
        <a class="book-main" href="#report/rep-sec0" id="open-milestone-report">
          <div class="book-icon milestone">🚀</div>
          <div class="book-info">
            <div class="book-title-row">
              <div class="book-title">${escHtml(mRep.title)}</div>
              ${mRep.badge ? `<span class="mini-tag">${escHtml(mRep.badge)}</span>` : ""}
            </div>
            <div class="book-meta">${escHtml(mRep.meta)}</div>
          </div>
          <span class="book-arrow">›</span>
        </a>
        ${(mRep.shortcuts && mRep.shortcuts.length) ? `
          <div class="shortcut-row">
            ${mRep.shortcuts.map(sc =>
              `<a class="shortcut-chip" href="#report/${escHtml(sc.anchor)}" data-report-jump="${escHtml(sc.anchor)}">${escHtml(sc.title)}</a>`
            ).join("")}
          </div>
        ` : ""}
      </div>
    ` : "";

    const rotQuantSectionHtml = rqDoc ? `
      <section class="proj-section">
        <div class="proj-head">
          <h2 class="proj-title">📁 项目二 · RotationQuant / LLaMA-2-7B</h2>
          <span class="proj-badge active">已闭合 · 350 MHz</span>
        </div>
        <div class="book-card" id="rotquant-card">
          <a class="book-main" href="#rotquant/rq-ch0" id="open-rotquant-doc">
            <div class="book-icon rotquant">🔄</div>
            <div class="book-info">
              <div class="book-title-row">
                <div class="book-title">${escHtml(rqDoc.title)}</div>
                ${rqDoc.badge ? `<span class="mini-tag purple">${escHtml(rqDoc.badge)}</span>` : ""}
              </div>
              <div class="book-meta">${escHtml(rqDoc.meta)}</div>
            </div>
            <span class="book-arrow">›</span>
          </a>
          ${(rqDoc.shortcuts && rqDoc.shortcuts.length) ? `
            <div class="shortcut-row">
              ${rqDoc.shortcuts.map(sc =>
                `<a class="shortcut-chip" href="#rotquant/${escHtml(sc.anchor)}" data-rotquant-jump="${escHtml(sc.anchor)}">${escHtml(sc.title)}</a>`
              ).join("")}
            </div>
          ` : ""}
        </div>
      </section>
    ` : "";

    const renderArchiveCard = (book, isCollab) => {
      if (!book) return "";
      const chips = (book.shortcuts || []).map(sc =>
        `<a class="shortcut-chip" href="${escHtml(book.href)}#${escHtml(sc.anchor)}" data-archive-jump="${escHtml(book.title)} · ${escHtml(sc.title)}">${escHtml(sc.title)}</a>`
      ).join("");
      return `
        <div class="book-card">
          <a class="book-main" href="${escHtml(book.href)}" data-archive-open="${escHtml(book.title)}">
            <div class="book-icon ${isCollab ? "collab" : ""}">${isCollab ? "🗂️" : "💻"}</div>
            <div class="book-info">
              <div class="book-title">${escHtml(book.title)}</div>
              <div class="book-meta">${escHtml(book.meta)}</div>
            </div>
            <span class="book-arrow">›</span>
          </a>
          ${chips ? `<div class="shortcut-row">${chips}</div>` : ""}
        </div>
      `;
    };

    root.innerHTML = `
      ${resumeHtml}

      ${uniLogSectionHtml}

      <section class="proj-section">
        <div class="proj-head">
          <h2 class="proj-title">📁 项目一 · VCU118 / BitNet-b1.58-2B-4T</h2>
          <span class="proj-badge active">进行中 · 新主线</span>
        </div>

        <div class="hero-card">
          <div class="hero-top">
            <div>
              <div class="hero-kicker">IEEE TVLSI · 0-HBM 双 DDR4 稀疏加速器</div>
              <h3 class="hero-title">预备周系统精讲笔记</h3>
              <p class="hero-sub">连贯长文上下滑动阅读 · 内置 11 张高清矢量架构图与时序图 · 覆盖模型算账、稀疏路由、6 列竞品、DDR4/AXI 与非 TGQ/XDMA 全栈</p>
            </div>
          </div>

          <div class="hero-progress">
            <div class="hero-progress-row">
              <span>当前进度：已更新至 Day ${doneDays}（共 ${totalDays} 天）</span>
              <span>${pct}%</span>
            </div>
            <div class="hero-track"><div class="hero-fill" style="width:${pct}%"></div></div>
          </div>

          <div class="day-pills">${dayPills}</div>

          <div class="hero-cta-row">
            <button class="hero-btn" id="open-full-study">📖 连续全文阅读</button>
            <button class="hero-btn ghost" id="open-quiz-shortcut">🧠 刷题复习 (${quizzes.length} 题)</button>
          </div>
        </div>

        ${milestoneCardHtml}
      </section>

      ${rotQuantSectionHtml}

      <section class="proj-section">
        <div class="proj-head">
          <h2 class="proj-title">📁 项目三 · ZC706 / TeLLMe Phase-1</h2>
          <span class="proj-badge archive">已封存归档</span>
        </div>
        ${renderArchiveCard(rtlBook, false)}
        ${renderArchiveCard(collabBook, true)}
      </section>
    `;

    const rb = document.getElementById("resume-bar");
    if (rb) {
      rb.onclick = () => {
        const lr = state.lastRead;
        if (!lr) return;
        if (lr.type === "unilog") {
          openReader("unilog", lr.anchor);
        } else if (lr.type === "study") {
          openReader("study", lr.anchor);
        } else if (lr.type === "report") {
          openReader("report", lr.anchor);
        } else if (lr.type === "rotquant") {
          openReader("rotquant", lr.anchor);
        } else if (lr.href) {
          location.href = lr.href;
        }
      };
    }

    document.getElementById("open-unilog-doc")?.addEventListener("click", () => openReader("unilog", "ul-ch0"));
    document.getElementById("open-unilog-quiz")?.addEventListener("click", () => {
      quizFilter = "unilog";
      rebuildQuizOrder(false);
      showView("quiz");
    });
    root.querySelectorAll("[data-unilog-jump]").forEach(a => {
      a.onclick = e => {
        e.preventDefault();
        openReader("unilog", a.dataset.unilogJump);
      };
    });
    document.getElementById("open-full-study").onclick = () => openReader("study", "day00");
    document.getElementById("open-quiz-shortcut").onclick = () => showView("quiz");
    document.getElementById("open-milestone-report")?.addEventListener("click", e => {
      e.preventDefault();
      openReader("report", "rep-sec0");
    });
    root.querySelectorAll("[data-report-jump]").forEach(a => {
      a.onclick = e => {
        e.preventDefault();
        openReader("report", a.dataset.reportJump);
      };
    });
    document.getElementById("open-rotquant-doc")?.addEventListener("click", e => {
      e.preventDefault();
      openReader("rotquant", "rq-ch0");
    });
    root.querySelectorAll("[data-rotquant-jump]").forEach(a => {
      a.onclick = e => {
        e.preventDefault();
        openReader("rotquant", a.dataset.rotquantJump);
      };
    });
    root.querySelectorAll(".day-pill.done").forEach(btn => {
      btn.onclick = () => openReader("study", btn.dataset.day);
    });
    root.querySelectorAll("[data-archive-open], [data-archive-jump]").forEach(a => {
      a.addEventListener("click", () => {
        const label = a.dataset.archiveOpen || a.dataset.archiveJump;
        state.lastRead = { type: "archive", label, href: a.getAttribute("href") };
        saveState();
      });
    });
  }

  // ==================== View 2: Continuous Scroll Reader ====================
  async function ensureReaderData(kind) {
    if (kind === "unilog") {
      if (!uniLogData) uniLogData = await fetchJson("./data/unilog_bf16.json");
      return uniLogData;
    }
    if (kind === "report") {
      if (!reportData) reportData = await fetchJson("./data/milestone_report.json");
      return reportData;
    }
    if (kind === "rotquant") {
      if (!rotQuantData) rotQuantData = await fetchJson("./data/rotationquant.json");
      return rotQuantData;
    }
    if (!studyData) studyData = await fetchJson("./data/study_all.json");
    return studyData;
  }

  async function openReader(kind, targetId) {
    const data = await ensureReaderData(kind);
    curReaderKind = kind;
    renderReader(kind, data);
    showView("reader");
    if (targetId) {
      setTimeout(() => {
        const el = document.getElementById(targetId);
        if (el) el.scrollIntoView({ behavior: "instant", block: "start" });
      }, 40);
    }
    const ch = (data.chapters || []).find(c => c.id === targetId || (c.sections || []).some(s => s.id === targetId));
    const prefix = kind === "unilog" ? "UniLog-BF16" : kind === "report" ? "工程签核笔记" : kind === "rotquant" ? "RotationQuant" : "2B-4T 精讲";
    const defAnchor = kind === "unilog" ? "ul-ch0" : kind === "report" ? "rep-sec0" : kind === "rotquant" ? "rq-ch0" : "day00";
    state.lastRead = {
      type: kind,
      anchor: targetId || defAnchor,
      label: ch ? `${prefix} · ${ch.shortTitle}` : prefix
    };
    saveState();
  }

  function openStudyReader(targetId) {
    return openReader("study", targetId);
  }

  function renderReader(kind, data) {
    const root = document.getElementById("view-reader");
    if (!data || root.dataset.renderedKind === kind) return;

    const chapters = data.chapters || [];
    const jumpBtns = chapters.map((ch, idx) =>
      `<button class="chapter-jump-btn ${idx === 0 ? "active" : ""}" data-jump="${escHtml(ch.id)}">${escHtml(ch.shortTitle)}</button>`
    ).join("");

    const chaptersHtml = chapters.map(ch => {
      const secsHtml = (ch.sections || []).map(sec => `
        <div class="article-sec" id="${escHtml(sec.id)}">
          <h3>${escHtml(sec.title)}</h3>
          ${sec.html}
        </div>
      `).join("");

      const qaHtml = (ch.quizzes && ch.quizzes.length) ? `
        <div class="inline-quiz-box" id="${escHtml(ch.id)}-quiz">
          <div class="article-sec">
            <h3>✅ ${escHtml(ch.shortTitle)} · 过关自检（点击看答案）</h3>
            ${ch.quizzes.map((q, i) => `
              <details class="inline-qa">
                <summary>Q${i + 1}（${escHtml(q.category)}）：${escHtml(q.question)}</summary>
                <div class="inline-qa-ans">${q.answerHtml}</div>
              </details>
            `).join("")}
          </div>
        </div>
      ` : "";

      return `
        <article class="day-chapter" id="${escHtml(ch.id)}">
          <div class="chapter-banner">
            <span class="chapter-kicker">${escHtml(ch.kicker)}</span>
            <h2 class="chapter-title">${escHtml(ch.title)}</h2>
            <p class="chapter-sub">${escHtml(ch.subtitle)}</p>
          </div>
          ${secsHtml}
          ${qaHtml}
        </article>
      `;
    }).join("");

    const introTitle = (kind === "unilog" || kind === "report" || kind === "rotquant")
      ? (data.introTitle || "📘 学习笔记")
      : "📘 BitNet-b1.58-2B-4T 预备周精讲（连贯全文版）";
    const introSub = (kind === "unilog" || kind === "report" || kind === "rotquant")
      ? (data.introSub || "")
      : "直接上下滑动一口气读完 · 所有架构图均可点击 ⛶ 放大 自由缩放 · 宽表格左侧第一列已固定可左右滑";

    root.innerHTML = `
      <div class="reader-intro">
        <h1>${escHtml(introTitle)}</h1>
        <p>${escHtml(introSub)}</p>
        <div class="chapter-jump-bar">${jumpBtns}</div>
      </div>
      ${chaptersHtml}
    `;
    root.dataset.renderedKind = kind;

    // Build TOC Drawer
    const drawerTitle = document.querySelector("#drawer .drawer-head span");
    if (drawerTitle) {
      drawerTitle.textContent = kind === "unilog"
        ? "📑 UniLog-BF16 目录"
        : kind === "report"
          ? "📑 工程签核目录"
          : kind === "rotquant"
            ? "📑 RotationQuant 目录"
            : "📑 预备周目录";
    }

    const drawerBody = document.getElementById("drawer-body");
    drawerBody.innerHTML = chapters.map(ch => `
      <div class="toc-day-title">${escHtml(ch.kicker)} · ${escHtml(ch.shortTitle)}</div>
      <a class="toc-link" href="#${escHtml(ch.id)}" data-toc-id="${escHtml(ch.id)}">📌 章节开头</a>
      ${(ch.sections || []).map(s =>
        `<a class="toc-link" href="#${escHtml(s.id)}" data-toc-id="${escHtml(s.id)}">${escHtml(s.title)}</a>`
      ).join("")}
      ${(ch.quizzes && ch.quizzes.length) ? `<a class="toc-link" href="#${escHtml(ch.id)}-quiz" data-toc-id="${escHtml(ch.id)}-quiz">✅ 过关自检 (${ch.quizzes.length} 题)</a>` : ""}
    `).join("");

    const labelPrefix = kind === "unilog" ? "UniLog-BF16 · " : kind === "report" ? "工程签核笔记 · " : kind === "rotquant" ? "RotationQuant · " : "2B-4T 精讲 · ";
    drawerBody.querySelectorAll("[data-toc-id]").forEach(a => {
      a.onclick = e => {
        e.preventDefault();
        toggleDrawer(false);
        const id = a.dataset.tocId;
        const target = document.getElementById(id);
        if (target) target.scrollIntoView({ behavior: "instant", block: "start" });
        state.lastRead = { type: kind, anchor: id, label: labelPrefix + a.textContent.trim() };
        saveState();
      };
    });

    root.querySelectorAll("[data-jump]").forEach(btn => {
      btn.onclick = () => {
        root.querySelectorAll(".chapter-jump-btn").forEach(b => b.classList.remove("active"));
        btn.classList.add("active");
        const el = document.getElementById(btn.dataset.jump);
        if (el) el.scrollIntoView({ behavior: "instant", block: "start" });
      };
    });

    // Bind SVG zoom lightbox & mobile swipe hint
    root.querySelectorAll(".svg-figure").forEach(fig => {
      const title = fig.querySelector(".svg-head span")?.textContent || "架构图";
      const svgEl = fig.querySelector("svg");
      const scrollEl = fig.querySelector(".svg-scroll");
      if (scrollEl && !fig.querySelector(".svg-swipe-hint")) {
        const hint = document.createElement("div");
        hint.className = "svg-swipe-hint";
        hint.textContent = "← 左右滑动看全图 · 点击图或右上角“放大”全屏缩放 →";
        fig.insertBefore(hint, scrollEl);
      }
      const openLb = () => { if (svgEl) openLightbox(title, svgEl.outerHTML); };
      fig.querySelector(".svg-zoom-btn")?.addEventListener("click", openLb);
      scrollEl?.addEventListener("click", openLb);
    });

    // Bind copy buttons for Verilog / code cards
    root.querySelectorAll(".code-card").forEach(card => {
      const btn = card.querySelector(".copy-code-btn");
      const codeEl = card.querySelector("code");
      if (!btn || !codeEl) return;
      btn.onclick = () => {
        const text = codeEl.textContent || "";
        const done = () => {
          const old = btn.textContent;
          btn.textContent = "✅ 已复制";
          showToast("已复制 Verilog 模板");
          setTimeout(() => { btn.textContent = old; }, 1500);
        };
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(done).catch(done);
        } else {
          done();
        }
      };
    });
  }

  // ==================== Drawer & SVG Lightbox ====================
  function toggleDrawer(force) {
    const d = document.getElementById("drawer");
    const b = document.getElementById("drawer-backdrop");
    const open = force !== undefined ? force : d.hidden;
    d.hidden = !open;
    b.hidden = !open;
  }

  function openLightbox(title, svgMarkup) {
    lbZoom = 1;
    document.getElementById("lightbox-title").textContent = title;
    const canvas = document.getElementById("lightbox-canvas");
    canvas.innerHTML = svgMarkup;
    canvas.style.width = "100%";
    canvas.classList.remove("zoomed");
    document.getElementById("lb-zoom-reset").textContent = "100%";
    document.getElementById("lightbox").hidden = false;
  }

  function setLbZoom(next) {
    lbZoom = Math.min(2.6, Math.max(0.75, next));
    const canvas = document.getElementById("lightbox-canvas");
    canvas.style.width = Math.round(lbZoom * 100) + "%";
    canvas.classList.toggle("zoomed", lbZoom > 1.01);
    document.getElementById("lb-zoom-reset").textContent = Math.round(lbZoom * 100) + "%";
  }

  // ==================== View 3: Flashcards / Quiz ====================
  function filteredQuizzes() {
    let list = quizzes.slice();
    if (quizFilter === "unilog") list = list.filter(q => q.group === "unilog");
    else if (quizFilter === "d1") list = list.filter(q => q.day === 1);
    else if (quizFilter === "d2") list = list.filter(q => q.day === 2);
    else if (quizFilter === "d3") list = list.filter(q => q.day === 3);
    else if (quizFilter === "d4") list = list.filter(q => q.day === 4);
    else if (quizFilter === "d5") list = list.filter(q => q.day === 5);
    else if (quizFilter === "report") list = list.filter(q => q.group === "report");
    else if (quizFilter === "rotquant") list = list.filter(q => q.group === "rotquant");
    else if (quizFilter === "reviewer") list = list.filter(q => (q.tags || []).some(t => t.includes("审稿")));
    else if (quizFilter === "todo") list = list.filter(q => state.quizStatus[q.id] !== "done");
    return list;
  }

  function rebuildQuizOrder(shuffle = false) {
    quizOrder = filteredQuizzes();
    if (shuffle) {
      for (let i = quizOrder.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [quizOrder[i], quizOrder[j]] = [quizOrder[j], quizOrder[i]];
      }
    }
    quizIdx = 0;
    quizFlipped = false;
  }

  function renderQuiz() {
    const root = document.getElementById("view-quiz");
    if (!quizOrder.length && quizzes.length) rebuildQuizOrder(false);
    const doneCount = quizzes.filter(q => state.quizStatus[q.id] === "done").length;

    const filters = [
      ["all", `全部 (${quizzes.length})`],
      ["unilog", "UniLog-BF16"],
      ["d1", "Day 1"],
      ["d2", "Day 2"],
      ["d3", "Day 3"],
      ["d4", "Day 4"],
      ["d5", "Day 5"],
      ["report", "工程签核"],
      ["rotquant", "RotationQuant"],
      ["reviewer", "审稿人挑刺"],
      ["todo", `待复习 (${quizzes.length - doneCount})`]
    ];

    const item = quizOrder[quizIdx];
    const st = item ? (state.quizStatus[item.id] || "") : "";

    root.innerHTML = `
      <div class="section-top">
        <h2>🧠 翻卡自检复习</h2>
        <span class="muted-note">已掌握 ${doneCount} / ${quizzes.length}</span>
      </div>
      <div class="filter-pills">
        ${filters.map(([k, lb]) =>
          `<button class="pill-btn ${quizFilter === k ? "active" : ""}" data-qf="${k}">${lb}</button>`
        ).join("")}
        <button class="pill-btn" id="btn-shuffle">🎲 打乱</button>
      </div>

      ${item ? `
        <div class="quiz-card" id="quiz-card">
          <div>
            <div class="quiz-tags">
              <span class="quiz-tag">${escHtml(item.category)}</span>
              ${item.group === "unilog" ? `<span class="quiz-tag">UniLog-BF16</span>` : item.group === "report" ? `<span class="quiz-tag">12-07 签核</span>` : item.group === "rotquant" ? `<span class="quiz-tag">RotationQuant</span>` : item.day ? `<span class="quiz-tag">Day ${item.day}</span>` : `<span class="quiz-tag">速记闪卡</span>`}
            </div>
            <p class="quiz-question">${escHtml(item.question)}</p>
            <div class="quiz-hint">${quizFlipped ? "▾ 参考答案（再次点击收起，左右滑动切题）" : "▸ 点击卡片展开参考答案（左右滑动切题）"}</div>
            ${quizFlipped ? `<div class="quiz-answer">${item.answerHtml}</div>` : ""}
          </div>
        </div>

        <div class="quiz-rate-row">
          <button class="rate-btn again ${st === "again" ? "on" : ""}" data-rate="again">😅 再复习</button>
          <button class="rate-btn fuzzy ${st === "fuzzy" ? "on" : ""}" data-rate="fuzzy">🤔 有点模糊</button>
          <button class="rate-btn done ${st === "done" ? "on" : ""}" data-rate="done">✅ 已掌握</button>
        </div>

        <div class="quiz-nav-row">
          <button class="icon-btn" id="q-prev">‹ 上一题</button>
          <span class="muted-note">${quizIdx + 1} / ${quizOrder.length}</span>
          <button class="icon-btn primary" id="q-next">下一题 ›</button>
        </div>
      ` : `<div class="setting-card"><p style="margin:0;text-align:center;">🎉 当前筛选下没有待复习的题目啦！</p></div>`}
    `;

    root.querySelectorAll("[data-qf]").forEach(b => {
      b.onclick = () => {
        quizFilter = b.dataset.qf;
        rebuildQuizOrder(false);
        renderQuiz();
      };
    });
    document.getElementById("btn-shuffle")?.addEventListener("click", () => {
      rebuildQuizOrder(true);
      renderQuiz();
      showToast("已随机打乱题序");
    });
    const card = document.getElementById("quiz-card");
    if (card) {
      let sx = 0;
      card.addEventListener("touchstart", e => { sx = e.touches[0].clientX; }, { passive: true });
      card.addEventListener("touchend", e => {
        const dx = e.changedTouches[0].clientX - sx;
        if (Math.abs(dx) > 55) {
          if (dx < 0) nextQuiz(1);
          else nextQuiz(-1);
        }
      }, { passive: true });
      card.onclick = () => {
        quizFlipped = !quizFlipped;
        renderQuiz();
      };
    }
    root.querySelectorAll("[data-rate]").forEach(b => {
      b.onclick = () => {
        if (!item) return;
        state.quizStatus[item.id] = b.dataset.rate;
        saveState();
        renderQuiz();
      };
    });
    document.getElementById("q-prev")?.addEventListener("click", () => nextQuiz(-1));
    document.getElementById("q-next")?.addEventListener("click", () => nextQuiz(1));
  }

  function nextQuiz(delta) {
    if (!quizOrder.length) return;
    quizIdx = (quizIdx + delta + quizOrder.length) % quizOrder.length;
    quizFlipped = false;
    renderQuiz();
  }

  // ==================== View 4: Cross-Project Global Search ====================
  let searchQuery = "";
  function renderSearch() {
    const root = document.getElementById("view-search");
    if (!root.dataset.mounted) {
      root.innerHTML = `
        <div class="section-top"><h2>🔍 跨项目全库搜索</h2></div>
        <div class="search-box-wrap">
          <input id="global-search" class="search-input" type="search" placeholder="搜笔记 / RTL 模块名 / 信号名 / Collab（如 UniLog / MXFP4 / GDN / φ(w) / NCO / Task 08）">
        </div>
        <div class="filter-pills" id="search-hot">
          ${["UniLog-BF16", "φ(w)", "MXFP4", "GDN", "Idle-Hold", "V3.6", "dual_5_8", "NCO", "Task 08"].map(k =>
            `<button class="pill-btn" data-hot="${k}">${k}</button>`
          ).join("")}
        </div>
        <div id="search-results"></div>
      `;
      root.dataset.mounted = "1";
      const inp = document.getElementById("global-search");
      inp.addEventListener("input", () => {
        searchQuery = inp.value.trim();
        renderSearchHits();
      });
      root.querySelectorAll("[data-hot]").forEach(b => {
        b.onclick = () => {
          inp.value = b.dataset.hot;
          searchQuery = b.dataset.hot;
          renderSearchHits();
        };
      });
    }
    renderSearchHits();
  }

  function highlightText(text, q) {
    if (!q) return escHtml(text);
    const idx = text.toLowerCase().indexOf(q.toLowerCase());
    if (idx < 0) return escHtml(text.slice(0, 120));
    const start = Math.max(0, idx - 26);
    const end = Math.min(text.length, idx + q.length + 74);
    const slice = (start > 0 ? "…" : "") + text.slice(start, end) + (end < text.length ? "…" : "");
    const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "ig");
    return escHtml(slice).replace(re, m => `<mark>${m}</mark>`);
  }

  function renderSearchHits() {
    const box = document.getElementById("search-results");
    if (!box) return;
    if (!searchQuery) {
      box.innerHTML = `<p class="muted-note">已索引 <strong>${searchIndex.length}</strong> 条内容（涵盖当前主线 UniLog-BF16 + BitNet-2B-4T + RotationQuant + 40 份 RTL 与 43 份 Collab）。点击上方热词或直接输入搜索。</p>`;
      return;
    }
    const ql = searchQuery.toLowerCase();
    const hits = searchIndex.filter(it =>
      (it.title || "").toLowerCase().includes(ql) || (it.text || "").toLowerCase().includes(ql)
    );
    if (!hits.length) {
      box.innerHTML = `<div class="setting-card"><p style="margin:0;">没有找到包含 “${escHtml(searchQuery)}” 的内容</p></div>`;
      return;
    }

    const groups = [
      ["unilog", "⚡ 当前主线 · UniLog-BF16 (IEEE TVLSI)"],
      ["rotquant", "🔄 项目二 · RotationQuant (RoPE + 31.3 FSA)"],
      ["report", "🚀 项目一 · VCU118 工程签核笔记 (12-07)"],
      ["study", "📘 项目一 · BitNet-2B-4T 预备周精讲"],
      ["rtl", "💻 项目三 · TeLLMe_ZC706 RTL 代码库"],
      ["collab", "🗂️ 项目三 · TeLLMe_V5 Collab 协作档案"]
    ];

    box.innerHTML = groups.map(([key, label]) => {
      const sub = hits.filter(h => h.book === key).slice(0, 25);
      if (!sub.length) return "";
      return `
        <div class="search-group-title">${label}（${sub.length} 条）</div>
        ${sub.map(h => `
          <a class="search-hit" href="${escHtml(h.href)}" data-book="${escHtml(h.book)}" data-anchor="${escHtml(h.anchor || "")}" data-title="${escHtml(h.title)}">
            <div class="search-hit-title">${highlightText(h.title, searchQuery)}</div>
            <div class="search-hit-snip">${highlightText(h.text, searchQuery)}</div>
          </a>
        `).join("")}
      `;
    }).join("");

    box.querySelectorAll(".search-hit").forEach(a => {
      a.onclick = e => {
        if (a.dataset.book === "unilog" || a.dataset.book === "study" || a.dataset.book === "report" || a.dataset.book === "rotquant") {
          e.preventDefault();
          openReader(a.dataset.book, a.dataset.anchor);
        } else {
          state.lastRead = { type: "archive", label: a.dataset.title, href: a.getAttribute("href") };
          saveState();
        }
      };
    });
  }

  // ==================== View 5: Settings & Offline Cache ====================
  function renderSettings() {
    const root = document.getElementById("view-settings");
    const totalMB = catalog ? (catalog.totalBytes / (1024 * 1024)).toFixed(2) : "2.6";
    root.innerHTML = `
      <div class="section-top"><h2>⚙️ 阅读设置与离线 App</h2></div>

      <div class="setting-card">
        <h3>外观与阅读排版（全站 &amp; RTL/Collab 实时同步）</h3>
        <div class="setting-row">
          <span>主题模式</span>
          <div class="seg" id="theme-seg">
            <button data-t="light" class="${state.theme === "light" ? "active" : ""}">☀️ 日间</button>
            <button data-t="dark" class="${state.theme === "dark" ? "active" : ""}">🌙 暗黑</button>
            <button data-t="sepia" class="${state.theme === "sepia" ? "active" : ""}">📜 护眼</button>
          </div>
        </div>
        <div class="setting-row">
          <span>正文字号（当前 ${state.fontSize}px）</span>
          <div style="display:flex;gap:6px;">
            <button class="icon-btn" id="set-fdec">A-</button>
            <button class="icon-btn" id="set-freset">默认</button>
            <button class="icon-btn" id="set-finc">A+</button>
          </div>
        </div>
      </div>

      <div class="setting-card">
        <h3>📱 像原生 App 一样离线使用</h3>
        ${deferredInstall ? `<button class="action-btn" id="btn-pwa-install">📲 一键安装到手机桌面</button>` : ""}
        <button class="action-btn" id="btn-offline-all">⬇ 一键离线缓存全站（含 RTL + Collab，约 ${totalMB} MB）</button>
        <p class="muted-note" id="offline-status">缓存后在地铁、实验室断网环境也能秒开全部笔记与 Verilog 代码。</p>
        <p class="muted-note">iPhone / iPad Safari 安装：点底部 <strong>分享按钮</strong> → <strong>添加到主屏幕</strong>，桌面即出现独立图标，全屏无地址栏！</p>
      </div>

      <div class="setting-card">
        <h3>💾 学习进度备份</h3>
        <div style="display:flex;gap:8px;">
          <button class="action-btn neutral" id="btn-export">导出进度 JSON</button>
          <button class="action-btn neutral" id="btn-reset-quiz">重置刷题进度</button>
        </div>
        <p class="muted-note">版本：${escHtml(catalog?.cacheVersion || "v2.0")} · 更新：${escHtml(catalog?.builtAt || "")}</p>
      </div>
    `;

    root.querySelectorAll("#theme-seg button").forEach(b => {
      b.onclick = () => {
        state.theme = b.dataset.t;
        saveState();
        applyThemeAndFont();
        renderSettings();
      };
    });
    document.getElementById("set-fdec").onclick = () => { state.fontSize = Math.max(12.5, state.fontSize - 1); saveState(); applyThemeAndFont(); renderSettings(); };
    document.getElementById("set-freset").onclick = () => { state.fontSize = 15.5; saveState(); applyThemeAndFont(); renderSettings(); };
    document.getElementById("set-finc").onclick = () => { state.fontSize = Math.min(21, state.fontSize + 1); saveState(); applyThemeAndFont(); renderSettings(); };

    document.getElementById("btn-pwa-install")?.addEventListener("click", async () => {
      if (!deferredInstall) return;
      deferredInstall.prompt();
      await deferredInstall.userChoice;
      deferredInstall = null;
      renderSettings();
    });

    document.getElementById("btn-offline-all").onclick = async () => {
      const st = document.getElementById("offline-status");
      if (!("caches" in window)) {
        st.textContent = "当前浏览器不支持离线缓存。";
        return;
      }
      const urls = [
        "./", "./index.html", "./style.css", "./app.js", "./manifest.webmanifest",
        "./data/catalog.json", "./data/unilog_bf16.json", "./data/study_all.json", "./data/milestone_report.json", "./data/rotationquant.json", "./data/quizzes.json", "./data/search_index.json",
        "./books/bridge.css", "./books/bridge.js", "./books/tellme-rtl.html", "./books/tellme-collab.html"
      ];
      st.textContent = "正在离线缓存全站资源…";
      let ok = 0;
      const cache = await caches.open("fpga-notes-offline-v2");
      for (const u of urls) {
        try {
          const r = await fetch(u, { cache: "reload" });
          if (r.ok) { await cache.put(u, r); ok++; }
          st.textContent = `离线缓存进度：${ok} / ${urls.length}`;
        } catch {}
      }
      st.textContent = `✅ 离线缓存完成（${ok}/${urls.length} 项），断网可直接看全部笔记与 RTL 代码！`;
      showToast("全站离线缓存完成");
    };

    document.getElementById("btn-export").onclick = () => {
      const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "fpga-notes-backup.json";
      a.click();
      showToast("已导出学习进度备份");
    };

    document.getElementById("btn-reset-quiz").onclick = () => {
      state.quizStatus = {};
      saveState();
      showToast("刷题进度已重置");
    };
  }

  // ==================== Global Bindings & Boot ====================
  function bindGlobal() {
    document.getElementById("btn-theme").onclick = () => {
      const idx = THEMES.indexOf(state.theme);
      state.theme = THEMES[(idx + 1) % THEMES.length];
      saveState();
      applyThemeAndFont();
      showToast(state.theme === "light" ? "☀️ 日间模式" : state.theme === "dark" ? "🌙 暗黑模式" : "📜 护眼模式", 1200);
      if (curTab === "settings" && !inReader) renderSettings();
    };
    document.getElementById("btn-font-dec").onclick = () => {
      state.fontSize = Math.max(12.5, state.fontSize - 1);
      saveState();
      applyThemeAndFont();
    };
    document.getElementById("btn-font-inc").onclick = () => {
      state.fontSize = Math.min(21, state.fontSize + 1);
      saveState();
      applyThemeAndFont();
    };
    document.getElementById("btn-toc").onclick = () => toggleDrawer(true);
    document.getElementById("drawer-close").onclick = () => toggleDrawer(false);
    document.getElementById("drawer-backdrop").onclick = () => toggleDrawer(false);

    document.getElementById("lb-close").onclick = () => { document.getElementById("lightbox").hidden = true; };
    document.getElementById("lb-zoom-in").onclick = () => setLbZoom(lbZoom + 0.3);
    document.getElementById("lb-zoom-out").onclick = () => setLbZoom(lbZoom - 0.3);
    document.getElementById("lb-zoom-reset").onclick = () => setLbZoom(1);

    document.querySelectorAll(".tab-btn").forEach(b => {
      b.onclick = () => showView(b.dataset.tab);
    });

    const fab = document.getElementById("fab-top");
    window.addEventListener("scroll", () => {
      fab.hidden = window.scrollY < 320;
    }, { passive: true });
    fab.onclick = () => window.scrollTo({ top: 0, behavior: "smooth" });

    window.addEventListener("beforeinstallprompt", e => {
      e.preventDefault();
      deferredInstall = e;
      if (curTab === "settings") renderSettings();
    });
  }

  function registerSW() {
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("./sw.js").then(reg => {
      reg.addEventListener("updatefound", () => {
        const nw = reg.installing;
        if (!nw) return;
        nw.addEventListener("statechange", () => {
          if (nw.state === "installed" && navigator.serviceWorker.controller) {
            showToast("✨ 发现新笔记更新，刷新即可查看", 4000);
          }
        });
      });
    }).catch(() => {});
  }

  async function boot() {
    applyThemeAndFont();
    bindGlobal();
    registerSW();
    try {
      [catalog, quizzes, searchIndex] = await Promise.all([
        fetchJson("./data/catalog.json"),
        fetchJson("./data/quizzes.json"),
        fetchJson("./data/search_index.json")
      ]);
      rebuildQuizOrder(false);
      // Handle hash direct route like #unilog/ul-ch0, #study/day01, #report/rep-sec0, #rotquant/rq-ch0
      const h = location.hash || "";
      if (h.startsWith("#unilog/")) {
        await openReader("unilog", h.slice(8));
      } else if (h.startsWith("#study/")) {
        await openReader("study", h.slice(7));
      } else if (h.startsWith("#report/")) {
        await openReader("report", h.slice(8));
      } else if (h.startsWith("#rotquant/")) {
        await openReader("rotquant", h.slice(10));
      } else if (h === "#quiz") {
        showView("quiz");
      } else if (h === "#search") {
        showView("search");
      } else {
        showView("home");
      }
    } catch (err) {
      document.getElementById("view-home").innerHTML = `<div class="setting-card"><h3>加载失败</h3><p>${escHtml(err.message)}</p></div>`;
    }
  }

  boot();
})();
