#!/usr/bin/env python3
"""
Playwright E2E + visual verification script for FPGA · LLM 研学笔记 PWA.
Tests Phone (390x844) and Tablet (768x1024), continuous reader, 5 SVG diagrams,
lightbox zoom, TOC drawer, quiz persistence, cross-project search, RTL & Collab
books with slim topbar & theme sync, and true offline reload.
"""

from __future__ import annotations

import functools
import http.server
import json
import os
import socketserver
import threading
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
SHOT_DIR = Path(
    os.environ.get(
        "PWA_SHOT_DIR",
        r"C:\Users\FANG-SHUN\.gemini\antigravity\brain\fb621f69-8524-4901-b862-0450b49b904b\scratch\pwa_verify_shots",
    )
)


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass


def start_server() -> tuple[socketserver.TCPServer, int]:
    handler = functools.partial(QuietHandler, directory=str(ROOT))
    httpd = socketserver.TCPServer(("127.0.0.1", 0), handler)
    port = httpd.server_address[1]
    t = threading.Thread(target=httpd.serve_forever, daemon=True)
    t.start()
    return httpd, port


def assert_no_overflow(page, label: str) -> None:
    metrics = page.evaluate(
        "() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth })"
    )
    assert metrics["sw"] <= metrics["iw"] + 2, f"Horizontal overflow in {label}: {metrics}"


def run_tests() -> None:
    SHOT_DIR.mkdir(parents=True, exist_ok=True)
    httpd, port = start_server()
    base = f"http://127.0.0.1:{port}"
    print(f"[e2e] Serving {ROOT} at {base}")

    errors: list[str] = []

    try:
        with sync_playwright() as p:
            browser = None
            for kwargs in ({}, {"channel": "msedge"}, {"channel": "chrome"}):
                try:
                    browser = p.chromium.launch(**kwargs)
                    break
                except Exception:
                    continue
            if browser is None:
                raise RuntimeError("No Chromium/Edge/Chrome browser available for Playwright")

            # ==================== 1. PHONE (390x844) ====================
            ctx = browser.new_context(
                viewport={"width": 390, "height": 844},
                device_scale_factor=2,
                is_mobile=True,
                has_touch=True,
            )
            page = ctx.new_page()
            page.on("pageerror", lambda err: errors.append(f"phone pageerror: {err}"))
            page.on(
                "console",
                lambda msg: errors.append(f"phone console.{msg.type}: {msg.text}")
                if msg.type == "error"
                else None,
            )
            page.on(
                "response",
                lambda res: errors.append(f"phone HTTP {res.status}: {res.url}")
                if res.status >= 400
                else None,
            )

            page.goto(base + "/", wait_until="networkidle")
            page.wait_for_selector(".hero-card")

            # Verify SW registered
            sw_ok = page.evaluate(
                "async () => { const r = await navigator.serviceWorker.ready; return !!r.active; }"
            )
            assert sw_ok, "Service Worker failed to become active"

            # Verify Manifest
            mf = page.evaluate("async () => (await fetch('./manifest.webmanifest')).json()")
            assert mf["display"] == "standalone", f"Unexpected manifest display: {mf}"

            # Verify Project separation & exclusions (3 Projects!)
            home_txt = page.inner_text("#view-home")
            assert "项目一 · VCU118 / BitNet-b1.58-2B-4T" in home_txt
            assert "项目二 · RotationQuant / LLaMA-2-7B" in home_txt
            assert "项目三 · ZC706 / TeLLMe Phase-1" in home_txt
            assert "RoPE + 31.3 FSA 完全学习笔记 & SHQ 交付手册" in home_txt
            assert "350.02 MHz" in home_txt
            assert "TeLLMe ZC706 · 纯硬件 RTL 代码库" in home_txt
            assert "TeLLMe V5 · Collab 协作与实验档案" in home_txt
            assert "已更新至 Day 5（共 7 天）" in home_txt
            assert "阶段工程笔记 · 算法立项 → 300 MHz 物理签核" in home_txt
            assert "WNS +0.054 ns" in home_txt
            for forbidden in ("英文文献", "硬件手册", "HARDWARE_GUIDE", "PAPER_LIBRARY"):
                assert forbidden not in home_txt, f"Forbidden text found on home: {forbidden}"
            assert_no_overflow(page, "phone-home")
            page.screenshot(path=str(SHOT_DIR / "rq_phone_home_light.png"), full_page=True)
            print("[e2e] PASS phone home (light, 3 project sections)")

            # Open Project 2 RotationQuant Handbook
            page.click("#open-rotquant-doc")
            page.wait_for_selector("#rq-ch7")
            rq_txt = page.inner_text("#view-reader")
            assert "350.02 MHz" in rq_txt and "2,981,888" in rq_txt and "0.002158" in rq_txt
            assert "4,253" in rq_txt and "276 LUT" in rq_txt and "fsa_attn_top" in rq_txt
            assert_no_overflow(page, "phone-rotquant")

            rq_svgs = page.evaluate(
                """() => Array.from(document.querySelectorAll('#view-reader .svg-figure svg')).map((s, i) => {
                    const r = s.getBoundingClientRect();
                    return { idx: i+1, w: Math.round(r.width), h: Math.round(r.height), texts: s.querySelectorAll('text').length };
                })"""
            )
            print(f"[e2e] RotationQuant SVGs: {rq_svgs}")
            assert len(rq_svgs) == 4, f"Expected 4 SVGs in RotationQuant, got {len(rq_svgs)}"
            for info in rq_svgs:
                assert info["w"] >= 300 and info["h"] >= 150, f"RotationQuant SVG too small: {info}"

            rq_figs = page.locator("#view-reader .svg-figure")
            for i in range(4):
                rq_figs.nth(i).scroll_into_view_if_needed()
                page.wait_for_timeout(120)
                page.screenshot(path=str(SHOT_DIR / f"rq_phone_svg_{i+1}_light.png"))

            # Lightbox zoom on Fig Q3 (NCO circuit)
            rq_figs.nth(2).locator(".svg-zoom-btn").click()
            page.wait_for_selector("#lightbox:not([hidden])")
            page.click("#lb-zoom-in")
            assert page.inner_text("#lb-zoom-reset").strip() == "130%"
            page.click("#lb-close")

            # TOC jump to Verilog template + copy button
            page.click("#btn-toc")
            page.wait_for_selector("#drawer:not([hidden])")
            assert "RotationQuant 目录" in page.inner_text("#drawer .drawer-head")
            page.locator('#drawer-body a[data-toc-id="rq-6-template"]').click()
            page.wait_for_timeout(200)
            page.click(".copy-code-btn")
            page.wait_for_timeout(100)
            assert "已复制" in page.inner_text(".copy-code-btn")
            page.screenshot(path=str(SHOT_DIR / "rq_phone_verilog.png"))

            # Dark mode screenshot of Fig Q4 (Skid Buffer & 8-Bank)
            page.click("#btn-theme")  # light -> dark
            assert page.get_attribute("html", "data-theme") == "dark"
            rq_figs.nth(3).scroll_into_view_if_needed()
            page.wait_for_timeout(120)
            page.screenshot(path=str(SHOT_DIR / "rq_phone_svg4_dark.png"))
            page.click("#btn-theme")  # dark -> sepia
            page.click("#btn-theme")  # sepia -> light
            assert page.get_attribute("html", "data-theme") == "light"

            page.click("#btn-back-home")
            page.wait_for_selector("#open-milestone-report")
            print("[e2e] PASS RotationQuant handbook (4 SVGs + lightbox + TOC + copy + dark mode)")

            # Open Milestone Engineering Report
            page.click("#open-milestone-report")
            page.wait_for_selector("#rep-sec6")
            rep_txt = page.inner_text("#view-reader")
            assert "dual_5_8" in rep_txt and "80,159,230 B" in rep_txt and "0.648 ms/token" in rep_txt
            assert "+0.054 / 0.000 ns" in rep_txt and "SLR2" in rep_txt
            assert_no_overflow(page, "phone-report")

            rep_svgs = page.evaluate(
                """() => Array.from(document.querySelectorAll('#view-reader .svg-figure svg')).map((s, i) => {
                    const r = s.getBoundingClientRect();
                    return { idx: i+1, w: Math.round(r.width), h: Math.round(r.height), texts: s.querySelectorAll('text').length };
                })"""
            )
            print(f"[e2e] Milestone report SVGs: {rep_svgs}")
            assert len(rep_svgs) == 3, f"Expected 3 SVGs in milestone report, got {len(rep_svgs)}"
            for info in rep_svgs:
                assert info["w"] >= 300 and info["h"] >= 150, f"Report SVG too small: {info}"

            rep_figs = page.locator("#view-reader .svg-figure")
            for i in range(3):
                rep_figs.nth(i).scroll_into_view_if_needed()
                page.wait_for_timeout(120)
                page.screenshot(path=str(SHOT_DIR / f"rep_phone_svg_{i+1}_light.png"))

            # Lightbox zoom on Fig R3 (SLR floorplan)
            rep_figs.nth(2).locator(".svg-zoom-btn").click()
            page.wait_for_selector("#lightbox:not([hidden])")
            page.click("#lb-zoom-in")
            assert page.inner_text("#lb-zoom-reset").strip() == "130%"
            page.screenshot(path=str(SHOT_DIR / "rep_phone_lightbox_r3.png"))
            page.click("#lb-close")

            # TOC Drawer in report mode -> jump to Pitfall 8 SLR table
            page.click("#btn-toc")
            page.wait_for_selector("#drawer:not([hidden])")
            assert "工程签核目录" in page.inner_text("#drawer .drawer-head")
            page.locator('#drawer-body a[data-toc-id="rep-3-pit8-slr"]').click()
            page.wait_for_timeout(200)
            rbox = page.locator("#rep-3-pit8-slr").bounding_box()
            assert rbox and -100 <= rbox["y"] <= 400, f"Report TOC jump missed viewport: {rbox}"

            # Dark mode screenshot of Fig R3
            page.click("#btn-theme")  # light -> dark
            assert page.get_attribute("html", "data-theme") == "dark"
            rep_figs.nth(2).scroll_into_view_if_needed()
            page.wait_for_timeout(120)
            page.screenshot(path=str(SHOT_DIR / "rep_phone_svg3_dark.png"))
            page.click("#btn-theme")  # dark -> sepia
            page.click("#btn-theme")  # sepia -> light
            assert page.get_attribute("html", "data-theme") == "light"

            # Return Home & open Study Reader (verify switching reader kind works cleanly!)
            page.click("#btn-back-home")
            page.wait_for_selector("#open-full-study")
            print("[e2e] PASS milestone report (3 SVGs + lightbox + TOC + dark mode)")

            # Open Continuous Study Reader
            page.click("#open-full-study")
            page.wait_for_selector("#day05")
            reader_txt = page.inner_text("#view-reader")
            assert "0.004" in reader_txt and "0.254" in reader_txt, "Day 1 SubLN 4-channel walkthrough missing!"
            assert "0.635" in reader_txt, "Day 1 rounding boundary example missing!"
            assert "416.809 MB" in reader_txt, "Day 1 30-layer byte ledger missing!"
            assert "0.0004" not in reader_txt, "Old Codex math bug detected!"
            assert "MT40A256M16GE" in reader_txt and "tCCD_L" in reader_txt, "Day 4 DDR4 content missing!"
            assert "RAM32M16" in reader_txt and "/dev/xdma0_user" in reader_txt, "Day 5 core/XDMA content missing!"
            assert_no_overflow(page, "phone-reader")

            # Check all 11 SVG diagrams rendered with non-zero bounding boxes
            svg_info = page.evaluate(
                """() => Array.from(document.querySelectorAll('#view-reader .svg-figure svg')).map((s, i) => {
                    const r = s.getBoundingClientRect();
                    return { idx: i+1, w: Math.round(r.width), h: Math.round(r.height), texts: s.querySelectorAll('text').length };
                })"""
            )
            print(f"[e2e] SVGs detected: {svg_info}")
            assert len(svg_info) == 11, f"Expected 11 SVGs, got {len(svg_info)}"
            for info in svg_info:
                assert info["w"] >= 300 and info["h"] >= 150, f"SVG too small: {info}"

            # Screenshot all 6 new Day 4 & Day 5 SVGs (indices 5..10 = Fig 6..11) on phone
            figs = page.locator("#view-reader .svg-figure")
            for i in range(5, 11):
                figs.nth(i).scroll_into_view_if_needed()
                page.wait_for_timeout(120)
                page.screenshot(path=str(SHOT_DIR / f"d45_phone_svg_{i+1}_light.png"))

            # Test Lightbox zoom on Fig 6 (Day 4)
            figs.nth(5).locator(".svg-zoom-btn").click()
            page.wait_for_selector("#lightbox:not([hidden])")
            page.click("#lb-zoom-in")
            assert page.inner_text("#lb-zoom-reset").strip() == "130%"
            page.screenshot(path=str(SHOT_DIR / "d45_phone_lightbox_fig6.png"))
            page.click("#lb-close")

            # Test TOC Drawer jump to Day 5 XDMA
            page.click("#btn-toc")
            page.wait_for_selector("#drawer:not([hidden])")
            page.locator('#drawer-body a[data-toc-id="d5-xdma"]').click()
            page.wait_for_timeout(200)
            tbox = page.locator("#d5-xdma").bounding_box()
            assert tbox and -100 <= tbox["y"] <= 400, f"TOC jump to #d5-xdma missed viewport: {tbox}"
            page.screenshot(path=str(SHOT_DIR / "d45_phone_day5_xdma.png"))
            print("[e2e] PASS phone reader + 11 SVGs + lightbox + TOC")

            # Switch theme to Dark & verify new SVGs in Dark mode
            page.click("#btn-theme")  # light -> dark
            assert page.get_attribute("html", "data-theme") == "dark"
            figs.nth(6).scroll_into_view_if_needed()  # Fig 7 DDR4 timing
            page.wait_for_timeout(120)
            page.screenshot(path=str(SHOT_DIR / "d45_phone_svg7_dark.png"))
            figs.nth(9).scroll_into_view_if_needed()  # Fig 10 RAM32M16 II=1
            page.wait_for_timeout(120)
            page.screenshot(path=str(SHOT_DIR / "d45_phone_svg10_dark.png"))

            # Switch theme to Sepia briefly & verify
            page.click("#btn-theme")  # dark -> sepia
            assert page.get_attribute("html", "data-theme") == "sepia"
            # Back to Dark for RTL code verification
            page.click("#btn-theme")  # sepia -> light
            page.click("#btn-theme")  # light -> dark
            assert page.get_attribute("html", "data-theme") == "dark"

            # Test Quiz tab + UniLog + Day 4/5 + report + rotquant filters + mastery persistence
            page.click('.tab-btn[data-tab="quiz"]')
            page.wait_for_selector("#quiz-card")
            assert "1 / 51" in page.inner_text("#view-quiz")
            page.click('button[data-qf="unilog"]')
            assert "1 / 12" in page.inner_text("#view-quiz")
            page.click('button[data-qf="d4"]')
            assert "1 / 5" in page.inner_text("#view-quiz")
            page.click('button[data-qf="d5"]')
            assert "1 / 5" in page.inner_text("#view-quiz")
            page.click('button[data-qf="report"]')
            assert "1 / 6" in page.inner_text("#view-quiz")
            page.click('button[data-qf="rotquant"]')
            assert "1 / 6" in page.inner_text("#view-quiz")
            page.click('button[data-qf="all"]')
            page.click("#quiz-card")
            page.wait_for_selector(".quiz-answer")
            page.click('.rate-btn[data-rate="done"]')
            assert "已掌握 1 / 51" in page.inner_text("#view-quiz")
            page.reload(wait_until="networkidle")
            page.click('.tab-btn[data-tab="quiz"]')
            page.wait_for_selector("#quiz-card")
            assert "已掌握 1 / 51" in page.inner_text("#view-quiz"), "Quiz mastery did not persist"
            print("[e2e] PASS quiz (51 items, UniLog & Day 4/5 & report & RotationQuant filters) + persistence")

            # Test Cross-project Global Search -> UniLog + RotationQuant + Report + Study + RTL deep link
            page.click('.tab-btn[data-tab="search"]')
            page.fill("#global-search", "MXFP4")
            assert "UniLog-BF16" in page.inner_text("#search-results")
            page.locator('#search-results a[data-book="unilog"]').first.click()
            page.wait_for_selector("#ul-ch0")
            assert_no_overflow(page, "phone-unilog")
            ul_svgs = page.locator("#view-reader .svg-figure svg").count()
            assert ul_svgs == 6, f"Expected 6 UniLog SVGs, got {ul_svgs}"
            page.click('.tab-btn[data-tab="search"]')
            page.fill("#global-search", "Skid Buffer")
            assert "RotationQuant" in page.inner_text("#search-results")
            page.locator('#search-results a[data-book="rotquant"]').first.click()
            page.wait_for_selector("#rq-ch0")
            page.click('.tab-btn[data-tab="search"]')
            page.fill("#global-search", "dual_5_8")
            assert "工程签核笔记" in page.inner_text("#search-results")
            page.locator('#search-results a[data-book="report"]').first.click()
            page.wait_for_selector("#rep-sec0")
            page.click('.tab-btn[data-tab="search"]')
            page.fill("#global-search", "RAM32M16")
            assert "项目一" in page.inner_text("#search-results")
            page.fill("#global-search", "Task 08")
            assert "项目三 · TeLLMe_V5 Collab" in page.inner_text("#search-results")
            page.fill("#global-search", "transformer_layer_top")
            assert "项目三 · TeLLMe_ZC706 RTL" in page.inner_text("#search-results")
            page.screenshot(path=str(SHOT_DIR / "08_phone_search.png"))

            # Click RTL hit and verify book opens with target <details> expanded, theme synced, clean topbar
            page.locator('#search-results a[data-book="rtl"]').first.click()
            page.wait_for_url("**/books/tellme-rtl.html*")
            page.wait_for_timeout(300)
            assert page.get_attribute("html", "data-theme") == "dark", "Theme did not sync into RTL book"
            assert page.locator(".back-app-btn").is_visible(), "Back button missing in RTL book"
            # Verify first-click theme toggle inside RTL book changes dark -> sepia immediately!
            page.click("#themeBtn")
            assert page.get_attribute("html", "data-theme") == "sepia", "RTL theme first-click desynced!"
            page.click("#themeBtn")  # sepia -> light
            page.click("#themeBtn")  # light -> dark
            assert page.get_attribute("html", "data-theme") == "dark"
            page.screenshot(path=str(SHOT_DIR / "09_phone_rtl_top.png"))

            # Scroll down inside RTL book and verify compact topbar collapses search bar
            page.evaluate("window.scrollTo(0, 420)")
            page.wait_for_timeout(200)
            has_compact = page.evaluate("document.querySelector('.topbar').classList.contains('compact-scroll')")
            assert has_compact, "RTL topbar did not enter compact-scroll mode on scroll down"
            page.screenshot(path=str(SHOT_DIR / "10_phone_rtl_scrolled.png"))
            print("[e2e] PASS RTL book deep-link + theme sync + slim scroll topbar")

            # Click ‹ 项目 back to Home
            page.click(".back-app-btn")
            page.wait_for_selector(".hero-card")

            # Open Collab book via shortcut chip
            page.locator('a[href*="./books/tellme-collab.html#live_0_BOARD_md"]').click()
            page.wait_for_url("**/books/tellme-collab.html#live_0_BOARD_md")
            page.wait_for_timeout(300)
            assert page.get_attribute("html", "data-theme") == "dark", "Theme did not sync into Collab book"
            board_open = page.evaluate("document.getElementById('live_0_BOARD_md').open")
            assert board_open, "Collab target #live_0_BOARD_md was not auto-opened"
            # Test first-click theme toggle in Collab (dark -> sepia -> light)
            page.click("#themeBtn")
            assert page.get_attribute("html", "data-theme") == "sepia", "Collab theme first-click desynced!"
            page.click("#themeBtn")
            assert page.get_attribute("html", "data-theme") == "light"
            page.screenshot(path=str(SHOT_DIR / "11_phone_collab_light.png"))
            print("[e2e] PASS Collab book deep-link + theme sync")

            # Return to App -> Settings -> One-tap Offline Cache -> Test True Offline!
            page.click(".back-app-btn")
            page.wait_for_selector(".hero-card")
            assert page.get_attribute("html", "data-theme") == "light", "Theme sync back from Collab failed"
            page.click('.tab-btn[data-tab="settings"]')
            page.wait_for_selector("#btn-offline-all")
            page.click("#btn-offline-all")
            page.wait_for_function(
                "() => (document.getElementById('offline-status')?.textContent || '').includes('离线缓存完成')",
                timeout=15000,
            )
            print("[e2e] Offline cache status:", page.inner_text("#offline-status"))

            # Go completely OFFLINE and verify Home, RotationQuant, Milestone Report, Study Reader, RTL, and Collab load from cache!
            ctx.set_offline(True)
            page.goto(base + "/", wait_until="domcontentloaded")
            page.wait_for_selector(".hero-card")
            page.click("#open-unilog-doc")
            page.wait_for_selector("#ul-ch8")
            page.click("#btn-back-home")
            page.click("#open-rotquant-doc")
            page.wait_for_selector("#rq-ch7")
            page.click("#btn-back-home")
            page.click("#open-milestone-report")
            page.wait_for_selector("#rep-sec6")
            page.click("#btn-back-home")
            page.click("#open-full-study")
            page.wait_for_selector("#day05")
            page.goto(base + "/books/tellme-rtl.html", wait_until="domcontentloaded")
            page.wait_for_selector(".doc-card")
            page.goto(base + "/books/tellme-collab.html", wait_until="domcontentloaded")
            page.wait_for_selector(".doc-card")
            ctx.set_offline(False)
            print("[e2e] PASS true offline reload (Home + RotationQuant + Milestone + Study + RTL + Collab)")
            ctx.close()

            # ==================== 2. TABLET (768x1024) ====================
            tctx = browser.new_context(
                viewport={"width": 768, "height": 1024},
                device_scale_factor=2,
            )
            tpage = tctx.new_page()
            tpage.on("pageerror", lambda err: errors.append(f"tablet pageerror: {err}"))
            tpage.on(
                "console",
                lambda msg: errors.append(f"tablet console.{msg.type}: {msg.text}")
                if msg.type == "error"
                else None,
            )
            tpage.goto(base + "/", wait_until="networkidle")
            tpage.wait_for_selector(".hero-card")
            assert_no_overflow(tpage, "tablet-home")
            tpage.screenshot(path=str(SHOT_DIR / "rq_tablet_home.png"))

            tpage.click("#open-rotquant-doc")
            tpage.wait_for_selector("#rq-ch7")
            assert_no_overflow(tpage, "tablet-rotquant")
            tpage.locator("#rq-1-pos").scroll_into_view_if_needed()
            tpage.wait_for_timeout(150)
            tpage.screenshot(path=str(SHOT_DIR / "rq_tablet_q1.png"))
            tpage.locator("#rq-4-nco-circuit").scroll_into_view_if_needed()
            tpage.wait_for_timeout(150)
            tpage.screenshot(path=str(SHOT_DIR / "rq_tablet_q3.png"))
            print("[e2e] PASS tablet home + RotationQuant")
            tctx.close()

            browser.close()
    finally:
        httpd.shutdown()

    if errors:
        print("[e2e] ERRORS DETECTED:")
        for e in errors:
            print("  -", e)
        raise SystemExit(1)
    print(f"[e2e] ALL CHECKS PASSED! Screenshots saved in {SHOT_DIR}")


if __name__ == "__main__":
    run_tests()
