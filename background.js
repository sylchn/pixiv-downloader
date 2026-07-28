// Background Service Worker for Pixiv HD Downloader (Optimized Engine v3.3.0)

// Memory cache for active download items to enforce custom filenames in onDeterminingFilename
const pendingFilenames = new Map();

// Helper: Sanitize Filename for OS File System
function sanitizeFilename(name) {
  if (!name) return 'pixiv_download';
  return name
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .trim();
}

// Format Filename Template
function formatFilename(template, data) {
  const sanitize = (val) => sanitizeFilename(val || '');
  
  let result = template || '{artist} - {title} ({illustId}_p{index})';

  const artist = sanitize(data.artist || 'artist');
  const title = sanitize(data.title || 'artwork');
  const illustId = sanitize(data.illustId || '0');
  const index = String(data.pageIndex !== undefined ? data.pageIndex : 0);
  const page = String((data.pageIndex !== undefined ? data.pageIndex : 0) + 1);

  result = result.replace(/\{artist\}/g, artist);
  result = result.replace(/\{user\}/g, artist);
  result = result.replace(/\{title\}/g, title);
  result = result.replace(/\{illustId\}/g, illustId);
  result = result.replace(/\{id\}/g, illustId);
  result = result.replace(/\{index\}/g, index);
  result = result.replace(/\{page\}/g, page);
  result = result.replace(/\{page1\}/g, page);

  const ext = data.ext || 'jpg';
  return `${result}.${ext}`;
}

// Listen for custom filename determination
chrome.downloads.onDeterminingFilename.addListener((item, suggest) => {
  if (pendingFilenames.has(item.url)) {
    const customFilename = pendingFilenames.get(item.url);
    pendingFilenames.delete(item.url); // Clean memory immediately
    suggest({
      filename: customFilename,
      conflictAction: 'uniquify'
    });
    return true;
  }
});

// Convert Blob to Data URL helper
function blobToDataURL(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

// Fetch Image Binary with Referer Header via Service Worker
async function fetchImageAsDataUrl(imageUrl) {
  const response = await fetch(imageUrl, {
    headers: {
      'Referer': 'https://www.pixiv.net/'
    }
  });
  if (!response.ok) {
    throw new Error(`HTTP error! status: ${response.status}`);
  }
  const blob = await response.blob();
  return await blobToDataURL(blob);
}

// Message Listener
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'DOWNLOAD_SINGLE') {
    handleSingleDownload(request.data)
      .then(res => sendResponse({ success: true, res }))
      .catch(err => sendResponse({ success: false, error: err.message }));
    return true;
  }

  if (request.action === 'DOWNLOAD_MULTIPLE') {
    handleMultipleDownloads(request.data)
      .then(res => sendResponse({ success: true, res }))
      .catch(err => sendResponse({ success: false, error: err.message }));
    return true;
  }
});

async function handleSingleDownload(data) {
  const settings = await chrome.storage.local.get(['filenameTemplate', 'saveAsDialog']);
  const template = settings.filenameTemplate || '{artist} - {title} ({illustId}_p{index})';
  const saveAsDialog = settings.saveAsDialog || false;
  
  const customFilename = formatFilename(template, data);
  const dataUrl = await fetchImageAsDataUrl(data.url);

  pendingFilenames.set(dataUrl, customFilename);
  setTimeout(() => pendingFilenames.delete(dataUrl), 30000);

  return new Promise((resolve, reject) => {
    chrome.downloads.download({
      url: dataUrl,
      filename: customFilename,
      saveAs: saveAsDialog,
      conflictAction: 'uniquify'
    }, (downloadId) => {
      if (chrome.runtime.lastError) {
        pendingFilenames.delete(dataUrl);
        reject(chrome.runtime.lastError);
      } else {
        resolve(downloadId);
      }
    });
  });
}

async function handleMultipleDownloads(data) {
  const settings = await chrome.storage.local.get(['filenameTemplate', 'saveAsDialog']);
  const template = settings.filenameTemplate || '{artist} - {title} ({illustId}_p{index})';
  const saveAsDialog = settings.saveAsDialog || false;

  const results = [];
  for (const item of data.items) {
    const itemData = {
      url: item.url,
      title: data.title,
      artist: data.artist,
      illustId: data.illustId,
      pageIndex: item.pageIndex,
      ext: item.ext
    };

    const customFilename = formatFilename(template, itemData);
    const dataUrl = await fetchImageAsDataUrl(item.url);

    pendingFilenames.set(dataUrl, customFilename);
    setTimeout(() => pendingFilenames.delete(dataUrl), 30000);

    const downloadId = await new Promise((resolve) => {
      chrome.downloads.download({
        url: dataUrl,
        filename: customFilename,
        saveAs: saveAsDialog,
        conflictAction: 'uniquify'
      }, (id) => resolve(id));
    });

    results.push(downloadId);
  }
  return results;
}
