/**
 * Infi-Shield AdBlocker Pro - YouTube MAIN-world payload sanitizer.
 * Strips ad inventory from initial player data, InnerTube responses, XHR
 * fallbacks, and any JSON parsed inside YouTube's page context.
 */

(function () {
  'use strict';

  try {
    if (window.localStorage.getItem('__infi_ab') === '1') return;
    // Recovery kill switch. After YouTube refuses a video (282054944) the
    // page writes a pause timestamp so the next load is served YouTube's
    // untouched player payload. Re-editing that payload would just loop the
    // same refusal.
    if (Number(window.localStorage.getItem('__infi_yt_pause') || 0) > Date.now()) return;
  } catch (err) {}

  if (window.__infiYtSanitizerV2) return;
  window.__infiYtSanitizerV2 = true;

  var nativeJSONParse = JSON.parse;
  var nativeJSONStringify = JSON.stringify;

  // Only prune ad inventory, and only at the paths established blockers use.
  // YouTube signs and verifies the rest of the player payload. Removing the
  // ad-blocker warning renderers (`enforcementMessageViewModel`, `messages`)
  // or structural keys (`adBreakHeartbeatParams`, `attestation`, ...) makes
  // that check fail and surfaces error 282054944. Those fields are therefore
  // deliberately left intact; the isolated-world engine still dismisses any
  // warning dialog from the DOM without touching signed data.
  var STRIP_KEYS = new Set([
    'adPlacements',
    'playerAds',
    'adSlots'
  ]);

  var AD_RENDERER_KEYS = [
    'adSlotRenderer',
    'inFeedAdLayoutRenderer',
    'promotedSparklesWebRenderer',
    'statementBannerRenderer'
  ];

  var FEED_ARRAY_KEYS = new Set([
    'entries',
    'contents',
    'continuationItems',
    'items',
    'results'
  ]);

  var ENDPOINT_RE = /\/youtubei\/v1\/(?:player|next|browse|search|reel\/reel_watch_sequence)(?:[/?]|$)/i;
  var FEED_ENDPOINT_RE = /\/youtubei\/v1\/(?:browse|search|next|reel\/reel_watch_sequence)(?:[/?]|$)/i;

  function isEndpoint(url) {
    return ENDPOINT_RE.test(String(url || ''));
  }

  function isFeedEndpoint(url) {
    return FEED_ENDPOINT_RE.test(String(url || ''));
  }

  function deleteKey(object, key) {
    try { delete object[key]; } catch (err) {}
  }

  function markerContainsAd(value, depth, seen) {
    if (typeof value === 'string') return value.indexOf('MARKER_TYPE_AD') !== -1;
    if (!value || typeof value !== 'object' || depth > 10) return false;
    if (seen.has(value)) return false;
    seen.add(value);
    if (Array.isArray(value)) {
      for (var i = 0; i < value.length; i++) {
        if (markerContainsAd(value[i], depth + 1, seen)) return true;
      }
      return false;
    }
    var keys = Object.keys(value);
    for (var j = 0; j < keys.length; j++) {
      if (markerContainsAd(value[keys[j]], depth + 1, seen)) return true;
    }
    return false;
  }

  function filterCueRanges(value) {
    if (Array.isArray(value)) {
      return value.filter(function (item) {
        return !markerContainsAd(item, 0, new WeakSet());
      });
    }
    if (value && typeof value === 'object') {
      Object.keys(value).forEach(function (key) {
        if (Array.isArray(value[key])) {
          value[key] = value[key].filter(function (item) {
            return !markerContainsAd(item, 0, new WeakSet());
          });
        }
      });
    }
    return value;
  }

  function containsAdRenderer(value, depth, seen, skipFeedArrays) {
    if (!value || typeof value !== 'object' || depth > 10) return false;
    if (seen.has(value)) return false;
    seen.add(value);

    if (value.adClientParams && value.adClientParams.isAd === true) return true;
    if (value.reelWatchEndpoint && value.reelWatchEndpoint.adClientParams &&
        value.reelWatchEndpoint.adClientParams.isAd === true) return true;

    for (var i = 0; i < AD_RENDERER_KEYS.length; i++) {
      var key = AD_RENDERER_KEYS[i];
      if (Object.prototype.hasOwnProperty.call(value, key) && value[key] !== null && value[key] !== undefined) {
        return true;
      }
    }

    if (Array.isArray(value)) {
      for (var j = 0; j < value.length; j++) {
        if (containsAdRenderer(value[j], depth + 1, seen, skipFeedArrays)) return true;
      }
      return false;
    }

    var keys = Object.keys(value);
    for (var k = 0; k < keys.length; k++) {
      if (skipFeedArrays && FEED_ARRAY_KEYS.has(keys[k])) continue;
      if (containsAdRenderer(value[keys[k]], depth + 1, seen, skipFeedArrays)) return true;
    }
    return false;
  }

  function isAdEntry(entry) {
    if (!entry || typeof entry !== 'object') return false;
    return containsAdRenderer(entry, 0, new WeakSet(), true);
  }

  function walk(node, depth, seen, options) {
    if (!node || typeof node !== 'object' || depth > 64) return node;
    if (seen.has(node)) return node;
    seen.add(node);

    if (Array.isArray(node)) {
      for (var i = 0; i < node.length; i++) {
        walk(node[i], depth + 1, seen, options);
      }
      return node;
    }

    var keys = Object.keys(node);
    for (var k = 0; k < keys.length; k++) {
      var key = keys[k];
      var value = node[key];

      if (STRIP_KEYS.has(key)) {
        deleteKey(node, key);
        continue;
      }

      if (options.feed && key === 'cueRanges') {
        try { node[key] = filterCueRanges(value); } catch (err) {}
        walk(node[key], depth + 1, seen, options);
        continue;
      }

      if (options.feed && FEED_ARRAY_KEYS.has(key) && Array.isArray(value)) {
        var filtered = value.filter(function (item) { return !isAdEntry(item); });
        try { node[key] = filtered; } catch (err) {}
        walk(filtered, depth + 1, seen, options);
        continue;
      }

      walk(value, depth + 1, seen, options);
    }
    return node;
  }

  function sanitizeYouTubePayload(payload, options) {
    if (!payload || typeof payload !== 'object') return payload;
    var opts = options || {};
    return walk(payload, 0, new WeakSet(), { feed: opts.feed !== false });
  }

  function looksLikeYouTubePayload(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    var keys = [
      'playerResponse', 'streamingData', 'videoDetails', 'playabilityStatus',
      'adPlacements', 'playerAds', 'contents', 'entries', 'responseContext',
      'frameworkUpdates', 'engagementPanels', 'onResponseReceivedActions',
      'onResponseReceivedEndpoints', 'continuationContents'
    ];
    for (var i = 0; i < keys.length; i++) {
      if (Object.prototype.hasOwnProperty.call(value, keys[i])) return true;
    }
    return false;
  }

  function looksLikeFeedPayload(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    return Object.prototype.hasOwnProperty.call(value, 'contents') ||
      Object.prototype.hasOwnProperty.call(value, 'entries') ||
      Object.prototype.hasOwnProperty.call(value, 'continuationContents') ||
      Object.prototype.hasOwnProperty.call(value, 'onResponseReceivedActions') ||
      Object.prototype.hasOwnProperty.call(value, 'onResponseReceivedEndpoints');
  }

  function sanitizeJsonText(text, feed) {
    if (typeof text !== 'string' || !text) return text;
    var prefix = '';
    var body = text;
    if (body.slice(0, 4) === ")]}'") {
      prefix = ")]}'";
      body = body.slice(4);
    }
    try {
      var parsed = nativeJSONParse(body);
      var clean = sanitizeYouTubePayload(parsed, { feed: feed });
      return prefix + nativeJSONStringify(clean);
    } catch (err) {
      return text;
    }
  }

  /* ----------------------------------------------------------------------- *
   * Initial data accessors
   * ----------------------------------------------------------------------- */

  function installInitialProperty(property, feed) {
    var current;
    try { current = window[property]; } catch (err) {}
    if (current) sanitizeYouTubePayload(current, { feed: feed });

    try {
      Object.defineProperty(window, property, {
        configurable: true,
        enumerable: true,
        get: function () { return current; },
        set: function (value) {
          current = sanitizeYouTubePayload(value, { feed: feed });
        }
      });
    } catch (err) {
      if (current) sanitizeYouTubePayload(current, { feed: feed });
    }
  }

  function installInitialProperties() {
    installInitialProperty('ytInitialPlayerResponse', false);
    installInitialProperty('ytInitialData', true);
  }

  /* ----------------------------------------------------------------------- *
   * Response.prototype.json / text interception
   * ----------------------------------------------------------------------- */

  function installResponseHooks() {
    if (typeof Response !== 'function' || !Response.prototype) return;
    var proto = Response.prototype;

    if (typeof proto.json === 'function' && !proto.json.__infiPatched) {
      var nativeJson = proto.json;
      var jsonWrapper = function () {
        var response = this;
        return nativeJson.call(this).then(function (data) {
          try {
            var url = response.url || '';
            if (isEndpoint(url)) {
              return sanitizeYouTubePayload(data, { feed: isFeedEndpoint(url) });
            }
          } catch (err) {}
          return data;
        });
      };
      jsonWrapper.__infiPatched = true;
      try { proto.json = jsonWrapper; } catch (err) {}
    }

    if (typeof proto.text === 'function' && !proto.text.__infiPatched) {
      var nativeText = proto.text;
      var textWrapper = function () {
        var response = this;
        return nativeText.call(this).then(function (text) {
          try {
            var url = response.url || '';
            if (isEndpoint(url)) {
              return sanitizeJsonText(text, isFeedEndpoint(url));
            }
          } catch (err) {}
          return text;
        });
      };
      textWrapper.__infiPatched = true;
      try { proto.text = textWrapper; } catch (err) {}
    }
  }

  /* ----------------------------------------------------------------------- *
   * XMLHttpRequest fallback interception
   * ----------------------------------------------------------------------- */

  function installXhrHooks() {
    if (typeof XMLHttpRequest === 'undefined') return;
    var proto = XMLHttpRequest.prototype;
    var nativeOpen = proto.open;
    var nativeSend = proto.send;

    proto.open = function (method, url) {
      this.__infiUrl = url;
      this.__infiAsync = arguments.length < 3 ? true : arguments[2] !== false;
      return nativeOpen.apply(this, arguments);
    };

    proto.send = function () {
      var xhr = this;
      if (isEndpoint(xhr.__infiUrl) && !xhr.__infiEndpointsHooked) {
        xhr.__infiEndpointsHooked = true;
        xhr.addEventListener('readystatechange', function () {
          if (xhr.readyState !== 4) return;
          if (xhr.status < 200 || xhr.status >= 300) return;
          if (xhr.__infiSanitized) return;

          try {
            var feed = isFeedEndpoint(xhr.__infiUrl);
            if (xhr.responseType === 'json') {
              var json = xhr.response;
              if (!json || typeof json !== 'object') return;
              sanitizeYouTubePayload(json, { feed: feed });
              Object.defineProperty(xhr, 'response', {
                configurable: true,
                get: function () { return json; }
              });
              xhr.__infiSanitized = true;
            } else if (xhr.responseType === '' || xhr.responseType === 'text') {
              var text = xhr.responseText;
              if (typeof text !== 'string' || !text) return;
              var clean = sanitizeJsonText(text, feed);
              Object.defineProperty(xhr, 'responseText', {
                configurable: true,
                get: function () { return clean; }
              });
              Object.defineProperty(xhr, 'response', {
                configurable: true,
                get: function () { return clean; }
              });
              xhr.__infiSanitized = true;
            }
          } catch (err) {}
        });
      }
      return nativeSend.apply(this, arguments);
    };
  }

  /* ----------------------------------------------------------------------- *
   * JSON.parse interception (SSAI/legacy payloads)
   * ----------------------------------------------------------------------- */

  function installJsonParseHook() {
    var wrapper = function (text, reviver) {
      var parsed = nativeJSONParse.apply(JSON, arguments);
      try {
        if (parsed && typeof parsed === 'object' && looksLikeYouTubePayload(parsed)) {
          sanitizeYouTubePayload(parsed, { feed: looksLikeFeedPayload(parsed) });
        }
      } catch (err) {}
      return parsed;
    };
    wrapper.__infiPatched = true;
    try { JSON.parse = wrapper; } catch (err) {}
  }

  installInitialProperties();
  installResponseHooks();
  installXhrHooks();
  installJsonParseHook();

  try {
    window.addEventListener('yt-navigate-finish', installInitialProperties);
    window.addEventListener('yt-page-data-updated', installInitialProperties);
  } catch (err) {}
})();
