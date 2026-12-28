// Фільтри з адреси сторінки. Ті самі назви параметрів, що й у syncHash()/rareHash() на сайті.
const { CAT, norm, specKey, cap } = require("../data.js");

const KEYS = ["tab", "s", "c", "city", "d", "t", "ll", "open", "rq", "rcity", "rmode", "rt"];
const MAX_VALUES = 40, MAX_LENGTH = 120;

// лише відомі параметри у сталому порядку: однакові фільтри дають одну адресу картинки в кеші
function cleanQuery(params) {
  const out = new URLSearchParams();
  for (const k of KEYS) params.getAll(k).slice(0, MAX_VALUES).forEach(v => { if (v) out.append(k, v.slice(0, MAX_LENGTH)); });
  return out;
}
function parseFilters(p) {
  const ids = k => p.getAll(k).map(Number).filter(n => Number.isSafeInteger(n) && n > 0);
  if (p.get("tab") === "rare") return {
    tab: "rare", q: norm(p.get("rq")), city: norm(p.get("rcity")), mode: p.get("rmode") || "", cats: new Set(p.getAll("rt")), open: ids("open")[0] || null,
  };
  return {
    tab: "clinics", text: "", specNames: p.getAll("s"), specs: p.getAll("s").map(specKey), clinics: ids("c"), city: norm(p.get("city")), district: p.get("d") || "",
    cats: new Set(p.getAll("t").filter(k => CAT[k])), ll: p.get("ll") === "1", open: ids("open")[0] || null,
  };
}
const cityName = key => key.split(" ").map(cap).join(" ");

// Заголовок з фільтрів; clinicNames потрібні, лише коли в посиланні є клініки.
function describe(f, clinicNames = []) {
  const place = f.city ? cityName(f.city) + (f.district ? `, ${f.district}` : "") : "";
  if (f.open && clinicNames.length) return { title: clinicNames[0], place: "" };
  const what = f.tab === "rare"
    ? [f.q ? cap(f.q) : "", ...f.cats].filter(Boolean)
    : [...f.specNames.map(cap), ...clinicNames, ...[...f.cats].map(k => CAT[k].label)];
  const base = what.length ? what.slice(0, 3).join(" + ") + (what.length > 3 ? ` + ще ${what.length - 3}` : "") : f.tab === "rare" ? "Рідкісні послуги" : place ? "Клініки" : "Карта ЛПУ";
  const ll = f.tab === "rare" ? f.mode === "ll" : f.ll;
  return { title: base + (ll ? " · відкривають ЛЛ" : ""), place };
}
module.exports = { cleanQuery, parseFilters, describe };
