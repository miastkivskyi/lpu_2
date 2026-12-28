// Сторінка карти для посилань із фільтрами: той самий index.html, але з описом і картинкою саме цих фільтрів.
const fs = require("node:fs");
const path = require("node:path");
const { esc } = require("../data.js");
const { cleanQuery, parseFilters, describe } = require("../lib/filters.js");
const { clinicNames } = require("../lib/db.js");

const HTML = fs.readFileSync(path.join(__dirname, "../index.html"), "utf8");
const OG_BLOCK = /<!-- og:[\s\S]*?<!-- \/og -->/;

module.exports = async (req, res) => {
  let html = HTML;
  try {
    const query = cleanQuery(new URL(req.url, "http://localhost").searchParams), f = parseFilters(query);
    const names = await clinicNames(f.open ? [f.open] : f.clinics || []).catch(e => { console.warn(e.message); return []; });
    const { title, place } = describe(f, names);
    const image = `https://${req.headers["x-forwarded-host"] || req.headers.host}/api/og?${query}`;
    const tags = [["og:type", "website"], ["og:site_name", "Карта ЛПУ"], ["og:title", [title, place].filter(Boolean).join(" · ")],
      ["og:description", "Відкрийте, щоб побачити адреси на карті"], ["og:image", image], ["og:image:type", "image/jpeg"], ["og:image:width", "1200"], ["og:image:height", "630"]]
      .map(([k, v]) => `<meta property="${k}" content="${esc(v)}">`).join("\n") + `\n<meta name="twitter:card" content="summary_large_image">`;
    html = HTML.replace(OG_BLOCK, () => tags);
  } catch (e) { console.error(e); } // без превʼю, але сама карта відкриється
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "public, max-age=0, must-revalidate");
  res.end(html);
};
