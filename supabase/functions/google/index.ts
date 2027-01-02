// Pintfit の Fitbit 連携：Google Health API から睡眠を読む Edge Function「google」
// ?a=start  … 連携の画面の URL を返す（ログインしている人だけ）
// （a なし） … Google から戻ってきたところ（code・state つき）。鍵を受け取って残し、アプリに戻す
// ?a=sleep  … 睡眠を読んで返す（ログインしている人だけ）
// ?a=unlink … 連携をやめる
// 鍵（クライアント ID・シークレット）と各自の連携の鍵はデータベースにあり、アプリからは読めない

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};
const APP_URL = 'https://jugemes.github.io/pintfit/';
// 睡眠と、安静時心拍数・心拍変動・体重（health_metrics_and_measurements）と、消費カロリー（activity_and_fitness）
const SCOPE = ['sleep.readonly', 'health_metrics_and_measurements.readonly', 'activity_and_fitness.readonly'].map((x) => `https://www.googleapis.com/auth/googlehealth.${x}`).join(' ');
const HEALTH = 'https://health.googleapis.com/v4/users/me';

type Env = { url: string; key: string };
type Keys = { id: string; secret: string };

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
function svc(env: Env): Record<string, string> {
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
const back = (q: string) => new Response(null, { status: 302, headers: { Location: `${APP_URL}?google=${q}` } });

async function rest(env: Env, path: string, init: RequestInit = {}): Promise<Response> {
  return fetch(`${env.url}/rest/v1/${path}`, { ...init, headers: { ...svc(env), ...(init.headers as Record<string, string> || {}) } });
}
async function keysFor(env: Env, user: string): Promise<Keys | null> {
  const r = await rest(env, 'rpc/google_keys', { method: 'POST', body: JSON.stringify({ p_user: user }) });
  if (!r.ok) return null;
  const k = await r.json();
  return k && k.id && k.secret ? k as Keys : null;
}
function callbackUrl(env: Env): string {
  return `${env.url}/functions/v1/google`;
}
function randomNonce(): string {
  const b = new Uint8Array(24);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}
async function token(body: Record<string, string>): Promise<{ ok: boolean; data: Record<string, unknown> }> {
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(body).toString(),
  });
  const data = await r.json().catch(() => ({})) as Record<string, unknown>;
  return { ok: r.ok, data };
}

export async function handle(req: Request, env: Env = serverEnv()): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (!env.url || !env.key) return json({ error: 'server_env' }, 500);
  const u = new URL(req.url);
  const a = u.searchParams.get('a') || '';
  try {
    // Google から戻ってきたところ（ログインの鍵はないので、合言葉で人を見分ける）
    const isCb = req.method === 'GET' && !a && (u.searchParams.has('state') || u.searchParams.has('error'));
    if (isCb) {
      const state = u.searchParams.get('state') || '';
      const code = u.searchParams.get('code') || '';
      if (u.searchParams.get('error')) return back('cancel');
      if (!state || !code) return back('error');
      const sr = await rest(env, `google_states?nonce=eq.${encodeURIComponent(state)}&select=user_id,created_at`, { method: 'DELETE', headers: { Prefer: 'return=representation' } });
      const rows = sr.ok ? await sr.json() as { user_id: string; created_at: string }[] : [];
      const st = rows[0];
      if (!st || Date.now() - new Date(st.created_at).getTime() > 15 * 60e3) return back('expired');
      const k = await keysFor(env, st.user_id);
      if (!k) return back('not_ready');
      const t = await token({ code, client_id: k.id, client_secret: k.secret, redirect_uri: callbackUrl(env), grant_type: 'authorization_code' });
      const rt = String(t.data.refresh_token || '');
      if (!t.ok || !rt) return back('error');
      // アカウントが Google Health につながっているか
      const idr = await fetch(`${HEALTH}/identity`, { headers: { Authorization: `Bearer ${t.data.access_token}`, Accept: 'application/json' } });
      if (!idr.ok) {
        const e = await idr.text();
        if (/ACCOUNT_NOT_LINKED|FAILED_PRECONDITION/.test(e)) return back('not_linked');
      }
      await rest(env, 'google_links?on_conflict=user_id', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates' },
        body: JSON.stringify({ user_id: st.user_id, refresh_token: rt, scopes: String(t.data.scope || ''), linked_at: new Date().toISOString(), synced_at: null }),
      });
      return back('ok');
    }

    if (req.method !== 'POST') return json({ error: 'method' }, 405);
    const me = await whoAmI(env, (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, ''));
    if (!me) return json({ error: 'not_signed_in' }, 401);

    if (a === 'start') {
      const k = await keysFor(env, me);
      if (!k) return json({ error: 'not_ready' }, 503);
      const nonce = randomNonce();
      const ins = await rest(env, 'google_states', { method: 'POST', body: JSON.stringify({ nonce, user_id: me }) });
      if (!ins.ok) return json({ error: 'state' }, 500);
      const q = new URLSearchParams({
        client_id: k.id, redirect_uri: callbackUrl(env), response_type: 'code', access_type: 'offline',
        prompt: 'consent', scope: SCOPE, state: nonce,
      });
      return json({ url: `https://accounts.google.com/o/oauth2/v2/auth?${q}` });
    }

    const lr = await rest(env, `google_links?user_id=eq.${me}&select=refresh_token`);
    const link = lr.ok ? (await lr.json() as { refresh_token: string }[])[0] : null;

    if (a === 'unlink') {
      if (link) {
        await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(link.refresh_token)}`, { method: 'POST' }).catch(() => null);
        await rest(env, `google_links?user_id=eq.${me}`, { method: 'DELETE' });
      }
      return json({ ok: true });
    }

    if (a === 'sleep') {
      if (!link) return json({ error: 'not_linked' }, 400);
      const k = await keysFor(env, me);
      if (!k) return json({ error: 'not_ready' }, 503);
      const t = await token({ client_id: k.id, client_secret: k.secret, refresh_token: link.refresh_token, grant_type: 'refresh_token' });
      if (!t.ok) {
        // 試験中の設定では1週間で鍵が切れる。そのときは連携し直してもらう
        if (String(t.data.error || '') === 'invalid_grant') {
          await rest(env, `google_links?user_id=eq.${me}`, { method: 'DELETE' });
          return json({ error: 'relink' }, 401);
        }
        return json({ error: 'token', detail: String(t.data.error_description || t.data.error || '').slice(0, 200) }, 502);
      }
      const body = await req.json().catch(() => ({})) as { from?: string };
      const from = /^\d{4}-\d{2}-\d{2}$/.test(body.from || '') ? body.from : new Date(Date.now() - 14 * 864e5).toISOString().slice(0, 10);
      const nights: unknown[] = [];
      let page = '';
      for (let i = 0; i < 12; i++) {
        const q = new URLSearchParams({ filter: `sleep.interval.civil_end_time >= "${from}"`, pageSize: '25' });
        if (page) q.set('pageToken', page);
        const r = await fetch(`${HEALTH}/dataTypes/sleep/dataPoints?${q}`, { headers: { Authorization: `Bearer ${t.data.access_token}`, Accept: 'application/json' } });
        if (r.status === 429) return json({ error: 'busy' }, 429);
        if (!r.ok) {
          const e = await r.text();
          if (/ACCOUNT_NOT_LINKED/.test(e)) return json({ error: 'not_linked_health' }, 400);
          return json({ error: `health_${r.status}`, detail: e.slice(0, 300) }, 502);
        }
        const d = await r.json() as { dataPoints?: { sleep?: Record<string, any> }[]; nextPageToken?: string };
        (d.dataPoints || []).forEach((p) => {
          const s = p.sleep;
          if (!s || !s.interval) return;
          nights.push({
            start: s.interval.startTime, end: s.interval.endTime, endOffset: s.interval.endUtcOffset || '',
            asleep: Number(s.summary?.minutesAsleep || 0), inBed: Number(s.summary?.minutesInSleepPeriod || 0),
            main: s.metadata?.main !== false,
          });
        });
        page = d.nextPageToken || '';
        if (!page) break;
      }
      await rest(env, `google_links?user_id=eq.${me}`, { method: 'PATCH', body: JSON.stringify({ synced_at: new Date().toISOString() }) });
      // 心拍・体重（許されていなければ飛ばす）
      const auth = { Authorization: `Bearer ${t.data.access_token}`, Accept: 'application/json' };
      const list = async (type: string, filter: string, key: string) => {
        const out: Record<string, any>[] = [];
        let pg = '';
        for (let i = 0; i < 8; i++) {
          const q = new URLSearchParams({ filter, pageSize: '100' });
          if (pg) q.set('pageToken', pg);
          const r = await fetch(`${HEALTH}/dataTypes/${type}/dataPoints?${q}`, { headers: auth });
          if (!r.ok) return { ok: false, status: r.status, items: out };
          const d = await r.json() as { dataPoints?: Record<string, any>[]; nextPageToken?: string };
          (d.dataPoints || []).forEach((x) => { if (x[key]) out.push(x[key]); });
          pg = d.nextPageToken || '';
          if (!pg) break;
        }
        return { ok: true, status: 200, items: out };
      };
      const dateOf = (v: any): string => {
        if (typeof v === 'string') return v.slice(0, 10);
        if (v && v.year) return `${v.year}-${String(v.month).padStart(2, '0')}-${String(v.day).padStart(2, '0')}`;
        return '';
      };
      const [rh, hv, wt] = await Promise.all([
        list('daily-resting-heart-rate', `daily_resting_heart_rate.date >= "${from}"`, 'dailyRestingHeartRate'),
        list('daily-heart-rate-variability', `daily_heart_rate_variability.date >= "${from}"`, 'dailyHeartRateVariability'),
        // 体重は毎日は測らないので、90日前から見る
        list('weight', `weight.sample_time.civil_time >= "${new Date(Math.min(Date.parse(from + 'T00:00:00Z'), Date.now() - 90 * 864e5)).toISOString().slice(0, 10)}T00:00:00"`, 'weight'),
      ]);
      const rhr = rh.items.map((x) => ({ date: dateOf(x.date), bpm: Number(x.beatsPerMinute) })).filter((x) => x.date && x.bpm > 0);
      const hrv = hv.items.map((x) => ({ date: dateOf(x.date), ms: Number(x.averageHeartRateVariabilityMilliseconds) })).filter((x) => x.date && x.ms > 0);
      const weights = wt.items.map((x) => {
        const st = x.sampleTime || {};
        const civ = st.civilTime && st.civilTime.date ? dateOf(st.civilTime.date) : '';
        return { date: civ, time: st.physicalTime || '', offset: st.utcOffset || '', kg: Number(x.weightGrams) / 1000 };
      }).filter((x) => x.kg > 0 && (x.date || x.time));
      // 1日ごとの消費カロリー（合計と活動分）。合計は14日ずつしか聞けないので分けて聞く
      const civ = (d: string) => { const [y, m, dd] = d.split('-').map(Number); return { date: { year: y, month: m, day: dd }, time: {} }; };
      const addD = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
      const end = addD(new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10), 1);
      let shape = '';
      const rollup = async (type: string) => {
        const out: { date: string; kcal: number }[] = [];
        let status = 200;
        for (let a = from as string; a < end; a = addD(a, 14)) {
          const b = addD(a, 14) < end ? addD(a, 14) : end;
          const r = await fetch(`${HEALTH}/dataTypes/${type}/dataPoints:dailyRollUp`, {
            method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' },
            body: JSON.stringify({ range: { start: civ(a), end: civ(b) }, windowSizeDays: 1 }),
          });
          if (!r.ok) { status = r.status; if (!shape) shape = `${type}:${r.status}:${(await r.text()).slice(0, 160)}`; break; }
          const d = await r.json() as { rollupDataPoints?: Record<string, any>[] };
          (d.rollupDataPoints || []).forEach((x) => {
            const date = x.civilStartTime && x.civilStartTime.date ? dateOf(x.civilStartTime.date) : '';
            const vk = Object.keys(x).find((k) => k !== 'civilStartTime' && k !== 'civilEndTime' && x[k] && typeof x[k] === 'object');
            const v = vk ? x[vk] : null;
            if (!shape && v) shape = `${type}:${vk}:${Object.keys(v).join(',')}`;
            const nk = v ? Object.keys(v).find((k) => /sum|kcal|total/i.test(k) && !Number.isNaN(Number(v[k]))) : '';
            const kcal = nk ? Number(v[nk]) : NaN;
            if (date && kcal >= 0) out.push({ date, kcal: Math.round(kcal) });
          });
        }
        return { ok: status === 200, status, items: out };
      };
      const [kt, ka] = await Promise.all([rollup('total-calories'), rollup('active-energy-burned')]);
      const kcal = kt.items.map((x) => ({ date: x.date, total: x.kcal, active: (ka.items.find((y) => y.date === x.date) || { kcal: null }).kcal }));
      ka.items.forEach((y) => { if (!kcal.some((x) => x.date === y.date)) kcal.push({ date: y.date, total: null as unknown as number, active: y.kcal }); });
      const missing = [rh, hv, wt, kt, ka].some((x) => x.status === 403);
      const errs = [['rhr', rh], ['hrv', hv], ['weight', wt], ['kcal', kt], ['active', ka]].filter(([, x]) => !(x as { ok: boolean }).ok && (x as { status: number }).status !== 403).map(([k, x]) => `${k}_${(x as { status: number }).status}`);
      return json({ nights, rhr, hrv, weights, kcal, missing, errs, shape });
    }
    return json({ error: 'unknown' }, 400);
  } catch (e) {
    if (!a && req.method === 'GET') return back('error');
    return json({ error: String((e as Error)?.message || e).slice(0, 200) }, 500);
  }
}

const D = (globalThis as unknown as { Deno?: { serve(h: (r: Request) => Promise<Response>): void } }).Deno;
if (D && typeof D.serve === 'function') D.serve((req) => handle(req));
