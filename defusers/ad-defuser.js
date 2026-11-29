/**
 * Infi-Shield AdBlocker Pro - MAIN-world anti-adblock defuser & IMA3 surrogate.
 * Executed as a document_start MAIN-world scriptlet and as the DNR redirect
 * target for IMA/GPT/AdSense/ads.js, so every entry point is idempotent.
 */

(function () {
  'use strict';

  try {
    if (window.localStorage.getItem('__infi_ab') === '1') return;
  } catch (err) {}

  // YouTube runs its own first-party ad stack. The surrogates and bait
  // interceptors below exist for third-party GPT/IMA/AdSense integrations and
  // must not run inside the YouTube player: faking a JS/JSON response for a
  // player ad request makes YouTube show "Something went wrong. Please try
  // again later." YouTube is handled by yt-main-world.js and content.js.
  var currentHost = '';
  try { currentHost = window.location.hostname.toLowerCase(); } catch (err) {}
  if (/(^|\.)youtube\.com$/.test(currentHost) || /(^|\.)youtube-nocookie\.com$/.test(currentHost)) {
    return;
  }

  if (window.__infiAdDefuserV2) return;
  window.__infiAdDefuserV2 = true;

  function noop() {}
  function safe(fn, fallback) {
    try {
      return fn();
    } catch (err) {
      if (typeof fallback === 'function') {
        try { return fallback(); } catch (nestedErr) {}
      }
      return fallback;
    }
  }

  /* ----------------------------------------------------------------------- *
   * Minimal IMA event target and event objects
   * ----------------------------------------------------------------------- */

  function mixinEventTarget(instance) {
    var listeners = new Map();

    instance.addEventListener = function (type, handler, options) {
      if (!type || !handler) return;
      var key = String(type);
      var bucket = listeners.get(key);
      if (!bucket) {
        bucket = [];
        listeners.set(key, bucket);
      }
      if (bucket.indexOf(handler) === -1) {
        bucket.push({ handler: handler, once: Boolean(options && options.once) });
      }
    };

    instance.removeEventListener = function (type, handler) {
      if (!type) return;
      var bucket = listeners.get(String(type));
      if (!bucket) return;
      var index = bucket.findIndex(function (entry) { return entry.handler === handler; });
      if (index !== -1) bucket.splice(index, 1);
    };

    instance.dispatchEvent = function (event) {
      if (!event || !event.type) return true;
      event.target = event.target || instance;
      event.currentTarget = instance;
      var bucket = listeners.get(String(event.type));
      if (bucket) {
        bucket.slice().forEach(function (entry) {
          if (entry.once) instance.removeEventListener(event.type, entry.handler);
          try {
            if (typeof entry.handler === 'function') entry.handler.call(instance, event);
            else if (entry.handler && typeof entry.handler.handleEvent === 'function') {
              entry.handler.handleEvent(event);
            }
          } catch (err) {}
        });
      }
      var inline = instance['on' + event.type];
      if (typeof inline === 'function') {
        try { inline.call(instance, event); } catch (err) {}
      }
      return true;
    };

    instance.__infiListeners = listeners;
  }

  function AdEvent(type, target, detail) {
    this.type = type;
    this.target = target || null;
    this.currentTarget = target || null;
    this._detail = detail || {};
    this._defaultPrevented = false;
  }
  AdEvent.prototype.preventDefault = function () { this._defaultPrevented = true; };
  AdEvent.prototype.stopPropagation = noop;
  AdEvent.prototype.stopImmediatePropagation = noop;
  AdEvent.prototype.getAd = function () { return this._detail.ad || null; };
  AdEvent.prototype.getAdError = function () { return this._detail.adError || null; };
  AdEvent.prototype.getAdBreak = function () { return this._detail.adBreak || null; };
  AdEvent.prototype.getAdsManager = function (video, settings) {
    if (typeof this._detail.getAdsManager === 'function') {
      return this._detail.getAdsManager(video, settings);
    }
    return this._detail.adsManager || null;
  };
  AdEvent.Type = Object.freeze({
    AD_BREAK_READY: 'adBreakReady',
    AD_BREAK_START: 'adBreakStart',
    AD_BREAK_END: 'adBreakEnd',
    AD_METADATA: 'adMetadata',
    AD_PROGRESS: 'adProgress',
    ALL_ADS_COMPLETED: 'allAdsCompleted',
    CLICK: 'click',
    COMPLETE: 'complete',
    CONTENT_PAUSE_REQUESTED: 'contentPauseRequested',
    CONTENT_RESUME_REQUESTED: 'contentResumeRequested',
    DURATION_CHANGE: 'durationChange',
    FIRST_QUARTILE: 'firstquartile',
    IMPRESSION: 'impression',
    INTERACTION: 'interaction',
    LINEAR_CHANGED: 'linearChanged',
    LOADED: 'loaded',
    MIDPOINT: 'midpoint',
    PAUSED: 'pause',
    RESUMED: 'resume',
    SKIPPABLE_STATE_CHANGED: 'skippableStateChanged',
    SKIPPED: 'skip',
    STARTED: 'start',
    THIRD_QUARTILE: 'thirdquartile',
    USER_CLOSE: 'userClose',
    VIDEO_CLICKED: 'videoClicked',
    VOLUME_CHANGED: 'volumeChanged',
    VOLUME_MUTED: 'volumeMuted'
  });

  function AdsManagerLoadedEvent(type, target, manager) {
    AdEvent.call(this, type, target, {
      adsManager: manager,
      getAdsManager: function () { return manager; }
    });
  }
  AdsManagerLoadedEvent.prototype = Object.create(AdEvent.prototype);
  AdsManagerLoadedEvent.prototype.constructor = AdsManagerLoadedEvent;
  AdsManagerLoadedEvent.Type = Object.freeze({ ADS_MANAGER_LOADED: 'adsManagerLoaded' });

  function AdError(message, type, code) {
    this._message = message || '';
    this._type = type || 'adError';
    this._code = code || 0;
  }
  AdError.prototype.getMessage = function () { return this._message; };
  AdError.prototype.getType = function () { return this._type; };
  AdError.prototype.getErrorCode = function () { return this._code; };
  AdError.prototype.getVastErrorCode = function () { return this._code; };
  AdError.ErrorCode = Object.freeze({
    UNKNOWN_ERROR: 900,
    VAST_MALFORMED_RESPONSE: 100,
    VAST_SCHEMA_VALIDATION_ERROR: 101,
    VAST_WRAPPER_UNKNOWN_ERROR: 303
  });

  function AdErrorEvent(type, target, error) {
    AdEvent.call(this, type, target, { adError: error });
  }
  AdErrorEvent.prototype = Object.create(AdEvent.prototype);
  AdErrorEvent.prototype.constructor = AdErrorEvent;
  AdErrorEvent.Type = Object.freeze({ AD_ERROR: 'adError' });

  function AdDisplayContainer(container, video, clickTracking) {
    this._container = container || null;
    this._video = video || null;
    this._clickTracking = clickTracking || null;
    this._initialized = false;
  }
  AdDisplayContainer.prototype.initialize = function () { this._initialized = true; };
  AdDisplayContainer.prototype.destroy = function () { this._initialized = false; };
  AdDisplayContainer.prototype.getVideoElement = function () { return this._video; };

  function AdsRequest() {
    this.adTagUrl = '';
    this.adResponse = null;
    this.linearAdSlotWidth = 640;
    this.linearAdSlotHeight = 360;
    this.nonLinearAdSlotWidth = 640;
    this.nonLinearAdSlotHeight = 360;
    this.contentDuration = 0;
    this.contentKeywords = [];
    this.contentTitle = '';
    this.forceNonLinearFullSlot = false;
    this.vastLoadTimeout = 8000;
    this.omidAccessModeRules = {};
  }
  AdsRequest.prototype.setAdWillAutoPlay = noop;
  AdsRequest.prototype.setAdWillPlayMuted = noop;
  AdsRequest.prototype.setContinuousPlayback = noop;
  AdsRequest.prototype.setContentDuration = function (value) { this.contentDuration = value; };
  AdsRequest.prototype.setContentKeywords = function (value) { this.contentKeywords = value; };
  AdsRequest.prototype.setContentTitle = function (value) { this.contentTitle = value; };
  AdsRequest.prototype.setVastLoadTimeout = function (value) { this.vastLoadTimeout = value; };
  AdsRequest.prototype.setAdTagUrl = function (value) { this.adTagUrl = value; };

  function AdsRenderingSettings() {
    this.restoreCustomPlaybackStateOnAdBreakComplete = false;
    this.uiElements = [];
    this.mimeTypes = [];
    this.bitrate = -1;
    this.enablePreloading = false;
    this.loadVideoTimeout = 8000;
    this.playMuted = false;
  }

  function AdsManager(loader, request) {
    this._loader = loader;
    this._request = request || null;
    this._volume = 1;
    this._muted = false;
    this._destroyed = false;
    this._scheduled = false;
    this._initialized = false;
    this._started = false;
    mixinEventTarget(this);
  }
  AdsManager.prototype.init = function () {
    this._initialized = true;
    this._scheduleLifecycle();
  };
  AdsManager.prototype.start = function () {
    this._started = true;
    this._scheduleLifecycle();
  };
  AdsManager.prototype._scheduleLifecycle = function () {
    if (this._scheduled || this._destroyed) return;
    this._scheduled = true;
    var self = this;
    setTimeout(function () {
      if (self._destroyed) return;
      self._dispatch(AdEvent.Type.LOADED);
      if (self._destroyed) return;
      self._dispatch(AdEvent.Type.STARTED);
      if (self._destroyed) return;
      self._dispatch(AdEvent.Type.COMPLETE);
      if (self._destroyed) return;
      self._dispatch(AdEvent.Type.CONTENT_RESUME_REQUESTED);
      if (self._destroyed) return;
      self._dispatch(AdEvent.Type.ALL_ADS_COMPLETED);
    }, 0);
  };
  AdsManager.prototype._dispatch = function (type) {
    this.dispatchEvent(new AdEvent(type, this, { adsManager: this }));
  };
  AdsManager.prototype.pause = noop;
  AdsManager.prototype.resume = noop;
  AdsManager.prototype.resize = noop;
  AdsManager.prototype.stop = noop;
  AdsManager.prototype.discardAdBreak = noop;
  AdsManager.prototype.updateAdsRenderingSettings = noop;
  AdsManager.prototype.destroy = function () {
    this._destroyed = true;
    this.__infiListeners.clear();
  };
  AdsManager.prototype.getRemainingTime = function () { return 0; };
  AdsManager.prototype.getDuration = function () { return 0; };
  AdsManager.prototype.getCurrentAd = function () { return null; };
  AdsManager.prototype.getCuePoints = function () { return []; };
  AdsManager.prototype.getAdSkippableState = function () { return false; };
  AdsManager.prototype.isCustomPlaybackUsed = function () { return false; };
  AdsManager.prototype.getVolume = function () { return this._muted ? 0 : this._volume; };
  AdsManager.prototype.setVolume = function (value) {
    this._volume = Number(value) || 0;
    this._muted = false;
  };
  AdsManager.prototype.mute = function () { this._muted = true; };
  AdsManager.prototype.unmute = function () { this._muted = false; };

  function AdsLoader(displayContainer) {
    if (!(this instanceof AdsLoader)) return new AdsLoader(displayContainer);
    this._displayContainer = displayContainer || null;
    this._manager = null;
    this._destroyed = false;
    mixinEventTarget(this);
  }
  AdsLoader.prototype.requestAds = function (request) {
    if (this._destroyed) return;
    this._request = request instanceof AdsRequest ? request : new AdsRequest();
    var manager = new AdsManager(this, this._request);
    this._manager = manager;
    var self = this;
    setTimeout(function () {
      if (self._destroyed) return;
      self.dispatchEvent(new AdsManagerLoadedEvent(
        AdsManagerLoadedEvent.Type.ADS_MANAGER_LOADED,
        self,
        manager
      ));
    }, 0);
  };
  AdsLoader.prototype.contentComplete = noop;
  AdsLoader.prototype.destroy = function () {
    this._destroyed = true;
    if (this._manager) this._manager.destroy();
    this.__infiListeners.clear();
  };

  /* ----------------------------------------------------------------------- *
   * google.ima surrogate
   * ----------------------------------------------------------------------- */

  function installImaSurrogate() {
    var ima = {
      __infiSurrogate: true,
      AdDisplayContainer: AdDisplayContainer,
      AdsLoader: AdsLoader,
      AdsRequest: AdsRequest,
      AdsRenderingSettings: AdsRenderingSettings,
      AdsManager: AdsManager,
      AdEvent: AdEvent,
      AdErrorEvent: AdErrorEvent,
      AdError: AdError,
      AdsManagerLoadedEvent: AdsManagerLoadedEvent,
      ViewMode: Object.freeze({ NORMAL: 1, FULLSCREEN: 2, THUMBNAIL: 3 }),
      VpaidMode: Object.freeze({ ENABLED: 1, INSECURE: 2, DISABLED: 3 }),
      StreamType: Object.freeze({ ON_DEMAND: 'onDemand', LIVE: 'live' }),
      UiElements: Object.freeze({
        AD_ATTRIBUTION: 'adAttribution',
        COUNTDOWN: 'countdown',
        LOAD_VIDEO: 'loadVideo',
        SKIP_BUTTON: 'skipButton',
        CLOSE_AD: 'closeAd',
        FULLSCREEN: 'fullscreen',
        MUTE: 'mute',
        VOLUME: 'volume',
        PROGRESS_BAR: 'progressBar'
      }),
      settings: {
        setVpaidMode: noop,
        setDisableCustomPlaybackForIOS10Plus: noop,
        setLocale: noop,
        setFeatureFlags: noop,
        getFeatureFlags: function () { return {}; }
      },
      getVersion: function () { return '3.0.0-infi'; }
    };

    safe(function () {
      if (!window.google || typeof window.google !== 'object') window.google = {};
      Object.defineProperty(window.google, 'ima', {
        configurable: true,
        enumerable: true,
        get: function () { return ima; },
        set: function () {}
      });
    }, function () {
      safe(function () { window.google.ima = ima; });
    });
  }

  /* ----------------------------------------------------------------------- *
   * Google Publisher Tag surrogate
   * ----------------------------------------------------------------------- */

  function installGoogletagSurrogate() {
    var slots = [];

    function chain(target) {
      var proxy = new Proxy(target, {
        get: function (obj, prop) {
          if (prop in obj) return obj[prop];
          if (typeof prop === 'string' && prop !== 'then') return function () { return proxy; };
          return undefined;
        }
      });
      return proxy;
    }

    var pubadsTarget = {};
    var pubadsProxy = chain(pubadsTarget);
    Object.assign(pubadsTarget, {
      addEventListener: function () { return pubadsProxy; },
      removeEventListener: function () { return pubadsProxy; },
      enableSingleRequest: function () { return pubadsProxy; },
      enableAsyncRendering: function () { return pubadsProxy; },
      enableSyncRendering: function () { return pubadsProxy; },
      collapseEmptyDivs: function () { return pubadsProxy; },
      setTargeting: function () { return pubadsProxy; },
      clearTargeting: function () { return pubadsProxy; },
      setCategoryExclusion: function () { return pubadsProxy; },
      setLocation: function () { return pubadsProxy; },
      setPrivacySettings: function () { return pubadsProxy; },
      setCentering: function () { return pubadsProxy; },
      refresh: function () { return pubadsProxy; },
      updateCorrelator: function () { return pubadsProxy; },
      getSlots: function () { return slots.slice(); },
      getAttributeKeys: function () { return []; },
      getTargeting: function () { return []; },
      getTargetingKeys: function () { return []; },
      isInitialLoadDisabled: function () { return false; },
      setForceSafeFrame: function () { return pubadsProxy; },
      setSafeFrameConfig: function () { return pubadsProxy; }
    });

    function createSlot(adUnitPath, size, divId) {
      var slotTarget = {
        _adUnitPath: adUnitPath || '',
        _divId: divId || '',
        addService: function () { return slotProxy; },
        setTargeting: function () { return slotProxy; },
        clearTargeting: function () { return slotProxy; },
        updateTargetingFromMap: function () { return slotProxy; },
        setCollapseEmptyDiv: function () { return slotProxy; },
        setCategoryExclusion: function () { return slotProxy; },
        setForceSafeFrame: function () { return slotProxy; },
        setSafeFrameConfig: function () { return slotProxy; },
        addEventListener: function () { return slotProxy; },
        removeEventListener: function () { return slotProxy; },
        getSlotElementId: function () { return slotTarget._divId; },
        getAdUnitPath: function () { return slotTarget._adUnitPath; },
        getResponseInformation: function () { return null; },
        getTargeting: function () { return []; },
        getTargetingKeys: function () { return []; },
        getAttributeKeys: function () { return []; },
        getHtml: function () { return ''; }
      };
      var slotProxy = chain(slotTarget);
      slots.push(slotProxy);
      return slotProxy;
    }

    var googletag = {
      apiReady: true,
      pubadsReady: true,
      cmd: [],
      secureSignalProviders: [],
      _slots: slots,
      pubads: function () { return pubadsProxy; },
      defineSlot: function (adUnitPath, size, divId) { return createSlot(adUnitPath, size, divId); },
      defineOutOfPageSlot: function (adUnitPath, divId) { return createSlot(adUnitPath, null, divId); },
      display: noop,
      enableServices: function () { googletag.pubadsReady = true; },
      disablePublisherConsole: noop,
      destroySlots: function (list) {
        if (Array.isArray(list) && list.length) {
          list.forEach(function (slot) {
            var index = slots.indexOf(slot);
            if (index !== -1) slots.splice(index, 1);
          });
        } else {
          slots.length = 0;
        }
      },
      setAdIframeTitle: noop,
      setConfig: noop,
      getVersion: function () { return '0.0.0-infi'; },
      sizeMapping: function () {
        var mapping = {
          addSize: function () { return mapping; },
          build: function () { return []; }
        };
        return mapping;
      },
      content: function () {
        return {
          setContent: function () { return this; },
          addEventListener: function () { return this; },
          removeEventListener: function () { return this; }
        };
      },
      companionAds: function () {
        return { setRefreshUnfilledSlots: noop, addEventListener: function () {}, removeEventListener: function () {} };
      }
    };

    googletag.cmd.push = function (fn) {
      if (typeof fn === 'function') {
        try { fn(); } catch (err) {}
      }
      return 1;
    };

    safe(function () {
      Object.defineProperty(window, 'googletag', {
        configurable: true,
        enumerable: true,
        get: function () { return googletag; },
        set: function () {}
      });
    }, function () {
      safe(function () { window.googletag = googletag; });
    });
  }

  /* ----------------------------------------------------------------------- *
   * AdSense and legacy anti-adblock globals
   * ----------------------------------------------------------------------- */

  function installAdsenseSurrogate() {
    var stub = [];

    function run(item) {
      if (typeof item === 'function') {
        try { item(); } catch (err) {}
      }
      return 1;
    }

    stub.loaded = true;
    stub.push = function () {
      for (var i = 0; i < arguments.length; i++) run(arguments[i]);
      return 1;
    };

    safe(function () {
      Object.defineProperty(window, 'adsbygoogle', {
        configurable: true,
        enumerable: true,
        get: function () { return stub; },
        set: function (value) {
          if (Array.isArray(value)) {
            value.loaded = true;
            value.push = stub.push;
          }
        }
      });
    }, function () {
      safe(function () { window.adsbygoogle = stub; });
    });

    var flags = {
      canRunAds: true,
      isAdBlockActive: false,
      adBlockerDetected: false,
      adblockDetected: false,
      adBlockDetected: false,
      adblock: false,
      isAdblock: false,
      isAdBlockEnabled: false,
      google_ad_status: 1,
      google_ad_client: 'ca-pub-0000000000000000'
    };

    Object.keys(flags).forEach(function (key) {
      safe(function () { window[key] = flags[key]; });
    });

    if (typeof window.google_reactive_ads_global_state === 'undefined') {
      safe(function () { window.google_reactive_ads_global_state = []; });
    }
    if (typeof window.ga !== 'function') {
      safe(function () {
        window.ga = function () {};
        window.ga.q = [];
        window.ga.l = Date.now();
      });
    }
    if (typeof window.pbjs === 'undefined') {
      safe(function () {
        window.pbjs = {
          que: [],
          addAdUnits: noop,
          requestBids: function (config) {
            if (config && typeof config.bidsBackHandler === 'function') {
              try { config.bidsBackHandler(); } catch (err) {}
            }
          },
          setTargetingForGPTAsync: noop,
          enableAnalytics: noop
        };
      });
    }
  }

  /* ----------------------------------------------------------------------- *
   * Anti-adblock bait dimension spoofing
   * ----------------------------------------------------------------------- */

  var BAIT_NAME = /(?:^|[\s_-])(?:adsbox|ad-banner|ad-box|ad-placeholder|pub_300x250|text-ad|adsbygoogle)(?:$|[\s_-])/i;

  function isBaitElement(el) {
    if (!el || el.nodeType !== 1) return false;
    var className = '';
    try {
      className = el.getAttribute ? (el.getAttribute('class') || '') : '';
    } catch (err) {}
    var id = '';
    try { id = el.id || ''; } catch (err) {}
    return BAIT_NAME.test(className + ' ' + id);
  }

  function installBaitDimensionSpoofing() {
    function patchDimension(prop, fakeValue) {
      var target = HTMLElement.prototype;
      var descriptor = Object.getOwnPropertyDescriptor(target, prop);
      if (!descriptor && typeof Element !== 'undefined') {
        target = Element.prototype;
        descriptor = Object.getOwnPropertyDescriptor(target, prop);
      }
      if (!descriptor || typeof descriptor.get !== 'function') return;
      if (descriptor.get.__infiPatched) return;

      var getter = function () {
        var actual = descriptor.get.call(this);
        try {
          if (isBaitElement(this) && actual <= 1) return fakeValue;
        } catch (err) {}
        return actual;
      };
      getter.__infiPatched = true;

      try {
        Object.defineProperty(target, prop, {
          configurable: true,
          enumerable: descriptor.enumerable,
          get: getter,
          set: descriptor.set
        });
      } catch (err) {}
    }

    patchDimension('offsetHeight', 250);
    patchDimension('offsetWidth', 300);
    patchDimension('clientHeight', 250);
    patchDimension('clientWidth', 300);

    var rectDescriptor = Object.getOwnPropertyDescriptor(Element.prototype, 'getBoundingClientRect');
    if (rectDescriptor && typeof rectDescriptor.value === 'function' && !rectDescriptor.value.__infiPatched) {
      var nativeRect = rectDescriptor.value;
      var rectWrapper = function () {
        var rect = nativeRect.call(this);
        try {
          if (isBaitElement(this) && rect.height <= 1) {
            if (typeof DOMRect === 'function') {
              return new DOMRect(rect.left, rect.top, 300, 250);
            }
            return {
              x: rect.left,
              y: rect.top,
              left: rect.left,
              top: rect.top,
              right: rect.left + 300,
              bottom: rect.top + 250,
              width: 300,
              height: 250,
              toJSON: function () {
                return {
                  x: rect.left, y: rect.top, left: rect.left, top: rect.top,
                  right: rect.left + 300, bottom: rect.top + 250,
                  width: 300, height: 250
                };
              }
            };
          }
        } catch (err) {}
        return rect;
      };
      rectWrapper.__infiPatched = true;
      try {
        Object.defineProperty(Element.prototype, 'getBoundingClientRect', {
          configurable: true,
          enumerable: rectDescriptor.enumerable,
          writable: true,
          value: rectWrapper
        });
      } catch (err) {}
    }
  }

  /* ----------------------------------------------------------------------- *
   * Bait fetch / XHR interception
   * ----------------------------------------------------------------------- */

  function absoluteUrl(raw) {
    try { return new URL(String(raw), window.location.href).href; } catch (err) { return String(raw || ''); }
  }

  function isBaitNetworkUrl(raw) {
    if (!raw) return false;
    var url;
    try { url = new URL(String(raw), window.location.href); } catch (err) { return false; }
    var host = url.hostname.toLowerCase();
    var path = url.pathname.toLowerCase();

    // Only surrogate actual ad *script* requests. These hosts also serve JSON
    // ad configuration/telemetry used by video players; returning an empty
    // JavaScript body for those breaks playback on sites that use them.
    var scriptPath = /(?:^|\/)(?:adsbygoogle|gpt|prebid|adframe|show_ads|ima3)(?:_debug)?\.js$/.test(path);

    if (
      host === 'pagead2.googlesyndication.com' ||
      host === 'securepubads.g.doubleclick.net' ||
      host === 'pubads.g.doubleclick.net' ||
      host === 'googleads.g.doubleclick.net'
    ) {
      return scriptPath || /\.js$/.test(path);
    }

    return /(?:^|\/)ads\.js$/.test(path) || scriptPath;
  }

  function emptyScriptResponse(rawUrl) {
    if (typeof Response !== 'function') return null;
    var response = new Response('', {
      status: 200,
      statusText: 'OK',
      headers: {
        'Content-Type': 'application/javascript; charset=utf-8',
        'Cache-Control': 'no-store',
        'Access-Control-Allow-Origin': '*'
      }
    });
    try {
      Object.defineProperty(response, 'url', { configurable: true, value: absoluteUrl(rawUrl) });
    } catch (err) {}
    return response;
  }

  function installFetchBaitInterceptor() {
    var nativeFetch = window.fetch;
    if (typeof nativeFetch !== 'function') return;

    window.fetch = function (input, init) {
      var raw = '';
      var method = 'GET';
      try {
        if (typeof input === 'string') raw = input;
        else if (typeof URL !== 'undefined' && input instanceof URL) raw = input.href;
        else if (input && typeof input.url === 'string') raw = input.url;
        if (init && init.method) method = String(init.method).toUpperCase();
        else if (input && typeof input === 'object' && input.method) method = String(input.method).toUpperCase();
      } catch (err) {}

      // Ad config/beacon calls are POSTed; only stub GET script loads.
      if (method !== 'GET' && method !== 'HEAD') {
        return nativeFetch.apply(this, arguments);
      }

      if (isBaitNetworkUrl(raw)) {
        if (init && init.signal && init.signal.aborted) {
          return Promise.reject(typeof DOMException === 'function'
            ? new DOMException('The user aborted a request.', 'AbortError')
            : new Error('AbortError'));
        }
        var fake = emptyScriptResponse(raw);
        if (fake) return Promise.resolve(fake);
      }
      return nativeFetch.apply(this, arguments);
    };
  }

  function installXhrBaitInterceptor() {
    if (typeof XMLHttpRequest === 'undefined') return;
    var nativeOpen = XMLHttpRequest.prototype.open;
    var nativeSend = XMLHttpRequest.prototype.send;

    XMLHttpRequest.prototype.open = function (method, url) {
      this.__infiUrl = url;
      this.__infiMethod = String(method || 'GET').toUpperCase();
      this.__infiAsync = arguments.length < 3 ? true : arguments[2] !== false;
      return nativeOpen.apply(this, arguments);
    };

    XMLHttpRequest.prototype.send = function () {
      var raw = this.__infiUrl;
      if (!isBaitNetworkUrl(raw)) return nativeSend.apply(this, arguments);
      if (this.__infiMethod && this.__infiMethod !== 'GET' && this.__infiMethod !== 'HEAD') {
        return nativeSend.apply(this, arguments);
      }

      var xhr = this;
      var responseType = xhr.responseType;
      var state = 1;
      var fakeText = '';
      var fakeResponse = fakeText;
      if (responseType === 'json') fakeResponse = {};
      else if (responseType === 'arraybuffer') fakeResponse = new ArrayBuffer(0);
      else if (responseType === 'blob') fakeResponse = new Blob([], { type: 'application/javascript' });

      try {
        Object.defineProperty(xhr, 'readyState', { configurable: true, get: function () { return state; } });
        Object.defineProperty(xhr, 'status', { configurable: true, get: function () { return 200; } });
        Object.defineProperty(xhr, 'statusText', { configurable: true, get: function () { return 'OK'; } });
        Object.defineProperty(xhr, 'responseURL', { configurable: true, get: function () { return absoluteUrl(raw); } });
        Object.defineProperty(xhr, 'responseText', { configurable: true, get: function () { return fakeText; } });
        Object.defineProperty(xhr, 'response', { configurable: true, get: function () { return fakeResponse; } });
        Object.defineProperty(xhr, 'getAllResponseHeaders', {
          configurable: true,
          value: function () { return 'content-type: application/javascript\r\ncontent-length: 0\r\n'; }
        });
        Object.defineProperty(xhr, 'getResponseHeader', {
          configurable: true,
          value: function (name) {
            return String(name || '').toLowerCase() === 'content-type'
              ? 'application/javascript; charset=utf-8'
              : null;
          }
        });
      } catch (err) {}

      function fire(type) {
        try { xhr.dispatchEvent(new Event(type)); } catch (err) {}
      }
      function finish() {
        state = 4;
        fire('readystatechange');
        fire('load');
        fire('loadend');
      }

      if (this.__infiAsync === false) {
        finish();
      } else {
        setTimeout(finish, 0);
      }
    };
  }

  safe(installImaSurrogate);
  safe(installGoogletagSurrogate);
  safe(installAdsenseSurrogate);
  safe(installBaitDimensionSpoofing);
  safe(installFetchBaitInterceptor);
  safe(installXhrBaitInterceptor);
})();
