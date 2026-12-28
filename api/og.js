// Картинка превʼю для посилання: /api/og?<ті самі фільтри, що й на сайті>
const { plural, clinicMatches, rareMatches } = require("../data.js");
const { cleanQuery, parseFilters, describe } = require("../lib/filters.js");
const { loadMap, loadRare } = require("../lib/db.js");
const { draw, colorOf } = require("../lib/draw.js");

const count = (n, ...forms) => `${n.toLocaleString("uk")} ${plural(n, ...forms)}`;

async function picture(f) {
  const db = await loadMap();
  const names = (f.open ? [f.open] : f.clinics || []).map(id => db.clinics.get(id)?.name).filter(Boolean);
  const { title, place } = describe(f, names);
  let points, totals;
  const opened = f.open && db.clinics.get(f.open);
  if (f.tab === "rare" && !opened) {
    const found = (await loadRare()).filter(r => rareMatches(r, f)), byLoc = new Map();
    found.forEach(r => r.locs.forEach(l => byLoc.set(l, (byLoc.get(l) || 0) + 1)));
    points = [...byLoc].map(([l, n]) => ({ lat: l.lat, lng: l.lng, color: "#f59e0b", label: String(n) }));
    totals = `${count(found.length, "запис", "записи", "записів")}, ${count(points.length, "адреса", "адреси", "адрес")} на карті`;
  } else {
    if (f.ll) await loadRare(); // частина позначок ЛЛ береться з рідкісних записів
    // невідому спеціальність сайт теж пропускає
    const q = { ...f, specs: (f.specs || []).filter(k => db.specs.has(k)), clinics: (f.clinics || []).filter(id => db.clinics.has(id)) };
    const locs = opened ? opened.locs : db.locs.filter(l => clinicMatches(l, q));
    points = locs.map(l => ({ lat: l.lat, lng: l.lng, color: colorOf(l), label: l.level ? String(l.level) : "" }));
    const addresses = count(locs.length, "адреса", "адреси", "адрес");
    totals = opened ? addresses : `${count(new Set(locs.map(l => l.clinic.id)).size, "заклад", "заклади", "закладів")}, ${addresses}`;
  }
  return draw({ points, title, subtitle: [place, points.length || f.tab === "rare" ? totals : "Нічого не знайдено"].filter(Boolean).join(" · ") });
}

module.exports = async (req, res) => {
  try {
    const { searchParams } = new URL(req.url, "http://localhost");
    const { jpeg, complete } = await picture(parseFilters(cleanQuery(searchParams)));
    res.setHeader("Content-Type", "image/jpeg");
    // якщо частина карти не завантажилась, довго таку картинку не тримаємо
    res.setHeader("Cache-Control", complete ? "public, max-age=3600, s-maxage=21600, stale-while-revalidate=86400" : "public, max-age=60, s-maxage=60");
    res.end(jpeg);
  } catch (e) {
    console.error(e);
    res.statusCode = 302; res.setHeader("Cache-Control", "no-store"); res.setHeader("Location", "/medical-map-banner.png"); res.end();
  }
};
