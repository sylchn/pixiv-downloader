// Popup UI Logic for Pixiv HD Downloader (100% English & GitHub Open Source Link)

document.addEventListener('DOMContentLoaded', () => {
  const filenameInput = document.getElementById('filename-template');
  const saveAsCheckbox = document.getElementById('save-as-dialog');
  const downloadBtn = document.getElementById('btn-popup-download');
  const versionBadge = document.getElementById('ext-version');
  const tagPills = document.querySelectorAll('.tag-pill');
  const githubLink = document.getElementById('github-link');

  // Display Extension Version dynamically from Manifest V3
  if (chrome.runtime && chrome.runtime.getManifest) {
    const manifest = chrome.runtime.getManifest();
    if (manifest && manifest.version) {
      versionBadge.textContent = `v${manifest.version}`;
    }
  }

  // Handle GitHub Open Source Link Click
  if (githubLink) {
    githubLink.addEventListener('click', (e) => {
      e.preventDefault();
      const url = 'https://github.com/sylchn/pixiv-downloader';
      if (chrome.tabs && chrome.tabs.create) {
        chrome.tabs.create({ url: url });
      } else {
        window.open(url, '_blank');
      }
    });
  }

  // Load saved settings from chrome.storage.local
  chrome.storage.local.get(['filenameTemplate', 'saveAsDialog'], (result) => {
    const defaultTemplate = '{artist} - {title} ({illustId}_p{index})';
    filenameInput.value = result.filenameTemplate || defaultTemplate;
    saveAsCheckbox.checked = result.saveAsDialog || false;
  });

  // Save settings automatically when changed
  filenameInput.addEventListener('input', debounce(saveSettings, 500));
  saveAsCheckbox.addEventListener('change', saveSettings);

  function saveSettings() {
    const templateValue = filenameInput.value.trim() || '{artist} - {title} ({illustId}_p{index})';
    const saveAsValue = saveAsCheckbox.checked;

    chrome.storage.local.set({
      filenameTemplate: templateValue,
      saveAsDialog: saveAsValue
    }, () => {
      showPopupToast('Settings saved!', 'success');
    });
  }

  // Insert tags into template input when pill is clicked
  tagPills.forEach(pill => {
    pill.addEventListener('click', () => {
      const tag = pill.getAttribute('data-tag');
      if (tag) {
        const start = filenameInput.selectionStart;
        const end = filenameInput.selectionEnd;
        const currentVal = filenameInput.value;

        filenameInput.value = currentVal.substring(0, start) + tag + currentVal.substring(end);
        filenameInput.focus();
        filenameInput.selectionStart = filenameInput.selectionEnd = start + tag.length;

        saveSettings();
      }
    });
  });

  // Quick Download Button Handler
  downloadBtn.addEventListener('click', async () => {
    downloadBtn.disabled = true;
    downloadBtn.classList.add('loading');

    showPopupToast('Starting download...', 'info');

    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      if (tabs.length === 0 || !tabs[0].url.includes('pixiv.net')) {
        showPopupToast('Please open a Pixiv artwork page first.', 'error');
        resetDownloadBtn();
        return;
      }

      chrome.tabs.sendMessage(tabs[0].id, { action: 'TRIGGER_DOWNLOAD_FROM_POPUP' }, (response) => {
        const err = chrome.runtime.lastError;
        if (err) {
          showPopupToast('Please refresh the Pixiv page (F5).', 'error');
        } else if (response && response.success) {
          showPopupToast('Download request sent to page!', 'success');
        } else {
          showPopupToast('Failed to trigger download on this page.', 'error');
        }
        resetDownloadBtn();
      });
    });
  });

  function resetDownloadBtn() {
    downloadBtn.disabled = false;
    downloadBtn.classList.remove('loading');
  }

  // Helper Debounce Function
  function debounce(func, wait) {
    let timeout;
    return function (...args) {
      clearTimeout(timeout);
      timeout = setTimeout(() => func.apply(this, args), wait);
    };
  }

  // Toast Notification System for Popup UI
  function showPopupToast(message, type = 'info', duration = 3000) {
    let container = document.getElementById('popup-toast-container');
    if (!container) return;

    container.innerHTML = '';

    const toast = document.createElement('div');
    toast.className = `popup-toast popup-toast-${type}`;
    toast.textContent = message;

    container.appendChild(toast);
    setTimeout(() => toast.classList.add('show'), 10);

    setTimeout(() => {
      toast.classList.remove('show');
      setTimeout(() => toast.remove(), 300);
    }, duration);
  }
});
