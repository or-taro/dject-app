// Dject GPT 작업 열쇠 입구: 각자 자기 ChatGPT의 GPT Action이 호출한다.
// 로그인 정보 없이, 집필 요청마다 발급되는 1회용 열쇠(24시간)로 그 작업만 읽고 저장한다.
const OPS = new Set(["task.get", "chapter.get", "result.save", "data.save"]);

async function sha256Hex(value: string) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
  return [...digest].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function reply(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
  });
}
const HINT: Record<string, string> = {
  invalid_or_expired_key: "작업 열쇠가 맞지 않거나 24시간이 지나 만료됐습니다. 디젝트에서 요청을 다시 만들어 주세요.",
  result_already_saved: "이 작업에는 이미 다른 결과가 저장돼 있습니다. 디젝트에서 확인하세요.",
  job_not_pending: "이 작업은 이미 끝났거나 새 요청으로 교체됐습니다. 디젝트에서 요청을 다시 만들어 주세요.",
  key_already_used: "이 열쇠로는 이미 저장했습니다. 다시 저장하려면 디젝트에서 요청을 새로 만들어 주세요.",
  wrong_key_kind: "이 열쇠로는 할 수 없는 저장입니다. 요청문에 적힌 저장 방법을 따르세요.",
  value_must_be_object: "value에는 JSON 객체를 넣어야 합니다.",
  not_found: "해당 회차를 찾지 못했습니다.",
};

Deno.serve(async (req: Request) => {
  if (req.method === "GET") return reply(200, { ok: true, service: "dject-job" });
  if (req.method !== "POST") return reply(405, { error: "method_not_allowed" });
  if (Number(req.headers.get("content-length") || 0) > 400000) return reply(413, { error: "payload_too_large" });
  let input: any;
  try { input = await req.json(); } catch { return reply(400, { error: "invalid_json" }); }
  const op = typeof input?.op === "string" ? input.op : "";
  const taskKey = typeof input?.key === "string" ? input.key.trim() : "";
  if (!OPS.has(op)) return reply(400, { error: "invalid_operation", allowed_ops: [...OPS] });
  if (!/^dj_[A-Za-z0-9_-]{40,60}$/.test(taskKey)) return reply(401, { error: "invalid_or_expired_key", message: HINT.invalid_or_expired_key });

  const data: Record<string, unknown> = {};
  if (op === "chapter.get") { data.number = input.number; data.offset = input.offset ?? 0; }
  if (op === "result.save") {
    if (typeof input.body !== "string" || !input.body.trim()) return reply(400, { error: "body_required" });
    data.title = typeof input.title === "string" ? input.title : ""; data.body = input.body;
  }
  if (op === "data.save") {
    let value = input.value;
    if (typeof value === "string") { try { value = JSON.parse(value); } catch { /* keep */ } }
    data.value = value;
  }

  const url = (Deno.env.get("SUPABASE_URL") || "").replace(/\/$/, "");
  let key = "";
  try { key = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}").default || ""; } catch { /* */ }
  if (!key) key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (!url || !key) return reply(503, { error: "gateway_not_configured" });
  const headers: Record<string, string> = { apikey: key, "Content-Type": "application/json" };
  if (!key.startsWith("sb_secret_")) headers.Authorization = `Bearer ${key}`;

  let upstream: Response;
  try {
    upstream = await fetch(`${url}/rest/v1/rpc/dject_task`, {
      method: "POST", headers, body: JSON.stringify({ p_key_hash: await sha256Hex(taskKey), p_op: op, p_data: data }),
    });
  } catch { return reply(503, { error: "upstream_unavailable" }); }
  const text = await upstream.text();
  let body: any = null;
  try { body = JSON.parse(text || "null"); } catch { body = null; }
  if (!upstream.ok) {
    const code = body?.message || "request_failed";
    return reply(upstream.status >= 500 ? 502 : 400, { error: code, message: HINT[code] || code });
  }
  return reply(200, body);
});
