#!/usr/bin/env python3
"""
Build pipeline for FPGA · LLM 研学笔记 PWA (fpga-llm-notes).

Generates:
  - data/study_all.json   (Project 1 continuous vertical-scroll chapters Day 0..N)
  - data/quizzes.json     (Chapter quizzes + high-frequency flashcards)
  - data/search_index.json (Cross-project search index: study + rtl + collab)
  - data/catalog.json     (Project metadata, Day 1-7 progress pills, RTL/Collab shortcuts)
  - books/tellme-rtl.html & books/tellme-collab.html (with bridge.css/bridge.js injected)
  - Stamps VERSION in sw.js idempotently
"""

from __future__ import annotations

import datetime as dt
import hashlib
import html
import json
import re
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CONTENT_DIR = ROOT / "content"
DAYS_DIR = CONTENT_DIR / "days"
REPORTS_DIR = CONTENT_DIR / "reports"
DATA_DIR = ROOT / "data"
BOOKS_DIR = ROOT / "books"
SW_PATH = ROOT / "sw.js"

# Primary WeChat paths provided by the user, with local scratch mirror fallback
RTL_CANDIDATES = [
    Path(r"C:\Users\FANG-SHUN\Documents\xwechat_files\wxid_49b6ft7ct3mf22_739b\msg\file\2026-11\TeLLMe_ZC706_RTL_手机平板代码阅读版.html"),
    Path(r"C:\Users\FANG-SHUN\.gemini\antigravity\scratch\TeLLMe_RTL_Mobile\TeLLMe_ZC706_RTL_手机平板代码阅读版.html"),
    BOOKS_DIR / "tellme-rtl.html",
]
COLLAB_CANDIDATES = [
    Path(r"C:\Users\FANG-SHUN\Documents\xwechat_files\wxid_49b6ft7ct3mf22_739b\msg\file\2026-11\TeLLMe_Collab_手机平板阅读版.html"),
    Path(r"C:\Users\FANG-SHUN\.gemini\antigravity\scratch\TeLLMe_Collab_Mobile\TeLLMe_Collab_手机平板阅读版.html"),
    BOOKS_DIR / "tellme-collab.html",
]

# Planned Day 1-7 curriculum metadata (Day 0 is the opening overview inside study_all.json)
PLANNED_DAYS = [
    {"id": "day01", "day": 1, "chip": "Day 1 · 底座与算账", "title": "BitNet-b1.58-2B-4T 底座与双掩码"},
    {"id": "day02", "day": 2, "chip": "Day 2 · 稀疏与路线", "title": "稀疏架构、路线 A/B 与 BitNet a4.8"},
    {"id": "day03", "day": 3, "chip": "Day 3 · 竞品总表", "title": "PENSA、TeLLMe 与 0-HBM 错位范式"},
    {"id": "day04", "day": 4, "chip": "Day 4 · DDR4/AXI", "title": "VCU118 双路 DDR4 MIG 与 AXI4 突发调度"},
    {"id": "day05", "day": 5, "chip": "Day 5 · 非TGQ核", "title": "统一 512 B 行/列双模式核与 XDMA 链路"},
    {"id": "day06", "day": 6, "chip": "Day 6 · 128K Head", "title": "128K LM Head 上界剪枝与 UltraRAM 管理"},
    {"id": "day07", "day": 7, "chip": "Day 7 · TVLSI清点", "title": "TVLSI 论文叙事与 Week-1 上板清点"},
]


class TextExtractor(HTMLParser):
    """Strip HTML tags and SVG/script/style blocks into clean plain text."""

    def __init__(self) -> None:
        super().__init__()
        self.skip_depth = 0
        self.parts: list[str] = []

    def handle_starttag(self, tag: str, attrs) -> None:
        if tag in ("script", "style", "svg", "textarea"):
            self.skip_depth += 1

    def handle_endtag(self, tag: str) -> None:
        if tag in ("script", "style", "svg", "textarea") and self.skip_depth > 0:
            self.skip_depth -= 1

    def handle_data(self, data: str) -> None:
        if self.skip_depth == 0:
            self.parts.append(data)

    def get_text(self) -> str:
        raw = " ".join(self.parts)
        return re.sub(r"\s+", " ", html.unescape(raw)).strip()


def strip_html(markup: str) -> str:
    p = TextExtractor()
    p.feed(markup)
    return p.get_text()


def resolve_source(candidates: list[Path], label: str) -> Path:
    for p in candidates:
        if p.exists():
            return p
    raise FileNotFoundError(f"Could not find source HTML for {label}: {candidates}")


def inject_bridge(raw_html: str) -> str:
    out = raw_html
    # Ensure viewport-fit=cover for notch/home-indicator safe areas
    if "viewport-fit=cover" not in out:
        out = re.sub(
            r'(<meta[^>]+name=["\']viewport["\'][^>]+content=["\'])([^"\']+)(["\'])',
            lambda m: f"{m.group(1)}{m.group(2)}, viewport-fit=cover{m.group(3)}",
            out,
            count=1,
            flags=re.I,
        )
    if "./bridge.css" not in out:
        out = out.replace(
            "</head>",
            '  <link rel="icon" href="../assets/icon.svg" type="image/svg+xml">\n'
            '  <link rel="stylesheet" href="./bridge.css">\n</head>',
            1,
        )
    if "./bridge.js" not in out:
        out = out.replace("</body>", '  <script src="./bridge.js"></script>\n</body>', 1)
    return out


def parse_doc_cards(raw_html: str, book_key: str, href_base: str) -> tuple[list[dict], set[str]]:
    """Extract <details class="doc-card" id="..."> cards for search indexing."""
    cards: list[dict] = []
    valid_ids: set[str] = set()

    # Split at each <details class="doc-card" id="...">
    pattern = re.compile(r'<details[^>]*class="[^"]*doc-card[^"]*"[^>]*id="([^"]+)"[^>]*>(.*?)</details>', re.S)
    for m in pattern.finditer(raw_html):
        doc_id = m.group(1).strip()
        body = m.group(2)
        valid_ids.add(doc_id)

        sum_m = re.search(r"<summary[^>]*>(.*?)</summary>", body, re.S)
        title = strip_html(sum_m.group(1)) if sum_m else doc_id
        title = re.sub(r"\s+", " ", title).strip()
        if len(title) > 95:
            title = title[:92] + "…"

        plain = strip_html(body)
        # Keep search index lean & fast on mobile while retaining module names, comments, and key numbers
        snippet = plain[:1400]

        cards.append(
            {
                "book": book_key,
                "anchor": doc_id,
                "href": f"{href_base}#{doc_id}",
                "title": title,
                "text": snippet,
            }
        )

    return cards, valid_ids


def pick_shortcuts(preferred: list[tuple[str, str]], valid_ids: set[str]) -> list[dict]:
    out: list[dict] = []
    for title, anchor in preferred:
        if anchor in valid_ids:
            out.append({"title": title, "anchor": anchor})
    return out


def build() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    BOOKS_DIR.mkdir(parents=True, exist_ok=True)

    # 1. Load Project 1 study chapters
    day_files = sorted(DAYS_DIR.glob("day*.json"))
    chapters: list[dict] = []
    all_quizzes: list[dict] = []
    search_index: list[dict] = []
    done_day_map: dict[int, dict] = {}

    for df in day_files:
        ch = json.loads(df.read_text(encoding="utf-8"))
        chapters.append(ch)
        if ch.get("day", 0) >= 1 and ch.get("status") == "done":
            done_day_map[int(ch["day"])] = ch

        # Index chapter sections for global search
        for sec in ch.get("sections", []):
            plain = strip_html(sec.get("html", ""))
            search_index.append(
                {
                    "book": "study",
                    "anchor": sec["id"],
                    "href": f"#study/{sec['id']}",
                    "title": f"{ch['shortTitle']} · {sec['title']}",
                    "text": plain[:2200],
                }
            )

        # Collect chapter quizzes
        for q in ch.get("quizzes", []):
            q_copy = dict(q)
            q_copy["day"] = ch.get("day", 0)
            all_quizzes.append(q_copy)

    chapters.sort(key=lambda c: int(c.get("day", 0)))

    # Load extra flashcards
    extra_path = CONTENT_DIR / "flashcards_extra.json"
    if extra_path.exists():
        extra_cards = json.loads(extra_path.read_text(encoding="utf-8"))
        all_quizzes.extend(extra_cards)

    # 1b. Load Project 1 Engineering Milestone Report
    report_path = REPORTS_DIR / "milestone_2026_12_07.json"
    report_data = json.loads(report_path.read_text(encoding="utf-8"))
    report_sections_count = 0
    report_shortcuts: list[dict] = []
    for ch in report_data.get("chapters", []):
        report_shortcuts.append({"title": ch["shortTitle"], "anchor": ch["id"]})
        for sec in ch.get("sections", []):
            plain = strip_html(sec.get("html", ""))
            search_index.append(
                {
                    "book": "report",
                    "anchor": sec["id"],
                    "href": f"#report/{sec['id']}",
                    "title": f"{ch['shortTitle']} · {sec['title']}",
                    "text": plain[:2400],
                }
            )
            report_sections_count += 1
        for q in ch.get("quizzes", []):
            q_copy = dict(q)
            q_copy["day"] = 0
            q_copy["group"] = "report"
            all_quizzes.append(q_copy)

    # 1c. Load Project 2 RotationQuant Handbook (RoPE + 31.3 FSA + SHQ Delivery)
    rq_path = REPORTS_DIR / "rotationquant_2026_12_08.json"
    rq_data = json.loads(rq_path.read_text(encoding="utf-8"))
    rq_sections_count = 0
    rq_shortcuts: list[dict] = []
    for ch in rq_data.get("chapters", []):
        rq_shortcuts.append({"title": ch["shortTitle"], "anchor": ch["id"]})
        for sec in ch.get("sections", []):
            plain = strip_html(sec.get("html", ""))
            search_index.append(
                {
                    "book": "rotquant",
                    "anchor": sec["id"],
                    "href": f"#rotquant/{sec['id']}",
                    "title": f"{ch['shortTitle']} · {sec['title']}",
                    "text": plain[:2400],
                }
            )
            rq_sections_count += 1
        for q in ch.get("quizzes", []):
            q_copy = dict(q)
            q_copy["day"] = 0
            q_copy["group"] = "rotquant"
            all_quizzes.append(q_copy)

    # 1d. Load Current Mainline UniLog-BF16 Complete From-Zero Handbook
    ul_path = REPORTS_DIR / "unilog_bf16_2026_12_25.json"
    ul_data = json.loads(ul_path.read_text(encoding="utf-8"))
    ul_sections_count = 0
    ul_shortcuts: list[dict] = []
    for ch in ul_data.get("chapters", []):
        ul_shortcuts.append({"title": ch["shortTitle"], "anchor": ch["id"]})
        for sec in ch.get("sections", []):
            plain = strip_html(sec.get("html", ""))
            search_index.append(
                {
                    "book": "unilog",
                    "anchor": sec["id"],
                    "href": f"#unilog/{sec['id']}",
                    "title": f"{ch['shortTitle']} · {sec['title']}",
                    "text": plain[:2400],
                }
            )
            ul_sections_count += 1
        for q in ch.get("quizzes", []):
            q_copy = dict(q)
            q_copy["day"] = 0
            q_copy["group"] = "unilog"
            all_quizzes.append(q_copy)

    # 2. Build integrated Project 2 RTL & Collab HTML books
    rtl_src = resolve_source(RTL_CANDIDATES, "TeLLMe ZC706 RTL")
    collab_src = resolve_source(COLLAB_CANDIDATES, "TeLLMe V5 Collab")

    rtl_raw = rtl_src.read_text(encoding="utf-8")
    collab_raw = collab_src.read_text(encoding="utf-8")

    rtl_out = BOOKS_DIR / "tellme-rtl.html"
    collab_out = BOOKS_DIR / "tellme-collab.html"

    rtl_out.write_text(inject_bridge(rtl_raw), encoding="utf-8")
    collab_out.write_text(inject_bridge(collab_raw), encoding="utf-8")

    rtl_cards, rtl_ids = parse_doc_cards(rtl_raw, "rtl", "./books/tellme-rtl.html")
    collab_cards, collab_ids = parse_doc_cards(collab_raw, "collab", "./books/tellme-collab.html")
    search_index.extend(rtl_cards)
    search_index.extend(collab_cards)

    rtl_shortcuts = pick_shortcuts(
        [
            ("Level 1 顶层", "doc_top_transformer_layer_top_v"),
            ("Level 2 量化/SiLU", "doc_vector_layer_rmsnorm_quant_v"),
            ("Level 3 七投影", "doc_linear_layer_engine_v"),
            ("Level 4A RoPE/KV", "doc_attention_dequant_rope_kv_front_v"),
            ("Level 4B Attention", "doc_attention_streaming_attention_v"),
            ("因果量化参考", "doc_norm_quant_causal_rmsnorm_quant_v"),
            ("150MHz 壳层", "doc_shells_transformer_layer_pl_shell_v"),
        ],
        rtl_ids,
    )
    collab_shortcuts = pick_shortcuts(
        [
            ("📌 总看板", "live_0_BOARD_md"),
            ("📊 论文证据库", "live_1_PAPER_EVIDENCE_BANK_md"),
            ("Task 08 终审", "arch_task_08_0_BOARD_md"),
            ("Task 07.5 时序", "arch_task_07_5_0_BOARD_md"),
            ("Task 07 150MHz", "arch_task_07_0_BOARD_md"),
            ("Task 06 闭环", "arch_task_06_0_BOARD_md"),
            ("Task 05 Attention", "arch_task_05_0_BOARD_md"),
        ],
        collab_ids,
    )

    # 3. Emit study_all.json, milestone_report.json, rotationquant.json, unilog_bf16.json, quizzes.json, search_index.json
    study_all_path = DATA_DIR / "study_all.json"
    milestone_out_path = DATA_DIR / "milestone_report.json"
    rq_out_path = DATA_DIR / "rotationquant.json"
    ul_out_path = DATA_DIR / "unilog_bf16.json"
    quizzes_path = DATA_DIR / "quizzes.json"
    search_path = DATA_DIR / "search_index.json"

    study_all_path.write_text(json.dumps({"chapters": chapters}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    milestone_out_path.write_text(json.dumps(report_data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    rq_out_path.write_text(json.dumps(rq_data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    ul_out_path.write_text(json.dumps(ul_data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    quizzes_path.write_text(json.dumps(all_quizzes, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    search_path.write_text(json.dumps(search_index, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    # 4. Build Day 1..7 pill list for home progress bar
    days_meta = []
    for pd in PLANNED_DAYS:
        dnum = pd["day"]
        if dnum in done_day_map:
            ch = done_day_map[dnum]
            days_meta.append(
                {
                    "id": ch["id"],
                    "day": dnum,
                    "status": "done",
                    "chip": pd["chip"],
                    "title": ch.get("shortTitle", pd["title"]),
                }
            )
        else:
            days_meta.append(
                {
                    "id": pd["id"],
                    "day": dnum,
                    "status": "pending",
                    "chip": pd["chip"],
                    "title": pd["title"],
                }
            )

    # Compute content hash for cache version & total site size
    hasher = hashlib.sha256()
    total_bytes = 0
    tracked_files = [
        ROOT / "index.html",
        ROOT / "style.css",
        ROOT / "app.js",
        BOOKS_DIR / "bridge.css",
        BOOKS_DIR / "bridge.js",
        study_all_path,
        milestone_out_path,
        rq_out_path,
        ul_out_path,
        quizzes_path,
        search_path,
        rtl_out,
        collab_out,
    ]
    for fp in tracked_files:
        raw = fp.read_bytes()
        total_bytes += len(raw)
        hasher.update(raw)

    cache_version = "v2-" + hasher.hexdigest()[:8]
    built_at = dt.datetime.now().strftime("%Y-%m-%d %H:%M")

    catalog = {
        "cacheVersion": cache_version,
        "builtAt": built_at,
        "totalBytes": total_bytes,
        "days": days_meta,
        "uniLog": {
            "id": ul_data["id"],
            "title": "UniLog-BF16 完全学习笔记（从零入门 → 8合1 RTL → V3.6）",
            "badge": "0 DSP · 341 MHz · V3.6 进行中",
            "meta": "9 大连贯章节 · 10 问速查 · BF16 零 LZC 对数核 · φ(w) 与 Qwen3.5 GDN 衰减门 · 1 KB 八分圆 Log-RoPE · 6-bit 位真 MXFP4 · Unit A–H RTL 精讲 · V1→V3.6 红蓝对抗复盘 · 6 张高清矢量图 · 12 道自检题",
            "updatedAt": ul_data.get("updatedAt", "2026-12-25"),
            "shortcuts": ul_shortcuts,
        },
        "milestoneReport": {
            "id": report_data["id"],
            "title": "阶段工程笔记 · 算法立项 → 300 MHz 物理签核",
            "badge": "WNS +0.054 ns · 12-07",
            "meta": "2026-12-02 → 12-07 · dual_5_8 纯整数路线 · 五臂实采/仿真数据 · 8 大踩坑实录 · 三 SLR 硬分区签核 · 3 张高清矢量图",
            "updatedAt": report_data.get("updatedAt", "2026-12-07"),
            "shortcuts": report_shortcuts,
        },
        "rotationQuant": {
            "id": rq_data["id"],
            "title": "RoPE + 31.3 FSA 完全学习笔记 & SHQ 交付手册",
            "badge": "350.02 MHz · 0 BRAM · 12-08",
            "meta": "ROPE-006 终版 · 9 大速查 · 11 个位宽推导 · 天平守恒数学 · 32b NCO/半波表 · 6 步 RTL & 8-Bank 缓存 · SHQ 对接模板 · 4 张矢量图",
            "updatedAt": rq_data.get("updatedAt", "2026-12-08"),
            "shortcuts": rq_shortcuts,
        },
        "archives": [
            {
                "id": "rtl",
                "title": "TeLLMe ZC706 · 纯硬件 RTL 代码库",
                "meta": f"{len(rtl_cards)} 份归档 · 37 份 Verilog · 6,844 行 · 语法高亮 + 子/父模块跳转",
                "href": "./books/tellme-rtl.html",
                "docCount": len(rtl_cards),
                "shortcuts": rtl_shortcuts,
            },
            {
                "id": "collab",
                "title": "TeLLMe V5 · Collab 协作与实验档案",
                "meta": f"{len(collab_cards)} 份归档文档 · Task 01–08 终审 + 论文实证数据库",
                "href": "./books/tellme-collab.html",
                "docCount": len(collab_cards),
                "shortcuts": collab_shortcuts,
            },
        ],
    }

    catalog_path = DATA_DIR / "catalog.json"
    catalog_path.write_text(json.dumps(catalog, ensure_ascii=False, indent=2), encoding="utf-8")

    # 5. Stamp SW version idempotently
    sw_text = SW_PATH.read_text(encoding="utf-8")
    sw_next, n_sub = re.subn(
        r'const VERSION = "[^"]+";',
        f'const VERSION = "{cache_version}";',
        sw_text,
        count=1,
    )
    if n_sub != 1:
        raise RuntimeError("Failed to stamp VERSION in sw.js")
    SW_PATH.write_text(sw_next, encoding="utf-8")

    print(f"[build] cacheVersion = {cache_version}")
    print(f"[build] chapters     = {len(chapters)} (done days: {sorted(done_day_map.keys())})")
    print(f"[build] quizzes      = {len(all_quizzes)}")
    study_cnt = len(search_index) - len(rtl_cards) - len(collab_cards) - report_sections_count - rq_sections_count - ul_sections_count
    print(f"[build] search items = {len(search_index)} (study={study_cnt}, report={report_sections_count}, rotquant={rq_sections_count}, unilog={ul_sections_count}, rtl={len(rtl_cards)}, collab={len(collab_cards)})")
    print(f"[build] total size   = {total_bytes / (1024*1024):.2f} MB")
    print(f"[build] rtl shortcuts    = {len(rtl_shortcuts)}")
    print(f"[build] collab shortcuts = {len(collab_shortcuts)}")


if __name__ == "__main__":
    build()
