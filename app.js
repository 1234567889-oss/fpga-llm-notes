import {
  applyPreferences, elText as esc, favorites, fontSize, get, preferences, put, setPreferences,
  THEMES, themeModes, toggleFavorite,
} from "./state.js";

const iconPaths = {
  home: '<path d="M3 20h18M5 4h4v16H5zM12 4h4v16h-4zM19 7l2 12"/>',
  quiz: '<rect x="4" y="6" width="13" height="15" rx="2"/><path d="M9 3h10a2 2 0 0 1 2 2v11M8 11h5m-5 4h7"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4.5 4.5"/>',
  star: '<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1 6.2-5.5-3-5.5 3 1-6.2L3 9.6l6.2-.9z"/>',
  mine: '<circle cx="12" cy="7.5" r="3.5"/><path d="M4.5 21v-2a5 5 0 0 1 5-5h5a5 5 0 0 1 5 5v2"/>',
  day: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19m0-14-1.5 1.5m-11 11L5 19"/>',
  night: '<path d="M19.5 15.5A8.4 8.4 0 0 1 8.5 4.5a8.6 8.6 0 1 0 11 11z"/>',
  sepia: '<path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6z"/><circle cx="12" cy="12" r="2.5"/>',
  papers: '<path d="M7 3h8l4 4v14H7zM15 3v5h4M10 12h6m-6 4h6M4 6v12"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5zM3 12l9 5 9-5M3 16l9 5 9-5"/>',
  code: '<path d="M7 7 2 12l5 5m10-10 5 5-5 5M14.5 4l-5 16"/>',
  folder: '<path d="M3 6h7l2 2h9v11H3zM3 11h18"/>',
  bookmark: '<path d="M6 4h12v16l-6-4-6 4z"/>',
  arrow: '<path d="m9 6 6 6-6 6"/>',
  toc: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.1M4 12h.1M4 18h.1"/>',
  share: '<path d="M12 15V3m-3 3 3-3 3 3M7 9H5v12h14V9h-2"/>',
  plus: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 12h8m-4-4v8"/>',
};
const icon = (name, size = 20) => '<svg aria-hidden="true" width="' + size + '" height="' + size +
  '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">' +
  iconPaths[name] + '</svg>';

const $ = (selector, target = document) => target.querySelector(selector);
const $$ = (selector, target = document) => [...target.querySelectorAll(selector)];
const main = $("#main");
const header = $("#app-header");
const nav = $("#app-nav");
const toast = $("#toast");
const toc = $("#toc-dialog");
const noteDialog = $("#note-dialog");
const TAB = [
  ["view-home", "书架", "home"], ["view-quiz", "刷题", "quiz"], ["view-search", "搜索", "search"],
  ["view-fav", "收藏", "star"], ["view-mine", "我的", "mine"],
];
const BOOK_ICONS = {study:"home", papers:"papers", docs:"layers", rtl:"code", collab:"folder"};
const BOOK_LABELS = {study:"预备周精讲", papers:"文献与手册", docs:"架构与硬件手册", rtl:"RTL 代码库", collab:"协作与实验档案", quiz:"刷题卡"};
const KIND_LABELS = {card:"知识点", paper:"文献", doc:"文档", rtl:"RTL 模块", quiz:"抽认卡"};
const GRADES = {again:"再复习", fuzzy:"有点模糊", known:"已掌握"};
const jsonCache = new Map();
let catalog;
let route;
let renderCount = 0;
let reading;
let pendingResume;
let scrollTimer;
let toastTimer;
let toastAction;
let installPrompt;
let registered;
let offlineStatus;
let offlineBusy = false;
let query = "";
let indexRows = [];
let queryTimer;
let quizRows = [];
let quizFilter = "all";
let quizShuffle = null;
let quizSelected;
let quizFlipped = false;
let swipe;
let lastSwipe = 0;
let favoriteFilter = "all";

history.scrollRestoration = "manual";
applyPreferences();

function getJson(url) {
  if (!jsonCache.has(url)) {
    const promise = fetch(url).then(response => {
      if (!response.ok) throw new Error("HTTP " + response.status);
      return response.json();
    }).catch(error => {
      jsonCache.delete(url);
      throw error;
    });
    jsonCache.set(url, promise);
  }
  return jsonCache.get(url);
}

function notify(text, actionLabel, action) {
  toast.innerHTML = '<span>' + esc(text) + '</span>' +
    (actionLabel ? '<button class="control" data-action="toast-action">' + esc(actionLabel) + '</button>' : '') +
    '<button class="icon-button" data-action="dismiss-toast" aria-label="关闭提示">×</button>';
  toastAction = action;
  toast.hidden = false;
  clearTimeout(toastTimer);
  if (!actionLabel) toastTimer = setTimeout(() => { toast.hidden = true; }, 4200);
}

function parseRoute(value = location.hash) {
  let parts;
  try { parts = value.slice(1).split("/").map(decodeURIComponent); } catch { parts = []; }
  const [view, type, item, target] = parts;
  if (view === "read" && ["day", "docs", "papers"].includes(type)) return {view, type, item, target};
  return {view: TAB.some(tab => tab[0] === view) ? view : "view-home", item: type};
}

const locationFor = (...parts) => "#" + parts.map(encodeURIComponent).join("/");
const dayPath = (id, target) => locationFor("read", "day", id, ...(target ? [target] : []));
const docPath = (id, target) => locationFor("read", "docs", ...[id, target].filter(Boolean));
const paperPath = id => locationFor("read", "papers", ...[id].filter(Boolean));
const recentDay = () => catalog.days.find(day => day.day === 1 && day.url) || catalog.days.find(day => day.url);
const studyName = day => day.day ? "Day " + day.day : "导读";
const tag = (label, tone = "") => '<span class="tag ' + esc(tone) + '">' + esc(label) + '</span>';

function progress(done, total, label) {
  return '<div class="progress-track" role="progressbar" aria-label="' + esc(label) +
    '" aria-valuemin="0" aria-valuemax="' + Math.max(1, total) + '" aria-valuenow="' + done +
    '"><span class="progress-fill" style="width:' + (total ? Math.round(done / total * 100) : 0) + '%"></span></div>';
}

function pageTitle(label, annotation = "") {
  return '<div class="page-title"><h1>' + esc(label) + '</h1>' +
    (annotation ? '<span class="meta mono">' + esc(annotation) + '</span>' : "") + '</div>';
}

function allowedHref(href) {
  if (typeof href !== "string" || href.length > 400) return false;
  if (href.startsWith("./books/")) {
    const [base, anchor, extra] = href.split("#");
    return !extra && (!anchor || /^[a-z0-9_-]+$/i.test(anchor)) &&
      catalog.books.some(book => book.href === base);
  }
  if (href.startsWith("#read/") || href.startsWith("#view-quiz/")) {
    const item = parseRoute(href);
    if (item.type === "day") return catalog.days.some(day => day.id === item.item);
    if (item.type === "docs") return catalog.docs.some(doc => doc.id === item.item);
    return item.type === "papers" || (item.view === "view-quiz" && /^[a-z0-9_-]+$/i.test(item.item));
  }
  return false;
}

function renderHeader() {
  const prefs = preferences();
  const theme = THEMES[prefs.theme] ? prefs.theme : "light";
  const themeIcon = {light:"day", dark:"night", sepia:"sepia"}[theme];
  const reader = route?.view === "read";
  header.innerHTML = '<div class="header-inner"><div class="header-line">' +
    (reader
      ? '<a class="quiet" href="#view-home">‹ 书架</a><button class="control" data-action="toc" data-reader-control>' +
        icon("toc", 17) + '目录</button>'
      : '<a class="brand" href="#view-home" aria-label="BitNet &amp; FPGA 研学库"><img src="./assets/icon.svg" alt="" width="36" height="36">' +
        '<span class="brand-name">BitNet &amp; FPGA<small>研学库</small></span></a>') +
    '<div class="header-group"><button class="icon-button" data-action="cycle-theme" aria-label="切换主题 · ' + THEMES[theme] + '" title="' + THEMES[theme] + '">' +
    icon(themeIcon) + '</button><button class="icon-button" data-action="font-down" aria-label="减小字号">A−</button>' +
    '<button class="icon-button" data-action="font-up" aria-label="增大字号">A+</button></div></div>' +
    (reader ? '<div class="reader-actions"><button class="control" data-action="toggle-wrap" aria-pressed="' +
      String(Boolean(prefs.wrap)) + '">' + (prefs.wrap ? "↩ 折行" : "↔ 横滑") +
      '</button><button class="control" data-action="expand" data-reader-control>全展</button>' +
      '<button class="control" data-action="collapse" data-reader-control>全折</button>' +
      '<span class="spacer"></span><button class="control" data-action="favorite-current" data-reader-control>☆ 收藏本节</button></div>' : "") +
    '</div>';
  for (const control of $$("[data-reader-control]", header)) control.disabled = !reading?.items.length;
  updateCurrentStar();
  const activeTab = reader ? "view-home" : route?.view;
  nav.innerHTML = '<div class="nav-inner">' + TAB.map(([id, label, glyph]) =>
    '<a class="nav-item" href="#' + id + '"' + (activeTab === id ? ' aria-current="page"' : "") + '>' +
    icon(glyph, 21) + '<span>' + label + '</span></a>').join("") + '</div>';
}

const resize = new ResizeObserver(() => {
  document.documentElement.style.setProperty("--top-inset", header.offsetHeight + "px");
});
resize.observe(header);

function bookTile(book) {
  let detail = book.description;
  if (book.id === "papers") detail = book.count + " 篇论文 · " + book.manualCount + " 组手册";
  if (book.id === "docs" || book.id === "collab") detail = book.count + " 份文档 · " + detail;
  if (book.id === "rtl") detail = book.count + " 份文档 · " + book.lineCount.toLocaleString("en") + " 行代码";
  const quick = book.shortcuts || [];
  return '<article class="book" data-book="' + esc(book.id) + '"><a class="book-link" href="' + esc(book.href) +
    '"><span class="tile-icon">' + icon(BOOK_ICONS[book.id]) + '</span><div class="book-copy"><h3>' + esc(book.title) +
    '</h3><span class="book-detail">' + esc(detail) + '</span></div><span class="book-arrow">' + icon("arrow", 16) + '</span></a>' +
    (quick.length ? '<div class="chip-row">' + quick.map(link => '<a class="pill" href="' +
      esc(book.href + "#" + link.anchor) + '">' + esc(link.title) + '</a>').join("") + '</div>' : "") + '</article>';
}

function renderHome() {
  const week = catalog.days.filter(day => day.day >= 1 && day.day <= 7);
  const done = week.filter(day => day.status === "done").length;
  const last = get("fgl_last_read", null);
  const hasLast = last && allowedHref(last.href);
  const newest = catalog.days.map(day => day.updatedAt || "").sort().at(-1);
  return pageTitle("书架", catalog.books.length + " 本书册") +
    '<section class="featured" data-book="study" aria-labelledby="featured-title">' +
    '<div class="chip-diagram" aria-hidden="true"><span>−1</span><span>0</span><span>+1</span></div>' +
    '<div class="model">BitNet-b1.58-2B-4T</div><h2 id="featured-title">预备周精讲</h2>' +
    '<p class="featured-intro">' + esc(catalog.books[0].description) + '</p>' +
    '<div class="progress-head"><span>预备周学习进度</span><strong id="week-progress">' + done + " / " + week.length + ' 天</strong></div>' +
    progress(done, week.length, "预备周学习进度") +
    '<div class="days-strip">' + week.map(day => '<a class="day-chip' + (day.status === "done" ? " done" : "") +
      '" href="' + dayPath(day.id) + '" aria-label="' + esc(studyName(day) + " · " + day.shortTitle + (day.status === "pending" ? " · 待学习" : "")) +
      '"><span>Day</span><span>' + day.day + '</span></a>').join("") + '</div>' +
    '<div class="featured-foot"><a href="' + esc(catalog.books[0].href) + '">导读与路线图 ' + icon("arrow", 13) + '</a>' +
    '<span>' + (newest ? esc(newest) + " 更新" : "") + '</span></div></section>' +
    '<section class="resume panel"><span class="tile-icon teal">' + icon("bookmark") + '</span><div class="resume-label">' +
    '<strong>上次读到</strong><span>' + (hasLast ? esc(last.title) : "还没有阅读记录") + '</span></div>' +
    (hasLast ? '<button class="control" data-action="resume">继续阅读 ›</button>' :
      '<a class="control" href="' + dayPath(recentDay().id) + '">开始阅读 ›</a>') + '</section>' +
    '<h2 class="section-title">研究书册</h2><div class="shelf">' + catalog.books.filter(book => book.id !== "study").map(bookTile).join("") + '</div>';
}

function renderReaderLead(title, subtitle, tags = [], links = []) {
  return '<div class="reader-lead"><div class="chip-row">' + tags.map(label => tag(label)).join("") +
    '</div><h1>' + esc(title) + '</h1><p>' + esc(subtitle) + '</p>' +
    (links.length ? '<div class="button-row">' + links.map(({href, text}) => '<a class="pill" href="' +
      esc(href) + '">' + esc(text) + '</a>').join("") + '</div>' : "") + '</div>';
}

function readerMarkup(items, base, label, selected, opened) {
  reading = {items, base, label, selected};
  const starred = new Set(favorites().map(item => item.href));
  return items.map((item, index) => {
    const href = base + "/" + encodeURIComponent(item.id);
    const open = opened ? opened.has(item.id) : (selected ? item.id === selected : index === 0);
    const active = starred.has(href);
    const badges = item.badge ? tag(item.badge, item.badgeTone) : "";
    const links = item.links || [];
    return '<article class="reader-card" id="' + esc(item.id) + '">' +
      '<button class="icon-button star" data-action="favorite-reader" data-card="' + esc(item.id) +
      '" aria-label="' + esc((active ? "取消收藏 " : "收藏 ") + item.title) + '" aria-pressed="' + active + '">' +
      (active ? "★" : "☆") + '</button><details class="card-detail"' + (open ? ' open' : "") +
      '><summary>' + badges + '<span class="card-title"><span class="card-disclosure" aria-hidden="true">›</span>' +
      esc(item.title) + '</span>' + (item.summary ? '<span class="card-summary">' + esc(item.summary) + '</span>' : "") +
      '</summary><div class="prose">' +
      (item.chips?.length ? '<div class="chip-row">' + item.chips.map(label => tag(label)).join("") + '</div>' : "") +
      item.html +
      (links.length ? '<div class="button-row">' + links.map(({href, text}) => '<a class="control" href="' +
        esc(href) + '">' + esc(text) + ' ›</a>').join("") + '</div>' : "") +
      '</div></details></article>';
  }).join("");
}

function renderDay(meta, day, target, opened) {
  const neighbor = direction => catalog.days.find(entry => entry.day === meta.day + direction);
  const previous = neighbor(-1);
  const next = neighbor(1);
  const footer = '<nav class="reader-footer" aria-label="每日笔记导航">' +
    (previous ? '<a class="control" href="' + dayPath(previous.id) + '">‹ ' + studyName(previous) + '</a>' : "<span></span>") +
    (next ? '<a class="control" href="' + dayPath(next.id) + '">' + studyName(next) + ' ›</a>' : "") + '</nav>';
  if (!day) return renderReaderLead(studyName(meta) + " · " + meta.shortTitle, "这一天的笔记待更新。") +
    '<div class="empty"><p>可以先在文献速查中查找相关材料。</p><a class="control" href="#read/papers">打开文献速查</a></div>' + footer;
  const relatedDays = new Map(catalog.days.flatMap(entry => entry.id === day.id ? [] : [[entry.id, entry]]));
  const items = day.cards.map(item => ({
    ...item, kind: "card",
    links: (item.related || []).map(id => {
      const match = id.match(/^d(\d+)-/);
      const targetDay = match ? "day" + match[1].padStart(2, "0") : day.id;
      return {href: dayPath(targetDay, id), text: (relatedDays.has(targetDay) ? studyName(relatedDays.get(targetDay)) : "本日") + " · 相关卡片"};
    }),
  }));
  return renderReaderLead(day.title, day.subtitle, [studyName(meta), ...day.tags], day.papers.map(id =>
    ({href: paperPath(id), text: "文献 " + id.split("_")[0]}))) +
    readerMarkup(items, dayPath(day.id), day.title, target, opened) + footer;
}

function paperHtml(item) {
  const refs = item.links.map(link => '<a class="control" href="' + esc(link.url) +
    '" target="_blank" rel="noopener noreferrer">' + esc(link.label) + ' ↗</a>').join("");
  return (item.version ? '<p class="meta">' + esc(item.version) + '</p>' : "") +
    '<p><strong>必读</strong>　' + esc(item.required) + '</p>' +
    (item.comparison ? '<p><strong>对照角度</strong>　' + esc(item.comparison) + '</p>' : "") +
    (item.question ? '<div class="callout blue"><strong>过关题</strong>　' + esc(item.question) + '</div>' : "") +
    '<div class="button-row">' + refs + '</div>';
}

function renderPapers(payload, target, opened) {
  const book = catalog.books.find(item => item.id === "papers");
  const groups = [[1, "核心必读"], [2, "原理与同赛道"], [3, "AMD 官方硬件手册"]];
  const items = [...payload.papers, ...payload.manuals].map(item => ({
    ...item, badge: "Tier " + item.tier, badgeTone: item.tier === 1 ? "key" : "",
    kind: "paper", summary: item.required, html: paperHtml(item),
    links: item.days.filter(day => catalog.days.some(entry => entry.day === day)).map(day => ({
      href: dayPath("day" + String(day).padStart(2, "0")), text: "Day " + day,
    })),
  }));
  const cards = document.createElement("template");
  cards.innerHTML = readerMarkup(items, paperPath(), book.title, target, opened);
  const blocks = groups.map(([tier, label]) => '<section><h2 class="section-title">Tier ' + tier + ' · ' + label +
    '</h2>' + items.filter(item => item.tier === tier).map(item =>
      cards.content.getElementById(item.id).outerHTML).join("") + '</section>').join("");
  return renderReaderLead(book.title, payload.papers.length + " 篇论文 · " + payload.manuals.length + " 组手册") + blocks;
}

function renderDocList() {
  return renderReaderLead("架构定稿与硬件手册", catalog.docs.length + " 份文档") +
    '<div class="result-list">' + catalog.docs.map(doc => '<a class="result" href="' + docPath(doc.id) +
      '"><span class="result-title">' + esc(doc.title) + '</span><span class="result-copy mono">' +
      esc(doc.source) + ' · ' + doc.count + ' 章</span></a>').join("") + '</div>';
}

function renderDoc(doc, target, opened) {
  return renderReaderLead(doc.title, doc.source, [doc.sections.length + " 章"], [{href:"#read/docs",text:"手册列表"}]) +
    readerMarkup(doc.sections.map(section => ({...section, kind: "doc"})), docPath(doc.id), doc.title, target, opened);
}

function openedItems() {
  return new Set($$(".reader-card > details[open]", main).map(node => node.parentElement.id));
}

function currentReaderItem() {
  if (!reading?.items.length) return null;
  const top = header.getBoundingClientRect().bottom + 30;
  const cards = $$(".reader-card", main);
  const selected = cards.findLast(card => card.getBoundingClientRect().top <= top) || cards[0];
  return reading.items.find(item => item.id === selected?.id) || null;
}

function updateCurrentStar() {
  const button = $('[data-action="favorite-current"]', header);
  if (!button) return;
  const item = currentReaderItem();
  const active = item && favorites().some(favorite => favorite.href === reading.base + "/" + encodeURIComponent(item.id));
  button.setAttribute("aria-pressed", String(Boolean(active)));
  button.textContent = active ? "★ 已收藏" : "☆ 收藏本节";
}

function saveReading() {
  const item = currentReaderItem();
  if (!item) return;
  put("fgl_last_read", {href: reading.base + "/" + encodeURIComponent(item.id), title: item.title,
    location: reading.label, scroll: window.scrollY, open: [...openedItems()]});
  updateCurrentStar();
}

function positionReader(target, resume) {
  const anchor = target && document.getElementById(target);
  const card = anchor?.closest(".reader-card");
  if (card) {
    const details = $("details.card-detail", card);
    if (!resume) details.open = true;
    card.classList.add("flash-target");
  }
  if (resume) {
    window.scrollTo(0, resume.scroll || 0);
  } else if (anchor) {
    anchor.scrollIntoView({block:"start"});
  }
  saveReading();
}

function showToc() {
  if (!reading?.items.length) return;
  toc.innerHTML = '<div class="dialog-title"><h2 id="toc-title">本书目录</h2>' +
    '<button class="icon-button" data-action="close-toc" aria-label="关闭目录">×</button></div>' +
    '<nav class="toc-list" aria-label="章节列表">' + reading.items.map(item => '<a href="' +
      esc(reading.base + "/" + encodeURIComponent(item.id)) + '">' + esc(item.title) + '</a>').join("") + '</nav>';
  toc.showModal();
}

function renderQuiz() {
  const grades = get("fgl_grades", {});
  const choices = [["all","全部"], ...[...new Set(quizRows.map(item => item.day).filter(Boolean))].sort((a,b) => a-b)
    .map(day => ["day-"+day, "Day " + day]),
    ["review","审稿人挑刺"], ["unlearned","未掌握"], ["shuffle","随机乱序"]];
  const selectedRows = filteredQuiz(quizFilter, grades);
  const current = selectedRows.find(item => item.id === quizSelected) || selectedRows[0];
  quizSelected = current?.id;
  const known = quizRows.filter(quiz => grades[quiz.id] === "known").length;
  const controls = '<div class="filters" aria-label="筛选题目">' + choices.map(([id, label]) =>
    '<button class="pill" data-action="quiz-filter" data-filter="' + id + '" aria-pressed="' + (quizFilter === id) + '">' +
    label + '</button>').join("") + '</div>';
  const lead = pageTitle("刷题卡", quizRows.length + " 道题") +
    '<div class="quiz-progress"><div class="progress-head"><span>掌握进度</span><strong id="mastered-count">' +
    known + " / " + quizRows.length + '</strong></div>' + progress(known, quizRows.length, "题库掌握进度") + '</div>';
  if (!current) return lead + controls + '<div class="empty">这个筛选下暂时没有题目。</div>';
  const position = selectedRows.indexOf(current);
  const href = locationFor("view-quiz", current.id);
  const starred = favorites().some(item => item.href === href);
  return lead + controls + '<section class="quiz-shell" aria-label="抽认卡">' +
    '<article class="quiz-card"><div class="quiz-top"><div class="chip-row">' + tag(current.category, "key") +
    (current.day ? tag("Day " + current.day) : tag("高频闪卡")) +
    '</div><button class="icon-button star" data-action="favorite-quiz" aria-label="' +
    (starred ? "取消收藏刷题卡" : "收藏刷题卡") + '" aria-pressed="' + starred + '">' + (starred ? "★" : "☆") + '</button></div>' +
    '<button class="quiz-front" data-action="flip" aria-expanded="' + quizFlipped + '" aria-controls="quiz-answer" id="quiz-front">' +
    '<strong>' + esc(current.question) + '</strong><span class="meta">' + (quizFlipped ? "收起参考答案" : "点一下，翻看参考答案") + '</span></button>' +
    '<div class="prose quiz-answer" id="quiz-answer"' + (quizFlipped ? "" : " hidden") + '>' + current.answerHtml + '</div></article>' +
    '<div class="quiz-grades">' + Object.entries(GRADES).map(([id,label]) =>
      '<button class="control" data-action="grade" data-grade="' + id + '" aria-pressed="' + (grades[current.id] === id) +
      '">' + label + '</button>').join("") + '</div>' +
    '<div class="quiz-navigate"><button class="control" data-action="quiz-prev"' + (position ? "" : " disabled") +
    '>‹ 上一题</button><span class="meta mono" id="quiz-position">' + (position+1) + " / " + selectedRows.length +
    '</span><button class="control" data-action="quiz-next"' + (position + 1 === selectedRows.length ? " disabled" : "") +
    '>下一题 ›</button></div></section>';
}

function filteredQuiz(filter, grades = get("fgl_grades", {})) {
  if (filter === "review") return quizRows.filter(quiz => /审稿人|挑刺/.test(quiz.category + quiz.tags.join(" ")));
  if (filter === "unlearned") return quizRows.filter(quiz => grades[quiz.id] !== "known");
  if (filter === "shuffle" && quizShuffle) return quizShuffle;
  if (filter.startsWith("day-")) return quizRows.filter(quiz => quiz.day === Number(filter.slice(4)));
  return quizRows;
}

function showQuiz(id) {
  quizSelected = id;
  quizFlipped = false;
  if (id) history.replaceState(null, "", locationFor("view-quiz", id));
  else history.replaceState(null, "", "#view-quiz");
  main.innerHTML = renderQuiz();
}

function stepQuiz(delta) {
  const rows = filteredQuiz(quizFilter);
  const next = rows[rows.findIndex(item => item.id === quizSelected) + delta];
  if (next) showQuiz(next.id);
}

function changeQuizFilter(filter) {
  quizFilter = filter;
  if (filter === "shuffle") {
    quizShuffle = [...quizRows];
    for (let i = quizShuffle.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [quizShuffle[i], quizShuffle[j]] = [quizShuffle[j], quizShuffle[i]];
    }
  }
  showQuiz(filteredQuiz(filter)[0]?.id);
}

const normalize = value => value.normalize("NFKC").toLowerCase().replace(/\s+/g, " ");
function highlight(text, terms) {
  const tokens = terms.filter(Boolean).sort((a,b) => b.length-a.length).map(value => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (!tokens.length) return esc(text);
  const regex = new RegExp("(" + tokens.join("|") + ")", "giu");
  return text.split(regex).map((chunk,i) => i % 2 ? "<mark>" + esc(chunk) + "</mark>" : esc(chunk)).join("");
}

function contextFor(row, terms) {
  const match = terms.map(word => normalize(row.text).indexOf(word)).filter(i => i >= 0);
  if (!match.length) return row.summary || row.text.slice(0, 135);
  const begin = Math.max(0, Math.min(...match) - 38);
  const end = begin + 138;
  return (begin ? "…" : "") + row.text.slice(begin, end) + (end < row.text.length ? "…" : "");
}

function searchResults() {
  const results = $("#search-results");
  if (!results) return;
  const exact = normalize(query.trim());
  if (!exact) {
    results.innerHTML = '<div class="search-samples"><p class="meta">试搜一个模型参数、模块名或论文名称。</p><div class="chip-row">' +
      ["SubLN","512 B","PENSA","727"].map(word => '<button class="pill" data-action="sample" data-query="' +
        esc(word) + '">' + esc(word) + '</button>').join("") + '</div></div>';
    return;
  }
  const terms = [...new Set(exact.split(" "))];
  const matches = indexRows.map(row => {
    const score = row.titleKey.includes(exact) ? 16 : 0;
    const total = terms.every(word => row.bag.includes(word))
      ? score + (row.summaryKey.includes(exact) ? 8 : 0) + (row.groupKey.includes(exact) ? 5 : 0) +
        (row.bag.includes(exact) ? 2 : 1)
      : 0;
    return {row, total};
  }).filter(item => item.total).sort((a,b) => b.total - a.total);
  const groups = new Map();
  for (const {row} of matches) {
    if (!groups.has(row.book)) groups.set(row.book, []);
    groups.get(row.book).push(row);
  }
  let newest = matches.length + " 条匹配";
  if (!matches.length) newest = "没有匹配。试试更短的关键词。";
  const sections = [...groups].map(([book, rows]) =>
    '<section class="result-group"><h2>' + esc(BOOK_LABELS[book]) + ' <span class="meta mono">' + rows.length +
    '</span></h2><div class="result-list">' + rows.map(row => '<a class="result" href="' + esc(row.href) +
      '">' + tag(row.day ? "Day " + row.day : KIND_LABELS[row.kind], "key") +
      '<span class="result-title">' + highlight(row.title, terms) + '</span><span class="result-copy">' +
      highlight(contextFor(row, terms), terms) + '</span></a>').join("") + '</div></section>').join("");
  results.innerHTML = '<p class="meta" role="status" id="search-count">' + esc(newest) + '</p>' + sections;
}

function renderSearch() {
  return pageTitle("全库搜索", catalog.searchCount + " 个条目") +
    '<form class="search-form" role="search"><label class="search-field">' + icon("search") +
    '<input id="query" type="search" value="' + esc(query) +
    '" placeholder="搜笔记、论文、模块…" aria-label="搜索关键词" autocomplete="off" spellcheck="false">' +
    '</label></form><div id="search-results" class="result-group"></div>';
}

function noteMarkup(note) {
  return '<article class="panel note-item"><h2>' + esc(note.title) + '</h2><p>' + esc(note.body) +
    '</p><div class="chip-row">' + note.tags.map(label => tag(label)).join("") + '</div>' +
    '<div class="note-actions"><button class="quiet" data-action="edit-note" data-id="' + esc(note.id) +
    '">编辑</button><button class="quiet" data-action="delete-note" data-id="' + esc(note.id) + '">删除</button></div></article>';
}

function renderFavorites() {
  const choices = [["all","全部"],["knowledge","知识点"],["quiz","错题"],["rtl","RTL 模块"],["note","我的速记"]];
  const notes = get("fgl_notes", []);
  const all = favorites().filter(item => allowedHref(item.href));
  const items = all.filter(item => favoriteFilter === "all" ||
    (favoriteFilter === "knowledge" ? ["card","doc","paper"].includes(item.kind) : favoriteFilter === item.kind));
  return pageTitle("收藏与速记") +
    '<div class="button-row"><button class="primary" data-action="new-note">＋ 新建速记</button>' +
    '<button class="control" data-action="export">导出 JSON</button><button class="control" data-action="choose-import">导入恢复</button>' +
    '<input id="import-file" type="file" accept=".json,application/json" hidden></div>' +
    '<div class="filters" aria-label="筛选收藏">' + choices.map(([id,label]) => '<button class="pill" data-action="fav-filter" data-filter="' +
      id + '" aria-pressed="' + (id === favoriteFilter) + '">' + label + '</button>').join("") + '</div>' +
    ((items.length || (notes.length && ["all","note"].includes(favoriteFilter))) ? "" : '<div class="empty">这个分类下还没有收藏或速记。</div>') +
    '<div class="fav-list">' + items.map(item => '<div class="fav-row"><a class="result" href="' + esc(item.href) + '">' +
      tag(KIND_LABELS[item.kind] || "收藏") + '<span class="result-title">' + esc(item.title) + '</span>' +
      '<span class="result-copy">' + esc(item.book) + '</span></a><button class="icon-button star" style="position:static" data-action="unfavorite" data-href="' +
      esc(item.href) + '" aria-label="取消收藏 ' + esc(item.title) + '" aria-pressed="true">★</button></div>').join("") + '</div>' +
    (["all","note"].includes(favoriteFilter) && notes.length ? '<h2 class="section-title">我的速记</h2>' + notes.map(noteMarkup).join("") : "");
}

function showNote(id) {
  const note = get("fgl_notes", []).find(item => item.id === id);
  noteDialog.innerHTML = '<form id="note-form" data-id="' + esc(id || "") + '">' +
    '<div class="dialog-title"><h2 id="note-title">' + (note ? "编辑速记" : "新建速记") +
    '</h2><button type="button" class="icon-button" data-action="close-note" aria-label="关闭速记">×</button></div>' +
    '<label>标题<input name="title" required maxlength="120" value="' + esc(note?.title || "") + '"></label>' +
    '<label>内容<textarea name="body" required maxlength="30000">' + esc(note?.body || "") + '</textarea></label>' +
    '<label>标签（用逗号分隔）<input name="tags" maxlength="300" value="' + esc(note?.tags.join(", ") || "") + '"></label>' +
    '<div class="button-row"><button type="button" class="control" data-action="close-note">取消</button>' +
    '<button type="submit" class="primary">保存速记</button></div></form>';
  noteDialog.showModal();
}

function addNote(form) {
  const fields = new FormData(form);
  const title = fields.get("title").trim();
  const body = fields.get("body").trim();
  if (!title || !body) {
    notify("请填写标题和内容。");
    return;
  }
  const note = {id: form.dataset.id || crypto.randomUUID(), title, body,
    tags: [...new Set(fields.get("tags").split(/[,，]/).map(text => text.trim()).filter(Boolean))],
    updatedAt: new Date().toISOString()};
  const saved = put("fgl_notes", [note, ...get("fgl_notes", []).filter(item => item.id !== note.id)]);
  if (!saved) {
    notify("浏览器未能保存速记。请导出备份后再关闭站点。");
    return;
  }
  noteDialog.close();
  favoriteFilter = "note";
  main.innerHTML = renderFavorites();
  notify("速记已保存");
}

function dropNote(id) {
  const notes = get("fgl_notes", []);
  const previous = notes.find(note => note.id === id);
  if (!previous) return;
  put("fgl_notes", notes.filter(note => note.id !== id));
  main.innerHTML = renderFavorites();
  notify("速记已删除", "撤销", () => {
    put("fgl_notes", [previous, ...get("fgl_notes", [])]);
    if (route.view === "view-fav") main.innerHTML = renderFavorites();
    notify("已恢复速记");
  });
}

function exportBackup() {
  const lastRead = get("fgl_last_read", null);
  const backup = {schema:"fgl-study-backup", version:1, exportedAt:new Date().toISOString(), preferences:preferences(),
    favorites:favorites().filter(item => allowedHref(item.href)), notes:get("fgl_notes", []),
    quizProgress:get("fgl_grades", {}), lastRead:allowedHref(lastRead?.href) ? lastRead : null};
  const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], {type:"application/json"}));
  const link = document.createElement("a");
  link.href = url;
  link.download = "fgl-study-" + new Date().toISOString().slice(0,10) + ".json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function importBackup(file) {
  if (!file) return;
  try {
    if (file.size > 5 * 1024 * 1024) throw new Error("文件超过 5 MB");
    const backup = JSON.parse(await file.text());
    if (backup?.schema !== "fgl-study-backup" || backup.version !== 1 || !Array.isArray(backup.notes) ||
        !Array.isArray(backup.favorites) || !backup.quizProgress || Array.isArray(backup.quizProgress) ||
        typeof backup.quizProgress !== "object") throw new Error("备份格式不受支持");
    const notes = backup.notes.map(item => {
      if (!item || !/^[a-z\d-]{1,80}$/i.test(item.id) || typeof item.title !== "string" ||
          typeof item.body !== "string" || !Array.isArray(item.tags) || item.tags.some(value => typeof value !== "string")) {
        throw new Error("速记格式不受支持");
      }
      return {id:item.id,title:item.title,body:item.body,tags:item.tags,updatedAt:String(item.updatedAt || "")};
    });
    const stars = backup.favorites.filter(item => item && typeof item.title === "string" &&
      typeof item.book === "string" && KIND_LABELS[item.kind] && allowedHref(item.href)).map(item =>
      ({title:item.title,book:item.book,kind:item.kind,href:item.href,savedAt:String(item.savedAt || "")}));
    const grades = Object.fromEntries(Object.entries(backup.quizProgress).filter(([key, value]) =>
      /^[a-z0-9_-]{1,80}$/i.test(key) && ["again","fuzzy","known"].includes(value)));
    const merge = (original, incoming, key) => [...new Map([...original, ...incoming].map(item => [item[key],item])).values()];
    const ok = [
      put("fgl_notes", merge(get("fgl_notes", []), notes, "id")),
      put("fgl_favorites", merge(favorites(), stars, "href")),
      put("fgl_grades", {...get("fgl_grades", {}),...grades}),
    ].every(Boolean);
    if (backup.lastRead && allowedHref(backup.lastRead.href) && typeof backup.lastRead.title === "string") {
      const {href,title,location,scroll,open} = backup.lastRead;
      put("fgl_last_read", {href,title,location:String(location || ""),scroll:Number.isFinite(scroll) ? scroll : 0,
        open:Array.isArray(open) ? open.filter(id => typeof id === "string") : []});
    }
    if (backup.preferences && THEMES[backup.preferences.theme]) {
      setPreferences({theme:backup.preferences.theme,fs:fontSize(backup.preferences.fs),wrap:backup.preferences.wrap === true});
      renderHeader();
    }
    if (route.view === "view-fav") main.innerHTML = renderFavorites();
    notify(ok ? "已合并备份中的学习数据" : "浏览器未能保存全部备份数据");
  } catch (error) {
    notify("导入失败 · " + (error instanceof SyntaxError ? "请使用有效的 JSON 备份" : error.message));
  }
}

const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
function installMarkup() {
  if (matchMedia("(display-mode: standalone)").matches || navigator.standalone) return '<p class="meta">正在独立窗口中运行。</p>';
  if (installPrompt) return '<button class="primary" data-action="install">安装到主屏幕</button>';
  if (isIOS) return '<ol class="ios-steps"><li>' + icon("share", 15) + '在 Safari 点「分享」</li><li>' +
    icon("plus", 15) + '选「添加到主屏幕」</li><li>点「添加」</li></ol>';
  return '<p class="meta">在浏览器菜单中选「安装应用」或「添加到主屏幕」。</p>';
}

function offlineLabel(data = offlineStatus) {
  if (!data) return "正在检查本机缓存…";
  const mb = (data.bytes / 1_000_000).toFixed(2);
  return "已离线 " + data.books + "/" + catalog.books.length + " 书册 · " + mb + " MB";
}

function renderMine() {
  const prefs = preferences();
  return pageTitle("我的") + '<div class="settings-stack"><section class="panel settings-card"><h2>阅读偏好</h2>' +
    '<div class="button-row" aria-label="主题">' + themeModes.map((theme,i) =>
      '<button class="control" data-action="set-theme" data-theme="' + theme + '" aria-pressed="' + (prefs.theme === theme) + '">' +
      icon(["day","night","sepia"][i],16) + THEMES[theme] + '</button>').join("") + '</div>' +
    '<div class="setting-line"><label for="font-range">正文字号 <output id="font-value">' + prefs.fs +
    ' px</output></label><input type="range" min="13" max="20" step="1" id="font-range" value="' + prefs.fs + '"></div>' +
    '<div class="setting-line"><span>代码与 ASCII 图</span><button class="control" data-action="toggle-wrap" aria-pressed="' +
    String(Boolean(prefs.wrap)) + '">' + (prefs.wrap ? "↩ 折行" : "↔ 横滑") + '</button></div></section>' +
    '<section class="panel settings-card"><h2>安装到主屏幕</h2><div id="install-options">' + installMarkup() + '</div></section>' +
    '<section class="panel settings-card"><h2>离线与更新</h2><p id="offline-status" class="meta" role="status">' +
    offlineLabel() + '</p><div id="offline-progress">' + (offlineStatus ? progress(offlineStatus.saved, offlineStatus.total, "离线保存进度") : "") +
    '</div><div class="button-row"><button class="primary" data-action="cache-all"' + (offlineBusy ? " disabled" : "") +
    '>离线保存全部书册</button><button class="control" data-action="check-update">检查更新</button>' +
    '<button class="control" data-action="clear-library"' + (offlineBusy ? " disabled" : "") + '>清理缓存</button></div></section>' +
    '<section class="panel settings-card"><h2>关于研学库</h2><dl class="about"><dt>版本</dt><dd class="mono">v' +
    esc(catalog.version) + ' · ' + esc(catalog.profile) + '</dd><dt>最后构建</dt><dd>' +
    esc(new Date(catalog.builtAt).toLocaleString("zh-CN", {hour12:false})) + '</dd><dt>收录</dt><dd>' +
    catalog.books.length + ' 本书册 · ' + catalog.quizCount + ' 道题</dd></dl></section></div>';
}

function reflectSettings() {
  if (route?.view !== "view-mine") return;
  const prefs = preferences();
  for (const button of $$("[data-theme]", main)) button.setAttribute("aria-pressed", String(button.dataset.theme === prefs.theme));
  $("#font-value").textContent = prefs.fs + " px";
  $("#font-range").value = prefs.fs;
  const wrap = $('[data-action="toggle-wrap"]', main);
  wrap.setAttribute("aria-pressed", String(Boolean(prefs.wrap)));
  wrap.textContent = prefs.wrap ? "↩ 折行" : "↔ 横滑";
}

function updatePrefs(change) {
  setPreferences(change);
  renderHeader();
  reflectSettings();
}

async function requestWorker(type, onProgress) {
  if (!registered) throw new Error("请通过 localhost 或 HTTPS 打开站点");
  const registration = await registered;
  if (!registration) throw new Error("浏览器未启用离线功能");
  const worker = navigator.serviceWorker.controller || (await navigator.serviceWorker.ready).active;
  return new Promise((resolve,reject) => {
    const channel = new MessageChannel();
    const timer = setTimeout(() => finish(new Error("操作耗时过长，可稍后重试")), 75000);
    function finish(error, value) {
      clearTimeout(timer);
      channel.port1.close();
      if (error) reject(error);
      else resolve(value);
    }
    channel.port1.onmessage = event => {
      if (event.data.type === "done") finish(null,event.data);
      else if (event.data.type === "error") finish(new Error("离线缓存操作失败"));
      else onProgress?.(event.data);
    };
    worker.postMessage({type}, [channel.port2]);
  });
}

function updateOffline(data) {
  offlineStatus = data;
  if (route?.view !== "view-mine") return;
  $("#offline-status").textContent = offlineLabel(data);
  $("#offline-progress").innerHTML = progress(data.saved, data.total, "离线保存进度");
}

async function offlineAction(type) {
  if (offlineBusy && type !== "status") return;
  const mutating = type !== "status";
  if (mutating) {
    offlineBusy = true;
    for (const button of $$('[data-action="cache-all"],[data-action="clear-library"]',main)) button.disabled = true;
  }
  try {
    const result = await requestWorker(type, updateOffline);
    updateOffline(result);
    if (type === "cache-all") notify(result.failed ? "部分资源未能保存，联网后可重试。" : "全部书册已保存到本机");
    if (type === "clear-library") {
      jsonCache.clear();
      notify("笔记和归档缓存已清理");
    }
  } catch (error) {
    if (route?.view === "view-mine") $("#offline-status").textContent = error.message;
    if (mutating) notify(error.message);
  } finally {
    if (mutating) {
      offlineBusy = false;
      for (const button of $$('[data-action="cache-all"],[data-action="clear-library"]',main)) button.disabled = false;
    }
  }
}

async function checkUpdate() {
  try {
    const registration = await registered;
    if (!registration) throw new Error("离线服务当前不可用");
    let newVersion = false;
    const detecting = () => { newVersion = true; };
    registration.addEventListener("updatefound", detecting, {once:true});
    try {
      await registration.update();
      if (!newVersion && !registration.installing && !registration.waiting) notify("已是最新版本");
    } finally {
      registration.removeEventListener("updatefound", detecting);
    }
  } catch {
    notify("需要联网才能检查更新。");
  }
}

let controlled = Boolean(navigator.serviceWorker?.controller);
if ("serviceWorker" in navigator) {
  registered = navigator.serviceWorker.register("./sw.js", {scope:"./", updateViaCache:"none"}).catch(() => null);
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (controlled) notify("检测到新笔记已同步", "刷新", () => location.reload());
    controlled = true;
    if (route?.view === "view-mine") offlineAction("status");
  });
}

window.addEventListener("beforeinstallprompt", event => {
  event.preventDefault();
  installPrompt = event;
  if ($("#install-options")) $("#install-options").innerHTML = installMarkup();
});
window.addEventListener("appinstalled", () => {
  installPrompt = null;
  if ($("#install-options")) $("#install-options").innerHTML = '<p class="meta">已添加到主屏幕。</p>';
});

async function install() {
  if (!installPrompt) return;
  const prompt = installPrompt;
  installPrompt = null;
  await prompt.prompt();
  if ($("#install-options")) $("#install-options").innerHTML = installMarkup();
}

function saveStar(entry, button) {
  const {active,saved} = toggleFavorite(entry);
  if (button) {
    button.textContent = active ? "★" : "☆";
    button.setAttribute("aria-pressed", String(active));
    button.setAttribute("aria-label", (active ? "取消收藏 " : "收藏 ") + entry.title);
  }
  updateCurrentStar();
  notify(saved ? (active ? "已收藏" : "已取消收藏") : "浏览器未能写入本机收藏");
}

function starReader(id) {
  const item = id ? reading?.items.find(entry => entry.id === id) : currentReaderItem();
  if (!item) return;
  const href = reading.base + "/" + encodeURIComponent(item.id);
  const element = document.getElementById(item.id);
  saveStar({kind:item.kind,title:item.title,book:reading.label,href}, element?.querySelector(".star"));
}

function resumeReading() {
  const cursor = get("fgl_last_read", null);
  if (!allowedHref(cursor?.href)) return;
  if (cursor.href.startsWith("./books/")) {
    const [base, target] = cursor.href.split("#");
    location.href = base + "?resume=1#" + target;
    return;
  }
  pendingResume = cursor;
  location.hash = cursor.href;
}

const actions = {
  "cycle-theme": () => updatePrefs({theme:themeModes[(themeModes.indexOf(preferences().theme)+1)%themeModes.length]}),
  "font-down": () => updatePrefs({fs:preferences().fs-1}),
  "font-up": () => updatePrefs({fs:preferences().fs+1}),
  "set-theme": button => updatePrefs({theme:button.dataset.theme}),
  "toggle-wrap": () => updatePrefs({wrap:!preferences().wrap}),
  "toc": showToc,
  "close-toc": () => toc.close(),
  "expand": () => { for (const card of $$(".card-detail",main)) card.open = true; },
  "collapse": () => { for (const card of $$(".card-detail",main)) card.open = false; },
  "favorite-current": () => starReader(),
  "favorite-reader": button => starReader(button.dataset.card),
  "favorite-quiz": button => {
    const item = quizRows.find(row => row.id === quizSelected);
    if (item) saveStar({kind:"quiz",title:item.question,book:"刷题卡",href:locationFor("view-quiz",item.id)}, button);
  },
  "dismiss-toast": () => { toast.hidden = true; },
  "toast-action": () => { toast.hidden = true; toastAction?.(); },
  "resume": resumeReading,
  "sample": button => { query = button.dataset.query; $("#query").value = query; $("#query").focus(); searchResults(); },
  "quiz-filter": button => changeQuizFilter(button.dataset.filter),
  "quiz-prev": () => stepQuiz(-1),
  "quiz-next": () => stepQuiz(1),
  "flip": button => {
    if (performance.now() - lastSwipe < 240) return;
    quizFlipped = !quizFlipped;
    button.setAttribute("aria-expanded", String(quizFlipped));
    button.querySelector(".meta").textContent = quizFlipped ? "收起参考答案" : "点一下，翻看参考答案";
    $("#quiz-answer").hidden = !quizFlipped;
  },
  "grade": button => {
    const grades = {...get("fgl_grades", {}), [quizSelected]:button.dataset.grade};
    const saved = put("fgl_grades", grades);
    if (!filteredQuiz(quizFilter, grades).some(item => item.id === quizSelected)) showQuiz(filteredQuiz(quizFilter, grades)[0]?.id);
    else main.innerHTML = renderQuiz();
    notify(saved ? "已标记为「" + GRADES[button.dataset.grade] + "」" : "浏览器未能保存刷题进度");
  },
  "fav-filter": button => { favoriteFilter = button.dataset.filter; main.innerHTML = renderFavorites(); },
  "new-note": () => showNote(),
  "edit-note": button => showNote(button.dataset.id),
  "delete-note": button => dropNote(button.dataset.id),
  "close-note": () => noteDialog.close(),
  "unfavorite": button => {
    const item = favorites().find(entry => entry.href === button.dataset.href);
    if (item) saveStar(item);
    main.innerHTML = renderFavorites();
  },
  "export": exportBackup,
  "choose-import": () => $("#import-file").click(),
  "install": () => install().catch(() => notify("请使用浏览器菜单安装应用。")),
  "cache-all": () => offlineAction("cache-all"),
  "clear-library": () => offlineAction("clear-library"),
  "check-update": checkUpdate,
};

document.addEventListener("click", event => {
  const action = event.target.closest("[data-action]");
  if (action) actions[action.dataset.action]?.(action);
  const anchor = event.target.closest("a[href]");
  if (anchor && toc.open && toc.contains(anchor)) toc.close();
  if (!anchor || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  const href = anchor.getAttribute("href");
  if (href === "#main") {
    event.preventDefault();
    main.focus();
  } else if (reading && href.startsWith("#") && !href.startsWith("#read/") && !href.startsWith("#view-")) {
    const target = document.getElementById(href.slice(1));
    if (target) {
      event.preventDefault();
      positionReader(target.id);
    }
  } else if (reading && href === location.hash) {
    event.preventDefault();
    positionReader(parseRoute().target || (route.type === "papers" ? route.item : null));
  }
});

document.addEventListener("input", event => {
  if (event.target.id === "query") {
    query = event.target.value.slice(0,120);
    clearTimeout(queryTimer);
    queryTimer = setTimeout(searchResults, 65);
  }
  if (event.target.id === "font-range") updatePrefs({fs:fontSize(event.target.value)});
});
document.addEventListener("change", event => {
  if (event.target.id === "import-file") {
    importBackup(event.target.files[0]);
    event.target.value = "";
  }
});
document.addEventListener("submit", event => {
  if (event.target.id === "note-form") {
    event.preventDefault();
    addNote(event.target);
  }
  if (event.target.classList.contains("search-form")) {
    event.preventDefault();
    searchResults();
  }
});
main.addEventListener("pointerdown", event => {
  if (event.pointerType === "touch" && event.target.closest(".quiz-shell")) swipe = [event.clientX,event.clientY,event.pointerId];
});
main.addEventListener("pointerup", event => {
  if (!swipe || swipe[2] !== event.pointerId) return;
  const dx = event.clientX-swipe[0];
  const dy = event.clientY-swipe[1];
  swipe = null;
  if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.35) {
    lastSwipe = performance.now();
    stepQuiz(dx < 0 ? 1 : -1);
  }
});
main.addEventListener("pointercancel", () => { swipe = null; });
main.addEventListener("toggle", event => {
  if (event.target.classList.contains("card-detail")) saveReading();
}, true);
window.addEventListener("scroll", () => {
  clearTimeout(scrollTimer);
  scrollTimer = setTimeout(saveReading, 150);
}, {passive:true});
window.addEventListener("pagehide", saveReading);
window.addEventListener("pageshow", event => { if (event.persisted) renderRoute(true); });
window.addEventListener("storage", event => {
  if (["fgl_theme","fgl_fs","fgl_wrap"].includes(event.key)) {
    applyPreferences();
    renderHeader();
    reflectSettings();
  }
  if (event.key === "fgl_favorites" && route?.view === "view-fav") main.innerHTML = renderFavorites();
});
window.addEventListener("hashchange", () => renderRoute());

async function renderRoute(keepScroll = false) {
  const epoch = ++renderCount;
  if (!toastAction) toast.hidden = true;
  clearTimeout(scrollTimer);
  const priorBase = reading?.base;
  const priorOpen = priorBase ? openedItems() : null;
  const currentScroll = window.scrollY;
  saveReading();
  reading = null;
  route = parseRoute();
  const next = route;
  const resume = pendingResume;
  pendingResume = null;
  renderHeader();
  main.classList.toggle("reader", next.view === "read");
  main.setAttribute("aria-busy","true");
  main.innerHTML = '<p class="loading" role="status">正在载入…</p>';
  if (!keepScroll) window.scrollTo(0,0);
  let markup;
  let target;
  try {
    if (next.view === "view-home") markup = renderHome();
    if (next.view === "read") {
      const base = next.type === "day" ? dayPath(next.item) : next.type === "papers" ? paperPath() : docPath(next.item);
      const opened = resume ? new Set(resume.open || []) : priorBase === base ? priorOpen : null;
      if (next.type === "day") {
        const meta = catalog.days.find(item => item.id === next.item);
        if (!meta) throw new Error("找不到这一天的笔记");
        const day = meta.url ? await getJson(meta.url) : null;
        if (epoch !== renderCount) return;
        target = next.target;
        markup = renderDay(meta,day,target,opened);
      } else if (next.type === "papers") {
        const papers = await getJson("./data/papers.json");
        if (epoch !== renderCount) return;
        target = next.item;
        markup = renderPapers(papers,target,opened);
      } else if (!next.item && catalog.docs.length) {
        markup = renderDocList();
      } else {
        if (!catalog.docs.some(doc => doc.id === next.item)) throw new Error("当前版本未收录这份手册");
        const doc = await getJson("./data/docs/" + next.item + ".json");
        if (epoch !== renderCount) return;
        target = next.target;
        markup = renderDoc(doc,target,opened);
      }
    }
    if (next.view === "view-quiz") {
      quizRows = await getJson("./data/quizzes.json");
      if (epoch !== renderCount) return;
      if (next.item && next.item !== quizSelected) quizFilter = "all";
      quizSelected = next.item || quizSelected;
      quizFlipped = false;
      markup = renderQuiz();
    }
    if (next.view === "view-search") {
      const payload = await getJson("./data/search_index.json");
      if (epoch !== renderCount) return;
      indexRows = payload.map(row => ({
        ...row, titleKey:normalize(row.title), summaryKey:normalize(row.summary), groupKey:normalize(row.group || ""),
        bag:normalize([row.title,row.id,row.summary,row.group,(row.tags || []).join(" "),row.text].join(" ")),
      }));
      markup = renderSearch();
    }
    if (next.view === "view-fav") markup = renderFavorites();
    if (next.view === "view-mine") markup = renderMine();
    main.innerHTML = markup;
    if (reading) {
      for (const node of $$(".table-wrap,.diagram,.formula-box,pre",main)) {
        node.tabIndex = 0;
      }
      if (keepScroll && !target) window.scrollTo(0,currentScroll);
      positionReader(target,resume);
    }
    if (next.view === "view-search") searchResults();
    if (next.view === "view-mine") offlineAction("status");
    renderHeader();
  } catch {
    if (epoch !== renderCount) return;
    reading = null;
    main.innerHTML = '<div class="empty"><p>这部分内容尚未载入。联网后重试，或返回书架。</p>' +
      '<div class="button-row"><button class="primary" id="retry-view">重新载入</button><a class="control" href="#view-home">返回书架</a></div></div>';
    $("#retry-view").addEventListener("click", () => renderRoute());
  } finally {
    if (epoch === renderCount) main.setAttribute("aria-busy","false");
  }
}

getJson("./data/catalog.json").then(data => {
  catalog = data;
  return renderRoute();
}).catch(() => {
  main.setAttribute("aria-busy","false");
  main.innerHTML = '<div class="empty"><p>书架还未载入。请联网后重新打开。</p><button class="primary" id="retry-root">重新载入</button></div>';
  $("#retry-root").addEventListener("click",() => location.reload());
});
