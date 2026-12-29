import functools
import http.server
import os
import socketserver
import subprocess
import sys
import tempfile
import threading
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent
DIST_DIR = ROOT / "dist"
SAMPLE_TTF = Path("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf")


def run_cmd(cmd: list[str]) -> None:
    print(f"+ {' '.join(cmd)}")
    proc = subprocess.run(cmd, cwd=ROOT, check=False)
    if proc.returncode != 0:
        raise RuntimeError(f"Command failed ({proc.returncode}): {' '.join(cmd)}")


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format: str, *args: object) -> None:
        pass


def start_server(directory: Path):
    handler = functools.partial(QuietHandler, directory=str(directory))
    httpd = socketserver.TCPServer(("127.0.0.1", 0), handler)
    port = httpd.server_address[1]
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    return httpd, port


def assert_no_horizontal_overflow(page, label: str) -> None:
    metrics = page.evaluate(
        """() => ({
            scrollWidth: document.documentElement.scrollWidth,
            innerWidth: window.innerWidth,
        })"""
    )
    if metrics["scrollWidth"] > metrics["innerWidth"]:
        raise AssertionError(
            f"Horizontal overflow on {label}: scrollWidth={metrics['scrollWidth']} > innerWidth={metrics['innerWidth']}"
        )


def assert_nav_unclipped(page, label: str) -> None:
    clipped = page.evaluate(
        """() => {
            const links = Array.from(document.querySelectorAll('#nav a'));
            if (links.length !== 5) return [`expected 5 nav links, got ${links.length}`];
            const bad = [];
            for (const a of links) {
                const r = a.getBoundingClientRect();
                if (r.width < 20 || r.height < 30) bad.push(`${a.textContent} tiny`);
                if (r.right > window.innerWidth + 1 || r.left < -1) bad.push(`${a.textContent} offscreen`);
            }
            return bad;
        }"""
    )
    if clipped:
        raise AssertionError(f"Clipped nav controls on {label}: {clipped}")


def main() -> None:
    run_cmd(["npm", "test"])
    run_cmd(["npm", "run", "build"])

    if not DIST_DIR.is_dir():
        raise AssertionError("dist/ directory missing after build")

    screenshot_dir = Path(os.environ.get("TYPOLAB_SCREENSHOT_DIR", "/tmp/typolab-screenshots"))
    screenshot_dir.mkdir(parents=True, exist_ok=True)

    httpd, port = start_server(DIST_DIR)
    base_url = f"http://127.0.0.1:{port}/"
    console_errors: list[str] = []
    page_errors: list[str] = []
    failed_local_requests: list[str] = []

    try:
        with sync_playwright() as p:
            browser = p.chromium.launch()
            try:
                # 1. Desktop (1440x900): routes, screenshots, F1-F5, F7, dialog, back/forward
                context = browser.new_context(viewport={"width": 1440, "height": 900}, accept_downloads=True)
                page = context.new_page()
                page.on("console", lambda msg: console_errors.append(msg.text) if msg.type == "error" else None)
                page.on("pageerror", lambda err: page_errors.append(str(err)))
                page.on(
                    "requestfailed",
                    lambda req: failed_local_requests.append(f"{req.url}: {req.failure}")
                    if req.url.startswith(base_url)
                    else None,
                )

                page.goto(base_url, wait_until="networkidle")
                page.wait_for_selector("#home")
                assert_no_horizontal_overflow(page, "desktop #home")
                assert_nav_unclipped(page, "desktop #home")
                page.screenshot(path=str(screenshot_dir / "home-1440x900.png"), full_page=False)

                # Footer font credits check
                footer_links = page.locator(".footer-fonts a")
                if footer_links.count() < 20:
                    raise AssertionError(f"Expected font credit links in footer, got {footer_links.count()}")
                footer_text = page.locator(".footer-fonts").inner_text()
                if "local-" in footer_text:
                    raise AssertionError("Footer must exclude local- uploaded fonts")

                # Upgrade dialog keyboard dismissal & focus return + no paywall
                badge = page.locator("button.launch-badge")
                badge.focus()
                badge.click()
                dialog = page.locator("dialog#upgrade")
                dialog.wait_for(state="visible")
                dialog_text = dialog.inner_text().lower()
                if "$" in dialog_text or "checkout" in dialog_text or "credit card" in dialog_text:
                    raise AssertionError("Upgrade dialog must not contain pricing or checkout")
                page.keyboard.press("Escape")
                dialog.wait_for(state="hidden")
                focused_class = page.evaluate("() => document.activeElement?.className || ''")
                if "launch-badge" not in focused_class:
                    raise AssertionError(f"Focus did not return to launch badge after Escape: {focused_class}")

                # Check all routes & fallback at desktop
                for route_hash in ["#learn", "#gallery", "#studio", "#profile"]:
                    page.goto(base_url + route_hash, wait_until="domcontentloaded")
                    page.wait_for_selector(f"#{route_hash[1:]}")
                    assert_no_horizontal_overflow(page, f"desktop {route_hash}")
                    assert_nav_unclipped(page, f"desktop {route_hash}")

                # Hash back/forward & fallback
                page.go_back()
                page.wait_for_selector("#studio")
                page.go_forward()
                page.wait_for_selector("#profile")
                page.goto(base_url + "#does-not-exist", wait_until="domcontentloaded")
                page.wait_for_selector("#home")

                # F1: Home -> Learn -> open lesson -> drill -> quiz -> reload persistence
                page.click('#nav a[href="#learn"]')
                page.wait_for_selector("#learn")
                page.click('a[href="#learn/anatomy"]')
                page.wait_for_selector("#drill-title")

                # Try drill options until quiz appears
                drill_count = page.locator(".drill-option").count()
                for idx in range(drill_count):
                    page.locator(".drill-option").nth(idx).click()
                    page.click('button:has-text("Check drill")')
                    if page.locator("#quiz-title").is_visible():
                        break
                page.wait_for_selector("#quiz-title")

                quiz_count = page.locator(".quiz-option").count()
                for idx in range(quiz_count):
                    page.locator(".quiz-option").nth(idx).click()
                    page.click('button:has-text("Submit answer")')
                    if page.locator('h2:has-text("Good eye")').is_visible():
                        break
                page.wait_for_selector('h2:has-text("Good eye")')

                page.reload(wait_until="domcontentloaded")
                page.click('#nav a[href="#learn"]')
                page.wait_for_selector('a[href="#learn/anatomy"] .learn-number.is-done')

                # F2: Studio live edits + guides + screenshot
                page.click('#nav a[href="#studio"]')
                page.wait_for_selector("#studio")
                textarea = page.locator("#studio-text")
                textarea.fill("Swiss Grid\nSpecimen 2025")
                page.locator('.studio-family select').select_option("Space Grotesk")
                page.locator('label:has-text("Tracking") input[type="range"]').fill("4")
                page.locator('label:has-text("Leading") input[type="range"]').fill("1.35")
                page.locator('label:has-text("Show baseline") input[type="checkbox"]').check()
                page.wait_for_timeout(150)
                caption_text = page.locator(".studio-sheet-caption").inner_text()
                if "space grotesk" not in caption_text.lower():
                    raise AssertionError(f"Expected Space Grotesk in studio caption, got: {caption_text}")
                page.screenshot(path=str(screenshot_dir / "studio-1440x900.png"), full_page=False)

                # F3: Glyph panel + SVG & PNG exports
                page.locator('.studio-control-tabs button[role="tab"]:has-text("Glyphs")').click()
                page.wait_for_selector(".studio-glyph-grid button")
                before_len = len(textarea.input_value())
                page.locator(".studio-glyph-grid button").first.click()
                after_len = len(textarea.input_value())
                if after_len <= before_len:
                    raise AssertionError("Clicking glyph did not insert character")

                with page.expect_download() as svg_dl:
                    page.click('.studio-export button:has-text("SVG")')
                if not svg_dl.value.suggested_filename.endswith(".svg"):
                    raise AssertionError(f"Unexpected SVG filename: {svg_dl.value.suggested_filename}")

                with page.expect_download() as png_dl:
                    page.click('.studio-export button:has-text("PNG")')
                if not png_dl.value.suggested_filename.endswith(".png"):
                    raise AssertionError(f"Unexpected PNG filename: {png_dl.value.suggested_filename}")

                # F4: Upload local TTF font
                if SAMPLE_TTF.is_file():
                    page.locator('.studio-control-tabs button[role="tab"]:has-text("Settings")').click()
                    page.locator('.studio-upload input[type="file"]').set_input_files(str(SAMPLE_TTF))
                    page.wait_for_function(
                        "() => document.querySelector('.studio-sheet-caption')?.textContent?.includes('local-')"
                    )

                # F5: Gallery concept filter & external links
                page.click('#nav a[href="#gallery"]')
                page.wait_for_selector("#gallery")
                page.locator('#gallery button.chip:has-text("kerning")').click()
                ext_links = page.locator('#gallery a[target="_blank"]')
                if ext_links.count() == 0:
                    raise AssertionError("Gallery has no external credit links")
                first_href = ext_links.first.get_attribute("href") or ""
                if not first_href.startswith("https://"):
                    raise AssertionError(f"Invalid gallery credit link: {first_href}")

                # F7: Profile export -> reset -> import -> restored
                page.click('#nav a[href="#profile"]')
                page.wait_for_selector("#profile")
                with page.expect_download() as json_dl:
                    page.click('button:has-text("Download backup")')
                with tempfile.NamedTemporaryFile(suffix=".json", delete=False) as tmp:
                    backup_path = Path(tmp.name)
                json_dl.value.save_as(str(backup_path))

                page.once("dialog", lambda d: d.accept())
                page.click('button:has-text("Reset archive")')
                page.wait_for_function(
                    "() => document.querySelector('.profile-summary-item b')?.textContent === '00'"
                )

                page.locator(".profile-file-input").set_input_files(str(backup_path))
                page.wait_for_function(
                    "() => document.querySelector('.profile-summary-item b')?.textContent === '01'"
                )
                backup_path.unlink(missing_ok=True)
                context.close()

                # 2. Mobile (390x844): F6 layout, overflow, nav, studio usability & screenshots
                m_context = browser.new_context(viewport={"width": 390, "height": 844})
                m_page = m_context.new_page()
                m_page.on("console", lambda msg: console_errors.append(msg.text) if msg.type == "error" else None)
                m_page.on("pageerror", lambda err: page_errors.append(str(err)))
                m_page.on(
                    "requestfailed",
                    lambda req: failed_local_requests.append(f"{req.url}: {req.failure}")
                    if req.url.startswith(base_url)
                    else None,
                )

                m_page.goto(base_url, wait_until="networkidle")
                m_page.wait_for_selector("#home")
                assert_no_horizontal_overflow(m_page, "mobile #home")
                assert_nav_unclipped(m_page, "mobile #home")
                m_page.screenshot(path=str(screenshot_dir / "home-390x844.png"), full_page=False)

                for route_hash in ["#learn", "#gallery", "#studio", "#profile"]:
                    m_page.goto(base_url + route_hash, wait_until="domcontentloaded")
                    m_page.wait_for_selector(f"#{route_hash[1:]}")
                    assert_no_horizontal_overflow(m_page, f"mobile {route_hash}")
                    assert_nav_unclipped(m_page, f"mobile {route_hash}")

                m_page.goto(base_url + "#studio", wait_until="networkidle")
                m_page.wait_for_selector("#studio")
                m_page.locator("#studio-text").fill("Mobile Type")
                m_page.locator('.studio-mobile-tabs button[role="tab"]:has-text("Glyph drawer")').click()
                m_page.wait_for_selector(".studio-glyph-grid button")
                if m_page.locator("#studio-text").input_value() != "Mobile Type":
                    raise AssertionError("Mobile studio text reset when switching tabs")
                m_page.screenshot(path=str(screenshot_dir / "studio-390x844.png"), full_page=False)
                m_context.close()
            finally:
                browser.close()
    finally:
        httpd.shutdown()

    if console_errors or page_errors or failed_local_requests:
        raise AssertionError(
            f"Runtime errors detected:\nconsole={console_errors}\npage={page_errors}\nrequests={failed_local_requests}"
        )

    print("ALL ACCEPTANCE CHECKS PASSED!")
    print(f"Screenshots saved in {screenshot_dir}")


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(f"ACCEPTANCE CHECK FAILED: {exc}", file=sys.stderr)
        sys.exit(1)
