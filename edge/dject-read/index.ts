// Dject 읽기 전용 공유: 로그인 없이 링크 열쇠(rd_...)로 작품의 작성된 회차만 읽는다.
const ORIGINS = [/^https:\/\/or-taro\.github\.io$/, /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/];
async function sha256Hex(value: string) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
  return [...digest].map((b) => b.toString(16).padStart(2, "0")).join("");
}
Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin") || "";
  const cors: Record<string, string> = {
    "Access-Control-Allow-Origin": ORIGINS.some((r) => r.test(origin)) ? origin : "https://or-taro.github.io",
    "Access-Control-Allow-Methods": "GET, OPTIONS", "Access-Control-Allow-Headers": "content-type", "Vary": "Origin",
  };
  const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), {
    status, headers: { ...cors, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "X-Robots-Tag": "noindex" },
  });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "GET") return reply(405, { error: "method_not_allowed" });
  const t = new URL(req.url).searchParams.get("t") || "";
  if (!/^rd_[A-Za-z0-9_-]{40,60}$/.test(t)) return reply(404, { error: "link_invalid" });
  const url = (Deno.env.get("SUPABASE_URL") || "").replace(/\/$/, "");
  let key = "";
  try { key = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}").default || ""; } catch { /* */ }
  if (!key) key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (!url || !key) return reply(503, { error: "gateway_not_configured" });
  const headers: Record<string, string> = { apikey: key, "Content-Type": "application/json" };
  if (!key.startsWith("sb_secret_")) headers.Authorization = `Bearer ${key}`;
  let up: Response;
  try { up = await fetch(`${url}/rest/v1/rpc/dject_read`, { method: "POST", headers, body: JSON.stringify({ p_token_hash: await sha256Hex(t) }) }); }
  catch { return reply(503, { error: "upstream_unavailable" }); }
  let body: any = null;
  try { body = await up.json(); } catch { body = null; }
  if (!up.ok) return reply(404, { error: "link_invalid" });
  return reply(200, body);
});
