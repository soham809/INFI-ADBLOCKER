const { chromium } = require('playwright');

async function testExtension() {
  console.log('Starting Chrome with extension...');
  
  const browser = await chromium.launch({
    headless: false,
    args: [
      `--disable-extensions-except=${process.cwd()}`,
      `--load-extension=${process.cwd()}`,
      '--no-first-run',
      '--no-default-browser-check'
    ]
  });
  
  const context = await browser.newContext();
  const page = await context.newPage();
  
  // Listen for console messages
  page.on('console', msg => {
    if (msg.type() === 'error') {
      console.log(`[ERROR] ${msg.text()}`);
    } else if (msg.type() === 'log') {
      console.log(`[LOG] ${msg.text()}`);
    }
  });
  
  // Listen for page errors
  page.on('pageerror', error => {
    console.log(`[PAGE ERROR] ${error.message}`);
  });
  
  console.log('Navigating to YouTube Shorts...');
  await page.goto('https://www.youtube.com/shorts', { waitUntil: 'networkidle', timeout: 30000 });
  
  // Wait for page to load
  await page.waitForTimeout(3000);
  
  // Check if extension is loaded
  const extensionLoaded = await page.evaluate(() => {
    return typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.id;
  });
  console.log(`Extension loaded: ${extensionLoaded}`);
  
  // Check for extension scripts
  const hasInfiScript = await page.evaluate(() => {
    const scripts = document.querySelectorAll('script');
    for (const script of scripts) {
      if (script.textContent && script.textContent.includes('Infi-Shield')) {
        return true;
      }
    }
    return false;
  });
  console.log(`Infi-Shield script present: ${hasInfiScript}`);
  
  // Check for custom styles
  const hasCustomStyles = await page.evaluate(() => {
    return document.querySelectorAll('style[id*="infi"]').length > 0;
  });
  console.log(`Custom styles present: ${hasCustomStyles}`);
  
  // Check localStorage bypass flag
  const bypassFlag = await page.evaluate(() => {
    try {
      return window.localStorage.getItem('__infi_ab');
    } catch (e) {
      return 'error';
    }
  });
  console.log(`Bypass flag: ${bypassFlag}`);
  
  // Scroll through some Shorts and look for ads
  console.log('\n--- Scrolling through Shorts to find ads ---');
  
  for (let i = 0; i < 10; i++) {
    await page.waitForTimeout(1000);
    
    // Check current page content
    const pageInfo = await page.evaluate(() => {
      const path = window.location.pathname;
      const url = window.location.href;
      
      const shortsPlayer = document.getElementById('shorts-player');
      const moviePlayer = document.getElementById('movie_player');
      const mainVideo = document.querySelector('video.html5-main-video, video');
      
      const adSlotRenderers = document.querySelectorAll('ytd-ad-slot-renderer');
      const reels = document.querySelectorAll('ytd-reel-video-renderer');
      const sponsoredLabels = document.querySelectorAll('[aria-label*="Sponsored" i]');
      
      const playerClasses = shortsPlayer ? Array.from(shortsPlayer.classList) : [];
      
      return {
        path,
        url,
        shortsPlayerExists: !!shortsPlayer,
        playerClasses,
        adSlotRenderersCount: adSlotRenderers.length,
        reelsCount: reels.length,
        sponsoredLabelsCount: sponsoredLabels.length,
        hasSponsoredReel: reels.length > 0 && Array.from(reels).some(r => 
          r.querySelector('[aria-label*="Sponsored" i]') || 
          r.querySelector('ytd-ad-slot-renderer')
        )
      };
    });
    
    console.log(`\nScroll ${i + 1}:`);
    console.log(`  URL: ${pageInfo.url}`);
    console.log(`  Sponsored labels: ${pageInfo.sponsoredLabelsCount}`);
    console.log(`  Ad slot renderers: ${pageInfo.adSlotRenderersCount}`);
    console.log(`  Reels: ${pageInfo.reelsCount}`);
    console.log(`  Has sponsored reel: ${pageInfo.hasSponsoredReel}`);
    
    // If we found a sponsored ad, take a screenshot
    if (pageInfo.hasSponsoredReel || pageInfo.sponsoredLabelsCount > 0) {
      console.log('\n*** FOUND SPONSORED CONTENT - Taking screenshot ***');
      await page.screenshot({ path: 'screenshots/playtest-ad-found.png', fullPage: true });
      
      // Check if it's hidden by the extension
      const isHidden = await page.evaluate(() => {
        const sponsored = document.querySelector('[aria-label*="Sponsored" i]');
        if (!sponsored) return 'no-sponsored-element';
        const rect = sponsored.getBoundingClientRect();
        return rect.width === 0 && rect.height === 0 ? 'hidden' : 'visible';
      });
      console.log(`  Ad visibility: ${isHidden}`);
    }
    
    // Scroll down
    await page.keyboard.press('ArrowDown');
    await page.waitForTimeout(500);
  }
  
  // Final screenshot
  await page.screenshot({ path: 'screenshots/playtest-final.png', fullPage: true });
  
  await browser.close();
  console.log('\nTest complete. Check screenshots/ for results.');
}

testExtension().catch(err => {
  console.error('Test failed:', err);
  process.exit(1);
});
