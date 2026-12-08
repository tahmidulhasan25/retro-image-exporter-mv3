chrome.action.onClicked.addListener(() => {
  chrome.tabs.create({ url: chrome.runtime.getURL("app.html") });
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.action === "openStudioTab") {
    chrome.storage.local.set(
      {
        pendingImages: msg.images || [],
        preferredFormat: msg.format || "pdf"
      },
      () => {
        chrome.tabs.create({ url: chrome.runtime.getURL("app.html") });
        sendResponse({ ok: true });
      }
    );
    return true;
  }

  if (msg.action === "fetchImageBlobUrl") {
    fetch(msg.url)
      .then((res) => {
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.blob();
      })
      .then((blob) => {
        const reader = new FileReader();
        reader.onloadend = () => sendResponse({ dataUrl: reader.result });
        reader.readAsDataURL(blob);
      })
      .catch((err) => sendResponse({ error: err.message }));
    return true;
  }
});
