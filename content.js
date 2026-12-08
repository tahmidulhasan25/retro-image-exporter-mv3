(() => {
  if (window.__retroDocLoaded) return;
  window.__retroDocLoaded = true;

  const hasRuntime = typeof chrome !== "undefined" && chrome.runtime && typeof chrome.runtime.sendMessage === "function";
  const iconUrl = hasRuntime ? chrome.runtime.getURL("icons/icon32.png") : "";

  let postImageUrls = [];
  let tappedUrls = new Set();
  let hideTimer = null;
  let isPinned = false;

  const postBar = document.createElement("div");
  postBar.id = "retro-post-bar";
  postBar.innerHTML = `
    <span class="retro-tag" title="Drag bar">
      ${iconUrl ? `<img src="${iconUrl}" class="retro-logo-icon" />` : "[💾]"} RetroDoc
    </span>
    <span class="retro-count-pill" id="retro-post-count">0 IMG</span>
    <button type="button" data-fmt="pdf">PDF</button>
    <button type="button" data-fmt="doc">DOC</button>
    <button type="button" data-fmt="csv">EXCEL</button>
    <button type="button" id="retro-pin-bar" title="Keep bar visible">PIN</button>
    <button type="button" id="retro-send-studio">STUDIO ↗</button>
  `;
  document.body.appendChild(postBar);

  const tapTray = document.createElement("div");
  tapTray.id = "retro-tap-tray";
  tapTray.innerHTML = `
    ${iconUrl ? `<img src="${iconUrl}" class="retro-logo-icon" />` : "[💾]"}
    <span id="retro-tap-count">[0 TAPPED] Alt/Option+Click Img</span>
    <button type="button" id="retro-quick-pdf">SAVE PDF HERE</button>
    <button type="button" id="retro-open-tapped">STUDIO ↗</button>
    <button type="button" id="retro-clear-tapped">X</button>
  `;
  document.body.appendChild(tapTray);

  let dragging = false, dragDx = 0, dragDy = 0;
  postBar.querySelector(".retro-tag").addEventListener("mousedown", (e) => {
    dragging = true;
    const rect = postBar.getBoundingClientRect();
    dragDx = e.clientX - rect.left;
    dragDy = e.clientY - rect.top;
    e.preventDefault();
  });

  document.addEventListener("mousemove", (e) => {
    if (!dragging) return;
    const left = Math.min(window.innerWidth - postBar.offsetWidth - 10, Math.max(10, e.clientX - dragDx));
    const top = Math.min(window.innerHeight - postBar.offsetHeight - 10, Math.max(10, e.clientY - dragDy));
    postBar.style.left = `${left}px`;
    postBar.style.top = `${top}px`;
  });

  document.addEventListener("mouseup", () => {
    dragging = false;
  });

  function notify(text) {
    let box = document.getElementById("retro-toast-msg");
    if (!box) {
      box = document.createElement("div");
      box.id = "retro-toast-msg";
      box.style.cssText = `
        position:fixed; top:14px; left:50%; transform:translateX(-50%);
        z-index:2147483647; background:#000080; color:#fff;
        padding:6px 12px; border:2px solid #fff; font-family:"Courier New",monospace;
        font-size:12px; font-weight:bold; box-shadow:3px 3px 0 #000;
        display:flex; align-items:center; gap:6px;
      `;
      document.body.appendChild(box);
    }
    box.textContent = text;
    box.style.display = "flex";
    clearTimeout(box._t);
    box._t = setTimeout(() => { box.style.display = "none"; }, 3000);
  }

  function safeSendMessage(payload) {
    return new Promise((resolve) => {
      try {
        if (!chrome || !chrome.runtime || typeof chrome.runtime.sendMessage !== "function") {
          notify("REFRESH PAGE AFTER EXT RELOAD!");
          resolve(null);
          return;
        }
        chrome.runtime.sendMessage(payload, (res) => {
          if (chrome.runtime.lastError) {
            resolve(null);
            return;
          }
          resolve(res || null);
        });
      } catch (e) {
        notify("REFRESH PAGE AFTER EXT RELOAD!");
        resolve(null);
      }
    });
  }

  function updateTray() {
    const el = document.getElementById("retro-tap-count");
    if (el) el.textContent = `[${tappedUrls.size} TAPPED] Alt/Option+Click Img`;
  }

  function isLikelyIconOrAvatar(img) {
    const src = img.src || "";
    if (!src || src.startsWith("data:image/svg")) return true;
    const w = img.naturalWidth || img.width || 0;
    const h = img.naturalHeight || img.height || 0;
    if (w < 160 || h < 140) return true;
    // Skip small square profile avatars
    const rect = img.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0 && rect.width <= 72 && rect.height <= 72) return true;
    // Skip images inside nested articles (another post below)
    return false;
  }

  function findScopedPost(targetEl) {
    const article = targetEl.closest('[role="article"], article, .feed-shared-update-v2');
    if (!article) return null;

    // If user hovered/clicked directly on an image or its collage block, narrow to that visual block
    const clickedImg = targetEl.tagName === "IMG" ? targetEl : targetEl.closest("img");
    if (clickedImg) {
      const visualBlock =
        clickedImg.closest('[data-visualcompletion="media-vc-image"]')?.parentElement?.parentElement ||
        clickedImg.closest('a[href*="/photo"], a[href*="fbid="]')?.parentElement?.parentElement ||
        clickedImg.parentElement?.parentElement;
      if (visualBlock && article.contains(visualBlock)) {
        const blockImgs = [...visualBlock.querySelectorAll("img")].filter(
          (im) => !isLikelyIconOrAvatar(im) && im.closest('[role="article"], article, .feed-shared-update-v2') === article
        );
        if (blockImgs.length) return { container: visualBlock, article, imgs: blockImgs };
      }
    }

    // Otherwise collect images belonging strictly to this article (excluding nested articles)
    const directImgs = [...article.querySelectorAll("img")].filter(
      (im) => !isLikelyIconOrAvatar(im) && im.closest('[role="article"], article, .feed-shared-update-v2') === article
    );
    return { container: article, article, imgs: directImgs };
  }

  function extractPostImages(targetEl) {
    const scoped = findScopedPost(targetEl);
    if (!scoped || !scoped.imgs.length) return [];
    const seen = new Set();
    const urls = [];
    for (const img of scoped.imgs) {
      if (!seen.has(img.src)) {
        seen.add(img.src);
        urls.push(img.src);
      }
    }
    return urls;
  }

  function showPostBar(targetEl) {
    if (dragging) return;
    const urls = extractPostImages(targetEl);
    if (!urls.length) return;

    clearTimeout(hideTimer);
    postImageUrls = urls;
    const countEl = document.getElementById("retro-post-count");
    if (countEl) countEl.textContent = `${urls.length} IMG`;

    if (!isPinned) {
      const post = targetEl.closest('[role="article"], article, .feed-shared-update-v2');
      const rect = post ? post.getBoundingClientRect() : { top: 80, right: window.innerWidth - 30 };
      postBar.style.top = `${Math.max(12, Math.min(window.innerHeight - 60, rect.top + 10))}px`;
      postBar.style.left = `${Math.min(window.innerWidth - 400, Math.max(12, rect.right - 390))}px`;
    }
    postBar.style.display = "flex";
  }

  function triggerBlobDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  function urlToCanvasJpeg(url) {
    return new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => {
        try {
          const w = img.naturalWidth || img.width;
          const h = img.naturalHeight || img.height;
          if (!w || !h) return resolve(null);
          const canvas = document.createElement("canvas");
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext("2d");
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          const jpegUrl = canvas.toDataURL("image/jpeg", 0.92);
          const binary = atob(jpegUrl.split(",")[1]);
          const bytes = new Uint8Array(binary.length);
          for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
          resolve({ bytes, width: w, height: h, dataUrl: jpegUrl, url });
        } catch (e) {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = url;
    });
  }

  async function exportHere(format, urls) {
    if (!urls || !urls.length) {
      notify("NO IMAGES FOUND!");
      return;
    }

    if (format === "csv") {
      const rows = [["Serial", "Page Title", "Image URL"], ...urls.map((u, i) => [i + 1, `"${document.title.replace(/"/g, '""')}"`, `"${u}"`])];
      triggerBlobDownload(new Blob([rows.map((r) => r.join(",")).join("\n")], { type: "text/csv;charset=utf-8;" }), "retro_images.csv");
      notify(`EXPORTED ${urls.length} ROWS TO CSV`);
      return;
    }

    notify(`LOADING ${urls.length} IMAGE(S)...`);
    const loaded = [];
    for (const u of urls) {
      const j = await urlToCanvasJpeg(u);
      if (j) loaded.push(j);
    }

    if (!loaded.length) {
      notify("SITE BLOCKED CANVAS -> TRY EXCEL OR STUDIO");
      return;
    }

    if (format === "doc") {
      const body = loaded
        .map((c, i) => `<p>#${i + 1} (${c.width}x${c.height})</p><img src="${c.dataUrl}" style="max-width:100%;height:auto;" /><br/>`)
        .join("");
      const docHtml = `<html xmlns:w='urn:schemas-microsoft-com:office:word'><head><meta charset='utf-8'></head><body>${body}</body></html>`;
      triggerBlobDownload(new Blob([docHtml], { type: "application/msword" }), "retro_images.doc");
      notify(`EXPORTED ${loaded.length} IMAGES TO DOC`);
      return;
    }

    const enc = new TextEncoder();
    const chunks = [];
    const offsets = [0];
    let len = 0;
    const pushStr = (s) => { const a = enc.encode(s); chunks.push(a); len += a.length; };
    const pushBin = (a) => { chunks.push(a); len += a.length; };

    pushStr("%PDF-1.4\n");
    const pageIds = [];
    let objId = 3;

    for (const p of loaded) {
      const pw = 595.28, ph = 841.89;
      const scale = Math.min(pw / p.width, ph / p.height);
      const dw = p.width * scale, dh = p.height * scale;
      const dx = (pw - dw) / 2, dy = (ph - dh) / 2;

      const pObj = objId++, cObj = objId++, iObj = objId++;
      pageIds.push(pObj);

      offsets[pObj] = len;
      pushStr(`${pObj} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw.toFixed(2)} ${ph.toFixed(2)}] /Resources << /XObject << /Im0 ${iObj} 0 R >> >> /Contents ${cObj} 0 R >>\nendobj\n`);

      const st = `q ${dw.toFixed(2)} 0 0 ${dh.toFixed(2)} ${dx.toFixed(2)} ${dy.toFixed(2)} cm /Im0 Do Q\n`;
      offsets[cObj] = len;
      pushStr(`${cObj} 0 obj\n<< /Length ${st.length} >>\nstream\n${st}endstream\nendobj\n`);

      offsets[iObj] = len;
      pushStr(`${iObj} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.bytes.length} >>\nstream\n`);
      pushBin(p.bytes);
      pushStr(`\nendstream\nendobj\n`);
    }

    offsets[1] = len;
    pushStr(`1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`);
    offsets[2] = len;
    pushStr(`2 0 obj\n<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageIds.length} >>\nendobj\n`);

    const xref = len;
    pushStr(`xref\n0 ${objId}\n0000000000 65535 f \n`);
    for (let i = 1; i < objId; i++) pushStr(`${String(offsets[i]).padStart(10, "0")} 00000 n \n`);
    pushStr(`trailer\n<< /Size ${objId} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);

    triggerBlobDownload(new Blob(chunks, { type: "application/pdf" }), "retro_images.pdf");
    notify(`EXPORTED ${loaded.length} PAGES TO PDF`);
  }

  document.addEventListener("mouseover", (e) => {
    if (e.target.closest("#retro-post-bar")) {
      clearTimeout(hideTimer);
      return;
    }
    showPostBar(e.target);
  });

  document.addEventListener("click", (e) => {
    if (e.altKey && e.target.tagName === "IMG" && e.target.src) {
      e.preventDefault();
      e.stopPropagation();
      const src = e.target.src;
      if (tappedUrls.has(src)) {
        tappedUrls.delete(src);
        e.target.classList.remove("retro-picked-img");
        notify(`REMOVED (${tappedUrls.size} SELECTED)`);
      } else {
        tappedUrls.add(src);
        e.target.classList.add("retro-picked-img");
        notify(`TAPPED (${tappedUrls.size} SELECTED)`);
      }
      updateTray();
      return;
    }

    if (!e.target.closest("#retro-post-bar") && !e.target.closest("#retro-tap-tray")) {
      showPostBar(e.target);
    }
  }, true);

  postBar.addEventListener("mouseleave", () => {
    if (isPinned || dragging) return;
    hideTimer = setTimeout(() => {
      postBar.style.display = "none";
    }, 900);
  });

  postBar.addEventListener("click", async (e) => {
    e.stopPropagation();
    const targetUrls = tappedUrls.size ? [...tappedUrls] : postImageUrls;

    if (e.target.id === "retro-pin-bar") {
      isPinned = !isPinned;
      e.target.textContent = isPinned ? "PINNED" : "PIN";
      notify(isPinned ? "BAR PINNED ON SCREEN" : "BAR UNPINNED");
      return;
    }

    if (e.target.id === "retro-send-studio") {
      await safeSendMessage({ action: "openStudioTab", format: "pdf", images: targetUrls });
      return;
    }

    const btn = e.target.closest("button[data-fmt]");
    if (!btn) return;
    await exportHere(btn.dataset.fmt, targetUrls);
  });

  document.getElementById("retro-quick-pdf").addEventListener("click", async (e) => {
    e.stopPropagation();
    const urls = tappedUrls.size ? [...tappedUrls] : postImageUrls;
    await exportHere("pdf", urls);
  });

  document.getElementById("retro-open-tapped").addEventListener("click", async (e) => {
    e.stopPropagation();
    const urls = tappedUrls.size ? [...tappedUrls] : postImageUrls;
    await safeSendMessage({ action: "openStudioTab", format: "pdf", images: urls });
  });

  document.getElementById("retro-clear-tapped").addEventListener("click", (e) => {
    e.stopPropagation();
    tappedUrls.clear();
    document.querySelectorAll(".retro-picked-img").forEach((el) => el.classList.remove("retro-picked-img"));
    updateTray();
    notify("CLEARED TAPPED IMAGES");
  });
})();
