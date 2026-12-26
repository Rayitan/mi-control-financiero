"""
End-to-end verification of "Mis Finanzas" in Chromium with iPhone 14/15 viewport
(390x844, DPR 3, touch, America/Bogota, es-CO) served under a GitHub Pages subpath
(/mi-control-financiero/) to guarantee relative path and offline Service Worker readiness.

Usage:
    python3 tests/e2e_iphone.py
"""
from __future__ import annotations

import functools
import http.server
import json
import mimetypes
import os
import socketserver
import tempfile
import threading
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

REPO_ROOT = Path(__file__).resolve().parent.parent
SUBPATH = "/mi-control-financiero"
ARTIFACT_SHOTS = Path(
    os.environ.get(
        "MIS_FINANZAS_SHOTS_DIR",
        "/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/ad72e211-5556-4737-a6e3-4f49b46107e2/scratch/screenshots",
    )
)

mimetypes.add_type("application/manifest+json", ".webmanifest")
mimetypes.add_type("application/javascript", ".js")
mimetypes.add_type("image/svg+xml", ".svg")


class SubpathHandler(http.server.SimpleHTTPRequestHandler):
    def translate_path(self, path: str) -> str:
        clean = path.split("?", 1)[0].split("#", 1)[0]
        if clean == SUBPATH:
            clean = SUBPATH + "/"
        if clean.startswith(SUBPATH + "/"):
            rel = clean[len(SUBPATH) + 1 :]
        elif clean.startswith("/"):
            rel = clean[1:]
        else:
            rel = clean
        if rel == "":
            rel = "index.html"
        return str((REPO_ROOT / rel).resolve())

    def log_message(self, format, *args):
        pass


class ThreadedServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = True


def start_server():
    server = ThreadedServer(("127.0.0.1", 0), SubpathHandler)
    port = server.server_address[1]
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    return server, port


def assert_no_overflow(page, label: str):
    dims = page.evaluate("() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth })")
    assert dims["sw"] <= dims["iw"], f"Horizontal overflow on {label}: scrollWidth={dims['sw']} > innerWidth={dims['iw']}"


def main():
    ARTIFACT_SHOTS.mkdir(parents=True, exist_ok=True)
    server, port = start_server()
    base_url = f"http://127.0.0.1:{port}{SUBPATH}/"

    console_errors = []
    page_errors = []
    external_requests = []
    failed_requests = []

    try:
        with sync_playwright() as p:
            browser = p.chromium.launch()
            context = browser.new_context(
                viewport={"width": 390, "height": 844},
                device_scale_factor=3,
                is_mobile=True,
                has_touch=True,
                timezone_id="America/Bogota",
                locale="es-CO",
                accept_downloads=True,
            )

            # Force absence of SpeechRecognition to verify keyboard-dictation fallback on iOS PWA
            context.add_init_script("delete window.SpeechRecognition; delete window.webkitSpeechRecognition;")

            page = context.new_page()

            def on_console(msg):
                if msg.type == "error":
                    console_errors.append(msg.text)

            def on_page_error(err):
                page_errors.append(str(err))

            def on_request(req):
                if req.url.startswith("http") and not req.url.startswith(f"http://127.0.0.1:{port}"):
                    external_requests.append(req.url)

            def on_request_failed(req):
                # Ignore intentional offline test navigation errors if any
                if not getattr(main, "offline_phase", False):
                    failed_requests.append(f"{req.url}: {req.failure}")

            page.on("console", on_console)
            page.on("pageerror", on_page_error)
            page.on("request", on_request)
            page.on("requestfailed", on_request_failed)

            print(f"1. Loading app at {base_url}")
            page.goto(base_url, wait_until="networkidle")
            page.wait_for_selector("#dash-total-balance")
            assert page.locator("#dash-total-balance").inner_text() == "$0"
            assert page.locator("#header-offline-badge").is_hidden(), "Offline badge should be hidden while online!"
            assert_no_overflow(page, "inicio-empty")

            def clear_toasts():
                page.evaluate("() => { const tc = document.getElementById('toast-container'); if (tc) tc.innerHTML = ''; }")

            # Wait for Service Worker registration and activation
            page.wait_for_function("() => navigator.serviceWorker && navigator.serviceWorker.ready", timeout=8000)
            sw_state = page.evaluate("""async () => {
                const reg = await navigator.serviceWorker.ready;
                return Boolean(reg.active);
            }""")
            assert sw_state, "Service worker did not become active"
            # Reload once so SW controls the page
            page.reload(wait_until="networkidle")
            page.wait_for_selector("#dash-total-balance")
            controlled = page.evaluate("() => Boolean(navigator.serviceWorker.controller)")
            print(f"   SW active={sw_state}, controlled={controlled}")

            # 2. Manual expense in <= 3 taps + double-save protection
            print("2. Testing <= 3-tap manual expense and double-save protection")
            page.locator("#nav-add").click()  # Tap 1
            page.wait_for_selector("#qa-manual-form")
            assert_no_overflow(page, "quick-add-manual")
            page.locator('[data-quick-amt="15000"]').click()  # Tap 2 (amount pre-fills, category pre-selected!)
            page.screenshot(path=str(ARTIFACT_SHOTS / "quick-add.png"))
            # Rapid double-click on Save button (Tap 3)
            save_btn = page.locator("#qa-save-btn")
            save_btn.dblclick()
            page.wait_for_selector("#quick-add-sheet", state="detached", timeout=4000)
            page.wait_for_timeout(200)
            assert page.locator("#dash-month-expense").inner_text() == "$15.000", (
                f"Expected $15.000 (no double save), got {page.locator('#dash-month-expense').inner_text()}"
            )
            assert page.locator("#dash-total-balance").inner_text() == "-$15.000"

            # 3. Voice / Smart Text fallback + multi-expense + income + category learning
            print("3. Testing voice fallback, multi-expense parsing, and category learning")
            page.locator("#dash-voice-btn").click()
            page.wait_for_selector("#voice-fallback-banner")
            page.wait_for_selector("#voice-text-input")
            is_focused = page.evaluate("() => document.activeElement?.id === 'voice-text-input'")
            assert is_focused, "Fallback textarea should auto-focus when SpeechRecognition is unavailable"

            page.fill("#voice-text-input", "gasté 15 mil en almuerzo con Nequi y ayer pagué 8 lucas de bus")
            page.locator("#voice-parse-btn").click()
            page.wait_for_selector("#voice-preview-list .preview-card")
            assert page.locator("#voice-preview-list .preview-card").count() == 2
            assert_no_overflow(page, "voice-preview")
            page.screenshot(path=str(ARTIFACT_SHOTS / "voice-preview.png"))
            page.locator("#voice-confirm-save-btn").click()
            page.wait_for_selector("#quick-add-sheet", state="detached", timeout=4000)

            # Income: "me entraron 2 millones"
            page.locator("#dash-voice-btn").click()
            page.wait_for_selector("#voice-text-input")
            page.fill("#voice-text-input", "me entraron 2 millones")
            page.locator("#voice-parse-btn").click()
            page.wait_for_selector("#voice-preview-list .preview-card")
            page.locator("#voice-confirm-save-btn").click()
            page.wait_for_selector("#quick-add-sheet", state="detached", timeout=4000)

            # Category learning: "gasté 25 mil en don pepe" -> correct to Alimentación -> verify next parse learns it!
            page.locator("#dash-voice-btn").click()
            page.fill("#voice-text-input", "gasté 25 mil en don pepe")
            page.locator("#voice-parse-btn").click()
            page.wait_for_selector('#voice-preview-list [data-draft-field="categoryId"]')
            page.select_option('#voice-preview-list [data-draft-field="categoryId"]', "alimentacion")
            page.locator("#voice-confirm-save-btn").click()
            page.wait_for_selector("#quick-add-sheet", state="detached", timeout=4000)

            page.locator("#dash-voice-btn").click()
            page.fill("#voice-text-input", "gasté 14 mil en don pepe")
            page.locator("#voice-parse-btn").click()
            page.wait_for_selector('#voice-preview-list [data-draft-field="categoryId"]')
            learned_cat = page.locator('#voice-preview-list [data-draft-field="categoryId"]').input_value()
            assert learned_cat == "alimentacion", f"Expected learned category alimentacion, got {learned_cat}"
            assert "Aprendido" in page.locator("#voice-preview-list").inner_text()
            # Close without saving this probe draft
            page.locator(".sheet-close-btn").click()
            page.wait_for_selector("#quick-add-sheet", state="detached", timeout=4000)

            # 4. Transfer invariance check
            print("4. Testing transfer invariance")
            total_before = page.locator("#dash-total-balance").inner_text()
            page.locator("#nav-add").click()
            page.locator('[data-type-pick="transfer"]').click()
            page.fill("#qa-amount", "100000")
            page.select_option("#qa-account", "efectivo")
            page.select_option("#qa-to-account", "nequi")
            page.locator("#qa-save-btn").click()
            page.wait_for_selector("#quick-add-sheet", state="detached", timeout=4000)
            total_after = page.locator("#dash-total-balance").inner_text()
            assert total_before == total_after, f"Transfer changed total balance: {total_before} -> {total_after}"

            # 5. Budgets (80% / 100% alerts), Goals, Fixed Payments
            print("5. Testing budgets, savings goals, and fixed payments")
            page.locator("#nav-presupuesto").click()
            page.wait_for_selector("#btn-add-budget")
            # Current Alimentación spending = 15000 + 15000 + 25000 = 55000
            # Set limit to 50000 -> 110% exceeded!
            page.locator("#btn-add-budget").click()
            page.select_option("#bf-cat", "alimentacion")
            page.fill("#bf-limit", "50000")
            page.locator('#budget-form button[type="submit"]').click()
            page.wait_for_selector('[data-budget-cat="alimentacion"]')
            assert "superado" in page.locator('[data-budget-cat="alimentacion"]').inner_text().lower()

            # Add Transporte budget = 10000 (spent 8000 -> exactly 80% warning!)
            page.locator("#btn-add-budget").click()
            page.select_option("#bf-cat", "transporte")
            page.fill("#bf-limit", "10000")
            page.locator('#budget-form button[type="submit"]').click()
            page.wait_for_selector('[data-budget-cat="transporte"]')
            assert "80%" in page.locator('[data-budget-cat="transporte"]').inner_text()
            assert_no_overflow(page, "presupuesto")
            page.screenshot(path=str(ARTIFACT_SHOTS / "presupuesto.png"))

            # Savings goal + contribution
            page.locator('[data-budget-sec="metas"]').click()
            page.locator("#btn-add-goal").click()
            page.fill("#gf-name", "Fondo de emergencia")
            page.fill("#gf-target", "1000000")
            page.fill("#gf-saved", "250000")
            page.locator('#goal-form button[type="submit"]').click()
            page.wait_for_selector('[data-contrib-goal]')
            page.locator('[data-contrib-goal]').first.click()
            page.fill("#cf-amount", "150000")
            page.locator('#contrib-form button[type="submit"]').click()
            page.wait_for_timeout(200)
            assert "40%" in page.locator("#app-main").inner_text()
            assert_no_overflow(page, "metas")
            page.screenshot(path=str(ARTIFACT_SHOTS / "metas.png"))

            # Recurring fixed payment due today
            today_day = int(page.evaluate("() => Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Bogota', day: '2-digit' }).format(new Date()))"))
            page.locator('[data-budget-sec="pagos"]').click()
            page.locator("#btn-add-rec").click()
            page.fill("#rf-name", "Internet fibra")
            page.fill("#rf-amount", "85000")
            page.fill("#rf-day", str(today_day))
            page.locator('#recurring-form button[type="submit"]').click()
            page.wait_for_selector('[data-pay-rec]')
            assert "Vence hoy" in page.locator("#app-main").inner_text()
            assert_no_overflow(page, "pagos-fijos")
            clear_toasts()
            page.screenshot(path=str(ARTIFACT_SHOTS / "pagos-fijos.png"))

            # 6. Dashboard inspection, alerts, SVG charts, privacy mode, recurring payment from Dashboard
            print("6. Testing Dashboard charts, alerts, privacy toggle, and paying fixed payment")
            page.locator("#nav-inicio").click()
            page.wait_for_selector("#dash-donut-chart svg")
            page.wait_for_selector("#dash-evolution-chart svg")
            assert page.locator("[data-budget-alert]").count() == 2
            assert page.locator("[data-recurring-alert]").count() == 1
            assert page.locator("#alert-backup-reminder").count() == 1  # >= 5 txs, never backed up!
            assert_no_overflow(page, "inicio-light")
            clear_toasts()
            page.screenshot(path=str(ARTIFACT_SHOTS / "inicio-light.png"))

            # Privacy toggle masks all amounts
            page.locator("#btn-privacy-toggle").click()
            page.wait_for_timeout(150)
            assert "••••" in page.locator("#dash-total-balance").inner_text()
            assert "15.000" not in page.locator("#app-main").inner_text()
            assert "2.000.000" not in page.locator("#app-main").inner_text()
            page.screenshot(path=str(ARTIFACT_SHOTS / "inicio-privacy.png"))
            page.locator("#btn-privacy-toggle").click()
            page.wait_for_timeout(150)

            # Pay recurring from dashboard alert
            page.locator("[data-pay-recurring]").first.click()
            page.wait_for_timeout(300)
            assert page.locator("[data-recurring-alert]").count() == 0

            # 7. Historial search, filter, edit, duplicate, delete + Undo
            print("7. Testing Historial filters, edit, duplicate, delete, and Undo")
            page.locator("#nav-historial").click()
            page.wait_for_selector("#hist-search")
            assert_no_overflow(page, "historial")
            clear_toasts()
            page.screenshot(path=str(ARTIFACT_SHOTS / "historial.png"))

            # Search filter
            page.fill("#hist-search", "bus")
            page.wait_for_timeout(150)
            assert page.locator("#hist-results [data-tx-id]").count() == 1
            page.locator("#hist-clear-search").click()
            page.wait_for_timeout(150)

            # Account filter (Nequi includes transfer destination)
            page.select_option("#hist-account", "nequi")
            page.wait_for_timeout(150)
            nequi_count = page.locator("#hist-results [data-tx-id]").count()
            assert nequi_count >= 2, f"Expected >=2 Nequi rows (including transfer), got {nequi_count}"
            page.locator("#hist-reset-filters").click()
            page.wait_for_timeout(150)

            # Delete with confirm + Undo
            count_before = page.locator("#hist-results [data-tx-id]").count()
            page.locator("#hist-results [data-tx-id]").first.click()
            page.wait_for_selector("#tx-action-delete")
            page.locator("#tx-action-delete").click()
            page.wait_for_selector(".dialog-confirm")
            page.locator(".dialog-confirm").click()
            page.wait_for_timeout(200)
            assert page.locator("#hist-results [data-tx-id]").count() == count_before - 1
            # Click Deshacer in toast snackbar
            page.locator(".toast-action").click()
            page.wait_for_timeout(200)
            assert page.locator("#hist-results [data-tx-id]").count() == count_before

            # 8. Ajustes: JSON export, CSV export, Dark mode
            print("8. Testing Ajustes exports and dark theme")
            page.locator("#nav-ajustes").click()
            page.wait_for_selector("#btn-export-json")
            assert_no_overflow(page, "ajustes")

            with page.expect_download() as json_dl_info:
                page.locator("#btn-export-json").click()
            json_dl = json_dl_info.value
            json_path = json_dl.path()
            backup_data = json.loads(Path(json_path).read_text(encoding="utf-8"))
            assert backup_data["app"] == "Mis Finanzas"
            assert len(backup_data["transactions"]) == count_before

            with page.expect_download() as csv_dl_info:
                page.locator("#btn-export-csv").click()
            csv_dl = csv_dl_info.value
            csv_bytes = Path(csv_dl.path()).read_bytes()
            assert csv_bytes.startswith(b"\xef\xbb\xbfFecha,Tipo,Monto_COP"), "CSV missing UTF-8 BOM or header"

            # Verify backup timestamp updated (status badge now "Al día")
            assert "Al día" in page.locator("#app-main").inner_text()

            # Switch to dark mode
            page.locator('[data-set-theme="dark"]').click()
            page.wait_for_timeout(200)
            assert page.evaluate("() => document.documentElement.getAttribute('data-theme')") == "dark"
            clear_toasts()
            page.screenshot(path=str(ARTIFACT_SHOTS / "ajustes.png"))

            page.locator("#nav-inicio").click()
            page.wait_for_timeout(250)
            clear_toasts()
            page.screenshot(path=str(ARTIFACT_SHOTS / "inicio-dark.png"))

            # 9. Offline Service Worker reload verification
            print("9. Testing offline reload via Service Worker")
            main.offline_phase = True
            context.set_offline(True)
            page.reload(wait_until="domcontentloaded")
            page.wait_for_selector("#dash-total-balance", timeout=8000)
            offline_balance = page.locator("#dash-total-balance").inner_text()
            assert offline_balance != "$0", f"Offline reload lost IndexedDB data: {offline_balance}"
            print(f"   Offline reload succeeded, balance retained: {offline_balance}")
            context.set_offline(False)

            browser.close()
    finally:
        server.shutdown()

    assert not console_errors, f"Console errors found: {console_errors}"
    assert not page_errors, f"Page errors found: {page_errors}"
    assert not external_requests, f"External requests leaked: {external_requests}"
    assert not failed_requests, f"Failed requests found: {failed_requests}"
    print("\nALL iPHONE E2E CHECKS PASSED (0 console errors, 0 external requests, 0 overflow, offline SW OK)")


if __name__ == "__main__":
    main()
