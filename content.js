/**
 * Infi-Shield AdBlocker Pro - ISOLATED-world controller.
 * YouTube watch-ad hyper-skipper, active-reel Shorts scroller, cosmetic
 * cleaner, storage sync, and interactive element zapper.
 */

(function () {
  'use strict';

  var currentDomain = window.location.hostname.replace(/^www\./, '').toLowerCase();
  var IS_YOUTUBE = /(^|\.)youtube\.com$/i.test(window.location.hostname);

  var isMasterEnabled = true;
  var isWhitelisted = false;
  var isBypassed = false;
  var protectionInitialized = false;

  // Watch player state
  var watchInterval = null;
  var watchObserver = null;
  var observedPlayer = null;
  var watchAdActive = false;
  var watchSaved = null;
  var watchLastVideo = null;
  var watchLastClickAt = 0;
  var watchObserverTick = 0;

  // Shorts state
  var shortsInterval = null;
  var shortsObserver = null;
  var shortsObservedRoot = null;
  var shortsObserverTick = 0;
  var shortsLastKey = '';
  var shortsLastAdvanceAt = 0;
  var shortsFallbackTimer = null;
  var shortsMuteState = null;
  var shortsCountedKey = '';

  // Generic cleaner state
  var cleanerObserver = null;
  var cleanerQueue = new Set();
  var cleanerFrame = 0;
  var cleanerDomReadyHandler = null;

  // Zapper state
  var zapperActive = false;
  var currentHighlightedEl = null;
  var zapperBadgeEl = null;

  var SCAN_CAP = 400;

  function readLocalBypass() {
    try { return window.localStorage.getItem('__infi_ab') === '1'; } catch (err) { return false; }
  }

  function setPausedAttribute(paused) {
    var root = document.documentElement;
    if (!root) return;
    if (paused) root.setAttribute('data-infi-paused', 'true');
    else root.removeAttribute('data-infi-paused');
  }

  function safeSendMessage(message, callback) {
    if (typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.id) return;
    try {
      chrome.runtime.sendMessage(message, function (response) {
        if (chrome.runtime.lastError) return;
        if (typeof callback === 'function') callback(response);
      });
    } catch (err) {}
  }

  /* ----------------------------------------------------------------------- *
   * Redirect shield notice
   *
   * The MAIN-world guard blocks a popup/click/location redirect before it
   * starts and fires a DOM event (MAIN world cannot reach chrome.runtime).
   * This isolated-world listener owns the user-visible feedback and telemetry.
   * ----------------------------------------------------------------------- */

  var redirectToastTimer = null;

  function showRedirectToast() {
    if (window.top !== window.self) return;
    var existing = document.getElementById('__infi_redirect_toast');
    if (existing) existing.remove();

    var toast = document.createElement('div');
    toast.id = '__infi_redirect_toast';
    toast.className = '__infi_shield_toast';
    toast.textContent = 'Infi-Shield blocked a betting/spam redirect.';
    (document.body || document.documentElement).appendChild(toast);

    if (redirectToastTimer) clearTimeout(redirectToastTimer);
    redirectToastTimer = setTimeout(function () {
      toast.remove();
      redirectToastTimer = null;
    }, 3500);
  }

  window.addEventListener('__infi_redirect_blocked', function () {
    showRedirectToast();
    safeSendMessage({ action: 'INCREMENT_REDIRECT_BLOCKED' });
  }, true);

  function applyCustomFilters() {
    if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) return;
    chrome.storage.local.get(['customFilters'], function (result) {
      if (chrome.runtime.lastError) return;
      var allFilters = result.customFilters || {};
      var domainSelectors = allFilters[currentDomain] || [];
      var styleEl = document.getElementById('__infi_custom_filters');

      if (domainSelectors.length === 0) {
        if (styleEl) styleEl.remove();
        return;
      }
      if (!styleEl) {
        styleEl = document.createElement('style');
        styleEl.id = '__infi_custom_filters';
        (document.head || document.documentElement).appendChild(styleEl);
      }
      styleEl.textContent = domainSelectors.join(',\n') +
        ' { display: none !important; opacity: 0 !important; pointer-events: none !important; }';
    });
  }

  function syncStateWithStorage() {
    if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) {
      applyProtectionState();
      return;
    }

    chrome.storage.local.get(['isMasterEnabled', 'whitelistedDomains'], function (result) {
      if (chrome.runtime.lastError) {
        applyProtectionState();
        return;
      }
      isMasterEnabled = result.isMasterEnabled !== false;
      var whitelist = result.whitelistedDomains || [];
      isWhitelisted = whitelist.indexOf(currentDomain) !== -1;
      isBypassed = false;
      applyProtectionState();
      applyCustomFilters();
    });
  }

  function applyProtectionState() {
    var shouldProtect = isMasterEnabled && !isWhitelisted && !isBypassed;
    setPausedAttribute(!shouldProtect);
    if (shouldProtect) initProtection();
    else teardownProtection();
  }

  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.onChanged) {
    chrome.storage.onChanged.addListener(function (changes, area) {
      if (area !== 'local') return;
      if (changes.isMasterEnabled) isMasterEnabled = changes.isMasterEnabled.newValue !== false;
      if (changes.whitelistedDomains) {
        var list = changes.whitelistedDomains.newValue || [];
        isWhitelisted = list.indexOf(currentDomain) !== -1;
      }
      if (changes.isMasterEnabled || changes.whitelistedDomains) {
        isBypassed = false;
        applyProtectionState();
      }
      if (changes.customFilters) applyCustomFilters();
    });
  }

  /* ----------------------------------------------------------------------- *
   * Shared synthetic click sequence
   * ----------------------------------------------------------------------- */

  function eventCenter(el) {
    try {
      var rect = el.getBoundingClientRect();
      return {
        x: rect.left + (rect.width || 0) / 2,
        y: rect.top + (rect.height || 0) / 2
      };
    } catch (err) {
      return { x: 0, y: 0 };
    }
  }

  function dispatchClickSequence(el) {
    if (!el || typeof el.dispatchEvent !== 'function') return false;
    if (el.disabled) return false;

    var point = eventCenter(el);
    var base = {
      bubbles: true,
      cancelable: true,
      composed: true,
      view: window,
      clientX: point.x,
      clientY: point.y,
      screenX: point.x,
      screenY: point.y,
      button: 0,
      detail: 1
    };

    function fire(type, mouseOnly, buttons) {
      var init = Object.assign({}, base, { buttons: buttons });
      try {
        if (!mouseOnly && typeof PointerEvent === 'function') {
          el.dispatchEvent(new PointerEvent(type, Object.assign({}, init, {
            pointerId: 1,
            pointerType: 'mouse',
            isPrimary: true,
            width: 1,
            height: 1
          })));
        } else {
          el.dispatchEvent(new MouseEvent(type, init));
        }
      } catch (err) {}
    }

    fire('pointerdown', false, 1);
    fire('mousedown', true, 1);
    fire('pointerup', false, 0);
    fire('mouseup', true, 0);
    fire('click', true, 0);
    return true;
  }

  /* ----------------------------------------------------------------------- *
   * YouTube watch-player hyper-skipper
   * ----------------------------------------------------------------------- */

  var WATCH_SKIP_SELECTORS = [
    '.ytp-skip-ad-button',
    '.ytp-ad-skip-button-modern',
    '.ytp-ad-skip-button-slot button',
    '.ytp-ad-skip-button',
    '.ytp-ad-overlay-close-button'
  ];

  function getWatchPlayer() {
    return document.getElementById('movie_player') ||
      document.querySelector('.html5-video-player');
  }

  function getWatchVideo(player) {
    return player ? player.querySelector('video.html5-main-video, video') : null;
  }

  function isWatchAdShowing(player) {
    if (!player) return false;
    return player.classList.contains('ad-showing') ||
      player.classList.contains('ad-interrupting') ||
      Boolean(player.querySelector('.ytp-ad-player-overlay-layout'));
  }

  function saveWatchPlayback(video) {
    var rate = Number(video.playbackRate);
    if (!Number.isFinite(rate) || rate <= 0 || rate > 2) rate = 1;
    watchSaved = {
      muted: Boolean(video.muted),
      volume: Number.isFinite(video.volume) ? video.volume : 1,
      playbackRate: rate
    };
  }

  function restoreWatchState() {
    var video = watchLastVideo;
    if (!video || !video.isConnected) {
      var player = getWatchPlayer();
      video = getWatchVideo(player) || watchLastVideo;
    }
    if (video && watchSaved) {
      try {
        video.muted = watchSaved.muted;
        video.volume = watchSaved.volume;
        video.playbackRate = watchSaved.playbackRate;
      } catch (err) {}
    }
    watchAdActive = false;
    watchSaved = null;
    watchLastVideo = null;
  }

  function forceWatchAdSkip(player, video) {
    if (!player || !video) return;

    try { video.muted = true; } catch (err) {}
    try { video.playbackRate = 16.0; } catch (err) {}

    if (Number.isFinite(video.duration) && video.duration > 0.5) {
      var target = Math.max(0, video.duration - 0.15);
      try {
        if (!Number.isFinite(video.currentTime) || video.currentTime < target - 0.25) {
          video.currentTime = target;
        }
      } catch (err) {}
    }

    var now = Date.now();
    if (now - watchLastClickAt < 250) return;
    watchLastClickAt = now;

    WATCH_SKIP_SELECTORS.forEach(function (selector) {
      var buttons = player.querySelectorAll(selector);
      for (var i = 0; i < buttons.length; i++) dispatchClickSequence(buttons[i]);
    });
  }

  function ensureWatchObserver() {
    var player = getWatchPlayer();
    if (!player) return;
    if (watchObserver && observedPlayer === player) return;

    if (watchObserver) watchObserver.disconnect();
    observedPlayer = player;
    watchObserver = new MutationObserver(function () {
      var now = Date.now();
      if (now - watchObserverTick < 50) return;
      watchObserverTick = now;
      handleWatchAd();
    });
    watchObserver.observe(player, {
      attributes: true,
      attributeFilter: ['class'],
      childList: true,
      subtree: true
    });
  }

  /* ----------------------------------------------------------------------- *
   * YouTube playback-error recovery
   *
   * Error 282054944 is YouTube refusing player data it considers tampered
   * with. Editing the payload again cannot fix that, so on detection we set a
   * 12-hour pause flag that the MAIN-world sanitizer reads on the next load
   * (serving YouTube's untouched payload) and reload exactly once. A reload
   * guard prevents loops, and the DOM hyper-skipper keeps working regardless.
   * ----------------------------------------------------------------------- */

  var PLAYBACK_ERROR_CODE = '282054944';
  var YT_SANITIZER_PAUSE_KEY = '__infi_yt_pause';
  var YT_SANITIZER_PAUSE_MS = 12 * 60 * 60 * 1000;
  var playbackErrorRecoveryTimer = null;

  function isYtSanitizerPaused() {
    try {
      return Number(window.localStorage.getItem(YT_SANITIZER_PAUSE_KEY) || 0) > Date.now();
    } catch (err) {
      return false;
    }
  }

  function pauseYtSanitizer() {
    try {
      window.localStorage.setItem(YT_SANITIZER_PAUSE_KEY, String(Date.now() + YT_SANITIZER_PAUSE_MS));
    } catch (err) {}
  }

  function findBlockedPlaybackError() {
    var candidates = document.querySelectorAll('.ytp-error, yt-playability-error-supported-renderers');
    for (var i = 0; i < candidates.length; i++) {
      var text = candidates[i].textContent || '';
      if (text.indexOf(PLAYBACK_ERROR_CODE) !== -1) return candidates[i];
    }
    return null;
  }

  function maybeRecoverFromBlockedPlayback() {
    if (!IS_YOUTUBE || playbackErrorRecoveryTimer) return;
    if (!findBlockedPlaybackError()) return;

    var alreadyPaused = isYtSanitizerPaused();
    pauseYtSanitizer();

    // The payload on this page was already untouched (or playback may recover
    // on its own). Do not reload in a loop.
    if (alreadyPaused) return;

    playbackErrorRecoveryTimer = setTimeout(function () {
      playbackErrorRecoveryTimer = null;
      if (!protectionInitialized || !IS_YOUTUBE) return;
      if (!findBlockedPlaybackError()) return;

      // Let YouTube's own ad timer finish first (a blocked ad sometimes
      // recovers on its own after a few seconds).
      var video = document.querySelector('video.html5-main-video, video');
      if (video && !video.paused && video.readyState >= 3) return;

      var lastReload = 0;
      try { lastReload = Number(sessionStorage.getItem('__infi_error_reload_at') || 0); } catch (err) {}
      if (lastReload && Date.now() - lastReload < 60 * 1000) return;

      try { sessionStorage.setItem('__infi_error_reload_at', String(Date.now())); } catch (err) {}
      try { window.location.reload(); } catch (err) {}
    }, 2500);
  }

  function handleWatchAd() {
    if (!protectionInitialized) return;
    maybeRecoverFromBlockedPlayback();
    ensureWatchObserver();

    var player = getWatchPlayer();
    if (!player) {
      if (watchAdActive) restoreWatchState();
      return;
    }

    var video = getWatchVideo(player);
    if (!video) {
      if (watchAdActive) restoreWatchState();
      return;
    }

    if (isWatchAdShowing(player)) {
      if (!watchAdActive) {
        saveWatchPlayback(video);
        watchAdActive = true;
        safeSendMessage({ action: 'INCREMENT_YT_ADS' });
      }
      watchLastVideo = video;
      forceWatchAdSkip(player, video);
    } else if (watchAdActive) {
      restoreWatchState();
    }
  }

  /* ----------------------------------------------------------------------- *
   * YouTube Shorts active-reel scroller
   * ----------------------------------------------------------------------- */

  var SHORT_BADGE_RE = /^(sponsored|advertisement|प्रायोजित|anzeige|publicidad)$/i;
  var reelKeys = new WeakMap();
  var reelSequence = 0;

  function isShortsPage() {
    return /(^|\/)shorts(\/|$)/.test(window.location.pathname);
  }

  function getActiveReel() {
    return document.querySelector('ytd-reel-video-renderer[is-active]');
  }

  function getShortsPlayer() {
    return document.getElementById('shorts-player');
  }

  function getReelVideo(reel) {
    if (reel) {
      var inside = reel.querySelector('video');
      if (inside) return inside;
    }
    var player = getShortsPlayer();
    return player ? player.querySelector('video') : null;
  }

  function reelKey(reel) {
    if (!reel) return 'shorts-player-ad';
    var cached = reelKeys.get(reel);
    if (cached) return cached;

    var key = '';
    var link = reel.querySelector('a[href*="/shorts/"]');
    if (link) key = link.href.split('?')[0];
    if (!key) {
      var video = reel.querySelector('video');
      if (video && video.currentSrc) key = video.currentSrc.split('?')[0];
    }
    if (!key) key = 'reel-' + (++reelSequence);

    reelKeys.set(reel, key);
    return key;
  }

  function reelIsSponsored(reel) {
    if (!reel) return false;

    if (reel.querySelector('ytd-ad-slot-renderer')) return true;
    if (reel.querySelector('.ytd-in-feed-ad-layout-renderer, ytd-in-feed-ad-layout-renderer')) return true;
    if (reel.querySelector('[aria-label*="Sponsored" i]')) return true;

    var badges = reel.querySelectorAll('badge-shape .yt-badge-shape__text, .yt-badge-shape__text');
    for (var i = 0; i < badges.length; i++) {
      var text = (badges[i].textContent || '').trim();
      if (SHORT_BADGE_RE.test(text)) return true;
    }
    return false;
  }

  function muteShortsVideo(video) {
    if (!video) return;
    if (!shortsMuteState || shortsMuteState.video !== video) {
      restoreShortsMute();
      shortsMuteState = {
        video: video,
        previousMuted: Boolean(video.muted),
        previousVolume: Number.isFinite(video.volume) ? video.volume : 1
      };
    }
    try { video.muted = true; } catch (err) {}
  }

  function restoreShortsMute() {
    if (!shortsMuteState) return;
    var video = shortsMuteState.video;
    if (video) {
      try {
        video.muted = shortsMuteState.previousMuted;
        video.volume = shortsMuteState.previousVolume;
      } catch (err) {}
    }
    shortsMuteState = null;
  }

  function scrollShortsDown() {
    var inner = document.getElementById('shorts-inner-container');
    if (!inner) return;
    var delta = inner.clientHeight || window.innerHeight || 1;
    try { inner.scrollTop = Math.max(0, inner.scrollTop + delta); } catch (err) {}
  }

  function advanceShortsReel(reel, key) {
    var now = Date.now();
    if (key === shortsLastKey && now - shortsLastAdvanceAt < 600) return;
    shortsLastKey = key;
    shortsLastAdvanceAt = now;

    var navButton = document.querySelector('#navigation-button-down button, button[aria-label="Next video"]');
    var clicked = navButton ? dispatchClickSequence(navButton) : false;

    if (shortsFallbackTimer) {
      clearTimeout(shortsFallbackTimer);
      shortsFallbackTimer = null;
    }
    if (!clicked) {
      scrollShortsDown();
      return;
    }

    shortsFallbackTimer = setTimeout(function () {
      shortsFallbackTimer = null;
      if (!reel || !reel.isConnected) return;
      var active = getActiveReel();
      if (active !== reel) return;
      if (reelKey(active) !== key) return;
      var player = getShortsPlayer();
      var stillAd = reelIsSponsored(active) ||
        Boolean(player && player.classList.contains('ad-showing'));
      if (stillAd) scrollShortsDown();
    }, 180);
  }

  function handleShortsAds() {
    if (!protectionInitialized || !IS_YOUTUBE || !isShortsPage()) {
      restoreShortsMute();
      return;
    }

    ensureShortsObserver();

    var player = getShortsPlayer();
    var playerAd = Boolean(player && player.classList.contains('ad-showing'));
    var reel = getActiveReel();
    var sponsored = playerAd || reelIsSponsored(reel);

    if (!sponsored) {
      restoreShortsMute();
      return;
    }

    var video = getReelVideo(reel) || (player ? player.querySelector('video') : null);
    if (video) muteShortsVideo(video);

    if (reel) {
      var key = reelKey(reel);
      if (key !== shortsCountedKey) {
        shortsCountedKey = key;
        safeSendMessage({ action: 'INCREMENT_YT_ADS' });
      }
      advanceShortsReel(reel, key);
    } else if (playerAd) {
      advanceShortsReel(null, 'shorts-player-ad');
    }
  }

  function ensureShortsObserver() {
    var root = document.getElementById('shorts-inner-container') ||
      document.querySelector('ytd-shorts');
    if (!root) return;
    if (shortsObserver && shortsObservedRoot === root) return;

    if (shortsObserver) shortsObserver.disconnect();
    shortsObservedRoot = root;
    shortsObserver = new MutationObserver(function () {
      var now = Date.now();
      if (now - shortsObserverTick < 80) return;
      shortsObserverTick = now;
      handleShortsAds();
    });
    shortsObserver.observe(root, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['is-active', 'class', 'aria-label']
    });
  }

  /* ----------------------------------------------------------------------- *
   * YouTube enforcement modal neutralizer and engine lifecycle
   * ----------------------------------------------------------------------- */

  function dismissAntiAdblockModal() {
    var modal = document.querySelector('ytd-enforcement-message-view-model');
    if (!modal) return;

    var dialog = modal.closest('tp-yt-paper-dialog');
    if (dialog) dialog.remove();
    else modal.remove();

    document.querySelectorAll('tp-yt-iron-overlay-backdrop').forEach(function (backdrop) {
      backdrop.remove();
    });
    if (document.body) document.body.classList.remove('ytd-modal-open');

    var video = document.querySelector('video.html5-main-video');
    if (video && video.paused) {
      try { video.play().catch(function () {}); } catch (err) {}
    }
  }

  var youtubeEngineStarted = false;
  var youtubeNavigationBound = false;
  var youtubeDomObserver = null;

  function onYoutubeNavigate() {
    if (!protectionInitialized) return;
    restoreWatchState();
    restoreShortsMute();
    shortsCountedKey = '';
    shortsLastKey = '';
    if (shortsFallbackTimer) {
      clearTimeout(shortsFallbackTimer);
      shortsFallbackTimer = null;
    }
    handleWatchAd();
    handleShortsAds();
    dismissAntiAdblockModal();
  }

  function startYouTubeEngine() {
    if (youtubeEngineStarted) return;
    youtubeEngineStarted = true;

    if (!watchInterval) watchInterval = setInterval(handleWatchAd, 100);
    if (!shortsInterval) shortsInterval = setInterval(handleShortsAds, 150);

    if (!youtubeNavigationBound) {
      youtubeNavigationBound = true;
      window.addEventListener('yt-navigate-finish', onYoutubeNavigate);
    }

    if (!youtubeDomObserver) {
      youtubeDomObserver = new MutationObserver(function (mutations) {
        for (var i = 0; i < mutations.length; i++) {
          var added = mutations[i].addedNodes;
          for (var j = 0; j < added.length; j++) {
            var node = added[j];
            if (node.nodeType !== Node.ELEMENT_NODE) continue;
            if (node.matches && node.matches('ytd-enforcement-message-view-model, tp-yt-paper-dialog')) {
              dismissAntiAdblockModal();
              break;
            }
            if (node.querySelector && node.querySelector('ytd-enforcement-message-view-model')) {
              dismissAntiAdblockModal();
              break;
            }
          }
        }
      });
      youtubeDomObserver.observe(document.body || document.documentElement, {
        childList: true,
        subtree: true
      });
    }

    dismissAntiAdblockModal();
    handleWatchAd();
    handleShortsAds();
  }

  function stopYouTubeEngine() {
    youtubeEngineStarted = false;
    if (watchInterval) {
      clearInterval(watchInterval);
      watchInterval = null;
    }
    if (shortsInterval) {
      clearInterval(shortsInterval);
      shortsInterval = null;
    }
    if (watchObserver) {
      watchObserver.disconnect();
      watchObserver = null;
    }
    if (shortsObserver) {
      shortsObserver.disconnect();
      shortsObserver = null;
    }
    if (youtubeDomObserver) {
      youtubeDomObserver.disconnect();
      youtubeDomObserver = null;
    }
    if (shortsFallbackTimer) {
      clearTimeout(shortsFallbackTimer);
      shortsFallbackTimer = null;
    }
    if (playbackErrorRecoveryTimer) {
      clearTimeout(playbackErrorRecoveryTimer);
      playbackErrorRecoveryTimer = null;
    }
    observedPlayer = null;
    shortsObservedRoot = null;
    restoreWatchState();
    restoreShortsMute();
  }

  /* ----------------------------------------------------------------------- *
   * General cosmetic DOM cleaner
   * ----------------------------------------------------------------------- */

  var AD_TOKEN = /(?:^|[^a-z0-9])(?:ad|ads|adv|advert|advertisement|adserver|adsense|adslot|adunit|adframe|adbox|adx|googleads|doubleclick|googlesyndication|taboola|outbrain|popunder|skyscraper|smarttag|trc_rbox|trc_related)(?:[^a-z0-9]|$)/i;
  var AD_ATTR = /^(?:data|js)-(?:ad|ads|adv|advert|dfp|gpt|doubleclick)(?:[^a-z0-9]|$)/i;
  var AD_SRC = /doubleclick|googlesyndication|googleadservices|amazon-adsystem|adsafeprotected|taboola|outbrain|adnxs|pagead|show_ads|adframe|smarttag|\/ads\/|\/adx\/|banner_ad/i;
  var BAIT_SLOT = /adsbygoogle|div-gpt-ad|google_ads_iframe/i;

  var BAIT_SELECTOR = [
    '.ad-banner', '.ad-box', '.ad-container', '.ad-placeholder', '.ad-slot',
    '.ad-unit', '.ad-wrapper', '.adsbox', '.text-ad', 'ins.adsbygoogle',
    '[data-ad-client]', '[data-ad-slot]', '[data-google-query-id]',
    '[class*="pub_300x250"]', '[id*="pub_300x250"]', 'div[id^="aswift_"]'
  ].join(',');

  var CLEAN_SELECTORS = [
    'amp-ad',
    'amp-embed',
    'amp-story-auto-ads',
    'iframe[src*="doubleclick.net"]',
    'iframe[src*="googlesyndication.com"]',
    'iframe[src*="taboola.com"]',
    'iframe[src*="outbrain.com"]',
    'iframe[src*="amazon-adsystem.com"]',
    'iframe[src*="adsafeprotected.com"]',
    '[aria-label="Advertisement"]',
    '.trc_related_container',
    '.taboola-loader',
    '.OUTBRAIN'
  ].join(',');

  function classOf(el) {
    return typeof el.className === 'string' ? el.className : '';
  }

  function isBaitLike(el) {
    try { return Boolean(el && el.matches && el.matches(BAIT_SELECTOR)); } catch (err) { return false; }
  }

  function isBaitSlot(el) {
    return el.tagName === 'INS' ||
      el.hasAttribute('data-ad-client') ||
      el.hasAttribute('data-ad-slot') ||
      BAIT_SLOT.test(el.id || '') ||
      BAIT_SLOT.test(classOf(el));
  }

  function looksLikeAd(el) {
    if (!el || el.nodeType !== Node.ELEMENT_NODE) return false;
    var tag = el.tagName;
    if (tag === 'HTML' || tag === 'BODY' || tag === 'HEAD' || tag === 'VIDEO' || tag === 'AUDIO') return false;
    if (isBaitLike(el) || isBaitSlot(el)) return false;
    if (/^(AMP-AD|AMP-EMBED|AMP-STORY-AUTO-ADS)$/.test(tag)) return true;

    for (var i = 0; i < el.attributes.length; i++) {
      if (AD_ATTR.test(el.attributes[i].name)) return true;
    }
    if (AD_TOKEN.test(el.id || '') || AD_TOKEN.test(classOf(el))) return true;
    if ((tag === 'IFRAME' || tag === 'EMBED') && AD_SRC.test(el.getAttribute('src') || '')) return true;
    return false;
  }

  function drivesContent(el) {
    return el.querySelector('video, audio, iframe[src*="youtube.com"], iframe[src*="vimeo.com"], #movie_player') !== null;
  }

  function collapse(el) {
    if (!el || el.classList.contains('__infi_hidden')) return;
    if (isBaitLike(el) || drivesContent(el)) return;

    el.classList.add('__infi_hidden');
    var parent = el.parentElement;
    for (var depth = 0; parent && depth < 2; depth++) {
      var live = 0;
      for (var i = 0; i < parent.children.length; i++) {
        if (!parent.children[i].classList.contains('__infi_hidden')) live++;
      }
      if (live !== 0 || drivesContent(parent)) break;
      parent.classList.add('__infi_hidden');
      parent = parent.parentElement;
    }
  }

  function scanSubtree(node) {
    if (!node || !node.isConnected) return;
    if (looksLikeAd(node)) collapse(node);
    node.querySelectorAll(CLEAN_SELECTORS).forEach(collapse);

    var named = node.querySelectorAll('[id], [class]');
    if (named.length > SCAN_CAP) return;
    for (var i = 0; i < named.length; i++) {
      if (named[i].classList.contains('__infi_hidden')) continue;
      if (looksLikeAd(named[i])) collapse(named[i]);
    }
  }

  function flushScan() {
    cleanerFrame = 0;
    var nodes = Array.from(cleanerQueue);
    cleanerQueue.clear();
    nodes.forEach(scanSubtree);
  }

  function queueScan(node) {
    if (node && node.nodeType === Node.ELEMENT_NODE) cleanerQueue.add(node);
  }

  function startGenericEngine() {
    if (!document.documentElement) return;
    if (!cleanerObserver) {
      cleanerObserver = new MutationObserver(function (mutations) {
        for (var i = 0; i < mutations.length; i++) {
          var mutation = mutations[i];
          if (mutation.type === 'childList') {
            mutation.addedNodes.forEach(queueScan);
          } else if (mutation.type === 'attributes' && looksLikeAd(mutation.target)) {
            collapse(mutation.target);
          }
        }
        if (!cleanerFrame) cleanerFrame = requestAnimationFrame(flushScan);
      });
      cleanerObserver.observe(document.documentElement, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['class', 'id', 'src', 'data-ad-client', 'data-ad-slot', 'aria-label']
      });
    }

    document.querySelectorAll(CLEAN_SELECTORS).forEach(collapse);
    if (document.body) {
      scanSubtree(document.body);
    } else if (!cleanerDomReadyHandler) {
      cleanerDomReadyHandler = function () {
        cleanerDomReadyHandler = null;
        if (protectionInitialized && document.body) scanSubtree(document.body);
      };
      document.addEventListener('DOMContentLoaded', cleanerDomReadyHandler, { once: true });
    }
  }

  function stopGenericEngine() {
    if (cleanerObserver) {
      cleanerObserver.disconnect();
      cleanerObserver = null;
    }
    if (cleanerDomReadyHandler) {
      document.removeEventListener('DOMContentLoaded', cleanerDomReadyHandler);
      cleanerDomReadyHandler = null;
    }
    if (cleanerFrame) {
      cancelAnimationFrame(cleanerFrame);
      cleanerFrame = 0;
    }
    cleanerQueue.clear();
    document.querySelectorAll('.__infi_hidden').forEach(function (el) {
      el.classList.remove('__infi_hidden');
    });
  }

  /* ----------------------------------------------------------------------- *
   * Interactive element zapper
   * ----------------------------------------------------------------------- */

  function getUniqueSelector(el) {
    if (!el || el === document.body || el === document.documentElement) return '';
    if (el.id && !/\d{4,}/.test(el.id)) return '#' + CSS.escape(el.id);

    var path = [];
    while (el && el.nodeType === Node.ELEMENT_NODE && el !== document.body && el !== document.documentElement) {
      var selector = el.nodeName.toLowerCase();
      if (el.className && typeof el.className === 'string') {
        var validClasses = el.className.trim().split(/\s+/).filter(function (name) {
          return name && !name.startsWith('__infi') && !/\d{4,}/.test(name);
        });
        if (validClasses.length > 0) {
          selector += '.' + validClasses.map(function (name) { return CSS.escape(name); }).join('.');
          path.unshift(selector);
          break;
        }
      }

      var siblingIndex = 1;
      var sibling = el.previousElementSibling;
      while (sibling) {
        if (sibling.nodeName.toLowerCase() === el.nodeName.toLowerCase()) siblingIndex++;
        sibling = sibling.previousElementSibling;
      }
      selector += ':nth-of-type(' + siblingIndex + ')';
      path.unshift(selector);
      el = el.parentElement;
    }
    return path.join(' > ');
  }

  function onZapperMouseOver(event) {
    if (!zapperActive) return;
    var target = event.target;
    if (!target || target.classList.contains('__infi_zapper_badge')) return;
    if (currentHighlightedEl && currentHighlightedEl !== target) {
      currentHighlightedEl.classList.remove('__infi_zapper_highlight');
    }
    currentHighlightedEl = target;
    currentHighlightedEl.classList.add('__infi_zapper_highlight');
  }

  function onZapperMouseOut(event) {
    if (!zapperActive) return;
    if (event.target && event.target.classList.contains('__infi_zapper_highlight')) {
      event.target.classList.remove('__infi_zapper_highlight');
    }
  }

  function onZapperClick(event) {
    if (!zapperActive) return;
    event.preventDefault();
    event.stopPropagation();

    var target = currentHighlightedEl || event.target;
    if (!target || target === document.body || target === document.documentElement) return;

    var selector = getUniqueSelector(target);
    target.classList.remove('__infi_zapper_highlight');
    target.remove();

    if (selector) {
      safeSendMessage({
        action: 'SAVE_CUSTOM_FILTER',
        domain: currentDomain,
        selector: selector
      });
    }
    stopElementZapper();
  }

  function onZapperKeyDown(event) {
    if (zapperActive && event.key === 'Escape') stopElementZapper();
  }

  function startElementZapper() {
    if (zapperActive) return;
    zapperActive = true;

    zapperBadgeEl = document.createElement('div');
    zapperBadgeEl.className = '__infi_zapper_badge';
    zapperBadgeEl.innerHTML = '<span>🎯 Infi-Zapper Active • Click to Zap | ESC to Cancel</span>';
    (document.body || document.documentElement).appendChild(zapperBadgeEl);

    document.addEventListener('mouseover', onZapperMouseOver, true);
    document.addEventListener('mouseout', onZapperMouseOut, true);
    document.addEventListener('click', onZapperClick, true);
    document.addEventListener('keydown', onZapperKeyDown, true);
  }

  function stopElementZapper() {
    zapperActive = false;
    if (currentHighlightedEl) {
      currentHighlightedEl.classList.remove('__infi_zapper_highlight');
      currentHighlightedEl = null;
    }
    if (zapperBadgeEl) {
      zapperBadgeEl.remove();
      zapperBadgeEl = null;
    }
    document.removeEventListener('mouseover', onZapperMouseOver, true);
    document.removeEventListener('mouseout', onZapperMouseOut, true);
    document.removeEventListener('click', onZapperClick, true);
    document.removeEventListener('keydown', onZapperKeyDown, true);
  }

  if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener(function (message, sender, sendResponse) {
      if (message && message.action === 'START_ZAPPER') {
        startElementZapper();
        sendResponse({ success: true });
      }
    });
  }

  /* ----------------------------------------------------------------------- *
   * Lifecycle
   * ----------------------------------------------------------------------- */

  function initProtection() {
    if (protectionInitialized) return;
    protectionInitialized = true;
    startGenericEngine();
    if (IS_YOUTUBE) startYouTubeEngine();
  }

  function teardownProtection() {
    protectionInitialized = false;
    stopYouTubeEngine();
    stopGenericEngine();
    stopElementZapper();
  }

  isBypassed = readLocalBypass();
  setPausedAttribute(isBypassed);

  if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) {
    applyProtectionState();
  } else {
    syncStateWithStorage();
  }
})();
