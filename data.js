// Карта ЛПУ 3.0 — спільні правила даних: назви, обʼєднання спеціальностей, фільтри.
// Працює і в браузері (звичайний <script>), і на сервері (require у lib/), щоб картинка превʼю показувала те саме, що й карта.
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

// Рядки з бази → клініки, спеціальності й адреси з урахуванням виправлень, доданого та прихованого.
function buildIndex({ clinics, locs, extras, corrections, hiddenClinics, hiddenSpecs }) {
  const hiddenC = new Set(hiddenClinics.map(x => norm(x.clinic_name)));
  const hiddenS = new Set(hiddenSpecs.map(x => norm(x.clinic_name) + "|" + norm(x.specialty)));
  // найновіше затверджене виправлення перемагає (список відсортовано від нових до старих)
  const corr = new Map(corrections.filter(x => x.status === "approved" && x.corrected_specialty !== DEL_MARK).reverse().map(x => [norm(x.clinic_name) + "|" + norm(x.original_specialty), x.corrected_specialty]));
  const extraBy = new Map();
  extras.forEach(x => { const k = norm(x.clinic_name); (extraBy.get(k) || extraBy.set(k, []).get(k)).push(x); });

  const variants = new Map();
  const addSpec = raw => { const s = canonSpec(raw).trim(), k = norm(s); if (!k) return null; const m = variants.get(k) || variants.set(k, new Map()).get(k); m.set(s, (m.get(s) || 0) + (SPEC_MERGE_N.has(norm(raw)) ? 1000 : 1)); return k; };

  const byId = new Map(), specs = new Map();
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
    byId.set(c.id, { id: c.id, name: c.name, key: nk, hidden: hiddenC.has(nk), base, extras: ex, specs: keys, ll, locs: [], rare: [] });
  }
  for (const [k, m] of variants) specs.set(k, cap([...m.entries()].sort((a, b) => b[1] - a[1])[0][0]));
  const points = locs.filter(l => byId.has(l.clinic_id) && l.lat != null).map(l => {
    const o = { ...l, clinic: byId.get(l.clinic_id), cityKey: norm(l.city) };
    o.clinic.locs.push(o);
    return o;
  });
  return { clinics: byId, specs, locs: points };
}

// Чи проходить адреса фільтри вкладки «Клініки»
function clinicMatches(loc, f) {
  const c = loc.clinic;
  if (c.hidden) return false;
  if (f.city && loc.cityKey !== f.city) return false;
  if (f.district && loc.district !== f.district) return false;
  if (f.cats.size && !loc.categories?.some(k => f.cats.has(k))) return false;
  if (f.clinics.length && !f.clinics.includes(c.id)) return false;
  for (const s of f.specs) if (!c.specs.has(s)) return false;
  // «Відкривають ЛЛ»: для обраних спеціальностей — кожна з позначкою ЛЛ; без спеціальностей — будь-яка
  if (f.ll && (f.specs.length ? !f.specs.every(k => c.ll.get(k) === 1) : ![...c.ll.values()].includes(1))) return false;
  if (f.text) {
    const t = f.text;
    if (!c.key.includes(t) && ![...c.specs].some(k => k.includes(t)) && !norm(loc.address).includes(t)) return false;
  }
  return true;
}

// ---------- рідкісні послуги ----------
const RARE_CATS = [
  { key: "Лікар", color: "#2563eb" }, { key: "Обстеження", color: "#ea580c" }, { key: "Послуга", color: "#0d9488" },
  { key: "Масаж", color: "#db2777" }, { key: "Фізіотерапія", color: "#7c3aed" }, { key: "Мануальна терапія", color: "#a16207" }, { key: "ЛФК", color: "#65a30d" },
];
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

// звʼязуємо записи з адресами клінік, лише коли збіг однозначний
function linkRare(records, { clinics, specs }) {
  const byLoc = new Map();
  const byKey = new Map();
  for (const c of clinics.values()) { if (c.hidden) continue; const k = baseKey(c.name); if (k) (byKey.get(k) || byKey.set(k, []).get(k)).push(c); }
  const keys = [...byKey.keys()];
  for (const r of records) {
    r.locs = []; r.cityKey = norm(r.city);
    const k = baseKey(r.clinic); if (!k) continue;
    let cands = byKey.get(k) || [];
    if (!cands.length && k.length >= 5) cands = keys.filter(x => x.length >= 5 && (x.startsWith(k + " ") || k.startsWith(x + " "))).flatMap(x => byKey.get(x));
    let locs = cands.flatMap(c => c.locs).filter(l => l.cityKey === r.cityKey);
    if (r.area && locs.length > 1) { const dk = distKey(r.area); const f = locs.filter(l => l.district && distKey(l.district) === dk); if (f.length) locs = f; }
    if (locs.length && locs.length <= 3) {
      r.locs = locs;
      // запис рідкісних «лікар … ЛЛ» дає клініці ознаку ЛЛ для цієї спеціальності
      if (llState(r) === 1) { const sk = specKey(llParse(r.name).base); if (specs.has(sk)) locs.forEach(l => { if (!l.clinic.ll.has(sk)) l.clinic.ll.set(sk, 1); }); }
      locs.forEach(l => (byLoc.get(l.id) || byLoc.set(l.id, []).get(l.id)).push(r));
    }
  }
  return byLoc;
}
// Чи проходить запис фільтри вкладки «Рідкісні послуги»
function rareMatches(r, f) {
  if (f.city && r.cityKey !== f.city) return false;
  if (f.cats.size && !f.cats.has(r.category)) return false;
  if (f.mode === "map" && !r.locs.length) return false;
  if (f.mode === "ll" && llState(r) !== 1) return false;
  if (f.q) {
    // слова «ЛЛ», «лікарняний», «непрацездатність» у пошуку = фільтр «відкриває ЛЛ»
    const words = f.q.split(" "), rest = words.filter(w => !LL_WORD.test(w));
    if (rest.length < words.length && llState(r) !== 1) return false;
    const hay = norm([r.name, r.clinic, r.area, r.address, r.notes, r.conditions, r.availability, r.price].join(" "));
    if (!rest.every(w => hay.includes(w))) return false;
  }
  return true;
}

if (typeof module !== "undefined") module.exports = { CATS, CAT, RARE_CATS, norm, specKey, cap, esc, plural, buildIndex, clinicMatches, linkRare, rareMatches };
