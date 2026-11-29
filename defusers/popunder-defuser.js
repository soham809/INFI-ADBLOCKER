/**
 * Infi-Shield AdBlocker - Pop-under & Redirect Shield
 * Runs in MAIN world at document_start, top frame and all iframes.
 * Refuses window.open()/_blank anchors that point at ad networks or known
 * betting/spam destinations, and blocks click/form/location redirects before
 * a "free download" gate can send the tab to a betting or pop-up page.
 */

(function () {
  'use strict';

  try {
    if (window.localStorage.getItem('__infi_ab') === '1') return;
  } catch (err) {}

  if (window.__infiRedirectShield) return;
  window.__infiRedirectShield = true;

  // Known betting, matka and download-gate destinations. The DNR ruleset
  // blocks these too; this list is the last line of defence for popup/click
  // navigations that are not ordinary network requests.
  const BLOCKED_HOSTS = new Set([
    '1xbet.com', '1xbett.com', '1xbet.in', '1win.com', '1win.in',
    '22bet.com', '22bet.in', '10cric.com', 'bet365.com', 'bet365.in',
    'betway.com', 'betway.in', 'dafabet.com', 'dafabet.in',
    'parimatch.com', 'parimatch.in', 'betwinner.com', 'melbet.com',
    'megapari.com', 'mostbet.com', 'mostbet.in', 'bethard.com',
    'betano.com', 'betfair.com', 'bwin.com', 'unibet.com',
    'williamhill.com', 'paddypower.com', 'betvictor.com', 'betfred.com',
    'pokerstars.com', 'partypoker.com', '888casino.com', '888poker.com',
    'casino.com', 'casumo.com', 'leovegas.com', 'royalpanda.com',
    'jackpotcity.com', 'spinpalace.com', 'lotus365.com', 'betbhai9.com',
    'betbhai9.club', 'tiger365.com', 'yolo247.com', 'radhe.exchange',
    'radheexch.com', 'skyexchange.com', 'skyexchange.net', 'skyexchange7.com',
    '11exch.com', '1exch.com', 'diamond-exch.com', 'silverexch.com',
    'laser247.com', 'sattamatka.com', 'sattaking.com', 'sattamatkadpboss.com',
    'sattamatkaguru.in', 'satta-king.com', 'sattabazar.com', 'dpboss.net',
    'dpboss.in', 'matkaguru.in', 'matka.com', 'kalyanmatka.in',
    'indianmatka.com', 'mumbai-matka.com', 'matkaboss.com', 'matkajodi.com',
    'rummycircle.com', 'rummyculture.com', 'rummy.com', 'adda52.com',
    'jeetbuzz.com', 'jilibet.com', 'bajibet.com', 'baji.live',
    'pin-up.com', 'pin-up.in', 'pinup.com',
    'bonuscaf.com', 'bonuscaf.net', 'h4.suncdn.org', 'ml.theapii.org',
    'points.topapii.com', 'dns.pingora.fyi', 'ed.handsabdal.com',
    'handsabdal.com', 'cvt-s2.agl002.online', 'agl002.online',
    'wu.indiumaspalax.com', 'indiumaspalax.com',
    'linkvertise.com', 'linkvertise.net', 'adf.ly', 'sh.st', 'ouo.io',
    'ouo.press', 'exe.io', 'exey.io', 'fc.lc', 'gplinks.co', 'gplinks.in',
    'tnlink.in', 'mdiskshortner.link', 'droplink.co', 'yoshare.net',
    'sub2unlock.com', 'sub2unlock.net', 'boost.ink', 'mboost.me',
    'shrinkme.io', 'shorte.st', 'clk.sh', 'cpmlink.net', 'cuty.io',
    'adrinolinks.in', 'ay.gy', 'bc.vc', 'srt.am', 'adfoc.us', 'za.gl',
    'shrinkearn.com', 'shrinkforearn.in', 'indianshortner.in', 'ez4short.com',
    'cpagrip.com', 'cpalead.com', 'ogads.com', 'adworkmedia.com', 'mgcash.com'
  ]);

  // Covers new domains of the same brands without matching innocent sites
  // such as bethesda.com or alphabet.com.
  const SHADY_HOST = /(?:^|\.)(?:1xbet\w*|1win\w*|22bet\w*|10cric\w*|bet365\w*|betway\w*|betwinner\w*|betfair\w*|bethard\w*|betano\w*|betvictor\w*|betfred\w*|betting\w*|casino\w*|gambl\w*|jackpot\w*|lottery\w*|matka\w*|satta\w*|rummy\w*|teenpatti\w*|poker\w*|aviator\w*|dpboss\w*|lotus365\w*|bhai9\w*|yolo247\w*|radhe\w*|skyexchange\w*|colorprediction\w*|jodichart\w*)(?:[.-]|$)/i;

  const AD_TARGET = /[/.](?:doubleclick|googlesyndication|googleadservices|googleadapis|adsystem|adsafeprotected|adservice|exoclick|juicyads|adsterra|adcash|bitmedia|popads|popcash|propellerads|onclickads|da-ads|tsyndicate|cpmstar|revenuehits|hilltopads?|trafficjunky|a-ads)\.|\/(?:popunder|pop-?ads?|ptoken|show_ads|pagead|ad[-_]?serv|banner_ad)/i;

  function isListedHost(host) {
    const parts = host.replace(/^www\./, '').split('.');
    for (let i = 0; i < parts.length - 1; i++) {
      if (BLOCKED_HOSTS.has(parts.slice(i).join('.'))) return true;
    }
    return false;
  }

  function isAdTld(host) {
    return /\.(?:cfd|cyou)$/i.test(host);
  }

  function isBlockedTarget(raw) {
    if (!raw) return false;
    const value = String(raw).trim();
    if (!value) return false;
    if (value.toLowerCase().indexOf('about:blank') === 0) return false;

    let url;
    try {
      url = new URL(value, window.location.href);
    } catch (err) {
      return AD_TARGET.test(value);
    }

    if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
    if (url.hostname === window.location.hostname) return false;

    return isListedHost(url.hostname) ||
      isAdTld(url.hostname) ||
      SHADY_HOST.test(url.hostname) ||
      AD_TARGET.test(value);
  }

  function isJavaScriptUrl(raw) {
    return typeof raw === 'string' && raw.trim().toLowerCase().indexOf('javascript:') === 0;
  }

  function absoluteUrl(raw) {
    try { return new URL(String(raw), window.location.href).href; } catch (err) { return String(raw || ''); }
  }

  function reportBlocked(raw) {
    const url = absoluteUrl(raw);
    try { window.__infiLastBlockedRedirect = url; } catch (err) {}
    try {
      window.dispatchEvent(new CustomEvent('__infi_redirect_blocked', { detail: url }));
    } catch (err) {}
  }

  // A returned window has to behave like one: callers write into it and chain
  // focus/close calls, so an unknown property must not throw.
  function inertPopup() {
    const base = {
      closed: true,
      opener: null,
      top: null,
      self: null,
      location: { href: '', hash: '', search: '', replace: noop, assign: noop, reload: noop },
      document: { write: noop, writeln: noop, open: noop, close: noop, createElement: noop },
      focus: noop,
      blur: noop,
      close: noop,
      stop: noop,
      print: noop,
      postMessage: noop,
      addEventListener: noop,
      removeEventListener: noop
    };
    base.top = base;
    base.self = base;
    try {
      return new Proxy(base, {
        get: (target, prop) => (prop in target ? target[prop] : noop),
        set: () => true,
        has: () => true
      });
    } catch (err) {
      return base;
    }
  }

  function noop() {}

  const realOpen = window.open;
  if (typeof realOpen === 'function') {
    window.open = function (url) {
      if (isJavaScriptUrl(url) || isBlockedTarget(url)) {
        reportBlocked(url);
        return inertPopup();
      }
      return realOpen.apply(this, arguments);
    };
  }

  const anchorProto = window.HTMLAnchorElement && window.HTMLAnchorElement.prototype;
  const realClick = anchorProto && anchorProto.click;
  if (anchorProto && typeof realClick === 'function') {
    anchorProto.click = function () {
      if (isBlockedTarget(this.href)) {
        reportBlocked(this.href);
        return undefined;
      }
      return realClick.apply(this, arguments);
    };
  }

  // Back-button trap: some download sites push a history entry and then
  // redirect to a betting page from onpopstate. Neutralise only handlers whose
  // source combines history.go(1) with a location redirect; ordinary SPA
  // back/forward handlers are left untouched.
  try {
    let popstateHandler = window.onpopstate;
    Object.defineProperty(window, 'onpopstate', {
      configurable: true,
      enumerable: true,
      get: function () { return popstateHandler; },
      set: function (handler) {
        if (typeof handler !== 'function') {
          popstateHandler = handler;
          return;
        }
        let source = '';
        try { source = Function.prototype.toString.call(handler); } catch (err) {}
        const isBackTrap = /history\.go\s*\(\s*1\s*\)/i.test(source) &&
          /(?:location|https?:\/\/)/i.test(source);
        if (isBackTrap) {
          popstateHandler = function () {};
          return;
        }
        popstateHandler = handler;
      }
    });
  } catch (err) {}

  // Capture-phase guards stop scripted click handlers and "download button"
  // overlays before the browser starts the navigation.
  try {
    window.addEventListener('click', function (event) {
      const target = event.target;
      const anchor = target && target.closest ? target.closest('a[href]') : null;
      if (!anchor) return;
      const href = anchor.href;
      if (!isBlockedTarget(href)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      reportBlocked(href);
    }, true);
  } catch (err) {}

  try {
    window.addEventListener('submit', function (event) {
      const form = event.target;
      if (!form || !isBlockedTarget(form.action)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      reportBlocked(form.action);
    }, true);
  } catch (err) {}

  // Direct location.assign()/location.href assignment cannot be intercepted:
  // the Location interface is not patchable in the page world. Those cases
  // are covered by the DNR rules (listed destinations never commit), and by
  // the click/popup guards above for the usual download-gate flow.
})();
