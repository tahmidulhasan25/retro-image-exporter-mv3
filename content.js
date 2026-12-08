(() => {
  if (window.__retroDocLoaded) return;
  window.__retroDocLoaded = true;

  const hasRuntime = typeof chrome !== "undefined" && chrome.runtime && typeof chrome.runtime.sendMessage === "function";
  const iconUrl = hasRuntime ? chrome.runtime.getURL("icons/icon32.png") : "";

  let hoveredUrls = [];
  let isPinned = false;
  let hoverTimer = null;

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

  const tapTray = document.getElementById("retro-tap-tray");
  if (tapTray) tapTray.style.display = "none";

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

  function isRealPhoto(img) {
    const src = img.src || "";
    if (!src || src.startsWith("data:image/svg") || src.startsWith("data:image/gif")) return false;
    const w = img.naturalWidth || img.width || 0;
    const h = img.naturalHeight || img.height || 0;
    if (w < 160 || h < 140) return false;
    const rect = img.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0 && rect.width <= 80 && rect.height <= 80) return false;
    return true;
  }

  function uniqueUrls(imgs) {
    const seen = new Set();
    const out = [];
    for (const img of imgs) {
      if (isRealPhoto(img) && !seen.has(img.src)) {
        seen.add(img.src);
        out.push(img.src);
      }
    }
    return out;
  }

  // Climb from hovered element up to the smallest container holding this post's media/content
  // without swallowing the entire newsfeed (cap container height so whole feed isn't grabbed)
  function findHoveredPostScope(targetEl) {
    if (!targetEl || targetEl === document.body || targetEl === document.documentElement) return null;

    // 1. If cursor is on or inside an image/photo link/collage
    const imgEl = targetEl.tagName === "IMG" ? targetEl : targetEl.closest("img");
    if (imgEl && isRealPhoto(imgEl)) {
      let node = imgEl.parentElement;
      let best = imgEl.parentElement;
      for (let i = 0; i < 8 && node && node !== document.body; i++) {
        const r = node.getBoundingClientRect();
        // Stop before a massive feed wrapper
        if (r.height > window.innerHeight * 1.45) break;
        const found = uniqueUrls([...node.querySelectorAll("img")]);
        if (found.length >= 1) best = node;
        node = node.parentElement;
      }
      return best;
    }

    // 2. If cursor is on post text/header/footer, walk up to nearest post card (not whole feed)
    let node = targetEl;
    for (let i = 0; i < 12 && node && node !== document.body; i++) {
      const r = node.getBoundingClientRect();
      const isCard = node.matches && node.matches('[role="article"], article, .feed-shared-update-v2');
      if (isCard && r.height < window.innerHeight * 1.5) {
        const found = uniqueUrls([...node.querySelectorAll("img")]);
        if (found.length) return node;
      }
      if (r.height > window.innerHeight * 1.5) break;
      node = node.parentElement;
    }

    return null;
  }

  function updateForTarget(targetEl) {
    if (dragging) return;
    const scope = findHoveredPostScope(targetEl);
    if (!scope) return;

    const urls = uniqueUrls([...scope.querySelectorAll("img")]);
    if (!urls.length) return;

    hoveredUrls = urls;
    const countEl = document.getElementById("retro-post-count");
    if (countEl) countEl.textContent = `${urls.length} IMG`;

    if (!isPinned) {
      const rect = scope.getBoundingClientRect();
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

  async function exportHoveredPost(format) {
    const urls = [...hoveredUrls];
    if (!urls.length) {
      notify("HOVER ON A POST FIRST!");
      return;
    }

    if (format === "csv") {
      const rows = [["Serial", "Page Title", "Image URL"], ...urls.map((u, i) => [i + 1, `"${document.title.replace(/"/g, '""')}"`, `"${u}"`])];
      triggerBlobDownload(new Blob([rows.map((r) => r.join(",")).join("\n")], { type: "text/csv;charset=utf-8;" }), "hovered_post_images.csv");
      notify(`EXPORTED ${urls.length} ROWS TO CSV`);
      return;
    }

    notify(`EXPORTING ${urls.length} IMAGE(S) FROM THIS POST...`);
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
      triggerBlobDownload(new Blob([docHtml], { type: "application/msword" }), "hovered_post_images.doc");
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

    triggerBlobDownload(new Blob(chunks, { type: "application/pdf" }), "hovered_post_images.pdf");
    notify(`EXPORTED ${loaded.length} PAGE(S) FROM HOVERED POST`);
  }

  document.addEventListener("mouseover", (e) => {
    if (e.target.closest("#retro-post-bar")) return;
    clearTimeout(hoverTimer);
    hoverTimer = setTimeout(() => updateForTarget(e.target), 80);
  }, true);

  postBar.addEventListener("click", async (e) => {
    e.stopPropagation();
    if (e.target.id === "retro-pin-bar") {
      isPinned = !isPinned;
      e.target.textContent = isPinned ? "PINNED" : "PIN";
      notify(isPinned ? "BAR PINNED ON SCREEN" : "BAR UNPINNED");
      return;
    }

    if (e.target.id === "retro-send-studio") {
      await safeSendMessage({ action: "openStudioTab", format: "pdf", images: hoveredUrls });
      return;
    }

    const btn = e.target.closest("button[data-fmt]");
    if (!btn) return;
    await exportHoveredPost(btn.dataset.fmt);
  });
})();
