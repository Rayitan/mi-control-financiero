"""
End-to-end verification of "Mis Finanzas" v1.2.0 in Chromium with iPhone 14/15 viewport
(390x844, DPR 3, touch, America/Bogota, es-CO) served under a GitHub Pages subpath
(/mi-control-financiero/).

Verifies:
0. Real IndexedDB v1 -> v2 zero-data-loss migration (preserving legacy transactions,
   Daviplata, budgets, goals, learned rules, renaming "Banco" -> "Bancolombia (ahorros)",
   and adding Nu cuenta + Tarjeta de crédito Bancolombia + Tarjeta Nu).
1. All 6 default accounts (4 liquid pills + 2 credit cards in "Deuda en tarjetas").
2. Credit card accounting: purchases raise debt & monthly expense without touching available cash;
   bill payment transfer lowers cash & debt without duplicating expenses.
3. Voice & phrase parser clarifications with buttons: missing account (never assumes Efectivo),
   ambiguous card, and missing amount quick buttons.
4. Dashboard filters (Cuentas / Tarjetas / specific account / category) updating both charts.
5. Account & category CRUD (including creating a custom credit card) & storage persistence badge.
6. Live Service Worker update (v3 -> v99-test) preserving available cash + card debt, and offline reload.

Usage:
    python3 tests/e2e_iphone.py
"""
from __future__ import annotations

import http.server
import json
import mimetypes
import os
import re
import socketserver
import threading
from pathlib import Path

from playwright.sync_api import sync_playwright

REPO_ROOT = Path(__file__).resolve().parent.parent
SUBPATH = "/mi-control-financiero"
ARTIFACT_SHOTS = Path(
    os.environ.get("MIS_FINANZAS_SHOTS_DIR", "/tmp/mis-finanzas-e2e-shots")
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
            bumped = re.sub(
                r"const CACHE_VERSION = '[^']+';",
                f"const CACHE_VERSION = '{SW_OVERRIDE['version']}';",
                raw,
                count=1,
            )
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


def run_v1_to_v2_migration_test(browser, base_url: str, port: int):
    print("0. Testing real IndexedDB v1 -> v2 zero-data-loss migration")
    context = browser.new_context(
        viewport={"width": 390, "height": 844},
        device_scale_factor=3,
        is_mobile=True,
        has_touch=True,
        timezone_id="America/Bogota",
        locale="es-CO",
    )
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)

    # First load blank static origin path so we can seed a real v1 IndexedDB BEFORE app boots
    page.goto(f"http://127.0.0.1:{port}{SUBPATH}/manifest.webmanifest", wait_until="domcontentloaded")
    page.evaluate("""async () => {
        await new Promise((resolve, reject) => {
            const del = indexedDB.deleteDatabase('mis_finanzas_db');
            del.onsuccess = del.onerror = del.onblocked = () => resolve();
        });
        await new Promise((resolve, reject) => {
            const req = indexedDB.open('mis_finanzas_db', 1);
            req.onupgradeneeded = (e) => {
                const db = e.target.result;
                const txStore = db.createObjectStore('transactions', { keyPath: 'id' });
                txStore.createIndex('date', 'date', { unique: false });
                txStore.createIndex('type', 'type', { unique: false });
                txStore.createIndex('categoryId', 'categoryId', { unique: false });
                txStore.createIndex('accountId', 'accountId', { unique: false });
                db.createObjectStore('accounts', { keyPath: 'id' });
                db.createObjectStore('categories', { keyPath: 'id' });
                db.createObjectStore('budgets', { keyPath: 'categoryId' });
                db.createObjectStore('goals', { keyPath: 'id' });
                db.createObjectStore('recurring', { keyPath: 'id' });
                db.createObjectStore('learnedRules', { keyPath: 'id' });
                db.createObjectStore('settings', { keyPath: 'id' });
            };
            req.onsuccess = () => {
                const db = req.result;
                const tx = db.transaction(['accounts', 'categories', 'transactions', 'budgets', 'goals', 'learnedRules', 'settings'], 'readwrite');
                tx.objectStore('accounts').put({ id: 'efectivo', name: 'Efectivo', color: '#0F8A5F', icon: 'wallet', initialBalance: 50000, order: 1, hidden: false });
                tx.objectStore('accounts').put({ id: 'nequi', name: 'Nequi', color: '#C02673', icon: 'smartphone', initialBalance: 200000, order: 2, hidden: false });
                tx.objectStore('accounts').put({ id: 'daviplata', name: 'Daviplata', color: '#DC2626', icon: 'smartphone', initialBalance: 75000, order: 2.5, hidden: false });
                tx.objectStore('accounts').put({ id: 'banco', name: 'Banco', color: '#2563EB', icon: 'landmark', initialBalance: 1000000, order: 4, hidden: false });
                tx.objectStore('categories').put({ id: 'alimentacion', name: 'Alimentación', type: 'expense', color: '#E15A34', icon: 'utensils', order: 1, hidden: false });
                tx.objectStore('categories').put({ id: 'salario', name: 'Salario', type: 'income', color: '#0D7C5F', icon: 'briefcase', order: 1, hidden: false });
                tx.objectStore('transactions').put({ id: 'legacy_tx_1', type: 'income', amount: 300000, accountId: 'banco', categoryId: 'salario', date: '2026-12-20', note: 'Pago viejo', createdAt: '2026-12-20T10:00:00-05:00' });
                tx.objectStore('transactions').put({ id: 'legacy_tx_2', type: 'expense', amount: 25000, accountId: 'nequi', categoryId: 'alimentacion', date: '2026-12-21', note: 'Corrientazo viejo', createdAt: '2026-12-21T12:00:00-05:00' });
                tx.objectStore('budgets').put({ categoryId: 'alimentacion', monthlyLimit: 400000 });
                tx.objectStore('goals').put({ id: 'legacy_goal', name: 'Viaje viejo', targetAmount: 1000000, savedAmount: 150000 });
                tx.objectStore('learnedRules').put({ id: 'expense:tiendita', keyword: 'tiendita', categoryId: 'alimentacion', type: 'expense', hits: 2, updatedAt: '2026-12-20T10:00:00-05:00' });
                tx.objectStore('settings').put({ id: 'app_settings', theme: 'light', privacyMode: false, defaultAccountId: 'nequi', daviplataMigrated: true });
                tx.oncomplete = () => { db.close(); resolve(); };
                tx.onerror = () => reject(tx.error);
            };
            req.onerror = () => reject(req.error);
        });
    }""")

    # Now open app and let v1 -> v2 migration run automatically
    page.goto(base_url, wait_until="networkidle")
    page.wait_for_selector("#dash-total-balance")

    # Legacy balance = 50000 + 200000 + 75000 + 1000000 + 300000 - 25000 = 1,600,000
    assert page.locator("#dash-total-balance").inner_text() == "$1.600.000", (
        f"Legacy balance mismatch: {page.locator('#dash-total-balance').inner_text()}"
    )
    strip_text = page.locator(".accounts-strip").inner_text()
    assert "Daviplata" in strip_text, "Daviplata must be preserved after migration"
    assert "Bancolombia (ahorros)" in strip_text, "Legacy Banco must be renamed to Bancolombia (ahorros)"
    assert "Nu cuenta" in strip_text, "Nu cuenta must be added by migration"

    cards_text = page.locator("#dash-credit-cards").inner_text()
    assert "Tarjeta de crédito Bancolombia" in cards_text
    assert "Tarjeta Nu" in cards_text

    # Verify IndexedDB version and preserved stores
    db_check = page.evaluate("""async () => {
        const db = await new Promise((resolve, reject) => {
            const req = indexedDB.open('mis_finanzas_db');
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
        });
        const tx = db.transaction(['transactions', 'accounts', 'budgets', 'goals', 'learnedRules', 'settings'], 'readonly');
        const getAll = (s) => new Promise((res) => { const r = tx.objectStore(s).getAll(); r.onsuccess = () => res(r.result); });
        const out = {
            version: db.version,
            hasToAccountIdx: tx.objectStore('transactions').indexNames.contains('toAccountId'),
            txCount: (await getAll('transactions')).length,
            accounts: await getAll('accounts'),
            budgetsCount: (await getAll('budgets')).length,
            goalsCount: (await getAll('goals')).length,
            rulesCount: (await getAll('learnedRules')).length,
            settings: (await getAll('settings'))[0],
        };
        db.close();
        return out;
    }""")
    assert db_check["version"] == 3, f"Expected DB version 3, got {db_check['version']}"
    assert db_check["hasToAccountIdx"], "Missing toAccountId index on transactions"
    assert db_check["txCount"] == 2
    assert db_check["budgetsCount"] == 1
    assert db_check["goalsCount"] == 1
    assert db_check["rulesCount"] == 1
    assert db_check["settings"]["schemaMigratedVersion"] == 3
    assert db_check["settings"]["pinEnabled"] is False
    assert len(db_check["accounts"]) == 7  # 4 legacy (incl Daviplata) + 3 new (Nu cuenta, TC Bancolombia, TC Nu)
    assert not errors, f"Migration errors: {errors}"
    print("   Migration v1 -> v3 PASSED (7 accounts preserved/added, $1.600.000 intact, 0 errors)")
    context.close()



def run_v2_to_v3_migration_test(browser, base_url: str, port: int):
    print("0b. Testing real IndexedDB v2 -> v3 zero-data-loss migration")
    context = browser.new_context(
        viewport={"width": 390, "height": 844},
        device_scale_factor=2,
        is_mobile=True,
        has_touch=True,
        timezone_id="America/Bogota",
        locale="es-CO",
    )
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)

    page.goto(f"http://127.0.0.1:{port}{SUBPATH}/manifest.webmanifest", wait_until="domcontentloaded")
    page.evaluate("""async () => {
        await new Promise((resolve) => {
            const del = indexedDB.deleteDatabase('mis_finanzas_db');
            del.onsuccess = del.onerror = del.onblocked = () => resolve();
        });
        await new Promise((resolve, reject) => {
            const req = indexedDB.open('mis_finanzas_db', 2);
            req.onupgradeneeded = (e) => {
                const db = e.target.result;
                const txStore = db.createObjectStore('transactions', { keyPath: 'id' });
                txStore.createIndex('date', 'date', { unique: false });
                txStore.createIndex('type', 'type', { unique: false });
                txStore.createIndex('categoryId', 'categoryId', { unique: false });
                txStore.createIndex('accountId', 'accountId', { unique: false });
                txStore.createIndex('toAccountId', 'toAccountId', { unique: false });
                db.createObjectStore('accounts', { keyPath: 'id' });
                db.createObjectStore('categories', { keyPath: 'id' });
                db.createObjectStore('budgets', { keyPath: 'categoryId' });
                db.createObjectStore('goals', { keyPath: 'id' });
                db.createObjectStore('recurring', { keyPath: 'id' });
                db.createObjectStore('learnedRules', { keyPath: 'id' });
                db.createObjectStore('settings', { keyPath: 'id' });
            };
            req.onsuccess = () => {
                const db = req.result;
                const tx = db.transaction(['accounts', 'categories', 'recurring', 'settings'], 'readwrite');
                tx.objectStore('accounts').put({ id: 'nequi', name: 'Nequi', kind: 'asset', color: '#C02673', icon: 'smartphone', initialBalance: 300000, order: 1, hidden: false });
                tx.objectStore('accounts').put({ id: 'tc_nu', name: 'Tarjeta Nu', kind: 'credit', color: '#820AD1', icon: 'credit-card', initialBalance: -80000, order: 2, hidden: false });
                tx.objectStore('categories').put({ id: 'servicios', name: 'Servicios', type: 'expense', color: '#0284C7', icon: 'zap', order: 1, hidden: false });
                tx.objectStore('recurring').put({ id: 'rec_net', name: 'Internet', amount: 90000, frequency: 'mensual', dueDay: 28, notifyDaysBefore: 5, categoryId: 'servicios', accountId: 'nequi', active: true, paidPeriods: [] });
                tx.objectStore('settings').put({ id: 'app_settings', theme: 'system', privacyMode: false, defaultAccountId: 'nequi', schemaMigratedVersion: 2 });
                tx.oncomplete = () => { db.close(); resolve(); };
                tx.onerror = () => reject(tx.error);
            };
            req.onerror = () => reject(req.error);
        });
    }""")

    page.goto(base_url, wait_until="networkidle")
    page.wait_for_selector("#dash-total-balance")
    assert page.locator("#dash-total-balance").inner_text() == "$300.000"
    assert page.locator("#dash-total-credit-debt").inner_text() == "$80.000"
    assert page.locator("#dash-net-worth").inner_text() == "Patrimonio neto: $220.000"

    db_check = page.evaluate("""async () => {
        const db = await new Promise((resolve, reject) => {
            const req = indexedDB.open('mis_finanzas_db');
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
        });
        const tx = db.transaction(['accounts', 'recurring', 'settings'], 'readonly');
        const getAll = (s) => new Promise((res) => { const r = tx.objectStore(s).getAll(); r.onsuccess = () => res(r.result); });
        const out = {
            version: db.version,
            accounts: await getAll('accounts'),
            recurring: await getAll('recurring'),
            settings: (await getAll('settings'))[0],
        };
        db.close();
        return out;
    }""")
    assert db_check["version"] == 3
    assert db_check["settings"]["schemaMigratedVersion"] == 3
    assert db_check["settings"]["pinEnabled"] is False
    tc = next(a for a in db_check["accounts"] if a["id"] == "tc_nu")
    assert "creditLimit" in tc and tc["creditLimit"] is None
    rec = next(r for r in db_check["recurring"] if r["id"] == "rec_net")
    assert rec["kind"] == "expense"
    assert not errors, f"v2->v3 errors: {errors}"
    print("   Migration v2 -> v3 PASSED (credit metadata & recurring kind normalized, 0 errors)")
    context.close()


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

            # Step 0: Migration tests in isolated contexts
            run_v1_to_v2_migration_test(browser, base_url, port)
            run_v2_to_v3_migration_test(browser, base_url, port)

            # Main fresh iPhone context
            context = browser.new_context(
                viewport={"width": 390, "height": 844},
                device_scale_factor=3,
                is_mobile=True,
                has_touch=True,
                timezone_id="America/Bogota",
                locale="es-CO",
                accept_downloads=True,
            )
            context.add_init_script("delete window.SpeechRecognition; delete window.webkitSpeechRecognition;")
            page = context.new_page()

            page.on("console", lambda m: console_errors.append(m.text) if m.type == "error" else None)
            page.on("pageerror", lambda e: page_errors.append(str(e)))
            page.on("request", lambda r: external_requests.append(r.url) if r.url.startswith("http") and not r.url.startswith(f"http://127.0.0.1:{port}") else None)
            page.on("requestfailed", lambda r: failed_requests.append(f"{r.url}: {r.failure}") if not getattr(main, "offline_phase", False) else None)

            def clear_toasts():
                page.evaluate("() => { const tc = document.getElementById('toast-container'); if (tc) tc.innerHTML = ''; }")

            print(f"1. Loading fresh v1.2 app at {base_url}")
            page.goto(base_url, wait_until="networkidle")
            page.wait_for_selector("#dash-total-balance")
            assert page.locator("#dash-total-balance").inner_text() == "$0"
            assert page.locator("#header-offline-badge").is_hidden()
            assert page.locator("#sw-update-banner").is_hidden()
            assert page.locator(".account-pill").count() == 4
            assert page.locator("[data-credit-card-row]").count() == 2
            strip_text = page.locator(".accounts-strip").inner_text()
            for expected in ("Efectivo", "Nequi", "Bancolombia (ahorros)", "Nu cuenta"):
                assert expected in strip_text, f"Missing asset account {expected}"
            cards_text = page.locator("#dash-credit-cards").inner_text()
            assert "Tarjeta de crédito Bancolombia" in cards_text
            assert "Tarjeta Nu" in cards_text
            assert_no_overflow(page, "inicio-fresh-v12")

            page.wait_for_function("() => navigator.serviceWorker && navigator.serviceWorker.ready", timeout=8000)
            page.reload(wait_until="networkidle")
            page.wait_for_selector("#dash-total-balance")
            assert page.evaluate("() => Boolean(navigator.serviceWorker.controller)"), "SW should control reloaded page"

            # 2. Voice: Income to Bancolombia + Transfer to Nequi + Credit card purchases & card payment
            print("2. Testing user voice examples & credit card accounting")
            page.locator("#dash-voice-btn").click()
            page.wait_for_selector("#voice-fallback-banner")
            page.fill("#voice-text-input", "me transfirieron 500 mil a Bancolombia")
            page.locator("#voice-parse-btn").click()
            page.wait_for_selector("#voice-preview-list .preview-card")
            page.locator("#voice-confirm-save-btn").click()
            page.wait_for_selector("#quick-add-sheet", state="detached", timeout=4000)
            assert page.locator("#dash-total-balance").inner_text() == "$500.000"

            # Fund Nequi with 300k from Bancolombia (transfer)
            page.locator("#dash-voice-btn").click()
            page.fill("#voice-text-input", "transferí 300 mil de Bancolombia a Nequi")
            page.locator("#voice-parse-btn").click()
            page.wait_for_selector("#voice-confirm-save-btn")
            page.locator("#voice-confirm-save-btn").click()
            page.wait_for_selector("#quick-add-sheet", state="detached", timeout=4000)
            assert page.locator("#dash-total-balance").inner_text() == "$500.000"

            # Credit card purchase on TC Bancolombia: "compré mercado por 120 mil con la tarjeta Bancolombia"
            page.locator("#dash-voice-btn").click()
            page.fill("#voice-text-input", "compré mercado por 120 mil con la tarjeta Bancolombia")
            page.locator("#voice-parse-btn").click()
            page.wait_for_selector("#voice-confirm-save-btn")
            assert page.locator('[data-draft-field="accountId"][data-idx="0"]').input_value() == "tc_bancolombia"
            assert page.locator('[data-draft-field="amount"][data-idx="0"]').input_value() == "120.000"
            page.locator("#voice-confirm-save-btn").click()
            page.wait_for_selector("#quick-add-sheet", state="detached", timeout=4000)
            # Available balance stays $500.000! Card debt becomes $120.000! Monthly expense becomes $120.000!
            assert page.locator("#dash-total-balance").inner_text() == "$500.000"
            assert page.locator("#dash-total-credit-debt").inner_text() == "$120.000"
            assert page.locator("#dash-month-expense").inner_text() == "$120.000"

            # Credit card purchase on TC Nu: "pagué 30 mil con la Nu"
            page.locator("#dash-voice-btn").click()
            page.fill("#voice-text-input", "pagué 30 mil con la Nu")
            page.locator("#voice-parse-btn").click()
            page.wait_for_selector("#voice-confirm-save-btn")
            assert page.locator('[data-draft-field="accountId"][data-idx="0"]').input_value() == "tc_nu"
            page.locator("#voice-confirm-save-btn").click()
            page.wait_for_selector("#quick-add-sheet", state="detached", timeout=4000)
            assert page.locator("#dash-total-balance").inner_text() == "$500.000"
            assert page.locator("#dash-total-credit-debt").inner_text() == "$150.000"
            assert page.locator("#dash-month-expense").inner_text() == "$150.000"

            # Pay TC Nu with 200 mil from Nequi: wait, first add 200k purchase on TC Nu so debt is 230k, then pay 200k!
            page.locator("#dash-voice-btn").click()
            page.fill("#voice-text-input", "compré tenis por 200 mil con la tarjeta Nu")
            page.locator("#voice-parse-btn").click()
            page.wait_for_selector("#voice-confirm-save-btn")
            page.locator("#voice-confirm-save-btn").click()
            page.wait_for_selector("#quick-add-sheet", state="detached", timeout=4000)
            assert page.locator("#dash-total-credit-debt").inner_text() == "$350.000"
            assert page.locator("#dash-month-expense").inner_text() == "$350.000"

            # Now pay TC Nu: "pagué la tarjeta Nu con 200 mil desde Nequi"
            page.locator("#dash-voice-btn").click()
            page.fill("#voice-text-input", "pagué la tarjeta Nu con 200 mil desde Nequi")
            page.locator("#voice-parse-btn").click()
            page.wait_for_selector("#voice-confirm-save-btn")
            assert page.locator('[data-draft-field="type"][data-idx="0"]').input_value() == "transfer"
            assert page.locator('[data-draft-field="accountId"][data-idx="0"]').input_value() == "nequi"
            assert page.locator('[data-draft-field="toAccountId"][data-idx="0"]').input_value() == "tc_nu"
            page.locator("#voice-confirm-save-btn").click()
            page.wait_for_selector("#quick-add-sheet", state="detached", timeout=4000)
            # Available drops 500k -> 300k; Debt drops 350k -> 150k; Expense STAYS $350.000!
            assert page.locator("#dash-total-balance").inner_text() == "$300.000"
            assert page.locator("#dash-total-credit-debt").inner_text() == "$150.000"
            assert page.locator("#dash-month-expense").inner_text() == "$350.000"

            # 3. Interactive clarification buttons (missing account, ambiguous card, missing amount)
            print("3. Testing interactive voice clarification buttons (no assumed Efectivo)")
            page.locator("#dash-voice-btn").click()
            page.fill("#voice-text-input", "mil quinientos en empanada")
            page.locator("#voice-parse-btn").click()
            page.wait_for_selector('[data-account-prompt="0"]')
            assert page.locator('[data-draft-field="amount"][data-idx="0"]').input_value() == "1.500"
            assert page.locator('[data-draft-field="accountId"][data-idx="0"]').input_value() == "", "Must NOT assume Efectivo!"
            # Trying to save without answering prompt must be blocked
            page.locator("#voice-confirm-save-btn").click()
            page.wait_for_selector("#voice-save-error:not([hidden])")
            assert_no_overflow(page, "voice-missing-account")
            # Tap Efectivo button to resolve
            page.locator('[data-account-prompt="0"] [data-pick-draft-account="efectivo"]').click()
            page.wait_for_selector('[data-account-prompt="0"]', state="detached", timeout=3000)
            page.locator("#voice-confirm-save-btn").click()
            page.wait_for_selector("#quick-add-sheet", state="detached", timeout=4000)

            # Ambiguous card + missing amount buttons
            page.locator("#dash-voice-btn").click()
            page.fill("#voice-text-input", "compré café con tarjeta")
            page.locator("#voice-parse-btn").click()
            page.wait_for_selector('[data-amount-prompt="0"]')
            page.wait_for_selector('[data-account-prompt="0"]')
            prompt_text = page.locator('[data-account-prompt="0"]').inner_text()
            assert "Tarjeta de crédito Bancolombia" in prompt_text and "Tarjeta Nu" in prompt_text
            page.locator('[data-account-prompt="0"]').scroll_into_view_if_needed()
            clear_toasts()
            page.screenshot(path=str(ARTIFACT_SHOTS / "v12-voice-clarify.png"))
            # Pick amount $10.000 and pick Tarjeta Nu
            page.locator('[data-pick-draft-amount="10000"]').click()
            page.wait_for_selector('[data-amount-prompt="0"]', state="detached", timeout=3000)
            page.locator('[data-account-prompt="0"] [data-pick-draft-account="tc_nu"]').click()
            page.wait_for_selector('[data-account-prompt="0"]', state="detached", timeout=3000)
            page.locator("#voice-confirm-save-btn").click()
            page.wait_for_selector("#quick-add-sheet", state="detached", timeout=4000)

            # 4. Dashboard visual check, credit card Pay button preset, and Dashboard filters
            print("4. Testing Dashboard charts, credit card debt, and filters")
            clear_toasts()
            page.wait_for_selector("#dash-payment-method-chart .pm-row")
            page.screenshot(path=str(ARTIFACT_SHOTS / "v12-dashboard.png"))
            assert_no_overflow(page, "v12-dashboard")

            # Filter Dashboard to Tarjetas only
            page.locator('[data-dash-scope="credit"]').click()
            page.wait_for_timeout(150)
            pm_credit_text = page.locator("#dash-payment-method-chart").inner_text()
            assert "Tarjeta de crédito Bancolombia" in pm_credit_text
            assert "Tarjeta Nu" in pm_credit_text
            assert "Efectivo" not in pm_credit_text
            assert page.locator("#dash-clear-filters").is_visible()
            page.locator("#dash-filters").scroll_into_view_if_needed()
            page.screenshot(path=str(ARTIFACT_SHOTS / "v12-dashboard-filtered.png"))
            page.locator("#dash-payment-method-chart").scroll_into_view_if_needed()
            page.screenshot(path=str(ARTIFACT_SHOTS / "v12-pm-chart.png"))
            page.locator("#dash-clear-filters").click()
            page.wait_for_timeout(150)

            # Test 1-tap Pagar button on Tarjeta Nu
            page.locator('[data-pay-card="tc_nu"]').click()
            page.wait_for_selector("#qa-credit-hint")
            assert page.locator("#qa-to-account").input_value() == "tc_nu"
            assert "Pago de tarjeta" in page.locator("#qa-credit-hint").inner_text()
            page.locator(".sheet-close-btn").click()
            page.wait_for_selector("#quick-add-sheet", state="detached", timeout=4000)

            # 5. Ajustes: create custom credit card, rename, hide, storage persistence badge
            print("5. Testing Ajustes custom credit card CRUD & persistence badge")
            page.locator("#nav-ajustes").click()
            page.wait_for_selector("#settings-storage-persistence")
            persist_badge = page.locator("#storage-persist-badge").inner_text()
            assert persist_badge in ("Protegido", "Estándar", "No soportado")

            page.locator("#btn-add-account").click()
            page.locator('[data-acc-kind="credit"]').click()
            page.fill("#af-name", "Tarjeta Rappi")
            page.fill("#af-balance", "50000")
            assert_strict_numeric_field(page, "#af-credit-limit", mode="cop", max_digits=12)
            assert_strict_numeric_field(page, "#af-cutoff-day", mode="int", max_digits=2)
            assert_strict_numeric_field(page, "#af-due-day", mode="int", max_digits=2)
            page.fill("#af-credit-limit", "200000")
            page.fill("#af-cutoff-day", "15")
            page.fill("#af-due-day", "5")
            page.locator("#af-save-btn").click()
            page.wait_for_selector("#account-sheet", state="detached", timeout=4000)
            assert "Tarjeta Rappi" in page.locator("#settings-accounts-list").inner_text()
            clear_toasts()
            page.screenshot(path=str(ARTIFACT_SHOTS / "v12-ajustes.png"))
            assert_no_overflow(page, "v12-ajustes")

            # Verify new card initial debt ($50.000) shows on Dashboard without lowering available cash
            page.locator("#nav-inicio").click()
            page.wait_for_selector("#dash-total-credit-debt")
            assert page.locator("#dash-total-credit-debt").inner_text() == "$210.000"  # 120k + 40k + 50k
            assert page.locator("#dash-total-balance").inner_text() == "$298.500"     # 300k - 1.5k
            assert page.locator("#dash-net-worth").inner_text() == "Patrimonio neto: $88.500"
            assert page.locator("#dash-pace-card").is_visible()
            rappi_row = page.locator('[data-credit-card-row="tc_rappi"], [data-credit-card-row]:has-text("Tarjeta Rappi")').first
            rappi_text = rappi_row.inner_text()
            assert "Uso 25%" in rappi_text and "Corte día 15" in rappi_text and "Pago día 5" in rappi_text, f"Missing credit meta: {rappi_text}"

            # 6. Live SW update banner (v5 -> v99-test) preserving BOTH cash and debt
            print("6. Testing live SW update (v5 -> v99-test) preserving cash & card debt")
            bal_before = page.locator("#dash-total-balance").inner_text()
            debt_before = page.locator("#dash-total-credit-debt").inner_text()
            SW_OVERRIDE["version"] = "v99-test"
            page.evaluate("""async () => {
                const reg = await navigator.serviceWorker.getRegistration('./');
                if (reg) await reg.update();
            }""")
            page.wait_for_selector("#sw-update-banner:not([hidden])", timeout=10000)
            assert "Actualizar" in page.locator("#sw-update-banner").inner_text()
            with page.expect_navigation(wait_until="domcontentloaded", timeout=10000):
                page.locator("#btn-sw-update").click()
            page.wait_for_selector("#dash-total-balance", timeout=8000)
            assert page.locator("#dash-total-balance").inner_text() == bal_before
            assert page.locator("#dash-total-credit-debt").inner_text() == debt_before
            print(f"   SW updated cleanly, cash={bal_before}, debt={debt_before}")

            # 7. Offline reload verification
            print("7. Testing offline reload via Service Worker")
            main.offline_phase = True
            context.set_offline(True)
            page.reload(wait_until="domcontentloaded")
            page.wait_for_selector("#dash-total-balance", timeout=8000)
            assert page.locator("#dash-total-balance").inner_text() == bal_before
            assert page.locator("#dash-total-credit-debt").inner_text() == debt_before
            context.set_offline(False)

            browser.close()

            # 8. WebKit iPhone checks (375x667 & 390x844) + Wave B dark/a11y/desktop
            webkit_browser = p.webkit.launch()
            run_webkit_iphone_checks(webkit_browser, base_url)
            run_wave_b_feature_checks(webkit_browser, base_url)
            webkit_browser.close()
    finally:
        SW_OVERRIDE["version"] = None
        server.shutdown()

    assert not console_errors, f"Console errors found: {console_errors}"
    assert not page_errors, f"Page errors found: {page_errors}"
    assert not external_requests, f"External requests leaked: {external_requests}"
    assert not failed_requests, f"Failed requests found: {failed_requests}"
    print("\nALL v1.3.0 CHROMIUM + WEBKIT iPHONE + DESKTOP E2E CHECKS PASSED")


def assert_webkit_geometry(page, label: str):
    report = page.evaluate("""() => {
      const vw = window.innerWidth;
      const sw = document.documentElement.scrollWidth;
      const problems = [];
      if (sw > vw) {
        problems.push(`horizontal overflow: scrollWidth=${sw} > innerWidth=${vw}`);
      }

      document.querySelectorAll('.sheet').forEach((sheet, i) => {
        const sr = sheet.getBoundingClientRect();
        if (sr.width === 0 || sr.height === 0) return;
        if (sr.width > vw + 1 || sr.left < -1 || sr.right > vw + 1) {
          problems.push(`sheet[${i}] out of viewport: left=${sr.left} right=${sr.right} vw=${vw}`);
        }
        const closeBtn = sheet.querySelector('.sheet-close-btn');
        if (closeBtn) {
          const cr = closeBtn.getBoundingClientRect();
          if (Math.abs(cr.width - cr.height) > 1) {
            problems.push(`sheet[${i}] close button deformed: w=${cr.width} h=${cr.height}`);
          }
        }
      });

      document.querySelectorAll('.sheet-body').forEach((sb, i) => {
        const sr = sb.getBoundingClientRect();
        if (sr.width === 0 || sr.height === 0) return;
        if (sb.scrollWidth > sb.clientWidth + 1) {
          problems.push(`sheet-body[${i}] horizontal scroll: scrollW=${sb.scrollWidth} > clientW=${sb.clientWidth}`);
        }
      });

      document.querySelectorAll('input[type="date"], select').forEach((el) => {
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) return;
        const parent = el.parentElement;
        const pr = parent ? parent.getBoundingClientRect() : null;
        const desc = `${el.tagName}${el.id ? '#' + el.id : ''}[${el.type || 'select'}]`;
        if (r.left < -1 || r.right > vw + 1) {
          problems.push(`${desc} out of viewport: left=${r.left.toFixed(1)} right=${r.right.toFixed(1)} vw=${vw}`);
        }
        if (pr && (r.width > pr.width + 1 || r.right > pr.right + 1)) {
          problems.push(`${desc} overflows parent: w=${r.width.toFixed(1)} pw=${pr.width.toFixed(1)}`);
        }
        if (r.height < 44 || r.height > 48) {
          problems.push(`${desc} unexpected height: ${r.height.toFixed(1)}px`);
        }
      });

      document.querySelectorAll('.field-row-2').forEach((row, idx) => {
        const ctrls = [...row.querySelectorAll('input[type="date"], input[type="text"], select')]
          .filter((el) => {
            const r = el.getBoundingClientRect();
            return r.width > 0 && r.height > 0 && !el.closest('[hidden]');
          });
        if (ctrls.length === 2) {
          const h0 = ctrls[0].getBoundingClientRect().height;
          const h1 = ctrls[1].getBoundingClientRect().height;
          if (Math.abs(h0 - h1) > 2) {
            problems.push(`field-row-2[${idx}] mismatched heights: ${h0.toFixed(1)} vs ${h1.toFixed(1)}`);
          }
        }
      });

      document.querySelectorAll('.search-input').forEach((el) => {
        const pl = parseFloat(getComputedStyle(el).paddingLeft);
        if (pl < 34) problems.push(`search-input paddingLeft too small: ${pl}px`);
      });

      document.querySelectorAll('.amount-input-big, .signed-input-field').forEach((el) => {
        const bw = parseFloat(getComputedStyle(el).borderTopWidth);
        if (bw > 0) problems.push(`${el.id || el.className} should not have inner border: ${bw}px`);
      });

      return problems;
    }""")
    assert not report, f"WebKit geometry issues on {label}: {report}"


def assert_strict_numeric_field(page, selector: str, mode: str = "cop", max_digits: int = 12):
    el = page.locator(selector)
    el.wait_for(state="visible", timeout=5000)
    attrs = page.evaluate("""(sel) => {
      const i = document.querySelector(sel);
      return {
        type: i.getAttribute('type'),
        inputmode: i.getAttribute('inputmode'),
        pattern: i.getAttribute('pattern'),
      };
    }""", selector)
    assert attrs["type"] == "text", f"{selector} must be type=text, got {attrs}"
    assert attrs["inputmode"] == "numeric", f"{selector} must be inputmode=numeric, got {attrs}"
    assert attrs["pattern"] == "[0-9]*", f"{selector} must be pattern=[0-9]*, got {attrs}"

    # Clear and test keyboard typing letters/symbols mixed with digits
    el.fill("")
    el.click()
    sample = "abc-$12,3x" if max_digits >= 3 else "a1b-2c3"
    page.keyboard.type(sample)
    typed = el.input_value()
    expected_typed = "123" if mode == "cop" else ("12" if max_digits == 2 else "123")
    assert typed == expected_typed, f"{selector} keyboard filter failed: got {typed!r}, expected {expected_typed!r}"

    # Test paste event with letters & symbols
    paste_text = "COP $45.678abc" if max_digits >= 5 else "x9y0z"
    expected_paste = "45.678" if (mode == "cop" and max_digits >= 5) else ("90" if max_digits == 2 else "45678")
    el.fill("")
    page.evaluate("""([sel, txt]) => {
      const i = document.querySelector(sel);
      i.focus();
      const dt = new DataTransfer();
      dt.setData('text/plain', txt);
      const ev = new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt });
      i.dispatchEvent(ev);
    }""", [selector, paste_text])
    pasted = el.input_value()
    assert pasted == expected_paste, f"{selector} paste filter failed: got {pasted!r}, expected {expected_paste!r}"

    # Test paste with zero digits keeps previous value
    page.evaluate("""(sel) => {
      const i = document.querySelector(sel);
      const dt = new DataTransfer();
      dt.setData('text/plain', 'abc-+$');
      const ev = new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt });
      i.dispatchEvent(ev);
    }""", selector)
    assert el.input_value() == expected_paste, f"{selector} symbol-only paste changed value to {el.input_value()!r}"

    # Test synthetic dictation (beforeinput + compositionend + input)
    dict_text = "son 1.500 pesos" if max_digits >= 4 else "dia 15!"
    expected_dict = "1.500" if (mode == "cop" and max_digits >= 4) else "15"
    el.fill("")
    page.evaluate("""([sel, txt]) => {
      const i = document.querySelector(sel);
      i.focus();
      const be = new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: txt });
      const allowed = i.dispatchEvent(be);
      if (allowed) {
        i.value = txt;
        i.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: txt }));
        i.dispatchEvent(new Event('input', { bubbles: true }));
      }
    }""", [selector, dict_text])
    dictated = el.input_value()
    assert dictated == expected_dict, f"{selector} dictation filter failed: got {dictated!r}, expected {expected_dict!r}"


def run_webkit_iphone_checks(webkit_browser, base_url: str):
    print("8. Running WebKit iPhone E2E checks (375x667 & 390x844)")
    for label, vp in (("375x667", {"width": 375, "height": 667}), ("390x844", {"width": 390, "height": 844})):
        context = webkit_browser.new_context(
            viewport=vp,
            device_scale_factor=2,
            is_mobile=True,
            has_touch=True,
            timezone_id="America/Bogota",
            locale="es-CO",
        )
        context.add_init_script("delete window.SpeechRecognition; delete window.webkitSpeechRecognition;")
        page = context.new_page()
        page.set_default_timeout(7000)
        wk_errors = []
        page.on("pageerror", lambda e: wk_errors.append(str(e)))
        page.on("console", lambda m: wk_errors.append(m.text) if m.type == "error" else None)

        page.goto(base_url, wait_until="networkidle")
        page.wait_for_selector("#dash-total-balance")
        assert_webkit_geometry(page, f"dashboard-{label}")

        # 8a. Manual QuickAdd: numeric guard + "+ Nueva categoría" stacked over #quick-add-sheet
        page.locator("#nav-add").click()
        page.wait_for_selector("#qa-amount")
        page.wait_for_timeout(250)
        assert_strict_numeric_field(page, "#qa-amount", mode="cop", max_digits=12)
        page.fill("#qa-amount", "12345")
        page.fill("#qa-note", "Arena Michi")
        page.select_option("#qa-account", "tc_bancolombia")
        assert_webkit_geometry(page, f"quick-add-manual-{label}")

        page.locator("#qa-add-category").click()
        page.wait_for_selector("#category-sheet")
        page.wait_for_timeout(250)
        # Lower sheet must still be present (stacked)
        assert page.locator("#quick-add-sheet").is_visible(), "Quick add sheet closed when opening category sheet"
        assert_webkit_geometry(page, f"category-stacked-{label}")
        page.fill("#cf-name", "Mascotas")
        page.locator("#cf-save-btn").click()
        page.wait_for_selector("#category-sheet", state="detached")
        # Amount, note preserved and new category selected
        assert page.locator("#qa-amount").input_value() == "12.345"
        assert page.locator("#qa-note").input_value() == "Arena Michi"
        selected_cat_text = page.locator("#qa-cat-grid .cat-tile.is-selected").inner_text()
        assert "Mascotas" in selected_cat_text, f"New category not auto-selected: {selected_cat_text}"
        if label == "375x667":
            page.screenshot(path=str(ARTIFACT_SHOTS / "wk-quick-add-new-cat-375.png"))
        page.locator("#qa-save-btn").click()
        page.wait_for_selector("#quick-add-sheet", state="detached")

        # Transfer mode geometry check
        page.locator("#nav-add").click()
        page.locator('[data-type-pick="transfer"]').click()
        page.wait_for_selector("#qa-to-account")
        page.wait_for_timeout(200)
        assert_webkit_geometry(page, f"quick-add-transfer-{label}")

        # 8b. Voice preview: slang & sub-1000 miles + numeric guard without losing focus
        page.locator("#qa-mode-voice").click()
        page.fill("#voice-text-input", "gasté 3 en bus")
        page.locator("#voice-parse-btn").click()
        page.wait_for_selector('[data-draft-field="amount"][data-idx="0"]')
        assert page.locator('[data-draft-field="amount"][data-idx="0"]').input_value() == "3.000"

        page.fill("#voice-text-input", "250 luquitas en mercado con Nequi")
        page.locator("#voice-parse-btn").click()
        assert page.locator('[data-draft-field="amount"][data-idx="0"]').input_value() == "250.000"

        page.fill("#voice-text-input", "250 barras de mercado con la tarjeta Bancolombia")
        page.locator("#voice-parse-btn").click()
        assert page.locator('[data-draft-field="amount"][data-idx="0"]').input_value() == "250.000"
        assert_strict_numeric_field(page, '[data-draft-field="amount"][data-idx="0"]', mode="cop", max_digits=12)
        assert_webkit_geometry(page, f"quick-add-voice-{label}")

        # 1..499 resolves directly to thousands
        page.fill("#voice-text-input", "gasté 499 en pan con efectivo")
        page.locator("#voice-parse-btn").click()
        assert page.locator('[data-draft-field="amount"][data-idx="0"]').input_value() == "499.000"
        assert page.locator('[data-amount-prompt="0"]').count() == 0

        # Bill day-of-month "del 15" is a date, NOT an amount
        page.fill("#voice-text-input", "pagué el recibo del agua del 15 con Bancolombia")
        page.locator("#voice-parse-btn").click()
        page.wait_for_selector('[data-amount-prompt="0"]')
        assert page.locator('[data-draft-field="amount"][data-idx="0"]').input_value() == ""
        assert page.locator('[data-draft-field="date"][data-idx="0"]').input_value().endswith("-15")
        page.locator("#voice-confirm-save-btn").click()
        page.wait_for_selector("#voice-save-error:not([hidden])")

        # 500..999 without mil/lucas asks with buttons ($900 / $900.000) and blocks saving until picked
        page.fill("#voice-text-input", "gasté 900 en pan con efectivo")
        page.locator("#voice-parse-btn").click()
        page.wait_for_selector('[data-amount-prompt="0"][data-amount-prompt-reason="ambiguous_amount"]')
        prompt_900 = page.locator('[data-amount-prompt="0"]').inner_text()
        assert "$900" in prompt_900 and "$900.000" in prompt_900
        page.locator("#voice-confirm-save-btn").click()
        page.wait_for_selector("#voice-save-error:not([hidden])")
        assert_webkit_geometry(page, f"quick-add-voice-ambiguous-amt-{label}")
        page.locator('[data-amount-prompt="0"] [data-pick-draft-amount="900000"]').click()
        page.wait_for_selector('[data-amount-prompt="0"]', state="detached")
        assert page.locator('[data-draft-field="amount"][data-idx="0"]').input_value() == "900.000"
        page.locator("#voice-confirm-save-btn").click()
        page.wait_for_selector("#quick-add-sheet", state="detached")

        # 8c. Historial custom empty & filled date pickers
        page.locator("#nav-historial").click()
        page.locator('[data-hist-date="custom"]').click()
        page.wait_for_selector("#hist-date-from")
        assert_webkit_geometry(page, f"historial-dates-empty-{label}")
        page.fill("#hist-date-from", "2026-12-01")
        page.fill("#hist-date-to", "2026-12-31")
        assert_webkit_geometry(page, f"historial-dates-filled-{label}")
        if label == "375x667":
            page.screenshot(path=str(ARTIFACT_SHOTS / "wk-historial-dates-375.png"))

        # 8d. Presupuesto, Metas, Abono, Pagos fijos numeric guards & geometry
        page.locator("#nav-presupuesto").click()
        page.locator("#btn-add-budget").click()
        page.wait_for_selector("#bf-limit")
        assert_strict_numeric_field(page, "#bf-limit", mode="cop", max_digits=12)
        assert_webkit_geometry(page, f"budget-sheet-{label}")
        page.locator(".sheet-close-btn").click()
        page.wait_for_timeout(260)

        page.locator('[data-budget-sec="metas"]').click()
        page.locator("#btn-add-goal").click()
        page.wait_for_selector("#gf-target")
        assert_strict_numeric_field(page, "#gf-target", mode="cop", max_digits=12)
        assert_strict_numeric_field(page, "#gf-saved", mode="cop", max_digits=12)
        assert_webkit_geometry(page, f"goal-sheet-{label}")
        page.fill("#gf-name", "Viaje")
        page.fill("#gf-target", "500000")
        page.fill("#gf-saved", "50000")
        page.locator("#goal-form button[type='submit']").click()
        page.wait_for_selector("#goal-form", state="detached")

        page.locator("[data-contrib-goal]").first.click()
        page.wait_for_selector("#cf-amount")
        assert_strict_numeric_field(page, "#cf-amount", mode="cop", max_digits=12)
        assert_webkit_geometry(page, f"contrib-sheet-{label}")
        page.locator(".sheet-close-btn").click()
        page.wait_for_timeout(260)

        page.locator('[data-budget-sec="pagos"]').click()
        page.locator("#btn-add-rec").click()
        page.wait_for_selector("#rf-amount")
        assert_strict_numeric_field(page, "#rf-amount", mode="cop", max_digits=12)
        assert_strict_numeric_field(page, "#rf-day", mode="int", max_digits=2)
        assert_strict_numeric_field(page, "#rf-notify", mode="int", max_digits=2)
        assert_webkit_geometry(page, f"recurring-sheet-{label}")
        page.locator(".sheet-close-btn").click()
        page.wait_for_timeout(260)

        # 8e. Ajustes: negative initial balance via +/- button & long custom credit card name
        page.locator("#nav-ajustes").click()
        page.locator("#btn-add-account").click()
        page.wait_for_selector("#af-balance-sign")
        assert_strict_numeric_field(page, "#af-balance", mode="cop", max_digits=12)
        page.fill("#af-name", "Sobregiro")
        page.fill("#af-balance", "20000")
        page.locator("#af-balance-sign").click()
        assert page.locator("#af-balance-sign").get_attribute("aria-pressed") == "true"
        assert page.locator("#af-balance-prefix").inner_text() == "-$"
        assert_webkit_geometry(page, f"account-signed-{label}")
        if label == "375x667":
            page.screenshot(path=str(ARTIFACT_SHOTS / "wk-account-signed-375.png"))
        page.locator("#af-save-btn").click()
        page.wait_for_selector("#account-sheet", state="detached")

        # Create long credit card name and verify no truncation on Inicio
        page.locator("#btn-add-account").click()
        page.locator('[data-acc-kind="credit"]').click()
        page.wait_for_selector("#af-balance")
        assert page.locator("#af-balance-sign").count() == 0, "Credit card debt must not show +/- button"
        assert_strict_numeric_field(page, "#af-balance", mode="cop", max_digits=12)
        page.fill("#af-name", "Tarjeta de crédito Banco de Bogotá")
        page.fill("#af-balance", "10000")
        page.locator("#af-save-btn").click()
        page.wait_for_selector("#account-sheet", state="detached")

        # Verify balance (-$900.000 saved voice tx - $20.000 Sobregiro = -$920.000) & full card names on Dashboard
        page.locator("#nav-inicio").click()
        page.wait_for_selector("#dash-total-balance")
        assert page.locator("#dash-total-balance").inner_text() == "-$920.000", (
            f"Expected -$920.000 after voice expense + +/- balance, got {page.locator('#dash-total-balance').inner_text()}"
        )
        assert_webkit_geometry(page, f"dashboard-final-{label}")
        trunc = page.evaluate("""() => {
          const bad = [];
          document.querySelectorAll('#dash-credit-cards .credit-card-name, #dash-payment-method-chart .pm-row-name, .accounts-strip .account-pill-head span:last-child').forEach((el) => {
            if (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1) {
              bad.push({ text: el.textContent.trim(), sw: el.scrollWidth, cw: el.clientWidth, sh: el.scrollHeight, ch: el.clientHeight });
            }
          });
          return bad;
        }""")
        assert not trunc, f"Truncated card/account names on Inicio ({label}): {trunc}"
        if label == "375x667":
            page.screenshot(path=str(ARTIFACT_SHOTS / "wk-dashboard-fullnames-375.png"), full_page=True)

        assert not wk_errors, f"WebKit errors ({label}): {wk_errors}"
        print(f"   WebKit {label} PASSED")
        context.close()



def run_wave_b_feature_checks(webkit_browser, base_url: str):
    print("9. Running Wave B checks (dark mode contrast, focus trap, recurring undo, goal transfer, history sort/pagination, desktop 1280x800)")
    # 9a. Dark system mode + contrast + focus trap + Escape dialog + recurring variable pay/undo + goal transfer
    dark_ctx = webkit_browser.new_context(
        viewport={"width": 390, "height": 844},
        device_scale_factor=2,
        is_mobile=True,
        has_touch=True,
        color_scheme="dark",
        timezone_id="America/Bogota",
        locale="es-CO",
    )
    page = dark_ctx.new_page()
    page.set_default_timeout(7000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)

    page.goto(base_url, wait_until="networkidle")
    page.wait_for_selector("#dash-total-balance")
    resolved = page.evaluate("() => document.documentElement.getAttribute('data-resolved-theme')")
    assert resolved == "dark", f"Expected data-resolved-theme=dark, got {resolved}"

    # Seed sample card with creditLimit + dueDay + debt so dark screenshot shows Patrimonio neto, credit bar & Pace card
    page.locator("#nav-ajustes").click()
    page.locator('[data-edit-acc="tc_nu"]').click()
    page.wait_for_selector("#af-credit-limit")
    page.fill("#af-balance", "350000")
    page.fill("#af-credit-limit", "1000000")
    page.fill("#af-cutoff-day", "15")
    page.fill("#af-due-day", "29")
    page.locator("#af-save-btn").click()
    page.wait_for_selector("#account-sheet", state="detached")

    # Recurring variable payment + Undo
    page.locator("#nav-presupuesto").click()
    page.locator('[data-budget-sec="pagos"]').click()
    page.locator("#btn-add-rec").click()
    page.wait_for_selector("#rf-name")
    page.fill("#rf-name", "Internet Hogar")
    page.fill("#rf-amount", "90000")
    page.fill("#rf-day", "27")
    page.fill("#rf-notify", "5")
    page.locator("#recurring-form button[type='submit']").click()
    page.wait_for_selector("#recurring-form", state="detached")
    page.locator("[data-pay-rec]").first.click()
    page.wait_for_selector("#pr-amount")
    assert_strict_numeric_field(page, "#pr-amount", mode="cop", max_digits=12)
    page.fill("#pr-amount", "95000")
    page.locator("#pr-confirm-btn").click()
    page.wait_for_selector("#pay-rec-form", state="detached")
    page.wait_for_selector(".toast-action")
    assert "Pagado" in page.locator("[data-rec-id]").first.inner_text()
    page.locator(".toast-action").click()
    page.wait_for_selector("[data-pay-rec]")
    assert page.locator("[data-pay-rec]").count() == 1, "Deshacer must restore unpaid recurring item"

    # Goal transfer mode excludes credit cards and doesn't inflate expenses
    page.locator('[data-budget-sec="metas"]').click()
    page.locator("#btn-add-goal").click()
    page.fill("#gf-name", "Emergencias")
    page.fill("#gf-target", "500000")
    page.fill("#gf-saved", "0")
    page.locator("#goal-form button[type='submit']").click()
    page.wait_for_selector("#goal-form", state="detached")
    page.locator("[data-contrib-goal]").first.click()
    page.wait_for_selector("#contrib-form [data-cf-mode='transfer']", timeout=4000)
    page.locator("#contrib-form [data-cf-mode='transfer']").click()
    page.wait_for_selector("#cf-account")
    page.wait_for_selector("#cf-to-account")
    acc_texts = page.evaluate("""() => [...document.querySelectorAll('#cf-account option, #cf-to-account option')].map(o => o.textContent)""")
    assert not any("Tarjeta" in t or "(TC)" in t for t in acc_texts), f"Credit cards must be excluded from goal transfer: {acc_texts}"
    page.fill("#cf-amount", "50000")
    page.locator("#contrib-form button[type='submit']").click()
    page.wait_for_selector("#contrib-form", state="detached")

    # confirmDialog closes cleanly on Escape
    page.locator("[data-del-goal]").first.click()
    page.wait_for_selector(".dialog-card")
    page.keyboard.press("Escape")
    page.wait_for_selector(".dialog-backdrop", state="detached")

    # Verify transfer did NOT inflate monthly expenses & check dark Inicio
    page.locator("#nav-inicio").click()
    page.wait_for_selector("#dash-net-worth")
    assert page.locator("#dash-month-expense").inner_text() == "$0", f"Goal transfer must not inflate expenses: {page.locator('#dash-month-expense').inner_text()}"
    page.evaluate("() => { const tc = document.getElementById('toast-container'); if (tc) tc.innerHTML = ''; }")
    page.wait_for_timeout(250)
    assert_webkit_geometry(page, "dark-inicio-390")

    # Contrast check on dark mode Inicio
    contrast_bad = page.evaluate(r"""() => {
      const parseRgb = (s) => {
        const m = s.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
        if (!m) return null;
        return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])];
      };
      const lum = ([r, g, b]) => {
        const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
        return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
      };
      const ratio = (c1, c2) => { const a = lum(c1), b = lum(c2); return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); };
      const getBg = (el) => {
        let cur = el;
        while (cur) {
          const rgb = parseRgb(getComputedStyle(cur).backgroundColor);
          if (rgb && rgb[3] > 0.85) return rgb;
          cur = cur.parentElement;
        }
        return [11, 15, 20, 1];
      };
      const issues = [];
      for (const el of document.querySelectorAll('button, .alert-btn, .credit-card-pay-btn, .pace-label, .pace-value, .credit-limit-meta, .dash-filter-scope, .hero-net-worth')) {
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0 || el.closest('[hidden]')) continue;
        const txt = (el.innerText || '').trim();
        if (!txt) continue;
        if (el.closest('.hero-card')) continue; // gradient background checked visually
        const fg = parseRgb(getComputedStyle(el).color);
        const bg = getBg(el);
        if (fg && bg) {
          const cr = ratio(fg, bg);
          if (cr < 4.5) issues.push({ cls: el.className, txt: txt.slice(0, 30), cr: Number(cr.toFixed(2)) });
        }
      }
      return issues;
    }""")
    assert not contrast_bad, f"Dark mode WCAG AA contrast issues: {contrast_bad}"
    page.screenshot(path=str(ARTIFACT_SHOTS / "wave_b_dark_inicio.png"), full_page=True)

    # Sheet focus trap & inert check
    page.locator("#nav-add").click()
    page.wait_for_selector("#quick-add-sheet")
    page.wait_for_timeout(200)
    assert page.evaluate("() => Boolean(document.querySelector('.app-shell').inert)"), ".app-shell must be inert while sheet is open"
    assert page.evaluate("() => Boolean(document.activeElement && document.activeElement.closest('.sheet'))"), "Focus must enter .sheet"
    for _ in range(18):
        page.keyboard.press("Tab")
    assert page.evaluate("() => Boolean(document.activeElement && document.activeElement.closest('.sheet'))"), "Tab escaped .sheet"
    page.keyboard.press("Escape")
    page.wait_for_selector("#quick-add-sheet", state="detached")

    # History sort & export button + 65 tx pagination
    page.evaluate("""async () => {
        const db = await new Promise((res, rej) => { const r = indexedDB.open('mis_finanzas_db'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
        const tx = db.transaction('transactions', 'readwrite');
        const store = tx.objectStore('transactions');
        for (let i = 1; i <= 65; i++) {
            store.put({
                id: 'pg_' + i,
                type: 'expense',
                amount: i * 1000,
                categoryId: 'alimentacion',
                accountId: 'nequi',
                date: '2026-12-' + String((i % 25) + 1).padStart(2, '0'),
                note: 'Compra #' + i,
                createdAt: new Date(Date.now() - i * 60000).toISOString(),
            });
        }
        await new Promise((res) => { tx.oncomplete = () => { db.close(); res(); }; });
    }""")
    page.reload(wait_until="networkidle")
    page.locator("#nav-historial").click()
    page.wait_for_selector("#hist-load-more")
    assert page.locator(".tx-row").count() == 50, "History must paginate at 50 rows initially"
    assert page.locator("#hist-export-csv").is_visible()
    search_handle = page.evaluate_handle("() => document.querySelector('#hist-search')")
    page.fill("#hist-search", "Compra #65")
    page.wait_for_timeout(160)
    assert page.evaluate("el => el === document.querySelector('#hist-search')", search_handle), "#hist-search must not be recreated"
    assert page.locator(".tx-row").count() == 1
    page.fill("#hist-search", "")
    page.wait_for_timeout(160)
    page.select_option("#hist-sort", "amount_desc")
    page.wait_for_timeout(100)
    first_row_txt = page.locator(".tx-row").first.inner_text()
    assert "Compra #65" in first_row_txt, f"Expected highest amount first, got {first_row_txt}"
    assert not errors, f"Dark/Wave B errors: {errors}"
    dark_ctx.close()

    # 9b. Desktop 1280x800 responsive 2-column check
    desk_ctx = webkit_browser.new_context(
        viewport={"width": 1280, "height": 800},
        timezone_id="America/Bogota",
        locale="es-CO",
    )
    dpage = desk_ctx.new_page()
    dpage.set_default_timeout(7000)
    dpage.goto(base_url, wait_until="networkidle")
    dpage.wait_for_selector("#dash-total-balance")
    dpage.locator("#dash-voice-btn").click()
    dpage.fill("#voice-text-input", "me pagaron 3 millones a Bancolombia")
    dpage.locator("#voice-parse-btn").click()
    dpage.wait_for_selector("#voice-confirm-save-btn")
    dpage.locator("#voice-confirm-save-btn").click()
    dpage.wait_for_selector("#quick-add-sheet", state="detached")
    dpage.locator("#dash-voice-btn").click()
    dpage.fill("#voice-text-input", "compré mercado por 180 mil con la tarjeta Nu")
    dpage.locator("#voice-parse-btn").click()
    dpage.wait_for_selector("#voice-confirm-save-btn")
    dpage.locator("#voice-confirm-save-btn").click()
    dpage.wait_for_selector("#quick-add-sheet", state="detached")
    dpage.evaluate("() => { const tc = document.getElementById('toast-container'); if (tc) tc.innerHTML = ''; }")
    dpage.wait_for_timeout(250)
    dinfo = dpage.evaluate("""() => ({
        shellW: document.querySelector('.app-shell').getBoundingClientRect().width,
        gridDisplay: getComputedStyle(document.querySelector('.dash-grid')).display,
        sw: document.documentElement.scrollWidth,
        iw: window.innerWidth,
    })""")
    assert dinfo["shellW"] >= 900, f"Desktop .app-shell too narrow: {dinfo}"
    assert dinfo["gridDisplay"] == "grid", f"Expected .dash-grid display:grid at 1280px, got {dinfo}"
    assert dinfo["sw"] <= dinfo["iw"], f"Desktop horizontal overflow: {dinfo}"
    dpage.screenshot(path=str(ARTIFACT_SHOTS / "wave_b_desktop_inicio.png"), full_page=True)
    desk_ctx.close()
    print("   Wave B dark mode, a11y, recurring undo, goal transfer, history pagination/sort & desktop 1280x800 PASSED")


if __name__ == "__main__":
    main()
