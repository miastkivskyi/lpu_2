// Карта ЛПУ 3.0 — карта, пошук клінік, картка клініки
let map, cluster;
// Додаткові стилі (рівні, списки з пошуком) — окремим файлом.
document.head.insertAdjacentHTML("beforeend", `<link rel="stylesheet" href="ui.css">`);

const markerById = new Map();
const state = { tab: "clinics", specs: [], clinics: [], text: "", city: "", district: "", cats: new Set(), ll: false };
const llBadge = v => v > 0 ? `<em class="ll" title="Відкриває листок непрацездатності">ЛЛ</em>` : v < 0 ? `<em class="ll off" title="Не відкриває листок непрацездатності">без ЛЛ</em>` : "";
let lastResult = [], listLimit = 150, openClinicId = null;

// ---------- карта ----------
function iconFor(loc) {
  const c = CAT[loc.categories?.[0]] || { color: "#475569" };
  const multi = loc.level ? `<i>${esc(loc.level)}</i>` : "";
  return L.divIcon({ className: "pin", html: `<span style="--c:${c.color}">${multi}</span>`, iconSize: [26, 26], iconAnchor: [13, 13], popupAnchor: [0, -12] });
}
function makeCluster(cls) {
  return L.markerClusterGroup({
    showCoverageOnHover: false, maxClusterRadius: 48, spiderfyOnMaxZoom: true, chunkedLoading: true,
    iconCreateFunction: cl => {
      const n = cl.getChildCount(), size = n < 10 ? 34 : n < 100 ? 40 : 48;
      return L.divIcon({ className: "cluster " + cls, html: `<span>${n}</span>`, iconSize: [size, size] });
    },
  });
}
function initMap() {
  map = L.map("map", { zoomControl: false }).setView([49.0, 31.4], 6);
  L.control.zoom({ position: "bottomright" }).addTo(map);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19, className: "tiles",
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(map);
  cluster = makeCluster("");
  map.addLayer(cluster);
  renderLegend();
}
function renderLegend() {
  $("legend").innerHTML = state.tab === "rare"
    ? `<span><i style="background:#f59e0b"></i>Клініка з рідкісними послугами (число — кількість записів)</span>`
    : CATS.map(c => `<span><i style="background:${c.color}"></i>${esc(c.label)}</span>`).join("");
}
function fitTo(points) {
  if (!points.length) return;
  map.flyToBounds(L.latLngBounds(points).pad(0.08), { maxZoom: 15, duration: 0.6 });
}

function popupHtml(loc) {
  const c = loc.clinic, selected = new Set(state.specs);
  const all = [...c.specs].map(k => ({ k, label: DB.specs.get(k) })).sort((a, b) => (selected.has(b.k) - selected.has(a.k)) || byUk(a.label, b.label));
  const shown = all.slice(0, 10);
  const cats = (loc.categories || []).map(k => `<span class="tag" style="--c:${(CAT[k] || {}).color || "#475569"}">${esc((CAT[k] || {}).label || k)}</span>`).join("");
  const rareN = rareAt(loc).length;
  return `<div class="pop">
    <h3>${esc(c.name)}</h3>
    <p class="addr">${esc(loc.address)}</p>
    <p class="meta">${esc(loc.city)}${loc.district ? " · " + esc(loc.district) : ""}${loc.level ? ` · рівень ${esc(loc.level)}` : ""}</p>
    <div class="tags">${cats}</div>
    ${all.length ? `<div class="specs">${shown.map(s => `<span class="${selected.has(s.k) ? "hit" : ""}">${esc(s.label)}${c.ll.get(s.k) > 0 ? " · ЛЛ" : ""}</span>`).join("")}${all.length > shown.length ? `<span class="more">+${all.length - shown.length}</span>` : ""}</div>` : ""}
    ${rareN ? `<p class="rare-note">★ ${rareN} ${plural(rareN, "рідкісна послуга", "рідкісні послуги", "рідкісних послуг")} за цією адресою</p>` : ""}
    <div class="pop-actions"><button type="button" class="primary" data-open-clinic="${c.id}" data-loc="${loc.id}">Детальніше</button><a href="https://www.google.com/maps/dir/?api=1&destination=${loc.lat},${loc.lng}" target="_blank" rel="noopener">Маршрут ↗</a></div>
  </div>`;
}

// ---------- фільтрація клінік ----------
function matches(loc) {
  const c = loc.clinic;
  if (c.hidden) return false;
  if (state.city && loc.cityKey !== state.city) return false;
  if (state.district && loc.district !== state.district) return false;
  if (state.cats.size && !loc.categories?.some(k => state.cats.has(k))) return false;
  if (state.clinics.length && !state.clinics.includes(c.id)) return false;
  for (const s of state.specs) if (!c.specs.has(s)) return false;
  // «Відкривають ЛЛ»: для обраних спеціальностей — кожна з позначкою ЛЛ; без спеціальностей — будь-яка
  if (state.ll && (state.specs.length ? !state.specs.every(k => c.ll.get(k) === 1) : ![...c.ll.values()].includes(1))) return false;
  if (state.text) {
    const t = state.text;
    if (!c.key.includes(t) && ![...c.specs].some(k => k.includes(t)) && !norm(loc.address).includes(t)) return false;
  }
  return true;
}
function apply({ fit = true } = {}) {
  if (state.tab !== "clinics") return;
  const res = DB.locs.filter(matches);
  lastResult = res;
  cluster.clearLayers(); markerById.clear();
  cluster.addLayers(res.map(loc => {
    const m = L.marker([loc.lat, loc.lng], { icon: iconFor(loc), title: loc.clinic.name });
    m.bindPopup(() => popupHtml(loc), { maxWidth: 320, minWidth: 260 });
    markerById.set(loc.id, m);
    return m;
  }));
  if (fit) fitTo(res.map(l => [l.lat, l.lng]));
  renderList(res); renderChips(); syncHash();
}
function renderList(res) {
  const groups = new Map();
  for (const l of res) (groups.get(l.clinic.id) || groups.set(l.clinic.id, []).get(l.clinic.id)).push(l);
  const items = [...groups.values()].sort((a, b) => byUk(a[0].clinic.name, b[0].clinic.name));
  $("count").textContent = items.length.toLocaleString("uk");
  $("countLabel").textContent = `${plural(items.length, "заклад", "заклади", "закладів")} · ${res.length.toLocaleString("uk")} ${plural(res.length, "адреса", "адреси", "адрес")}`;
  $("list").innerHTML = items.length ? items.slice(0, listLimit).map(locs => {
    const c = locs[0].clinic, l0 = locs[0];
    const dots = [...new Set(locs.flatMap(l => l.categories || []))].map(k => `<i title="${esc((CAT[k] || {}).label || k)}" style="background:${(CAT[k] || {}).color || "#475569"}"></i>`).join("");
    const hits = state.specs.map(k => `<span class="hit">${esc(DB.specs.get(k))}</span>`).join("");
    const rare = locs.reduce((n, l) => n + rareAt(l).length, 0);
    const lv = levelText(locs);
    return `<button class="item" type="button" data-focus="${l0.id}">
      <div class="item-top"><strong>${esc(c.name)}</strong><span class="dots">${dots}</span></div>
      <div class="item-addr">${esc(l0.address)}${locs.length > 1 ? ` <em>+ ще ${locs.length - 1}</em>` : ""}</div>
      <div class="item-meta">${esc(l0.city)}${l0.district ? " · " + esc(l0.district) : ""}${lv ? ` · <b class="lvl">${lv}</b>` : ""}${rare ? ` · <b class="star">★ ${rare}</b>` : ""}</div>
      ${hits ? `<div class="item-hits">${hits}</div>` : ""}
    </button>`;
  }).join("") + (items.length > listLimit ? `<button class="more-btn" data-more type="button">Показати ще (${items.length - listLimit})</button>` : "")
    : `<div class="empty"><b>Нічого не знайдено</b><p>Спробуйте прибрати частину фільтрів або обрати інше місто.</p></div>`;
}
function levelText(locs) {
  const lv = [...new Set(locs.map(l => String(l.level || "").trim()).filter(Boolean))].sort();
  if (!lv.length) return "";
  return lv.length === 1 ? `Рівень ${lv[0]}` : `Рівні ${lv[0]}–${lv[lv.length - 1]}`;
}
function focusLoc(id) {
  const m = markerById.get(id); if (!m) return;
  if (innerWidth < 860) document.body.classList.remove("show-panel");
  cluster.zoomToShowLayer(m, () => { map.panTo(m.getLatLng()); m.openPopup(); });
}

// ---------- підказки пошуку ----------
let active = -1;
const specCount = new Map();
function countSpec(k) {
  if (!specCount.has(k)) specCount.set(k, [...DB.clinics.values()].filter(c => !c.hidden && c.specs.has(k) && c.locs.length).length);
  return specCount.get(k);
}
function suggestions(q) {
  const t = norm(q); if (!t) return [];
  const specs = [...DB.specs.entries()].filter(([k]) => k.includes(t) && !state.specs.includes(k) && countSpec(k))
    .map(([k, label]) => ({ type: "spec", k, label, n: countSpec(k), score: k.startsWith(t) ? 0 : 1 }))
    .sort((a, b) => a.score - b.score || b.n - a.n).slice(0, 8);
  const clinics = [...DB.clinics.values()].filter(c => !c.hidden && c.key.includes(t) && c.locs.length && !state.clinics.includes(c.id))
    .map(c => ({ type: "clinic", k: c.id, label: c.name, n: c.locs.length, score: c.key.startsWith(t) ? 0 : 1 }))
    .sort((a, b) => a.score - b.score || byUk(a.label, b.label)).slice(0, 8);
  return [...specs, ...clinics];
}
function renderSuggest() {
  const list = suggestions($("q").value), box = $("suggest");
  if (!list.length) { box.hidden = true; return; }
  active = -1;
  let html = "", last = "";
  list.forEach((s, i) => {
    if (s.type !== last) { html += `<div class="sg-head">${s.type === "spec" ? "Спеціальності" : "Клініки"}</div>`; last = s.type; }
    html += `<button type="button" class="sg" role="option" data-i="${i}"><span>${esc(s.label)}</span><small>${s.n} ${s.type === "spec" ? plural(s.n, "клініка", "клініки", "клінік") : plural(s.n, "адреса", "адреси", "адрес")}</small></button>`;
  });
  box.innerHTML = html; box.hidden = false; box._list = list;
}
function pick(s) {
  if (s.type === "spec") state.specs.push(s.k); else state.clinics.push(s.k);
  $("q").value = ""; state.text = ""; $("suggest").hidden = true;
  apply();
}
function renderChips() {
  const chips = [
    ...state.specs.map(k => `<button type="button" class="chip spec" data-rm-spec="${esc(k)}">${esc(DB.specs.get(k) || k)}<b>×</b></button>`),
    ...state.clinics.map(id => `<button type="button" class="chip clinic" data-rm-clinic="${id}">${esc(DB.clinics.get(id)?.name)}<b>×</b></button>`),
  ];
  $("chips").innerHTML = chips.join(""); $("chips").hidden = !chips.length;
}

// ---------- місто / район / типи ----------
function cityOptions(items) {
  const counts = new Map();
  items.forEach(l => { if (l.city) counts.set(l.cityKey, { name: l.city, n: (counts.get(l.cityKey)?.n || 0) + 1 }); });
  const top = [...counts.entries()].sort((a, b) => b[1].n - a[1].n);
  const opt = ([k, v]) => `<option value="${esc(k)}">${esc(v.name)} (${v.n})</option>`;
  return `<option value="">Усі міста</option><optgroup label="Найбільші">${top.slice(0, 12).map(opt).join("")}</optgroup><optgroup label="Усі за абеткою">${top.slice(12).sort((a, b) => byUk(a[1].name, b[1].name)).map(opt).join("")}</optgroup>`;
}
function fillCities() { $("city").innerHTML = cityOptions(DB.locs.filter(l => !l.clinic.hidden)); $("city").value = state.city; }
function fillDistricts() {
  const sel = $("district");
  if (!state.city) { sel.innerHTML = `<option value="">Спершу оберіть місто</option>`; sel.disabled = true; return; }
  const counts = new Map();
  DB.locs.forEach(l => { if (l.cityKey === state.city && l.district && !l.clinic.hidden) counts.set(l.district, (counts.get(l.district) || 0) + 1); });
  if (!counts.size) { sel.innerHTML = `<option value="">Без поділу на райони</option>`; sel.disabled = true; return; }
  sel.disabled = false;
  sel.innerHTML = `<option value="">Усі райони</option>` + [...counts.entries()].sort((a, b) => byUk(a[0], b[0])).map(([d, n]) => `<option value="${esc(d)}">${esc(d.replace(/ район$/, ""))} (${n})</option>`).join("");
  sel.value = state.district;
}
function renderCats() {
  $("cats").innerHTML = CATS.map(c => `<button type="button" class="cat ${state.cats.has(c.key) ? "on" : ""}" data-cat="${esc(c.key)}" style="--c:${c.color}"><i></i>${esc(c.label)}</button>`).join("");
}

// ---------- посилання ----------
function syncHash() {
  const p = new URLSearchParams();
  if (state.tab === "rare") { p.set("tab", "rare"); rareHash(p); }
  else {
    state.specs.forEach(s => p.append("s", DB.specs.get(s) || s));
    state.clinics.forEach(id => p.append("c", id));
    if (state.city) p.set("city", state.city);
    if (state.district) p.set("d", state.district);
    state.cats.forEach(c => p.append("t", c));
    if (state.ll) p.set("ll", "1");
  }
  if (openClinicId) p.set("open", openClinicId);
  const h = p.toString();
  history.replaceState(null, "", h ? "#" + h : location.pathname);
}
function readHash() {
  const p = new URLSearchParams(location.hash.slice(1));
  state.specs = p.getAll("s").map(specKey).filter(k => DB.specs.has(k));
  state.clinics = p.getAll("c").map(Number).filter(id => DB.clinics.has(id));
  state.city = p.get("city") || ""; state.district = p.get("d") || "";
  state.cats = new Set(p.getAll("t").filter(k => CAT[k]));
  state.ll = p.get("ll") === "1"; if ($("llOnly")) $("llOnly").checked = state.ll;
  return p;
}

// ---------- вкладки ----------
function setTab(tab) {
  state.tab = tab; closeClinic(false);
  document.querySelectorAll(".tab").forEach(b => b.classList.toggle("on", b.dataset.tab === tab));
  $("viewClinics").hidden = tab !== "clinics"; $("viewRare").hidden = tab !== "rare";
  renderLegend();
  if (tab === "clinics") { rareLayerOff(); if (!map.hasLayer(cluster)) map.addLayer(cluster); apply({ fit: false }); }
  else { map.removeLayer(cluster); rareShow(); }
  syncHash();
}

// ---------- картка клініки ----------
function clinicDetailHtml(c, focusLocId) {
  const signed = !!PROFILE, admin = isAdmin();
  const pendingFor = s => DB.corrections.find(x => x.status === "pending" && norm(x.clinic_name) === c.key && norm(x.original_specialty) === norm(s));
  const label = b => DB.specs.get(b.key) || cap(b.corrected || b.orig);
  // адмін бачить галочку ЛЛ замість зеленої мітки; червона «без ЛЛ» лишається
  const badge = v => admin ? (v < 0 ? llBadge(v) : "") : llBadge(v);
  const llBox = (raw, orig) => { const on = llParse(raw).ll === 1; return `<button type="button" class="ll-tg ${on ? "on" : ""}" role="checkbox" aria-checked="${on}" title="${on ? "Відкриває ЛЛ — натисніть, щоб зняти" : "Позначити: відкриває ЛЛ"}" data-ll-toggle="${esc(orig)}"><i></i>ЛЛ</button>`; };
  const seen = new Set(c.extras.map(x => x.key));
  const baseRows = c.base.filter(b => admin || !b.hidden).sort((a, b) => byUk(label(a), label(b))).filter(b => admin || b.hidden || !seen.has(b.key) && seen.add(b.key)).map(b => {
    const p = pendingFor(b.orig);
    return `<li class="${b.hidden ? "is-hidden" : ""} ${state.specs.includes(b.key) ? "is-hit" : ""}">
      <span class="sp"><span class="sp-name">${esc(label(b))}${b.hidden ? "" : badge(c.ll.get(b.key))}</span>${norm(label(b)) !== norm(b.orig) ? `<small>у базі: ${esc(b.orig)}</small>` : ""}${b.hidden ? `<small>приховано</small>` : ""}${p ? (p.corrected_specialty === DEL_MARK ? `<small class="req">запит на видалення</small>` : `<small>пропозиція: ${esc(p.corrected_specialty)}</small>`) : ""}</span>
      <span class="acts">
        ${admin && !b.hidden ? llBox(b.corrected || b.orig, b.orig) : ""}
        ${!b.hidden ? `<button type="button" title="Запропонувати виправлення назви" data-correct="${esc(b.orig)}">✎</button>` : ""}
        ${!b.hidden && !admin && !p ? `<button type="button" title="Запросити видалення спеціальності" data-request-spec-del="${esc(b.orig)}">🗑</button>` : ""}
        ${admin ? (b.hidden ? `<button type="button" title="Повернути" data-unhide-spec="${esc(b.orig)}">↺</button>` : `<button type="button" title="Приховати спеціальність" data-hide-spec="${esc(b.orig)}">×</button>`) : ""}
      </span>
    </li>`;
  }).join("");
  const extraRows = c.extras.map(x => `
    <li class="extra ${state.specs.includes(x.key) ? "is-hit" : ""}"><span class="sp"><span class="sp-name">${esc(DB.specs.get(x.key) || cap(x.specialty))}${badge(c.ll.get(x.key))}</span>${norm(DB.specs.get(x.key) || "") !== norm(x.specialty) ? `<small>як додано: ${esc(x.specialty)}</small>` : ""}<small>${x.is_admin ? "адмін" : "додано"} · ${esc(x.added_by_surname || "невідомо")}</small></span>
      <span class="acts">${admin ? `${llBox(x.corrected || x.specialty, x.specialty)}<button type="button" title="Видалити" data-del-extra="${x.id}">×</button>` : pendingFor(x.specialty) ? "" : `<button type="button" title="Запросити видалення спеціальності" data-request-spec-del="${esc(x.specialty)}">🗑</button>`}</span></li>`).join("");
  const rare = rareForClinic(c);
  const rank = l => l.id === focusLocId ? 0 : (state.city && l.cityKey === state.city ? (state.district && l.district === state.district ? 1 : 2) : 3);
  const sortedLocs = [...c.locs].sort((a, b) => rank(a) - rank(b));
  const locsHead = sortedLocs.slice(0, 4), locsTail = sortedLocs.slice(4);
  const addrBtn = l => `
      <button type="button" class="addr-item ${l.id === focusLocId ? "on" : ""}" data-focus="${l.id}">
        <span>${esc(l.address)}</span>
        <small>${esc(l.city)}${l.district ? " · " + esc(l.district) : ""}${l.level ? " · рівень " + esc(l.level) : ""}</small>
        <span class="dots">${(l.categories || []).map(k => `<i title="${esc((CAT[k] || {}).label || k)}" style="background:${(CAT[k] || {}).color || "#475569"}"></i>`).join("")}</span>
      </button>`;
  return `
    <div class="detail-head">
      <button type="button" class="back" data-back>← Назад до списку</button>
      ${c.hidden ? `<span class="badge red">Прихована</span>` : ""}
    </div>
    <h2 class="detail-title">${esc(c.name)}</h2>
    <p class="muted">${levelText(c.locs) ? `<b class="lvl">${levelText(c.locs)}</b> · ` : ""}${c.specs.size} ${plural(c.specs.size, "спеціальність", "спеціальності", "спеціальностей")} · ${c.locs.length} ${plural(c.locs.length, "адреса", "адреси", "адрес")}</p>
    <div class="addr-list">${locsHead.map(addrBtn).join("")}</div>
    ${locsTail.length ? `<details class="addr-more"><summary>Показати ще ${locsTail.length} ${plural(locsTail.length, "адресу", "адреси", "адрес")}</summary><div class="addr-list">${locsTail.map(addrBtn).join("")}</div></details>` : ""}
    ${admin ? `<button type="button" class="btn sm" data-add-address>+ Додати адресу</button>` : ""}

    <h3 class="sec">Спеціальності та послуги</h3>
    <form class="add-spec" data-add-spec-form>
      <div class="combo-wrap"><input name="spec" maxlength="120" placeholder="${signed ? "Почніть вводити спеціальність…" : "Увійдіть, щоб додати спеціальність"}" autocomplete="off"></div>
      <button class="btn primary sm" type="submit">Додати</button>
      <label class="ll-add"><input type="checkbox" name="ll"> відкриває ЛЛ</label>
    </form>
    <ul class="spec-list">${extraRows}${baseRows || (extraRows ? "" : `<li class="muted">Спеціальностей поки немає.</li>`)}</ul>

    ${rare.length ? `<h3 class="sec">★ Рідкісні послуги тут</h3><div class="rare-mini">${rare.map(r => rareCardHtml(r, true)).join("")}</div>` : ""}

    <div class="danger-zone">
      ${admin ? (c.hidden ? `<button type="button" class="btn sm" data-unhide-clinic>Повернути клініку</button>` : `<button type="button" class="btn sm danger" data-hide-clinic>Приховати клініку</button>`)
        : `<button type="button" class="btn sm ghost" data-request-delete>Повідомити: клініка не працює</button>`}
    </div>`;
}
function openClinic(id, focusLocId = null) {
  const c = DB.clinics.get(id); if (!c) return;
  openClinicId = id;
  $("viewClinics").hidden = true; $("viewRare").hidden = true;
  const v = $("viewClinic"); v.hidden = false; v.innerHTML = clinicDetailHtml(c, focusLocId); v.scrollTop = 0;
  bindSpecCombo(c, v.querySelector("[data-add-spec-form]"));
  if (innerWidth < 860) document.body.classList.add("show-panel");
  syncHash();
}
function bindSpecCombo(c, form) {
  if (!form) return;
  const input = form.elements.spec;
  combo(input, {
    items: q => {
      const t = norm(q);
      return [...DB.specs.entries()].filter(([k]) => (!c.specs.has(k) || form.elements.ll.checked && c.ll.get(k) !== 1) && (!t || k.includes(t)))
        .map(([k, label]) => ({ label, value: label, n: countSpec(k), s: t && k.startsWith(t) ? 0 : 1 }))
        .sort((x, y) => x.s - y.s || y.n - x.n || byUk(x.label, y.label))
        .map(x => ({ ...x, sub: `${x.n} ${plural(x.n, "клініка", "клініки", "клінік")} на карті` }));
    },
    allowCustom: q => `+ Додати нову спеціальність «${q}»`,
    empty: "Усі відомі спеціальності вже є — введіть свою назву",
    onPick: x => { input.value = x.value; addSpecialty(c, withLL(form, x.value.trim())).then(ok => { if (ok) input.value = ""; }); },
  });
}
function refreshClinic() { if (openClinicId) { const v = $("viewClinic"), top = v.scrollTop; openClinic(openClinicId); v.scrollTop = top; } }
function closeClinic(sync = true) {
  if (!openClinicId) return;
  openClinicId = null; $("viewClinic").hidden = true;
  $("viewClinics").hidden = state.tab !== "clinics"; $("viewRare").hidden = state.tab !== "rare";
  if (sync) syncHash();
}

// після будь-якої зміни даних
async function reloadEverything(msg) {
  try {
    await loadAll(); specCount.clear(); rareIndex();
    fillCities(); fillDistricts(); fillSpecNames(); renderUser();
    if (state.tab === "clinics") apply({ fit: false }); else rareShow(false);
    refreshClinic(); if (!$("adminModal").hidden) renderAdmin();
    if (msg) setStatus(msg);
  } catch (e) { setStatus("Не вдалося оновити дані: " + e.message, true); }
}
function fillSpecNames() {
  let dl = $("specNames"); if (!dl) { dl = document.createElement("datalist"); dl.id = "specNames"; document.body.appendChild(dl); }
  dl.innerHTML = [...DB.specs.values()].sort(byUk).map(s => `<option value="${esc(s)}">`).join("");
}

// ---------- події ----------
function bind() {
  const q = $("q"); let timer;
  q.addEventListener("input", () => {
    renderSuggest(); clearTimeout(timer);
    timer = setTimeout(() => { state.text = norm(q.value).length >= 2 ? norm(q.value) : ""; apply({ fit: !!state.text }); }, 250);
  });
  q.addEventListener("focus", renderSuggest);
  q.addEventListener("keydown", e => {
    const box = $("suggest"), btns = [...box.querySelectorAll(".sg")];
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (box.hidden || !btns.length) return; e.preventDefault();
      active = (active + (e.key === "ArrowDown" ? 1 : -1) + btns.length) % btns.length;
      btns.forEach((b, i) => b.classList.toggle("active", i === active)); btns[active].scrollIntoView({ block: "nearest" });
    } else if (e.key === "Enter") { if (!box.hidden && box._list?.length) { e.preventDefault(); pick(box._list[Math.max(active, 0)]); } }
    else if (e.key === "Escape") box.hidden = true;
    else if (e.key === "Backspace" && !q.value) {
      if (state.clinics.length) state.clinics.pop(); else if (state.specs.length) state.specs.pop(); else return;
      apply();
    }
  });
  $("suggest").addEventListener("mousedown", e => e.preventDefault());
  $("suggest").addEventListener("click", e => { const b = e.target.closest(".sg"); if (b) pick($("suggest")._list[+b.dataset.i]); });
  document.addEventListener("click", e => { if (!e.target.closest(".search-box")) $("suggest").hidden = true; });

  $("chips").addEventListener("click", e => {
    const s = e.target.closest("[data-rm-spec]"), c = e.target.closest("[data-rm-clinic]");
    if (s) state.specs = state.specs.filter(k => k !== s.dataset.rmSpec);
    if (c) state.clinics = state.clinics.filter(id => id !== +c.dataset.rmClinic);
    if (s || c) apply();
  });
  $("city").addEventListener("change", e => { state.city = e.target.value; state.district = ""; fillDistricts(); apply(); });
  $("district").addEventListener("change", e => { state.district = e.target.value; apply(); });
  $("llOnly").addEventListener("change", e => { state.ll = e.target.checked; apply(); });
  $("cats").addEventListener("click", e => {
    const b = e.target.closest("[data-cat]"); if (!b) return;
    const k = b.dataset.cat; state.cats.has(k) ? state.cats.delete(k) : state.cats.add(k);
    renderCats(); apply();
  });
  $("reset").addEventListener("click", () => {
    Object.assign(state, { specs: [], clinics: [], text: "", city: "", district: "", cats: new Set(), ll: false }); $("llOnly").checked = false;
    $("q").value = ""; $("city").value = ""; fillDistricts(); renderCats(); apply();
  });
  $("list").addEventListener("click", e => {
    if (e.target.closest("[data-more]")) { listLimit += 300; renderList(lastResult); return; }
    const it = e.target.closest("[data-focus]"); if (it) focusLoc(+it.dataset.focus);
  });
  document.querySelectorAll(".tab").forEach(b => b.addEventListener("click", () => setTab(b.dataset.tab)));
  $("map").addEventListener("click", e => {
    const o = e.target.closest("[data-open-clinic]"); if (!o) return;
    map.closePopup(); openClinic(+o.dataset.openClinic, +o.dataset.loc || null);
  });
  $("viewClinic").addEventListener("click", onDetailClick);
  $("viewClinic").addEventListener("submit", onDetailSubmit);
  $("togglePanel").addEventListener("click", () => document.body.classList.toggle("show-panel"));
}
function onDetailClick(e) {
  const c = DB.clinics.get(openClinicId); if (!c) return;
  const t = e.target.closest("button"); if (!t) return;
  const d = t.dataset;
  if ("back" in d) return closeClinic();
  if (d.focus) {
    const loc = DB.locs.find(l => l.id === +d.focus); if (!loc) return;
    if (innerWidth < 860) document.body.classList.remove("show-panel");
    map.flyTo([loc.lat, loc.lng], 16, { duration: 0.6 });
    L.popup({ maxWidth: 320, minWidth: 260 }).setLatLng([loc.lat, loc.lng]).setContent(popupHtml(loc)).openOn(map);
    return;
  }
  if (d.llToggle) return toggleSpecLL(c, d.llToggle);
  if (d.correct) return proposeCorrection(c, d.correct);
  if (d.requestSpecDel) return requestSpecDeletion(c, d.requestSpecDel);
  if (d.hideSpec) return setSpecHidden(c, d.hideSpec, true);
  if (d.unhideSpec) return setSpecHidden(c, d.unhideSpec, false);
  if (d.delExtra) return deleteExtra(+d.delExtra);
  if ("hideClinic" in d) return setClinicHidden(c, true);
  if ("unhideClinic" in d) return setClinicHidden(c, false);
  if ("requestDelete" in d) return requestDeletion(c);
  if ("addAddress" in d) return openClinicForm(c);
  if (d.rareEdit) return openRareForm(RARE.find(r => r.id === d.rareEdit));
  if (d.rareDel) return deleteRare(d.rareDel);
  if (d.rareMap) return;
}
function onDetailSubmit(e) {
  if (!e.target.matches("[data-add-spec-form]")) return;
  e.preventDefault();
  const c = DB.clinics.get(openClinicId), input = e.target.elements.spec;
  addSpecialty(c, withLL(e.target, input.value.trim())).then(ok => { if (ok) input.value = ""; });
}
// галочка «відкриває ЛЛ» у формі додавання дописує позначку «+ЛЛ» до назви
const withLL = (form, v) => v && form.elements.ll?.checked && !llParse(v).ll ? `${v} +ЛЛ` : v;

(async function start() {
  initMap(); bindAuth(); bindAdmin(); bindRare();
  setStatus("Завантажую базу…");
  try {
    await ensureSession();
    await loadAll();
    renderUser();
    if (!PROFILE) requireLogin(); // вікно входу відкривається саме, доки людина не представиться
    const p = readHash();
    fillCities(); fillDistricts(); renderCats(); fillSpecNames(); bind();
    if (p.get("tab") === "rare") { rareReadHash(p); setTab("rare"); }
    else apply({ fit: !!(state.city || state.specs.length || state.clinics.length) });
    if (p.get("open")) openClinic(+p.get("open"));
    setStatus("");
    await loadRare();
    if (state.tab === "rare") rareShow(); else renderList(lastResult);
    refreshClinic();
  } catch (e) {
    console.error(e); setStatus("Не вдалося завантажити дані: " + e.message, true);
  }
})();
