import asyncio
from playwright.async_api import async_playwright

async def run():
    async with async_playwright() as p:
        browser = await p.chromium.launch()
        page = await browser.new_page()
        page.on("console", lambda msg: print(f"BROWSER: {msg.text}"))

        try:
            await page.goto("http://localhost:8000", timeout=30000)
            await page.wait_for_selector("canvas", timeout=10000)

            # The panel has id="gesture-panel"
            # The button has id="gesture-btn"
            await page.locator("#gesture-btn").click()

            # Wait for it to have the "visible" class
            await page.wait_for_selector("#gesture-panel.visible", timeout=10000)

            print("Successfully loaded the page and opened the gesture panel.")

            # Take a final screenshot
            import os
            os.makedirs("verification_final", exist_ok=True)
            await page.screenshot(path="verification_final/final_verification.png")

        except Exception as e:
            print(f"Error during verification: {e}")

        finally:
            await browser.close()

if __name__ == "__main__":
    asyncio.run(run())
