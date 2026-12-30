// Карта ЛПУ 3.0 — вхід, редагування спеціальностей, адмін-панель
let afterLogin = null, firstLogin = null;
// Перше відвідування: карта чекає, доки людина введе прізвище. Хто вже входив, цього вікна не бачить.
function waitForLogin() {
  requireLogin();
  return new Promise(res => { firstLogin = res; });
}

function renderUser() {
  $("loginBtn").hidden = !!PROFILE; $("logoutBtn").hidden = !PROFILE;
  $("adminBtn").hidden = !isAdmin();
  $("who").textContent = PROFILE ? `${PROFILE.surname}${isAdmin() ? " · адміністратор" : ""}` : "Клініки, спеціалісти та обстеження";
  const n = DB.corrections.filter(x => x.status === "pending").length + DB.deletions.length + DB.rarePending.length;
  $("adminCount").textContent = n; $("adminCount").hidden = !n;
}
function requireLogin(action) {
  if (PROFILE && SESSION) return true;
  afterLogin = action || null;
  $("authError").textContent = ""; $("authForm").reset(); openModal("authModal");
  setTimeout(() => $("surname").focus(), 30);
  return false;
}
function bindAuth() {
  $("loginBtn").addEventListener("click", () => requireLogin());
  $("logoutBtn").addEventListener("click", signOut);
  $("authForm").addEventListener("submit", async e => {
    e.preventDefault();
    const btn = e.submitter || $("authForm").querySelector("[type=submit]"); btn.disabled = true; $("authError").textContent = "";
    try {
      await signIn($("surname").value);
      closeModal("authModal");
      if (firstLogin) { firstLogin(); firstLogin = null; return; }
      await reloadEverything(`Вхід виконано: ${PROFILE.surname}${isAdmin() ? " (адміністратор)" : ""}.`);
      const a = afterLogin; afterLogin = null; if (a) a();
    } catch (err) { $("authError").textContent = err.message; }
    finally { btn.disabled = false; }
  });
}

// ---------- дії зі спеціальностями ----------
async function addSpecialty(c, specialty) {
  if (!specialty) { setStatus("Введіть назву спеціальності.", true); return false; }
  if (!requireLogin(() => addSpecialty(c, specialty))) return false;
  if (specialty.length > 120) { setStatus("Максимум 120 символів.", true); return false; }
  if (c.specs.has(specKey(specialty))) { setStatus("Така спеціальність уже є в цій клініці.", true); return false; }
  try {
    await jsonPost("/rest/v1/clinic_extra_specialties", { clinic_name: c.name, specialty, added_by_surname: PROFILE.surname, is_admin: isAdmin(), user_id: SESSION.user.id }, "return=minimal");
    await reloadEverything(`«${specialty}» додано до ${c.name}.`);
    return true;
  } catch (e) { setStatus("Не вдалося зберегти: " + e.message, true); return false; }
}
async function proposeCorrection(c, orig) {
  if (!requireLogin(() => proposeCorrection(c, orig))) return;
  const v = await ask({ title: "Виправити назву спеціальності", text: `Як правильно назвати «${orig}» у клініці ${c.name}?${isAdmin() ? " Зміна застосується одразу." : " Пропозицію перевірить адміністратор."}`, input: orig, ok: isAdmin() ? "Застосувати" : "Надіслати" });
  if (!v || norm(v) === norm(orig)) return;
  try {
    const rows = await jsonPost("/rest/v1/specialty_corrections", { clinic_name: c.name, original_specialty: orig, corrected_specialty: v, submitted_by_surname: PROFILE.surname, user_id: SESSION.user.id, status: "pending" });
    if (isAdmin() && rows?.[0]?.id) await reviewRow("specialty_corrections", rows[0].id, "approved", true);
    await reloadEverything(isAdmin() ? "Назву спеціальності виправлено." : "Пропозицію передано адміністратору.");
  } catch (e) { setStatus("Не вдалося надіслати: " + e.message, true); }
}
// Галочка «ЛЛ» біля спеціальності (лише адмін): зберігається одразу як затверджене виправлення назви
// («Невролог» → «Невролог +ЛЛ» і назад), тож потрапляє в архів змін і працює для базових і доданих спеціальностей.
async function toggleSpecLL(c, orig) {
  if (!isAdmin()) return;
  const cur = DB.corrections.find(x => x.status === "approved" && x.corrected_specialty !== DEL_MARK && norm(x.clinic_name) === c.key && norm(x.original_specialty) === norm(orig));
  const p = llParse(cur ? cur.corrected_specialty : orig), on = p.ll !== 1;
  const next = on ? `${p.base} +ЛЛ` : p.base;
  try {
    if (cur) await api(`/rest/v1/specialty_corrections?id=eq.${cur.id}`, { method: "PATCH", headers: { "Content-Type": "application/json", Prefer: "return=minimal" }, body: JSON.stringify({ corrected_specialty: next, reviewed_by: PROFILE.surname, reviewed_at: new Date().toISOString() }) });
    else {
      const rows = await jsonPost("/rest/v1/specialty_corrections", { clinic_name: c.name, original_specialty: orig, corrected_specialty: next, submitted_by_surname: PROFILE.surname, user_id: SESSION.user.id, status: "pending" });
      if (rows?.[0]?.id) await reviewRow("specialty_corrections", rows[0].id, "approved", true);
    }
    await reloadEverything(on ? `${p.base}: відкриває ЛЛ.` : `${p.base}: позначку ЛЛ знято.`);
  } catch (e) { setStatus("Не вдалося зберегти ЛЛ: " + e.message, true); }
}
async function requestSpecDeletion(c, spec) {
  if (!requireLogin(() => requestSpecDeletion(c, spec))) return;
  const ok = await ask({ title: "Запросити видалення?", text: `Попросити адміністратора прибрати «${spec}» з клініки ${c.name}? Наприклад, якщо такого лікаря там більше немає.`, ok: "Надіслати запит" });
  if (!ok) return;
  try {
    await jsonPost("/rest/v1/specialty_corrections", { clinic_name: c.name, original_specialty: spec, corrected_specialty: DEL_MARK, submitted_by_surname: PROFILE.surname, user_id: SESSION.user.id, status: "pending" }, "return=minimal");
    await reloadEverything("Запит на видалення передано адміністратору.");
  } catch (e) { setStatus("Не вдалося надіслати: " + e.message, true); }
}
// Схвалення запиту на видалення: додану користувачем спеціальність видаляємо, базову — приховуємо.
async function approveSpecDeletion(req) {
  const c = [...DB.clinics.values()].find(x => x.key === norm(req.clinic_name));
  const extras = (c?.extras || []).filter(x => norm(x.specialty) === norm(req.original_specialty));
  if (extras.length) for (const x of extras) await api(`/rest/v1/clinic_extra_specialties?id=eq.${x.id}`, { method: "DELETE" });
  else await jsonPost("/rest/v1/clinic_specialty_visibility?on_conflict=clinic_name,specialty", { clinic_name: req.clinic_name, specialty: req.original_specialty, is_hidden: true, updated_by: PROFILE.surname, user_id: SESSION.user.id }, "resolution=merge-duplicates,return=minimal");
  await reviewRow("specialty_corrections", req.id, "approved");
}
async function setSpecHidden(c, spec, hidden) {
  if (!isAdmin()) return;
  if (hidden && !(await ask({ title: "Приховати спеціальність?", text: `«${spec}» у клініці ${c.name} більше не показуватиметься. Повернути можна в будь-який момент.`, ok: "Приховати", danger: true }))) return;
  try {
    await jsonPost("/rest/v1/clinic_specialty_visibility?on_conflict=clinic_name,specialty", { clinic_name: c.name, specialty: spec, is_hidden: hidden, updated_by: PROFILE.surname, user_id: SESSION.user.id }, "resolution=merge-duplicates,return=minimal");
    await reloadEverything(hidden ? "Спеціальність приховано." : "Спеціальність повернуто.");
  } catch (e) { setStatus("Не вдалося змінити: " + e.message, true); }
}
async function deleteExtra(id) {
  if (!isAdmin()) return;
  if (!(await ask({ title: "Видалити додану спеціальність?", text: "Спеціальність зникне з клініки для всіх. Запис про видалення залишиться в архіві змін.", ok: "Видалити", danger: true }))) return;
  try {
    const rows = await api(`/rest/v1/clinic_extra_specialties?id=eq.${id}`, { method: "DELETE", headers: { Prefer: "return=representation" } });
    if (!rows?.length) throw new Error("запис не видалено (немає прав або його вже видалили)");
    await reloadEverything("Спеціальність видалено.");
  }
  catch (e) { setStatus("Не вдалося видалити: " + e.message, true); }
}
async function setClinicHidden(c, hidden) {
  if (!isAdmin()) return;
  if (hidden && !(await ask({ title: "Приховати клініку?", text: `${c.name} зникне з карти і пошуку для всіх. Повернути можна в адмін-панелі → «Приховані».`, ok: "Приховати", danger: true }))) return;
  try {
    await jsonPost("/rest/v1/clinic_visibility", { clinic_name: c.name, is_hidden: hidden, updated_by: PROFILE.surname }, "resolution=merge-duplicates,return=minimal");
    await reloadEverything(hidden ? `Клініку «${c.name}» приховано.` : `Клініку «${c.name}» повернуто.`);
  } catch (e) { setStatus("Не вдалося змінити: " + e.message, true); }
}
async function requestDeletion(c) {
  if (!requireLogin(() => requestDeletion(c))) return;
  if (!(await ask({ title: "Повідомити адміністратора?", text: `Запит на видалення «${c.name}» з бази буде передано адміністратору.`, ok: "Надіслати" }))) return;
  try {
    await jsonPost("/rest/v1/clinic_deletion_requests", { clinic_name: c.name, requested_by_surname: PROFILE.surname, user_id: SESSION.user.id, status: "pending" }, "return=minimal");
    setStatus("Запит передано адміністратору.");
  } catch (e) { setStatus("Не вдалося надіслати: " + e.message, true); }
}
async function reviewRow(table, id, status, quiet = false) {
  await api(`/rest/v1/${table}?id=eq.${id}`, { method: "PATCH", headers: { "Content-Type": "application/json", Prefer: "return=minimal" }, body: JSON.stringify({ status, reviewed_by: PROFILE.surname, reviewed_at: new Date().toISOString() }) });
  if (!quiet) await reloadEverything(status === "approved" ? "Підтверджено." : "Відхилено.");
}

// ---------- додавання клініки / адреси ----------
let formClinic = null, formPoint = null, pickMarker = null, picking = false;
function openClinicForm(c = null) {
  if (!isAdmin()) return;
  formClinic = c; formPoint = null;
  $("clinicForm").reset(); $("clinicError").textContent = "";
  $("clinicFormTitle").textContent = c ? `Нова адреса: ${c.name}` : "Нова клініка";
  $("cfNameWrap").hidden = !!c; $("cfName").required = !c; $("cfSpecsWrap").hidden = !!c;
  if (c && c.locs[0]) $("cfCity").value = c.locs[0].city;
  $("cfCats").innerHTML = CATS.map(k => `<label class="check"><input type="checkbox" value="${esc(k.key)}"><i style="background:${k.color}"></i>${esc(k.label)}</label>`).join("");
  $("cfGeo").textContent = "Координати визначаться за адресою."; $("cfGeo").className = "muted";
  closeModal("adminModal"); openModal("clinicModal");
}
async function geocode() {
  const q = `${$("cfAddress").value}, ${$("cfCity").value}, Україна`.replace(/^,\s*/, "");
  $("cfGeo").textContent = "Шукаю адресу…";
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=ua&accept-language=uk&q=${encodeURIComponent(q)}`).then(r => r.json());
    if (!r.length) throw new Error("not found");
    setPoint(+r[0].lat, +r[0].lon, r[0].display_name);
    return true;
  } catch { $("cfGeo").textContent = "Адресу не знайдено. Вкажіть точку на карті."; $("cfGeo").className = "err"; return false; }
}
function setPoint(lat, lng, label) {
  formPoint = { lat: +lat.toFixed(6), lng: +lng.toFixed(6) };
  $("cfGeo").textContent = `✓ ${label ? label.split(",").slice(0, 3).join(",") + " · " : ""}${formPoint.lat}, ${formPoint.lng}`; $("cfGeo").className = "ok";
  if (pickMarker) map.removeLayer(pickMarker);
  pickMarker = L.marker([lat, lng], { icon: L.divIcon({ className: "pin", html: `<span style="--c:#f43f5e"></span>`, iconSize: [26, 26], iconAnchor: [13, 13] }) }).addTo(map);
}
function startPick() {
  picking = true; closeModal("clinicModal"); $("pickHint").hidden = false;
  if (innerWidth < 860) document.body.classList.remove("show-panel");
}
function endPick() { picking = false; $("pickHint").hidden = true; openModal("clinicModal"); }
async function saveClinic(e) {
  e.preventDefault();
  const btn = $("clinicForm").querySelector("[type=submit]"); btn.disabled = true; $("clinicError").textContent = "";
  try {
    if (!formPoint && !(await geocode())) throw new Error("Потрібні координати: знайдіть адресу або вкажіть точку на карті.");
    const cats = [...$("cfCats").querySelectorAll("input:checked")].map(i => i.value);
    let clinicId = formClinic?.id;
    if (!clinicId) {
      const name = $("cfName").value.trim();
      if ([...DB.clinics.values()].some(c => c.key === norm(name))) throw new Error("Клініка з такою назвою вже є. Додайте їй адресу з картки клініки.");
      const specs = $("cfSpecs").value.split(",").map(s => s.trim()).filter(Boolean);
      const rows = await jsonPost("/rest/v1/map_clinics", { name, specialties: specs });
      clinicId = rows[0].id;
    }
    await jsonPost("/rest/v1/map_locations", { clinic_id: clinicId, address: $("cfAddress").value.trim(), city: $("cfCity").value.trim(), level: $("cfLevel").value.trim(), categories: cats, lat: formPoint.lat, lng: formPoint.lng }, "return=minimal");
    closeModal("clinicModal"); if (pickMarker) { map.removeLayer(pickMarker); pickMarker = null; }
    await reloadEverything(formClinic ? "Адресу додано." : "Клініку додано.");
    openClinic(clinicId);
  } catch (err) { $("clinicError").textContent = err.message; }
  finally { btn.disabled = false; }
}

// ---------- адмін-панель ----------
let adminTab = "corrections";
function archiveLine(row) {
  const a = row.old_data || {}, b = row.new_data || {}, d = { ...a, ...b };
  const act = { INSERT: "Додано", UPDATE: "Змінено", DELETE: "Видалено" }[row.action] || row.action;
  const t = row.entity_table;
  const what =
    t === "map_clinics" ? `Клініка: ${d.name}` :
    t === "map_locations" ? `Адреса: ${d.address}, ${d.city}` :
    t === "clinic_extra_specialties" ? `${d.specialty} · ${d.clinic_name}` :
    t === "specialty_corrections" ? `${d.original_specialty} → ${d.corrected_specialty} · ${d.clinic_name} (${d.status})` :
    t === "clinic_visibility" ? `${d.clinic_name} · ${b.is_hidden ? "приховано" : "повернуто"}` :
    t === "clinic_specialty_visibility" ? `${d.specialty} · ${d.clinic_name} · ${b.is_hidden ? "приховано" : "повернуто"}` :
    t === "clinic_deletion_requests" ? `Запит на видалення: ${d.clinic_name} (${d.status})` :
    t === "rare_service_records" ? `Рідкісна послуга: ${d.name} · ${d.clinic} (${d.status})` :
    t === "lpu_clinics" ? `Клініка (стара база): ${d.clinic}` : t;
  return { act, what };
}
function renderAdmin() {
  if (!isAdmin()) return;
  const corr = DB.corrections.filter(x => x.status === "pending");
  $("cntCorr").textContent = corr.length; $("cntDel").textContent = DB.deletions.length; $("cntRare").textContent = DB.rarePending.length; $("cntExtra").textContent = DB.extras.length;
  document.querySelectorAll("#adminTabs button").forEach(b => b.classList.toggle("on", b.dataset.a === adminTab));
  const clinicLink = name => { const c = [...DB.clinics.values()].find(x => x.key === norm(name)); return c ? `<button type="button" class="lnk" data-goto="${c.id}">${esc(name)}</button>` : esc(name); };
  const empty = t => `<div class="empty"><b>${t}</b></div>`;
  let html = "";
  if (adminTab === "corrections") {
    html = corr.length ? corr.map(x => x.corrected_specialty === DEL_MARK
      ? `<div class="q-row"><div><strong>${clinicLink(x.clinic_name)}</strong><p>Прибрати спеціальність <b>«${esc(x.original_specialty)}»</b></p><small>${esc(x.submitted_by_surname)} · ${fmtDate(x.created_at)}</small></div>
      <div class="q-acts"><button class="btn sm danger" data-spec-del-approve="${x.id}">Прибрати</button><button class="btn sm" data-review="specialty_corrections" data-id="${x.id}" data-status="rejected">Залишити</button></div></div>`
      : `<div class="q-row"><div><strong>${clinicLink(x.clinic_name)}</strong><p>${esc(x.original_specialty)} → <b>${esc(x.corrected_specialty)}</b></p><small>${esc(x.submitted_by_surname)} · ${fmtDate(x.created_at)}</small></div>
      <div class="q-acts"><button class="btn sm primary" data-review="specialty_corrections" data-id="${x.id}" data-status="approved">Застосувати</button><button class="btn sm" data-review="specialty_corrections" data-id="${x.id}" data-status="rejected">Відхилити</button></div></div>`).join("") : empty("Нових пропозицій немає");
  } else if (adminTab === "deletions") {
    html = DB.deletions.length ? DB.deletions.map(x => `<div class="q-row"><div><strong>${clinicLink(x.clinic_name)}</strong><small>${esc(x.requested_by_surname)} · ${fmtDate(x.created_at)}</small></div>
      <div class="q-acts"><button class="btn sm danger" data-del-approve="${x.id}">Приховати клініку</button><button class="btn sm" data-review="clinic_deletion_requests" data-id="${x.id}" data-status="rejected">Відхилити</button></div></div>`).join("") : empty("Запитів немає");
  } else if (adminTab === "rare") {
    html = DB.rarePending.length ? DB.rarePending.map(x => `<div class="q-row"><div>${rareCardHtml(x, false, true)}</div>
      <div class="q-acts"><button class="btn sm primary" data-rare-review="${x.id}" data-status="approved">Затвердити</button><button class="btn sm" data-rare-edit="${x.id}">Редагувати</button><button class="btn sm" data-rare-review="${x.id}" data-status="rejected">Відхилити</button></div></div>`).join("") : empty("Пропозицій немає");
  } else if (adminTab === "extras") {
    html = DB.extras.length ? `<input id="extraQ" class="inp" type="search" placeholder="Пошук: спеціальність, клініка, хто додав…"><div id="extraRows">${extraRowsHtml("")}</div>` : empty("Користувачі ще не додавали спеціальностей");
  } else if (adminTab === "hidden") {
    const hc = DB.hiddenClinics, hs = DB.hiddenSpecs;
    html = (hc.length ? `<h3 class="sec">Клініки</h3>` + hc.map(x => `<div class="q-row"><div><strong>${clinicLink(x.clinic_name)}</strong><small>${esc(x.updated_by || "")}</small></div><div class="q-acts"><button class="btn sm" data-unhide-c="${esc(x.clinic_name)}">Повернути</button></div></div>`).join("") : "")
      + (hs.length ? `<h3 class="sec">Спеціальності</h3>` + hs.map(x => `<div class="q-row"><div><strong>${esc(x.specialty)}</strong><small>${clinicLink(x.clinic_name)} · ${esc(x.updated_by || "")}</small></div><div class="q-acts"><button class="btn sm" data-unhide-s="${esc(x.specialty)}" data-clinic="${esc(x.clinic_name)}">Повернути</button></div></div>`).join("") : "")
      || empty("Нічого не приховано");
  } else {
    html = `<input id="archQ" class="inp" type="search" placeholder="Пошук в архіві: клініка, спеціальність, автор…">` +
      `<div id="archRows">${archiveRows("")}</div>`;
  }
  $("adminBody").innerHTML = html;
  const eq = $("extraQ"); if (eq) eq.addEventListener("input", () => { $("extraRows").innerHTML = extraRowsHtml(norm(eq.value)); });
  const aq = $("archQ"); if (aq) aq.addEventListener("input", () => { $("archRows").innerHTML = archiveRows(norm(aq.value)); });
}
// Усі спеціальності, які додали користувачі, — з пошуком і видаленням.
function extraRowsHtml(q) {
  const clinicLink = name => { const c = [...DB.clinics.values()].find(x => x.key === norm(name)); return c ? `<button type="button" class="lnk" data-goto="${c.id}">${esc(name)}</button>` : esc(name); };
  const rows = DB.extras.filter(x => !q || norm(`${x.specialty} ${x.clinic_name} ${x.added_by_surname}`).includes(q)).slice(0, 300);
  return rows.length ? rows.map(x => `<div class="q-row"><div><strong>${esc(x.specialty)}</strong><small>${clinicLink(x.clinic_name)} · ${esc(x.added_by_surname || "невідомо")}${x.is_admin ? " (адмін)" : ""} · ${fmtDate(x.created_at)}</small></div>
    <div class="q-acts"><button class="btn sm danger" data-extra-del="${x.id}">Видалити</button></div></div>`).join("") : `<div class="empty"><b>Нічого не знайдено</b></div>`;
}
function archiveRows(q) {
  const rows = DB.archive.map(r => ({ r, ...archiveLine(r) })).filter(x => !q || norm(x.what + " " + x.r.actor_surname).includes(q)).slice(0, 200);
  return rows.length ? rows.map(x => `<div class="arch"><span class="act ${x.r.action}">${esc(x.act)}</span><div><b>${esc(x.what)}</b><small>${esc(x.r.actor_surname || "")} · ${fmtDate(x.r.created_at)}</small></div></div>`).join("") : `<div class="empty"><b>Записів немає</b></div>`;
}
function bindAdmin() {
  $("adminBtn").addEventListener("click", () => { renderAdmin(); openModal("adminModal"); });
  $("adminTabs").addEventListener("click", e => { const b = e.target.closest("[data-a]"); if (b) { adminTab = b.dataset.a; renderAdmin(); } });
  $("addClinicBtn").addEventListener("click", () => openClinicForm(null));
  $("adminBody").addEventListener("click", async e => {
    const b = e.target.closest("button"); if (!b) return; const d = b.dataset;
    try {
      if (d.goto) { closeModal("adminModal"); if (state.tab !== "clinics") setTab("clinics"); openClinic(+d.goto); return; }
      b.disabled = true;
      if (d.review) await reviewRow(d.review, d.id, d.status);
      else if (d.delApprove) {
        const req = DB.deletions.find(x => String(x.id) === d.delApprove);
        await jsonPost("/rest/v1/clinic_visibility", { clinic_name: req.clinic_name, is_hidden: true, updated_by: PROFILE.surname }, "resolution=merge-duplicates,return=minimal");
        await reviewRow("clinic_deletion_requests", req.id, "approved");
      }
      else if (d.extraDel) await deleteExtra(+d.extraDel);
      else if (d.specDelApprove) await approveSpecDeletion(DB.corrections.find(x => String(x.id) === d.specDelApprove));
      else if (d.rareReview) await reviewRare(d.rareReview, d.status);
      else if (d.rareEdit) { closeModal("adminModal"); openRareForm(DB.rarePending.find(x => x.id === d.rareEdit)); }
      else if (d.unhideC) { const c = [...DB.clinics.values()].find(x => x.key === norm(d.unhideC)); if (c) await setClinicHidden(c, false); }
      else if (d.unhideS) { const c = [...DB.clinics.values()].find(x => x.key === norm(d.clinic)); if (c) await setSpecHidden(c, d.unhideS, false); }
    } catch (err) { setStatus("Помилка: " + err.message, true); }
    finally { b.disabled = false; }
  });
  $("clinicForm").addEventListener("submit", saveClinic);
  $("cfFind").addEventListener("click", geocode);
  $("cfPick").addEventListener("click", startPick);
  $("pickCancel").addEventListener("click", endPick);
  map.on("click", e => { if (!picking) return; setPoint(e.latlng.lat, e.latlng.lng, "Точка на карті"); endPick(); });
}
