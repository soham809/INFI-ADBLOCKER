import { chromium } from 'playwright';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const EXT_DIR = __dirname;

console.log('Extension directory:', EXT_DIR);

const browser = await chromium.launch({
    headless: true,
    args: [
        '--disable-gpu',
        `--load-extension=${EXT_DIR}`,
        '--no-first-run',
        '--no-default-browser-check'
    ]
});

const page = await browser.newPage();

// Navigate to a simple page first just to check if extension works
await page.goto('https://example.com', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(2000);

// Check if chrome is available
const chromeCheck = await page.evaluate(() => {
    return {
        hasChrome: typeof chrome !== 'undefined',
        runtimeId: chrome?.runtime?.id || 'NO_RUNTIME',
        manifest: chrome?.runtime?.getManifest ? chrome.runtime.getManifest() : null
    };
});

console.log('\n=== Chrome check on example.com ===');
console.log(JSON.stringify(chromeCheck, null, 2));

// Now navigate to YouTube
await page.goto('https://www.youtube.com/shorts', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(8000);

console.log('\n=== Now checking on YouTube Shorts ===');

const ytCheck = await page.evaluate(() => {
    return {
        hasChrome: typeof chrome !== 'undefined',
        runtimeId: chrome?.runtime?.id || 'NO_RUNTIME',
        reelCount: document.querySelectorAll('ytd-reel-video-renderer').length,
        adSlotCount: document.querySelectorAll('ytd-ad-slot-renderer').length,
        promotedSparklesCount: document.querySelectorAll('ytd-promoted-sparkles-web-renderer').length,
        sponsoredAriaLabels: document.querySelectorAll('[aria-label*="sponsored" i]').length,
        hasInfishield: !!document.querySelector('[data-infishield]')
    };
});

console.log(JSON.stringify(ytCheck, null, 2));

// Take screenshot
await page.screenshot({ path: join(__dirname, 'screenshots', 'extension-test.png'), fullPage: false });
console.log('\nScreenshot saved');

await browser.close();
console.log('\nDone');
