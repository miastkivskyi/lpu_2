// Малює картинку превʼю: шматок карти з точками клінік і підпис під ним.
const path = require("node:path");
const { Resvg } = require("@resvg/resvg-js");
const sharp = require("sharp");
const { CAT, esc } = require("../data.js");

const W = 1200, H = 630, CAPTION = 132, MAP_H = H - CAPTION, TILE = 256;
const FONTS = [path.join(__dirname, "../assets/fonts/Manrope-600.ttf"), path.join(__dirname, "../assets/fonts/Manrope-800.ttf")];
const UKRAINE = [[52.3, 22.2], [44.6, 40.1]];

const mercator = ([lat, lng]) => {
  const s = Math.sin(lat * Math.PI / 180);
  return [(lng + 180) / 360, 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)];
};
function viewFor(points) {
  const xy = (points.length ? points : UKRAINE).map(mercator);
  const xs = xy.map(p => p[0]), ys = xy.map(p => p[1]);
  const span = a => a.reduce((r, v) => [Math.min(r[0], v), Math.max(r[1], v)], [1, 0]);
  const [x0, x1] = span(xs), [y0, y1] = span(ys);
  const pad = points.length ? 45 : 0;
  const size = Math.min((W - 2 * pad) / Math.max(x1 - x0, 1e-9), (MAP_H - 2 * pad) / Math.max(y1 - y0, 1e-9), TILE * 2 ** 15); // ширина світу в пікселях
  return { size, left: (x0 + x1) / 2 * size - W / 2, top: (y0 + y1) / 2 * size - MAP_H / 2 };
}
async function tile(z, x, y) {
  try {
    const r = await fetch(`https://tile.openstreetmap.org/${z}/${x}/${y}.png`, { headers: { "User-Agent": "clinic-map-link-preview/1.0" }, signal: AbortSignal.timeout(4000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return Buffer.from(await r.arrayBuffer()).toString("base64");
  } catch (e) { console.warn(`tile ${z}/${x}/${y}: ${e.message}`); return null; }
}
async function tiles(view) {
  const z = Math.max(0, Math.min(19, Math.round(Math.log2(view.size / TILE)))), n = 2 ** z, px = view.size / n;
  const jobs = [];
  for (let y = Math.max(0, Math.floor(view.top / px)); y * px < view.top + MAP_H && y < n; y++)
    for (let x = Math.max(0, Math.floor(view.left / px)); x * px < view.left + W && x < n; x++)
      jobs.push(tile(z, x, y).then(data => data && `<image x="${(x * px - view.left).toFixed(2)}" y="${(y * px - view.top).toFixed(2)}" width="${(px + 0.6).toFixed(2)}" height="${(px + 0.6).toFixed(2)}" preserveAspectRatio="none" href="data:image/png;base64,${data}"/>`));
  const all = await Promise.all(jobs);
  return { svg: all.filter(Boolean).join(""), complete: all.every(Boolean) };
}
const clip = (s, max) => [...s].length > max ? [...s].slice(0, max - 1).join("").trimEnd() + "…" : s;

// points: [{ lat, lng, color, label }]
async function draw({ points, title, subtitle }) {
  const view = viewFor(points.map(p => [p.lat, p.lng]));
  const base = await tiles(view);
  const n = points.length, r = n > 1000 ? 5 : n > 200 ? 8 : n > 40 ? 12 : 17;
  const pins = points.map(p => {
    const [mx, my] = mercator([p.lat, p.lng]), x = (mx * view.size - view.left).toFixed(1), y = (my * view.size - view.top).toFixed(1);
    return `<circle cx="${x}" cy="${y}" r="${r}" fill="${p.color}" stroke="#fff" stroke-width="${r > 10 ? 3 : 1.5}"/>`
      + (p.label && r >= 12 ? `<text x="${x}" y="${(+y + r * 0.36).toFixed(1)}" font-size="${r}" font-weight="800" fill="#fff" text-anchor="middle">${esc(p.label)}</text>` : "");
  }).join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" font-family="Manrope">
    <rect width="${W}" height="${H}" fill="#e8edf5"/>
    <svg width="${W}" height="${MAP_H}" viewBox="0 0 ${W} ${MAP_H}">${base.svg}${pins}
      <rect x="${W - 262}" y="${MAP_H - 26}" width="262" height="26" fill="#fff" fill-opacity=".8"/>
      <text x="${W - 10}" y="${MAP_H - 8}" font-size="15" font-weight="600" fill="#334155" text-anchor="end">© OpenStreetMap contributors</text>
    </svg>
    <rect y="${MAP_H}" width="${W}" height="${CAPTION}" fill="#fff"/><rect y="${MAP_H}" width="${W}" height="5" fill="#2563eb"/>
    <g transform="translate(36 ${MAP_H + 35}) scale(2.2)"><path d="M16 3C10.5 3 6 7.3 6 12.7 6 20 16 29 16 29s10-9 10-16.3C26 7.3 21.5 3 16 3Z" fill="#2563eb"/><path d="M14.2 8.5h3.6v3.3h3.3v3.6h-3.3v3.3h-3.6v-3.3h-3.3v-3.6h3.3z" fill="#fff"/></g>
    <text x="126" y="${MAP_H + 64}" font-size="42" font-weight="800" fill="#0f172a">${esc(clip(title, 44))}</text>
    <text x="126" y="${MAP_H + 104}" font-size="27" font-weight="600" fill="#64748b">${esc(clip(subtitle, 72))}</text>
  </svg>`;
  const img = new Resvg(svg, { font: { fontFiles: FONTS, loadSystemFonts: false, defaultFontFamily: "Manrope" } }).render();
  const jpeg = await sharp(img.pixels, { raw: { width: img.width, height: img.height, channels: 4 } }).flatten({ background: "#fff" }).jpeg({ quality: 82, mozjpeg: true }).toBuffer();
  return { jpeg, complete: base.complete };
}
const colorOf = loc => (CAT[loc.categories?.[0]] || {}).color || "#475569";
module.exports = { draw, colorOf };
