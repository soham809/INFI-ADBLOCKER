/**
 * Test script for the sponsored Shorts ad detection logic
 * This simulates the DOM environment and tests the detection functions
 */

// Mock DOM environment
const { JSDOM } = require('jsdom');

// Test cases
const testCases = [
  {
    name: 'Regular Short (no ad)',
    html: `
      <ytd-reel-video-renderer>
        <div class="video-container">
          <video></video>
        </div>
        <div class="metadata">
          <yt-formatted-string>Funny Cat Video</yt-formatted-string>
        </div>
      </ytd-reel-video-renderer>
    `,
    expected: { isAd: false, reason: 'no-ad-markers' }
  },
  {
    name: 'Sponsored Short with aria-label',
    html: `
      <ytd-reel-video-renderer>
        <div class="video-container">
          <video></video>
        </div>
        <div class="metadata">
          <div aria-label="Sponsored">Sponsored</div>
          <yt-formatted-string>PM Modi Campaign</yt-formatted-string>
        </div>
      </ytd-reel-video-renderer>
    `,
    expected: { isAd: true, reason: 'sponsored-aria-label' }
  },
  {
    name: 'Short with ad slot inside',
    html: `
      <ytd-reel-video-renderer>
        <div class="video-container">
          <video></video>
        </div>
        <ytd-ad-slot-renderer></ytd-ad-slot-renderer>
      </ytd-reel-video-renderer>
    `,
    expected: { isAd: true, reason: 'ad-slot-renderer' }
  },
  {
    name: 'Short with "Advertisement" text',
    html: `
      <ytd-reel-video-renderer>
        <div class="video-container">
          <video></video>
        </div>
        <yt-formatted-string>Advertisement</yt-formatted-string>
      </ytd-reel-video-renderer>
    `,
    expected: { isAd: true, reason: 'advertisement-text' }
  },
  {
    name: 'Sponsored Short with German label',
    html: `
      <ytd-reel-video-renderer>
        <div class="video-container">
          <video></video>
        </div>
        <div aria-label="Anzeige">Anzeige</div>
        <yt-formatted-string>Werbespot</yt-formatted-string>
      </ytd-reel-video-renderer>
    `,
    expected: { isAd: true, reason: 'german-anzeige' }
  },
  {
    name: 'In-feed ad layout inside reel',
    html: `
      <ytd-reel-video-renderer>
        <div class="video-container">
          <video></video>
        </div>
        <div class="ytd-in-feed-ad-layout-renderer"></div>
      </ytd-reel-video-renderer>
    `,
    expected: { isAd: true, reason: 'in-feed-ad-layout' }
  },
  {
    name: 'Spanish sponsored ad',
    html: `
      <ytd-reel-video-renderer>
        <div class="video-container">
          <video></video>
        </div>
        <yt-formatted-string>Publicidad</yt-formatted-string>
      </ytd-reel-video-renderer>
    `,
    expected: { isAd: true, reason: 'spanish-publicidad' }
  },
  {
    name: 'Short with multiple reels, one is sponsored',
    html: `
      <ytd-reel-video-renderer>
        <div class="video-container"><video></video></div>
        <yt-formatted-string>Funny Cat</yt-formatted-string>
      </ytd-reel-video-renderer>
      <ytd-reel-video-renderer>
        <div class="video-container"><video></video></div>
        <div aria-label="Sponsored">Sponsored</div>
        <yt-formatted-string>Ad Content</yt-formatted-string>
      </ytd-reel-video-renderer>
    `,
    expected: { isAd: true, reason: 'mixed-reels' }
  },
  {
    name: 'Empty reel (edge case)',
    html: `<ytd-reel-video-renderer></ytd-reel-video-renderer>`,
    expected: { isAd: false, reason: 'empty-reel' }
  }
];

// Simulate the detection functions from content.js
function currentReelIsSponsored(dom) {
  const SHORT_AD_MARKERS = [
    'ytd-ad-slot-renderer',
    '.ytd-in-feed-ad-layout-renderer',
    'ytd-paused-fullscreen-ads-companion-ad-renderer',
    '[aria-label*="Sponsored" i]'
  ].join(',');

  const SHORT_AD_LABEL = /^(sponsored|advertisement|anzeige|publicidad|publicit[eé]|propaganda|reklama|sponsorli)\b/i;

  const reels = dom.window.document.querySelectorAll('ytd-reel-video-renderer');
  
  for (const reel of reels) {
    // Check if this reel has ad markers inside it
    if (reel.querySelector(SHORT_AD_MARKERS)) return true;

    // Check for "Sponsored" text anywhere in the reel's visible UI
    const sponsoredLabels = reel.querySelectorAll('[aria-label*="Sponsored" i], [aria-label*="Advertisement" i], [aria-label*="Anzeige" i], [aria-label*="Publicidad" i]');
    if (sponsoredLabels.length > 0) return true;

    // Check text labels for sponsored/advertisement
    for (const label of reel.querySelectorAll('yt-formatted-string, #label, #text')) {
      const text = (label.textContent || '').trim();
      if (text.length > 0 && text.length <= 20 && SHORT_AD_LABEL.test(text)) return true;
    }

    // Check for sponsored badge elements
    const sponsoredBadges = reel.querySelectorAll('.ytd-video-metadata-container, [data-contents]');
    for (const badge of sponsoredBadges) {
      if (badge.textContent && SHORT_AD_LABEL.test(badge.textContent.trim())) return true;
    }
  }
  return false;
}

function reelHasAd(dom) {
  const SHORT_AD_MARKERS = [
    'ytd-ad-slot-renderer',
    '.ytd-in-feed-ad-layout-renderer',
    'ytd-paused-fullscreen-ads-companion-ad-renderer',
    '[aria-label*="Sponsored" i]'
  ].join(',');

  const SHORT_AD_LABEL = /^(sponsored|advertisement|anzeige|publicidad|publicit[eé]|propaganda|reklama|sponsorli)\b/i;

  const reels = dom.window.document.querySelectorAll('ytd-reel-video-renderer');
  for (const reel of reels) {
    if (reel.querySelector(SHORT_AD_MARKERS)) return true;
    for (const label of reel.querySelectorAll('yt-formatted-string, #label, #text')) {
      const text = (label.textContent || '').trim();
      if (text.length > 0 && text.length <= 18 && SHORT_AD_LABEL.test(text)) return true;
    }
  }
  return false;
}

// Run tests
console.log('=== Testing Sponsored Shorts Ad Detection ===\n');

let passed = 0;
let failed = 0;

for (const testCase of testCases) {
  const dom = new JSDOM(testCase.html);
  
  const detectedSponsored = currentReelIsSponsored(dom);
  const detectedReelHasAd = reelHasAd(dom);
  const isAd = detectedSponsored || detectedReelHasAd;
  
  const success = isAd === testCase.expected.isAd;
  
  if (success) {
    passed++;
    console.log(`✓ ${testCase.name}`);
    console.log(`  Expected: ${testCase.expected.isAd} (${testCase.expected.reason})`);
    console.log(`  Got: ${isAd} (sponsored: ${detectedSponsored}, reelHasAd: ${detectedReelHasAd})`);
  } else {
    failed++;
    console.log(`✗ ${testCase.name}`);
    console.log(`  Expected: ${testCase.expected.isAd} (${testCase.expected.reason})`);
    console.log(`  Got: ${isAd} (sponsored: ${detectedSponsored}, reelHasAd: ${detectedReelHasAd})`);
  }
  console.log('');
}

console.log(`\n=== Results: ${passed} passed, ${failed} failed ===`);

process.exit(failed > 0 ? 1 : 0);
