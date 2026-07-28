// Content Script for Pixiv HD Downloader (v3.4.0 - Restoration of Pure Native Inline Action Bar Placement)

(function () {
  'use strict';

  let currentIllustId = null;
  let currentMeta = null;
  let widgetContainer = null;
  let originalLabelText = 'Download HD';

  // In-Memory Page Cache
  const pagesCache = new Map();
  const MAX_CACHE_SIZE = 50;

  const NATIVE_DOWNLOAD_SVG = `
    <svg class="style_icon__5q37p" viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
      <path d="M8 2v8.5M8 10.5L5.5 8M8 10.5L10.5 8M3 13.5h10"/>
    </svg>
  `;

  // Extract Illust ID from current URL
  function getIllustIdFromUrl() {
    const match = window.location.pathname.match(/\/artworks\/(\d+)/);
    return match ? match[1] : null;
  }

  // Cache helper (LRU evicted when exceeding MAX_CACHE_SIZE)
  function setPagesCache(illustId, pages) {
    if (pagesCache.size >= MAX_CACHE_SIZE) {
      const firstKey = pagesCache.keys().next().value;
      pagesCache.delete(firstKey);
    }
    pagesCache.set(illustId, pages);
  }

  // Safe wrapper for chrome.runtime.sendMessage
  function safeSendMessage(message, callback) {
    if (!chrome.runtime || !chrome.runtime.id) {
      showToast('Extension updated. Please refresh the page (F5).', 'info');
      return;
    }
    try {
      chrome.runtime.sendMessage(message, (response) => {
        const err = chrome.runtime.lastError;
        if (err) {
          console.warn('[Pixiv HD] Messaging info:', err.message);
        }
        if (callback) callback(response, err);
      });
    } catch (e) {
      console.warn('[Pixiv HD] Context invalidated exception caught:', e);
      showToast('Please refresh this page (F5).', 'info');
    }
  }

  // Try extracting artwork meta directly from DOM preload data
  function getMetaFromDOM(illustId) {
    const metaEl = document.getElementById('meta-preload-data');
    if (metaEl) {
      try {
        const content = JSON.parse(metaEl.getAttribute('content'));
        if (content && content.illust && content.illust[illustId]) {
          return content.illust[illustId];
        }
      } catch (e) {
        console.warn('[Pixiv HD] Error parsing DOM meta-preload-data:', e);
      }
    }
    return null;
  }

  // Fetch Metadata from Pixiv Ajax API
  async function fetchIllustMeta(illustId) {
    const domMeta = getMetaFromDOM(illustId);
    if (domMeta) return domMeta;

    try {
      const res = await fetch(`https://www.pixiv.net/ajax/illust/${illustId}`, {
        credentials: 'include'
      });
      const data = await res.json();
      if (!data.error && data.body) {
        return data.body;
      }
    } catch (e) {
      console.error('[Pixiv HD] Error fetching illust meta:', e);
    }
    return null;
  }

  // Fetch Pages for Artworks (Cached for maximum performance)
  async function fetchIllustPages(illustId) {
    if (pagesCache.has(illustId)) {
      return pagesCache.get(illustId);
    }

    try {
      const res = await fetch(`https://www.pixiv.net/ajax/illust/${illustId}/pages`, {
        credentials: 'include'
      });
      const data = await res.json();
      if (!data.error && data.body && Array.isArray(data.body)) {
        setPagesCache(illustId, data.body);
        return data.body;
      }
    } catch (e) {
      console.error('[Pixiv HD] Error fetching illust pages:', e);
    }
    return [];
  }

  // Create Toast Notification System
  function showToast(message, type = 'info', duration = 4000) {
    let toastContainer = document.getElementById('pixiv-hd-toast-container');
    if (!toastContainer) {
      toastContainer = document.createElement('div');
      toastContainer.id = 'pixiv-hd-toast-container';
      document.body.appendChild(toastContainer);
    }

    const toast = document.createElement('div');
    toast.className = `pixiv-hd-toast pixiv-hd-toast-${type}`;

    let iconSvg = '';
    if (type === 'success') {
      iconSvg = `<svg viewBox="0 0 24 24" width="18" height="18"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M20 6L9 17l-5-5"/></svg>`;
    } else if (type === 'error') {
      iconSvg = `<svg viewBox="0 0 24 24" width="18" height="18"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M18 6L6 18M6 6l12 12"/></svg>`;
    } else {
      iconSvg = `<svg viewBox="0 0 24 24" width="18" height="18"><circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" stroke-width="2"/><line x1="12" y1="8" x2="12" y2="12" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><line x1="12" y1="16" x2="12.01" y2="16" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`;
    }

    toast.innerHTML = `${iconSvg}<span>${message}</span>`;
    toastContainer.appendChild(toast);

    setTimeout(() => toast.classList.add('show'), 10);

    setTimeout(() => {
      toast.classList.remove('show');
      setTimeout(() => toast.remove(), 300);
    }, duration);
  }

  // Find Pixiv Action Bar Section strictly (The row containing Like, Heart, Share, ...)
  function getPixivActionSection() {
    const bookmarkBtn = document.querySelector('button.gtm-main-bookmark');
    if (bookmarkBtn) {
      const parentDiv = bookmarkBtn.closest('div');
      if (parentDiv && parentDiv.parentElement && parentDiv.parentElement.tagName.toLowerCase() === 'section') {
        return parentDiv.parentElement;
      }
      const sec = bookmarkBtn.closest('section');
      if (sec) return sec;
    }

    const likeBtn = document.querySelector('button.style_button__c7Nvf');
    if (likeBtn) {
      const parentDiv = likeBtn.closest('div');
      if (parentDiv && parentDiv.parentElement && parentDiv.parentElement.tagName.toLowerCase() === 'section') {
        return parentDiv.parentElement;
      }
      const sec = likeBtn.closest('section');
      if (sec) return sec;
    }

    const exactSection = document.querySelector('section[class*="sc-669a5253-0"]');
    if (exactSection) return exactSection;

    return null;
  }

  // Inject Native Inline Action Bar Button
  function injectWidget(meta) {
    const targetSection = getPixivActionSection();
    if (!targetSection) return;

    if (widgetContainer && widgetContainer.parentElement !== targetSection) {
      widgetContainer.remove();
      widgetContainer = null;
    }

    if (targetSection.querySelector('#pixiv-hd-btn-download-all')) return;

    const pageCount = (meta && meta.pageCount) ? meta.pageCount : 1;
    const isMultiPage = pageCount > 1;
    originalLabelText = 'Download HD';
    const tooltipText = isMultiPage ? `Download All ${pageCount} Original HD Artworks` : 'Download Original HD Artwork';

    widgetContainer = document.createElement('div');
    widgetContainer.className = 'sc-669a5253-4 ieXJZl pixiv-hd-action-item';

    widgetContainer.innerHTML = `
      <button type="button" id="pixiv-hd-btn-download-all" class="style_button__c7Nvf pixiv-hd-native-btn" title="${tooltipText}" aria-label="${tooltipText}">
        <span class="pixiv-hd-icon-holder">${NATIVE_DOWNLOAD_SVG}</span>
        <span class="style_label__qXujn">${originalLabelText}</span>
      </button>
    `;

    // Insert directly BEFORE the Like button inside the action bar row
    const likeBtn = targetSection.querySelector('button.style_button__c7Nvf');
    if (likeBtn) {
      const likeDiv = likeBtn.closest('div');
      if (likeDiv && likeDiv.parentElement === targetSection) {
        targetSection.insertBefore(widgetContainer, likeDiv);
        bindEvents(meta);
        return;
      }
    }

    const bookmarkBtn = targetSection.querySelector('button.gtm-main-bookmark');
    if (bookmarkBtn) {
      const bookmarkDiv = bookmarkBtn.closest('div');
      if (bookmarkDiv && bookmarkDiv.parentElement === targetSection) {
        targetSection.insertBefore(widgetContainer, bookmarkDiv);
        bindEvents(meta);
        return;
      }
    }

    if (targetSection.firstChild) {
      targetSection.insertBefore(widgetContainer, targetSection.firstChild);
    } else {
      targetSection.appendChild(widgetContainer);
    }

    bindEvents(meta);
  }

  function bindEvents(meta) {
    const btnDownloadAll = widgetContainer ? widgetContainer.querySelector('#pixiv-hd-btn-download-all') : null;
    if (btnDownloadAll) {
      btnDownloadAll.addEventListener('click', () => handleDownload(meta));
    }
  }

  // Handle Download Action
  async function handleDownload(meta) {
    const btn = document.getElementById('pixiv-hd-btn-download-all');
    if (btn) {
      btn.disabled = true;
      const labelSpan = btn.querySelector('.style_label__qXujn');
      if (labelSpan) {
        labelSpan.textContent = 'Downloading...';
      }
    }

    try {
      showToast('Fetching original HD artwork URLs...', 'info');

      const illustId = (meta && meta.illustId) || currentIllustId || getIllustIdFromUrl();
      const pages = await fetchIllustPages(illustId);

      let items = [];

      if (pages && pages.length > 0) {
        items = pages.map((page, idx) => {
          const url = page.urls.original;
          const ext = url.split('.').pop().split('?')[0];
          return { url, pageIndex: idx, ext };
        });
      } else if (meta && meta.urls && meta.urls.original) {
        const url = meta.urls.original;
        const ext = url.split('.').pop().split('?')[0];
        items = [{ url, pageIndex: 0, ext }];
      }

      if (items.length === 0) {
        showToast('Failed to find original HD artwork URLs.', 'error');
        resetBtn(btn);
        return;
      }

      const title = (meta && (meta.illustTitle || meta.title)) || document.title.replace(' - pixiv', '').trim() || 'artwork';
      const artist = (meta && (meta.userName || meta.userAccount)) || 'artist';

      if (items.length === 1) {
        showToast('Downloading original HD artwork...', 'info');

        safeSendMessage(
          {
            action: 'DOWNLOAD_SINGLE',
            data: {
              url: items[0].url,
              title: title,
              artist: artist,
              illustId: illustId,
              pageIndex: 0,
              ext: items[0].ext
            }
          },
          (response, err) => {
            if (err) {
              showToast(`Failed to save: ${err.message}`, 'error');
            } else if (response && response.success) {
              showToast('Original HD artwork downloaded successfully!', 'success');
            } else {
              showToast(`Failed to save: ${response ? response.error : 'Unknown error'}`, 'error');
            }
            resetBtn(btn);
          }
        );
      } else {
        showToast(`Downloading ${items.length} HD artworks...`, 'info');

        safeSendMessage(
          {
            action: 'DOWNLOAD_MULTIPLE',
            data: {
              items: items,
              title: title,
              artist: artist,
              illustId: illustId
            }
          },
          (response, err) => {
            if (err) {
              showToast(`Failed to save: ${err.message}`, 'error');
            } else if (response && response.success) {
              showToast(`Successfully downloaded ${items.length} HD artworks!`, 'success');
            } else {
              showToast('Some downloads failed.', 'error');
            }
            resetBtn(btn);
          }
        );
      }
    } catch (e) {
      console.error(e);
      showToast(`Error: ${e.message}`, 'error');
      resetBtn(btn);
    }
  }

  // Restore Button State and Label
  function resetBtn(btn) {
    if (btn) {
      btn.disabled = false;
      const labelSpan = btn.querySelector('.style_label__qXujn');
      if (labelSpan) {
        labelSpan.textContent = originalLabelText;
      }
    }
  }

  // High-Performance Zero-Overhead Injection Engine
  function ensureWidgetInjected() {
    const illustId = getIllustIdFromUrl();
    if (!illustId) {
      if (widgetContainer) {
        widgetContainer.remove();
        widgetContainer = null;
      }
      return;
    }

    if (illustId !== currentIllustId) {
      currentIllustId = illustId;
      currentMeta = null;
    }

    const section = getPixivActionSection();
    if (section && !section.querySelector('#pixiv-hd-btn-download-all')) {
      if (!currentMeta) {
        currentMeta = getMetaFromDOM(illustId) || { illustId: illustId, pageCount: 1 };
      }
      injectWidget(currentMeta);
      
      fetchIllustPages(illustId).then(pages => {
        if (pages && pages.length > 1) {
          if (currentMeta) currentMeta.pageCount = pages.length;
          originalLabelText = 'Download HD';
          const btn = document.querySelector('#pixiv-hd-btn-download-all');
          if (btn) {
            btn.title = `Download All ${pages.length} Original HD Artworks`;
            const labelSpan = btn.querySelector('.style_label__qXujn');
            if (labelSpan && !btn.disabled) {
              labelSpan.textContent = originalLabelText;
            }
          }
        }
      });
    }
  }

  // Helper Debounce Function
  function debounce(func, wait) {
    let timeout;
    return function (...args) {
      clearTimeout(timeout);
      timeout = setTimeout(() => func.apply(this, args), wait);
    };
  }

  // 1. Debounced Mutation Observer (150ms)
  const observer = new MutationObserver(debounce(ensureWidgetInjected, 150));
  observer.observe(document.body, { childList: true, subtree: true });

  // 2. Efficient Polling Check (1000ms, paused when tab is hidden)
  setInterval(() => {
    if (!document.hidden) {
      ensureWidgetInjected();
    }
  }, 1000);

  // Listen for popup triggers
  chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === 'TRIGGER_DOWNLOAD_FROM_POPUP') {
      const illustId = getIllustIdFromUrl();
      if (illustId) {
        if (!currentMeta) {
          currentMeta = getMetaFromDOM(illustId) || { illustId };
        }
        handleDownload(currentMeta);
        sendResponse({ success: true });
      } else {
        sendResponse({ success: false });
      }
      return true;
    }
  });

  // Initial Run
  ensureWidgetInjected();

})();
