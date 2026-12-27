"""
End-to-end verification of "Mis Finanzas" in Chromium with iPhone 14/15 viewport
(390x844, DPR 3, touch, America/Bogota, es-CO) served under a GitHub Pages subpath
(/mi-control-financiero/) to guarantee relative path, offline Service Worker,
voice fixes, account/category CRUD, storage persistence, and live SW update banner.

Usage:
    python3 tests/e2e_iphone.py
"""
from __future__ import annotations

import http.server
import json
import mimetypes
import os
import socketserver
import threading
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

SW_OVERRIDE = {"version": None}


class SubpathHandler(http.server.SimpleHTTPRequestHandler):
    def do_GET(self):
        clean = self.path.split("?", 1)[0].split("#", 1)[0]
        if SW_OVERRIDE["version"] and clean.endswith("/sw.js"):
            raw = (REPO_ROOT / "sw.js").read_text(encoding="utf-8")
            bumped = raw.replace("const CACHE_VERSION = 'v2';", f"const CACHE_VERSION = '{SW_OVERRIDE['version']}';")
            data = bumped.encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/javascript; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
            return
        super().do_GET()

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
    SW_OVERRIDE["version"] = None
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
                if not getattr(main, "offline_phase", False):
                    failed_requests.append(f"{req.url}: {req.failure}")

            page.on("console", on_console)
            page.on("pageerror", on_page_error)
            page.on("request", on_request)
            page.on("requestfailed", on_request_failed)

            def clear_toasts():
                page.evaluate("() => { const tc = document.getElementById('toast-container'); if (tc) tc.innerHTML = ''; }")

            print(f"1. Loading app at {base_url}")
            page.goto(base_url, wait_until="networkidle")
            page.wait_for_selector("#dash-total-balance")
            assert page.locator("#dash-total-balance").inner_text() == "$0"
            assert page.locator("#header-offline-badge").is_hidden(), "Offline badge should be hidden while online!"
            assert page.locator("#sw-update-banner").is_hidden(), "SW update banner should be hidden initially!"
            assert "Daviplata" in page.locator(".accounts-strip").inner_text(), "Daviplata must appear in Dashboard out-of-the-box"
            assert page.locator(".account-pill").count() == 4
            assert_no_overflow(page, "inicio-4accounts")
            page.screenshot(path=str(ARTIFACT_SHOTS / "inicio-4accounts.png"))

            # Wait for Service Worker registration and activation
            page.wait_for_function("() => navigator.serviceWorker && navigator.serviceWorker.ready", timeout=8000)
            sw_state = page.evaluate("""async () => {
                const reg = await navigator.serviceWorker.ready;
                return Boolean(reg.active);
            }""")
            assert sw_state, "Service worker did not become active"
            page.reload(wait_until="networkidle")
            page.wait_for_selector("#dash-total-balance")
            controlled = page.evaluate("() => Boolean(navigator.serviceWorker.controller)")
            assert controlled, "Service worker should control reloaded page"
            print(f"   SW active={sw_state}, controlled={controlled}")

            # 2. Manual expense in <= 3 taps + double-save protection + Daviplata available
            print("2. Testing <= 3-tap manual expense and double-save protection")
            page.locator("#nav-add").click()  # Tap 1
            page.wait_for_selector("#qa-manual-form")
            assert "Daviplata" in page.locator("#qa-account").inner_text()
            assert_no_overflow(page, "quick-add-manual")
            page.locator('[data-quick-amt="15000"]').click()  # Tap 2
            page.screenshot(path=str(ARTIFACT_SHOTS / "quick-add.png"))
            page.locator("#qa-save-btn").dblclick()  # Tap 3 (double click)
            page.wait_for_selector("#quick-add-sheet", state="detached", timeout=4000)
            page.wait_for_timeout(200)
            assert page.locator("#dash-month-expense").inner_text() == "$15.000"
            assert page.locator("#dash-total-balance").inner_text() == "-$15.000"

            # 3. Voice fixes: "mil doscientos en bus", "mil quinientos en empanada", unknown account PayPal + 1-tap Crear cuenta
            print("3. Testing voice fallback, mil quinientos/doscientos, empanada, unknown account warning, and learning")
            page.locator("#dash-voice-btn").click()
            page.wait_for_selector("#voice-fallback-banner")
            is_focused = page.evaluate("() => document.activeElement?.id === 'voice-text-input'")
            assert is_focused, "Fallback textarea should auto-focus when SpeechRecognition is unavailable"

            page.fill("#voice-text-input", "mil doscientos en bus y mil quinientos en empanada")
            page.locator("#voice-parse-btn").click()
            page.wait_for_selector("#voice-preview-list .preview-card")
            assert page.locator("#voice-preview-list .preview-card").count() == 2
            amt0 = page.locator('[data-draft-field="amount"][data-idx="0"]').input_value()
            amt1 = page.locator('[data-draft-field="amount"][data-idx="1"]').input_value()
            cat0 = page.locator('[data-draft-field="categoryId"][data-idx="0"]').input_value()
            cat1 = page.locator('[data-draft-field="categoryId"][data-idx="1"]').input_value()
            assert amt0 == "1.200" and cat0 == "transporte", f"Unexpected bus parse: amt={amt0}, cat={cat0}"
            assert amt1 == "1.500" and cat1 == "alimentacion", f"Unexpected empanada parse: amt={amt1}, cat={cat1}"
            page.locator("#voice-confirm-save-btn").click()
            page.wait_for_selector("#quick-add-sheet", state="detached", timeout=4000)

            # Unknown account warning + 1-tap Crear cuenta
            page.locator("#dash-voice-btn").click()
            page.wait_for_selector("#voice-text-input")
            page.fill("#voice-text-input", "gasté 12 mil en arepa con PayPal")
            page.locator("#voice-parse-btn").click()
            page.wait_for_selector('[data-account-warning="0"]')
            assert "PayPal" in page.locator('[data-account-warning="0"]').inner_text()
            assert_no_overflow(page, "voice-unknown-account")
            page.screenshot(path=str(ARTIFACT_SHOTS / "voice-unknown-account.png"))
            page.locator('[data-create-unknown-account="0"]').click()
            page.wait_for_selector('[data-account-warning="0"]', state="detached", timeout=4000)
            # PayPal is now created and selected! Save it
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

            # Category learning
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
            assert page.locator('#voice-preview-list [data-draft-field="categoryId"]').input_value() == "alimentacion"
            assert "Aprendido" in page.locator("#voice-preview-list").inner_text()
            page.locator(".sheet-close-btn").click()
            page.wait_for_selector("#quick-add-sheet", state="detached", timeout=4000)

            # 4. Transfer invariance check
            print("4. Testing transfer invariance")
            total_before = page.locator("#dash-total-balance").inner_text()
            page.locator("#nav-add").click()
            page.locator('[data-type-pick="transfer"]').click()
            page.fill("#qa-amount", "100000")
            page.select_option("#qa-account", "efectivo")
            page.select_option("#qa-to-account", "daviplata")
            page.locator("#qa-save-btn").click()
            page.wait_for_selector("#quick-add-sheet", state="detached", timeout=4000)
            assert page.locator("#dash-total-balance").inner_text() == total_before

            # 5. Account & category CRUD in Ajustes + Storage Persistence check
            print("5. Testing create/rename/hide accounts & categories and storage persistence status")
            page.locator("#nav-ajustes").click()
            page.wait_for_selector("#settings-storage-persistence")
            persist_badge = page.locator("#storage-persist-badge").inner_text()
            assert persist_badge in ("Protegido", "Estándar", "No soportado"), f"Unexpected persistence badge: {persist_badge}"
            print(f"   Storage persistence badge: {persist_badge}")

            # Create custom account "Ahorros", rename it to "Alcancia", then hide PayPal
            page.locator("#btn-add-account").click()
            page.fill("#af-name", "Ahorros")
            page.locator("#af-save-btn").click()
            page.wait_for_selector("#account-sheet", state="detached", timeout=4000)
            assert "Ahorros" in page.locator("#settings-accounts-list").inner_text()

            page.locator("#settings-accounts-list button", has_text="Ahorros").click()
            page.fill("#af-name", "Alcancia")
            page.locator("#af-save-btn").click()
            page.wait_for_selector("#account-sheet", state="detached", timeout=4000)
            assert "Alcancia" in page.locator("#settings-accounts-list").inner_text()

            page.locator("#settings-accounts-list button", has_text="PayPal").click()
            page.locator("#af-toggle-hidden").click()
            page.wait_for_selector("#account-sheet", state="detached", timeout=4000)
            assert "Oculta" in page.locator("#settings-accounts-list button", has_text="PayPal").inner_text()

            # Create custom category "Mascotas", rename to "Perros", hide it
            page.locator("#btn-add-category").click()
            page.fill("#cf-name", "Mascotas")
            page.locator("#cf-save-btn").click()
            page.wait_for_selector("#category-sheet", state="detached", timeout=4000)
            assert "Mascotas" in page.locator("#settings-categories-list").inner_text()

            page.locator("#settings-categories-list button", has_text="Mascotas").click()
            page.fill("#cf-name", "Perros")
            page.locator("#cf-save-btn").click()
            page.wait_for_selector("#category-sheet", state="detached", timeout=4000)
            assert "Perros" in page.locator("#settings-categories-list").inner_text()

            page.locator("#settings-categories-list button", has_text="Perros").click()
            page.locator("#cf-toggle-hidden").click()
            page.wait_for_selector("#category-sheet", state="detached", timeout=4000)
            assert "Oculta" in page.locator("#settings-categories-list button", has_text="Perros").inner_text()

            assert_no_overflow(page, "ajustes-manage")
            clear_toasts()
            page.screenshot(path=str(ARTIFACT_SHOTS / "ajustes-manage.png"))

            # Verify hidden PayPal is NOT shown on Dashboard pills, while total balance still includes it!
            page.locator("#nav-inicio").click()
            page.wait_for_selector(".accounts-strip")
            strip_text = page.locator(".accounts-strip").inner_text()
            assert "PayPal" not in strip_text, "Hidden account PayPal should not appear in Dashboard pills"
            assert "Alcancia" in strip_text, "Renamed account Alcancia should appear in Dashboard pills"
            assert page.locator("#dash-total-balance").inner_text() == total_before

            # 6. Budgets (80% / 100%), Goals, Fixed Payments
            print("6. Testing budgets, savings goals, and fixed payments")
            page.locator("#nav-presupuesto").click()
            page.wait_for_selector("#btn-add-budget")
            # Alimentación spending = 15000 + 1500 + 12000 + 25000 = 53500 -> limit 50000 => superado
            page.locator("#btn-add-budget").click()
            page.select_option("#bf-cat", "alimentacion")
            page.fill("#bf-limit", "50000")
            page.locator('#budget-form button[type="submit"]').click()
            page.wait_for_selector('[data-budget-cat="alimentacion"]')
            assert "superado" in page.locator('[data-budget-cat="alimentacion"]').inner_text().lower()

            # Transporte spending = 1200 -> limit 1500 => 80% warning!
            page.locator("#btn-add-budget").click()
            page.select_option("#bf-cat", "transporte")
            page.fill("#bf-limit", "1500")
            page.locator('#budget-form button[type="submit"]').click()
            page.wait_for_selector('[data-budget-cat="transporte"]')
            assert "80%" in page.locator('[data-budget-cat="transporte"]').inner_text()

            # Goal + contribution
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

            # 7. Dashboard charts, privacy, paying recurring
            print("7. Testing Dashboard charts, alerts, and privacy toggle")
            page.locator("#nav-inicio").click()
            page.wait_for_selector("#dash-donut-chart svg")
            page.wait_for_selector("#dash-evolution-chart svg")
            assert page.locator("[data-budget-alert]").count() == 2
            assert page.locator("[data-recurring-alert]").count() == 1
            assert page.locator("#alert-backup-reminder").count() == 1
            clear_toasts()
            page.screenshot(path=str(ARTIFACT_SHOTS / "inicio-light.png"))

            page.locator("#btn-privacy-toggle").click()
            page.wait_for_timeout(150)
            assert "••••" in page.locator("#dash-total-balance").inner_text()
            assert "2.000.000" not in page.locator("#app-main").inner_text()
            page.locator("#btn-privacy-toggle").click()
            page.wait_for_timeout(150)

            page.locator("[data-pay-recurring]").first.click()
            page.wait_for_timeout(300)
            assert page.locator("[data-recurring-alert]").count() == 0

            # 8. Historial filters, delete + Undo
            print("8. Testing Historial filters, delete, and Undo")
            page.locator("#nav-historial").click()
            page.wait_for_selector("#hist-search")
            page.fill("#hist-search", "bus")
            page.wait_for_timeout(150)
            assert page.locator("#hist-results [data-tx-id]").count() == 1
            page.locator("#hist-clear-search").click()
            page.wait_for_timeout(150)

            count_before = page.locator("#hist-results [data-tx-id]").count()
            page.locator("#hist-results [data-tx-id]").first.click()
            page.wait_for_selector("#tx-action-delete")
            page.locator("#tx-action-delete").click()
            page.wait_for_selector(".dialog-confirm")
            page.locator(".dialog-confirm").click()
            page.wait_for_timeout(200)
            assert page.locator("#hist-results [data-tx-id]").count() == count_before - 1
            page.locator(".toast-action").click()
            page.wait_for_timeout(200)
            assert page.locator("#hist-results [data-tx-id]").count() == count_before

            # 9. Ajustes JSON/CSV export + dark theme
            print("9. Testing Ajustes exports and dark theme")
            page.locator("#nav-ajustes").click()
            page.wait_for_selector("#btn-export-json")
            with page.expect_download() as json_dl_info:
                page.locator("#btn-export-json").click()
            backup_data = json.loads(Path(json_dl_info.value.path()).read_text(encoding="utf-8"))
            assert backup_data["app"] == "Mis Finanzas"
            assert len(backup_data["transactions"]) == count_before
            assert any(a["name"] == "Alcancia" for a in backup_data["accounts"])
            assert any(a["name"] == "PayPal" and a["hidden"] for a in backup_data["accounts"])

            with page.expect_download() as csv_dl_info:
                page.locator("#btn-export-csv").click()
            assert Path(csv_dl_info.value.path()).read_bytes().startswith(b"\xef\xbb\xbfFecha,Tipo,Monto_COP")

            # 10. Live Service Worker update banner ("Actualizar") without losing IndexedDB data
            print("10. Testing live Service Worker update banner (Actualizar) preserving IndexedDB data")
            page.locator("#nav-inicio").click()
            page.wait_for_selector("#dash-total-balance")
            balance_before_update = page.locator("#dash-total-balance").inner_text()
            SW_OVERRIDE["version"] = "v99-test"
            page.evaluate("""async () => {
                const reg = await navigator.serviceWorker.getRegistration('./');
                if (reg) await reg.update();
            }""")
            page.wait_for_selector("#sw-update-banner:not([hidden])", timeout=10000)
            assert "Actualizar" in page.locator("#sw-update-banner").inner_text()
            clear_toasts()
            page.screenshot(path=str(ARTIFACT_SHOTS / "sw-update-banner.png"))

            with page.expect_navigation(wait_until="domcontentloaded", timeout=10000):
                page.locator("#btn-sw-update").click()
            page.wait_for_selector("#dash-total-balance", timeout=8000)
            balance_after_update = page.locator("#dash-total-balance").inner_text()
            assert balance_after_update == balance_before_update, (
                f"SW update lost IndexedDB data: {balance_before_update} -> {balance_after_update}"
            )
            print(f"    SW updated cleanly, balance preserved: {balance_after_update}")

            # 11. Offline Service Worker reload verification
            print("11. Testing offline reload via Service Worker")
            main.offline_phase = True
            context.set_offline(True)
            page.reload(wait_until="domcontentloaded")
            page.wait_for_selector("#dash-total-balance", timeout=8000)
            offline_balance = page.locator("#dash-total-balance").inner_text()
            assert offline_balance == balance_before_update, f"Offline reload lost data: {offline_balance}"
            print(f"    Offline reload succeeded, balance retained: {offline_balance}")
            context.set_offline(False)

            browser.close()
    finally:
        SW_OVERRIDE["version"] = None
        server.shutdown()

    assert not console_errors, f"Console errors found: {console_errors}"
    assert not page_errors, f"Page errors found: {page_errors}"
    assert not external_requests, f"External requests leaked: {external_requests}"
    assert not failed_requests, f"Failed requests found: {failed_requests}"
    print("\nALL iPHONE E2E CHECKS PASSED (0 console errors, 0 external requests, 0 overflow, SW update & offline OK)")


if __name__ == "__main__":
    main()
