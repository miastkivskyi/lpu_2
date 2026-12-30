// Карта ЛПУ 3.0 — спільне ядро: Supabase, сесія, дані, діалоги
const SUPABASE_URL = "https://zaoiiafrryeajwoltzvo.supabase.co";
const SUPABASE_KEY = "sb_publishable_ACM7uhhC3PKQxIxvqywgAA_0MuWsE2Y";
const SESSION_KEY = "lpu2_session";

const $ = id => document.getElementById(id);
const fmtDate = d => d ? new Date(d).toLocaleString("uk-UA", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "";

let SESSION = null, PROFILE = null;
const DB = {
  clinics: new Map(), locs: [], specs: new Map(),
  extras: [], corrections: [], hiddenSpecs: [], hiddenClinics: [], deletions: [], rarePending: [], archive: [],
};
const isAdmin = () => !!PROFILE?.is_admin;

// ---------- API ----------
async function api(path, opts = {}) {
  const send = () => fetch(SUPABASE_URL + path, {
    ...opts,
    headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SESSION?.access_token || SUPABASE_KEY}`, ...(opts.headers || {}) },
  });
  if (SESSION && !isFresh(SESSION)) await renewSession();
  let r = await send();
  if (r.status === 401 && SESSION) { await renewSession(SESSION.access_token); r = await send(); }
  const t = await r.text();
  if (!r.ok) {
    let msg = t; try { const j = JSON.parse(t); msg = [j.message, j.details, j.hint].filter(Boolean).join(" · ") || t; } catch {}
    throw new Error(`${r.status}: ${msg}`);
  }
  return t ? JSON.parse(t) : null;
}
const jsonPost = (path, body, prefer = "return=representation", method = "POST") =>
  api(path, { method, headers: { "Content-Type": "application/json", Prefer: prefer }, body: JSON.stringify(body) });
async function fetchAll(path, page = 1000) {
  const out = [];
  for (let from = 0; ; from += page) {
    const rows = await api(path, { headers: { Range: `${from}-${from + page - 1}`, "Range-Unit": "items" } });
    out.push(...rows);
    if (rows.length < page) return out;
  }
}

// ---------- сесія та вхід ----------
// Сесія живе в localStorage, тож переживає закриття сайту й браузера. Токен доступу діє годину
// і поновлюється через refresh_token; поруч лежить імʼя, щоб відновити вхід, якщо сесію скасує сервер.
const isFresh = s => !!s?.access_token && s.expires_at > Date.now() / 1000 + 60;
function readStored() {
  try { return JSON.parse(localStorage.getItem(SESSION_KEY) || sessionStorage.getItem(SESSION_KEY) || "null"); } catch { return null; }
}
function storeSession() {
  const { access_token, refresh_token, expires_at, user } = SESSION;
  const data = JSON.stringify({ access_token, refresh_token, expires_at, user: { id: user.id }, profile: PROFILE });
  try { localStorage.setItem(SESSION_KEY, data); sessionStorage.removeItem(SESSION_KEY); }
  catch { try { sessionStorage.setItem(SESSION_KEY, data); } catch {} }
}
async function authRequest(path, body) {
  const r = await fetch(`${SUPABASE_URL}/auth/v1/${path}`, { method: "POST", headers: { apikey: SUPABASE_KEY, "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const t = await r.text();
  if (!r.ok) throw Object.assign(new Error("Не вдалося створити сесію: " + t), { status: r.status });
  const d = JSON.parse(t);
  return { ...d, expires_at: Math.floor(Date.now() / 1000) + (d.expires_in || 3600) };
}
// Користувача в Supabase створюємо лише тоді, коли людина ввела прізвище; full_name видно там у «Display name».
async function anonSession(surname) {
  SESSION = await authRequest("signup", surname ? { data: { full_name: surname } } : {});
  storeSession();
}
async function createProfile(surname) {
  try { await jsonPost("/rest/v1/lpu_user_profiles", { user_id: SESSION.user.id, surname, is_admin: false }, "return=minimal"); }
  catch (e) { if (!/409|23505|duplicate/i.test(e.message)) throw e; }
  await loadProfile();
}
async function loadProfile() {
  if (!SESSION?.user?.id) { PROFILE = null; return; }
  const rows = await api(`/rest/v1/lpu_user_profiles?select=surname,is_admin&user_id=eq.${encodeURIComponent(SESSION.user.id)}`);
  PROFILE = rows?.[0] || null;
}
// Поновлює токен. Refresh-токен одноразовий, тому вкладки роблять це по черзі й беруть уже оновлену сесію зі сховища.
// staleToken: токен, який сервер щойно відхилив, навіть якщо за часом він ще дійсний.
let renewing = null;
function renewSession(staleToken = null) {
  const run = () => doRenew(staleToken);
  return renewing ||= (navigator.locks ? navigator.locks.request("lpu2_session", run) : run()).finally(() => { renewing = null; });
}
async function doRenew(staleToken) {
  const s = readStored() || SESSION;
  if (isFresh(s) && s.access_token !== staleToken) { SESSION = s; return; }
  try {
    if (!s.refresh_token) throw Object.assign(new Error("Немає refresh-токена"), { status: 400 });
    SESSION = await authRequest("token?grant_type=refresh_token", { refresh_token: s.refresh_token });
    PROFILE ||= s.profile || null;
    storeSession();
  } catch (e) {
    // збій мережі чи сервера: збережений вхід не чіпаємо, спробуємо наступного разу
    if (![400, 401, 403, 404].includes(e.status)) throw e;
    // сесію скасовано: нова сесія з тим самим прізвищем; адміністратор мусить ввести код ще раз
    const old = s.profile;
    SESSION = null; PROFILE = null;
    if (old?.surname && !old.is_admin) {
      SESSION = await authRequest("signup", { data: { full_name: old.surname } });
      await createProfile(old.surname);
      storeSession();
    } else { localStorage.removeItem(SESSION_KEY); sessionStorage.removeItem(SESSION_KEY); }
  }
}
async function ensureSession() {
  const s = readStored();
  if (s?.access_token && s.user?.id) {
    SESSION = s; PROFILE = s.profile || null;
    try {
      if (!isFresh(s)) await renewSession();
    } catch (e) { console.warn(e); SESSION = null; return; } // збій мережі: людину памʼятаємо, прізвище вдруге не питаємо
    if (!SESSION) return;
    await loadProfile().catch(e => console.warn(e));
    if (SESSION) storeSession();
    return;
  }
  SESSION = null; PROFILE = null;
}
// У прізвищі цифр не буває, тож запис із цифрами вважаємо кодом адміністратора й перевіряємо на сервері.
// Невірний код не стає імʼям користувача, тому й не потрапляє в базу чи журнал.
async function signIn(surname) {
  surname = surname.trim();
  if (surname.length < 2 || surname.length > 80) throw new Error("Вкажіть коректне прізвище (2–80 символів).");
  const isCode = /\d/.test(surname);
  if (!isFresh(SESSION) && (SESSION || readStored()?.access_token)) await renewSession();
  if (!SESSION) await anonSession(isCode ? "" : surname);
  if (isCode) {
    const r = await fetch(`${SUPABASE_URL}/functions/v1/admin-code-login`, { method: "POST", headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SESSION.access_token}`, "Content-Type": "application/json" }, body: JSON.stringify({ code: surname }) });
    if (r.status === 403) throw new Error("Перевірте прізвище: у ньому не може бути цифр.");
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || "Не вдалося увійти. Спробуйте ще раз.");
    PROFILE = d.profile;
  } else {
    await loadProfile();
    if (!PROFILE) await createProfile(surname);
  }
  if (!PROFILE) throw new Error("Не вдалося завантажити профіль.");
  storeSession();
}
async function signOut() {
  const token = SESSION?.access_token;
  localStorage.removeItem(SESSION_KEY); sessionStorage.removeItem(SESSION_KEY);
  // скасовуємо сесію й на сервері; якщо не вийшло, на пристрої її вже немає
  if (token) await fetch(`${SUPABASE_URL}/auth/v1/logout?scope=local`, { method: "POST", headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(3000) }).catch(() => {});
  location.reload();
}
// вхід або вихід в одній вкладці одразу діє в інших
window.addEventListener("storage", e => {
  if (e.key !== SESSION_KEY) return;
  const p = readStored()?.profile;
  if ((p?.surname || "") !== (PROFILE?.surname || "") || !!p?.is_admin !== isAdmin()) location.reload();
});

// ---------- дані ----------
async function loadAll() {
  const [clinics, locs, extras, corrections, hiddenClinics, hiddenSpecs] = await Promise.all([
    fetchAll("/rest/v1/map_clinics?select=id,name,specialties&order=id"),
    fetchAll("/rest/v1/map_locations?select=id,clinic_id,address,city,district,categories,level,lat,lng&order=id"),
    api("/rest/v1/clinic_extra_specialties?select=id,clinic_name,specialty,added_by_surname,is_admin,created_at&order=created_at.desc").catch(() => []),
    api(`/rest/v1/specialty_corrections?select=*&order=created_at.desc${isAdmin() ? "" : "&status=eq.approved"}`).catch(() => []),
    api("/rest/v1/clinic_visibility?select=clinic_name,is_hidden,updated_by").catch(() => []),
    api("/rest/v1/clinic_specialty_visibility?select=id,clinic_name,specialty,is_hidden,updated_by").catch(() => []),
  ]);
  DB.extras = extras || []; DB.corrections = corrections || [];
  DB.hiddenClinics = (hiddenClinics || []).filter(x => x.is_hidden);
  DB.hiddenSpecs = (hiddenSpecs || []).filter(x => x.is_hidden);
  if (isAdmin()) await loadAdminData(); else { DB.deletions = []; DB.rarePending = []; DB.archive = []; }

  Object.assign(DB, buildIndex({ clinics, locs, extras: DB.extras, corrections: DB.corrections, hiddenClinics: DB.hiddenClinics, hiddenSpecs: DB.hiddenSpecs }));
}
async function loadAdminData() {
  const [del, rare, arch] = await Promise.all([
    api("/rest/v1/clinic_deletion_requests?select=*&status=eq.pending&order=created_at.asc").catch(() => []),
    api("/rest/v1/rare_service_records?select=*&status=eq.pending&order=created_at.asc&limit=1000").catch(() => []),
    api("/rest/v1/lpu_change_archive?select=*&order=created_at.desc&limit=400").catch(() => []),
  ]);
  DB.deletions = del || []; DB.rarePending = rare || []; DB.archive = arch || [];
}
const visibleClinic = c => c && !c.hidden;

// ---------- діалоги ----------
function openModal(id) { $(id).hidden = false; document.body.classList.add("modal-open"); }
function closeModal(id) { $(id).hidden = true; if (![...document.querySelectorAll(".modal")].some(m => !m.hidden)) document.body.classList.remove("modal-open"); }
document.addEventListener("click", e => { const c = e.target.closest("[data-close]"); if (c) { const m = c.closest(".modal"); if (m) { closeModal(m.id); if (m.id === "askModal") askResolve?.(null); } } });
document.addEventListener("keydown", e => {
  if (e.key !== "Escape") return;
  const open = [...document.querySelectorAll(".modal")].filter(m => !m.hidden && m.id !== "authModal").pop(); // вікно входу не закривається
  if (open) { closeModal(open.id); if (open.id === "askModal") askResolve?.(null); }
});
let askResolve = null;
// ask({title, text, input?: default value, ok}) → Promise<string|true|null>
function ask({ title, text = "", input = null, ok = "OK", danger = false }) {
  $("askTitle").textContent = title; $("askText").textContent = text;
  $("askInputWrap").hidden = input === null; $("askInput").value = input ?? "";
  $("askOk").textContent = ok; $("askOk").classList.toggle("danger", danger);
  openModal("askModal");
  if (input !== null) setTimeout(() => { $("askInput").focus(); $("askInput").select(); }, 30);
  return new Promise(res => { askResolve = v => { askResolve = null; res(v); }; });
}
$("askForm").addEventListener("submit", e => {
  e.preventDefault();
  const v = $("askInputWrap").hidden ? true : $("askInput").value.trim();
  closeModal("askModal"); askResolve?.(v);
});

let statusTimer;
function setStatus(msg, err = false) {
  const el = $("status"); el.textContent = msg; el.classList.toggle("error", !!err);
  clearTimeout(statusTimer); if (msg && !err) statusTimer = setTimeout(() => { el.textContent = ""; }, 6000);
}

// ---------- список з пошуком (замість стандартного datalist) ----------
// items(q) → [{ label, sub?, value? }]; onPick(item, q). allowCustom додає пункт «Додати …» для власного тексту.
function combo(input, { items, onPick, allowCustom = null, empty = "Нічого не знайдено" }) {
  input.removeAttribute("list"); input.setAttribute("autocomplete", "off");
  const host = input.parentElement; host.classList.add("combo-host");
  const box = document.createElement("div"); box.className = "combo-list"; box.hidden = true; host.appendChild(box);
  let list = [], act = -1;
  const render = () => {
    const q = input.value.trim();
    list = items(q).slice(0, 80);
    if (allowCustom && q && !list.some(x => norm(x.label) === norm(q))) list.push({ custom: true, label: allowCustom(q), value: q });
    act = q && list[0] && !list[0].custom && norm(list[0].label).startsWith(norm(q)) ? 0 : -1;
    box.innerHTML = list.length ? list.map((x, i) => `<button type="button" class="combo-item ${x.custom ? "custom" : ""} ${i === act ? "on" : ""}" data-i="${i}"><span>${esc(x.label)}</span>${x.sub ? `<small>${esc(x.sub)}</small>` : ""}</button>`).join("") : `<div class="combo-empty">${esc(empty)}</div>`;
    box.hidden = false;
  };
  const choose = i => { const x = list[i]; if (!x) return; box.hidden = true; onPick(x, input.value.trim()); };
  input.addEventListener("focus", render);
  input.addEventListener("input", render);
  input.addEventListener("keydown", e => {
    if (box.hidden) { if (e.key === "ArrowDown") render(); return; }
    const btns = [...box.querySelectorAll(".combo-item")];
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault(); if (!btns.length) return;
      act = (act + (e.key === "ArrowDown" ? 1 : -1) + btns.length) % btns.length;
      btns.forEach((b, i) => b.classList.toggle("on", i === act)); btns[act].scrollIntoView({ block: "nearest" });
    } else if (e.key === "Enter" && act >= 0) { e.preventDefault(); choose(act); }
    else if (e.key === "Escape") { e.stopPropagation(); box.hidden = true; }
  });
  box.addEventListener("mousedown", e => e.preventDefault());
  box.addEventListener("click", e => { const b = e.target.closest(".combo-item"); if (b) choose(+b.dataset.i); });
  input.addEventListener("blur", () => setTimeout(() => { box.hidden = true; }, 120));
  return { close: () => { box.hidden = true; }, refresh: render };
}
