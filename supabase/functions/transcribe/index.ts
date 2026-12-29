// Pintfit の話して入力：録音した声を文字にする Edge Function「transcribe」
// 文字起こしは Groq の無料枠（Whisper）。鍵はデータベース（app_secrets）にあり、アプリの管理者画面から入れる
// 声は文字にするためだけに送り、どこにも残さない

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const GROQ_URL = 'https://api.groq.com/openai/v1/audio/transcriptions';
const MAX_BYTES = 4 * 1024 * 1024;

type Env = { url: string; key: string };

function serverEnv(): Env {
  const g = globalThis as unknown as { Deno?: { env: { get(k: string): string | undefined } } };
  const get = (k: string) => g.Deno?.env.get(k) ?? '';
  let key = get('SUPABASE_SERVICE_ROLE_KEY');
  try {
    const keys = JSON.parse(get('SUPABASE_SECRET_KEYS') || '{}');
    const first = keys.default || Object.values(keys)[0];
    if (!key && typeof first === 'string') key = first;
  } catch (_) { /* なくてもよい */ }
  return { url: get('SUPABASE_URL').replace(/\/$/, ''), key };
}
function svcHeaders(env: Env): Record<string, string> {
  const h: Record<string, string> = { apikey: env.key, 'Content-Type': 'application/json' };
  if (env.key.startsWith('eyJ')) h.Authorization = `Bearer ${env.key}`;
  return h;
}
async function whoAmI(env: Env, token: string): Promise<string | null> {
  if (!token) return null;
  const res = await fetch(`${env.url}/auth/v1/user`, { headers: { apikey: env.key, Authorization: `Bearer ${token}` } });
  if (!res.ok) return null;
  const u = await res.json();
  return typeof u?.id === 'string' ? u.id : null;
}
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

export async function handle(req: Request, env: Env = serverEnv(), groq: typeof fetch = fetch): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  if (!env.url || !env.key) return json({ error: 'server_env' }, 500);
  try {
    const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    const me = await whoAmI(env, token);
    if (!me) return json({ error: 'not_signed_in' }, 401);
    const form = await req.formData().catch(() => null);
    const audio = form?.get('audio');
    if (!(audio instanceof File) || !audio.size) return json({ error: 'no_audio' }, 400);
    if (audio.size > MAX_BYTES) return json({ error: 'too_long' }, 413);
    const res = await fetch(`${env.url}/rest/v1/rpc/voice_begin`, { method: 'POST', headers: svcHeaders(env), body: JSON.stringify({ p_user: me }) });
    if (!res.ok) return json({ error: 'not_ready' }, 503);
    const k = await res.json() as string | null;
    if (!k) return json({ error: 'not_ready' }, 503);
    if (k === 'limit') return json({ error: 'limit' }, 429);
    const out = new FormData();
    out.append('file', audio, audio.name || 'voice.m4a');
    out.append('model', 'whisper-large-v3-turbo');
    out.append('language', 'ja');
    out.append('temperature', '0');
    out.append('response_format', 'json');
    // お酒の名前やお店の名前を先に教えておくと、聞き間違いが減る
    const prompt = String(form?.get('prompt') || '').slice(0, 600);
    if (prompt) out.append('prompt', prompt);
    const g = await groq(GROQ_URL, { method: 'POST', headers: { Authorization: `Bearer ${k}` }, body: out });
    if (g.status === 429) return json({ error: 'busy' }, 429);
    if (g.status === 401) return json({ error: 'bad_key' }, 503);
    if (!g.ok) return json({ error: `groq_${g.status}` }, 502);
    const data = await g.json() as { text?: string };
    return json({ text: String(data.text || '').trim() });
  } catch (e) {
    return json({ error: String((e as Error)?.message || e).slice(0, 200) }, 500);
  }
}

const D = (globalThis as unknown as { Deno?: { serve(h: (r: Request) => Promise<Response>): void } }).Deno;
if (D && typeof D.serve === 'function') D.serve((req) => handle(req));
