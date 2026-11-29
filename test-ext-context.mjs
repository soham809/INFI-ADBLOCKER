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

// Get the background page (service worker)
const contexts = await browser.serviceWorkers();
console.log('Service workers:', contexts.length);

for (const sw of contexts) {
    console.log('Service worker URL:', sw.url());
    
    // Evaluate in the service worker context
    const bgResult = await sw.evaluate(() => {
        return {
            hasChrome: typeof chrome !== 'undefined',
            runtimeId: chrome?.runtime?.id || 'no_id',
            extensionName: chrome?.runtime?.getManifest?.()?.name || 'unknown',
            extensionVersion: chrome?.runtime?.getManifest?.()?.version || 'unknown',
            permissions: chrome?.runtime?.getManifest?.()?.permissions || []
        };
    }).catch(err => {
        console.log('SW eval error:', err.message);
        return null;
    });
    
    if (bgResult) {
        console.log('Background page result:', JSON.stringify(bgResult, null, 2));
    }
}

// Also check for any extension pages
const allPages = await browser.pages();
console.log('\nAll pages:');
for (const p of allPages) {
    console.log(' -', p.url().substring(0, 80), '|', p.title().substring(0, 40));
    
    // Try to check if chrome is available on this page
    try {
        const result = await p.evaluate(() => {
            return {
                hasChrome: typeof chrome !== 'undefined',
                runtimeId: chrome?.runtime?.id || 'no_runtime_in_page'
            };
        });
        if (result.hasChrome) {
            console.log('   ✓ chrome available, ID:', result.runtimeId.substring(0, 20));
        }
    } catch (e) {
        // chrome might not be accessible from this context
    }
}

await browser.close();
console.log('\nDone');
