import { PublicClientApplication } from "@azure/msal-browser";
import { config } from "./config.js";
import "./style.css";

const MAX_SIZE = 10 * 1024 * 1024;
const TYPES = ["image/jpeg", "image/png"];
const $ = (id) => document.getElementById(id);

const state = { photos: [], pollCount: 0, selectedFile: null };

// ---------- Entra ID sign-in (MSAL) ----------
const msal = new PublicClientApplication({
  auth: {
    clientId: config.clientId,
    authority: `https://login.microsoftonline.com/${config.tenantId}`,
    redirectUri: window.location.origin + "/",
  },
  cache: { cacheLocation: "sessionStorage" },
});

async function getToken() {
  const request = { scopes: [config.apiScope], account: msal.getActiveAccount() };
  try {
    return (await msal.acquireTokenSilent(request)).accessToken;
  } catch {
    await msal.acquireTokenRedirect(request); // fall back to an interactive sign-in
  }
}

const login = () => msal.loginRedirect({ scopes: [config.apiScope] });

// ---------- API calls ----------
async function api(path, options = {}) {
  const token = await getToken();
  const res = await fetch(`${config.apiUrl}/api${path}`, {
    ...options,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
  });
  if (res.status === 204) return null;
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
  return body;
}

// Upload to S3 with a pre-signed URL (XHR for the progress bar)
function putWithProgress(url, file, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("Content-Type", file.type);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () =>
      xhr.status >= 200 && xhr.status < 300
        ? resolve()
        : reject(new Error(`Upload to S3 failed (HTTP ${xhr.status})`));
    xhr.onerror = () => reject(new Error("Network error, please try again"));
    xhr.send(file);
  });
}

// ---------- Helpers ----------
let toastTimer;
function toast(message, type = "info") {
  const el = $("toast");
  el.textContent = message;
  el.className = `toast ${type}`;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), 3500);
}

const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
function timeAgo(iso) {
  const diff = (new Date(iso).getTime() - Date.now()) / 1000;
  const units = [["year", 31536000], ["month", 2592000], ["day", 86400], ["hour", 3600], ["minute", 60]];
  for (const [unit, seconds] of units) {
    if (Math.abs(diff) >= seconds) return rtf.format(Math.round(diff / seconds), unit);
  }
  return "just now";
}

const formatSize = (bytes) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;

function initials(name = "") {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return parts.slice(0, 2).map((p) => p[0].toUpperCase()).join("") || "?";
}

const ICON_TRASH =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>';

// ---------- Signed-in / signed-out UI ----------
function renderAuth() {
  const account = msal.getActiveAccount();
  const name = account ? account.name || account.username : "";

  $("loginBtn").hidden = !!account;
  $("logoutBtn").hidden = !account;
  $("userChip").hidden = !account;
  $("welcome").hidden = !!account;
  $("app").hidden = !account;

  $("userName").textContent = name;
  $("avatar").textContent = initials(name);
  $("greeting").textContent = account ? `Hi, ${name.split(" ")[0]} 👋` : "Your gallery";
}

// ---------- Gallery ----------
function renderStats() {
  const { photos } = state;
  $("statTotal").textContent = photos.length;
  $("statPending").textContent = photos.filter((p) => p.status === "PENDING").length;
  const latest = photos.reduce((a, b) => (!a || b.createdAt > a.createdAt ? b : a), null);
  $("statLast").textContent = latest ? timeAgo(latest.createdAt) : "–";
}

function visiblePhotos() {
  const query = $("searchInput").value.trim().toLowerCase();
  const sort = $("sortSelect").value;
  const list = state.photos.filter((p) => (p.title || "").toLowerCase().includes(query));
  if (sort === "new") list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  if (sort === "old") list.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  if (sort === "az") list.sort((a, b) => (a.title || "").localeCompare(b.title || "", "en"));
  return list;
}

function emptyState(title, text) {
  const box = document.createElement("div");
  box.className = "empty";
  const strong = document.createElement("strong");
  strong.textContent = title;
  const p = document.createElement("p");
  p.textContent = text;
  box.append(strong, p);
  return box;
}

function photoCard(photo) {
  const card = document.createElement("article");
  card.className = "card" + (photo.thumbUrl ? "" : " pending");

  const thumb = document.createElement("div");
  thumb.className = "thumb";

  if (photo.thumbUrl) {
    const img = document.createElement("img");
    img.src = photo.thumbUrl;
    img.alt = photo.title || "Photo";
    img.loading = "lazy";
    thumb.append(img);
    thumb.onclick = () => openLightbox(photo);
  } else {
    const shimmer = document.createElement("div");
    shimmer.className = "shimmer";
    const label = document.createElement("div");
    label.className = "pending-label";
    label.innerHTML = '<span class="spinner"></span>';
    label.append("Creating thumbnail…");
    thumb.append(shimmer, label);
  }

  const del = document.createElement("button");
  del.className = "icon-btn delete";
  del.title = "Delete";
  del.setAttribute("aria-label", "Delete photo");
  del.innerHTML = ICON_TRASH;
  del.onclick = (e) => {
    e.stopPropagation();
    deletePhoto(photo);
  };
  thumb.append(del);

  const body = document.createElement("div");
  body.className = "card-body";
  const title = document.createElement("h3");
  title.className = "title";
  title.textContent = photo.title || "Untitled";
  const date = document.createElement("p");
  date.className = "date";
  date.textContent = timeAgo(photo.createdAt);
  date.title = new Date(photo.createdAt).toLocaleString("en-GB");
  body.append(title, date);

  card.append(thumb, body);
  return card;
}

function renderGallery() {
  const gallery = $("gallery");
  gallery.replaceChildren();

  if (state.photos.length === 0) {
    gallery.append(emptyState("No photos yet", "Upload your first memory and it will appear here."));
    return;
  }

  const list = visiblePhotos();
  if (list.length === 0) {
    gallery.append(emptyState("No results", "No photo titles match your search."));
    return;
  }

  for (const photo of list) gallery.append(photoCard(photo));
}

async function loadPhotos() {
  try {
    const { photos } = await api("/photos");
    state.photos = photos;
    renderStats();
    renderGallery();

    // If any thumbnail is still being created, check again in a few seconds
    if (photos.some((p) => p.status === "PENDING") && state.pollCount < 20) {
      state.pollCount++;
      setTimeout(loadPhotos, 3000);
    }
  } catch (err) {
    toast(`Could not load the gallery: ${err.message}`, "error");
  }
}

// ---------- File selection and drag & drop ----------
function resetUploadForm() {
  state.selectedFile = null;
  $("uploadForm").reset();
  $("preview").hidden = true;
  $("preview").removeAttribute("src");
  $("dropHint").hidden = false;
  $("fileInfo").textContent = "No file selected yet";
  $("uploadBtn").disabled = true;
  $("progress").hidden = true;
  $("progressBar").style.width = "0%";
}

function chooseFile(file) {
  if (!file) return;
  if (!TYPES.includes(file.type)) return toast("Only JPEG or PNG images are allowed.", "error");
  if (file.size > MAX_SIZE) return toast("File must be 10 MB or smaller.", "error");

  state.selectedFile = file;
  const preview = $("preview");
  if (preview.src) URL.revokeObjectURL(preview.src);
  preview.src = URL.createObjectURL(file);
  preview.hidden = false;
  $("dropHint").hidden = true;
  $("fileInfo").textContent = `${file.name} · ${formatSize(file.size)}`;
  $("uploadBtn").disabled = false;

  if (!$("titleInput").value) {
    $("titleInput").value = file.name.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ").slice(0, 100);
  }
}

function setupDropzone() {
  const zone = $("dropzone");
  $("fileInput").onchange = (e) => chooseFile(e.target.files[0]);

  ["dragenter", "dragover"].forEach((type) =>
    zone.addEventListener(type, (e) => {
      e.preventDefault();
      zone.classList.add("dragover");
    })
  );
  ["dragleave", "drop"].forEach((type) =>
    zone.addEventListener(type, (e) => {
      e.preventDefault();
      zone.classList.remove("dragover");
    })
  );
  zone.addEventListener("drop", (e) => chooseFile(e.dataTransfer.files[0]));
}

// ---------- Upload and delete ----------
async function uploadPhoto(event) {
  event.preventDefault();
  const file = state.selectedFile;
  if (!file) return;

  $("uploadBtn").disabled = true;
  $("uploadBtn").textContent = "Uploading…";
  $("progress").hidden = false;

  try {
    // 1) Ask the API for a pre-signed upload URL
    const { uploadUrl } = await api("/photos/upload-url", {
      method: "POST",
      body: JSON.stringify({ contentType: file.type, size: file.size, title: $("titleInput").value }),
    });

    // 2) Upload the file directly to S3
    await putWithProgress(uploadUrl, file, (ratio) => {
      $("progressBar").style.width = `${Math.round(ratio * 100)}%`;
    });

    // 3) GA4 custom event
    gtag("event", "upload_photo", {
      file_type: file.type,
      file_size_kb: Math.round(file.size / 1024),
    });

    toast("Uploaded! Your thumbnail will be ready in a few seconds.", "success");
    resetUploadForm();
    state.pollCount = 0;
    await loadPhotos();
  } catch (err) {
    toast(`Error: ${err.message}`, "error");
    $("uploadBtn").disabled = false;
  } finally {
    $("uploadBtn").textContent = "Upload";
  }
}

async function deletePhoto(photo) {
  if (!confirm(`Delete "${photo.title || "Untitled"}"?`)) return;
  try {
    await api(`/photos/${encodeURIComponent(photo.photoId)}`, { method: "DELETE" });
    gtag("event", "delete_photo");
    toast("Photo deleted.", "success");
    await loadPhotos();
  } catch (err) {
    toast(`Could not delete: ${err.message}`, "error");
  }
}

// ---------- Full-screen viewer ----------
function openLightbox(photo) {
  $("lightboxImg").src = photo.originalUrl;
  $("lightboxImg").alt = photo.title || "Photo";
  $("lightboxCaption").textContent = photo.title || "";
  $("lightbox").hidden = false;
  gtag("event", "view_photo");
}

function closeLightbox() {
  $("lightbox").hidden = true;
  $("lightboxImg").removeAttribute("src");
}

// ---------- Startup ----------
async function init() {
  await msal.initialize();

  const result = await msal.handleRedirectPromise();
  if (result?.account) {
    msal.setActiveAccount(result.account);
    gtag("event", "login", { method: "entra_id" });
  } else if (msal.getAllAccounts().length > 0) {
    msal.setActiveAccount(msal.getAllAccounts()[0]);
  }

  $("loginBtn").onclick = login;
  $("heroLoginBtn").onclick = login;
  $("logoutBtn").onclick = () => msal.logoutRedirect({ postLogoutRedirectUri: window.location.origin + "/" });
  $("uploadForm").onsubmit = uploadPhoto;
  $("searchInput").oninput = renderGallery;
  $("sortSelect").onchange = renderGallery;
  $("lightboxClose").onclick = closeLightbox;
  $("lightbox").onclick = (e) => e.target.id === "lightbox" && closeLightbox();
  document.addEventListener("keydown", (e) => e.key === "Escape" && closeLightbox());
  setupDropzone();

  renderAuth();
  if (msal.getActiveAccount()) await loadPhotos();
}

init().catch((err) => toast(`Startup error: ${err.message}`, "error"));