/**
 * Infi-Shield AdBlocker Pro - Popup Controller
 * Manages Master Toggle, Whitelisting, Live Telemetry, and Interactive Element Zapper.
 */

document.addEventListener('DOMContentLoaded', async () => {
  // DOM Elements
  const masterToggle = document.getElementById('masterToggle');
  const masterDesc = document.getElementById('masterDesc');
  const statusPill = document.getElementById('statusPill');
  const statusText = document.getElementById('statusText');
  const currentDomainEl = document.getElementById('currentDomain');
  const whitelistBtn = document.getElementById('whitelistBtn');
  const whitelistBtnText = document.getElementById('whitelistBtnText');
  const zapElementBtn = document.getElementById('zapElementBtn');
  const resetZapsBtn = document.getElementById('resetZapsBtn');
  const resetZapsText = document.getElementById('resetZapsText');
  const countNetworkEl = document.getElementById('countNetwork');
  const countYoutubeEl = document.getElementById('countYoutube');
  const countBandwidthEl = document.getElementById('countBandwidth');
  const countTimeEl = document.getElementById('countTime');
  const countTotalEl = document.getElementById('countTotal');

  let activeTabId = null;
  let activeDomain = '';
  let isMasterEnabled = true;
  let whitelistedDomains = [];
  let customFilters = {};

  // 1. Resolve Active Tab & Domain
  async function resolveActiveTabDomain() {
    try {
      const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!activeTab || !activeTab.url) {
        currentDomainEl.textContent = 'Unknown Page';
        activeTabId = null;
        whitelistBtn.disabled = true;
        zapElementBtn.disabled = true;
        return '';
      }

      const url = new URL(activeTab.url);
      if (url.protocol !== 'http:' && url.protocol !== 'https:') {
        currentDomainEl.textContent = 'System Page';
        activeTabId = null;
        whitelistBtn.disabled = true;
        zapElementBtn.disabled = true;
        whitelistBtnText.textContent = 'Cannot Whitelist';
        return '';
      }

      activeTabId = activeTab.id;
      const domain = url.hostname.replace(/^www\./, '').toLowerCase();
      currentDomainEl.textContent = domain;
      whitelistBtn.disabled = false;
      zapElementBtn.disabled = false;
      return domain;
    } catch (err) {
      currentDomainEl.textContent = 'Browser Internal';
      activeTabId = null;
      whitelistBtn.disabled = true;
      zapElementBtn.disabled = true;
      return '';
    }
  }

  // 2. Formatters
  function formatBandwidth(kb) {
    if (kb < 1024) return kb + ' KB';
    const mb = kb / 1024;
    if (mb < 1024) return mb.toFixed(1) + ' MB';
    const gb = mb / 1024;
    return gb.toFixed(2) + ' GB';
  }

  function formatTime(seconds) {
    if (seconds < 60) return seconds + 's';
    const mins = Math.floor(seconds / 60);
    if (mins < 60) return mins + 'm';
    const hrs = (mins / 60).toFixed(1);
    return hrs + 'h';
  }

  // 3. UI Render Helper
  function renderUI() {
    masterToggle.checked = isMasterEnabled;
    if (isMasterEnabled) {
      statusPill.className = 'status-pill status-active';
      statusText.textContent = 'Active';
      masterDesc.textContent = 'Zero-Blink \u2022 Bait Defusers \u2022 Clean URLs';
    } else {
      statusPill.className = 'status-pill status-disabled';
      statusText.textContent = 'Paused';
      masterDesc.textContent = 'All protection layers temporarily paused';
    }

    if (activeDomain) {
      const isWhitelisted = whitelistedDomains.includes(activeDomain);
      if (isWhitelisted) {
        whitelistBtn.classList.add('active-whitelist');
        whitelistBtnText.textContent = 'Resume on this site';
      } else {
        whitelistBtn.classList.remove('active-whitelist');
        whitelistBtnText.textContent = 'Pause on this site';
      }

      // Check for custom zaps on this domain
      const domainZaps = customFilters[activeDomain] || [];
      if (domainZaps.length > 0) {
        resetZapsBtn.style.display = 'inline-flex';
        resetZapsText.textContent = `Reset Zaps (${domainZaps.length})`;
      } else {
        resetZapsBtn.style.display = 'none';
      }
    }
  }

  // 4. Update Counters
  function updateTelemetry(networkCount, youtubeCount) {
    const net = networkCount || 0;
    const yt = youtubeCount || 0;
    const total = net + yt;

    countNetworkEl.textContent = net.toLocaleString();
    countYoutubeEl.textContent = yt.toLocaleString();
    countTotalEl.textContent = total.toLocaleString();

    // Data saved: ~250KB per network banner, ~12MB per video ad skipped
    const totalKB = net * 250 + yt * 12000;
    countBandwidthEl.textContent = formatBandwidth(totalKB);

    // Time saved: ~15 seconds per video ad
    const totalSecs = yt * 15;
    countTimeEl.textContent = formatTime(totalSecs);
  }

  // 5. Initial Load
  activeDomain = await resolveActiveTabDomain();

  chrome.storage.local.get(
    ['isMasterEnabled', 'whitelistedDomains', 'customFilters', 'totalNetworkBlocked', 'totalYtSkipped'],
    (data) => {
      isMasterEnabled = data.isMasterEnabled !== false;
      whitelistedDomains = data.whitelistedDomains || [];
      customFilters = data.customFilters || {};
      renderUI();
      updateTelemetry(data.totalNetworkBlocked, data.totalYtSkipped);
    }
  );

  // 6. Master Toggle
  masterToggle.addEventListener('change', () => {
    isMasterEnabled = masterToggle.checked;
    renderUI();

    chrome.runtime.sendMessage({
      action: 'TOGGLE_MASTER',
      enabled: isMasterEnabled
    });
  });

  // 7. Whitelist Toggle
  whitelistBtn.addEventListener('click', () => {
    if (!activeDomain) return;

    chrome.runtime.sendMessage(
      {
        action: 'TOGGLE_WHITELIST',
        domain: activeDomain
      },
      (res) => {
        if (res && res.success) {
          whitelistedDomains = res.whitelistedDomains;
          renderUI();

          if (activeTabId) {
            chrome.tabs.reload(activeTabId);
          }
        }
      }
    );
  });

  // 8. Interactive Element Zapper
  zapElementBtn.addEventListener('click', () => {
    if (!activeTabId || !activeDomain) {
      zapElementBtn.textContent = 'Cannot Zap This Page';
      setTimeout(() => {
        zapElementBtn.innerHTML = `
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>
          </svg>
          <span>Zap Element</span>
        `;
      }, 2000);
      return;
    }

    // Callback pattern with chrome.runtime.lastError check prevents Chrome uncaught errors
    chrome.tabs.sendMessage(activeTabId, { action: 'START_ZAPPER' }, (response) => {
      if (chrome.runtime.lastError) {
        // Tab opened before extension reload; inject dynamically
        chrome.scripting.insertCSS(
          { target: { tabId: activeTabId }, files: ['adblock.css'] },
          () => {
            if (chrome.runtime.lastError) { /* ignore */ }
            chrome.scripting.executeScript(
              { target: { tabId: activeTabId }, files: ['content.js'] },
              () => {
                if (chrome.runtime.lastError) {
                  zapElementBtn.textContent = 'Refresh Page First';
                  return;
                }
                setTimeout(() => {
                  chrome.tabs.sendMessage(activeTabId, { action: 'START_ZAPPER' }, () => {
                    if (chrome.runtime.lastError) {
                      zapElementBtn.textContent = 'Refresh Page First';
                    } else {
                      window.close();
                    }
                  });
                }, 100);
              }
            );
          }
        );
      } else {
        window.close();
      }
    });
  });

  // 9. Reset Custom Zaps
  resetZapsBtn.addEventListener('click', () => {
    if (!activeDomain) return;

    chrome.runtime.sendMessage(
      {
        action: 'RESET_CUSTOM_FILTERS',
        domain: activeDomain
      },
      () => {
        if (customFilters[activeDomain]) {
          delete customFilters[activeDomain];
        }
        renderUI();
        if (activeTabId) {
          chrome.tabs.reload(activeTabId);
        }
      }
    );
  });

  // 10. Live Telemetry Listener
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local') {
      if (changes.totalNetworkBlocked || changes.totalYtSkipped) {
        chrome.storage.local.get(['totalNetworkBlocked', 'totalYtSkipped'], (data) => {
          updateTelemetry(data.totalNetworkBlocked, data.totalYtSkipped);
        });
      }
      if (changes.isMasterEnabled) {
        isMasterEnabled = changes.isMasterEnabled.newValue !== false;
        renderUI();
      }
      if (changes.whitelistedDomains) {
        whitelistedDomains = changes.whitelistedDomains.newValue || [];
        renderUI();
      }
      if (changes.customFilters) {
        customFilters = changes.customFilters.newValue || {};
        renderUI();
      }
    }
  });
});
