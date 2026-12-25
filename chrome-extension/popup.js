const linksSelect = document.getElementById("links");
const formatSelect = document.getElementById("format");
const scanButton = document.getElementById("scan");
const convertButton = document.getElementById("convert");
const statusEl = document.getElementById("status");
const progress = document.getElementById("progress");
const sandboxFrame = document.getElementById("sandbox");

let jobId = 0;

function setBusy(isBusy, text) {
  scanButton.disabled = isBusy;
  convertButton.disabled = isBusy;
  progress.hidden = !isBusy;
  statusEl.textContent = text;
}

function isMeshyUrl(value) {
  if (!value || typeof value !== "string") return false;
  const clean = value.split("#")[0];
  return /\.meshy(?:$|[?&])/i.test(clean)
    || clean.includes("misc/cdn-models")
    || /^https?:\/\/(assets|api)\.meshy\.ai\/[^?#]*\.glb(?:$|[?&])/i.test(clean);
}

function baseNameFromUrl(value) {
  try {
    const path = new URL(value).pathname.split("/").pop() || "model.meshy";
    const decoded = decodeURIComponent(path).replace(/\.(meshy|glb)$/i, "");
    return decoded.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_").replace(/[. ]+$/g, "") || "model";
  } catch {
    return "model";
  }
}

function downloadName(base, format) {
  const clean = base.replace(/\.(stl|obj|mtl|glb|zip)$/i, "");
  return `${clean || "model"}.${format}`;
}

function meshyLabel(url) {
  let file = "";
  try {
    file = decodeURIComponent(new URL(url).pathname.split("/").pop() || "");
  } catch {
    return url;
  }
  if (/_armature\.glb$/i.test(file)) return `⚠ SKELETON ONLY, skip — ${file}`;
  if (/withSkin\.glb$/i.test(file)) return `✔ FULL MODEL (mesh+textures+skeleton) — ${file}`;
  if (/\.glb$/i.test(file)) return `GLB — ${file}`;
  if (/\.meshy$/i.test(file)) return `SOURCE — ${file}`;
  return file || url;
}

function meshyRank(url) {
  if (/withSkin\.glb(?=$|[?&])/i.test(url) && !/_armature/i.test(url)) return 0;
  if (/\.meshy(?=$|[?&])/i.test(url)) return 1;
  if (/\.glb(?=$|[?&])/i.test(url) && !/_armature/i.test(url)) return 2;
  if (/_armature\.glb/i.test(url)) return 3;
  return 4;
}

function scanPageForMeshyLinks() {
  const urls = new Set();
  const add = (value) => {
    if (!value || typeof value !== "string") return;
    try {
      const url = new URL(value, location.href);
      const clean = url.href.split("#")[0];
      const isMeshyAsset = /\.meshy(?:$|[?&])/i.test(clean)
        || clean.includes("misc/cdn-models")
        || /^https?:\/\/(assets|api)\.meshy\.ai\/[^?#]*\.glb(?:$|[?&])/i.test(clean);
      if (isMeshyAsset) urls.add(url.href);
    } catch {
      // Ignore invalid URLs.
    }
  };

  performance.getEntriesByType("resource").forEach((entry) => add(entry.name));
  document.querySelectorAll("a[href]").forEach((el) => add(el.getAttribute("href")));
  document.querySelectorAll("[src]").forEach((el) => add(el.getAttribute("src")));
  document.querySelectorAll("[data-src],[data-url],[data-model-url]").forEach((el) => {
    add(el.getAttribute("data-src"));
    add(el.getAttribute("data-url"));
    add(el.getAttribute("data-model-url"));
  });
  for (const match of document.documentElement.innerHTML.matchAll(/https?:\/\/[^"'<>\\\s]+(?:\.meshy|misc\/cdn-models)[^"'<>\\\s]*/gi)) {
    add(match[0]);
  }

  return [...urls].slice(0, 50);
}

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) throw new Error("Could not access the current tab.");
  return tab;
}

async function getLinksFromActiveTab() {
  const tab = await getActiveTab();
  const all = new Set();

  const remembered = await chrome.runtime.sendMessage({ type: "get-meshy-requests", tabId: tab.id }).catch(() => null);
  for (const link of remembered?.links || []) all.add(link);

  try {
    const response = await chrome.tabs.sendMessage(tab.id, { type: "scan-meshy-links" });
    for (const link of response?.links || []) all.add(link);
  } catch {
    const [result] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: scanPageForMeshyLinks,
    });
    for (const link of result?.result || []) all.add(link);
  }

  return [...all].filter(isMeshyUrl).slice(0, 50);
}

function fillLinks(links) {
  linksSelect.replaceChildren();
  const sorted = [...links].sort((a, b) => meshyRank(a) - meshyRank(b));
  for (const link of sorted) {
    const option = document.createElement("option");
    option.value = link;
    option.textContent = meshyLabel(link);
    option.title = link;
    linksSelect.append(option);
  }
  if (linksSelect.options.length) linksSelect.selectedIndex = 0;
}

function downloadBlob(blob, filename) {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = objectUrl;
    anchor.download = filename;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 60000);
    resolve(filename);
  });
}

function convertInSandbox(buffer, format, options = {}) {
  return new Promise((resolve, reject) => {
    const id = ++jobId;
    const onMessage = (event) => {
      if (event.source !== sandboxFrame.contentWindow || event.data?.id !== id) return;
      window.removeEventListener("message", onMessage);
      if (event.data.ok) resolve(event.data.output);
      else reject(new Error(event.data.error || "Conversion failed"));
    };
    window.addEventListener("message", onMessage);
    const base = options.base || "model";
    sandboxFrame.contentWindow.postMessage({
      type: "convert",
      id,
      format,
      buffer,
      textureFolder: `${base}_textures`,
      mtlName: `${base}.mtl`,
      baseUrl: options.baseUrl,
    }, "*", [buffer]);
  });
}

async function fetchArrayBuffer(url) {
  const response = await fetch(url, { credentials: "include", redirect: "follow" });
  if (!response.ok) throw new Error(`Download failed: ${response.status} ${response.statusText}`);
  return response.arrayBuffer();
}

async function scan() {
  try {
    setBusy(true, "Searching for .meshy files in the current tab network activity...");
    const links = await getLinksFromActiveTab();
    fillLinks(links);
    statusEl.textContent = links.length
      ? `${links.length} .meshy file(s) found.`
      : "No .meshy file found. Reload the page with the extension installed and try again.";
  } catch (error) {
    statusEl.textContent = `Scan error: ${error.message}`;
  } finally {
    setBusy(false, statusEl.textContent);
  }
}

scanButton.addEventListener("click", scan);

formatSelect.addEventListener("change", () => {
  convertButton.textContent = `Download ${formatSelect.value.toUpperCase()}`;
});

convertButton.addEventListener("click", async () => {
  const url = linksSelect.value;
  if (!url) {
    statusEl.textContent = "No .meshy file selected.";
    return;
  }

  try {
    const format = formatSelect.value;
    setBusy(true, "Downloading .meshy...");
    const base = baseNameFromUrl(url);
    const buffer = await fetchArrayBuffer(url);
    setBusy(true, format === "glb" ? "Decoding GLB..." : `Decoding and converting to ${format.toUpperCase()}...`);
    const output = await convertInSandbox(buffer, format, { base, baseUrl: url });

    if (format === "obj" && output?.zip) {
      const zipName = downloadName(base, "zip");
      await downloadBlob(new Blob([output.zip], { type: "application/zip" }), zipName);
      const stats = output.stats || {};
      const details = [
        `${stats.triangles ?? "?"} triangles`,
        `${stats.texCoords ?? 0} UVs`,
        `${(output.textures || []).length} texture file(s)`,
      ];
      const statusLines = [`Saved as ${zipName}: ${details.join(", ")}.`, ...(stats.warnings || [])];
      statusEl.textContent = statusLines.join(" ");
    } else {
      const mimeTypes = { stl: "model/stl", obj: "model/obj", glb: "model/gltf-binary" };
      const name = downloadName(base, format);
      await downloadBlob(new Blob([output], { type: mimeTypes[format] }), name);
      statusEl.textContent = format === "glb"
        ? `Saved as ${name} (textures, skeleton and animations included).`
        : `Saved as ${name}.`;
    }
  } catch (error) {
    statusEl.textContent = `Error: ${error.message}`;
  } finally {
    setBusy(false, statusEl.textContent);
  }
});

document.addEventListener("DOMContentLoaded", scan);
