// Pintfit の通知を送る Edge Function「notify」
// Supabase の Edge Functions に、この中身をそのまま貼って使う（ほかのファイルや設定はいらない）
// 通知の鍵は最初に呼ばれたときに作って、データベース（push_config）に置く

const SUBJECT = 'https://jugemes.github.io/pintfit/';
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-pintfit-cron',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

type Target = { endpoint: string; p256dh: string; auth: string; title: string; body: string; url: string; tag: string };
type Env = { url: string; key: string };
type Config = { public_key: string; private_jwk: JsonWebKey; cron_secret?: string | null; fn_url?: string | null };

const enc = new TextEncoder();

export function b64u(buf: ArrayBuffer | Uint8Array): string {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function unb64u(s: string): Uint8Array {
  const t = s.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(t + '='.repeat((4 - (t.length % 4)) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
async function hmac(key: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, data));
}

// 通知の中身を、受け取る端末だけが読めるように包む（RFC 8291 / aes128gcm）
// salt と送る側の鍵は、試験のときだけ外から渡す
export async function encryptPayload(
  p256dh: string, authSecret: string, plaintext: Uint8Array,
  opts?: { salt?: Uint8Array; serverKeys?: CryptoKeyPair },
): Promise<Uint8Array> {
  const uaPublic = unb64u(p256dh);
  const auth = unb64u(authSecret);
  const salt = opts?.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const server = opts?.serverKeys ?? await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']) as CryptoKeyPair;
  const asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', server.publicKey));
  const uaKey = await crypto.subtle.importKey('raw', uaPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, server.privateKey, 256));
  const prkKey = await hmac(auth, shared);
  const ikm = await hmac(prkKey, concat(enc.encode('WebPush: info\0'), uaPublic, asPublic, new Uint8Array([1])));
  const prk = await hmac(salt, ikm);
  const cek = (await hmac(prk, concat(enc.encode('Content-Encoding: aes128gcm\0'), new Uint8Array([1])))).slice(0, 16);
  const nonce = (await hmac(prk, concat(enc.encode('Content-Encoding: nonce\0'), new Uint8Array([1])))).slice(0, 12);
  const aes = await crypto.subtle.importKey('raw', cek, { name: 'AES-GCM' }, false, ['encrypt']);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aes, concat(plaintext, new Uint8Array([2]))));
  const header = new Uint8Array(21);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, 4096);
  header[20] = asPublic.length;
  return concat(header, asPublic, ct);
}

// 送り主の証明（VAPID）
export async function vapidHeader(endpoint: string, publicKey: string, privateJwk: JsonWebKey, now = Date.now()): Promise<string> {
  const key = await crypto.subtle.importKey('jwk', privateJwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const head = b64u(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claims = b64u(enc.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: SUBJECT })));
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(`${head}.${claims}`));
  return `vapid t=${head}.${claims}.${b64u(sig)}, k=${publicKey}`;
}

export async function newVapidKeys(): Promise<{ public_key: string; private_jwk: JsonWebKey }> {
  const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']) as CryptoKeyPair;
  const pub = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
  const jwk = await crypto.subtle.exportKey('jwk', kp.privateKey);
  return { public_key: b64u(pub), private_jwk: { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y, d: jwk.d } };
}

// 1つの端末に送る。届かなくなった宛先なら false
export async function sendOne(t: Target, cfg: Config): Promise<boolean> {
  const payload = enc.encode(JSON.stringify({ title: t.title, body: t.body, url: t.url, tag: t.tag }));
  const body = await encryptPayload(t.p256dh, t.auth, payload);
  const res = await fetch(t.endpoint, {
    method: 'POST',
    headers: {
      Authorization: await vapidHeader(t.endpoint, cfg.public_key, cfg.private_jwk),
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: '86400',
      Urgency: 'normal',
    },
    body,
  });
  await res.arrayBuffer().catch(() => null);
  return !(res.status === 404 || res.status === 410);
}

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
async function rpc(env: Env, name: string, args: Record<string, unknown>): Promise<unknown> {
  const res = await fetch(`${env.url}/rest/v1/rpc/${name}`, { method: 'POST', headers: svcHeaders(env), body: JSON.stringify(args) });
  if (!res.ok) throw new Error(`${name}: ${res.status} ${await res.text()}`);
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}
async function whoAmI(env: Env, token: string): Promise<string | null> {
  if (!token) return null;
  const res = await fetch(`${env.url}/auth/v1/user`, { headers: { apikey: env.key, Authorization: `Bearer ${token}` } });
  if (!res.ok) return null;
  const u = await res.json();
  return typeof u?.id === 'string' ? u.id : null;
}
async function config(env: Env): Promise<Config> {
  let cur = await rpc(env, 'push_get_config', {}) as Config | null;
  if (!cur || !cur.public_key) {
    const made = await newVapidKeys();
    cur = await rpc(env, 'push_set_config', { p_public: made.public_key, p_private: made.private_jwk }) as Config;
  }
  // 決まった時間の通知のために、関数の場所と合言葉を置いておく（18回目の SQL のあと）
  const url = `${env.url}/functions/v1/notify`;
  if (!cur.cron_secret || cur.fn_url !== url) {
    try {
      const secret = cur.cron_secret || b64u(crypto.getRandomValues(new Uint8Array(32)));
      cur = await rpc(env, 'push_set_cron', { p_url: url, p_secret: secret }) as Config;
    } catch (_) { /* 18回目の SQL の前は何もしない */ }
  }
  return cur;
}
async function sendAll(env: Env, targets: Target[], cfg: Config) {
  const gone: string[] = [];
  let sent = 0;
  await Promise.all(targets.map(async (t) => {
    try {
      if (await sendOne(t, cfg)) sent++; else gone.push(t.endpoint);
    } catch (_) { /* 1台に送れなくても、ほかには送る */ }
  }));
  if (gone.length) await rpc(env, 'push_drop', { p_endpoints: gone }).catch(() => null);
  return { sent, targets: targets.length, dropped: gone.length };
}
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

export async function handle(req: Request, env: Env = serverEnv()): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  if (!env.url || !env.key) return json({ error: 'server_env' }, 500);
  try {
    const input = await req.json().catch(() => ({})) as { type?: string; ref?: string };
    // 決まった時間の通知：Supabase の中から、合言葉つきで呼ばれる
    if (input.type === 'cron') {
      const cfg = await config(env);
      const given = req.headers.get('x-pintfit-cron') || '';
      if (!cfg.cron_secret || given !== cfg.cron_secret) return json({ error: 'forbidden' }, 401);
      const due = await rpc(env, 'push_due', {}) as Target[] || [];
      return json(await sendAll(env, due, cfg));
    }
    const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    const me = await whoAmI(env, token);
    if (!me) return json({ error: 'not_signed_in' }, 401);
    const cfg = await config(env);
    if (input.type === 'key') return json({ key: cfg.public_key });
    if (!['test', 'like', 'win', 'ann'].includes(String(input.type))) return json({ error: 'bad_type' }, 400);
    const targets = await rpc(env, 'push_targets', { p_kind: input.type, p_actor: me, p_ref: String(input.ref ?? '') }) as Target[] || [];
    return json(await sendAll(env, targets, cfg));
  } catch (e) {
    return json({ error: String((e as Error)?.message || e).slice(0, 300) }, 500);
  }
}

const D = (globalThis as unknown as { Deno?: { serve(h: (r: Request) => Promise<Response>): void } }).Deno;
if (D && typeof D.serve === 'function') D.serve((req) => handle(req));
