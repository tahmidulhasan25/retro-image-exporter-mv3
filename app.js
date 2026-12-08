const dropZone = document.getElementById("dropZone");
const fileInput = document.getElementById("fileInput");
const previewList = document.getElementById("previewList");
const statusBar = document.getElementById("statusBar");
const fileNameInput = document.getElementById("fileName");
const pageSizeSelect = document.getElementById("pageSize");

let imageItems = [];

function setStatus(msg) {
  statusBar.textContent = msg;
}

dropZone.addEventListener("click", () => fileInput.click());
dropZone.addEventListener("dragover", (e) => {
  e.preventDefault();
  dropZone.classList.add("dragover");
});
dropZone.addEventListener("dragleave", () => dropZone.classList.remove("dragover"));
dropZone.addEventListener("drop", (e) => {
  e.preventDefault();
  dropZone.classList.remove("dragover");
  handleFiles(e.dataTransfer.files);
});

fileInput.addEventListener("change", (e) => {
  handleFiles(e.target.files);
  fileInput.value = "";
});

async function handleFiles(files) {
  const validFiles = [...files].filter((f) => f.type.startsWith("image/"));
  if (!validFiles.length) return;

  for (const file of validFiles) {
    const dataUrl = await readAsDataURL(file);
    const dims = await getImageDimensions(dataUrl);
    imageItems.push({
      id: crypto.randomUUID(),
      name: file.name,
      sizeKB: (file.size / 1024).toFixed(1),
      width: dims.width,
      height: dims.height,
      dataUrl
    });
  }
  renderPreviews();
  setStatus(`LOADED ${imageItems.length} IMAGE(S).`);
}

function readAsDataURL(file) {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.readAsDataURL(file);
  });
}

function getImageDimensions(src) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.width, height: img.height });
    img.src = src;
  });
}

function renderPreviews() {
  previewList.innerHTML = "";
  imageItems.forEach((item, index) => {
    const card = document.createElement("div");
    card.className = "thumb-card";
    card.innerHTML = `
      <button class="remove-btn" data-id="${item.id}" title="Remove">X</button>
      <img src="${item.dataUrl}" alt="${item.name}" />
      <span>#${index + 1} ${item.name}</span>
      <span>${item.width}x${item.height} (${item.sizeKB}KB)</span>
    `;
    previewList.appendChild(card);
  });
}

previewList.addEventListener("click", (e) => {
  const btn = e.target.closest(".remove-btn");
  if (!btn) return;
  imageItems = imageItems.filter((item) => item.id !== btn.dataset.id);
  renderPreviews();
  setStatus(`UPDATED: ${imageItems.length} IMAGE(S) IN QUEUE.`);
});

document.getElementById("clearBtn").addEventListener("click", () => {
  imageItems = [];
  renderPreviews();
  setStatus("QUEUE CLEARED.");
});

function getBaseName() {
  return (fileNameInput.value || "retro_bundle").trim().replace(/[^\w\-]+/g, "_");
}

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Convert any image to clean JPEG bytes for native PDF embedding
async function toJpegData(item) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0);
      const jpegUrl = canvas.toDataURL("image/jpeg", 0.92);
      const binary = atob(jpegUrl.split(",")[1]);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      resolve({ bytes, width: img.width, height: img.height });
    };
    img.src = item.dataUrl;
  });
}

// Native zero-dependency multi-page PDF generator
document.getElementById("exportPdfBtn").addEventListener("click", async () => {
  if (!imageItems.length) return setStatus("ERROR: NO IMAGES SELECTED.");
  setStatus("GENERATING RETRO PDF...");

  const encoder = new TextEncoder();
  const chunks = [];
  const offsets = [0];
  let byteLength = 0;

  function pushStr(str) {
    const arr = encoder.encode(str);
    chunks.push(arr);
    byteLength += arr.length;
  }

  function pushBytes(arr) {
    chunks.push(arr);
    byteLength += arr.length;
  }

  pushStr("%PDF-1.4\n");

  const pageMode = pageSizeSelect.value;
  const pageIds = [];
  let objId = 3;

  const processed = [];
  for (const item of imageItems) {
    processed.push(await toJpegData(item));
  }

  for (let i = 0; i < processed.length; i++) {
    const { bytes, width, height } = processed[i];
    let pw = width, ph = height;
    if (pageMode === "a4") { pw = 595.28; ph = 841.89; }
    else if (pageMode === "letter") { pw = 612; ph = 792; }

    const scale = Math.min(pw / width, ph / height);
    const dw = width * scale;
    const dh = height * scale;
    const dx = (pw - dw) / 2;
    const dy = (ph - dh) / 2;

    const pageObjId = objId++;
    const contentObjId = objId++;
    const imgObjId = objId++;
    pageIds.push(pageObjId);

    // Page object
    offsets[pageObjId] = byteLength;
    pushStr(`${pageObjId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw.toFixed(2)} ${ph.toFixed(2)}] /Resources << /XObject << /Im0 ${imgObjId} 0 R >> >> /Contents ${contentObjId} 0 R >>\nendobj\n`);

    // Content stream
    const stream = `q ${dw.toFixed(2)} 0 0 ${dh.toFixed(2)} ${dx.toFixed(2)} ${dy.toFixed(2)} cm /Im0 Do Q\n`;
    offsets[contentObjId] = byteLength;
    pushStr(`${contentObjId} 0 obj\n<< /Length ${stream.length} >>\nstream\n${stream}endstream\nendobj\n`);

    // Image XObject
    offsets[imgObjId] = byteLength;
    pushStr(`${imgObjId} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${bytes.length} >>\nstream\n`);
    pushBytes(bytes);
    pushStr(`\nendstream\nendobj\n`);
  }

  // Catalog (1) & Pages (2)
  offsets[1] = byteLength;
  pushStr(`1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`);

  offsets[2] = byteLength;
  pushStr(`2 0 obj\n<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageIds.length} >>\nendobj\n`);

  const xrefPos = byteLength;
  pushStr(`xref\n0 ${objId}\n0000000000 65535 f \n`);
  for (let i = 1; i < objId; i++) {
    pushStr(`${String(offsets[i]).padStart(10, "0")} 00000 n \n`);
  }
  pushStr(`trailer\n<< /Size ${objId} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`);

  const blob = new Blob(chunks, { type: "application/pdf" });
  triggerDownload(blob, `${getBaseName()}.pdf`);
  setStatus(`SUCCESS: EXPORTED ${getBaseName()}.pdf`);
});

// Export Word-compatible .doc with embedded images
document.getElementById("exportDocBtn").addEventListener("click", () => {
  if (!imageItems.length) return setStatus("ERROR: NO IMAGES SELECTED.");
  const htmlBody = imageItems
    .map(
      (item, idx) =>
        `<div style="page-break-after:always;text-align:center;">
          <p><strong>#${idx + 1} - ${item.name}</strong> (${item.width}x${item.height})</p>
          <img src="${item.dataUrl}" style="max-width:100%;height:auto;" />
        </div>`
    )
    .join("");
  const docContent = `<html xmlns:o='urn:schemas-microsoft-com:office:office' xmlns:w='urn:schemas-microsoft-com:office:word' xmlns='http://www.w3.org/TR/REC-html40'><head><meta charset='utf-8'></head><body>${htmlBody}</body></html>`;
  const blob = new Blob([docContent], { type: "application/msword" });
  triggerDownload(blob, `${getBaseName()}.doc`);
  setStatus(`SUCCESS: EXPORTED ${getBaseName()}.doc`);
});

// Export Excel-compatible .csv manifest
document.getElementById("exportCsvBtn").addEventListener("click", () => {
  if (!imageItems.length) return setStatus("ERROR: NO IMAGES SELECTED.");
  const rows = [
    ["Serial", "File Name", "Width (px)", "Height (px)", "Size (KB)"],
    ...imageItems.map((item, i) => [i + 1, `"${item.name}"`, item.width, item.height, item.sizeKB])
  ];
  const csv = rows.map((r) => r.join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  triggerDownload(blob, `${getBaseName()}.csv`);
  setStatus(`SUCCESS: EXPORTED ${getBaseName()}.csv`);
});

// Auto-import images sent from Facebook / LinkedIn / Instagram surface
chrome.storage.local.get(["pendingImages", "preferredFormat"], async (data) => {
  if (!data.pendingImages || !data.pendingImages.length) return;
  setStatus(`IMPORTING ${data.pendingImages.length} IMAGE(S) FROM PAGE...`);

  let idx = 1;
  for (const url of data.pendingImages) {
    try {
      const res = await new Promise((resolve) =>
        chrome.runtime.sendMessage({ action: "fetchImageAsDataUrl", url }, resolve)
      );
      if (res && res.dataUrl) {
        const dims = await getImageDimensions(res.dataUrl);
        imageItems.push({
          id: crypto.randomUUID(),
          name: `social_img_${idx++}.jpg`,
          sizeKB: ((res.dataUrl.length * 0.75) / 1024).toFixed(1),
          width: dims.width,
          height: dims.height,
          dataUrl: res.dataUrl
        });
      }
    } catch (e) {
      console.warn("Skipped image:", url);
    }
  }

  chrome.storage.local.remove(["pendingImages", "preferredFormat"]);
  renderPreviews();
  setStatus(`IMPORTED ${imageItems.length} IMAGE(S). REMOVE UNWANTED & EXPORT!`);
});
