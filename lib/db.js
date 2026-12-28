// Дані карти для сервера: ті самі публічні таблиці, що читає сайт.
const { buildIndex, linkRare } = require("../data.js");

const SUPABASE_URL = "https://zaoiiafrryeajwoltzvo.supabase.co";
const SUPABASE_KEY = "sb_publishable_ACM7uhhC3PKQxIxvqywgAA_0MuWsE2Y";
const TTL = 10 * 60 * 1000, PAGE = 1000;

// Додані спеціальності й виправлення видно лише відвідувачу із сесією, тож сервер, як і сайт, відкриває анонімну.
let session = null;
async function token() {
  if (session && session.until > Date.now()) return session.token;
  const refresh = session?.refresh;
  const auth = (path, body) => fetch(`${SUPABASE_URL}/auth/v1/${path}`, {
    method: "POST", headers: { apikey: SUPABASE_KEY, "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(5000),
  });
  let r = refresh ? await auth("token?grant_type=refresh_token", { refresh_token: refresh }) : null;
  if (!r?.ok) r = await auth("signup", {});
  if (!r.ok) throw new Error(`Анонімна сесія: ${r.status}`);
  const d = await r.json();
  session = { token: d.access_token, refresh: d.refresh_token, until: Date.now() + ((d.expires_in || 3600) - 120) * 1000 };
  return session.token;
}
async function get(path, bearer, headers = {}, timeout = 8000) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${bearer || SUPABASE_KEY}`, ...headers }, signal: AbortSignal.timeout(timeout) });
  if (!r.ok) throw new Error(`Supabase ${r.status}: ${path.split("?")[0]}`);
  return { rows: await r.json(), total: Number((r.headers.get("content-range") || "").split("/")[1]) || 0 };
}
async function getAll(path, bearer) {
  const range = from => ({ Range: `${from}-${from + PAGE - 1}`, "Range-Unit": "items" });
  const first = await get(path, bearer, { ...range(0), Prefer: "count=exact" });
  const rest = [];
  for (let from = PAGE; from < first.total; from += PAGE) rest.push(get(path, bearer, range(from)));
  return first.rows.concat(...(await Promise.all(rest)).map(x => x.rows));
}

const cached = load => {
  let value = null, until = 0, pending = null;
  return () => value && until > Date.now() ? Promise.resolve(value)
    : pending ||= load().then(v => { value = v; until = Date.now() + TTL; return v; }).finally(() => { pending = null; });
};
const loadMap = cached(async () => {
  const t = await token().catch(e => { console.warn(e.message); return null; });
  const [clinics, locs, extras, corrections, hiddenClinics, hiddenSpecs] = await Promise.all([
    getAll("map_clinics?select=id,name,specialties&order=id", t),
    getAll("map_locations?select=id,clinic_id,city,district,categories,level,lat,lng&order=id", t),
    getAll("clinic_extra_specialties?select=id,clinic_name,specialty&order=created_at.desc,id", t),
    getAll("specialty_corrections?select=clinic_name,original_specialty,corrected_specialty,status&status=eq.approved&order=created_at.desc,id", t),
    getAll("clinic_visibility?select=clinic_name&is_hidden=eq.true", t),
    getAll("clinic_specialty_visibility?select=clinic_name,specialty&is_hidden=eq.true&order=id", t),
  ]);
  return buildIndex({ clinics, locs, extras, corrections, hiddenClinics, hiddenSpecs });
});
// рідкісні записи привʼязуються до адрес (і додають клінікам ознаку ЛЛ), тож живуть разом зі своєю копією карти
const rareFor = new WeakMap();
async function loadRare() {
  const db = await loadMap();
  if (!rareFor.has(db)) {
    const job = getAll("rare_service_records?select=id,category,name,city,area,clinic,address,availability,price,conditions,notes&status=eq.approved&order=id")
      .then(rare => { linkRare(rare, db); return rare; });
    job.catch(() => rareFor.delete(db));
    rareFor.set(db, job);
  }
  return rareFor.get(db);
}
async function clinicNames(ids) {
  if (!ids.length) return [];
  const { rows } = await get(`map_clinics?select=id,name&id=in.(${ids.join(",")})`, null, {}, 2000);
  const by = new Map(rows.map(r => [r.id, r.name]));
  return ids.map(id => by.get(id)).filter(Boolean);
}
module.exports = { loadMap, loadRare, clinicNames };
