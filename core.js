// Карта ЛПУ 3.0 — спільне ядро: Supabase, сесія, дані, діалоги
const SUPABASE_URL = "https://zaoiiafrryeajwoltzvo.supabase.co";
const SUPABASE_KEY = "sb_publishable_ACM7uhhC3PKQxIxvqywgAA_0MuWsE2Y";
const SESSION_KEY = "lpu2_session";

const CATS = [
  { key: "Клініки для дорослих", label: "Дорослі", color: "#2563eb" },
  { key: "Клініки для дітей", label: "Діти", color: "#db2777" },
  { key: "Стоматологія", label: "Стоматологія", color: "#0d9488" },
  { key: "Дитячі стоматології", label: "Дит. стоматологія", color: "#14b8a6" },
  { key: "Лабораторії", label: "Лабораторії", color: "#7c3aed" },
  { key: "Лабораторні обстеження в клініках", label: "Аналізи в клініках", color: "#a78bfa" },
  { key: "КТ", label: "КТ", color: "#ea580c" },
  { key: "МРТ", label: "МРТ", color: "#dc2626" },
  { key: "Виклик лікаря на дім", label: "Виклик додому", color: "#65a30d" },
];
const CAT = Object.fromEntries(CATS.map(c => [c.key, c]));

const $ = id => document.getElementById(id);
const norm = s => String(s || "").toLocaleLowerCase("uk").normalize("NFC").replace(/[’‘`ʼ]/g, "'").replace(/\s+/g, " ").trim();
// Обʼєднання дублікатів спеціальностей: варіант (у нижньому регістрі) → єдина назва. Дитячі не змішуються з дорослими.
const SPEC_MERGE = {"алерголог": "Алерголог","алерголог-імунолог": "Алерголог","ортопед-травматолог": "Ортопед-травматолог","травматолог": "Ортопед-травматолог","ортопед": "Ортопед-травматолог","невролог": "Невролог","невропатолог": "Невролог","дерматовенеролог": "Дерматовенеролог","дерматолог": "Дерматовенеролог","венеролог": "Дерматовенеролог","акушер-гінеколог": "Акушер-гінеколог","гінеколог": "Акушер-гінеколог","гінеколог-ендокрінолог": "Гінеколог-ендокринолог","проктолог": "Проктолог","хірург-проктолог": "Проктолог","вертебролог": "Вертебролог","вертеброневролог": "Вертебролог","мамолог": "Мамолог","онколог-мамолог": "Мамолог","хірург мамолог": "Мамолог","гінеколог-мамолог": "Мамолог","онкодерматолог": "Онкодерматолог","онколог-дерматолог": "Онкодерматолог","мануальний терапевт": "Мануальна терапія","фізіотерапія  мануальна терапія": "Мануальна терапія","кінезіотерапевт": "Кінезіотерапія","фізіотерапія кінезіотерапія": "Кінезіотерапія","дігностика функціональна (екг, еег тд)": "Діагностика функціональна (ЕКГ, ЕЕГ тощо)","дитячий алерголог": "Дитячий алерголог","дитячий алерголог-імунолог": "Дитячий алерголог","дитячий ортопед": "Дитячий ортопед-травматолог","дитячий травматолог": "Дитячий ортопед-травматолог","дитячий невролог": "Дитячий невролог","дитячий невропатолог": "Дитячий невролог","стоматологія дитяча": "Стоматологія дитяча","дитячий стоматолог": "Стоматологія дитяча","дитячий фтізіатр": "Дитячий фтизіатр"};
const SPEC_MERGE_N = new Map(Object.entries(SPEC_MERGE).map(([k, v]) => [norm(k), v]));
const canonSpec = s => SPEC_MERGE_N.get(norm(s)) || s;
const specKey = s => norm(canonSpec(s));
const DEL_MARK = "[видалити]";
// Позначка ЛЛ (листок непрацездатності) у назві спеціальності: «Травматолог +ЛЛ», «Невролог ЛЛ не відкриває».
// Спеціальність обʼєднується з основною («Ортопед-травматолог»), а ЛЛ стає ознакою клініки для цієї спеціальності.
const LLC = "А-ЯҐЄІЇа-яґєії";
const SPEC_LL_NEG = new RegExp(`ЛЛ\\s*(не|не\\s*відкрива\\S*)\\s*(відкрива\\S*)?(?=[^${LLC}]|$)|(^|[^${LLC}])(без|не\\s*відкрива\\S*)\\s*ЛЛ`, "i");
const SPEC_LL_ANY = new RegExp(`(^|[^${LLC}])ЛЛ([^${LLC}]|$)`, "i");
function llParse(raw) {
  const s = String(raw || "");
  if (!SPEC_LL_ANY.test(s)) return { base: s, ll: 0 };
  const ll = SPEC_LL_NEG.test(s) ? -1 : 1;
  const base = s.replace(SPEC_LL_NEG, " ").replace(new RegExp(`[+(]?\\s*(відкрива\\S*\\s*)?ЛЛ(\\s*\\)|\\s*відкрива\\S*)?(?=[^${LLC}]|$)`, "gi"), " ")
    .replace(/[\s+,;:.\-–—()]+$/g, "").replace(/^[\s+,;:.\-–—()]+/g, "").replace(/\s+/g, " ").trim();
  return { base: base || s, ll };
}
const esc = v => String(v ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
const cap = s => s ? s.charAt(0).toLocaleUpperCase("uk") + s.slice(1) : s;
const byUk = (a, b) => String(a).localeCompare(String(b), "uk");
const plural = (n, one, few, many) => { const a = n % 10, b = n % 100; return a === 1 && b !== 11 ? one : a >= 2 && a <= 4 && (b < 10 || b >= 20) ? few : many; };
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
async function anonSession() {
  SESSION = await authRequest("signup", {});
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
    // сесію скасовано: нова сесія з тим самим імʼям; адміністратор мусить увійти з паролем ще раз
    const old = s.profile;
    SESSION = await authRequest("signup", {}); PROFILE = null;
    if (old?.surname && !old.is_admin) await createProfile(old.surname);
    storeSession();
  }
}
async function ensureSession() {
  const s = readStored();
  if (s?.access_token && s.user?.id) {
    SESSION = s; PROFILE = s.profile || null;
    try {
      if (!isFresh(s)) await renewSession();
    } catch (e) { console.warn(e); SESSION = null; PROFILE = null; return; }
    await loadProfile().catch(e => console.warn(e));
    if (SESSION) storeSession();
    return;
  }
  SESSION = null; PROFILE = null;
  await anonSession().catch(e => console.warn(e));
}
// У прізвищі цифр не буває, тож запис із цифрами вважаємо кодом адміністратора й перевіряємо на сервері.
// Невірний код не стає імʼям користувача, тому й не потрапляє в базу чи журнал.
async function signIn(surname) {
  surname = surname.trim();
  if (surname.length < 2 || surname.length > 80) throw new Error("Вкажіть коректне прізвище (2–80 символів).");
  if (!SESSION) await anonSession();
  if (/\d/.test(surname)) {
    if (!isFresh(SESSION)) await renewSession();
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

  const hiddenC = new Set(DB.hiddenClinics.map(x => norm(x.clinic_name)));
  const hiddenS = new Set(DB.hiddenSpecs.map(x => norm(x.clinic_name) + "|" + norm(x.specialty)));
  // найновіше затверджене виправлення перемагає (список відсортовано від нових до старих)
  const corr = new Map(DB.corrections.filter(x => x.status === "approved" && x.corrected_specialty !== DEL_MARK).reverse().map(x => [norm(x.clinic_name) + "|" + norm(x.original_specialty), x.corrected_specialty]));
  const extraBy = new Map();
  DB.extras.forEach(x => { const k = norm(x.clinic_name); (extraBy.get(k) || extraBy.set(k, []).get(k)).push(x); });

  const variants = new Map();
  const addSpec = raw => { const s = canonSpec(raw).trim(), k = norm(s); if (!k) return null; const m = variants.get(k) || variants.set(k, new Map()).get(k); m.set(s, (m.get(s) || 0) + (SPEC_MERGE_N.has(norm(raw)) ? 1000 : 1)); return k; };

  DB.clinics = new Map(); DB.specs = new Map();
  for (const c of clinics) {
    const nk = norm(c.name);
    const base = [], keys = new Set(), ll = new Map();
    const addLL = raw => { const p = llParse(raw), k = addSpec(p.base); if (k && p.ll && !(ll.get(k) < 0)) ll.set(k, p.ll); return k; };
    for (const s of c.specialties || []) {
      const hidden = hiddenS.has(nk + "|" + norm(s));
      const corrected = corr.get(nk + "|" + norm(s)) || "";
      const k = hidden ? specKey(llParse(corrected || s).base) : addLL(corrected || s);
      base.push({ orig: s, corrected, hidden, key: k });
      if (!hidden && k) keys.add(k);
    }
    const ex = extraBy.get(nk) || [];
    for (const x of ex) { x.corrected = corr.get(nk + "|" + norm(x.specialty)) || ""; const k = addLL(x.corrected || x.specialty); if (k) keys.add(k); x.key = k; }
    DB.clinics.set(c.id, { id: c.id, name: c.name, key: nk, hidden: hiddenC.has(nk), base, extras: ex, specs: keys, ll, locs: [], rare: [] });
  }
  for (const [k, m] of variants) DB.specs.set(k, cap([...m.entries()].sort((a, b) => b[1] - a[1])[0][0]));
  DB.locs = locs.filter(l => DB.clinics.has(l.clinic_id) && l.lat != null).map(l => {
    const o = { ...l, clinic: DB.clinics.get(l.clinic_id), cityKey: norm(l.city) };
    o.clinic.locs.push(o);
    return o;
  });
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
  const open = [...document.querySelectorAll(".modal")].filter(m => !m.hidden).pop();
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
