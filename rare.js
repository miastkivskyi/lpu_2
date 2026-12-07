// Карта ЛПУ 3.0 — рідкісні послуги на тій самій карті
const RARE_CATS = [
  { key: "Лікар", color: "#2563eb" }, { key: "Обстеження", color: "#ea580c" }, { key: "Послуга", color: "#0d9488" },
  { key: "Масаж", color: "#db2777" }, { key: "Фізіотерапія", color: "#7c3aed" }, { key: "Мануальна терапія", color: "#a16207" }, { key: "ЛФК", color: "#65a30d" },
];
let RARE = [], rareByLoc = new Map(), rareCluster = null, rareLimit = 150, rareLoaded = false;
const rstate = { q: "", city: "", cats: new Set(), mode: "" };

// Листок непрацездатності (ЛЛ): у формі обирається окремо і зберігається міткою на початку «Умов»;
// для старих записів ознака береться з тексту («ЛЛ за показами», «БЕЗ ЛЛ», «непрацездатність»).
const LL_ON = "Відкриває ЛЛ", LL_OFF = "Без ЛЛ";
const LL_TAG = /^\s*(Відкриває ЛЛ|Без ЛЛ)\s*[·;,.]?\s*/;
const LL_WORD = /^(лл|лн|лікарнян\S*|непрацездатн\S*|листок|лист|листа)$/;
const LL_LETTERS = "А-ЯҐЄІЇа-яґєії";
const LL_NEG = new RegExp(`(^|[^${LL_LETTERS}])(без|не|нема[єа]?)\\s*(ЛЛ|лікарнян|листк|листа непрац)`, "i");
const LL_POS = new RegExp(`(^|[^${LL_LETTERS}])ЛЛ([^${LL_LETTERS}]|$)|непрацездатн|лікарнян(ий|ого|ому|і|их)([^${LL_LETTERS}]|$)`, "i");
function llState(r) {
  if (r._ll !== undefined) return r._ll;
  const t = [r.name, r.clinic, r.conditions, r.notes, r.availability].join(" ");
  return (r._ll = LL_NEG.test(t) ? -1 : LL_POS.test(t) ? 1 : 0);
}

const baseKey = s => norm(s).replace(/\(.*?\)/g, " ").replace(/["«»“”„]/g, "").replace(/(^|\s)г\.?\s?о\.?(?=\s|$)/g, " ")
  .replace(/\s(філіал|filial).*$/, " ").replace(/[+]/g, " ").replace(/[.,;:\-–—\s]+$/g, "").replace(/\s+/g, " ").trim();
const distKey = s => norm(s).replace(/['’]/g, "").replace(/ район$/, "").slice(0, 5);

async function loadRare() {
  try {
    RARE = await fetchAll("/rest/v1/rare_service_records?select=id,category,name,city,area,clinic,address,availability,price,conditions,notes,status&status=eq.approved&order=city.asc,name.asc");
  } catch (e) { RARE = []; setStatus("Не вдалося завантажити рідкісні послуги: " + e.message, true); }
  rareLoaded = true; rareIndex(); fillRareCities();
}
// звʼязуємо записи з адресами клінік, лише коли збіг однозначний
function rareIndex() {
  rareByLoc = new Map();
  const byKey = new Map();
  for (const c of DB.clinics.values()) { if (c.hidden) continue; const k = baseKey(c.name); if (k) (byKey.get(k) || byKey.set(k, []).get(k)).push(c); }
  const keys = [...byKey.keys()];
  for (const r of RARE) {
    r.locs = []; r.cityKey = norm(r.city);
    const k = baseKey(r.clinic); if (!k) continue;
    let cands = byKey.get(k) || [];
    if (!cands.length && k.length >= 5) cands = keys.filter(x => x.length >= 5 && (x.startsWith(k + " ") || k.startsWith(x + " "))).flatMap(x => byKey.get(x));
    let locs = cands.flatMap(c => c.locs).filter(l => l.cityKey === r.cityKey);
    if (r.area && locs.length > 1) { const dk = distKey(r.area); const f = locs.filter(l => l.district && distKey(l.district) === dk); if (f.length) locs = f; }
    if (locs.length && locs.length <= 3) {
      r.locs = locs;
      // запис рідкісних «лікар … ЛЛ» дає клініці ознаку ЛЛ для цієї спеціальності
      if (llState(r) === 1) { const sk = specKey(llParse(r.name).base); if (DB.specs.has(sk)) locs.forEach(l => { if (!l.clinic.ll.has(sk)) l.clinic.ll.set(sk, 1); }); }
      locs.forEach(l => (rareByLoc.get(l.id) || rareByLoc.set(l.id, []).get(l.id)).push(r));
    }
  }
}
const rareAt = loc => rareByLoc.get(loc.id) || [];
const rareForClinic = c => [...new Set(c.locs.flatMap(rareAt))];
const rareColor = cat => (RARE_CATS.find(c => c.key === cat) || {}).color || "#475569";

function rareCardHtml(r, compact = false, pending = false) {
  const c = r.locs?.[0]?.clinic;
  const line = (label, v) => v ? `<div class="r-line"><span>${label}</span>${esc(v)}</div>` : "";
  return `<article class="r-card ${compact ? "compact" : ""}">
    <div class="r-top"><span class="r-tags"><span class="r-cat" style="--c:${rareColor(r.category)}">${esc(r.category)}</span>${llState(r) > 0 ? `<span class="r-ll" title="Відкриває листок непрацездатності">ЛЛ</span>` : llState(r) < 0 ? `<span class="r-ll off" title="Не відкриває листок непрацездатності">без ЛЛ</span>` : ""}</span>${r.locs?.length ? `<span class="r-pin" title="Є точка на карті">● на карті</span>` : ""}</div>
    <h4>${esc(r.name)}</h4>
    ${compact ? "" : `<div class="r-clinic">${c ? `<button type="button" class="lnk" data-rare-open="${c.id}" data-loc="${r.locs[0].id}">${esc(r.clinic)}</button>` : esc(r.clinic)}</div>`}
    <div class="r-meta">${esc(r.city)}${r.area ? " · " + esc(r.area) : ""}${r.address ? " · " + esc(r.address) : ""}</div>
    ${line("Вартість", r.price)}${line("Наявність", r.availability)}${line("Умови", r.conditions)}${line("Примітки", r.notes)}
    ${pending ? `<small class="muted">Запропонував: ${esc(r.submitted_by_surname || "—")} · ${fmtDate(r.created_at)}</small>` : ""}
    ${!pending && (isAdmin() || (!compact && r.locs?.length)) ? `<div class="r-acts">
      ${!compact && r.locs?.length ? `<button type="button" class="btn sm" data-rare-focus="${r.id}">Показати на карті</button>` : ""}
      ${isAdmin() ? `<button type="button" class="btn sm" data-rare-edit="${r.id}">Редагувати</button><button type="button" class="btn sm danger" data-rare-del="${r.id}">Видалити</button>` : ""}
    </div>` : ""}
  </article>`;
}

function rareMatches(r) {
  if (rstate.city && r.cityKey !== rstate.city) return false;
  if (rstate.cats.size && !rstate.cats.has(r.category)) return false;
  if (rstate.mode === "map" && !r.locs.length) return false;
  if (rstate.mode === "ll" && llState(r) !== 1) return false;
  if (rstate.q) {
    // слова «ЛЛ», «лікарняний», «непрацездатність» у пошуку = фільтр «відкриває ЛЛ»
    const words = rstate.q.split(" "), rest = words.filter(w => !LL_WORD.test(w));
    if (rest.length < words.length && llState(r) !== 1) return false;
    const hay = norm([r.name, r.clinic, r.area, r.address, r.notes, r.conditions, r.availability, r.price].join(" "));
    if (!rest.every(w => hay.includes(w))) return false;
  }
  return true;
}
function rareLayerOff() { if (rareCluster && map.hasLayer(rareCluster)) map.removeLayer(rareCluster); }
function rareShow(fit = true) {
  if (state.tab !== "rare") return;
  if (!rareLoaded) { $("rlist").innerHTML = `<div class="empty"><b>Завантажую каталог…</b></div>`; return; }
  const res = RARE.filter(rareMatches);
  // карта
  if (!rareCluster) rareCluster = makeCluster("amber");
  rareCluster.clearLayers();
  const byLoc = new Map();
  res.forEach(r => r.locs.forEach(l => (byLoc.get(l) || byLoc.set(l, []).get(l)).push(r)));
  const pts = [];
  rareCluster.addLayers([...byLoc.entries()].map(([loc, rs]) => {
    pts.push([loc.lat, loc.lng]);
    const m = L.marker([loc.lat, loc.lng], { icon: L.divIcon({ className: "pin rare", html: `<span>${rs.length}</span>`, iconSize: [28, 28], iconAnchor: [14, 14], popupAnchor: [0, -12] }), title: loc.clinic.name });
    m.bindPopup(() => `<div class="pop"><h3>${esc(loc.clinic.name)}</h3><p class="addr">${esc(loc.address)}</p><p class="meta">${esc(loc.city)}${loc.district ? " · " + esc(loc.district) : ""}</p>
      <ul class="pop-rare">${rs.slice(0, 8).map(r => `<li><i style="background:${rareColor(r.category)}"></i>${esc(r.name)}${r.price ? `<small>${esc(r.price)}</small>` : ""}</li>`).join("")}</ul>
      ${rs.length > 8 ? `<p class="meta">та ще ${rs.length - 8}</p>` : ""}
      <div class="pop-actions"><button type="button" class="primary" data-open-clinic="${loc.clinic.id}" data-loc="${loc.id}">Картка клініки</button><a href="https://www.google.com/maps/dir/?api=1&destination=${loc.lat},${loc.lng}" target="_blank" rel="noopener">Маршрут ↗</a></div></div>`, { maxWidth: 320, minWidth: 260 });
    loc._rareMarker = m;
    return m;
  }));
  if (!map.hasLayer(rareCluster)) map.addLayer(rareCluster);
  if (fit && (rstate.q || rstate.city || rstate.cats.size)) fitTo(pts);
  // список
  const onMap = res.filter(r => r.locs.length).length;
  $("rcount").textContent = res.length.toLocaleString("uk");
  $("rcountLabel").textContent = `${plural(res.length, "запис", "записи", "записів")} · ${onMap} на карті`;
  $("rlist").innerHTML = res.length ? res.slice(0, rareLimit).map(r => rareCardHtml(r)).join("") + (res.length > rareLimit ? `<button class="more-btn" data-rmore type="button">Показати ще (${res.length - rareLimit})</button>` : "")
    : `<div class="empty"><b>Нічого не знайдено</b><p>Спробуйте інше слово або приберіть фільтри.</p></div>`;
  syncHash();
}
function fillRareCities() {
  $("rcity").innerHTML = cityOptions(RARE.map(r => ({ city: r.city, cityKey: norm(r.city) })));
  $("rcity").value = rstate.city;
}
function renderRareCats() {
  $("rcats").innerHTML = RARE_CATS.map(c => `<button type="button" class="cat ${rstate.cats.has(c.key) ? "on" : ""}" data-rcat="${esc(c.key)}" style="--c:${c.color}"><i></i>${esc(c.key)}</button>`).join("");
}
function rareHash(p) {
  if (rstate.q) p.set("rq", rstate.q); if (rstate.city) p.set("rcity", rstate.city); if (rstate.mode) p.set("rmode", rstate.mode);
  rstate.cats.forEach(c => p.append("rt", c));
}
function rareReadHash(p) {
  rstate.q = p.get("rq") || ""; rstate.city = p.get("rcity") || ""; rstate.mode = p.get("rmode") || "";
  rstate.cats = new Set(p.getAll("rt")); $("rq").value = rstate.q; $("rmode").value = rstate.mode; renderRareCats();
}

// ---------- пропозиція / редагування ----------
let rareEditing = null;
function openRareForm(r = null) {
  if (!r && !requireLogin(() => openRareForm())) return;
  if (r && !isAdmin()) return;
  rareEditing = r;
  $("rareForm").reset(); $("rareError").textContent = "";
  $("rfCategory").innerHTML = RARE_CATS.map(c => `<option>${esc(c.key)}</option>`).join("");
  $("rareFormTitle").textContent = r ? "Редагувати запис" : isAdmin() ? "Новий запис" : "Запропонувати запис";
  $("rareFormNote").textContent = r || isAdmin() ? "Зміни побачать усі одразу після збереження." : "Запис стане видимим усім після перевірки адміністратором.";
  $("rareSubmit").textContent = r ? "Зберегти" : isAdmin() ? "Додати" : "Надіслати на розгляд";
  if (r) {
    const set = (id, v) => { $(id).value = v || ""; };
    set("rfCategory", r.category); set("rfName", r.name); set("rfCity", r.city); set("rfArea", r.area); set("rfClinic", r.clinic);
    set("rfAddress", r.address); set("rfPrice", r.price); set("rfAvailability", r.availability); set("rfNotes", r.notes);
    const m = (r.conditions || "").match(LL_TAG);
    set("rfConditions", (r.conditions || "").replace(LL_TAG, ""));
    $("rfLL").value = m ? (m[1] === LL_ON ? "on" : "off") : llState(r) > 0 ? "on" : llState(r) < 0 ? "off" : "";
  } else if (openClinicId) {
    const c = DB.clinics.get(openClinicId), l = c?.locs[0];
    $("rfClinic").value = c?.name || ""; $("rfCity").value = l?.city || "";
    if (c?.locs.length === 1) { $("rfAddress").value = l.address || ""; $("rfArea").value = (l.district || "").replace(/ район$/, ""); }
  }
  openModal("rareModal");
}
async function saveRare(e) {
  e.preventDefault();
  const btn = $("rareSubmit"); btn.disabled = true; $("rareError").textContent = "";
  const body = {
    category: $("rfCategory").value, name: $("rfName").value.trim(), city: $("rfCity").value.trim(), area: $("rfArea").value.trim(),
    clinic: $("rfClinic").value.trim(), address: $("rfAddress").value.trim(), price: $("rfPrice").value.trim(),
    availability: $("rfAvailability").value.trim(), conditions: $("rfConditions").value.trim().replace(LL_TAG, ""), notes: $("rfNotes").value.trim(),
  };
  const ll = $("rfLL").value === "on" ? LL_ON : $("rfLL").value === "off" ? LL_OFF : "";
  if (ll) body.conditions = body.conditions ? `${ll} · ${body.conditions}` : ll;
  try {
    if (rareEditing) {
      await api(`/rest/v1/rare_service_records?id=eq.${rareEditing.id}`, { method: "PATCH", headers: { "Content-Type": "application/json", Prefer: "return=minimal" }, body: JSON.stringify({ ...body, updated_at: new Date().toISOString() }) });
    } else {
      const rows = await jsonPost("/rest/v1/rare_service_records", { ...body, status: "pending", submitted_by_surname: PROFILE.surname, user_id: SESSION.user.id });
      if (isAdmin() && rows?.[0]?.id) await reviewRare(rows[0].id, "approved", true);
    }
    closeModal("rareModal");
    await refreshRare(rareEditing ? "Запис оновлено." : isAdmin() ? "Запис додано." : "Дякуємо! Пропозицію передано адміністратору.");
  } catch (err) { $("rareError").textContent = err.message; }
  finally { btn.disabled = false; }
}
async function reviewRare(id, status, quiet = false) {
  await api(`/rest/v1/rare_service_records?id=eq.${id}`, { method: "PATCH", headers: { "Content-Type": "application/json", Prefer: "return=minimal" }, body: JSON.stringify({ status, reviewed_by: PROFILE.surname, reviewed_at: new Date().toISOString() }) });
  if (!quiet) await refreshRare(status === "approved" ? "Запис затверджено." : "Запис відхилено.");
}
async function deleteRare(id) {
  if (!isAdmin()) return;
  if (!(await ask({ title: "Видалити запис?", text: "Запис буде видалено з каталогу рідкісних послуг. Дію не можна скасувати.", ok: "Видалити", danger: true }))) return;
  try { await api(`/rest/v1/rare_service_records?id=eq.${id}`, { method: "DELETE" }); await refreshRare("Запис видалено."); }
  catch (e) { setStatus("Не вдалося видалити: " + e.message, true); }
}
async function refreshRare(msg) {
  await loadRare();
  if (isAdmin()) await loadAdminData();
  renderUser(); rareShow(false); refreshClinic();
  if (state.tab === "clinics") renderList(lastResult);
  if (!$("adminModal").hidden) renderAdmin();
  setStatus(msg);
}

function bindRare() {
  renderRareCats();
  let t;
  $("rq").addEventListener("input", () => { clearTimeout(t); t = setTimeout(() => { rstate.q = norm($("rq").value); rareLimit = 150; rareShow(); }, 250); });
  $("rcity").addEventListener("change", e => { rstate.city = e.target.value; rareShow(); });
  $("rmode").addEventListener("change", e => { rstate.mode = e.target.value; rareShow(false); });
  $("rcats").addEventListener("click", e => {
    const b = e.target.closest("[data-rcat]"); if (!b) return;
    const k = b.dataset.rcat; rstate.cats.has(k) ? rstate.cats.delete(k) : rstate.cats.add(k);
    renderRareCats(); rareShow();
  });
  $("rsuggest").addEventListener("click", () => openRareForm());
  $("rareForm").addEventListener("submit", saveRare);
  bindRareFormCombos();
  $("rlist").addEventListener("click", e => {
    const b = e.target.closest("button"); if (!b) return; const d = b.dataset;
    if ("rmore" in d) { rareLimit += 300; rareShow(false); return; }
    if (d.rareOpen) return openClinic(+d.rareOpen, +d.loc);
    if (d.rareEdit) return openRareForm(RARE.find(r => r.id === d.rareEdit));
    if (d.rareDel) return deleteRare(d.rareDel);
    if (d.rareFocus) {
      const r = RARE.find(x => x.id === d.rareFocus), loc = r?.locs[0]; if (!loc?._rareMarker) return;
      if (innerWidth < 860) document.body.classList.remove("show-panel");
      rareCluster.zoomToShowLayer(loc._rareMarker, () => { map.panTo([loc.lat, loc.lng]); loc._rareMarker.openPopup(); });
    }
  });
}

// Форма запису: місто і клініка обираються зі списку; клініки — лише з обраного міста, з адресами.
function bindRareFormCombos() {
  const cityI = $("rfCity"), clinicI = $("rfClinic"), nameI = $("rfName");
  // Назва: спеціальності з бази клінік (для «Лікар») і назви вже наявних записів обраної категорії.
  combo(nameI, {
    items: q => {
      const t = norm(q), cat = $("rfCategory").value, seen = new Map();
      const add = (label, sub) => { const k = norm(label); if (k && (!t || k.includes(t)) && !seen.has(k)) seen.set(k, { label, value: label, sub }); };
      if (cat === "Лікар") for (const v of DB.specs.values()) add(v, "спеціальність із бази клінік");
      const cnt = new Map(); RARE.filter(r => r.category === cat).forEach(r => cnt.set(r.name, (cnt.get(r.name) || 0) + 1));
      for (const [n, k] of cnt) add(n, `${k} ${plural(k, "запис", "записи", "записів")} у рідкісних`);
      return [...seen.values()].sort((a, b) => (t ? (norm(a.label).startsWith(t) ? 0 : 1) - (norm(b.label).startsWith(t) ? 0 : 1) : 0) || byUk(a.label, b.label)).slice(0, 60);
    },
    allowCustom: q => `+ Свій варіант: «${q}»`,
    empty: "Нічого не знайдено — введіть назву вручну",
    onPick: x => { nameI.value = x.value; },
  });
  combo(cityI, {
    items: q => {
      const t = norm(q), counts = new Map();
      DB.locs.forEach(l => { if (!l.clinic.hidden && l.city && (!t || l.cityKey.includes(t))) counts.set(l.city, (counts.get(l.city) || 0) + 1); });
      return [...counts.entries()].sort((a, b) => (t ? (norm(a[0]).startsWith(t) ? 0 : 1) - (norm(b[0]).startsWith(t) ? 0 : 1) : 0) || b[1] - a[1])
        .map(([city, n]) => ({ label: city, value: city, sub: `${n} ${plural(n, "адреса", "адреси", "адрес")} клінік` }));
    },
    empty: "Такого міста немає в базі — можна залишити як є",
    onPick: x => { cityI.value = x.value; clinicI.focus(); },
  });
  combo(clinicI, {
    items: q => {
      const t = norm(q), ck = norm(cityI.value);
      return DB.locs.filter(l => !l.clinic.hidden && (!ck || l.cityKey === ck) && (!t || l.clinic.key.includes(t) || norm(l.address).includes(t)))
        .sort((a, b) => byUk(a.clinic.name, b.clinic.name))
        .map(l => ({ label: l.clinic.name, value: l.clinic.name, loc: l, sub: `${l.address}${l.district ? " · " + l.district : ""}${ck ? "" : " · " + l.city}` }));
    },
    allowCustom: q => `+ Клініки немає в списку: «${q}»`,
    empty: "У цьому місті клінік не знайдено — введіть назву вручну",
    onPick: x => {
      clinicI.value = x.value;
      if (x.loc) {
        $("rfAddress").value = x.loc.address || "";
        if (!cityI.value) cityI.value = x.loc.city || "";
        $("rfArea").value = (x.loc.district || "").replace(/ район$/, "");
      }
    },
  });
}
