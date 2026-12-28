// Головна з фільтрами в адресі (/?s=…&city=…) віддається через api/page.js; без фільтрів — звичайний index.html.
import { next, rewrite } from "@vercel/functions";

export const config = { matcher: "/" };
const FILTERS = ["tab", "s", "c", "city", "d", "t", "ll", "open"];

export default function middleware(request) {
  const url = new URL(request.url);
  if (!FILTERS.some(k => url.searchParams.has(k))) return next();
  url.pathname = "/api/page";
  return rewrite(url);
}
