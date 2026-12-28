// Вхід адміністратора за кодом із поля «Прізвище». Код зберігається лише в секреті ADMIN_CODE.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json(405, { error: "Method not allowed" });
  try {
    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    if (!token) return json(401, { error: "Missing user session" });
    const adminCode = (Deno.env.get("ADMIN_CODE") || "").trim();
    if (!adminCode) return json(503, { error: "Код адміністратора ще не налаштовано." });
    const { code } = await req.json();
    if (String(code || "").trim() !== adminCode) {
      await new Promise((r) => setTimeout(r, 1000)); // сповільнює підбір
      return json(403, { error: "Невірний код." });
    }
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data, error: userError } = await admin.auth.getUser(token);
    if (userError || !data.user) return json(401, { error: "Invalid user session" });
    const profile = { surname: (Deno.env.get("ADMIN_SURNAME") || "Admin").trim(), is_admin: true };
    const { error } = await admin.from("lpu_user_profiles").upsert({ user_id: data.user.id, ...profile }, { onConflict: "user_id" });
    if (error) throw error;
    return json(200, { profile });
  } catch (error) {
    console.error(error);
    return json(500, { error: "Internal error" });
  }
});
