/**
 * Infi-Shield AdBlocker Pro - Background Service Worker
 * Manages Layer 1 network filtering, dynamic ruleset state, storage, telemetry badge, and custom filters.
 */

const STATIC_RULESET_ID = 'ad_rules_1';
const DYNAMIC_WHITELIST_RULE_ID = 9000;
const BYPASS_KEY = '__infi_ab';

// MAIN-world scriptlets cannot read chrome.storage, so the current
// bypass decision is mirrored into each origin's localStorage where the
// document_start scriptlet can read it synchronously on the next load.
async function syncBypassFlags(tabHint) {
  const data = await chrome.storage.local.get(['isMasterEnabled', 'whitelistedDomains']);
  const whitelisted = data.whitelistedDomains || [];
  const protecting = data.isMasterEnabled !== false;

  let tabs = [];
  try {
    tabs = tabHint ? [tabHint] : await chrome.tabs.query({ url: ['http://*/*', 'https://*/*'] });
  } catch (err) {
    return;
  }

  for (const tab of tabs) {
    let host = '';
    try {
      host = new URL(tab.url).hostname.replace(/^www\./, '').toLowerCase();
    } catch (err) {
      continue;
    }
    const bypass = !protecting || whitelisted.includes(host);
    try {
      await chrome.scripting.executeScript({
        target: { tabId: tab.id, allFrames: true },
        world: 'MAIN',
        func: (key, value) => {
          try {
            window.localStorage.setItem(key, value);
          } catch (err) {}
        },
        args: [BYPASS_KEY, bypass ? '1' : '0']
      });
    } catch (err) {
      // Frameless/injectable-less tabs (chrome://, retired tabs) keep their flag.
    }
  }
}

// --- Badge Formatter ---
function formatCounter(num) {
  if (num <= 0) return '';
  if (num >= 1000000) return (num / 1000000).toFixed(1) + 'M';
  if (num >= 1000) return (num / 1000).toFixed(1) + 'k';
  return num.toString();
}

async function updateBadge(isMasterEnabled, totalBlocked) {
  try {
    if (!isMasterEnabled) {
      await chrome.action.setBadgeText({ text: 'OFF' });
      await chrome.action.setBadgeBackgroundColor({ color: '#64748b' }); // Slate gray
      return;
    }

    const badgeText = formatCounter(totalBlocked);
    await chrome.action.setBadgeText({ text: badgeText });
    await chrome.action.setBadgeBackgroundColor({ color: '#10b981' }); // Emerald green
  } catch (err) {
    // Suppress badge errors if worker shutting down
  }
}

// --- Dynamic Rules for Whitelisting ---
async function applyWhitelistRules(whitelistedDomains) {
  try {
    if (!whitelistedDomains || whitelistedDomains.length === 0) {
      await chrome.declarativeNetRequest.updateDynamicRules({
        removeRuleIds: [DYNAMIC_WHITELIST_RULE_ID]
      });
      return;
    }

    const whitelistRule = {
      id: DYNAMIC_WHITELIST_RULE_ID,
      priority: 1000,
      action: { type: 'allow' },
      condition: {
        initiatorDomains: whitelistedDomains
      }
    };

    await chrome.declarativeNetRequest.updateDynamicRules({
      removeRuleIds: [DYNAMIC_WHITELIST_RULE_ID],
      addRules: [whitelistRule]
    });
  } catch (err) {
    console.error('Failed to update whitelist dynamic rules:', err);
  }
}

// --- Ruleset Toggling (Master Switch) ---
async function applyMasterRulesetState(enabled) {
  try {
    await chrome.declarativeNetRequest.updateEnabledRulesets({
      [enabled ? 'enableRulesetIds' : 'disableRulesetIds']: [STATIC_RULESET_ID]
    });
  } catch (err) {
    console.error('Failed to toggle ruleset:', err);
  }
}

// --- State Initialization ---
chrome.runtime.onInstalled.addListener(async () => {
  const defaults = {
    isMasterEnabled: true,
    whitelistedDomains: [],
    customFilters: {},
    totalNetworkBlocked: 0,
    totalYtSkipped: 0
  };

  chrome.storage.local.get(Object.keys(defaults), async (stored) => {
    const state = { ...defaults, ...stored };
    await chrome.storage.local.set(state);

    await applyMasterRulesetState(state.isMasterEnabled);
    await applyWhitelistRules(state.whitelistedDomains);
    await syncBypassFlags();
    await updateBadge(state.isMasterEnabled, state.totalNetworkBlocked + state.totalYtSkipped);
  });
});

// Keep the mirror current for tabs opened after a toggle, so a paused site
// does not get scriptlet stubs installed on its next visit.
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status === 'loading' && tab.url) {
    syncBypassFlags({ id: tabId, url: tab.url });
  }
});

// --- DeclarativeNetRequest Telemetry (Debug / Unpacked Mode) ---
if (chrome.declarativeNetRequest.onRuleMatchedDebug) {
  chrome.declarativeNetRequest.onRuleMatchedDebug.addListener(async (info) => {
    chrome.storage.local.get(['isMasterEnabled', 'totalNetworkBlocked', 'totalYtSkipped'], async (data) => {
      if (data.isMasterEnabled === false) return;

      const newNetworkTotal = (data.totalNetworkBlocked || 0) + 1;
      await chrome.storage.local.set({ totalNetworkBlocked: newNetworkTotal });

      const total = newNetworkTotal + (data.totalYtSkipped || 0);
      await updateBadge(true, total);
    });
  });
}

// --- Message Passing Hub ---
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === 'INCREMENT_YT_ADS') {
    (async () => {
      const data = await chrome.storage.local.get(['isMasterEnabled', 'totalNetworkBlocked', 'totalYtSkipped']);
      const newYtTotal = (data.totalYtSkipped || 0) + 1;
      await chrome.storage.local.set({ totalYtSkipped: newYtTotal });

      const isMaster = data.isMasterEnabled !== false;
      const total = (data.totalNetworkBlocked || 0) + newYtTotal;
      await updateBadge(isMaster, total);

      sendResponse({ success: true, totalYtSkipped: newYtTotal });
    })();
    return true;
  }

  if (message.action === 'INCREMENT_REDIRECT_BLOCKED') {
    (async () => {
      const data = await chrome.storage.local.get(['isMasterEnabled', 'totalNetworkBlocked', 'totalYtSkipped']);
      const newNetworkTotal = (data.totalNetworkBlocked || 0) + 1;
      await chrome.storage.local.set({ totalNetworkBlocked: newNetworkTotal });

      const isMaster = data.isMasterEnabled !== false;
      const total = newNetworkTotal + (data.totalYtSkipped || 0);
      await updateBadge(isMaster, total);

      sendResponse({ success: true, totalNetworkBlocked: newNetworkTotal });
    })();
    return true;
  }

  if (message.action === 'GET_STATE') {
    chrome.storage.local.get(
      ['isMasterEnabled', 'whitelistedDomains', 'customFilters', 'totalNetworkBlocked', 'totalYtSkipped'],
      (data) => {
        sendResponse(data);
      }
    );
    return true;
  }

  if (message.action === 'TOGGLE_MASTER') {
    (async () => {
      const isMaster = Boolean(message.enabled);
      await chrome.storage.local.set({ isMasterEnabled: isMaster });
      await applyMasterRulesetState(isMaster);
      await syncBypassFlags();

      const data = await chrome.storage.local.get(['totalNetworkBlocked', 'totalYtSkipped']);
      const total = (data.totalNetworkBlocked || 0) + (data.totalYtSkipped || 0);
      await updateBadge(isMaster, total);

      sendResponse({ success: true, isMasterEnabled: isMaster });
    })();
    return true;
  }

  if (message.action === 'TOGGLE_WHITELIST') {
    (async () => {
      const targetDomain = message.domain.toLowerCase().trim();
      const data = await chrome.storage.local.get(['whitelistedDomains']);
      let list = data.whitelistedDomains || [];

      if (list.includes(targetDomain)) {
        list = list.filter((d) => d !== targetDomain);
      } else {
        list.push(targetDomain);
      }

      await chrome.storage.local.set({ whitelistedDomains: list });
      await applyWhitelistRules(list);
      await syncBypassFlags();

      sendResponse({ success: true, whitelistedDomains: list, isWhitelisted: list.includes(targetDomain) });
    })();
    return true;
  }

  if (message.action === 'SAVE_CUSTOM_FILTER') {
    (async () => {
      const { domain, selector } = message;
      if (!domain || !selector) return;

      const data = await chrome.storage.local.get(['customFilters']);
      const filters = data.customFilters || {};
      if (!filters[domain]) {
        filters[domain] = [];
      }
      if (!filters[domain].includes(selector)) {
        filters[domain].push(selector);
      }

      await chrome.storage.local.set({ customFilters: filters });
      sendResponse({ success: true, count: filters[domain].length });
    })();
    return true;
  }

  if (message.action === 'RESET_CUSTOM_FILTERS') {
    (async () => {
      const { domain } = message;
      if (!domain) return;

      const data = await chrome.storage.local.get(['customFilters']);
      const filters = data.customFilters || {};
      delete filters[domain];

      await chrome.storage.local.set({ customFilters: filters });
      sendResponse({ success: true });
    })();
    return true;
  }
});
