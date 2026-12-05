import { PublicClientApplication } from "@azure/msal-browser";
import { config } from "./config.js";
import "./style.css";

const MAX_SIZE = 10 * 1024 * 1024;
const $ = (id) => document.getElementById(id);

// ---------- Entra ID girişi (MSAL) ----------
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
    await msal.acquireTokenRedirect(request); // sessiz alınamazsa tekrar girişe yönlendir
  }
}

// ---------- API çağrıları ----------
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

// ---------- Arayüz ----------
function setStatus(text, isError = false) {
  $("status").textContent = text;
  $("status").className = isError ? "error" : "";
}

function renderAuth() {
  const account = msal.getActiveAccount();
  $("loginBtn").hidden = !!account;
  $("logoutBtn").hidden = !account;
  $("welcome").hidden = !!account;
  $("app").hidden = !account;
  $("userName").textContent = account ? account.name || account.username : "";
}

function renderGallery(photos) {
  const gallery = $("gallery");
  gallery.replaceChildren();

  if (photos.length === 0) {
    const empty = document.createElement("p");
    empty.textContent = "Henüz fotoğraf yok. İlk fotoğrafını yükle!";
    gallery.append(empty);
    return;
  }

  for (const photo of photos) {
    const card = document.createElement("div");
    card.className = "card";

    if (photo.thumbUrl) {
      const link = document.createElement("a");
      link.href = photo.originalUrl;
      link.target = "_blank";
      const img = document.createElement("img");
      img.src = photo.thumbUrl;
      img.alt = photo.title;
      link.append(img);
      card.append(link);
    } else {
      const placeholder = document.createElement("div");
      placeholder.className = "placeholder";
      placeholder.textContent = "Küçük resim hazırlanıyor…";
      card.append(placeholder);
    }

    const title = document.createElement("p");
    title.className = "title";
    title.textContent = photo.title;

    const date = document.createElement("p");
    date.className = "date";
    date.textContent = new Date(photo.createdAt).toLocaleString("tr-TR");

    const del = document.createElement("button");
    del.textContent = "Sil";
    del.className = "delete";
    del.onclick = () => deletePhoto(photo.photoId);

    card.append(title, date, del);
    gallery.append(card);
  }
}

// ---------- Galeri ----------
let pollCount = 0;

async function loadPhotos() {
  try {
    const { photos } = await api("/photos");
    renderGallery(photos);

    // Küçük resmi henüz hazır olmayan varsa birkaç saniye sonra tekrar bak
    if (photos.some((p) => p.status === "PENDING") && pollCount < 20) {
      pollCount++;
      setTimeout(loadPhotos, 3000);
    }
  } catch (err) {
    setStatus(`Galeri yüklenemedi: ${err.message}`, true);
  }
}

async function uploadPhoto(event) {
  event.preventDefault();
  const file = $("fileInput").files[0];
  if (!file) return;
  if (!["image/jpeg", "image/png"].includes(file.type)) return setStatus("Sadece JPEG veya PNG yükleyebilirsin.", true);
  if (file.size > MAX_SIZE) return setStatus("Dosya en fazla 10 MB olabilir.", true);

  $("uploadBtn").disabled = true;
  setStatus("Yükleniyor…");

  try {
    // 1) API'den imzalı yükleme linki al
    const { uploadUrl } = await api("/photos/upload-url", {
      method: "POST",
      body: JSON.stringify({ contentType: file.type, size: file.size, title: $("titleInput").value }),
    });

    // 2) Dosyayı doğrudan S3'e yükle
    const put = await fetch(uploadUrl, { method: "PUT", headers: { "Content-Type": file.type }, body: file });
    if (!put.ok) throw new Error(`S3 yüklemesi başarısız (HTTP ${put.status})`);

    // 3) GA4 custom event
    gtag("event", "upload_photo", {
      file_type: file.type,
      file_size_kb: Math.round(file.size / 1024),
    });

    setStatus("Yüklendi! Küçük resim birkaç saniye içinde hazır olacak.");
    $("uploadForm").reset();
    pollCount = 0;
    await loadPhotos();
  } catch (err) {
    setStatus(`Hata: ${err.message}`, true);
  } finally {
    $("uploadBtn").disabled = false;
  }
}

async function deletePhoto(photoId) {
  if (!confirm("Bu fotoğrafı silmek istediğine emin misin?")) return;
  try {
    await api(`/photos/${encodeURIComponent(photoId)}`, { method: "DELETE" });
    gtag("event", "delete_photo");
    await loadPhotos();
  } catch (err) {
    setStatus(`Silinemedi: ${err.message}`, true);
  }
}

// ---------- Başlangıç ----------
async function init() {
  await msal.initialize();

  const result = await msal.handleRedirectPromise();
  if (result?.account) {
    msal.setActiveAccount(result.account);
    gtag("event", "login", { method: "entra_id" });
  } else if (msal.getAllAccounts().length > 0) {
    msal.setActiveAccount(msal.getAllAccounts()[0]);
  }

  $("loginBtn").onclick = () => msal.loginRedirect({ scopes: [config.apiScope] });
  $("logoutBtn").onclick = () => msal.logoutRedirect({ postLogoutRedirectUri: window.location.origin + "/" });
  $("uploadForm").onsubmit = uploadPhoto;

  renderAuth();
  if (msal.getActiveAccount()) await loadPhotos();
}

init().catch((err) => setStatus(`Başlatma hatası: ${err.message}`, true));