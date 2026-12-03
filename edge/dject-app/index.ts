// Dject 웹 화면용 입구: 구글 로그인 사용자만. 작품 참여자인지 데이터베이스 함수 dject_app이 확인한다.
const ORIGINS = [/^https:\/\/or-taro\.github\.io$/, /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/];
const OPS = new Set([
  "me", "novels.list", "novels.create", "novels.get", "novels.save", "novels.delete",
  "chapters.create", "chapters.get", "chapters.save",
  "jobs.create", "jobs.current", "jobs.get", "results.save", "results.apply", "results.apply_edited", "results.discard",
  "invites.create", "invites.accept", "invites.revoke_all",
  "members.list", "members.remove", "members.leave", "keys.issue", "data.set",
  "chapters.status", "chapters.assign", "reads.create", "reads.revoke_all", "reads.info",
]);

function corsFor(req: Request): Record<string, string> {
  const origin = req.headers.get("origin") || "";
  const ok = ORIGINS.some((r) => r.test(origin));
  return {
    "Access-Control-Allow-Origin": ok ? origin : "https://or-taro.github.io",
    "Access-Control-Allow-Headers": "authorization, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };
}
async function sha256Hex(value: string) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
  return [...digest].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function randomToken(prefix: string) {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return prefix + btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

Deno.serve(async (req: Request) => {
  const cors = corsFor(req);
  const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), {
    status, headers: { ...cors, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
  });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return reply(405, { error: "method_not_allowed" });
  if (Number(req.headers.get("content-length") || 0) > 650000) return reply(413, { error: "payload_too_large" });

  const url = (Deno.env.get("SUPABASE_URL") || "").replace(/\/$/, "");
  let key = "";
  try { key = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}").default || ""; } catch { /* */ }
  if (!key) key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (!url || !key) return reply(503, { error: "gateway_not_configured" });

  const auth = req.headers.get("authorization") || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  if (!token) return reply(401, { error: "login_required" });
  let userId = "";
  try {
    const u = await fetch(`${url}/auth/v1/user`, { headers: { apikey: key, Authorization: `Bearer ${token}` } });
    if (u.ok) userId = (await u.json())?.id || "";
  } catch { return reply(503, { error: "upstream_unavailable" }); }
  if (!userId) return reply(401, { error: "login_required" });

  let input: any;
  try { input = await req.json(); } catch { return reply(400, { error: "invalid_json" }); }
  const op = typeof input?.op === "string" ? input.op : "";
  if (!OPS.has(op)) return reply(400, { error: "invalid_operation" });
  const data: Record<string, unknown> = input?.data && typeof input.data === "object" && !Array.isArray(input.data) ? { ...input.data } : {};

  let secret = "";
  if (op === "invites.create") { secret = randomToken("inv_"); data.token_hash = await sha256Hex(secret); }
  if (op === "keys.issue") { secret = randomToken("dj_"); data.key_hash = await sha256Hex(secret); }
  if (op === "reads.create") { secret = randomToken("rd_"); data.token_hash = await sha256Hex(secret); }
  if (op === "invites.accept") { data.token_hash = await sha256Hex(String(data.token || "")); delete data.token; }

  const headers: Record<string, string> = { apikey: key, "Content-Type": "application/json" };
  if (!key.startsWith("sb_secret_")) headers.Authorization = `Bearer ${key}`;
  let upstream: Response;
  try {
    upstream = await fetch(`${url}/rest/v1/rpc/dject_app`, { method: "POST", headers, body: JSON.stringify({ p_user: userId, p_op: op, p_data: data }) });
  } catch { return reply(503, { error: "upstream_unavailable" }); }
  const text = await upstream.text();
  let body: any = null;
  try { body = JSON.parse(text || "null"); } catch { body = null; }
  if (!upstream.ok) {
    const status = upstream.status >= 500 ? 502 : upstream.status;
    return reply(status === 200 ? 400 : status, { error: body?.message || "request_failed" });
  }
  if (secret) {
    if (op === "invites.create") body = { ...(body || {}), token: secret };
    if (op === "keys.issue") body = { ...(body || {}), key: secret };
    if (op === "reads.create") body = { ...(body || {}), token: secret };
  }
  return reply(200, body);
});
