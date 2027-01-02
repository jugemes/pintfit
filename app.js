(() => {
  'use strict';

  // 画面（index.html）が指している版と、このファイルの版がずれていたら、読み直して合わせる
  const APP_V = '108';
  const tagV = (((document.querySelector('script[src*="app.js"]') || {}).src || '').match(/[?&]v=(\d+)/) || [])[1];
  if (tagV && tagV !== APP_V) { if (window.__pfFail) window.__pfFail(); return; }

  const cfg = window.PINTFIT_CONFIG;
  // パスキーは Supabase ではまだベータ。古い版では明示的にオンにする必要があったので、念のため指定しておく
  const sb = window.supabase.createClient(cfg.url, cfg.key, { auth: { experimental: { passkey: true } } });
  // このブラウザと読み込んだ Supabase の部品が、パスキーに対応しているか
  const PASSKEY_OK = !!(window.PublicKeyCredential && sb.auth && typeof sb.auth.signInWithPasskey === 'function'
    && typeof sb.auth.registerPasskey === 'function');

  // ---------- 小道具 ----------
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => Array.from(document.querySelectorAll(s));
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const hm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const DAY_START_H = 5;
  const dayKeyOf = (d) => ymd(new Date(d.getTime() - DAY_START_H * 3600e3));
  const todayKey = () => dayKeyOf(new Date());
  // 0:00〜4:59 は前の日の夜の続きなので「25:30」のように 24 を足して表す
  const MAX_H = 24 + DAY_START_H - 1; // 28時（朝4時台）まで
  const nhm = (d) => `${pad(d.getHours() + (d.getHours() < DAY_START_H ? 24 : 0))}:${pad(d.getMinutes())}`;
  const timeLabel = nhm;
  const addHour = (t, n) => {
    let [h, m] = (t || '20:00').split(':').map(Number);
    if (h < DAY_START_H) h += 24;
    return `${pad(Math.min(h + n, MAX_H))}:${pad(m)}`;
  };
  const byTime = (a, b) => (a._d - b._d) || String(a.created_at || '').localeCompare(String(b.created_at || ''));
  const parseYmd = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const WD = ['日', '月', '火', '水', '木', '金', '土'];
  const vol = (r) => r.volume_ml * r.cups;
  const alc = (r) => (r.volume_ml * r.cups * r.abv) / 100 * 0.8;
  const fmtMl = (ml) => {
    if (ml >= 1000) return (ml / 1000).toFixed(ml >= 10000 ? 1 : 2).replace(/\.?0+$/, '') + 'L';
    return Math.round(ml) + 'ml';
  };
  const fmtG = (g) => (g >= 100 ? Math.round(g) : Math.round(g * 10) / 10) + 'g';
  // 何軒も行ったときは、お店ごとに 1 件ずつ記録する（杯数もお店ごと）
  const MAX_HOPS = 6;
  const placesOf = (r) => (r.place ? [r.place] : []);
  const GUIDE_G = 20; // 1日あたりの純アルコール目安（厚生労働省「節度ある適度な飲酒」）
  // WINライン：1日のアルコール量が「ビール(5%) 3L」と同じ量に届いたら WIN（負けはなし）
  const LINE_L = 3;
  const LINE_G = LINE_L * 1000 * 0.05 * 0.8; // = 純アルコール 120g
  const reachedLine = (g) => g >= LINE_G - 1e-6; // ちょうどビール3Lでも WIN になるように
  const beerMl = (g) => Math.round(g / (0.05 * 0.8)); // 純アルコール g → ビール(5%)に直した量 ml

  const KINDS = [
    { name: 'ビール', abv: 5, ml: 350 },
    { name: 'クラフトビール', abv: 6, ml: 350 },
    { name: 'ハイボール', abv: 7, ml: 250 },
    { name: 'サワー', abv: 5, ml: 250 },
    { name: '日本酒', abv: 15, ml: 180 },
    { name: 'ワイン', abv: 12, ml: 125 },
    { name: '果実酒', abv: 12, ml: 90 },
    { name: '焼酎', abv: 25, ml: 90 },
    { name: 'ウイスキー', abv: 40, ml: 30 },
    { name: 'ブランデー', abv: 40, ml: 30 },
    { name: 'テキーラ', abv: 40, ml: 30 },
    { name: 'ノンアル', abv: 0, ml: 350 },
    { name: 'その他', abv: 5, ml: 200 },
  ];
  // お酒の種類ごとの量の選択肢（どれにも合わないときは「量を入力する」）
  // ハイボール・サワーはお店では氷が入るので、ジョッキは氷を除いた中身の量
  const ICED = [
    { label: '小ジョッキ', ml: 180 },
    { label: '中ジョッキ', ml: 250 },
    { label: '大ジョッキ', ml: 400 },
    { label: 'メガジョッキ', ml: 550 },
    { label: 'ウルトラメガジョッキ', ml: 700 },
    { label: '缶', ml: 350 },
    { label: 'ロング缶', ml: 500 },
  ];
  const SIZES_BY_KIND = {
    'ビール': [
      { label: '小ジョッキ', ml: 250 },
      { label: '小瓶', ml: 330 },
      { label: '中ジョッキ・缶', ml: 350 },
      { label: '中瓶・ロング缶', ml: 500 },
      { label: 'パイント', ml: 568 },
      { label: '大ジョッキ', ml: 600 },
      { label: '大瓶', ml: 633 },
      { label: 'メガジョッキ', ml: 800 },
      { label: 'ウルトラメガジョッキ', ml: 1000 },
    ],
    'クラフトビール': [
      { label: 'テイスター', ml: 150 },
      { label: 'ハーフパイント', ml: 284 },
      { label: '缶・ボトル', ml: 350 },
      { label: 'パイント', ml: 568 },
    ],
    'ハイボール': ICED,
    // ジーマ・スミノフのような瓶のお酒もサワーに入れる（瓶の中身そのままの量）
    'サワー': ICED.concat([{ label: '瓶', ml: 275 }]),
    '日本酒': [
      { label: 'おちょこ', ml: 45 },
      { label: 'グラス', ml: 120 },
      { label: '1合', ml: 180 },
      { label: '2合', ml: 360 },
      { label: '4合瓶', ml: 720 },
    ],
    'ワイン': [
      { label: 'グラス', ml: 125 },
      { label: 'ハーフボトル', ml: 375 },
      { label: 'デキャンタ', ml: 500 },
      { label: 'フルボトル', ml: 750 },
    ],
    '果実酒': [ // 梅酒など。果実酒そのものの量（ソーダや水は含めない）
      { label: 'ソーダ割り・水割り1杯', ml: 45 },
      { label: 'ストレート', ml: 60 },
      { label: 'ロック1杯', ml: 90 },
      { label: '1合', ml: 180 },
      { label: '4合瓶', ml: 720 },
    ],
    '焼酎': [ // 焼酎そのものの量（割り材は含めない）
      { label: 'ショット', ml: 30 },
      { label: 'ロック・水割り1杯', ml: 90 },
      { label: '1合', ml: 180 },
    ],
    'ウイスキー': [
      { label: 'シングル', ml: 30 },
      { label: 'ダブル', ml: 60 },
    ],
    'ブランデー': [
      { label: 'シングル', ml: 30 },
      { label: 'ダブル', ml: 60 },
    ],
    'テキーラ': [ // カクテルはテキーラそのものの量
      { label: 'ショット', ml: 30 },
      { label: 'カクテル1杯', ml: 45 },
      { label: 'ダブル', ml: 60 },
    ],
    'ノンアル': [
      { label: 'グラス', ml: 250 },
      { label: '中ジョッキ・缶', ml: 350 },
      { label: '中瓶・ロング缶', ml: 500 },
    ],
    'その他': [
      { label: 'ショット', ml: 30 },
      { label: 'グラス', ml: 200 },
      { label: '缶', ml: 350 },
      { label: 'ロング缶', ml: 500 },
    ],
  };
  const sizesFor = (kind) => SIZES_BY_KIND[kind] || SIZES_BY_KIND['その他'];
  const TIERS = ['S', 'A', 'B', 'C', 'D'];
  // 好み（score_fav）は入れたお店だけ平均に入れる
  const hasFav = (s) => s.score_fav != null && s.score_fav !== '' && !Number.isNaN(Number(s.score_fav));
  const shopAvg = (s) => (hasFav(s)
    ? (s.score_taste + s.score_vibe + s.score_value + Number(s.score_fav)) / 4
    : (s.score_taste + s.score_vibe + s.score_value) / 3);
  const scoreText = (s) => `味 ${s.score_taste}・雰囲気 ${s.score_vibe}・コスパ ${s.score_value}${hasFav(s) ? `・好み ${Number(s.score_fav)}` : ''}`;
  const tierOf = (a) => (a >= 4.5 ? 'S' : a >= 3.8 ? 'A' : a >= 3 ? 'B' : a >= 2 ? 'C' : 'D');

  const now0 = new Date();
  const S = {
    user: null,
    drinks: [],
    shops: [], wishes: [], cWishes: null, editWish: null, comm: null, wins: null, commAt: 0, winCmts: new Map(), ready: {}, ann: [], favKinds: [],
    conditions: new Map(), // 飲んだ日 → 翌日の二日酔い（0〜3）
    hkSent: {}, // 飲んだ日 → ヘルスケアに送った量 { sent: g, last: 最後に送った g }
    hkRemote: false, // 送った量を Supabase に保存できるか
    body: [], // 体の記録（日付順）
    recovery: false, // パスワード再設定のリンクから開いたとき
    tab: 'cal',
    calY: now0.getFullYear(), calM: now0.getMonth(),
    sel: dayKeyOf(now0),
    statMode: 'month', statY: now0.getFullYear(), statM: now0.getMonth(),
    authMode: 'login',
    editDrink: null, form: { shops: [] },
    editShop: null, scores: { taste: 3, vibe: 3, value: 3 },
    reviews: [], profile: null, publicTiers: [],
    mfaFactor: null, mfaEnroll: null,
  };
  // URL に ?tier=... があれば、公開ティア表だけを表示する
  const PUBLIC_TOKEN = new URLSearchParams(location.search).get('tier');
  if (/[?&]openExternalBrowser=/.test(location.search)) {
    const q = new URLSearchParams(location.search);
    q.delete('openExternalBrowser');
    history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : ''));
  }

  // ---------- メッセージ ----------
  // Supabase 側の準備（SQL の実行など）の話は管理者にだけ出す。ほかの人には「準備中」とだけ伝える
  function msg(e) {
    const t = msgFor(e);
    if (!S.isAdmin && /SQL|Supabase|schema\.sql/.test(t)) return 'いまは準備中で使えません';
    return t;
  }
  // テーブルや列・関数がまだない（SQL 未実行）ときのエラーか
  const isMissing = (e) => /Could not find|does not exist|schema cache|PGRST20\d|42P01|42703|42883/i
    .test([(e && e.code) || '', (e && e.message) || String(e)].join(' '));
  // その機能を画面に出してよいか（準備ができていないものは、管理者にだけ出す）
  const can = (k) => S.isAdmin || S.ready[k] !== false;
  // SQL の準備ができていないとき。SQL の話は管理者にだけ出す
  const SQL_HINT = 'Supabase で schema.sql の全文を実行すると使えます';
  const needSql = () => (S.isAdmin ? SQL_HINT : 'いまは使えないので、少しあとでお試しください');
  function msgFor(e) {
    const m = [(e && e.code) || '', (e && e.name) || '', (e && e.message) || String(e)].join(' ');
    if (/NotAllowedError|AbortError|cancel/i.test(m)) return 'パスキーの操作が取り消されたか、時間切れになりました';
    if (/passkey_disabled/i.test(m)) return 'Supabase でパスキーがまだ有効になっていません';
    if (/does not support WebAuthn/i.test(m)) return 'このブラウザではパスキーを使えません';
    if (/webauthn_credential_exists|InvalidStateError/i.test(m)) return 'この端末のパスキーはもう登録されています';
    if (/webauthn_credential_not_found/i.test(m)) return 'このパスキーは登録されていないので、パスワードでログインしてから「設定」で登録してください';
    if (/webauthn_challenge_(expired|not_found)/i.test(m)) return '時間切れになったので、もう一度お試しください';
    if (/webauthn_verification_failed|SecurityError|RP ID|relying party/i.test(m)) return 'パスキーを確かめられませんでした（Supabase のパスキー設定の URL を確認してください）';
    if (/too_many_passkeys/i.test(m)) return '登録できるパスキーの数を超えているので、使っていないものを削除してください';
    if (/invalid input syntax for type integer|win_comments|wish_shops|score_fav|win_public|body_logs|Could not find the function|does not exist|Could not find the table|schema cache/i.test(m)) return needSql();
    if (/Invalid login credentials/i.test(m)) return 'メールアドレスかパスワードが違います';
    if (/user_banned|User is banned/i.test(m)) return 'このアカウントは利用できません';
    if (/target_admin/.test(m)) return '管理者は選べないので、先に SQL Editor で管理者から外してください';
    if (/target_self/.test(m)) return '自分は選べません';
    if (/already registered|already been registered|already exists/i.test(m)) return 'このメールアドレスは登録済みなので、ログインしてください';
    if (/at least 6|Password should/i.test(m)) return 'パスワードは6文字以上にしてください';
    if (/valid email|invalid format|validate email|Email address .* is invalid/i.test(m)) return 'メールアドレスの形式を確認してください';
    if (/Email not confirmed/i.test(m)) return 'メールアドレスの確認が済んでいません';
    if (/rate limit|too many/i.test(m)) return 'しばらく待ってからお試しください';
    if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return '通信できなかったので、電波がつながってからもう一度お試しください';
    if (/should be different|same as the old/i.test(m)) return '今と同じパスワードです';
    if (/mfa_required/i.test(m)) return '確認コードを入れてログインし直してから操作してください';
    if (/Invalid TOTP|invalid code|code.*(expired|invalid)|mfa_verification_failed/i.test(m)) return '確認コードが違うか時間切れなので、新しいコードを入れてください';
    if (/AAL2 required|aal2/i.test(m)) return 'いったんログアウトして、確認コードを入れてログインし直してから操作してください';
    if (/enroll.*(not enabled|disabled)|MFA.*(not enabled|disabled)/i.test(m)) return 'Supabase で二段階認証（TOTP）が有効になっていません';
    if (/row-level security|permission denied/i.test(m)) return '保存する権限がないので、ログインし直してください';
    return 'エラー：' + m;
  }
  let toastTimer;
  function toast(text) {
    const t = $('#toast');
    t.textContent = text;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
  }

  // ---------- ログイン ----------
  $$('[data-auth]').forEach((b) => b.addEventListener('click', () => {
    S.authMode = b.dataset.auth;
    $$('[data-auth]').forEach((x) => x.classList.toggle('on', x === b));
    $('#authSubmit').textContent = S.authMode === 'login' ? 'ログイン' : '登録してはじめる';
    $('#passkeyLoginBox').hidden = !PASSKEY_OK || S.authMode !== 'login';
    $('#forgotBtn').hidden = S.authMode !== 'login';
    $('#authPw').autocomplete = S.authMode === 'login' ? 'current-password' : 'new-password';
    $('#authMsg').textContent = '';
  }));

  $('#authForm').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const email = $('#authEmail').value.trim();
    const password = $('#authPw').value;
    const btn = $('#authSubmit');
    const m = $('#authMsg');
    m.className = 'msg'; m.textContent = '';
    btn.disabled = true;
    try {
      if (S.authMode === 'signup') {
        const { data, error } = await sb.auth.signUp({ email, password });
        if (error) throw error;
        if (!data.session) {
          // 「Confirm email」がオンのままだった場合
          if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
            throw new Error('User already registered');
          }
          m.className = 'msg ok';
          m.textContent = '確認メールを送ったので、メール内のリンクを開いてからログインしてください';
        }
      } else {
        const { error } = await sb.auth.signInWithPassword({ email, password });
        if (error) throw error;
      }
    } catch (e) {
      m.textContent = msg(e);
    } finally {
      btn.disabled = false;
    }
  });

  $('#forgotBtn').addEventListener('click', async () => {
    const m = $('#authMsg');
    const email = $('#authEmail').value.trim();
    m.className = 'msg';
    if (!email) { m.textContent = 'メールアドレスを入れてから押してください'; $('#authEmail').focus(); return; }
    $('#forgotBtn').disabled = true;
    try {
      const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: APP_URL });
      if (error) throw error;
      m.className = 'msg ok';
      m.textContent = '再設定のメールを送ったので、メールのリンクから開いてください';
    } catch (e) {
      m.textContent = msg(e);
    } finally {
      $('#forgotBtn').disabled = false;
    }
  });

  // メールのリンクから開いたとき：新しいパスワードを決める
  async function verifyAnyFactor(code) {
    const { data, error } = await sb.auth.mfa.listFactors();
    if (error) throw error;
    const all = (data.all || data.totp || []).filter((f) => (f.factor_type === 'totp' || !f.factor_type) && f.status === 'verified');
    if (!all.length) throw new Error('二段階認証の設定が見つかりません');
    // 予備の認証アプリも登録できるので、どれか1つで合えば通す
    let last = null;
    for (const f of all) {
      const res = await sb.auth.mfa.challengeAndVerify({ factorId: f.id, code });
      if (!res.error) return;
      last = res.error;
    }
    throw last;
  }
  $('#resetForm').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const m = $('#resetMsg');
    const btn = $('#resetSubmit');
    m.className = 'msg'; m.textContent = '';
    const pw = $('#resetPw').value;
    if (pw.length < 6) { m.textContent = 'パスワードは6文字以上にしてください'; return; }
    btn.disabled = true;
    try {
      if (!$('#resetCodeBox').hidden) {
        const code = $('#resetCode').value.trim();
        if (!/^\d{6}$/.test(code)) { m.textContent = '6桁のコードを入れてください'; return; }
        await verifyAnyFactor(code);
      }
      const { data, error } = await sb.auth.updateUser({ password: pw });
      if (error) throw error;
      S.recovery = false;
      $('#resetPw').value = ''; $('#resetCode').value = '';
      toast('パスワードを変更しました');
      setUser(data.user);
    } catch (e) {
      m.textContent = msg(e);
    } finally {
      btn.disabled = false;
    }
  });

  $('#logoutBtn').addEventListener('click', async () => {
    const n = outbox().length;
    if (!confirm(n ? `まだ送っていない記録が ${n}件あります\nこの端末に残しておき、次にログインしたときに送ります\n\nログアウトしますか？` : 'ログアウトしますか？')) return;
    try { localStorage.removeItem(cacheKey()); } catch (_) { /* なくてもよい */ }
    await sb.auth.signOut();
  });

  sb.auth.onAuthStateChange((event, session) => {
    if (PUBLIC_TOKEN) return;
    if (event === 'PASSWORD_RECOVERY') S.recovery = true;
    // コールバック内で直接 Supabase を呼ぶと固まることがあるため、少し後で処理する
    setTimeout(() => setUser(session ? session.user : null), 0);
  });

  function showView(id) {
    ['#authView', '#mfaView', '#mainView', '#publicView', '#resetView'].forEach((v) => { $(v).hidden = v !== id; });
  }

  async function setUser(user) {
    if (!user) {
      S.user = null;
      S.drinks = []; S.shops = []; S.reviews = []; S.profile = null; S.publicTiers = []; S.isAdmin = false; S.conditions = new Map(); S.condInfo = new Map(); S.freePlans = []; S.tagDay = null; S.hkSent = {}; S.hkRemote = false; S.body = []; S.google = null; S.wishes = []; S.cWishes = null; S.comm = null; S.wins = null; S.commAt = 0; S.winCmts = new Map(); S.ready = {}; S.ann = []; S.favKinds = []; S.pushRows = []; S.commWeek = null; S.commEnd = null; S.commSel = null; S.offlineView = false; S.loaded = false;
      $('#outboxBar').hidden = true;
      $('#authPw').value = '';
      closeSheets();
      showView('#authView');
      return;
    }
    // 二段階認証を設定している人は、確認コードを入れるまでメイン画面に進めない
    let needCode = false;
    try {
      const { data } = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
      needCode = !!data && data.nextLevel === 'aal2' && data.currentLevel !== 'aal2';
    } catch (_) { /* 確認できないときは通常どおり */ }
    if (S.recovery) {
      closeSheets();
      showView('#resetView');
      $('#resetCodeBox').hidden = !needCode;
      $('#resetMsg').textContent = '';
      return;
    }
    if (needCode) {
      S.user = null;
      closeSheets();
      showView('#mfaView');
      $('#mfaMsg').textContent = '';
      $('#mfaCode').value = '';
      setTimeout(() => $('#mfaCode').focus(), 50);
      return;
    }
    if (await isSuspended()) { blockSuspended(); return; }
    const prev = S.user ? S.user.id : null;
    S.user = user;
    themeFromAccount(user);
    S.favKinds = Array.isArray(user.user_metadata && user.user_metadata.fav_kinds) ? user.user_metadata.fav_kinds : [];
    showView('#mainView');
    if (prev !== user.id) {
      evOff = false;
      renderAll();
      loadData();
      track('open');
      try {
        const le = localStorage.getItem('pintfit.lastError');
        if (le) { track('error', le); localStorage.removeItem('pintfit.lastError'); }
      } catch (_) { /* なくてもよい */ }
    }
  }

  // ---------- スマホへの通知 ----------
  // 宛先は Supabase に置き、送るのは Edge Function「notify」
  const pushSupported = () => /^https?:$/.test(location.protocol) && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  let pushKey = '', pushFn = null, pushSub = undefined, pushBusy = false;
  function unb64u(s) {
    const t = s.replace(/-/g, '+').replace(/_/g, '/');
    const bin = atob(t + '='.repeat((4 - (t.length % 4)) % 4));
    return Uint8Array.from(bin, (c) => c.charCodeAt(0));
  }
  async function swReg() {
    const r = await navigator.serviceWorker.getRegistration();
    return r || navigator.serviceWorker.register('./sw.js');
  }
  async function callNotify(body) {
    const { data, error } = await sb.functions.invoke('notify', { body });
    if (error) {
      let detail = '';
      try { detail = error.context && typeof error.context.json === 'function' ? (await error.context.json()).error || '' : ''; } catch (_) { /* なくてもよい */ }
      const e = new Error(detail || error.message || 'notify');
      e.fnMissing = !detail && navigator.onLine;
      throw e;
    }
    return data || {};
  }
  // 関数が用意されているか（1回だけ確かめる）
  async function pushReady() {
    if (pushFn !== null) return pushFn;
    try { pushKey = (await callNotify({ type: 'key' })).key || ''; pushFn = !!pushKey; } catch (e) { pushFn = e.fnMissing ? false : null; }
    return pushFn;
  }
  // ほかの人への通知のきっかけ（送れなくても、何もしない）
  function notify(type, ref) {
    if (!S.user || !S.ready.push || pushFn === false) return;
    callNotify({ type, ref: String(ref) }).catch(() => {});
  }
  // 自分が勝ったら、勝った人の通知を出す（1日1回）
  function notifyWinIfAny() {
    if (!S.user || !S.ready.push) return;
    const k = `pintfit.winPushed.${S.user.id}`;
    let done = [];
    try { done = JSON.parse(localStorage.getItem(k) || '[]'); } catch (_) { done = []; }
    const map = byDayMap(S.drinks.filter((x) => !x._pending));
    [todayKey(), addDays(todayKey(), -1)].forEach((day) => {
      const v = map.get(day);
      if (!v || !reachedLine(v.g) || done.includes(day)) return;
      done = done.concat(day).slice(-10);
      try { localStorage.setItem(k, JSON.stringify(done)); } catch (_) { /* なくてもよい */ }
      notify('win', day);
    });
  }
  const myPushRow = () => (pushSub ? (S.pushRows || []).find((r) => r.endpoint === pushSub.endpoint) : null);
  async function renderPush() {
    const sec = $('#pushSec'), box = $('#pushBox'), quick = $('#pushQuick');
    // 一覧には、オン・オフか、詳しく見る行だけを出す
    const show = (on) => { sec.hidden = !on; $('#pushGroup').hidden = !on; };
    const note = (html, label) => {
      box.innerHTML = html;
      quick.innerHTML = `<button type="button" class="set-row" data-set-page="push"><span>この端末で受け取る</span><small>${label}</small><i aria-hidden="true">›</i></button>`;
    };
    if (!S.ready.push) {
      show(S.isAdmin);
      note('<p class="hint">Supabase で schema.sql の全文を実行すると使えます</p>', '準備中');
      return;
    }
    show(true);
    if (!pushSupported()) {
      if (DEVICE === 'ios' && !isStandalone()) note('<p class="hint">ホーム画面に追加して開くと、通知を受け取れます</p><button type="button" class="btn wide" data-push-a2hs>ホーム画面に追加する方法</button>', 'ホーム画面から');
      else note('<p class="hint">このブラウザでは通知を受け取れません</p>', '使えません');
      return;
    }
    if (pushSub === undefined) {
      note('<p class="hint">確かめています…</p>', '…');
      try { pushSub = await (await swReg()).pushManager.getSubscription(); } catch (_) { pushSub = null; }
    }
    const ready = await pushReady();
    if (ready === false) {
      show(S.isAdmin);
      note('<p class="hint">Supabase で Edge Function「notify」を作ると使えます</p>', '準備中');
      return;
    }
    const row = myPushRow();
    if (Notification.permission === 'denied') {
      note('<p class="hint">通知が許可されていないので、端末の設定で Pintfit の通知をオンにしてください</p>', '許可されていません');
      return;
    }
    if (!row || Notification.permission !== 'granted') {
      box.innerHTML = '<button type="button" class="btn primary wide" data-push-on>この端末で通知を受け取る</button>';
      quick.innerHTML = '<label class="switch set-switch"><input type="checkbox" data-push-on><span>この端末で受け取る</span></label>';
      return;
    }
    quick.innerHTML = '<label class="switch set-switch"><input type="checkbox" data-push-off checked><span>この端末で受け取る</span></label>'
      + '<button type="button" class="set-row" data-set-page="push"><span>受け取る内容と時間</span><i aria-hidden="true">›</i></button>';
    const sw = (id, on, label) => `<label class="switch"><input type="checkbox" data-push-pref="${id}"${on ? ' checked' : ''}><span>${label}</span></label>`;
    const hh = (t) => String(t || '').slice(0, 5);
    const timeSel = (id, cur, hours, on) => `<select class="push-at" data-push-at="${id}"${on ? '' : ' disabled'} aria-label="時刻">`
      + hours.map((h) => { const v = `${String(h).padStart(2, '0')}:00`; return `<option value="${v}"${hh(cur) === v ? ' selected' : ''}>${h}時</option>`; }).join('') + '</select>';
    const timed = (id, on, label, cur, hours) => `<div class="push-row"><label class="switch"><input type="checkbox" data-push-sched="${id}"${on ? ' checked' : ''}><span>${label}</span></label>${hours ? timeSel(id, cur, hours, on) : ''}</div>`;
    box.innerHTML = sw('like', row.like_on, '自分の WIN に ❤️ が届いたとき')
      + sw('win', row.win_on, 'だれかが自分との戦いに勝ったとき')
      + sw('ann', row.ann_on, 'お知らせが出たとき')
      + ('morning_on' in row ? '<h5 class="push-h">決まった時間に</h5>'
        + timed('morning', row.morning_on, '飲んだ翌朝、体調をきく', row.morning_at, [6, 7, 8, 9, 10, 11, 12])
        + timed('night', row.night_on, '記録がない日の夜に知らせる', row.night_at, [20, 21, 22, 23, 0, 1])
        + timed('month', row.month_on, '月のはじめに、先月のふりかえり')
        : '')
      + ('water_on' in row ? '<h5 class="push-h">飲んでいる間</h5>'
        + `<div class="push-row"><label class="switch"><input type="checkbox" data-push-water${row.water_on ? ' checked' : ''}><span>水を飲むようにすすめる</span></label>`
        + `<select class="push-at" data-push-water-min${row.water_on ? '' : ' disabled'} aria-label="間隔">`
        + [30, 45, 60, 90].map((m) => `<option value="${m}"${Number(row.water_min) === m ? ' selected' : ''}>${m}分</option>`).join('') + '</select></div>'
        + '<p class="hint push-note">その日の最初の1杯から選んだ間隔で届き、最後の記録から2時間たつと止まります</p>'
        : '')
      + '<div class="row2"><button type="button" class="btn" data-push-test>試しに送る</button><button type="button" class="btn" data-push-off>通知を止める</button></div>';
  }
  async function reloadPushRows() {
    try { S.pushRows = await fetchAll('push_subs', 'created_at'); } catch (_) { /* そのまま */ }
  }
  async function onPushClick(ev) {
    const t = ev.target;
    if (t.closest('[data-push-a2hs]')) { openA2hs(); return; }
    const on = t.closest('[data-push-on]'), off = t.closest('[data-push-off]'), test = t.closest('[data-push-test]');
    if (!(on || off || test) || pushBusy) return;
    pushBusy = true;
    const btn = on || off || test;
    btn.disabled = true;
    try {
      if (on) {
        // 許可を聞くのは、押してすぐでないと iPhone では出ない
        const perm = await Notification.requestPermission();
        if (perm !== 'granted') { await renderPush(); return; }
        if (!pushKey) { pushFn = null; await pushReady(); }
        if (!pushKey) throw new Error('通知の準備ができていないので、少しあとでお試しください');
        const reg = await swReg();
        let sub = await reg.pushManager.getSubscription();
        const cur = sub && sub.options && sub.options.applicationServerKey;
        if (sub && cur && b64(cur) !== b64(unb64u(pushKey))) { await sub.unsubscribe(); sub = null; }
        if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: unb64u(pushKey) });
        const j = sub.toJSON();
        const { error } = await sb.rpc('push_subscribe', { p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth, p_device: DEVICE });
        if (error) throw error;
        pushSub = sub;
        await reloadPushRows();
        track('push_on');
        toast('この端末で通知を受け取ります');
      } else if (off) {
        const ep = pushSub && pushSub.endpoint;
        try { if (pushSub) await pushSub.unsubscribe(); } catch (_) { /* 止められなくても、宛先は消す */ }
        if (ep) await sb.rpc('push_unsubscribe', { p_endpoint: ep });
        pushSub = null;
        await reloadPushRows();
        toast('この端末の通知を止めました');
      } else if (test) {
        const r = await callNotify({ type: 'test' });
        toast(r.sent ? '送りました（少しすると届きます）' : r.targets ? '送れなかったので、いったん止めて、もう一度受け取る設定にしてください' : '少し時間をあけて、もう一度お試しください');
      }
    } catch (e) {
      toast(e && e.fnMissing ? '通知の準備ができていません' : msg(e));
    } finally {
      pushBusy = false;
      btn.disabled = false;
      renderPush();
    }
  }
  $('#pushBox').addEventListener('click', onPushClick);
  $('#pushQuick').addEventListener('click', onPushClick);
  const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf instanceof ArrayBuffer ? buf : buf.buffer)));
  $('#pushBox').addEventListener('change', async (ev) => {
    const c = ev.target.closest('[data-push-pref]');
    if (!c) return;
    const val = (id) => $(`[data-push-pref="${id}"]`).checked;
    const { error } = await sb.rpc('push_set_prefs', { p_like: val('like'), p_win: val('win'), p_ann: val('ann') });
    if (error) { c.checked = !c.checked; toast(msg(error)); return; }
    (S.pushRows || []).forEach((r) => { r.like_on = val('like'); r.win_on = val('win'); r.ann_on = val('ann'); });
  });
  $('#pushBox').addEventListener('change', async (ev) => {
    if (ev.target.closest('[data-push-water], [data-push-water-min]')) {
      const on = $('[data-push-water]').checked, min = Number($('[data-push-water-min]').value);
      $('[data-push-water-min]').disabled = !on;
      const { error } = await sb.rpc('push_set_water', { p_on: on, p_min: min });
      if (error) { toast(msg(error)); await reloadPushRows(); renderPush(); return; }
      (S.pushRows || []).forEach((r) => Object.assign(r, { water_on: on, water_min: min }));
      return;
    }
    const c = ev.target.closest('[data-push-sched], [data-push-at]');
    if (!c) return;
    const on = (id) => $(`[data-push-sched="${id}"]`).checked;
    const at = (id) => $(`[data-push-at="${id}"]`).value;
    $$('[data-push-at]').forEach((s) => { s.disabled = !on(s.dataset.pushAt); });
    const args = { p_morning: on('morning'), p_morning_at: at('morning'), p_night: on('night'), p_night_at: at('night'), p_month: on('month') };
    const { error } = await sb.rpc('push_set_schedule', args);
    if (error) { toast(msg(error)); await reloadPushRows(); renderPush(); return; }
    (S.pushRows || []).forEach((r) => Object.assign(r, { morning_on: args.p_morning, morning_at: args.p_morning_at, night_on: args.p_night, night_at: args.p_night_at, month_on: args.p_month }));
  });
  // 通知を押して開いたとき
  const COMM_OPEN = ['win', 'news'];
  const parseOpen = (u) => {
    const q = new URL(u, location.href).searchParams;
    return q.get('open') ? { kind: q.get('open'), day: q.get('day') || '', m: q.get('m') || '', lv: q.get('lv') || '' } : null;
  };
  let pendingOpen = parseOpen(location.href);
  if (pendingOpen) { try { history.replaceState(null, '', location.pathname); } catch (_) { /* なくてもよい */ } }
  // 勝った人・お知らせ（みんなの集計を読んだあと）
  function openPending() {
    if (!pendingOpen || !S.user || !COMM_OPEN.includes(pendingOpen.kind)) return;
    const seg = pendingOpen.kind;
    pendingOpen = null;
    $('#newsBtn').click();
    showNewsSeg(seg);
  }
  // 翌朝の体調・夜・ふりかえり（自分の記録を読んだあと）
  function openPendingData() {
    if (!pendingOpen || !S.user || !S.loaded || COMM_OPEN.includes(pendingOpen.kind)) return;
    const o = pendingOpen;
    pendingOpen = null;
    closeSheets();
    if (o.kind === 'cond' && /^\d{4}-\d{2}-\d{2}$/.test(o.day) && /^[0-3]$/.test(o.lv)) {
      // 通知の「なし」ボタンから：そのまま記録する
      $('[data-tab="cal"]').click();
      saveCond(o.day, Number(o.lv));
    } else if (o.kind === 'cond') {
      $('[data-tab="health"]').click();
      setTimeout(() => { const el = $('#tab-health .cond-chips'); if (el) el.scrollIntoView({ block: 'center' }); }, 80);
    } else if (o.kind === 'voice') {
      restoreVoiceForm();
    } else if (o.kind === 'review' && /^\d{4}-\d{2}$/.test(o.m)) {
      const [y, m1] = o.m.split('-').map(Number);
      const m = m1 - 1; // アプリの中では 1月 = 0
      try { localStorage.setItem(reviewKey(), `${y}-${m}`); } catch (_) { /* なくてもよい */ }
      S.statMode = 'month'; S.statY = y; S.statM = m;
      $$('[data-stat]').forEach((x) => x.classList.toggle('on', x.dataset.stat === 'month'));
      $('[data-tab="stats"]').click();
      setTimeout(() => { const el = $('.review'); if (el) window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 76); }, 80);
    } else {
      $('[data-tab="cal"]').click();
    }
  }
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('message', (ev) => {
      if (!ev.data || ev.data.type !== 'open') return;
      pendingOpen = parseOpen(ev.data.url) || { kind: 'cal' };
      if (COMM_OPEN.includes(pendingOpen.kind)) { S.commAt = 0; loadCommunity(false); } else openPendingData();
    });
  }



  // ---------- 話して入力（「生中2杯とハイボール1杯、しみずで」を記録の画面に入れる） ----------
  // 保存はしない。入った内容を見て「記録する」を押してもらう
  const VOICE_KINDS = [
    ['クラフトビール', ['クラフトビール', 'クラフト', 'IPA']],
    ['ノンアル', ['ノンアルコール', 'ノンアル']],
    ['ハイボール', ['ハイボール', 'ハイボ', '角ハイ']],
    ['サワー', ['レモンサワー', 'チューハイ', '酎ハイ', 'サワー', 'ホッピー', 'ジーマ', 'スミノフ']],
    ['果実酒', ['果実酒', '梅酒', 'あんず酒', '杏酒', 'ゆず酒', '柚子酒']],
    ['日本酒', ['日本酒', '冷酒', '熱燗', 'ぬる燗', '地酒', '純米', '吟醸']],
    ['ワイン', ['赤ワイン', '白ワイン', 'ワイン', 'スパークリング', 'シャンパン']],
    ['焼酎', ['芋焼酎', '麦焼酎', '焼酎', '泡盛']],
    ['ウイスキー', ['ウイスキー', 'ウィスキー', 'バーボン', 'スコッチ']],
    ['ブランデー', ['ブランデー', 'コニャック']],
    ['テキーラ', ['テキーラ']],
    ['ビール', ['生ビール', '瓶ビール', '黒ビール', 'ビール', 'ラガー', '小瓶', '中瓶', '大瓶', '生']],
  ];
  const VOICE_SIZE_WORDS = { 'フルボトル': ['ボトル'], 'シングル': ['ワンショット'], 'ショット': ['ショット'], '瓶': ['ジーマ', 'スミノフ'] };
  const COUNT_UNIT = '(?:杯|はい|ばい|ぱい|本|缶|合|つ|個|グラス|ジョッキ|ショット|瓶|びん)';
  function kanjiNum(s) {
    const d = { '〇': 0, '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9 };
    return s.replace(/[一二三四五六七八九十]+(?=[杯合本缶つ個時分半はばぱ])/g, (m) => {
      if (!m.includes('十')) return m.split('').map((c) => d[c]).join('');
      const [a, b] = m.split('十');
      return String((a ? d[a] : 1) * 10 + (b ? d[b] : 0));
    }).replace(/ひとつ/g, '1つ').replace(/ふたつ/g, '2つ').replace(/みっつ/g, '3つ').replace(/よっつ/g, '4つ').replace(/いつつ/g, '5つ');
  }
  function voiceKind(seg) {
    let best = null;
    VOICE_KINDS.forEach(([kind, words]) => words.forEach((w) => {
      const i = seg.indexOf(w);
      if (i >= 0 && (!best || w.length > best.w.length)) best = { kind, w, i };
    }));
    return best;
  }
  function voiceSize(kind, seg) {
    const ml = seg.match(/(\d{2,4})\s*(?:ml|ミリ|cc|ＣＣ)/i);
    if (ml) return { ml: Number(ml[1]), custom: !sizesFor(kind).some((sz) => sz.ml === Number(ml[1])) };
    // 「2合」は 1合×2杯 として読む
    const go = sizesFor(kind).find((sz) => sz.label === '1合');
    if (go && /\d+(?:\.\d+)?\s*合(?!瓶)/.test(seg)) return { ml: go.ml, custom: false };
    let best = null;
    sizesFor(kind).forEach((sz) => {
      const words = sz.label.split('・').concat(VOICE_SIZE_WORDS[sz.label] || []);
      sz.label.split('・').forEach((t) => { if (/ジョッキ$/.test(t)) words.push(t.replace(/ジョッキ$/, '')); });
      words.forEach((w) => {
        if (!w || /^\d合$/.test(w)) return;
        // 「中」「大」など1文字は、生中・中生・中ジョッキのような形のときだけ
        if (w.length === 1 && !new RegExp(`生${w}|${w}生|${w}ジョッキ|^${w}$|${w}(?=\\d|${COUNT_UNIT})`).test(seg)) return;
        if (seg.includes(w) && (!best || w.length > best.w.length)) best = { w, ml: sz.ml };
      });
    });
    return best ? { ml: best.ml, custom: false } : null;
  }
  function voiceCount(seg) {
    const s = seg.replace(/(\d{2,4})\s*(?:ml|ミリ|cc)/ig, '').replace(/\d{1,2}\s*時(?:\s*\d{1,2}\s*分|半)?/g, '');
    let m = s.match(new RegExp(`(\\d+(?:\\.\\d+)?)\\s*${COUNT_UNIT}\\s*(半)?`));
    if (m) return Number(m[1]) + (m[2] ? 0.5 : 0);
    if (/半分|はんぶん/.test(s)) return 0.5;
    m = s.match(/(\d{1,2})\s*$/);
    return m ? Number(m[1]) : null;
  }
  function voiceTime(seg) {
    const m = seg.match(/(\d{1,2})\s*時(?:\s*(\d{1,2})\s*分|(半))?/);
    if (!m) return null;
    let h = Number(m[1]);
    const mi = m[2] ? Number(m[2]) : m[3] ? 30 : 0;
    // 飲むのは夜が多いので、「8時」は20時として読む（朝・午前と言ったときと、0〜4時はそのまま）
    if (h >= 5 && h <= 11 && !/朝|午前/.test(seg)) h += 12;
    if (h > 28 || mi > 59) return null;
    return `${pad(h)}:${pad(mi)}`;
  }
  const NOT_PLACE = /ジョッキ|杯|缶|瓶|グラス|合|ボトル|ショット|ロック|ストレート|割り|ソーダ|\d/;
  function voicePlace(seg, toks) {
    const t = seg.match(/§(\d+)§/);
    if (t) return toks[Number(t[1])];
    // 「しみずで生中」のように前にあるときと、「生中2杯 しみずで」のように最後にあるとき
    const m = seg.match(/^(?:次は|次に)?\s*(.{1,20}?)\s*(?:で|にて)(?:飲んだ|のんだ|飲みました)?/);
    const e = seg.match(/(?:^|\s)([^\s]{1,20}?)\s*(?:で|にて)(?:飲んだ|のんだ|飲みました)?$/);
    const cand = [m && m[1], e && e[1]].map((x) => String(x || '').replace(/^(?:お店の|店の)/, '').trim())
      .find((x) => x && !(x.length === 1 && x !== '家') && !NOT_PLACE.test(x) && !voiceKind(x));
    if (!cand) return null;
    const p = cand;
    return /^(?:家|うち|自宅)$/.test(p) ? '自宅' : p;
  }
  // 聞き間違えやすい言葉と、ひらがなで返ってくる言葉を直す
  const VOICE_FIX = [
    [/なま\s?ちゅう|生\s?ちゅう|生チュー|なま中|生注|生柱/g, '生中'], [/なま\s?だい|生代|生台/g, '生大'], [/なま\s?しょう/g, '生小'],
    [/なま\s?びーる|なまビール/g, '生ビール'], [/びーる/g, 'ビール'], [/じょっき/g, 'ジョッキ'],
    [/はいぼーる|ハイボル(?!ー)|灰ボール|はいボール|ハイぼーる/g, 'ハイボール'],
    [/れもん\s?さわー|レモンさわー|レモン沢/g, 'レモンサワー'], [/さわー/g, 'サワー'], [/ちゅーはい|中杯|チュウハイ/g, 'チューハイ'],
    [/うめしゅ|梅種|梅首/g, '梅酒'], [/にほんしゅ|二本酒/g, '日本酒'], [/あつかん|熱感|厚燗/g, '熱燗'], [/れいしゅ/g, '冷酒'],
    [/しょうちゅう/g, '焼酎'], [/わいん/g, 'ワイン'], [/ういすきー|ウイスキ(?!ー)/g, 'ウイスキー'], [/ほっぴー/g, 'ホッピー'],
    [/てきーら/g, 'テキーラ'], [/のんある/g, 'ノンアル'], [/ろっく/g, 'ロック'], [/みずわり/g, '水割り'],
    // 数のあとの「杯」の聞き間違い（2倍・2敗・2拝 など）
    [/(\d+(?:\.\d+)?)\s?(?:倍|敗|拝|配|盃|背)/g, '$1杯'], [/(\d+)\s?(?:号|ごう)/g, '$1合'],
    [/いっぱい(?!い)/g, '1杯'], [/にはい/g, '2杯'], [/さんばい/g, '3杯'], [/よんはい/g, '4杯'], [/ごはい/g, '5杯'],
    [/いちごう/g, '1合'], [/にごう/g, '2合'], [/さんごう/g, '3合'], [/いっぽん/g, '1本'], [/さんぼん/g, '3本'],
  ];
  function voiceFix(t) { return VOICE_FIX.reduce((x, [re, to]) => x.replace(re, to), t); }
  // 聞き取りの候補がいくつかあるときは、いちばんよく読めたものを使う
  function voiceScore(t) {
    const r = parseVoice(t);
    return r.shops.reduce((n, s) => n + s.lines.length, 0) * 10 - r.left.length * 3 + (r.shops.some((s) => s.place) ? 2 : 0);
  }
  function parseVoice(text) {
    let src = kanjiNum(voiceFix(String(text || '').normalize('NFKC'))).replace(/\s+/g, ' ').trim();
    // 知っているお店の名前は先に印に置きかえる（名前の中の「と」で切らないように）
    const toks = [];
    placeCands.slice().sort((a, b) => b.name.length - a.name.length).forEach((c) => {
      const n = c.name.normalize('NFKC');
      if (n.length >= 2 && src.includes(n)) { src = src.split(n).join(`§${toks.length}§`); toks.push(c.name); }
    });
    const back = (x) => x.replace(/§(\d+)§/g, (_, i) => toks[Number(i)]);
    const segs = src.split(/[、,。.!?！？]|(?:そのあと|それから|あとは|あと)|と(?=\s*[^\s\d])/).map((x) => x.trim()).filter(Boolean);
    const shops = [{ place: '', time: '', lines: [] }];
    const left = [];
    segs.forEach((seg) => {
      let cur = shops[shops.length - 1];
      const place = voicePlace(seg, toks);
      const kind = voiceKind(seg.replace(/§\d+§/g, ''));
      const time = voiceTime(seg);
      if (place && !kind) {
        // 2つ目のお店（前のお店にお酒が入っていたら、はしご酒として次へ）
        if (cur.place && cur.lines.length) { cur = { place: '', time: '', lines: [] }; shops.push(cur); }
        cur.place = place;
        if (time) cur.time = time;
        return;
      }
      if (place && kind) {
        if (cur.place && cur.lines.length && keyOf(cur.place) !== keyOf(place)) { cur = { place: '', time: '', lines: [] }; shops.push(cur); }
        cur.place = place;
      }
      if (time) cur.time = time;
      const cnt = voiceCount(seg);
      if (kind) {
        const base = lineFor(kind.kind);
        const size = voiceSize(kind.kind, seg);
        cur.lines.push({ ...base, ...(size || {}), cups: cnt || 1 });
        return;
      }
      // お酒の名前がないときは、前のお酒の量・杯数の言い足しとして読む
      const prev = cur.lines[cur.lines.length - 1];
      const size = prev ? voiceSize(prev.kind, seg) : null;
      if (prev && (size || cnt)) { if (size) Object.assign(prev, size); if (cnt) prev.cups = cnt; return; }
      if (!time) left.push(back(seg));
    });
    return { shops: shops.filter((s) => s.lines.length || s.place), left };
  }
  function voiceSummary(r) {
    const lineText = (ln) => {
      const sz = sizesFor(ln.kind).find((s) => s.ml === ln.ml);
      return `${ln.kind} ${sz && !ln.custom ? sz.label : fmtMl(ln.ml)}×${ln.cups}`;
    };
    return r.shops.map((s) => [s.place, s.time, s.lines.map(lineText).join('、')].filter(Boolean).join('　')).join(' ／ ');
  }
  function applyVoice(quiet) {
    const text = $('#voiceText').value.trim();
    const hint = $('#voiceHint');
    if (!text) { if (!quiet) hint.textContent = '飲んだものを話すか、書いてください'; return; }
    fillPlaceList();
    const r = parseVoice(text);
    const lines = r.shops.reduce((t, s) => t + s.lines.length, 0);
    if (!lines) { if (!quiet) hint.textContent = 'お酒の名前がわかりませんでした、「ビール2杯」のように話してください'; return; }
    if (quiet && text === lastApplied) return;
    lastApplied = text;
    const first = S.form.shops[0];
    const shops = r.shops.slice(0, MAX_HOPS).map((s, i) => ({
      place: s.place || (i === 0 ? first.place : ''),
      time: s.time || (i === 0 ? first.time : addHour(first.time, i)),
      lines: s.lines.length ? s.lines : [defaultLine()],
    }));
    S.form.shops = shops;
    renderForm();
    hint.innerHTML = `入れました：${esc(voiceSummary(r))}${r.left.length ? `<br>わからなかったところ：${esc(r.left.join('、'))}` : ''}<br>違うところは下で直して「記録する」を押してください`;
    // うまく読めない言い方を足していけるように、聞き取った文字も残す
    track('voice', `${lines}${r.left.length ? '?' : ''}|${voiceOk}|${text}`);
  }

  // iPhone の Safari などで使える音声認識。使えないときは、キーボードのマイクで話してもらう
  // iPhone のホーム画面アプリでは、毎回マイクの許可を聞かれ、聞き取りも安定しないので使わない（キーボードのマイクで話してもらう）

  // iPhone（Safari）も Android（Chrome）も、ブラウザの音声認識を使う。使えないブラウザは、キーボードのマイクで話してもらう
  const VOICE_IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  let micReady = false;
  // 先にマイクの許可だけ取る（許可の確認の最中に聞き始めると、何も入らないことがある）
  async function askMic() {
    try {
      if (navigator.permissions && navigator.permissions.query) {
        const st = await navigator.permissions.query({ name: 'microphone' });
        if (st.state === 'granted') { micReady = true; return true; }
        if (st.state === 'denied') return false;
      }
    } catch (_) { /* 確かめられないブラウザもある */ }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { micReady = true; return true; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((t) => t.stop());
      micReady = true;
      return true;
    } catch (_) { return false; }
  }
  let voiceRec = null;
  // 聞き取りが終わったら、必ずマイクを放す（放さないと、2 回目にマイクを取れない）
  let voiceOk = 0;
  let lastRec = null;
  let lastEndAt = 0;
  function releaseRec(r) {
    if (!r) return;
    r.onresult = null; r.onerror = null; r.onend = null;
    try { r.abort(); } catch (_) { /* もう止まっている */ }
  }
  function restoreVoiceForm() {
    let v = null;
    try { v = JSON.parse(sessionStorage.getItem('pintfit.voiceForm') || 'null'); sessionStorage.removeItem('pintfit.voiceForm'); } catch (_) { v = null; }
    openDrink(null, v && v.date);
    if (v && v.form && Array.isArray(v.form.shops)) {
      S.form = v.form;
      $('#dDate').value = v.date || $('#dDate').value;
      $('#dNote').value = v.note || '';
      $('#voiceText').value = v.text || '';
      renderForm();
    }
    $('#voiceBox').hidden = false;
    $('#voiceMic').hidden = !SR;
    readyMic('マイクを押して話してください');
  }
  function readyMic(text) {
    $('#voiceMic').classList.add('ready');
    $('#voiceHint').textContent = text;
  }
  function newRecognizer() {
    const r = new SR();
    r.lang = 'ja-JP';
    r.interimResults = true;
    r.continuous = false;
    r.maxAlternatives = 5;
    return r;
  }
  function stopVoice() {
    if (recState) recDone(true);
    const r = voiceRec;
    if (!r) return;
    r.byUser = true;
    // iPhone は「止めて最後の文字を返す」を頼むと、次の聞き取りが始まらなくなることがあるので、打ち切る
    try { if (r.endMode === 'abort') r.abort(); else r.stop(); } catch (_) { /* 止まっている */ }
    // 終わりの合図が来なくても、1.5 秒で片づけてマイクを放す
    setTimeout(() => { if (r.finish) r.finish(); }, 1500);
  }
  // ---------- 録音して文字にする（iPhone 用。Groq の無料枠を Edge Function「transcribe」経由で使う） ----------
  // iPhone のブラウザの聞き取りは、開いてから 1 回しか文字を返さないので、録音は自分でして文字起こしに送る
  const useRecorder = () => !!S.voiceServer && !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia) && typeof window.MediaRecorder === 'function' && (VOICE_IOS || !SR);
  let recState = null;
  function refreshVoiceReady() {
    if (!S.user) return Promise.resolve(false);
    // 調べられなくても、ほかの読み込みは止めない
    try {
      return Promise.resolve(sb.rpc('voice_ready')).then((r) => { S.voiceServer = !!(r && !r.error && r.data); return S.voiceServer; }, () => false);
    } catch (_) { return Promise.resolve(false); }
  }
  // 聞き間違いを減らすために、お酒の言い方と自分のお店の名前を先に渡す
  function voicePrompt() {
    fillPlaceList();
    const places = placeCands.slice(0, 15).map((c) => c.name).join('、');
    return `生中2杯とハイボール1杯、しみずで。レモンサワー、チューハイ、日本酒1合、焼酎の水割り、梅酒ロック、ワイン、ウイスキー、ノンアル。${places}`;
  }
  // 何も話していないときに、文字起こしが勝手に作る文
  const VOICE_GHOST = /ご視聴|チャンネル登録|ありがとうございました$|字幕|^\W*$/;
  function recDone(cancel) {
    const r = recState;
    if (!r || r.ending) return;
    r.ending = true;
    r.cancel = !!cancel;
    clearTimeout(r.maxTimer);
    cancelAnimationFrame(r.raf);
    try { if (r.mr.state !== 'inactive') r.mr.stop(); else r.mr.onstop(); } catch (_) { r.mr.onstop(); }
  }
  async function recordListen() {
    const hint = $('#voiceHint');
    const btn = $('#voiceMic');
    if (recState) { recDone(false); return; }
    btn.classList.remove('ready');
    hint.textContent = '準備しています…';
    let stream = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch (_) { track('voice_err', 'rec-mic'); useKeyboardMic('マイクが使えませんでした、'); return; }
    if ($('#voiceBox').hidden || $('#drinkSheet').hidden) { stream.getTracks().forEach((t) => t.stop()); return; }
    const type = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'].find((t) => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t)) || '';
    let mr;
    try { mr = new MediaRecorder(stream, type ? { mimeType: type } : undefined); } catch (_) {
      stream.getTracks().forEach((t) => t.stop()); track('voice_err', 'rec-new'); useKeyboardMic(); return;
    }
    const r = { stream, mr, chunks: [], started: Date.now(), spoke: 0, quietSince: 0, maxTimer: 0, raf: 0, ctx: null };
    recState = r;
    const before = $('#voiceText').value.trim();
    mr.ondataavailable = (e) => { if (e.data && e.data.size) r.chunks.push(e.data); };
    mr.onstop = () => {
      if (r.stopped) return;
      r.stopped = true;
      // マイクをすぐ放す
      stream.getTracks().forEach((t) => t.stop());
      if (r.ctx) r.ctx.close().catch(() => {});
      if (recState === r) recState = null;
      btn.classList.remove('on');
      btn.setAttribute('aria-label', '話す');
      if (r.cancel) return;
      const blob = new Blob(r.chunks, { type: mr.mimeType || type || 'audio/mp4' });
      sendRecording(blob, before);
    };
    // 話し終わって 1.5 秒黙ったら止める（音の大きさで見る。見られない端末は、マイクを押すか 15 秒で止める）
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) {
        r.ctx = new Ctx();
        if (r.ctx.state === 'suspended') r.ctx.resume().catch(() => {});
        const an = r.ctx.createAnalyser();
        an.fftSize = 1024;
        r.ctx.createMediaStreamSource(stream).connect(an);
        const buf = new Uint8Array(an.fftSize);
        const tick = () => {
          if (r.ending) return;
          an.getByteTimeDomainData(buf);
          let peak = 0;
          for (let i = 0; i < buf.length; i++) peak = Math.max(peak, Math.abs(buf[i] - 128));
          const now = Date.now();
          if (peak > 14) { r.spoke = r.spoke || now; r.quietSince = 0; } else if (r.spoke && !r.quietSince) r.quietSince = now;
          if (r.spoke && r.quietSince && now - r.quietSince > 1500 && now - r.spoke > 600) { recDone(false); return; }
          r.raf = requestAnimationFrame(tick);
        };
        r.raf = requestAnimationFrame(tick);
      }
    } catch (_) { r.ctx = null; }
    r.maxTimer = setTimeout(() => recDone(false), 15000);
    mr.start(250);
    btn.classList.add('on');
    btn.setAttribute('aria-label', 'やめる');
    hint.textContent = '聞いています…　話し終わったら、もう一度マイクを押すと入ります';
  }
  async function sendRecording(blob, before) {
    const hint = $('#voiceHint');
    if (blob.size < 1500) { hint.textContent = '聞き取れませんでした、もう一度マイクを押して話してください'; return; }
    hint.textContent = '文字にしています…';
    const fd = new FormData();
    fd.append('audio', blob, /webm/.test(blob.type) ? 'voice.webm' : 'voice.m4a');
    fd.append('prompt', voicePrompt());
    let out = null;
    try {
      const { data: { session } } = await sb.auth.getSession();
      const res = await fetch(`${cfg.url}/functions/v1/transcribe`, {
        method: 'POST', headers: { Authorization: `Bearer ${session ? session.access_token : ''}`, apikey: cfg.key }, body: fd,
      });
      out = await res.json().catch(() => ({ error: `http_${res.status}` }));
    } catch (_) { out = { error: 'net' }; }
    if ($('#drinkSheet').hidden) return;
    if (!out || out.error) {
      const e = out ? out.error : 'none';
      track('voice_err', `rec-${e}`);
      if (e === 'not_ready' || e === 'bad_key') { S.voiceServer = false; hint.textContent = '今は文字にできません、マイクをもう一度押すか、下の欄に書いてください'; return; }
      if (e === 'limit') { useKeyboardMic('今日はたくさん使ったので、'); return; }
      if (e === 'busy') { hint.textContent = '混み合っています、少し待ってもう一度マイクを押してください'; return; }
      if (e === 'net') { hint.textContent = '電波が弱いようです、つながるところでもう一度マイクを押してください'; return; }
      hint.textContent = '文字にできませんでした、もう一度マイクを押してください';
      return;
    }
    const text = String(out.text || '').trim();
    if (!text || VOICE_GHOST.test(text)) { hint.textContent = '聞き取れませんでした、もう一度マイクを押して話してください'; return; }
    $('#voiceText').value = [before, voiceFix(text)].filter(Boolean).join('、');
    voiceOk++;
    applyVoice();
  }
  // iPhone は 2 回目から、マイクは動くのに文字が来ないことがある。止め方と聞き方を変えて試し、うまくいった方法を覚える
  //   abort：すぐ打ち切る（そこまでの文字はアプリが持っている） / cont：区切らずに聞き続けて打ち切る
  //   noint：途中の文字なしで、自然に終わるのを待つ / reuse：前の聞き取りを使い回す / stop：最後の文字を待って止める（前のやり方）
  const SR_WAYS = ['abort', 'cont', 'noint', 'reuse', 'stop'];
  const SR_WAY_KEY = 'pintfit.srWay';
  const srPage = { n: 0, way: '', ok: false, first: null };
  // 2 回目からは、マイクの音が聞き取りに届かず無音になる。聞き始める前に無音を一瞬鳴らして、iPhone の音の仕組みを起こし直す
  let kickCtx = null;
  function kickAudio() {
    try {
      const C = window.AudioContext || window.webkitAudioContext;
      if (!C) return 'n';
      if (!kickCtx || kickCtx.state === 'closed') kickCtx = new C();
      if (kickCtx.state !== 'running') kickCtx.resume().catch(() => {});
      const buf = kickCtx.createBuffer(1, Math.round(kickCtx.sampleRate * 0.05), kickCtx.sampleRate);
      const src = kickCtx.createBufferSource();
      src.buffer = buf;
      src.connect(kickCtx.destination);
      src.start(0);
      return kickCtx.state === 'running' ? 'r' : 's';
    } catch (_) { return 'e'; }
  }
  function pickWay() {
    if (!VOICE_IOS) return 'stop';
    let saved = '';
    try { saved = localStorage.getItem(SR_WAY_KEY) || ''; } catch (_) { saved = ''; }
    if (!srPage.n) return SR_WAYS.includes(saved) ? saved : 'abort';
    if (srPage.ok) return srPage.way;
    return SR_WAYS[(SR_WAYS.indexOf(srPage.way) + 1) % SR_WAYS.length];
  }
  function voiceListen(attempt, auto) {
    const hint = $('#voiceHint');
    const btn = $('#voiceMic');
    const tries = Number(attempt) || 0;
    if (voiceRec) { stopVoice(); return; }
    if (useRecorder()) { recordListen(); return; }
    if (!SR) { useKeyboardMic(); return; }
    btn.classList.remove('ready');
    const way = pickWay();
    // 前の聞き取りが少しでも残っていたら放してから、少し間をあけて始める（使い回すときは放さない）
    if (way !== 'reuse') { releaseRec(lastRec); lastRec = null; }
    const wait = Math.max(0, 400 - (Date.now() - lastEndAt));
    if (wait && !attempt) {
      hint.textContent = '準備しています…';
      setTimeout(() => { if (!voiceRec && !$('#voiceBox').hidden) voiceListen(0.5, auto); }, wait);
      return;
    }
    let rec = null;
    try {
      // 使い回すのは、その画面で最初に聞き取れたもの
      rec = way === 'reuse' && srPage.first ? srPage.first : newRecognizer();
      rec.continuous = way === 'cont';
      rec.interimResults = way !== 'noint';
    } catch (_) { rec = null; }
    if (!rec) { useKeyboardMic(); return; }
    if (!srPage.first) srPage.first = rec;
    srPage.n++;
    srPage.way = way;
    const n = srPage.n;
    rec.endMode = /abort|cont|reuse/.test(way) ? 'abort' : 'stop';
    lastRec = rec;
    voiceRec = rec;
    rec.byUser = false;
    fillPlaceList();
    const before = $('#voiceText').value.trim();
    let finalText = '', lastText = '', timer = 0, errName = '', done = false;
    // どこまで進んだかの記録（A 始まり・U マイク・S 音・P 声・R 文字・Q 声の終わり・D マイクの終わり・E 終わり・X エラー）
    const t0 = Date.now();
    let marks = '';
    const mark = (c) => { if (marks.length < 44 && !(c === 'R' && marks.includes('R'))) marks += c + Math.round((Date.now() - t0) / 100); };
    // 2 回目からは、音の仕組みを起こし直してから聞く（K のあとの字：r 動いた・s 止まったまま）
    if (VOICE_IOS && n >= 2) marks += `K${kickAudio()}`;
    // マイクが入っても音が届かないときは、待たずに 4 秒で打ち切って次へ
    let heard = false;
    let deaf = 0;
    // 話し終わっても止まらない端末があるので、黙ったら止める（何も聞こえなければ 8 秒で止める）
    // 自然に終わるのを待つやり方では、黙っても止めない（10 秒で打ち切る）
    const arm = (ms) => { clearTimeout(timer); timer = setTimeout(() => { if (voiceRec === rec) stopVoice(); }, ms); };
    // 終わりの合図が来ない端末もあるので、何度呼ばれても 1 回だけ片づける
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      clearTimeout(deaf);
      if (voiceRec === rec) voiceRec = null;
      const ok = !!(finalText || lastText);
      track('voice_sr', `${way}${n}${ok ? '+' : '-'}${marks}`);
      srPage.ok = ok;
      // 2 回目以降でうまくいったやり方を覚えておく
      if (ok && n >= 2) { try { localStorage.setItem(SR_WAY_KEY, way); } catch (_) { /* 覚えられなくてもよい */ } }
      // 終わった聞き取りはすぐ放す（使い回すときは、つないだままにする）
      if (way === 'reuse') { rec.onresult = null; rec.onerror = null; rec.onend = null; } else { releaseRec(rec); if (lastRec === rec) lastRec = null; }
      lastEndAt = Date.now();
      btn.classList.remove('on');
      btn.setAttribute('aria-label', '話す');
      // 確定しないまま終わる端末もあるので、途中までの文字も使う
      if (ok) { voiceOk++; applyVoice(); return; }
      if (VOICE_IOS && n >= 1 && !/not-allowed|service-not-allowed/.test(errName)) {
        // 次は別のやり方で聞く
        hint.textContent = '文字が届きませんでした、聞き方を変えたので、もう一度マイクを押して話してください';
        btn.classList.add('ready');
        return;
      }
      if (!errName || rec.byUser || errName === 'no-speech') {
        if (/聞いています/.test(hint.textContent)) useKeyboardMic('聞き取れませんでした、');
        return;
      }
      if (/not-allowed|service-not-allowed/.test(errName)) { micReady = false; useKeyboardMic('マイクが使えませんでした、'); return; }
      if (/aborted|audio-capture|network/.test(errName) && tries < 2) {
        setTimeout(() => { if (!$('#voiceBox').hidden && !voiceRec) voiceListen(Math.floor(tries) + 1); }, 600);
        return;
      }
      hint.textContent = '聞き取れませんでした、もう一度マイクを押すか、下の欄を押してキーボードのマイクで話してください';
    };
    rec.onstart = () => mark('A');
    rec.onaudiostart = () => {
      mark('U');
      if (VOICE_IOS) deaf = setTimeout(() => { if (!heard && voiceRec === rec) { mark('Z'); stopVoice(); } }, 4000);
    };
    rec.onsoundstart = () => { heard = true; mark('S'); };
    rec.onspeechstart = () => { heard = true; mark('P'); };
    rec.onspeechend = () => mark('Q');
    rec.onaudioend = () => mark('D');
    rec.onresult = (ev) => {
      heard = true;
      mark('R');
      let interim = '';
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const res = ev.results[i];
        let t = res[0].transcript;
        if (res.isFinal && res.length > 1) {
          let best = voiceScore(t);
          for (let k = 1; k < res.length; k++) {
            const sc = voiceScore(res[k].transcript);
            if (sc > best) { best = sc; t = res[k].transcript; }
          }
        }
        if (res.isFinal) finalText += voiceFix(t); else interim += t;
      }
      // 区切らずに聞くときは、確定した文字が毎回はじめから届くことがあるので、届いた分で置きかえる
      if (way === 'cont') {
        let all = '';
        for (let i = 0; i < ev.results.length; i++) all += ev.results[i][0].transcript;
        finalText = '';
        lastText = voiceFix(all);
      } else lastText = finalText + voiceFix(interim);
      $('#voiceText').value = [before, lastText].filter(Boolean).join('、');
      arm(way === 'noint' ? 1200 : 1800);
    };
    rec.onerror = (ev) => {
      errName = ev.error || 'error';
      mark('X' + String(errName).slice(0, 2));
      if (!rec.byUser) track('voice_err', `${errName}|${way}${n}`);
      setTimeout(finish, 600);
    };
    rec.onend = () => { mark('E'); finish(); };
    rec.finish = finish;
    btn.classList.add('on');
    btn.setAttribute('aria-label', 'やめる');
    hint.textContent = '聞いています…　話し終わったら、もう一度マイクを押すと入ります';
    arm(way === 'noint' ? 10000 : 8000);
    try { rec.start(); } catch (e) { errName = 'start'; mark('Xst'); track('voice_err', `start|${way}${n}`); finish(); }
  }
  const KB_HINT = `キーボードのマイクで話すこともできます（下の欄を押して話すと、少しして入ります${VOICE_IOS ? '、マイクがないときは iPhone の設定 → 一般 → キーボード で「音声入力」をオンにします' : ''}）`;
  function useKeyboardMic(pre) {
    $('#voiceHint').textContent = `${pre || ''}${KB_HINT}`;
    $('#voiceText').focus();
  }
  let lastApplied = '';
  let voiceTimer = 0;
  // 話し終わって（書き終わって）少したったら、そのまま入れる
  $('#voiceText').addEventListener('input', () => {
    clearTimeout(voiceTimer);
    voiceTimer = setTimeout(() => applyVoice(true), 1500);
  });
  $('#voiceOpen').addEventListener('click', async () => {
    const box = $('#voiceBox');
    const hint = $('#voiceHint');
    box.hidden = !box.hidden;
    $('#voiceMic').hidden = !SR;
    lastApplied = '';
    if (box.hidden) { stopVoice(); return; }
    if (useRecorder()) { $('#voiceMic').hidden = false; recordListen(); return; }
    // iPhone は先にマイクを確かめると、そのあとの聞き取りでマイクを取れないことがあるので、押したその場で聞き始める
    if (VOICE_IOS) micReady = true;
    if (!SR) { useKeyboardMic(); return; }
    // 許可が済んでいれば、押したその場で聞き始める
    if (micReady) { voiceListen(); return; }
    hint.textContent = 'マイクの使用を聞かれたら「許可」を押してください';
    const ok = await askMic();
    if (ok) {
      hint.textContent = 'マイクを押して、飲んだものを話してください';
      $('#voiceMic').classList.add('ready');
    } else useKeyboardMic('マイクが使えませんでした、');
  });
  $('#voiceMic').addEventListener('click', () => voiceListen(0));
  $('#voiceApply').addEventListener('click', () => { clearTimeout(voiceTimer); lastApplied = ''; applyVoice(false); });

  // ---------- 割り勘（お店ごとに払った人と参加した人から、だれがだれに渡すかを出す） ----------
  const SPLIT_KEY = 'pintfit.split';
  const yen = (n) => `${Math.round(n).toLocaleString('ja-JP')}円`;
  let SP = null;
  let spSeq = 0;
  const spId = () => `m${Date.now().toString(36)}${(spSeq++).toString(36)}`;
  function spLoad() {
    try { SP = JSON.parse(localStorage.getItem(SPLIT_KEY)); } catch (_) { SP = null; }
    if (!SP || !Array.isArray(SP.members) || !Array.isArray(SP.shops) || !SP.members.length) SP = spNew();
  }
  function spNew() {
    const me = { id: 'me', name: '自分' };
    return { members: [me], shops: [{ name: '', amount: '', payer: 'me', who: ['me'] }], unit: (SP && SP.unit) || 10 };
  }
  const spSave = () => { try { localStorage.setItem(SPLIT_KEY, JSON.stringify(SP)); } catch (_) { /* 保存できなくても計算はできる */ } };
  const spName = (id) => { const m = SP.members.find((x) => x.id === id); return m ? m.name : '？'; };
  const spAmt = (sh) => Number(String(sh.amount).replace(/[^\d]/g, '')) || 0;

  function openSplit(day) {
    spLoad();
    // 日付から開いて、まだ何も入れていなければ、その日のお店を並べておく
    if (day && !SP.shops.some(spAmt)) {
      const places = [];
      S.drinks.filter((r) => r._day === day).sort(byTime).forEach((r) => placesOf(r).forEach((p) => { if (!places.includes(p)) places.push(p); }));
      if (places.length) {
        const all = SP.members.map((m) => m.id);
        SP.shops = places.slice(0, MAX_HOPS).map((p) => ({ name: p, amount: '', payer: 'me', who: all.slice() }));
      }
    }
    renderSplit();
    showSheet('#splitSheet');
    track('split');
  }

  function renderSplit() {
    const mem = SP.members;
    const opts = (sel) => mem.map((m) => `<option value="${esc(m.id)}"${m.id === sel ? ' selected' : ''}>${esc(m.name)}</option>`).join('');
    $('#spMembers').innerHTML = mem.map((m) => `<span class="sp-mem">${esc(m.name)}`
      + (m.id === 'me' ? '' : `<button type="button" data-sp-del-mem="${esc(m.id)}" aria-label="${esc(m.name)}を外す">×</button>`) + '</span>').join('');
    $('#spShops').innerHTML = SP.shops.map((sh, i) => `<div class="sp-shop" data-sp-shop="${i}">`
      + `<div class="sp-shop-head"><b>${i + 1}軒目</b>${SP.shops.length > 1 ? '<button type="button" class="link-btn" data-sp-del-shop>このお店を消す</button>' : ''}</div>`
      + '<div class="sp-row">'
      + `<label class="field"><span>店名</span><input type="text" data-sp-f="name" value="${esc(sh.name)}" maxlength="40" placeholder="なくてもよい"></label>`
      + `<label class="field sp-amt"><span>金額</span><input type="text" inputmode="numeric" data-sp-f="amount" value="${esc(sh.amount ? spAmt(sh).toLocaleString('ja-JP') : '')}" placeholder="0" autocomplete="off"></label>`
      + '</div>'
      + `<label class="field"><span>払った人</span><select data-sp-f="payer">${opts(sh.payer)}</select></label>`
      + `<div class="field"><span>いた人</span><div class="chips sp-who">${mem.map((m) => `<button type="button" class="chip${sh.who.includes(m.id) ? ' on' : ''}" data-sp-who="${esc(m.id)}">${esc(m.name)}</button>`).join('')}</div></div>`
      + '</div>').join('')
      + (SP.shops.length < MAX_HOPS ? '<button type="button" class="link-btn hop-add" data-sp-add-shop>＋ 次のお店</button>' : '');
    $$('[data-sp-unit]').forEach((b) => b.classList.toggle('on', Number(b.dataset.spUnit) === SP.unit));
    renderSplitResult();
  }

  // 払った額 − 自分の分 を人ごとに出し、端数をそろえてから、多く払った人へ渡す形にまとめる
  function splitCalc() {
    const bal = new Map(SP.members.map((m) => [m.id, 0]));
    const cost = new Map(SP.members.map((m) => [m.id, 0]));
    let total = 0;
    SP.shops.forEach((sh) => {
      const a = spAmt(sh);
      const who = sh.who.filter((id) => bal.has(id));
      if (!a || !who.length || !bal.has(sh.payer)) return;
      total += a;
      bal.set(sh.payer, bal.get(sh.payer) + a);
      who.forEach((id) => { bal.set(id, bal.get(id) - a / who.length); cost.set(id, cost.get(id) + a / who.length); });
    });
    const u = SP.unit;
    const rows = [...bal.entries()].map(([id, b]) => ({ id, b, r: Math.round(b / u) * u }));
    const gap = -rows.reduce((t, x) => t + x.r, 0);
    if (gap && rows.length) rows.slice().sort((p, q) => Math.abs(q.b) - Math.abs(p.b))[0].r += gap;
    const pay = rows.filter((x) => x.r < 0).map((x) => ({ id: x.id, v: -x.r })).sort((p, q) => q.v - p.v);
    const get = rows.filter((x) => x.r > 0).map((x) => ({ id: x.id, v: x.r })).sort((p, q) => q.v - p.v);
    const moves = [];
    let i = 0, j = 0;
    while (i < pay.length && j < get.length) {
      const v = Math.min(pay[i].v, get[j].v);
      if (v > 0) moves.push({ from: pay[i].id, to: get[j].id, v });
      pay[i].v -= v; get[j].v -= v;
      if (!pay[i].v) i++;
      if (!get[j].v) j++;
    }
    return { total, cost, moves };
  }

  function renderSplitResult() {
    const { total, cost, moves } = splitCalc();
    const box = $('#spResult');
    if (!total) { box.innerHTML = '<p class="hint">金額を入れると、ここに出ます</p>'; $('#spCopy').disabled = true; return; }
    $('#spCopy').disabled = false;
    if (SP.members.length < 2) { box.innerHTML = '<p class="hint">一緒に飲んだ人を足してください</p>'; return; }
    box.innerHTML = '<h4>渡す金額</h4>'
      + (moves.length
        ? moves.map((m) => `<div class="sp-move"><span><b>${esc(spName(m.from))}</b><i aria-hidden="true">→</i><b>${esc(spName(m.to))}</b></span><em>${yen(m.v)}</em></div>`).join('')
        : '<p class="hint">渡すお金はありません</p>')
      + `<h4>ひとりずつの分<small>合計 ${yen(total)}</small></h4>`
      + `<div class="sp-costs">${SP.members.map((m) => `<span>${esc(m.name)}<b>${yen(cost.get(m.id))}</b></span>`).join('')}</div>`;
  }

  function splitText() {
    const { total, moves } = splitCalc();
    const lines = [`割り勘（合計 ${yen(total)}）`];
    SP.shops.forEach((sh, i) => {
      const a = spAmt(sh); if (!a) return;
      lines.push(`${i + 1}軒目${sh.name ? ' ' + sh.name : ''} ${yen(a)}　${spName(sh.payer)}が払った（${sh.who.length}人）`);
    });
    lines.push('');
    if (moves.length) moves.forEach((m) => lines.push(`${spName(m.from)} → ${spName(m.to)}　${yen(m.v)}`));
    else lines.push('渡すお金はありません');
    return lines.join('\n');
  }

  $('#splitSheet').addEventListener('input', (ev) => {
    const f = ev.target.dataset.spF; if (!f) return;
    const sh = SP.shops[Number(ev.target.closest('[data-sp-shop]').dataset.spShop)];
    if (f === 'amount') {
      const n = String(ev.target.value).replace(/[^\d]/g, '').slice(0, 8);
      sh.amount = n;
      ev.target.value = n ? Number(n).toLocaleString('ja-JP') : '';
    } else if (f === 'name') sh.name = ev.target.value;
    spSave(); renderSplitResult();
  });
  $('#splitSheet').addEventListener('change', (ev) => {
    if (ev.target.dataset.spF !== 'payer') return;
    SP.shops[Number(ev.target.closest('[data-sp-shop]').dataset.spShop)].payer = ev.target.value;
    spSave(); renderSplitResult();
  });
  function spAddMember() {
    const inp = $('#spNewName');
    const name = inp.value.trim().slice(0, 12);
    if (!name) { inp.focus(); return; }
    if (SP.members.some((m) => m.name === name)) { toast('同じ名前がいます'); return; }
    const m = { id: spId(), name };
    SP.members.push(m);
    SP.shops.forEach((sh) => sh.who.push(m.id)); // 足した人は、どのお店にもいたことにしておく
    inp.value = '';
    spSave(); renderSplit(); inp.focus();
  }
  $('#spNewName').addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); spAddMember(); } });
  $('#splitSheet').addEventListener('click', (ev) => {
    const t = ev.target;
    if (t.closest('#spAddMem')) { spAddMember(); return; }
    const dm = t.closest('[data-sp-del-mem]');
    if (dm) {
      const id = dm.dataset.spDelMem;
      SP.members = SP.members.filter((m) => m.id !== id);
      SP.shops.forEach((sh) => { sh.who = sh.who.filter((x) => x !== id); if (sh.payer === id) sh.payer = 'me'; });
      spSave(); renderSplit(); return;
    }
    const w = t.closest('[data-sp-who]');
    if (w) {
      const sh = SP.shops[Number(w.closest('[data-sp-shop]').dataset.spShop)];
      const id = w.dataset.spWho;
      sh.who = sh.who.includes(id) ? sh.who.filter((x) => x !== id) : sh.who.concat(id);
      w.classList.toggle('on', sh.who.includes(id));
      spSave(); renderSplitResult(); return;
    }
    if (t.closest('[data-sp-add-shop]')) {
      const last = SP.shops[SP.shops.length - 1];
      SP.shops.push({ name: '', amount: '', payer: last ? last.payer : 'me', who: last ? last.who.slice() : SP.members.map((m) => m.id) });
      spSave(); renderSplit();
      const el = $$('#spShops .sp-shop').pop(); if (el) el.scrollIntoView({ block: 'start', behavior: 'smooth' });
      return;
    }
    const ds = t.closest('[data-sp-del-shop]');
    if (ds) { SP.shops.splice(Number(ds.closest('[data-sp-shop]').dataset.spShop), 1); spSave(); renderSplit(); return; }
    const un = t.closest('[data-sp-unit]');
    if (un) { SP.unit = Number(un.dataset.spUnit); spSave(); renderSplit(); return; }
    if (t.closest('#spClear')) {
      if (!confirm('入れた内容を消して、はじめからにしますか？')) return;
      SP = spNew(); spSave(); renderSplit(); return;
    }
    if (t.closest('#spCopy')) {
      navigator.clipboard.writeText(splitText()).then(() => toast('コピーしました'), () => toast('コピーできませんでした'));
    }
  });

  // ---------- ズームを止める（iPhone は viewport の指定だけでは止まらない） ----------
  ['gesturestart', 'gesturechange', 'gestureend'].forEach((t) => document.addEventListener(t, (e) => e.preventDefault(), { passive: false }));
  // 2本指で触ったときも、拡大しない
  document.addEventListener('touchmove', (e) => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });

  // ---------- 使われ方の記録（管理者の分析用。管理者に見えるのは人数と割合だけ） ----------
  const evQueue = [];
  let evOff = false, evTimer = 0, hiddenAt = 0;
  const DEVICE = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) ? 'ios'
    : /Android/.test(navigator.userAgent) ? 'android' : 'pc';
  function track(name, detail) {
    if (!S.user || evOff) return;
    evQueue.push({
      user_id: S.user.id, name, detail: detail == null ? null : String(detail).slice(0, 60),
      device: DEVICE, standalone: isStandalone(), at: new Date().toISOString(),
    });
    if (evQueue.length > 100) evQueue.splice(0, evQueue.length - 100);
    clearTimeout(evTimer);
    evTimer = setTimeout(flushEvents, 4000);
  }
  async function flushEvents() {
    if (!evQueue.length || !S.user || evOff) return;
    const batch = evQueue.splice(0, evQueue.length);
    try {
      const { error } = await sb.from('app_events').insert(batch);
      // SQL を実行する前は何もしない。電波がないときは、あとでまとめて送る
      if (error) { if (isMissing(error)) evOff = true; else if (isNetErr(error)) evQueue.unshift(...batch.slice(-50)); }
    } catch (_) { /* 分析用なので、送れなくてもかまわない */ }
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); flushEvents(); }
    else if (hiddenAt && Date.now() - hiddenAt > 30 * 60e3 && S.user) track('open', 'resume');
  });

  // 管理者に利用を止められた人は、ログアウトしてログイン画面に戻す
  async function isSuspended() {
    try {
      const { data, error } = await sb.rpc('am_i_suspended');
      return !error && data === true;
    } catch (_) { return false; }
  }
  async function blockSuspended() {
    try { await sb.auth.signOut({ scope: 'local' }); } catch (_) { /* そのまま進める */ }
    setTimeout(() => {
      showView('#authView');
      const m = $('#authMsg'); m.className = 'msg'; m.textContent = 'このアカウントは利用できません';
    }, 60);
  }

  $('#mfaForm').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const m = $('#mfaMsg');
    const btn = $('#mfaSubmit');
    m.textContent = '';
    btn.disabled = true;
    try {
      await verifyAnyFactor($('#mfaCode').value.trim());
      const { data: sess } = await sb.auth.getSession();
      setUser(sess.session ? sess.session.user : null);
    } catch (e) {
      m.textContent = msg(e);
    } finally {
      btn.disabled = false;
    }
  });
  $('#mfaLogout').addEventListener('click', () => sb.auth.signOut());

  // ---------- データ ----------
  function norm(r) {
    const d = new Date(r.drunk_at);
    return {
      ...r,
      volume_ml: Number(r.volume_ml), abv: Number(r.abv), cups: Number(r.cups) || 1,
      _d: d, _day: dayKeyOf(d),
    };
  }
  function normShop(s) {
    return { ...s, score_taste: Number(s.score_taste), score_vibe: Number(s.score_vibe), score_value: Number(s.score_value), score_fav: hasFav(s) ? Number(s.score_fav) : null };
  }
  async function fetchAll(table, order) {
    const out = [];
    const step = 1000;
    for (let from = 0; ; from += step) {
      const { data, error } = await sb.from(table).select('*').order(order, { ascending: true }).range(from, from + step - 1);
      if (error) throw error;
      out.push(...data);
      if (data.length < step) break;
    }
    return out;
  }
  async function loadData() {
    try {
      const [d, s] = await Promise.all([fetchAll('drinks', 'drunk_at'), fetchAll('shops', 'created_at')]);
      S.drinks = d.map(norm).sort(byTime);
      S.shops = s.map(normShop);
      S.offlineView = false;
      S.loaded = true;
      mergeOutbox();
      renderAll();
      setTimeout(refreshVoiceReady, 0);
      freeDoneTip();
    } catch (e) {
      let cache = null;
      try { cache = JSON.parse(localStorage.getItem(cacheKey()) || 'null'); } catch (_) { cache = null; }
      if (isNetErr(e) && cache && Array.isArray(cache.drinks)) {
        S.drinks = cache.drinks.map(norm).sort(byTime);
        S.shops = (cache.shops || []).map(normShop);
        S.offlineView = true;
        S.loaded = true;
        mergeOutbox();
        renderAll();
        toast('電波がないので、前に読んだ記録を出しています');
      } else {
        mergeOutbox();
        renderAll();
        toast(msg(e));
      }
      return;
    }
    flushOutbox(false);
    loadExtras().then(openPendingData, openPendingData);
  }

  // ---------- 電波がないときの記録 ----------
  // 新しい記録は、送れなかったらこの端末に置いておき、つながったら送る（同じ記録が二重にならないよう、id は先に決める）
  const isNetErr = (e) => !navigator.onLine || /Failed to fetch|NetworkError|Load failed|fetch failed/i.test(String((e && e.message) || e || ''));
  const outKey = () => `pintfit.outbox.${S.user ? S.user.id : ''}`;
  const cacheKey = () => `pintfit.cache.${S.user ? S.user.id : ''}`;
  function outbox() {
    try { const a = JSON.parse(localStorage.getItem(outKey()) || '[]'); return Array.isArray(a) ? a : []; } catch (_) { return []; }
  }
  function setOutbox(a) {
    try { if (a.length) localStorage.setItem(outKey(), JSON.stringify(a)); else localStorage.removeItem(outKey()); } catch (_) { /* 入りきらないときはそのまま */ }
    paintOutbox();
  }
  const newId = () => (window.crypto && crypto.randomUUID ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = (Math.random() * 16) | 0; return (c === 'x' ? r : ((r & 3) | 8)).toString(16); }));
  const pendRow = (raw) => ({ ...norm(raw), _pending: true });
  // 電波がないときに開いても出せるよう、読んだ記録の控えをこの端末に残す（送っていない分は別に置いてある）
  function saveCache() {
    if (!S.user || !S.loaded) return;
    const drinks = S.drinks.filter((x) => !x._pending).map(({ _d, _day, _pending, ...r }) => r);
    try { localStorage.setItem(cacheKey(), JSON.stringify({ drinks, shops: S.shops })); } catch (_) { /* 入りきらなければ控えなし */ }
  }
  function mergeOutbox() {
    const q = outbox();
    paintOutbox();
    if (!q.length) return;
    const ids = new Set(q.map((r) => r.id));
    S.drinks = S.drinks.filter((x) => !ids.has(x.id)).concat(q.map(pendRow)).sort(byTime);
  }
  // 端末に置いた記録を直す・消す（まだ送っていないので、端末の中だけで済む）
  function editOutbox(id, fn) {
    const q = outbox();
    const i = q.findIndex((r) => r.id === id);
    if (i < 0) return null;
    const next = fn(q[i]);
    if (next) q[i] = next; else q.splice(i, 1);
    setOutbox(q);
    return next;
  }
  let flushing = false;
  async function flushOutbox(manual) {
    const q = outbox();
    if (!S.user || !q.length || flushing) return;
    flushing = true;
    try {
      const { error } = await sb.from('drinks').upsert(q, { onConflict: 'id' });
      if (error) throw error;
      // 送っている間に足したり直したりした分は残す
      const sent = new Set(q.map((r) => JSON.stringify(r)));
      const rest = outbox().filter((r) => !sent.has(JSON.stringify(r)));
      setOutbox(rest);
      const restIds = new Set(rest.map((r) => r.id));
      const sentIds = new Set(q.map((r) => r.id));
      S.drinks = S.drinks.map((x) => (sentIds.has(x.id) && !restIds.has(x.id) ? { ...x, _pending: false } : x));
      renderAll();
      toast(`この端末に置いていた記録 ${q.length}件を送りました`);
      notifyWinIfAny();
      if (S.offlineView) loadData();
    } catch (e) {
      if (manual) toast(isNetErr(e) ? 'まだつながっていません' : msg(e));
    } finally {
      flushing = false;
    }
  }
  function paintOutbox() {
    const box = $('#outboxBar');
    const n = S.user ? outbox().length : 0;
    box.hidden = !n;
    box.innerHTML = n ? `<div class="card outbox-bar"><div><b>未送信 ${n}件</b><small>電波が戻ったら送ります</small></div>`
      + '<button type="button" class="btn" data-flush>今すぐ送る</button></div>' : '';
  }
  $('#outboxBar').addEventListener('click', (ev) => { if (ev.target.closest('[data-flush]')) flushOutbox(true); });
  window.addEventListener('online', () => {
    if (!S.user) return;
    if (outbox().length) flushOutbox(false); else if (S.offlineView) loadData();
  });
  async function loadExtras() {
    try { S.reviews = await fetchAll('shop_reviews', 'created_at'); } catch (_) { S.reviews = []; }
    try {
      const c = await fetchAll('day_conditions', 'day');
      S.conditions = new Map(c.map((x) => [x.day, Number(x.hangover)]));
      S.condInfo = new Map(c.map((x) => [x.day, { tags: Array.isArray(x.tags) ? x.tags : [], memo: x.memo || '' }]));
    } catch (_) { S.conditions = new Map(); }
    try {
      const hs = await fetchAll('health_sent', 'day');
      S.hkSent = Object.fromEntries(hs.map((x) => [x.day, { sent: Number(x.sent_g), last: Number(x.last_g) }]));
      S.hkRemote = true;
    } catch (_) {
      // SQL を実行する前は、この端末に覚えておく
      S.hkRemote = false;
      S.hkSent = hkLocal();
    }
    try { S.pushRows = await fetchAll('push_subs', 'created_at'); S.ready.push = true; } catch (e) { S.pushRows = []; S.ready.push = !isMissing(e); }
    try { S.freePlans = await fetchAll('free_wday_plans', 'from_day'); S.ready.freePlans = true; } catch (e) { S.freePlans = []; S.ready.freePlans = false; }
    try { S.body = await fetchAll('body_logs', 'day'); S.ready.body = true; } catch (e) { S.body = []; S.ready.body = !isMissing(e); }
    try { S.wishes = await fetchAll('wish_shops', 'created_at'); S.ready.wish = true; } catch (e) { S.wishes = []; S.ready.wish = !isMissing(e); }
    try {
      const wc = await fetchAll('win_comments', 'day');
      S.winCmts = new Map(wc.map((x) => [x.day, x])); S.ready.wcmt = true;
    } catch (e) { S.winCmts = new Map(); S.ready.wcmt = !isMissing(e); }
    try {
      const { data, error } = await sb.from('announcements').select('*').order('created_at', { ascending: false }).limit(30);
      S.ann = error || !Array.isArray(data) ? [] : data;
    } catch (_) { S.ann = []; }
    paintNewsDot();
    // 列があるかどうかは、その列だけを 1 行読んでみて確かめる
    const hasCol = async (t, col) => {
      try { const { error } = await sb.from(t).select(col).limit(1); return !(error && isMissing(error)); } catch (_) { return true; }
    };
    [S.ready.fav, S.ready.winPub, S.ready.wishPub] = await Promise.all([hasCol('shops', 'score_fav'), hasCol('profiles', 'win_public'), hasCol('profiles', 'wish_public')]);
    try {
      const { data, error } = await sb.from('profiles').select('*').maybeSingle();
      S.profile = error ? null : data;
    } catch (_) { S.profile = null; }
    await Promise.all([loadPublicTiers(), loadCommWishes()]);
    await loadAdmin();
    renderAll();
    freeDoneTip();
    loadGoogle();
    loadCommunity(true);
  }
  // 管理者かどうかは Supabase 側（admins テーブル）で決まる。画面からは変えられない
  async function loadAdmin() {
    try {
      const { data, error } = await sb.rpc('is_admin');
      S.isAdmin = !error && data === true;
    } catch (_) { S.isAdmin = false; }
  }
  // みんなの行きたいお店（人数だけ。だれが入れたかは出ない）
  async function loadCommWishes() {
    try {
      const { data, error } = await sb.rpc('community_wishes');
      if (error) { if (isMissing(error)) S.cWishes = null; return; }
      S.cWishes = Array.isArray(data) ? data : null;
    } catch (_) { /* 電波がないときは前のまま */ }
  }
  async function loadPublicTiers() {
    try {
      const { data, error } = await sb.rpc('list_public_tiers');
      S.publicTiers = error || !Array.isArray(data) ? [] : data;
    } catch (_) { S.publicTiers = []; }
  }
  // 記録を始めた日（登録日。登録日より前の日付で記録していれば、その日から）
  function startDay() {
    let d = S.user && S.user.created_at ? new Date(S.user.created_at) : new Date();
    if (S.drinks.length && S.drinks[0]._d < d) d = S.drinks[0]._d;
    return new Date(d.getFullYear(), d.getMonth(), d.getDate());
  }
  // 今日の分は、17時を過ぎるまで休肝日に数えない（朝から「休肝日」とは出さない）
  const FREE_FROM_H = 17;
  const todayFreeYet = () => { const h = new Date().getHours(); return h >= FREE_FROM_H || h < DAY_START_H; };
  const todayDrank = () => { const t = todayKey(); return S.drinks.some((r) => r._day === t && alc(r) > 0); };
  // 今日を数えに入れるか（飲んだ日、または 17時を過ぎて飲んでいない日なら入れる）
  const countToday = () => todayDrank() || todayFreeYet();

  // 期間 [start, end) のうち、記録を始めた日から今日までの日数
  function trackedDays(start, end) {
    const t = parseYmd(todayKey());
    const tomorrow = new Date(t.getFullYear(), t.getMonth(), t.getDate() + (countToday() ? 1 : 0));
    const first = startDay();
    const s = start > first ? start : first;
    const e = end < tomorrow ? end : tomorrow;
    return Math.max(0, Math.round((e - s) / 864e5));
  }

  function byDayMap(list) {
    const map = new Map();
    for (const r of list) {
      let v = map.get(r._day);
      if (!v) { v = { ml: 0, aml: 0, g: 0, cups: 0, items: [] }; map.set(r._day, v); }
      v.ml += vol(r); if (r.abv > 0) v.aml += vol(r); v.g += alc(r); v.cups += r.cups; v.items.push(r);
    }
    return map;
  }

  // ---------- タブ ----------
  $$('.tab-btn').forEach((b) => b.addEventListener('click', () => {
    S.tab = b.dataset.tab;
    track('tab', S.tab);
    $$('.tab-btn').forEach((x) => x.classList.toggle('on', x === b));
    $$('.tab').forEach((t) => { t.hidden = t.id !== 'tab-' + S.tab; });
    $('#fab').textContent = S.tab === 'shops' ? '＋ お店' : '＋ 飲んだ';
    window.scrollTo(0, 0);
    renderAll();
    if (S.tab === 'stats') loadCommunity(false);
  }));
  $('#fab').addEventListener('click', () => {
    if (S.tab === 'shops') openShop(null);
    else openDrink(null);
  });

  function renderAll() {
    if (!S.user) return;
    saveCache();
    paintGuideBanner();
    if (S.tab === 'cal') renderCal();
    else if (S.tab === 'health') renderHealth();
    else if (S.tab === 'stats') renderStats();
    else renderShops();
  }

  // ---------- カレンダー ----------
  $('#calPrev').addEventListener('click', () => { moveMonth(-1); });
  $('#calNext').addEventListener('click', () => { moveMonth(1); });
  function moveMonth(n) {
    const d = new Date(S.calY, S.calM + n, 1);
    S.calY = d.getFullYear(); S.calM = d.getMonth();
    renderCal();
  }
  $('#calGrid').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-day]');
    if (!b) return;
    S.sel = b.dataset.day;
    renderCal();
  });

  function renderCal() {
    renderReviewBanner();
    renderAskBanner();
    const y = S.calY, m = S.calM;
    $('#calTitle').textContent = `${y}年${m + 1}月`;
    const map = byDayMap(S.drinks);
    const startW = new Date(y, m, 1).getDay();
    const days = new Date(y, m + 1, 0).getDate();
    const today = todayKey();
    const firstKey = ymd(startDay());

    let html = WD.map((w, i) => `<div class="wd${i === 0 ? ' sun' : i === 6 ? ' sat' : ''}">${w}</div>`).join('');
    for (let i = 0; i < startW; i++) html += '<div class="day empty"></div>';
    let mMl = 0, mDays = 0, mG = 0;
    for (let d = 1; d <= days; d++) {
      const key = `${y}-${pad(m + 1)}-${pad(d)}`;
      const v = map.get(key);
      const cls = ['day'];
      if (key === today) cls.push('today');
      if (key === S.sel) cls.push('sel');
      if (key < firstKey) cls.push('before');
      let fill = 0, crown = '';
      if (v && v.ml > 0) {
        cls.push('has');
        if (v.g >= GUIDE_G * 2) cls.push('heavy');
        // 純アルコール 120g（ビール3L）でマスがいっぱいになる
        if (reachedLine(v.g)) { cls.push('win', 'full'); crown = '<span class="crown">WIN</span>'; }
        fill = v.g > 0 ? Math.max(8, Math.min(100, (v.g / LINE_G) * 100)) : 0;
        mMl += v.ml; mG += v.g;
        if (v.g > 0) mDays++;
      }
      html += `<button type="button" class="${cls.join(' ')}" data-day="${key}" style="--fill:${fill}%" aria-label="${m + 1}月${d}日${v ? ' ' + fmtMl(v.ml) : ''}">`
        + `<span class="dn">${d}</span>${crown}${v ? `<span class="dv">${fmtMl(v.ml)}</span>` : ''}</button>`;
    }
    $('#calGrid').innerHTML = html;

    // 月のまとめ
    const elapsed = trackedDays(new Date(y, m, 1), new Date(y, m + 1, 1));
    const rest = Math.max(0, elapsed - mDays);
    $('#monthStrip').innerHTML =
      `<div><b>${fmtMl(mMl)}</b><span>今月の総量</span></div>`
      + `<div><b>${fmtG(mG)}</b><span>純アルコール</span></div>`
      + `<div><b>${rest}日</b><span>休肝日</span></div>`;

    renderDay(map);
  }

  function renderDay(map) {
    const d = parseYmd(S.sel);
    const v = map.get(S.sel);
    const title = `${d.getMonth() + 1}月${d.getDate()}日（${WD[d.getDay()]}）`;
    let html = `<h3>${title}</h3>`;
    if (!v) {
      const text = S.sel > todayKey() ? 'まだ先の日'
        : S.sel < ymd(startDay()) ? '登録前の日'
          : S.sel !== todayKey() ? '休肝日'
            : todayFreeYet() ? 'あれ、今日は飲まない？ このままなら休肝日'
              : 'まだ飲んでいません';
      html += `<p class="empty">${text}</p>`;
    } else {
      const pct = Math.round((v.g / GUIDE_G) * 100);
      const dayPlaces = new Set();
      v.items.forEach((r) => placesOf(r).forEach((p) => dayPlaces.add(p)));
      html += `<div class="day-sum"><span><b>${fmtMl(v.ml)}</b></span><span>純アルコール <b>${fmtG(v.g)}</b></span><span><b>${v.cups}</b>杯</span>`
        + (dayPlaces.size ? `<span><b>${dayPlaces.size}</b>軒</span>` : '') + '</div>';
      html += `<div class="meter"><div class="meter-bar"><i class="${pct > 100 ? 'over' : ''}" style="width:${Math.min(100, pct)}%"></i></div>`
        + `<p>1日の目安 ${GUIDE_G}g の ${pct}%</p></div>`;
      const pc = paceOf(v);
      if (pc) html += `<p class="pace-note">${fmtHours(pc.h)}で ${fmtG(v.g)}・1時間あたり <b>${fmtG(pc.perH)}</b>${pc.perH >= PACE_FAST_G ? '（速め）' : ''}</p>`;
      const myEdge = condEdge(condLogsOf(map));
      if (myEdge && v.g > myEdge) html += `<p class="my-edge-note">翌朝の体調の記録では、${myEdge}g を超えると二日酔いになりやすい量です</p>`;
      const won = reachedLine(v.g);
      const lp = Math.min(100, (v.g / LINE_G) * 100);
      html += `<div class="line-box${won ? ' won' : ''}">${won ? '<span class="line-mark">WIN</span>' : ''}`
        + `<div class="line-body"><div class="meter-bar"><i style="width:${lp}%"></i></div>`
        + `<p>ビール換算 <b>${fmtMl(beerMl(v.g))}</b> ／ WINライン ${LINE_L}L</p>`
        + (won ? winCmtHtml(S.sel) : '') + '</div></div>';
      if (v.g > 0 && S.sel < todayKey()) html += `<div class="cond-box"><p>翌朝の二日酔い</p>${condChips(S.sel)}${S.conditions.has(S.sel) ? condTagsHtml(S.sel) : ''}</div>`;
      html += hkBoxHtml(S.sel, v);
      const items = v.items.slice().sort(byTime);
      // 同じお酒（種類・量・度数・お店）は、いちばん後の記録にだけ ＋1 を出す
      const plusAt = new Map();
      items.forEach((r) => plusAt.set([r.kind, r.volume_ml, r.abv, keyOf(r.place || '')].join('|'), r.id));
      const plusIds = new Set(plusAt.values());
      html += items.map((r) => `<div class="entry-row"><button type="button" class="entry" data-drink="${esc(r.id)}">`
        + `<span class="entry-time">${timeLabel(r._d)}</span>`
        + `<span class="entry-main"><b>${esc(r.kind)}　${fmtMl(r.volume_ml)}${r.cups !== 1 ? ' × ' + r.cups : ''}</b>`
        + `<small>${r._pending ? '<em class="pending">未送信</em>' : ''}${esc([r.place, r.note].filter(Boolean).join(' ／ '))}${r.place || r.note ? '　' : ''}${r.abv}%・${fmtG(alc(r))}</small></span></button>`
        + (plusIds.has(r.id) ? `<button type="button" class="plus1" data-plus="${esc(r.id)}" aria-label="${esc(r.kind)}をもう1杯">＋1</button>` : '')
        + '</div>').join('');
    }
    html += `<button type="button" class="add-day" id="addForDay">＋ この日に記録</button>`;
    if (v) html += '<button type="button" class="link-btn split-link" data-split-day>割り勘を計算する</button>';
    $('#dayPanel').innerHTML = html;
  }
  function winCmtHtml(day) {
    if (!can('wcmt')) return '';
    const c = S.winCmts.get(day);
    return c
      ? `<button type="button" class="win-cmt" data-win-cmt>「${esc(c.comment)}」<span>直す</span></button>`
      : '<button type="button" class="win-cmt add" data-win-cmt>＋ 勝利のひとこと</button>';
  }
  $('#dayPanel').addEventListener('click', (ev) => {
    if (ev.target.closest('[data-win-cmt]')) { openWinCmt(S.sel); return; }
    const p = ev.target.closest('[data-plus]');
    if (p) { plusOne(p); return; }
    const e = ev.target.closest('[data-drink]');
    if (e) { const r = S.drinks.find((x) => x.id === e.dataset.drink); if (r) openDrink(r); return; }
    if (ev.target.closest('#addForDay')) openDrink(null, S.sel);
    if (ev.target.closest('[data-split-day]')) openSplit(S.sel);
  });

  // 同じお酒をもう1杯：その記録の杯数を 1 増やす
  async function plusOne(btn) {
    const r = S.drinks.find((x) => x.id === btn.dataset.plus);
    if (!r || btn.disabled) return;
    const cups = Math.round((Number(r.cups) + 1) * 10) / 10;
    if (cups > 99) return;
    btn.disabled = true;
    let up;
    const local = r._pending ? editOutbox(r.id, (x) => ({ ...x, cups })) : null;
    if (local) up = pendRow(local);
    else {
      const { data, error } = await sb.from('drinks').update({ cups }).eq('id', r.id).select().single();
      if (error) { btn.disabled = false; toast(msg(error)); return; }
      up = norm(data);
    }
    S.drinks = S.drinks.filter((x) => x.id !== up.id).concat([up]).sort(byTime);
    renderAll();
    track('plus1');
    notifyWinIfAny();
    toast(`${up.kind} ${fmtMl(up.volume_ml)} × ${up.cups}${paceTip(todayKey())}`);
  }

  // ---------- 記録フォーム ----------
  // 1回の記録 = お店（1〜6軒）× それぞれのお店で飲んだお酒（何種類でも）
  function lastOfKind(kind) {
    for (let i = S.drinks.length - 1; i >= 0; i--) if (S.drinks[i].kind === kind) return S.drinks[i];
    return null;
  }
  function lineFor(kind) {
    const last = lastOfKind(kind);
    const preset = KINDS.find((k) => k.name === kind) || KINDS[0];
    let ml = last ? last.volume_ml : preset.ml;
    return { kind, ml, abv: last ? last.abv : preset.abv, cups: 1, custom: !sizesFor(kind).some((s) => s.ml === ml) };
  }
  function defaultLine() {
    const last = S.drinks[S.drinks.length - 1];
    return lineFor(last ? last.kind : (favKinds()[0] || 'ビール'));
  }
  // よく飲むお酒（設定で選んだ順）
  const favKinds = () => (S.favKinds || []).filter((n, i, a) => KINDS.some((k) => k.name === n) && a.indexOf(n) === i);
  // 「お酒を足す」で次に出す種類：よく飲むお酒が2つ以上あれば、その順に回す
  function nextKind(prev) {
    const favs = favKinds();
    if (favs.length >= 2) return favs[(favs.indexOf(prev) + 1) % favs.length];
    return prev === 'ビール' ? 'ハイボール' : 'ビール';
  }


  function lineHtml(ln, editable) {
    const sizes = sizesFor(ln.kind);
    const size = ln.custom ? null : sizes.find((s) => s.ml === ln.ml);
    const favs = favKinds();
    const opt = (n) => `<option${n === ln.kind ? ' selected' : ''}>${esc(n)}</option>`;
    const rest = KINDS.map((k) => k.name).filter((n) => !favs.includes(n));
    const kindOpts = (favs.length
      ? `<optgroup label="よく飲むお酒">${favs.map(opt).join('')}</optgroup><optgroup label="ほか">${rest.map(opt).join('')}</optgroup>`
      : rest.map(opt).join(''))
      + (KINDS.some((k) => k.name === ln.kind) ? '' : `<option selected>${esc(ln.kind)}</option>`);
    const sizeOpts = sizes.map((s) => `<option value="${s.ml}"${size === s ? ' selected' : ''}>${s.label}（${s.ml}ml）</option>`).join('')
      + `<option value="custom"${size ? '' : ' selected'}>量を入力する</option>`;
    return '<div class="line">'
      + '<div class="line-top">'
      + `<select data-f="kind" aria-label="お酒の種類">${kindOpts}</select>`
      + `<div class="stepper"><button type="button" data-step="-1" aria-label="減らす">−</button><output>${ln.cups}</output><button type="button" data-step="1" aria-label="増やす">＋</button></div>`
      + `<button type="button" class="half-btn" data-half aria-label="半分" aria-pressed="${ln.cups % 1 ? 'true' : 'false'}">½</button>`
      + (editable ? '<button type="button" class="line-del" data-del aria-label="このお酒を消す">×</button>' : '')
      + '</div><div class="line-bottom">'
      + `<select data-f="size" aria-label="1杯の量">${sizeOpts}</select>`
      + `<label class="unit"${size ? ' hidden' : ''}><input type="number" data-f="ml" value="${ln.ml}" min="1" max="5000" inputmode="numeric" aria-label="1杯の量"><span>ml</span></label>`
      + `<label class="unit"><input type="number" data-f="abv" value="${ln.abv}" min="0" max="100" step="0.5" inputmode="decimal" aria-label="度数"><span>%</span></label>`
      + '</div></div>';
  }

  function timePickHtml(time) {
    let [h, m] = (time || '20:00').split(':').map(Number);
    if (h < DAY_START_H) h += 24;
    const hours = [];
    for (let i = DAY_START_H; i <= MAX_H; i++) hours.push(`<option value="${i}"${i === h ? ' selected' : ''}>${i}</option>`);
    const mins = [];
    for (let i = 0; i < 60; i++) mins.push(`<option value="${i}"${i === m ? ' selected' : ''}>${pad(i)}</option>`);
    return `<div class="time-pick"><select data-th aria-label="時">${hours.join('')}</select><b>:</b><select data-tm aria-label="分">${mins.join('')}</select></div>`;
  }

  function renderForm() {
    const f = S.form;
    const multi = f.shops.length > 1;
    const edit = !!S.editDrink;
    $('#shopBlocks').innerHTML = f.shops.map((sh, si) => `<div class="hop-block" data-si="${si}">`
      + (si > 0 ? `<div class="hop-head"><b>${si + 1}軒目</b><button type="button" class="link-btn" data-hop-del>このお店を消す</button></div>` : '')
      + '<div class="place-time">'
      + `<label class="field"><span>${si > 0 ? '店名' : multi ? '1軒目' : '場所'}</span>`
      + `<input type="text" maxlength="60" data-place value="${esc(sh.place)}" placeholder="${si === 0 ? '店名・自宅など' : '店名'}" autocomplete="off"></label>`
      + `<div class="field"><span>${multi ? '入った時刻' : '時刻'}</span>${timePickHtml(sh.time)}</div>`
      + `</div><div class="place-sugs" data-sugs>${placeSugHtml(sh.place)}</div><p class="night-hint" hidden></p>`
      + `<div class="field"><span>お酒</span>`
      + sh.lines.map((ln, li) => `<div data-li="${li}">${lineHtml(ln, edit ? li > 0 : sh.lines.length > 1)}</div>`).join('')
      + `<button type="button" class="btn add-line" data-add>＋ お酒を追加</button>`
      + '</div></div>').join('')
      + (!edit && f.shops.length < MAX_HOPS ? `<button type="button" class="link-btn hop-add" data-hop-add>＋ はしご酒（${f.shops.length + 1}軒目を足す）</button>` : '');
    calcDrink();
    nightHints();
  }

  // 0:00〜4:59 を入れたときは、どの日の夜として記録されるかをはっきり見せる
  function nightHints() {
    const date = $('#dDate').value;
    $$('#shopBlocks .hop-block').forEach((block) => {
      const sh = S.form.shops[Number(block.dataset.si)];
      const p = block.querySelector('.night-hint');
      const [h, mi] = sh && sh.time ? sh.time.split(':').map(Number) : [0, 0];
      if (!date || h < 24) { p.hidden = true; return; }
      const d = parseYmd(date);
      const next = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
      p.hidden = false;
      p.textContent = `${d.getMonth() + 1}/${d.getDate()} の夜として記録（実際は ${next.getMonth() + 1}/${next.getDate()} ${h - 24}:${pad(mi)}）`;
    });
  }
  $('#dDate').addEventListener('input', () => nightHints());

  function calcDrink() {
    let total = 0, g = 0, cups = 0;
    S.form.shops.forEach((sh) => sh.lines.forEach((ln) => {
      const ml = Number(ln.ml) || 0;
      total += ml * ln.cups; g += (ml * ln.cups * (Number(ln.abv) || 0)) / 100 * 0.8; cups += ln.cups;
    }));
    $('#dCalc').textContent = `合計 ${cups}杯・${fmtMl(total)}　純アルコール 約${fmtG(g)}`;
  }

  function where(el) {
    const block = el.closest('[data-si]');
    const lineEl = el.closest('[data-li]');
    const sh = block ? S.form.shops[Number(block.dataset.si)] : null;
    const ln = sh && lineEl ? sh.lines[Number(lineEl.dataset.li)] : null;
    return { sh, ln, lineEl };
  }

  $('#shopBlocks').addEventListener('click', (ev) => {
    const t = ev.target;
    const shops = S.form.shops;
    if (t.closest('[data-hop-add]')) {
      // 次のお店の時刻は、前のお店の 1 時間後を最初に入れておく（あとで直せる）
      if (shops.length < MAX_HOPS) shops.push({ place: '', time: addHour(shops[shops.length - 1].time, 1), lines: [defaultLine()] });
      renderForm();
      const last = $$('#shopBlocks .hop-block').pop();
      if (last) last.scrollIntoView({ block: 'start', behavior: 'smooth' });
      return;
    }
    const hd = t.closest('[data-hop-del]');
    if (hd) {
      shops.splice(Number(hd.closest('[data-si]').dataset.si), 1);
      renderForm();
      return;
    }
    const { sh, ln, lineEl } = where(t);
    if (!sh) return;
    const sug = t.closest('[data-sug]');
    if (sug) {
      const block = sug.closest('.hop-block');
      sh.place = sug.dataset.sug;
      block.querySelector('[data-place]').value = sh.place;
      block.querySelector('[data-sugs]').innerHTML = placeSugHtml(sh.place);
      return;
    }
    const step = t.closest('[data-step]');
    const half = t.closest('[data-half]');
    if ((step || half) && ln) {
      // 杯数は 0.5 刻み（瓶を分けたときなど）。「½」で半端の 0.5 を付け外しする
      if (step) ln.cups = Math.max(0.5, Math.min(99, ln.cups + Number(step.dataset.step)));
      else ln.cups = ln.cups % 1 ? (ln.cups === 0.5 ? 1 : ln.cups - 0.5) : Math.min(99, ln.cups + 0.5);
      lineEl.querySelector('output').textContent = ln.cups;
      lineEl.querySelector('[data-half]').setAttribute('aria-pressed', ln.cups % 1 ? 'true' : 'false');
      calcDrink();
    } else if (t.closest('[data-del]') && ln) {
      sh.lines.splice(sh.lines.indexOf(ln), 1);
      renderForm();
    } else if (t.closest('[data-add]')) {
      sh.lines.push(lineFor(nextKind(sh.lines[sh.lines.length - 1].kind)));
      renderForm();
    }
  });

  $('#shopBlocks').addEventListener('input', (ev) => {
    const t = ev.target;
    const { sh, ln } = where(t);
    if (!sh) return;
    if (t.matches('[data-place]')) {
      sh.place = t.value;
      t.closest('.hop-block').querySelector('[data-sugs]').innerHTML = placeSugHtml(t.value);
      return;
    }
    if (t.matches('[data-th], [data-tm]')) {
      const box = t.closest('.time-pick');
      sh.time = `${pad(Number(box.querySelector('[data-th]').value))}:${pad(Number(box.querySelector('[data-tm]').value))}`;
      nightHints();
      return;
    }
    if (!ln) return;
    if (t.dataset.f === 'ml') ln.ml = t.value === '' ? '' : Number(t.value);
    if (t.dataset.f === 'abv') ln.abv = t.value === '' ? '' : Number(t.value);
    calcDrink();
  });

  $('#shopBlocks').addEventListener('change', (ev) => {
    const t = ev.target;
    const { sh, ln } = where(t);
    if (!sh || !ln) return;
    if (t.dataset.f === 'kind') {
      const cups = ln.cups;
      Object.assign(ln, lineFor(t.value), { cups });
      renderForm();
    } else if (t.dataset.f === 'size') {
      if (t.value === 'custom') ln.custom = true;
      else { ln.custom = false; ln.ml = Number(t.value); }
      renderForm();
    }
  });

  // 場所の候補：行ったことのある場所（最近行った順）→ 評価したお店 → 行きたいお店
  let placeCands = [];
  function fillPlaceList() {
    const seen = new Map();
    const add = (name, last) => {
      const n = String(name || '').trim();
      const k = keyOf(n);
      if (!k || seen.has(k)) return;
      seen.set(k, { name: n, key: k, last });
    };
    for (let i = S.drinks.length - 1; i >= 0; i--) placesOf(S.drinks[i]).forEach((p) => add(p, S.drinks[i]._d));
    S.shops.forEach((s) => add(s.name, null));
    S.wishes.forEach((w) => add(w.name, null));
    placeCands = Array.from(seen.values());
  }
  // 何も入れていないときは最近の場所を、入れているときは名前に含むものを出す
  function placeSugHtml(q) {
    const k = keyOf(q);
    const list = (k ? placeCands.filter((c) => c.key !== k && c.key.includes(k)) : placeCands).slice(0, k ? 8 : 6);
    return list.map((c) => `<button type="button" class="chip place-sug" data-sug="${esc(c.name)}">${esc(c.name)}</button>`).join('');
  }

  // 新しい記録の時刻の初期値。入力した順に並ぶように、その日の最後の記録より必ず後にする
  //  - 今日：今の時刻（最後の記録より前になるときは、その 1 分後）
  //  - 前の日：最後の記録の 1 時間後（記録がなければ 20:00）
  //  いずれも朝5時の区切りをまたがないようにする
  function defaultTime(d) {
    const n = new Date();
    const sameDay = S.drinks.filter((r) => r._day === d);
    const last = sameDay.length ? sameDay[sameDay.length - 1]._d : null;
    if (!last) return d === todayKey() ? nhm(n) : '20:00';
    if (d === todayKey() && n > last) return nhm(n);
    for (const add of (d === todayKey() ? [60e3] : [3600e3, 60e3])) {
      const c = new Date(last.getTime() + add);
      if (dayKeyOf(c) === d) return nhm(c);
    }
    return `${MAX_H}:59`;
  }

  function openDrink(rec, day) {
    S.editDrink = rec;
    $('#drinkMsg').textContent = '';
    $('#drinkTitle').textContent = rec ? '記録を編集' : '記録';
    $('#drinkSave').textContent = rec ? '保存' : '記録する';
    $('#drinkDelete').hidden = !rec;
    fillPlaceList();
    // 話して入力は、新しく記録するときだけ
    $('#voiceWrap').hidden = !!rec;
    $('#voiceBox').hidden = true;
    $('#voiceText').value = '';
    $('#voiceHint').textContent = '';
    if (rec) {
      $('#dDate').value = rec._day;
      $('#dNote').value = rec.note || '';
      S.form = { shops: [{ place: rec.place || '', time: nhm(rec._d), lines: [{
        kind: rec.kind, ml: rec.volume_ml, abv: rec.abv, cups: rec.cups, custom: !sizesFor(rec.kind).some((s) => s.ml === rec.volume_ml),
      }] }] };
    } else {
      const n = new Date();
      const d = day || (S.tab === 'cal' ? S.sel : todayKey());
      $('#dDate').value = d;
      // 時刻の初期値：今日なら今の時刻。その日にもう記録があれば、最後の記録の 1 時間後。なければ 20:00
      const time = defaultTime(d);
      $('#dNote').value = '';
      S.form = { shops: [{ place: '', time, lines: [defaultLine()] }] };
    }
    renderForm();
    showSheet('#drinkSheet');
  }

  $('#drinkForm').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const m = $('#drinkMsg');
    m.textContent = '';
    const date = $('#dDate').value;
    if (!date) { m.textContent = '日付を入れてください'; return; }
    const [Y, M, D] = date.split('-').map(Number);
    const note = $('#dNote').value.trim() || null;
    const rows = [];
    for (let si = 0; si < S.form.shops.length; si++) {
      const sh = S.form.shops[si];
      if (!/^\d{1,2}:\d{2}/.test(sh.time || '')) { m.textContent = `${S.form.shops.length > 1 ? si + 1 + '軒目の' : ''}時刻を入れてください`; return; }
      let [h, mi] = sh.time.split(':').map(Number);
      // 24時〜28時は、その日の夜の続き（実際は次の日の 0時〜4時）として保存する
      if (h < DAY_START_H) h += 24;
      // 同じお店の中のお酒は、入力した順に 1 分ずつずらす
      for (let li = 0; li < sh.lines.length; li++) {
        const ln = sh.lines[li];
        const ml = Math.round(Number(ln.ml));
        const abv = Number(ln.abv);
        if (!(ml > 0 && ml <= 5000)) { m.textContent = `${ln.kind}の量は1〜5000mlで入れてください`; return; }
        if (ln.abv === '' || !(abv >= 0 && abv <= 100)) { m.textContent = `${ln.kind}の度数は0〜100%で入れてください`; return; }
        const t = new Date(Y, M - 1, D, h, mi + li);
        rows.push({
          drunk_at: t.toISOString(),
          kind: ln.kind, volume_ml: ml, abv: Math.round(abv * 10) / 10, cups: ln.cups,
          place: sh.place.trim() || null,
          note: rows.length === 0 ? note : null,
        });
      }
    }
    if (!rows.length) { m.textContent = 'お酒を1つ以上入れてください'; return; }
    const btn = $('#drinkSave');
    btn.disabled = true;
    let offline = null;
    try {
      let saved;
      if (S.editDrink && S.editDrink._pending) {
        // まだ送っていない記録を直す：端末の中で直す。足したお酒も端末に置く
        const up = editOutbox(S.editDrink.id, (r) => ({ ...r, ...rows[0] }));
        if (!up) throw new Error('この記録はもう送られているので、閉じてからもう一度開いてください');
        const at = new Date().toISOString();
        const more = rows.slice(1).map((r) => ({ id: newId(), ...r, user_id: S.user.id, created_at: at }));
        if (more.length) setOutbox(outbox().concat(more));
        offline = [up].concat(more);
      } else if (S.editDrink) {
        const res = await sb.from('drinks').update(rows[0]).eq('id', S.editDrink.id).select().single();
        if (res.error) throw res.error;
        saved = [res.data];
        // 入れ忘れたお酒は、同じお店・同じ時刻の新しい記録として足す
        if (rows.length > 1) {
          const add = await sb.from('drinks').insert(rows.slice(1).map((r) => ({ ...r, user_id: S.user.id }))).select();
          if (add.error) {
            const up = norm(res.data);
            S.drinks = S.drinks.filter((x) => x.id !== up.id).concat([up]).sort(byTime);
            renderAll();
            throw add.error;
          }
          saved = saved.concat(add.data);
        }
      } else {
        const payload = rows.map((r) => ({ id: newId(), ...r, user_id: S.user.id }));
        const res = await sb.from('drinks').insert(payload).select();
        if (res.error) {
          if (!isNetErr(res.error)) throw res.error;
          const at = new Date().toISOString();
          const local = payload.map((r) => ({ ...r, created_at: at }));
          setOutbox(outbox().concat(local));
          offline = local;
        } else saved = res.data;
      }
      const newRows = offline ? offline.map(pendRow) : saved.map(norm);
      const ids = new Set(newRows.map((r) => r.id));
      S.drinks = S.drinks.filter((x) => !ids.has(x.id)).concat(newRows).sort(byTime);
      const row = newRows[0];
      S.sel = row._day;
      S.calY = row._d.getFullYear(); S.calM = row._d.getMonth();
      closeSheets();
      renderAll();
      const g = newRows.reduce((a, r) => a + alc(r), 0);
      const cups = newRows.reduce((a, r) => a + r.cups, 0);
      track(S.editDrink ? 'edit' : 'record', offline ? 'offline' : null);
      if (!offline) notifyWinIfAny();
      if (offline && !S.editDrink) toast('電波がないのでこの端末に置き、つながったら送ります');
      else toast(!S.editDrink ? `記録しました　${cups}杯・${fmtG(g)}${paceTip(row._day)}`
        : newRows.length > 1 ? `${newRows.slice(1).map((r) => r.kind).join('・')}を追加しました` : '保存しました');
    } catch (e) {
      m.textContent = msg(e);
    } finally {
      btn.disabled = false;
    }
  });

  $('#drinkDelete').addEventListener('click', async () => {
    const r = S.editDrink;
    if (!r || !confirm('この記録を削除しますか？')) return;
    // まだ送っていない記録は、端末から消すだけ
    if (r._pending && outbox().some((x) => x.id === r.id)) editOutbox(r.id, () => null);
    else {
      const { error } = await sb.from('drinks').delete().eq('id', r.id);
      if (error) { $('#drinkMsg').textContent = msg(error); return; }
    }
    S.drinks = S.drinks.filter((x) => x.id !== r.id);
    closeSheets(); renderAll(); toast('削除しました');
  });


  // ---------- 健康 ----------
  // 数字は 厚生労働省「健康に配慮した飲酒に関するガイドライン」（2024年）をもとにした目安
  const RISK_G = { male: 40, female: 20 }; // 1日あたり、生活習慣病のリスクが高まる量
  const BINGE_G = 60; // 1回の飲酒で 60g 以上は「一時多量飲酒」
  const WEEK_GUIDE_G = GUIDE_G * 7; // 週の目安：1日20g × 7日 ＝ 140g（だれでも同じ。自分では変えない）
  const DEFAULT_FREE_DAYS = 2;
  const HANG = ['なし', '軽い', 'つらい', 'ひどい'];
  const prof = () => S.profile || {};
  // 体重は「体の記録」のいちばん新しいものを使う（なければプロフィール）
  function weightNow() {
    for (let i = S.body.length - 1; i >= 0; i--) if (S.body[i].weight_kg != null) return Number(S.body[i].weight_kg);
    return prof().weight_kg ? Number(prof().weight_kg) : null;
  }
  const riskG = () => RISK_G[prof().sex] || RISK_G.female;
  const freeWdays = () => (Array.isArray(prof().free_wdays) ? prof().free_wdays.map(Number) : []);
  const freeGoal = () => (prof().goal_free_days != null ? Number(prof().goal_free_days) : DEFAULT_FREE_DAYS);
  const addDays = (key, n) => { const d = parseYmd(key); return ymd(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)); };
  const mondayOf = (key) => addDays(key, -((parseYmd(key).getDay() + 6) % 7));
  const mdk = (key) => { const d = parseYmd(key); return `${d.getMonth() + 1}/${d.getDate()}`; };
  const wdk = (key) => WD[parseYmd(key).getDay()];

  // 期間（両端を含む）のうち、記録を始めた日から今日までを数える
  function rangeStats(map, from, to) {
    const first = ymd(startDay());
    const today = todayKey();
    const end = to > today ? today : to;
    const o = { days: 0, g: 0, drinkDays: 0, freeDays: 0, binge: 0 };
    const skipToday = !countToday();
    for (let k = from < first ? first : from; k <= end; k = addDays(k, 1)) {
      if (k === today && skipToday) continue;
      o.days++;
      const v = map.get(k);
      if (v && v.g > 0) { o.g += v.g; o.drinkDays++; if (v.g >= BINGE_G) o.binge++; } else o.freeDays++;
    }
    return o;
  }

  // 体からアルコールが抜ける目安（1時間に 体重1kgあたり 約0.1g 分解するとして計算）
  function clearTime(v) {
    const w = weightNow();
    if (!w || !v || !v.items.length) return null;
    const rate = w * 0.1;
    const items = v.items.slice().sort(byTime);
    let level = 0;
    let t = items[0]._d.getTime();
    for (const r of items) {
      level = Math.max(0, level - (rate * (r._d.getTime() - t)) / 3600e3) + alc(r);
      t = r._d.getTime();
    }
    return new Date(t + (level / rate) * 3600e3);
  }

  function condChips(day) {
    const cur = S.conditions.get(day);
    return '<div class="chips segbar cond-chips">' + HANG.map((l, i) => `<button type="button" class="chip${cur === i ? ' on' : ''}" data-cond="${day}" data-lv="${i}">${l}</button>`).join('') + '</div>';
  }
  document.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-cond]');
    if (!b || !S.user) return;
    saveCond(b.dataset.cond, Number(b.dataset.lv), !!b.closest('#askBanner'));
  });
  async function saveCond(day, lv, fromBanner) {
    if (!S.user) return;
    const had = S.conditions.has(day);
    const prev = S.conditions.get(day);
    S.conditions.set(day, lv);
    renderAll();
    const { error } = await sb.from('day_conditions')
      .upsert({ user_id: S.user.id, day, hangover: lv, updated_at: new Date().toISOString() }, { onConflict: 'user_id,day' });
    if (error) {
      if (had) S.conditions.set(day, prev); else S.conditions.delete(day);
      renderAll();
      toast(msg(error));
      return;
    }
    track('cond', String(lv));
    await autoSleepTag(day);
    S.tagDay = fromBanner ? day : null;
    renderAskBanner();
    const d = parseYmd(day);
    toast(`${d.getMonth() + 1}/${d.getDate()}の翌朝の二日酔い：${HANG[lv]}`);
  }
  // 飲んだ次の日の体調をまだ入れていない日（3日以内でいちばん新しい日）
  function askCondDay(map) {
    const today = todayKey();
    return Array.from(map.keys()).filter((k) => k < today && k >= addDays(today, -3) && map.get(k).g > 0 && !S.conditions.has(k)).sort().pop();
  }
  function renderAskBanner() {
    const box = $('#askBanner');
    if (!box) return;
    const ask = S.loaded !== false ? askCondDay(byDayMap(S.drinks)) : null;
    const td = !ask && S.tagDay && S.conditions.has(S.tagDay) ? S.tagDay : null;
    box.hidden = !ask && !td;
    box.innerHTML = ask ? `<div class="card ask-card cal-ask"><p class="ask-q">二日酔い<small>${mdk(ask)}（${wdk(ask)}）の翌朝</small></p>${condChips(ask)}</div>`
      : td ? `<div class="card ask-card cal-ask"><p class="ask-q">二日酔い：${HANG[S.conditions.get(td)]}<small>${mdk(td)}（${wdk(td)}）の翌朝</small><button type="button" class="rb-close tag-close" data-tag-close aria-label="閉じる">×</button></p>${condTagsHtml(td)}</div>` : '';
  }
  // 飲むペース：最初の記録から最後の記録まで（最後の1杯は30分として足す）。記録が1回だけの日は出さない
  const PACE_FAST_G = 15; // 1時間に中ジョッキ1杯ほど
  function paceOf(v) {
    if (!v || !(v.g > 0)) return null;
    const ts = v.items.filter((r) => alc(r) > 0).map((r) => r._d.getTime());
    if (ts.length < 2) return null;
    const span = (Math.max(...ts) - Math.min(...ts)) / 3600e3;
    if (span < 0.25) return null;
    const h = span + 0.5;
    return { h, perH: v.g / h };
  }
  // 今飲んでいる日のペースが速めなら、記録したときに一言（1日1回まで）
  function paceTip(day) {
    if (day !== todayKey()) return '';
    const v = byDayMap(S.drinks).get(day);
    const pc = paceOf(v);
    if (!pc || pc.perH < PACE_FAST_G) return '';
    const last = Math.max(...v.items.map((r) => r._d.getTime()));
    if (Date.now() - last > 3 * 3600e3) return '';
    const key = 'pintfit:paceTip:' + (S.user ? S.user.id : '');
    try { if (localStorage.getItem(key) === day) return ''; localStorage.setItem(key, day); } catch (_) { /* なくてもよい */ }
    track('pace_tip');
    return `（1時間あたり ${fmtG(pc.perH)} と速めなので、少しゆっくりめに）`;
  }
  const fmtHours = (h) => { const t = Math.round(h * 6) * 10, hh = Math.floor(t / 60), mm = t % 60; return hh ? `${hh}時間${mm ? mm + '分' : ''}` : `${mm}分`; };
  // 曜日ごとの飲んだ日の割合（直近12週）
  function weekdayHtml(map) {
    const today = todayKey();
    const first = ymd(startDay());
    const from = addDays(today, -83);
    const c = Array.from({ length: 7 }, () => ({ n: 0, d: 0, g: 0 }));
    for (let k = from < first ? first : from; k <= today; k = addDays(k, 1)) {
      if (k === today && !countToday()) continue;
      const w = (parseYmd(k).getDay() + 6) % 7; // 月曜 = 0
      const v = map.get(k);
      c[w].n++;
      if (v && v.g > 0) { c[w].d++; c[w].g += v.g; }
    }
    if (c.some((x) => x.n < 2)) return '';
    const rate = c.map((x) => x.d / x.n);
    const order = [0, 1, 2, 3, 4, 5, 6];
    const most = order.slice().sort((a, b) => rate[b] - rate[a])[0];
    const least = order.slice().sort((a, b) => rate[a] - rate[b] || c[a].g - c[b].g)[0];
    const names = ['月', '火', '水', '木', '金', '土', '日'];
    let html = '<h2 class="sec-title">曜日ごと</h2><div class="card health-card">'
      + '<div class="wd-bars">' + c.map((x, i) => `<span class="${i === least ? 'least' : i === most ? 'most' : ''}"><i style="height:${Math.round(rate[i] * 70)}px"></i><b>${Math.round(rate[i] * 100)}%</b>${names[i]}</span>`).join('') + '</div>';
    if (rate[most] > rate[least]) {
      html += `<div class="h-row"><span>飲むことが多い</span><b>${names[most]}曜</b><small>${c[most].n}回のうち ${c[most].d}回</small></div>`
        + `<div class="h-row"><span>休肝日にしやすい</span><b>${names[least]}曜</b><small>${c[least].n}回のうち ${c[least].n - c[least].d}回が休肝日</small></div>`;
      const dow = (least + 1) % 7; // 日曜 = 0 にそろえる
      if (!freeWdays().includes(dow)) html += `<p class="h-foot"><button type="button" class="link-btn" data-plan-wd="${dow}">${names[least]}曜を休肝日の曜日にする</button></p>`;
    }
    return html + '<p class="h-note small">直近12週で、飲んだ日の割合です（休肝日を決めるときの参考に）</p></div>';
  }
  // その日に休肝日の予定にしていた曜日（曜日を変えた記録があればそれで、なければ今の曜日）
  function wdaysOn(day) {
    if (!S.freePlans || !S.freePlans.length) return freeWdays();
    let w = [];
    S.freePlans.forEach((x) => { if (x.from_day <= day) w = (x.wdays || []).map(Number); });
    return w;
  }
  // 曜日を変えたら、その日からの曜日を残す（はじめて残すときは、それまでの曜日を記録の始めから残す）
  async function recordPlan(prev, next) {
    if (!S.ready.freePlans || prev.slice().sort().join() === next.slice().sort().join()) return;
    const rows = [];
    if (!S.freePlans.length && prev.length) rows.push({ user_id: S.user.id, from_day: ymd(startDay()), wdays: prev });
    rows.push({ user_id: S.user.id, from_day: todayKey(), wdays: next });
    const { error } = await sb.from('free_wday_plans').upsert(rows, { onConflict: 'user_id,from_day' });
    if (error) return;
    rows.forEach((r) => { S.freePlans = S.freePlans.filter((x) => x.from_day !== r.from_day).concat(r); });
    S.freePlans.sort((a, b) => (a.from_day < b.from_day ? -1 : 1));
  }
  // 休肝日の予定の曜日に、予定どおり休めたか（その期間の、記録を始めた日から昨日まで）
  function planStats(y, m) {
    const o = { n: 0, ok: 0 };
    const map = byDayMap(S.drinks);
    const first = ymd(startDay());
    const today = todayKey();
    const end = m < 0 ? ymd(new Date(y + 1, 0, 1)) : ymd(new Date(y, m + 1, 1));
    for (let k = m < 0 ? ymd(new Date(y, 0, 1)) : ymd(new Date(y, m, 1)); k < end && k <= today; k = addDays(k, 1)) {
      if (k < first || (k === today && !countToday())) continue;
      if (!wdaysOn(k).includes(parseYmd(k).getDay())) continue;
      o.n++;
      const v = map.get(k);
      if (!(v && v.g > 0)) o.ok++;
    }
    return o;
  }
  // 昨日が休肝日の予定の曜日で、飲まずに過ごせたら、アプリを開いたときに一言（1日1回）
  function freeDoneTip() {
    if (!S.user || !S.loaded || !S.profile || S.offlineView) return;
    const y = addDays(todayKey(), -1);
    if (y < ymd(startDay()) || !wdaysOn(y).includes(parseYmd(y).getDay())) return;
    const v = byDayMap(S.drinks).get(y);
    if (v && v.g > 0) return;
    const key = 'pintfit:freeDone:' + S.user.id;
    try { if (localStorage.getItem(key) === y) return; localStorage.setItem(key, y); } catch (_) { return; }
    track('free_done');
    toast(`昨日（${wdk(y)}）は予定どおり休肝日でした`);
  }
  // 休肝日が何日続いているか、休肝日の目標を何週続けられたか
  function freeStreakHtml(map, ws, w, fg, first) {
    const today = todayKey();
    let run = 0;
    for (let k = countToday() ? today : addDays(today, -1); k >= first; k = addDays(k, -1)) {
      const v = map.get(k);
      if (v && v.g > 0) break;
      run++;
    }
    // 先週までに続けて目標を達成した週の数
    let prev = 0;
    for (let s = addDays(ws, -7); s >= first; s = addDays(s, -7)) {
      const r = rangeStats(map, s, addDays(s, 6));
      if (r.days < 7 || r.freeDays < fg) break;
      prev++;
    }
    let html = '';
    if (run >= 2) html += `<div class="h-row streak"><span>休肝日の連続</span><b>${run}日目</b><small>${run >= 7 ? '体がしっかり休めています' : '続いています'}</small></div>`;
    if (w.freeDays >= fg && prev >= 1) html += `<div class="h-row streak"><span>休肝日の目標（週${fg}日）</span><b>${prev + 1}週連続</b><small>今週も達成</small></div>`;
    // 今週の残りの日で、まだ目標に届くときだけ出す
    const from = countToday() ? addDays(today, 1) : today;
    let rem = 0;
    for (let k = from; k <= addDays(ws, 6); k = addDays(k, 1)) rem++;
    if (w.freeDays < fg && prev >= 1 && rem >= fg - w.freeDays) html += `<div class="h-row streak"><span>休肝日の目標（週${fg}日）</span><b>${prev}週連続中</b><small>今週あと${fg - w.freeDays}日で${prev + 1}週になります</small></div>`;
    return html;
  }
  // 二日酔いの日にあったこと
  const COND_TAGS = ['寝不足', '空きっ腹', 'ちゃんぽん', '水をあまり飲まなかった', '疲れていた'];
  function condTagsHtml(day) {
    const info = S.condInfo.get(day) || { tags: [], memo: '' };
    return `<div class="cond-tags"><p>あったこと（いくつでも・なくてもよい）</p><div class="chips">`
      + COND_TAGS.map((t) => `<button type="button" class="chip${info.tags.includes(t) ? ' on' : ''}" data-ctag="${day}" data-tag="${t}">${t}</button>`).join('')
      + `</div><input type="text" class="cond-memo" data-cmemo="${day}" maxlength="100" placeholder="ひとこと（例：ほとんど食べずに飲んだ）" value="${esc(info.memo)}"></div>`;
  }
  async function saveCondInfo(day, patch) {
    const prev = S.condInfo.get(day) || { tags: [], memo: '' };
    S.condInfo.set(day, { ...prev, ...patch });
    const { error } = await sb.from('day_conditions').update({ ...patch, updated_at: new Date().toISOString() }).eq('day', day);
    if (error) { S.condInfo.set(day, prev); toast(msg(error)); return false; }
    return true;
  }
  document.addEventListener('click', async (ev) => {
    if (ev.target.closest('[data-tag-close]')) { S.tagDay = null; renderAskBanner(); return; }
    const b = ev.target.closest('[data-ctag]');
    if (!b || !S.user) return;
    const day = b.dataset.ctag, t = b.dataset.tag;
    const cur = (S.condInfo.get(day) || { tags: [] }).tags;
    const tags = cur.includes(t) ? cur.filter((x) => x !== t) : cur.concat(t);
    $$(`[data-ctag="${day}"][data-tag="${t}"]`).forEach((x) => x.classList.toggle('on', tags.includes(t)));
    if (await saveCondInfo(day, { tags })) track('cond_tag');
    else $$(`[data-ctag="${day}"][data-tag="${t}"]`).forEach((x) => x.classList.toggle('on', cur.includes(t)));
  });
  document.addEventListener('change', async (ev) => {
    const i = ev.target.closest('[data-cmemo]');
    if (!i || !S.user) return;
    const memo = i.value.trim().slice(0, 100);
    if (await saveCondInfo(i.dataset.cmemo, { memo })) toast('メモを残しました');
  });
  // 二日酔いの日にあったことの数
  function condTagSumHtml(logs) {
    const bad = logs.filter((x) => x.hv >= 1);
    const cnt = new Map();
    bad.forEach((x) => ((S.condInfo.get(x.k) || {}).tags || []).forEach((t) => cnt.set(t, (cnt.get(t) || 0) + 1)));
    if (!cnt.size) return '';
    let html = `<h4 class="cr-h">二日酔いの日にあったこと</h4>`
      + Array.from(cnt).sort((a, b) => b[1] - a[1]).map(([t, n]) => `<div class="h-row"><span>${esc(t)}</span><b>${n}日</b><small>二日酔いの日 ${bad.length}日のうち</small></div>`).join('');
    // あったことをつけた日があるとき：その日と、ほかの日で二日酔いの割合をくらべる（量の平均も並べる）
    const tagged = logs.filter((x) => ((S.condInfo.get(x.k) || {}).tags || []).length || ((S.condInfo.get(x.k) || {}).memo || ''));
    if (tagged.length) {
      const has = (x, t) => ((S.condInfo.get(x.k) || {}).tags || []).includes(t);
      const avgG = (a) => a.reduce((s, x) => s + x.v.g, 0) / a.length;
      const cmp = COND_TAGS.map((t) => ({ t, a: logs.filter((x) => has(x, t)), b: logs.filter((x) => !has(x, t)) }))
        .filter((r) => r.a.length >= 2 && r.b.length >= 2);
      if (cmp.length) {
        html += `<h4 class="cr-h">あったことごとの二日酔い</h4>` + cmp.map((r) => {
          const ra = Math.round(r.a.filter((x) => x.hv >= 1).length / r.a.length * 100), rb = Math.round(r.b.filter((x) => x.hv >= 1).length / r.b.length * 100);
          return `<div class="cr-cmp">`
            + `<div class="h-row"><span>${esc(r.t)}の日</span><b>${ra}%</b><small>${r.a.length}日・平均 ${fmtG(avgG(r.a))}</small></div>`
            + `<div class="h-row"><span>ほかの日</span><b>${rb}%</b><small>${r.b.length}日・平均 ${fmtG(avgG(r.b))}</small></div></div>`;
        }).join('');
      }
    }
    return html;
  }
  // 翌朝の体調の記録から、その人が二日酔いになりやすくなる量（はっきりしないときは null）
  function condLogsOf(map) {
    return Array.from(S.conditions, ([k, hv]) => ({ k, hv, v: map.get(k) })).filter((x) => x.v && x.v.g > 0);
  }
  function condBins(logs) {
    return COND_BINS.map(([lo, hi, label]) => ({ lo, label, list: logs.filter((x) => x.v.g >= lo && x.v.g < hi) })).filter((b) => b.list.length);
  }
  function condEdge(logs) {
    if (logs.length < COND_MIN) return null;
    const rate = (a) => a.filter((x) => x.hv >= 1).length / a.length;
    const bins = condBins(logs);
    // ここから上で二日酔いが多くなる量（2日以上あって、半分以上が二日酔いになったいちばん少ない量の区切り）
    const e = bins.find((b) => b.lo > 0 && b.list.length >= 2 && rate(b.list) >= 0.5 && bins.filter((x) => x.lo >= b.lo).every((x) => x.list.length < 2 || rate(x.list) >= 0.5));
    return e ? e.lo : null;
  }

  // 量・お酒・時間ごとに、二日酔いになった日の割合を出す
  const COND_MIN = 5;
  const COND_BINS = [[0, 20, '20gまで'], [20, 40, '20〜40g'], [40, 60, '40〜60g'], [60, 100, '60〜100g'], [100, Infinity, '100g〜']];
  function condRelHtml(logs) {
    if (!logs.length) return '<div class="card health-card"><p class="h-note">飲んだ翌朝の体調を記録すると、ここに出ます</p></div>';
    const yes = logs.filter((x) => x.hv >= 1);
    const minG = yes.length ? Math.min(...yes.map((x) => x.v.g)) : 0;
    const sum = `<p class="cr-sum">記録した日 ${logs.length}日（うち二日酔い ${yes.length}日）${yes.length ? `・二日酔いした最少の量 ${fmtG(minG)}` : ''}</p>`;
    if (logs.length < COND_MIN) {
      return `<div class="card health-card cond-rel">${sum}<p class="h-note">あと${COND_MIN - logs.length}日分あると、何gから二日酔いになりやすいか、お酒ごとの違いが見えてきます</p>${condTagSumHtml(logs)}</div>`;
    }
    const rate = (a) => a.filter((x) => x.hv >= 1).length / a.length;
    const rowsHtml = (rows) => rows.map((r) => {
      const hit = r.list.filter((x) => x.hv >= 1).length, hard = r.list.filter((x) => x.hv >= 2).length;
      const p = Math.round((hit / r.list.length) * 100);
      return `<div class="cr-row"><div class="cr-top"><span>${esc(r.label)}</span><b>${p}%</b></div>`
        + `<span class="cr-track" aria-hidden="true"><i class="cr-hard" style="width:${(hard / r.list.length) * 100}%"></i><i style="width:${((hit - hard) / r.list.length) * 100}%"></i></span>`
        + `<small>${r.list.length}日のうち ${hit}日${hard ? `（つらい以上 ${hard}日）` : ''}</small></div>`;
    }).join('');
    // 量ごと
    const bins = condBins(logs);
    const edge = condEdge(logs);
    let html = '<div class="card health-card cond-rel">';
    html += (edge
      ? `<p class="cr-lead"><b>${edge}g</b> を超えると、二日酔いになりやすい<small>中ジョッキ ${Math.round(edge / 14 * 10) / 10}杯ほど・${edge}g までなら翌朝も元気なことが多いです</small></p>`
      : `<p class="cr-lead">量による違いは、まだはっきりしません</p>`) + sum;
    html += '<p class="cr-key"><span><i></i>軽い</span><span><i class="cr-hard"></i>つらい・ひどい</span></p>';
    html += '<h4 class="cr-h">量ごとの二日酔い</h4>' + rowsHtml(bins);
    // お酒ごと（その日にいちばん多く飲んだお酒）
    const byKind = new Map();
    logs.forEach((x) => {
      const g = new Map();
      x.v.items.forEach((r) => g.set(r.kind, (g.get(r.kind) || 0) + alc(r)));
      const main = Array.from(g).sort((a, b) => b[1] - a[1])[0][0];
      if (!byKind.has(main)) byKind.set(main, []);
      byKind.get(main).push(x);
    });
    const kinds = Array.from(byKind, ([label, list]) => ({ label, list })).filter((r) => r.list.length >= 2).sort((a, b) => b.list.length - a.list.length);
    if (kinds.length >= 2) html += '<h4 class="cr-h">お酒ごと（その日いちばん多く飲んだもの）</h4>' + rowsHtml(kinds);
    // お酒ごとのあなたの目安（そのお酒の日が5日以上あって、量の違いがはっきりしたもの）を、いつもの1杯で数える
    const mine = kinds.map((r) => ({ label: r.label, e: condEdge(r.list) })).filter((r) => r.e).map((r) => {
      const ds = S.drinks.filter((d) => d.kind === r.label && alc(d) > 0);
      const mid = (a) => { a.sort((x, y) => x - y); return a.length ? a[Math.floor(a.length / 2)] : 0; };
      const one = mid(ds.map((d) => alc(d) / (Number(d.cups) || 1)));
      // 少なめに言うため、0.5杯きざみで切り捨てる
      return { ...r, ml: mid(ds.map((d) => Number(d.volume_ml) || 0)), cups: one ? Math.floor((r.e / one) * 2) / 2 : 0 };
    });
    if (mine.length) {
      html += '<h4 class="cr-h">お酒ごとのあなたの目安</h4><div class="cr-mine">' + mine.map((r) => `<div class="h-row"><span>${esc(r.label)}</span><b>${r.cups ? `${r.cups}杯まで` : `${r.e}g まで`}</b><small>${r.e}g・いつもの1杯${r.ml ? `（${r.ml}ml）` : ''}で数えています</small></div>`).join('') + '</div>';
    }
    // 飲むペース
    const paced = logs.map((x) => ({ x, pc: paceOf(x.v) })).filter((o) => o.pc);
    const slow = paced.filter((o) => o.pc.perH < PACE_FAST_G).map((o) => o.x), fast = paced.filter((o) => o.pc.perH >= PACE_FAST_G).map((o) => o.x);
    if (slow.length >= 2 && fast.length >= 2) html += '<h4 class="cr-h">飲むペース</h4>' + rowsHtml([{ label: `ゆっくり（1時間 ${PACE_FAST_G}g まで）`, list: slow }, { label: `速め（1時間 ${PACE_FAST_G}g より多い）`, list: fast }]);
    // 遅くまで飲んだ日（最後の1杯が0時を過ぎたか）
    const late = logs.filter((x) => x.v.items.some((r) => r._d.getHours() < DAY_START_H));
    const early = logs.filter((x) => !late.includes(x));
    if (late.length >= 2 && early.length >= 2) html += '<h4 class="cr-h">飲み終わった時間</h4>' + rowsHtml([{ label: '0時より前', list: early }, { label: '0時を過ぎた', list: late }]);
    return html + condTagSumHtml(logs) + '<p class="h-note small">翌日の体調を記録した日だけで数えています</p></div>';
  }

  function renderHealth() {
    const map = byDayMap(S.drinks);
    const today = todayKey();
    const p = prof();
    let html = '';

    // 飲んだ次の日の体調をたずねる（3日以内で、まだ入れていない日）
    const drankDays = Array.from(map.keys()).filter((k) => k <= today && map.get(k).g > 0).sort();
    const ask = askCondDay(map);
    const myEdge = condEdge(condLogsOf(map));
    if (ask) {
      html += `<div class="card health-card ask-card"><p class="ask-q">二日酔い<small>${mdk(ask)}（${wdk(ask)}）の翌朝</small></p>${condChips(ask)}</div>`;
    }

    // ヘルスケアに送る（今日の分）
    html += hkBoxHtml(today, map.get(today));

    // 体からアルコールが抜ける目安
    const lastDay = drankDays[drankDays.length - 1];
    if (lastDay && lastDay >= addDays(today, -1)) {
      const v = map.get(lastDay);
      if (!weightNow()) {
        html += '<div class="card health-card"><div class="h-row"><span>アルコールが抜ける時刻</span><button type="button" class="link-btn" id="healthEdit2">体重を入力</button></div></div>';
      } else {
        const end = clearTime(v);
        if (end && end > new Date()) {
          const ed = ymd(end) === ymd(new Date()) ? '今日' : `${end.getMonth() + 1}/${end.getDate()}`;
          html += '<div class="card health-card">'
            + `<div class="h-row"><span>アルコールが抜ける時刻</span><b>${ed} ${hm(end)}ごろ</b><small>${mdk(lastDay)} ${fmtG(v.g)}・体重 ${weightNow()}kg から計算</small></div>`
            + '<p class="h-note">個人差があるので、運転の判断には使わないでください</p></div>';
        }
      }
    }

    // 今週
    const ws = mondayOf(today);
    const w = rangeStats(map, ws, addDays(ws, 6));
    const goal = WEEK_GUIDE_G;
    const fg = freeGoal();
    const first = ymd(startDay());
    const left = goal - w.g;
    html += `<h2 class="sec-title">今週　${mdk(ws)}〜${mdk(addDays(ws, 6))}</h2><div class="card health-card">`
      + `<div class="h-row"><span>純アルコール</span><b>${fmtG(w.g)}</b><small>適量の目安 ${goal}g</small></div>`
      + `<div class="meter-bar"><i class="${w.g > goal ? 'over' : ''}" style="width:${goal ? Math.min(100, (w.g / goal) * 100) : 100}%"></i></div>`
      + `<p class="h-note">${left >= 0 ? `目安まで ${fmtG(left)}${left >= 14 ? `（中ジョッキ ${Math.floor(left / 14)}杯ほど）` : ''}` : `目安より ${fmtG(-left)} 多め`}</p>`
      + (myEdge ? `<div class="h-row my-edge"><span>あなたの1日の目安</span><b>${myEdge}g まで</b><small>翌朝の体調の記録から（中ジョッキ ${Math.round(myEdge / 14 * 10) / 10}杯ほど）</small></div>` : '')
      + `<div class="h-row"><span>休肝日</span><b>${w.freeDays}日</b><small>目標 ${fg}日${w.freeDays >= fg ? '・達成' : ''}</small></div>`
      + freeStreakHtml(map, ws, w, fg, first)
      + '<div class="week-dots">' + Array.from({ length: 7 }, (_, i) => {
        const k = addDays(ws, i);
        const v = map.get(k);
        const st = k > today ? 'future' : k < first ? 'none' : v && v.g > 0 ? 'drank' : k === today && !countToday() ? 'future' : 'free';
        const plan = st === 'future' && freeWdays().includes(parseYmd(k).getDay());
        return `<span class="${st}${plan ? ' plan' : ''}">${wdk(k)}<i>${st === 'free' ? '休' : st === 'drank' ? Math.round(v.g) : plan ? '予定' : ''}</i></span>`;
      }).join('') + '</div>'
      + '</div>';

    // リスクの目安（直近4週間）
    const r4 = rangeStats(map, addDays(today, -27), today);
    const avg = r4.days ? r4.g / r4.days : 0;
    const rg = riskG();
    const lv = avg >= rg ? 'high' : avg >= GUIDE_G ? 'mid' : 'low';
    const lvText = {
      high: '体への負担が大きい量です',
      mid: '適量（1日20g）より多めです',
      low: '適量（1日20g）の範囲です',
    }[lv];
    html += '<h2 class="sec-title">この4週間</h2><div class="card health-card">'
      + `<p class="risk ${lv}">${lvText}</p>`
      + `<div class="h-row"><span>1日平均</span><b>${fmtG(avg)}</b></div>`
      + `<div class="h-row"><span>60g以上の日</span><b>${r4.binge}日</b></div>`
      + `<div class="h-row"><span>休肝日（週あたり）</span><b>${r4.days ? Math.round((r4.freeDays / r4.days) * 7 * 10) / 10 : 0}日</b></div>`
      + (r4.days < 7 ? '<p class="h-note">記録が少ないため参考値です</p>' : '')
      + (p.sex ? '' : '<p class="h-note">性別を<button type="button" class="link-btn inline-link" data-health-edit>入れる</button>と、目安が性別に合います</p>')
      + '<p class="src">基準：厚生労働省 飲酒ガイドライン（1日 男性40g・女性20g）・<a href="https://pintfit.jugemes.com/keisan/" target="_blank" rel="noopener">計算のしかた</a></p></div>';

    html += weekdayHtml(map);

    // 体調と量の関係
    html += '<h2 class="sec-title">体調と量の関係</h2>' + condRelHtml(condLogsOf(map));

    html += bodySectionHtml(map);
    html += '<p class="h-foot"><button type="button" class="link-btn" data-health-edit>性別・体重・休肝日の目標を変える</button></p>';

    $('#healthBody').innerHTML = html;
  }
  $('#healthBody').addEventListener('click', (ev) => {
    if (ev.target.closest('#healthEdit2, [data-health-edit]')) openHealth();
    const pw = ev.target.closest('[data-plan-wd]');
    if (pw && S.user) planWday(Number(pw.dataset.planWd));
    if (ev.target.closest('#bodyAdd')) openBody(todayKey());
    const bd = ev.target.closest('[data-body]');
    if (bd) openBody(bd.dataset.body);
  });
  $('#hWdays').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-wd]');
    if (!b) return;
    b.classList.toggle('on');
    // 選んだ曜日の数が目標より多ければ、目標もそろえる
    const n = $$('#hWdays [data-wd].on').length;
    if (n > Number($('#hFree').value)) $('#hFree').value = String(n);
  });
  async function planWday(dow) {
    const prevW = freeWdays();
    const wd = Array.from(new Set(prevW.concat(dow)));
    const goal = Math.max(freeGoal(), wd.length);
    const { data, error } = await sb.from('profiles').upsert({ user_id: S.user.id, free_wdays: wd, goal_free_days: goal }).select().single();
    if (error) { toast(msg(error)); return; }
    S.profile = data;
    await recordPlan(prevW, wd);
    renderAll();
    track('plan_wday');
    toast(`${'日月火水木金土'[dow]}曜を休肝日の曜日にしました（夕方の通知は、健康タブのいちばん下から選べます）`);
  }
  function openHealth() {
    const p = prof();
    $('#hSex').value = p.sex || '';
    $('#hWeight').value = p.weight_kg != null ? Number(p.weight_kg) : '';
    $('#hFree').value = String(freeGoal());
    const wd = freeWdays();
    $$('#hWdays [data-wd]').forEach((b) => b.classList.toggle('on', wd.includes(Number(b.dataset.wd))));
    $('#hFreeNotify').checked = !!p.free_notify;
    $('#healthMsg').textContent = '';
    showSheet('#healthSheet');
  }
  $('#healthForm').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const m = $('#healthMsg');
    m.textContent = '';
    const wt = $('#hWeight').value.trim();
    const weight = wt === '' ? null : Math.round(Number(wt) * 10) / 10;
    if (weight !== null && !(weight >= 20 && weight <= 300)) { m.textContent = '体重は20〜300kgで入れてください'; return; }
    const btn = $('#healthSave');
    btn.disabled = true;
    const prevW = freeWdays();
    try {
      const { data, error } = await sb.from('profiles').upsert({
        user_id: S.user.id,
        sex: $('#hSex').value || null,
        weight_kg: weight,
        goal_free_days: Number($('#hFree').value),
        free_wdays: $$('#hWdays [data-wd].on').map((b) => Number(b.dataset.wd)),
        free_notify: $('#hFreeNotify').checked,
      }).select().single();
      if (error) throw error;
      S.profile = data;
      await recordPlan(prevW, freeWdays());
      closeSheets();
      renderAll();
      toast('保存しました');
    } catch (e) {
      m.textContent = msg(e);
    } finally {
      btn.disabled = false;
    }
  });


  // ---------- ヘルスケア連携（iPhone の「ショートカット」経由） ----------
  // 量は「1ドリンク＝純アルコール10g」で数える。二重に送らないよう、送った量を Supabase に保存する
  const HK_NAME = 'Pintfit記録';
  const IS_IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  const hkKey = () => `pintfit.hk.${S.user ? S.user.id : ''}`;
  // オン・オフはアカウントに保存（Safari・ホーム画面・別の端末で同じになる）
  const hkOn = () => {
    const m = S.user && S.user.user_metadata;
    if (m && typeof m.hk_on === 'boolean') return m.hk_on;
    return localStorage.getItem(hkKey() + '.on') === '1';
  };
  function hkLocal() {
    try {
      const o = JSON.parse(localStorage.getItem(hkKey() + '.sent') || '{}');
      return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'number' ? { sent: v, last: 0 } : v]));
    } catch (_) { return {}; }
  }
  async function hkSave(day, rec) {
    const prev = S.hkSent[day];
    S.hkSent[day] = rec;
    renderAll();
    if (!S.hkRemote) { localStorage.setItem(hkKey() + '.sent', JSON.stringify(S.hkSent)); return true; }
    const { error } = await sb.from('health_sent')
      .upsert({ user_id: S.user.id, day, sent_g: Math.round(rec.sent * 10) / 10, last_g: Math.round(rec.last * 10) / 10, updated_at: new Date().toISOString() }, { onConflict: 'user_id,day' });
    if (error) {
      if (prev) S.hkSent[day] = prev; else delete S.hkSent[day];
      renderAll();
      toast(msg(error));
      return false;
    }
    return true;
  }
  const drinksOf = (g) => Math.round(g) / 10; // 10g = 1ドリンク（0.1 単位）
  // 過去の日も送れる。ヘルスケアにはその日の最後の一杯の時刻で記録する（日時はショートカットの入力で渡す）
  function hkBoxHtml(day, v) {
    if (!hkOn() || !v || !(v.g > 0) || day > todayKey()) return '';
    const rec = S.hkSent[day] || { sent: 0, last: 0 };
    const rest = v.g - rec.sent;
    const undo = rec.last > 0 ? `<button type="button" class="link-btn hk-undo" data-hk-undo="${day}">未送信に戻す</button>` : '';
    const done = drinksOf(rest) < 0.1;
    const sub = done ? `送信済み ${drinksOf(rec.sent)}杯`
      : rec.sent > 0 ? `送信済み ${drinksOf(rec.sent)}杯・残り ${drinksOf(rest)}杯` : `${drinksOf(rest)}杯（10gで1杯）`;
    return `<div class="hk-box"><div class="hk-main"><span>ヘルスケア</span><small>${sub}</small></div>`
      + (done ? undo : `<button type="button" class="btn small primary" data-hk="${day}">送る</button>`)
      + '</div>' + (done ? '' : undo);
  }
  document.addEventListener('click', async (ev) => {
    const u = ev.target.closest('[data-hk-undo]');
    if (u) {
      const day = u.dataset.hkUndo;
      const rec = S.hkSent[day];
      if (!rec || !(rec.last > 0)) return;
      if (!confirm(`最後に送った ${drinksOf(rec.last)}杯を未送信に戻しますか？\nヘルスケアに記録が残っていると二重になります`)) return;
      if (await hkSave(day, { sent: Math.max(0, rec.sent - rec.last), last: 0 })) toast('戻しました');
      return;
    }
    const b = ev.target.closest('[data-hk]');
    if (!b) return;
    const day = b.dataset.hk;
    const v = byDayMap(S.drinks).get(day);
    if (!v) return;
    const rec = S.hkSent[day] || { sent: 0, last: 0 };
    const rest = v.g - rec.sent;
    const n = drinksOf(rest);
    if (!(n >= 0.1)) return;
    b.disabled = true;
    // 量はクリップボード、日時はショートカットの入力で渡す
    try { await navigator.clipboard.writeText(String(n)); } catch (_) { toast('コピーできませんでした'); b.disabled = false; return; }
    const last = new Date(Math.max(...v.items.map((r) => r._d.getTime())));
    const p2 = (x) => String(x).padStart(2, '0');
    // 0時を過ぎて飲んでいた日も、ヘルスケアでは飲んだ日の日付に入れる（23:59 にする）
    const lastKey = `${last.getFullYear()}-${p2(last.getMonth() + 1)}-${p2(last.getDate())}`;
    const when = lastKey > day ? `${day.replace(/-/g, '/')} 23:59`
      : `${last.getFullYear()}/${p2(last.getMonth() + 1)}/${p2(last.getDate())} ${p2(last.getHours())}:${p2(last.getMinutes())}`;
    // 先に「送った」と保存できたときだけ送る（保存できないと、別の端末から二重に送れてしまうため）
    if (!(await hkSave(day, { sent: rec.sent + rest, last: rest }))) { b.disabled = false; return; }
    toast('ヘルスケアに送ります');
    location.href = `shortcuts://run-shortcut?name=${encodeURIComponent(HK_NAME)}&input=text&text=${encodeURIComponent(when)}`;
  });
  $('#hkToggle').addEventListener('change', async () => {
    const on = $('#hkToggle').checked;
    localStorage.setItem(hkKey() + '.on', on ? '1' : '0');
    if (on) $('#hkHowto').open = true;
    if (S.user) S.user = { ...S.user, user_metadata: { ...(S.user.user_metadata || {}), hk_on: on } };
    renderAll();
    try {
      const { data, error } = await sb.auth.updateUser({ data: { hk_on: on } });
      if (error) toast(msg(error));
      else if (data && data.user) S.user = data.user;
    } catch (e) { toast(msg(e)); }
  });
  function paintHk() {
    $('#hkToggle').checked = hkOn();
    $('#hkToggle').disabled = !IS_IOS;
    $('#hkNotIos').hidden = IS_IOS;
  }


  // ---------- ホーム画面に追加（端末ごとの案内） ----------
  const UA = navigator.userAgent;
  const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  // ホーム画面から開いたアプリでは別タブが開けず戻れなくなるので、同じ画面で開く
  const newTab = () => (isStandalone() ? '' : ' target="_blank" rel="noopener"');
  function deviceKind() {
    if (/\bLine\//i.test(UA)) return 'line';
    if (/Instagram|FBAN|FBAV|Twitter|; wv\)/i.test(UA)) return 'inapp';
    if (IS_IOS) {
      if (/CriOS/.test(UA)) return 'ios-chrome';
      if (/FxiOS|EdgiOS/.test(UA)) return 'ios-other';
      return /iPad|Macintosh/.test(UA) ? 'ipad' : 'ios-safari';
    }
    if (/Android/.test(UA)) return /SamsungBrowser/.test(UA) ? 'android-samsung' : /Chrome/.test(UA) ? 'android-chrome' : 'android-other';
    if (/Macintosh/.test(UA) && /Safari/.test(UA) && !/Chrome|Chromium|Edg\//.test(UA)) return 'mac-safari';
    if (/Edg\//.test(UA)) return 'pc-edge';
    if (/Chrome/.test(UA)) return 'pc-chrome';
    return 'pc-other';
  }
  const KIND = deviceKind();
  const groupOf = (k) => (/^(ios|ipad)/.test(k) ? 'iphone' : /^android/.test(k) ? 'android' : /^(line|inapp)$/.test(k) ? (IS_IOS ? 'iphone' : 'android') : 'pc');
  let installEvt = null; // Android・パソコンの Chrome / Edge では、ボタン1つで追加できる
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; paintA2hs(); });
  window.addEventListener('appinstalled', () => { installEvt = null; localStorage.setItem('pintfit.a2hs.closed', '1'); paintA2hs(); toast('ホーム画面に追加しました'); });

  const SHARE_ICON = '<span class="ico" aria-label="共有ボタン">□↑</span>';
  const GUIDES = {
    'ios-safari': { title: 'iPhone の Safari', steps: [
      `画面の下（または上）にある共有ボタン ${SHARE_ICON} を押す（見当たらないときは「…」から「共有」）`,
      '少し下にスクロールして「ホーム画面に追加」',
      '右上の「追加」を押す',
    ] },
    'ipad': { title: 'iPad の Safari', steps: [
      `右上の共有ボタン ${SHARE_ICON} を押す`,
      '「ホーム画面に追加」',
      '右上の「追加」を押す',
    ] },
    'ios-chrome': { title: 'iPhone の Chrome', steps: [
      `アドレスバーの右にある共有ボタン ${SHARE_ICON} を押す`,
      '「ホーム画面に追加」（見当たらなければ「その他」から）',
      '右上の「追加」を押す',
    ] },
    'ios-other': { title: 'iPhone', steps: [
      'このページを Safari で開く',
      `共有ボタン ${SHARE_ICON} から「ホーム画面に追加」`,
      '右上の「追加」を押す',
    ] },
    'android-chrome': { title: 'Android の Chrome', steps: [
      '右上の「︙」を押す',
      '「ホーム画面に追加」または「アプリをインストール」',
      '「インストール」を押す',
    ] },
    'android-samsung': { title: 'Galaxy の Samsung Internet', steps: [
      '下の「≡」を押す',
      '「ページを追加」→「ホーム画面」',
      '「追加」を押す',
    ] },
    'android-other': { title: 'Android', steps: [
      'このページを Chrome で開く',
      '右上の「︙」から「ホーム画面に追加」',
      '「インストール」を押す',
    ] },
    'pc-chrome': { title: 'パソコンの Chrome', steps: [
      'アドレスバーの右にある「インストール」のアイコンを押す',
      '見当たらないときは、右上の「︙」→「キャスト、保存、共有」→「ページをアプリとしてインストール」',
      '「インストール」を押す',
    ] },
    'pc-edge': { title: 'パソコンの Edge', steps: [
      '右上の「…」→「アプリ」→「このサイトをアプリとしてインストール」',
      '「インストール」を押す',
    ] },
    'mac-safari': { title: 'Mac の Safari', steps: [
      'メニューバーの「ファイル」→「Dock に追加」',
      '「追加」を押す',
    ] },
    'pc-other': { title: 'パソコン', steps: [
      'このページを Chrome か Edge で開く',
      'アドレスバーの右にある「インストール」のアイコンを押す',
    ] },
  };
  const DEV_GUIDES = { iphone: ['ios-safari', 'ios-chrome', 'ipad'], android: ['android-chrome', 'android-samsung'], pc: ['pc-chrome', 'pc-edge', 'mac-safari'] };
  let a2hsDev = groupOf(KIND);

  function guideHtml(k, mine) {
    const g = GUIDES[k];
    return `<div class="a2hs-guide${mine ? ' mine' : ''}"><p class="a2hs-title">${g.title}${mine ? '<small>この端末</small>' : ''}</p>`
      + `<ol class="steps">${g.steps.map((x) => `<li>${x}</li>`).join('')}</ol></div>`;
  }
  function renderA2hs() {
    $$('#a2hsDevs [data-dev]').forEach((b) => b.classList.toggle('on', b.dataset.dev === a2hsDev));
    let html = '';
    if (isStandalone()) html += '<p class="a2hs-done">ホーム画面から開いています</p>';
    if (KIND === 'line' || KIND === 'inapp') {
      html += `<div class="a2hs-warn"><p><b>${KIND === 'line' ? 'LINE' : 'アプリ'}の中では追加できません</b><br>Safari か Chrome で開いてください</p>`
        + (KIND === 'line' ? `<a class="btn primary wide link-as-btn" href="${APP_URL}?openExternalBrowser=1">ブラウザで開く</a>` : '<p>メニューの「ブラウザで開く」から開けます</p>')
        + '</div>';
    }
    if (installEvt && a2hsDev === groupOf(KIND)) {
      html += '<button type="button" class="btn primary wide" id="a2hsInstall">インストール</button>';
    }
    const mine = DEV_GUIDES[a2hsDev].includes(KIND) ? KIND : null;
    const list = mine ? [mine].concat(DEV_GUIDES[a2hsDev].filter((k) => k !== mine)) : DEV_GUIDES[a2hsDev];
    html += list.map((k) => guideHtml(k, k === mine)).join('');
    $('#a2hsBody').innerHTML = html;
  }
  function openA2hs() {
    a2hsDev = groupOf(KIND);
    renderA2hs();
    showSheet('#a2hsSheet');
  }
  function paintA2hs() {
    const closed = localStorage.getItem('pintfit.a2hs.closed') === '1';
    $('#a2hsBanner').hidden = isStandalone() || closed || !$('#guideBanner').hidden;
    $$('.a2hs-link').forEach((b) => { b.hidden = isStandalone(); });
    $('#a2hsState').textContent = isStandalone() ? 'ホーム画面から開いています' : '';
    $('#a2hsState').hidden = !isStandalone();
    if (!$('#a2hsSheet').hidden) renderA2hs();
  }
  document.addEventListener('click', async (ev) => {
    if (ev.target.closest('[data-a2hs-open]')) { openA2hs(); return; }
    const d = ev.target.closest('#a2hsDevs [data-dev]');
    if (d) { a2hsDev = d.dataset.dev; renderA2hs(); return; }
    if (ev.target.closest('#a2hsInstall') && installEvt) {
      const e = installEvt;
      installEvt = null;
      e.prompt();
      try { await e.userChoice; } catch (_) { /* 何もしない */ }
      paintA2hs();
    }
  });
  $('#a2hsClose').addEventListener('click', () => {
    localStorage.setItem('pintfit.a2hs.closed', '1');
    paintA2hs();
    toast('設定からも開けます');
  });
  paintA2hs();

  // ---------- 集計 ----------
  $$('[data-stat]').forEach((b) => b.addEventListener('click', () => {
    S.statMode = b.dataset.stat;
    $$('[data-stat]').forEach((x) => x.classList.toggle('on', x === b));
    renderStats();
  }));
  $('#statPrev').addEventListener('click', () => moveStat(-1));
  $('#statNext').addEventListener('click', () => moveStat(1));
  function moveStat(n) {
    if (S.statMode === 'year') S.statY += n;
    else { const d = new Date(S.statY, S.statM + n, 1); S.statY = d.getFullYear(); S.statM = d.getMonth(); }
    renderStats();
  }

  // ---------- 月のふりかえり ----------
  function monthSummary(y, m) { return rangeSummary(y, m, new Date(y, m, 1), new Date(y, m + 1, 1)); }
  function yearSummary(y) { return rangeSummary(y, -1, new Date(y, 0, 1), new Date(y + 1, 0, 1)); }
  function rangeSummary(y, m, start, end) {
    const sk = ymd(start), ek = ymd(end);
    const list = S.drinks.filter((r) => r._day >= sk && r._day < ek);
    const days = trackedDays(start, end);
    const map = byDayMap(list);
    let g = 0, ml = 0, dDays = 0, wins = 0, binge = 0, top = null;
    list.forEach((r) => { g += alc(r); ml += vol(r); });
    map.forEach((v, day) => {
      if (v.g > 0) dDays++;
      if (reachedLine(v.g)) wins++;
      if (v.g >= BINGE_G) binge++;
      if (v.g > 0 && (!top || v.g > top.g)) top = { day, g: v.g };
    });
    // 休肝日がいちばん長く続いたところ（記録を始めた日から今日まで）
    let run = 0, best = 0;
    const first = startDay();
    const s0 = start > first ? start : first;
    for (let i = 0; i < days; i++) {
      const k = ymd(new Date(s0.getFullYear(), s0.getMonth(), s0.getDate() + i));
      const v = map.get(k);
      if (v && v.g > 0) run = 0; else { run++; best = Math.max(best, run); }
    }
    const kinds = new Map();
    list.forEach((r) => { if (alc(r) > 0) kinds.set(r.kind, (kinds.get(r.kind) || 0) + alc(r)); });
    const topKind = Array.from(kinds).sort((a, b) => b[1] - a[1])[0];
    // よく行ったお店（行った日の数）と、この月にはじめて行ったお店
    const firstVisit = new Map();
    S.drinks.forEach((r) => { const k = keyOf(r.place); if (k && !HOME_RE.test(r.place.trim()) && (!firstVisit.has(k) || r._day < firstVisit.get(k))) firstVisit.set(k, r._day); });
    const placeDays = new Map();
    list.forEach((r) => {
      const k = keyOf(r.place);
      if (!k || HOME_RE.test(r.place.trim())) return;
      let v = placeDays.get(k);
      if (!v) { v = { name: r.place, days: new Set() }; placeDays.set(k, v); }
      v.days.add(r._day);
    });
    const topPlace = Array.from(placeDays.values()).sort((a, b) => b.days.size - a.days.size)[0];
    let newPlaces = 0;
    placeDays.forEach((v, k) => { if (firstVisit.get(k) >= sk) newPlaces++; });
    return {
      y, m, list, days, g, ml, dDays, rest: Math.max(0, days - dDays), wins, binge, top, best,
      week: days ? (g / days) * 7 : 0,
      plan: planStats(y, m),
      cond: (() => { let n = 0, ok = 0; map.forEach((v, day) => { if (v.g > 0 && S.conditions.has(day)) { n++; if (!S.conditions.get(day)) ok++; } }); return { n, ok }; })(),
      topKind: topKind ? topKind[0] : '', topPlace: topPlace ? { name: topPlace.name, days: topPlace.days.size } : null, newPlaces,
      done: end <= parseYmd(todayKey()), places: placeDays.size,
      months: Array.from({ length: 12 }, (_, i) => { const a = ymd(new Date(y, i, 1)), b = ymd(new Date(y, i + 1, 1)); let t = 0; map.forEach((v, k) => { if (k >= a && k < b) t += v.g; }); return t; }),
    };
  }
  function reviewHtml(y, m) {
    const r = monthSummary(y, m);
    if (!r.list.length) return '';
    const p = monthSummary(m ? y : y - 1, m ? m - 1 : 11);
    let comp = '';
    if (p.days && p.list.length) {
      const d = Math.round(r.week - p.week);
      comp = d === 0 ? '先月と同じくらい' : `先月より ${Math.abs(d)}g ${d < 0 ? '少なめ' : '多め'}`;
    }
    const rows = [
      ['1週間あたり', `${fmtG(r.week)}${comp ? `<small>${comp}</small>` : ''}`],
      [`適量の目安（週${WEEK_GUIDE_G}g）`, r.week <= WEEK_GUIDE_G ? '範囲内' : `${Math.round(r.week - WEEK_GUIDE_G)}g 多め`],
      r.cond.n ? ['翌朝の体調', `二日酔いなし ${r.cond.ok}日<small>体調を記録した ${r.cond.n}日のうち${p.cond.n ? `（先月 ${p.cond.n}日のうち ${p.cond.ok}日）` : ''}</small>`] : null,
      r.plan.n ? ['休肝日の予定の日', `${r.plan.ok}日 休めた<small>予定の日 ${r.plan.n}日のうち</small>`] : null,
      r.top ? ['いちばん飲んだ日', `${mdOf(parseYmd(r.top.day))}<small>ビール ${fmtMl(beerMl(r.top.g))} ぶん</small>`] : null,
      ['休肝日の連続', r.best ? `いちばん長くて ${r.best}日` : 'なし'],
      r.binge ? ['たくさん飲んだ日（60g以上）', `${r.binge}日`] : null,
      r.topKind ? ['よく飲んだお酒', esc(r.topKind)] : null,
      r.topPlace ? ['よく行ったお店', `${esc(r.topPlace.name)}<small>${r.topPlace.days}日</small>`] : null,
      r.newPlaces ? ['はじめてのお店', `${r.newPlaces}軒`] : null,
    ].filter(Boolean);
    return `<div class="card review"><div class="rv-head"><b>${m + 1}月のふりかえり${r.done ? '' : '<small>ここまで</small>'}</b>`
      + `<button type="button" class="link-btn" data-review-img="${y}-${m}">画像にする</button></div>`
      + `<dl>${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl></div>`;
  }
  function yearReviewHtml(y) {
    const r = yearSummary(y);
    if (!r.list.length) return '';
    const p = yearSummary(y - 1);
    const mi = r.months.indexOf(Math.max(...r.months));
    const rows = [
      ['純アルコール', `${fmtG(r.g)}<small>ビール ${fmtMl(beerMl(r.g))} ぶん</small>`],
      ['1週間あたり', `${fmtG(r.week)}${p.list.length && p.days ? `<small>去年は ${fmtG(p.week)}</small>` : ''}`],
      [`適量の目安（週${WEEK_GUIDE_G}g）`, r.week <= WEEK_GUIDE_G ? '範囲内' : `${Math.round(r.week - WEEK_GUIDE_G)}g 多め`],
      ['飲んだ日・休肝日', `${r.dDays}日・${r.rest}日`],
      ['休肝日の連続', r.best ? `いちばん長くて ${r.best}日` : 'なし'],
      r.cond.n ? ['翌朝の体調', `二日酔いなし ${r.cond.ok}日<small>体調を記録した ${r.cond.n}日のうち</small>`] : null,
      r.plan.n ? ['休肝日の予定の日', `${r.plan.ok}日 休めた<small>予定の日 ${r.plan.n}日のうち</small>`] : null,
      r.months[mi] > 0 ? ['いちばん飲んだ月', `${mi + 1}月<small>${fmtG(r.months[mi])}</small>`] : null,
      r.top ? ['いちばん飲んだ日', `${mdOf(parseYmd(r.top.day))}<small>ビール ${fmtMl(beerMl(r.top.g))} ぶん</small>`] : null,
      r.topKind ? ['よく飲んだお酒', esc(r.topKind)] : null,
      r.topPlace ? ['よく行ったお店', `${esc(r.topPlace.name)}<small>${r.topPlace.days}日</small>`] : null,
      r.places ? ['行ったお店', `${r.places}軒<small>うち はじめて ${r.newPlaces}軒</small>`] : null,
    ].filter(Boolean);
    return `<div class="card review year-review"><div class="rv-head"><b>${y}年のまとめ${r.done ? '' : '<small>ここまで</small>'}</b>`
      + `<button type="button" class="link-btn" data-review-img="${y}-y">画像にする</button></div>`
      + `<dl>${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl></div>`;
  }
  // 画像にして保存・共有（写真に残したり、友達に送ったりする用）
  async function reviewImage(y, m) {
    const r = m < 0 ? yearSummary(y) : monthSummary(y, m);
    const c = document.createElement('canvas');
    const W = 1080, H = 1350;
    c.width = W; c.height = H;
    const x = c.getContext('2d');
    const font = (w, px) => `${w} ${px}px "Hiragino Sans", "Hiragino Kaku Gothic ProN", "Noto Sans JP", "Yu Gothic", sans-serif`;
    x.fillStyle = '#f6efe4'; x.fillRect(0, 0, W, H);
    // 上の帯（ビールの色と泡）
    x.fillStyle = '#e39a2d'; x.fillRect(0, 0, W, 430);
    x.fillStyle = '#fff8ea'; x.fillRect(0, 410, W, 28);
    x.fillStyle = '#2a1a08';
    x.font = font(800, 44); x.fillText('Pintfit', 80, 110);
    x.font = font(700, 56); x.fillText(m < 0 ? `${y}年のまとめ${r.done ? '' : '（途中）'}` : `${y}年${m + 1}月のふりかえり${r.done ? '' : '（途中）'}`, 80, 195);
    x.font = font(800, 120); x.fillText(fmtG(r.g), 76, 388);
    x.font = font(700, 34); x.fillText('純アルコール', 84, 272);
    const rows = [
      ['飲んだ日', `${r.dDays}日`], ['休肝日', `${r.rest}日`], ['1週間あたり', fmtG(r.week)],
      ['休肝日の連続', r.best ? `${r.best}日` : 'なし'], ['WIN', `${r.wins}回`],
      ['よく飲んだお酒', r.topKind || '—'], ['よく行ったお店', r.topPlace ? r.topPlace.name : '—'],
    ];
    let yy = 540;
    rows.forEach(([k, v]) => {
      x.fillStyle = '#7a6a58'; x.font = font(700, 38); x.fillText(k, 80, yy);
      x.fillStyle = '#2a1a08'; x.font = font(800, 48);
      let t = v; while (x.measureText(t).width > 560 && t.length > 1) t = t.slice(0, -1);
      if (t !== v) t = t.slice(0, -1) + '…';
      x.textAlign = 'right'; x.fillText(t, W - 80, yy); x.textAlign = 'left';
      x.fillStyle = '#e6dccb'; x.fillRect(80, yy + 34, W - 160, 2);
      yy += 102;
    });
    const blob = await new Promise((res) => c.toBlob(res, 'image/png'));
    const name = m < 0 ? `pintfit-${y}.png` : `pintfit-${y}-${String(m + 1).padStart(2, '0')}.png`;
    const file = new File([blob], name, { type: 'image/png' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file] }); return; } catch (e) { if (e && e.name === 'AbortError') return; }
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
  $('#statBody').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-review-img]');
    if (!b) return;
    const [ys, ms] = b.dataset.reviewImg.split('-');
    track('review_img', ms === 'y' ? 'year' : null);
    reviewImage(Number(ys), ms === 'y' ? -1 : Number(ms));
  });
  // 月が変わったら、カレンダーの上で先月のふりかえりを知らせる（見たら、または × で消える）
  const reviewKey = () => `pintfit.reviewSeen.${S.user ? S.user.id : ''}`;
  function renderReviewBanner() {
    const box = $('#reviewBanner');
    const t = parseYmd(todayKey());
    const py = t.getMonth() ? t.getFullYear() : t.getFullYear() - 1, pm = t.getMonth() ? t.getMonth() - 1 : 11;
    const tag = `${py}-${pm}`;
    let seen = '';
    try { seen = localStorage.getItem(reviewKey()) || ''; } catch (_) { /* なくてもよい */ }
    const r = seen === tag || t.getDate() > 15 ? null : monthSummary(py, pm);
    let html = '';
    if (r && r.list.length) {
      html += `<div class="card review-banner"><button type="button" class="rb-open" data-review-open="${tag}">`
        + `<b>${pm + 1}月のふりかえり</b><small>純アルコール ${fmtG(r.g)}・休肝日 ${r.rest}日・WIN ${r.wins}回</small></button>`
        + `<button type="button" class="rb-close" data-review-close="${tag}" aria-label="閉じる">×</button></div>`;
    }
    // 1月のうちは、去年のまとめも出す
    let ySeen = '';
    try { ySeen = localStorage.getItem(reviewKey() + ':y') || ''; } catch (_) { /* なくてもよい */ }
    const yr = t.getMonth() === 0 && ySeen !== String(py) ? yearSummary(py) : null;
    if (yr && yr.list.length) {
      html += `<div class="card review-banner year"><button type="button" class="rb-open" data-review-open="${py}-y">`
        + `<b>${py}年のまとめ</b><small>純アルコール ${fmtG(yr.g)}・休肝日 ${yr.rest}日・行ったお店 ${yr.places}軒</small></button>`
        + `<button type="button" class="rb-close" data-review-close="${py}-y" aria-label="閉じる">×</button></div>`;
    }
    box.hidden = !html;
    box.innerHTML = html;
  }
  $('#reviewBanner').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-review-open], [data-review-close]');
    if (!b) return;
    const tag = b.dataset.reviewOpen || b.dataset.reviewClose;
    if (/-y$/.test(tag)) {
      const y = Number(tag.slice(0, -2));
      try { localStorage.setItem(reviewKey() + ':y', String(y)); } catch (_) { /* なくてもよい */ }
      if (b.dataset.reviewOpen) {
        S.statMode = 'year'; S.statY = y;
        $$('[data-stat]').forEach((x) => x.classList.toggle('on', x.dataset.stat === 'year'));
        $('[data-tab="stats"]').click();
        setTimeout(() => { const el = $('.review'); if (el) window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 76); }, 50);
      }
      renderReviewBanner();
      return;
    }
    try { localStorage.setItem(reviewKey(), tag); } catch (_) { /* なくてもよい */ }
    if (b.dataset.reviewOpen) {
      const [y, m] = tag.split('-').map(Number);
      S.statMode = 'month'; S.statY = y; S.statM = m;
      $$('[data-stat]').forEach((x) => x.classList.toggle('on', x.dataset.stat === 'month'));
      $('[data-tab="stats"]').click();
      setTimeout(() => { const el = $('.review'); if (el) window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 76); }, 50);
    } else renderReviewBanner();
  });

  function barRows(rows, fmt) {
    const max = Math.max(1, ...rows.map((r) => r.v));
    return rows.map((r) => `<div class="bar-row${r.v ? '' : ' zero'}"><span class="lbl">${esc(r.label)}</span>`
      + `<span class="bar-track"><i style="width:${(r.v / max) * 100}%"></i></span>`
      + `<span class="val">${fmt(r.v)}</span></div>`).join('');
  }

  function renderStats() {
    const year = S.statMode === 'year';
    const start = year ? new Date(S.statY, 0, 1) : new Date(S.statY, S.statM, 1);
    const end = year ? new Date(S.statY + 1, 0, 1) : new Date(S.statY, S.statM + 1, 1);
    $('#statTitle').textContent = year ? `${S.statY}年` : `${S.statY}年${S.statM + 1}月`;

    const days = trackedDays(start, end);

    const startKey = ymd(start), endKey = ymd(end);
    const list = S.drinks.filter((r) => r._day >= startKey && r._day < endKey);
    let ml = 0, g = 0, cups = 0;
    const daySet = new Set();
    for (const r of list) { ml += vol(r); g += alc(r); cups += r.cups; if (alc(r) > 0) daySet.add(r._day); }
    const dDays = daySet.size;
    const rest = Math.max(0, days - dDays);
    let wins = 0;
    byDayMap(list).forEach((v) => { if (reachedLine(v.g)) wins++; });

    if (!list.length) {
      $('#statBody').innerHTML = `<p class="empty card">記録がありません</p>`;
      return;
    }

    const rv = year ? yearReviewHtml(S.statY) : reviewHtml(S.statY, S.statM);
    let html = rv;
    html += `<div class="stats-grid${rv ? ' joined' : ''}">`
      + `<div class="card stat"><span>総量</span><b>${fmtMl(ml)}</b><small>${cups}杯</small></div>`
      + `<div class="card stat"><span>純アルコール</span><b>${fmtG(g)}</b><small>ビール中瓶 約${Math.round(g / 20 * 10) / 10}本ぶん</small></div>`
      + `<div class="card stat"><span>1日あたり平均</span><b>${days ? fmtMl(ml / days) : '—'}</b><small>純アルコール ${days ? fmtG(g / days) : '—'}</small></div>`
      + `<div class="card stat"><span>飲んだ日の平均</span><b>${dDays ? fmtMl(ml / dDays) : '—'}</b><small>純アルコール ${dDays ? fmtG(g / dDays) : '—'}</small></div>`
      + `<div class="card stat"><span>飲んだ日</span><b>${dDays}日</b><small>${days}日のうち</small></div>`
      + `<div class="card stat"><span>休肝日</span><b>${rest}日</b><small>${days ? Math.round((rest / days) * 100) : 0}%</small></div>`
      + `<div class="card stat stat-wide"><span>WIN</span><b>${wins}回</b>`
      + `<small>ビール${LINE_L}L（${LINE_G}g）に届いた日</small></div>`
      + '</div>';

    if (year) {
      const months = Array.from({ length: 12 }, (_, i) => ({ label: `${i + 1}月`, v: 0 }));
      list.forEach((r) => { months[r._d.getMonth()].v += vol(r); });
      html += `<h2 class="sec-title">月ごとの総量</h2><div class="bars card">${barRows(months, fmtMl)}</div>`;
    } else {
      // この月の終わり（今月なら今日）までの8週間
      const allMap = byDayMap(S.drinks);
      const lastKey = addDays(endKey, -1) < todayKey() ? addDays(endKey, -1) : todayKey();
      const ws0 = mondayOf(lastKey);
      const weeks = [];
      for (let i = 7; i >= 0; i--) {
        const k = addDays(ws0, -7 * i);
        weeks.push({ label: `${mdk(k)}〜`, v: rangeStats(allMap, k, addDays(k, 6)).g });
      }
      html += `<h2 class="sec-title">週ごとの純アルコール</h2><div class="bars card">${barRows(weeks, fmtG)}`
        + `<p class="h-note small">適量の目安 週${WEEK_GUIDE_G}g</p></div>`;
    }

    const kinds = new Map();
    list.forEach((r) => kinds.set(r.kind, (kinds.get(r.kind) || 0) + vol(r)));
    const kindRows = Array.from(kinds, ([label, v]) => ({ label, v })).sort((a, b) => b.v - a.v);
    html += `<h2 class="sec-title">お酒の種類</h2><div class="bars card">${barRows(kindRows, fmtMl)}</div>`;

    const bands = [
      { label: '昼（〜15時）', v: 0 }, { label: '夕方（15〜18時）', v: 0 }, { label: '夜（18〜21時）', v: 0 },
      { label: '遅め（21〜24時）', v: 0 }, { label: '深夜（24時〜）', v: 0 },
    ];
    list.forEach((r) => {
      const h = r._d.getHours();
      const i = h < 5 ? 4 : h < 15 ? 0 : h < 18 ? 1 : h < 21 ? 2 : 3;
      bands[i].v += vol(r);
    });
    html += `<h2 class="sec-title">飲んだ時間帯</h2><div class="bars card bars-wide">${barRows(bands, fmtMl)}</div>`;

    const wd = WD.map((w) => ({ label: w + '曜', v: 0 }));
    list.forEach((r) => { wd[parseYmd(r._day).getDay()].v += vol(r); });
    html += `<h2 class="sec-title">曜日ごと</h2><div class="bars card">${barRows(wd, fmtMl)}</div>`;

    const places = new Map();
    list.forEach((r) => placesOf(r).forEach((p) => places.set(p, (places.get(p) || 0) + r.cups)));
    if (places.size) {
      const pRows = Array.from(places, ([label, v]) => ({ label, v })).sort((a, b) => b.v - a.v).slice(0, 5);
      html += `<h2 class="sec-title">よく飲んだ場所</h2><div class="bars card">${barRows(pRows, (v) => v + '杯')}</div>`;
    }
    $('#statBody').innerHTML = html;
  }

  // ---------- お店 ----------
  // 店名の照合では、空白・全角半角・大文字小文字の違いを無視する（同じお店が重複しないように）
  const keyOf = (name) => String(name || '').normalize('NFKC').replace(/\s+/g, '').toLowerCase();
  const findShopByName = (name, exceptId) => S.shops.find((x) => x.id !== exceptId && keyOf(x.name) === keyOf(name));
  const mdOf = (d) => `${d.getMonth() + 1}/${d.getDate()}`;
  function visits(shop) {
    const key = keyOf(shop.name);
    const rated = shop.updated_at ? new Date(shop.updated_at) : null;
    const days = new Set();
    const since = new Set();
    let cups = 0;
    S.drinks.forEach((r) => {
      if (keyOf(r.place) !== key) return;
      days.add(r._day); cups += r.cups;
      // 評価した日より後の来店（評価を見直すきっかけ）
      if (rated && r._day > ymd(rated)) since.add(r._day);
    });
    return { days: days.size, cups, since: since.size };
  }
  // 「＋ 飲んだ」で入れた場所のうち、まだ評価していないお店（自宅などは除く）
  const HOME_RE = /^(自宅|家|うち|ウチ|実家|宅飲み|家飲み)$/;
  // 二日酔いの少ない順（行った次の朝の体調を2日以上入れたお店を、割合で並べる。行った回数の多さでは決めない）
  const HANG_MIN = 2;
  function hangBoardHtml() {
    const byId = new Map(S.shops.map((s) => [keyOf(s.name), s]));
    const map = new Map();
    S.drinks.forEach((r) => {
      const k = keyOf(r.place);
      if (!k || HOME_RE.test(r.place.trim())) return;
      let v = map.get(k);
      if (!v) { v = { name: r.place, days: new Set() }; map.set(k, v); }
      v.days.add(r._day);
    });
    const rows = Array.from(map, ([k, v]) => {
      const cd = Array.from(v.days).filter((d) => S.conditions.has(d));
      const hit = cd.filter((d) => S.conditions.get(d) >= 1).length;
      const shop = byId.get(k);
      return { name: shop ? shop.name : v.name, shop, n: cd.length, hit, rate: cd.length ? hit / cd.length : 0 };
    });
    const ranked = rows.filter((r) => r.n >= HANG_MIN).sort((a, b) => a.rate - b.rate || b.n - a.n || a.name.localeCompare(b.name, 'ja'));
    const few = rows.filter((r) => r.n < HANG_MIN).length;
    const attr = (r) => (r.shop ? `data-shop="${esc(r.shop.id)}"` : `data-pending="${esc(r.name)}"`);
    if (!ranked.length) return `<div class="card hang-list"><p class="h-note">行った次の朝の体調を2日以上入れたお店が、ここに並びます</p></div>`;
    return '<div class="card hang-list">' + ranked.map((r, i) => `<button type="button" class="hang-row" ${attr(r)}>`
      + `<span class="hang-no">${i + 1}</span><span class="info"><b>${esc(r.name)}</b><small>体調を入れた ${r.n}日のうち 二日酔い ${r.hit}日</small></span>`
      + `<b class="hang-rate${r.rate >= 0.5 ? ' bad' : ''}">${Math.round(r.rate * 100)}%</b></button>`).join('')
      + (few ? `<p class="h-note small">体調の記録が2日に足りないお店（${few}軒）は入れていません</p>` : '')
      + '<p class="h-note small">はしごした日は、その日に行ったお店のどれにも数えています</p></div>';
  }
  $('#shopView').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-shop-view]');
    if (!b) return;
    S.shopView = b.dataset.shopView;
    if (S.shopView === 'hang') track('shop_hang');
    renderShops();
  });
  function pendingShops() {
    const rated = new Set(S.shops.map((s) => keyOf(s.name)));
    const map = new Map();
    S.drinks.forEach((r) => {
      const k = keyOf(r.place);
      if (!k || rated.has(k) || HOME_RE.test(r.place.trim())) return;
      let v = map.get(k);
      if (!v) { v = { name: r.place, days: new Set(), cups: 0, last: r._d }; map.set(k, v); }
      v.days.add(r._day); v.cups += r.cups;
      if (r._d >= v.last) { v.last = r._d; v.name = r.place; }
    });
    return Array.from(map.values()).sort((a, b) => b.last - a.last);
  }

  function tierBoardHtml(shops, clickable) {
    return TIERS.map((t) => {
      const items = shops.filter((s) => tierOf(s.avg) === t);
      return `<div class="tier tier-${t}"><div class="tier-lbl">${t}</div><div class="tier-items">`
        + (items.length
          ? items.map((s) => (clickable
            ? `<button type="button" class="shop-chip" data-shop="${esc(s.id)}">${esc(s.name)}<small>${s.avg.toFixed(1)}</small></button>`
            : `<span class="shop-chip">${esc(s.name)}<small>${s.area ? esc(s.area) + '・' : ''}${s.avg.toFixed(1)}</small></span>`)).join('')
          : '<span class="none">—</span>')
        + '</div></div>';
    }).join('');
  }

  // 行きたいお店のうち、まだ行っていないもの（行ったら評価待ちへ、評価したら消える）
  function openWishes() {
    const done = new Set(S.shops.map((s) => keyOf(s.name)));
    S.drinks.forEach((r) => { if (r.place) done.add(keyOf(r.place)); });
    return S.wishes.filter((w) => !done.has(keyOf(w.name)));
  }
  function renderShops() {
    const pend = pendingShops();
    const wishKeys = new Set(S.wishes.map((w) => keyOf(w.name)));
    const wl = openWishes();
    $('#wishBox').hidden = !can('wish');
    $('#wishList').innerHTML = wl.length
      ? wl.map((w) => `<button type="button" class="wish-item" data-wish="${esc(w.id)}"><b>${esc(w.name)}</b>`
        + `<small>${esc(w.area || '')}</small>`
        + (w.memo ? `<small class="wish-memo">${esc(w.memo)}</small>` : '') + '</button>').join('')
      : '<p class="wish-empty">まだありません</p>';
    $('#pendingBox').hidden = !pend.length;
    $('#pendingList').innerHTML = pend.map((p) => `<button type="button" class="card shop-card pending" data-pending="${esc(p.name)}">`
      + '<span class="badge">？</span>'
      + `<span class="info"><b>${esc(p.name)}</b><small>来店 ${p.days.size}回・${p.cups}杯・最後 ${p.last.getMonth() + 1}/${p.last.getDate()}${wishKeys.has(keyOf(p.name)) ? '・行きたいお店' : ''}</small></span>`
      + '<span class="rate-btn">評価する</span></button>').join('');

    const shops = S.shops.map((s) => ({ ...s, avg: shopAvg(s) })).sort((a, b) => b.avg - a.avg || a.name.localeCompare(b.name, 'ja'));
    $('#tierBoard').innerHTML = tierBoardHtml(shops, true);
    const hv = S.shopView === 'hang';
    $$('[data-shop-view]').forEach((b) => b.classList.toggle('on', b.dataset.shopView === (hv ? 'hang' : 'tier')));
    $('#tierBoard').hidden = hv;
    $('#hangBoard').hidden = !hv;
    if (hv) $('#hangBoard').innerHTML = hangBoardHtml();

    const cw = S.cWishes || [];
    const been = new Set(S.shops.map((s) => keyOf(s.name)));
    S.drinks.forEach((r) => { if (r.place) been.add(keyOf(r.place)); });
    $('#commWishBox').hidden = !cw.length || !can('wish');
    $('#commWishList').innerHTML = `<div class="card cw-list">${cw.map((w, i) => {
      const k = keyOf(w.name);
      const mine = w.mine || S.wishes.some((x) => keyOf(x.name) === k);
      const act = been.has(k) ? '<span class="cw-tag">行った</span>'
        : mine ? '<span class="cw-tag">入れています</span>'
          : `<button type="button" class="cw-add" data-cw-add="${i}">＋ 行きたい</button>`;
      const sub = [w.area, `${Number(w.wants)}人が行きたい`].filter(Boolean).join('・');
      const rated = Number(w.been_n) ? `<small>行った人の評価 ${Number(w.been_avg).toFixed(1)}（${Number(w.been_n)}人）</small>` : '';
      return `<div class="cw-item"><span class="info"><b>${esc(w.name)}</b><small>${esc(sub)}</small>${rated}</span>${act}</div>`;
    }).join('')}</div>`;

    const pt = S.publicTiers || [];
    $('#publicTiersBox').hidden = !pt.length;
    $('#publicTiersList').innerHTML = pt.map((t) => {
      const mine = S.profile && S.profile.public_token === t.public_token;
      return `<a class="card shop-card pub-item" href="?tier=${encodeURIComponent(t.public_token)}"${newTab()}>`
        + `<span class="info"><b>${esc(t.display_name)}${mine ? '（自分）' : ''}</b><small>${Number(t.shop_count)}軒のティア表</small></span>`
        + '<span class="rate-btn">見る</span></a>';
    }).join('');

    $('#shopList').innerHTML = shops.length
      ? shops.map((s) => {
        const t = tierOf(s.avg);
        const v = visits(s);
        const ratedAt = s.updated_at ? new Date(s.updated_at) : null;
        return `<button type="button" class="card shop-card" data-shop="${esc(s.id)}">`
          + `<span class="badge ${t}">${t}</span>`
          + `<span class="info"><b>${esc(s.name)}</b><small>${esc([s.area, v.days ? `来店 ${v.days}回・${v.cups}杯` : ''].filter(Boolean).join('・') || '　')}</small>`
          + `<small>${scoreText(s)}${ratedAt ? `（${mdOf(ratedAt)} 評価）` : ''}</small>`
          + (s.comment ? `<small>${esc(s.comment)}</small>` : '')
          + (v.since ? `<span class="revisit">評価後 ${v.since}回来店</span>` : '')
          + `</span><span class="score"><b>${s.avg.toFixed(1)}</b>平均</span></button>`;
      }).join('')
      : '<p class="empty card">お店がありません</p>';
  }
  $('#tab-shops').addEventListener('click', (ev) => {
    if (ev.target.closest('#wishAdd')) { openWish(null); return; }
    const ca = ev.target.closest('[data-cw-add]');
    if (ca) { addCommWish(ca); return; }
    const wb = ev.target.closest('[data-wish]');
    if (wb) { const w = S.wishes.find((x) => x.id === wb.dataset.wish); if (w) openWish(w); return; }
    const pb = ev.target.closest('[data-pending]');
    if (pb) { openShop(null, pb.dataset.pending); return; }
    const b = ev.target.closest('[data-shop]');
    if (!b) return;
    const s = S.shops.find((x) => x.id === b.dataset.shop);
    if (s) openShop(s);
  });

  $$('.stars').forEach((box) => {
    const key = box.dataset.score;
    box.innerHTML = [1, 2, 3, 4, 5].map((i) => `<button type="button" class="star" data-v="${i}" aria-label="${i}点">★</button>`).join('');
    box.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-v]'); if (!b) return;
      const v = Number(b.dataset.v);
      S.scores[key] = key === 'fav' && S.scores.fav === v ? null : v;
      paintStars();
    });
  });
  function paintStars() {
    $$('.stars').forEach((box) => {
      const v = S.scores[box.dataset.score];
      box.querySelectorAll('.star').forEach((b) => b.classList.toggle('on', v != null && Number(b.dataset.v) <= v));
    });
    const avg = shopAvg({ score_taste: S.scores.taste, score_vibe: S.scores.vibe, score_value: S.scores.value, score_fav: S.scores.fav });
    let text = `平均 ${avg.toFixed(1)} → ${tierOf(avg)}ランク`;
    const prev = S.editShop;
    if (prev) {
      const pa = shopAvg(prev);
      const at = prev.updated_at ? `${mdOf(new Date(prev.updated_at))} の評価：` : '前回：';
      text += `（${at}${pa.toFixed(1)} → ${tierOf(pa)}）`;
    }
    $('#sCalc').textContent = text;
  }

  function openShop(s, name) {
    // 同じ名前のお店がもうあれば、新しく作らずにそのお店の評価を直す
    if (!s && name) s = findShopByName(name) || null;
    S.editShop = s;
    $('#shopMsg').className = 'msg';
    $('#shopMsg').textContent = '';
    $('#shopTitle').textContent = s ? 'お店の評価を直す' : 'お店を評価';
    $('#shopDelete').hidden = !s;
    $('#sName').value = s ? s.name : name || '';
    $('#sArea').value = s ? s.area || '' : '';
    $('#sComment').value = s ? s.comment || '' : '';
    S.scores = s ? { taste: s.score_taste, vibe: s.score_vibe, value: s.score_value, fav: s.score_fav } : { taste: 3, vibe: 3, value: 3, fav: null };
    $('#favField').hidden = !can('fav');
    fillMerge(s ? s.name : name || '');
    paintStars();
    renderHistory(s);
    renderVisits(s ? s.name : name || '');
    showSheet('#shopSheet');
  }
  // まだ評価していない場所（名前のまちがいなど）を、このお店の記録としてまとめられるようにする
  function fillMerge(name) {
    const key = keyOf(name);
    const list = pendingShops().filter((p) => keyOf(p.name) !== key);
    $('#sMergeBox').hidden = !list.length;
    $('#sMerge').innerHTML = '<option value="">まとめない</option>'
      + list.map((p) => `<option value="${esc(p.name)}">${esc(p.name)}（来店 ${p.days.size}回）</option>`).join('');
  }
  // 名前がそろう記録の場所を、まとめて新しい名前に直す（直した来店の回数を返す）
  async function renamePlaces(names, to) {
    const keys = new Set(names.filter(Boolean).map(keyOf));
    keys.delete(keyOf(to));
    const rows = S.drinks.filter((r) => keys.has(keyOf(r.place)) && !r._pending);
    if (!rows.length) return 0;
    const ids = rows.map((r) => r.id);
    const up = await sb.from('drinks').update({ place: to }).in('id', ids);
    if (up.error) throw up.error;
    S.drinks.forEach((r) => { if (ids.includes(r.id)) r.place = to; });
    return new Set(rows.map((r) => r._day)).size;
  }

  // このお店に来た日（新しい順）、押すとその日の記録を開く
  function renderVisits(name) {
    const box = $('#shopVisits');
    const key = keyOf(name);
    const days = new Map();
    if (key) {
      S.drinks.forEach((r) => {
        if (keyOf(r.place) !== key) return;
        let v = days.get(r._day);
        if (!v) { v = { d: r._d, cups: 0, kinds: [], g: 0 }; days.set(r._day, v); }
        v.cups += r.cups;
        v.g += alc(r);
        if (!v.kinds.includes(r.kind)) v.kinds.push(r.kind);
      });
    }
    const list = Array.from(days.entries()).sort((a, b) => (a[0] < b[0] ? 1 : -1));
    box.hidden = !list.length;
    // 1回あたりの量（このお店で飲んだぶん）と、ふだんの飲んだ日の量
    const avg = list.length ? list.reduce((a, [, v]) => a + v.g, 0) / list.length : 0;
    const all = Array.from(byDayMap(S.drinks).values()).filter((v) => v.g > 0);
    const usual = all.length ? all.reduce((a, v) => a + v.g, 0) / all.length : 0;
    const much = list.length >= 2 && usual > 0 && avg >= usual * 1.2;
    // 行った次の朝の二日酔い（体調を入れた日だけ）
    const cd = list.filter(([k]) => S.conditions.has(k));
    const hang = cd.filter(([k]) => S.conditions.get(k) >= 1).length;
    const allC = Array.from(S.conditions.entries()).filter(([k]) => { const v = byDayMap(S.drinks).get(k); return v && v.g > 0; });
    const allRate = allC.length ? allC.filter(([, h]) => h >= 1).length / allC.length : 0;
    box.innerHTML = (list.length ? `<div class="shop-amt"><span>1回あたり</span><b>${fmtG(avg)}</b><small>ふだんの飲んだ日は ${fmtG(usual)}${much ? '・このお店では多めです' : ''}</small></div>` : '')
      + (cd.length >= 2 ? `<div class="shop-amt"><span>次の朝の二日酔い</span><b>${Math.round(hang / cd.length * 100)}%</b><small>体調を入れた ${cd.length}日のうち ${hang}日${allC.length >= 2 ? `・ふだんは ${Math.round(allRate * 100)}%` : ''}</small></div>` : '')
      + `<h4>来店した日（${list.length}回）</h4>`
      + list.map(([k, v]) => {
        const d = parseYmd(k);
        return `<button type="button" class="visit-row" data-visit="${k}"><b>${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}（${WD[d.getDay()]}）</b>`
          + `<small>${esc(v.kinds.join('・'))} ${v.cups}杯・${fmtG(v.g)}</small></button>`;
      }).join('');
  }
  $('#shopVisits').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-visit]');
    if (!b) return;
    const d = parseYmd(b.dataset.visit);
    closeSheets();
    S.sel = b.dataset.visit;
    S.calY = d.getFullYear(); S.calM = d.getMonth();
    const tb = document.querySelector('.tab-btn[data-tab="cal"]');
    if (tb) tb.click(); else renderAll();
    const dp = $('#dayPanel');
    if (dp) setTimeout(() => dp.scrollIntoView({ block: 'start', behavior: 'smooth' }), 50);
  });

  function renderHistory(shop) {
    const box = $('#shopHistory');
    // 入力した順（古い順）に並べる。いちばん下が今の評価
    const list = shop ? S.reviews.filter((r) => r.shop_id === shop.id)
      .sort((a, b) => new Date(a.created_at) - new Date(b.created_at)) : [];
    box.hidden = !list.length;
    let prevTier = null;
    box.innerHTML = `<h4>評価の履歴（${list.length}回）</h4>`
      + list.map((r, i) => {
        const a = shopAvg(normShop(r));
        const t = tierOf(a);
        const d = new Date(r.created_at);
        const change = prevTier && prevTier !== t ? `<span class="hist-change">${prevTier} → ${t}</span>` : '';
        prevTier = t;
        const last = i === list.length - 1;
        return `<div class="hist-row${last ? ' now' : ''}"><span class="badge ${t}">${t}</span><div>`
          + `<b>${i + 1}回目　${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()} ${hm(d)}${last ? '<span class="hist-now">今の評価</span>' : ''}</b>`
          + `<small>平均 ${a.toFixed(1)}（${scoreText(normShop(r))}）${change}</small>`
          + (r.comment ? `<small>${esc(r.comment)}</small>` : '') + '</div></div>';
      }).join('');
  }

  // 新しく入れた店名が登録済みなら、そのお店の今の評価を開く
  $('#sName').addEventListener('change', () => {
    if (S.editShop) return;
    const ex = findShopByName($('#sName').value);
    if (!ex) return;
    openShop(ex);
    $('#shopMsg').className = 'msg ok';
    $('#shopMsg').textContent = '登録済みのお店です';
  });

  $('#shopForm').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const m = $('#shopMsg');
    const name = $('#sName').value.trim().replace(/\s+/g, ' ');
    if (!name) { m.textContent = '店名を入れてください'; return; }
    // 「＋ お店」で、もうあるお店の名前を入れたときは、そのお店の評価を更新する
    let target = S.editShop;
    const mergeName = $('#sMerge').value;
    const same = findShopByName(name, target ? target.id : undefined);
    if (same && target) {
      // 名前のまちがいで同じお店が2つになっていたときは、正しいほうにまとめる
      if (!confirm(`「${same.name}」はもう登録されています\n「${target.name}」の来店の記録を「${same.name}」にまとめて、「${target.name}」は消しますか？\n（評価は「${same.name}」のものが残ります）`)) return;
      const btn = $('#shopSave');
      btn.disabled = true;
      try {
        const n = await renamePlaces([target.name, mergeName], same.name);
        const del = await sb.from('shops').delete().eq('id', target.id);
        if (del.error) throw del.error;
        S.shops = S.shops.filter((x) => x.id !== target.id);
        S.reviews = S.reviews.filter((r) => r.shop_id !== target.id);
        closeSheets(); renderAll();
        track('shop_merge');
        toast(`「${same.name}」にまとめました` + (n ? `（来店 ${n}回ぶんの記録も直しました）` : ''));
      } catch (e) {
        m.textContent = msg(e);
      } finally {
        btn.disabled = false;
      }
      return;
    }
    if (same) target = same;
    const oldName = target ? target.name : null;
    const payload = {
      name,
      area: $('#sArea').value.trim() || null,
      comment: $('#sComment').value.trim() || null,
      score_taste: S.scores.taste, score_vibe: S.scores.vibe, score_value: S.scores.value,
    };
    // 好みは、入れたとき（または前に入れていて外したとき）だけ送る
    if (S.scores.fav != null || (target && target.score_fav != null)) payload.score_fav = S.scores.fav;
    const btn = $('#shopSave');
    btn.disabled = true;
    try {
      let res;
      if (target) {
        res = await sb.from('shops').update({ ...payload, updated_at: new Date().toISOString() }).eq('id', target.id).select().single();
      } else {
        res = await sb.from('shops').insert({ ...payload, user_id: S.user.id }).select().single();
      }
      if (res.error) throw res.error;
      const row = normShop(res.data);
      S.shops = S.shops.filter((x) => x.id !== row.id).concat(row);
      // 新しいお店か、点数・ひとことが変わったときは、評価の履歴に 1 件残す
      const changed = !target || ['score_taste', 'score_vibe', 'score_value', 'score_fav'].some((k) => target[k] !== row[k])
        || (target.comment || '') !== (row.comment || '');
      if (changed) {
        // 履歴の保存に失敗しても（SQL 未実行など）、お店の評価そのものは保存済みなので止めない
        try {
          const rv = await sb.from('shop_reviews').insert({
            user_id: S.user.id, shop_id: row.id,
            score_taste: row.score_taste, score_vibe: row.score_vibe, score_value: row.score_value, comment: row.comment,
            ...(row.score_fav != null ? { score_fav: row.score_fav } : {}),
          }).select().single();
          if (!rv.error && rv.data) S.reviews.push(rv.data);
        } catch (_) { /* 何もしない */ }
      }
      // 評価したお店は、行きたいお店から外す
      const wDone = S.wishes.filter((w) => keyOf(w.name) === keyOf(row.name));
      if (wDone.length) {
        try {
          const del = await sb.from('wish_shops').delete().in('id', wDone.map((w) => w.id));
          if (!del.error) S.wishes = S.wishes.filter((w) => !wDone.includes(w));
        } catch (_) { /* 何もしない */ }
      }
      // 店名を変えたとき・ちがう名前の来店を選んだときは、これまでの飲んだ記録の場所も新しい名前にそろえる
      // （大文字小文字や空白だけのちがいも、表示の名前にそろえる）
      const fixed = await renamePlaces([oldName !== row.name ? oldName : null, mergeName], row.name);
      closeSheets(); renderAll();
      const left = pendingShops().length;
      if (left && S.tab === 'shops') window.scrollTo(0, 0); // 評価待ちはお店タブのいちばん上
      track('shop');
      toast(`${row.name} は ${tierOf(shopAvg(row))}ランク` + (fixed ? `（来店 ${fixed}回ぶんの記録も直しました）` : '') + (left ? `　評価待ちあと${left}軒` : ''));
    } catch (e) {
      m.textContent = msg(e);
    } finally {
      btn.disabled = false;
    }
  });

  $('#shopDelete').addEventListener('click', async () => {
    const s = S.editShop;
    if (!s || !confirm(`「${s.name}」を削除しますか？`)) return;
    const { error } = await sb.from('shops').delete().eq('id', s.id);
    if (error) { $('#shopMsg').textContent = msg(error); return; }
    S.shops = S.shops.filter((x) => x.id !== s.id);
    closeSheets(); renderAll(); toast('削除しました');
  });

  // ---------- 勝利のひとこと ----------
  let winDay = null;
  function openWinCmt(day) {
    winDay = day;
    const c = S.winCmts.get(day);
    const d = parseYmd(day);
    $('#winDayLabel').textContent = `${d.getMonth() + 1}月${d.getDate()}日（${WD[d.getDay()]}）の WIN`;
    $('#winText').value = c ? c.comment : '';
    $('#winRemove').hidden = !c;
    $('#winMsg').className = 'msg'; $('#winMsg').textContent = '';
    showSheet('#winSheet');
  }
  $('#winForm').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const m = $('#winMsg');
    const text = $('#winText').value.trim().replace(/\s+/g, ' ');
    if (!text) { m.textContent = 'ひとことを入れてください'; return; }
    const btn = $('#winSave'); btn.disabled = true;
    try {
      const { data, error } = await sb.from('win_comments')
        .upsert({ user_id: S.user.id, day: winDay, comment: text, updated_at: new Date().toISOString() }, { onConflict: 'user_id,day' })
        .select().single();
      if (error) throw error;
      S.winCmts.set(winDay, data);
      track('win_comment');
      S.commAt = 0; loadCommunity(false);
      closeSheets(); renderAll(); toast('保存しました');
    } catch (e) {
      m.textContent = msg(e);
    } finally {
      btn.disabled = false;
    }
  });
  $('#winRemove').addEventListener('click', async () => {
    const c = S.winCmts.get(winDay);
    if (!c || !confirm('ひとことを消しますか？')) return;
    const { error } = await sb.from('win_comments').delete().eq('id', c.id);
    if (error) { $('#winMsg').textContent = msg(error); return; }
    S.winCmts.delete(winDay);
    S.commAt = 0; loadCommunity(false);
    closeSheets(); renderAll(); toast('消しました');
  });

  // ---------- 行きたいお店 ----------
  function openWish(w) {
    S.editWish = w;
    $('#wishMsg').className = 'msg';
    $('#wishMsg').textContent = '';
    $('#wishTitle').textContent = w ? '行きたいお店を直す' : '行きたいお店';
    $('#wishDelete').hidden = !w;
    $('#wName').value = w ? w.name : '';
    $('#wArea').value = w ? w.area || '' : '';
    $('#wMemo').value = w ? w.memo || '' : '';
    paintWishLinks();
    showSheet('#wishSheet');
  }
  // 地図で探すボタンと、メモに書いたリンク
  function paintWishLinks() {
    const name = $('#wName').value.trim();
    const q = [name, $('#wArea').value.trim()].filter(Boolean).join(' ');
    const urls = ($('#wMemo').value.match(/https?:\/\/[^\s、。（）()「」]+/g) || []).slice(0, 5);
    const map = q ? `<a href="https://www.google.com/maps/search/?api=1&amp;query=${encodeURIComponent(q)}" target="_blank" rel="noopener">地図で探す</a>` : '';
    $('#wLinks').innerHTML = map + urls.map((u) => {
      let label = u;
      try { label = new URL(u).hostname.replace(/^www\./, ''); } catch (_) { /* そのまま */ }
      return `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(label)} を開く</a>`;
    }).join('');
  }
  ['#wName', '#wArea', '#wMemo'].forEach((id) => $(id).addEventListener('input', paintWishLinks));
  async function addCommWish(btn) {
    const w = (S.cWishes || [])[Number(btn.dataset.cwAdd)];
    if (!w || S.wishes.some((x) => keyOf(x.name) === keyOf(w.name))) return;
    btn.disabled = true;
    try {
      const { data, error } = await sb.from('wish_shops').insert({ name: w.name, area: w.area || null, user_id: S.user.id }).select().single();
      if (error) throw error;
      S.wishes = S.wishes.concat(data);
      w.mine = true; w.wants = Number(w.wants) + 1;
      renderShops();
      track('wish');
      toast(`${w.name} を行きたいお店に入れました`);
    } catch (e) {
      btn.disabled = false;
      toast(msg(e));
    }
  }
  $('#wishForm').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const m = $('#wishMsg');
    const name = $('#wName').value.trim().replace(/\s+/g, ' ');
    if (!name) { m.textContent = '店名を入れてください'; return; }
    const w = S.editWish;
    if (findShopByName(name)) { m.textContent = `「${name}」は評価済みです`; return; }
    if (S.wishes.some((x) => x !== w && keyOf(x.name) === keyOf(name))) { m.textContent = 'もう入っています'; return; }
    const payload = { name, area: $('#wArea').value.trim() || null, memo: $('#wMemo').value.trim() || null };
    const btn = $('#wishSave');
    btn.disabled = true;
    try {
      const res = w
        ? await sb.from('wish_shops').update(payload).eq('id', w.id).select().single()
        : await sb.from('wish_shops').insert({ ...payload, user_id: S.user.id }).select().single();
      if (res.error) throw res.error;
      S.wishes = S.wishes.filter((x) => x.id !== res.data.id).concat(res.data);
      closeSheets(); renderAll();
      if (!w) track('wish');
      toast(w ? '直しました' : `${name} を入れました`);
    } catch (e) {
      m.textContent = msg(e);
    } finally {
      btn.disabled = false;
    }
  });
  $('#wishDelete').addEventListener('click', async () => {
    const w = S.editWish;
    if (!w || !confirm(`「${w.name}」を消しますか？`)) return;
    const { error } = await sb.from('wish_shops').delete().eq('id', w.id);
    if (error) { $('#wishMsg').textContent = msg(error); return; }
    S.wishes = S.wishes.filter((x) => x.id !== w.id);
    closeSheets(); renderAll(); toast('消しました');
  });

  // ---------- 設定 ----------
  $('#settingsBtn').addEventListener('click', openSettings);
  // ロゴは「./」へのふつうのリンク。押すとアプリを読み直して、今日のカレンダーから始まる

  // ---------- みんなの集計・WIN のお知らせ ----------
  // 他の人の記録そのものは受け取らない。人数・平均と、名前を出すと決めた人の名前だけ
  async function loadCommunity(first) {
    if (!S.user || Date.now() - S.commAt < 60000) return;
    S.commAt = Date.now();
    try {
      // 前の週の分は、読めなくてもほかに影響させない
      const weekP = Promise.resolve().then(() => sb.rpc('community_week', S.commEnd ? { p_end: S.commEnd } : {}))
        .then((wk) => { if (wk && wk.error) { if (isMissing(wk.error)) S.commWeek = false; } else if (wk && wk.data) S.commWeek = wk.data; }, () => {});
      const [c, w] = await Promise.all([sb.rpc('community_stats'), sb.rpc('recent_wins')]);
      S.comm = c.error || !c.data ? false : c.data;
      S.wins = w.error || !Array.isArray(w.data) ? false : w.data;
      await weekP;
    } catch (_) { S.comm = false; S.wins = false; }
    renderComm();
    paintNewsDot();
    if (pendingOpen && COMM_OPEN.includes(pendingOpen.kind)) openPending();
    else if (first) { toastNewWins(); toastNewLikes(newWins().length ? 3200 : 0); }
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !S.user) return;
    loadCommunity(true);
    flushOutbox(false);
    isSuspended().then((x) => { if (x) blockSuspended(); });
  });
  const winKey = () => `pintfit.winSeen.${S.user ? S.user.id : ''}`;
  function winSeen() { try { return localStorage.getItem(winKey()) || ''; } catch (_) { return ''; } }
  // 自分以外の WIN で、まだ見ていないもの
  function newWins() {
    if (!Array.isArray(S.wins)) return [];
    const seen = winSeen();
    return S.wins.filter((w) => !w.is_me && String(w.last_at) > seen);
  }
  function markWinsSeen() {
    if (!Array.isArray(S.wins)) return;
    const top = S.wins.filter((w) => !w.is_me).map((w) => String(w.last_at)).sort().pop();
    if (top) { try { localStorage.setItem(winKey(), top); } catch (_) { /* なくてもよい */ } }
    const seen = {};
    S.wins.forEach((w) => { if (w.is_me && w.likes) seen[w.day] = Number(w.likes); });
    try { localStorage.setItem(likeKey(), JSON.stringify(seen)); } catch (_) { /* なくてもよい */ }
  }
  // 自分の WIN に届いた ❤️ のうち、まだ見ていない数
  const likeKey = () => `pintfit.likeSeen.${S.user ? S.user.id : ''}`;
  function newLikes() {
    if (!Array.isArray(S.wins)) return 0;
    let seen = {};
    try { seen = JSON.parse(localStorage.getItem(likeKey()) || '{}') || {}; } catch (_) { seen = {}; }
    return S.wins.reduce((a, w) => a + (w.is_me && w.likes ? Math.max(0, Number(w.likes) - Number(seen[w.day] || 0)) : 0), 0);
  }
  let likeToasted = -1;
  function toastNewLikes(delay) {
    const n = newLikes();
    if (!n || n === likeToasted) return;
    likeToasted = n;
    setTimeout(() => toast(`自分の WIN に ❤️ が ${n}件 届きました`), delay || 0);
  }
  const HEART = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.5s-7.4-4.5-9.4-9.1C1.1 7.9 3.2 4.5 6.7 4.5c2.1 0 3.7 1.2 5.3 3.1 1.6-1.9 3.2-3.1 5.3-3.1 3.5 0 5.6 3.4 4.1 6.9-2 4.6-9.4 9.1-9.4 9.1z"/></svg>';
  function likeHtml(w) {
    if (w.win_key == null) return '';
    const n = Number(w.likes || 0);
    if (w.is_me) return n ? `<span class="like-got">${HEART}<b>${n}</b></span>` : '';
    return `<button type="button" class="like-btn${w.liked ? ' on' : ''}" data-like="${esc(w.win_key)}" aria-pressed="${!!w.liked}" aria-label="いいね">${HEART}<b>${n || ''}</b></button>`;
  }
  function likersText(w) {
    if (!w.is_me || !Number(w.likes)) return '';
    const names = String(w.likers || '').split('、').filter(Boolean);
    const rest = Number(w.likes) - names.length;
    return `<small class="like-from">${names.length ? names.map((x) => esc(x) + 'さん').join('・') + (rest > 0 ? ` ほか${rest}人` : '') : `${Number(w.likes)}人`}から ❤️</small>`;
  }
  const whoOf = (w) => (w.is_me ? '自分' : w.who ? `${w.who}さん` : 'だれか');
  let winToasted = '';
  function toastNewWins() {
    const recent = newWins().filter((w) => w.day >= addDays(todayKey(), -1));
    if (!recent.length || winToasted === String(recent[0].last_at)) return;
    winToasted = String(recent[0].last_at);
    const named = recent.find((w) => w.who);
    toast(named
      ? `${named.who}さんが自分との戦いに勝利${recent.length > 1 ? `（ほか${recent.length - 1}人）` : ''}`
      : `自分との戦いに勝った人がいます${recent.length > 1 ? `（${recent.length}人）` : ''}`);
  }
  function renderWinList() {
    const box = $('#winList');
    if (S.wins === false) { box.innerHTML = '<p class="wish-empty">Supabase で schema.sql の全文を実行すると届きます</p>'; return; }
    if (!S.wins || !S.wins.length) { box.innerHTML = '<p class="wish-empty">この1週間、勝った人はまだいません</p>'; return; }
    const seen = winSeen();
    box.innerHTML = '<p class="win-lead">ビール3L（純アルコール120g）に届いた人</p>' + S.wins.map((w) => {
      const [, m, d] = String(w.day).split('-').map(Number);
      const fresh = !w.is_me && String(w.last_at) > seen;
      return `<div class="win-item${fresh ? ' fresh' : ''}"><span class="crown">WIN</span>`
        + `<span class="win-body"><b>${esc(whoOf(w))}</b><small>${m}/${d} の夜、自分との戦いに勝利</small>`
        + (w.comment ? `<q>${esc(w.comment)}</q>` : '')
        + likersText(w)
        + (w.comment && S.isAdmin && !w.is_me ? `<button type="button" class="link-btn danger-link" data-cmt-del="${esc(w.comment_id)}">ひとことを消す</button>` : '')
        + `</span>${likeHtml(w)}</div>`;
    }).join('');
  }
  function renderComm() {
    const box = $('#commBox');
    if (!box) return;
    const c = S.comm;
    if (c === null) { box.innerHTML = ''; return; }
    if (c === false) {
      if (!S.isAdmin) { box.innerHTML = ''; return; }
      box.innerHTML = '<h2 class="sec-title">みんなの今日</h2><p class="empty card">Supabase で schema.sql の全文を実行すると見られます</p>';
      return;
    }
    const wk = S.commWeek && Array.isArray(S.commWeek.days) ? S.commWeek : null;
    const days = wk ? wk.days : (Array.isArray(c.days) ? c.days : []);
    const current = !wk || wk.end === c.today;
    const sel = days.find((d) => d.day === S.commSel) || days.find((d) => d.day === c.today) || days[days.length - 1] || { users: 0, wins: 0 };
    const isToday = sel.day === c.today;
    const avg = wk ? sel.avg_g : (isToday ? c.today_avg_g : null);
    const max = Math.max(1, ...days.map((d) => Number(d.users)));
    const md = (k) => { const [, m, d] = String(k).split('-').map(Number); return `${m}/${d}`; };
    const wdOf = (k) => { const [y, m, d] = String(k).split('-').map(Number); return WD[new Date(y, m - 1, d).getDay()]; };
    const myG = current ? c.my_week_g : wk.my_week_g;
    const avgG = current ? c.week_avg_g : wk.week_avg_g;
    let html = `<h2 class="sec-title">${isToday ? 'みんなの今日' : `みんなの ${md(sel.day)}（${wdOf(sel.day)}）`}</h2><div class="stats-grid comm-grid">`
      + `<div class="card stat"><span>${isToday ? '飲んでいる人' : '飲んでいた人'}</span><b>${Number(sel.users)}人</b></div>`
      + `<div class="card stat"><span>勝った人</span><b>${Number(sel.wins)}人</b></div>`
      + `<div class="card stat"><span>1人あたり</span><b>${avg != null ? fmtG(Number(avg)) : '—'}</b></div>`
      + '</div><div class="card comm-week">'
      + (wk ? `<div class="comm-nav"><button type="button" class="comm-arrow" data-comm-nav="-1" aria-label="前の週"${wk.start <= addDays(c.today, -371) ? ' disabled' : ''}>‹</button>`
        + `<span>${md(wk.start)}〜${md(wk.end)}</span>`
        + `<button type="button" class="comm-arrow" data-comm-nav="1" aria-label="次の週"${current ? ' disabled' : ''}>›</button></div>` : '')
      + '<div class="comm-bars">'
      + days.map((d) => {
        const h = Math.round((Number(d.users) / max) * 100);
        return `<button type="button" class="comm-col${d.day === c.today ? ' today' : ''}${d.day === sel.day ? ' sel' : ''}" data-comm-day="${d.day}" aria-label="${md(d.day)} ${Number(d.users)}人"><small>${Number(d.users)}</small>`
          + `<div class="comm-track"><i style="height:${Number(d.users) ? Math.max(6, h) : 0}%"></i></div><span>${wdOf(d.day)}</span></button>`;
      }).join('')
      + '</div>'
      + `<p class="comm-note">${current ? 'この7日' : 'この週'}　自分 <b>${fmtG(Number(myG) || 0)}</b>`
      + `${avgG != null ? `・みんなの平均 <b>${fmtG(Number(avgG))}</b>` : ''}</p>`
      + (current ? `<p class="comm-note">この30日に記録した人 ${Number(c.members) || 0}人</p>` : `<button type="button" class="link-btn comm-back" data-comm-today>今日に戻る</button>`)
      + '</div>';
    box.innerHTML = html;
  }
  async function loadCommWeek(end) {
    S.commEnd = end;
    try {
      const { data, error } = await sb.rpc('community_week', end ? { p_end: end } : {});
      if (error) throw error;
      S.commWeek = data;
    } catch (e) { toast(msg(e)); }
    renderComm();
  }
  $('#commBox').addEventListener('click', (ev) => {
    const day = ev.target.closest('[data-comm-day]');
    if (day) { S.commSel = day.dataset.commDay; renderComm(); return; }
    const nav = ev.target.closest('[data-comm-nav]');
    if (nav && !nav.disabled && S.commWeek) {
      const today = S.comm && S.comm.today;
      let end = addDays(S.commWeek.end, 7 * Number(nav.dataset.commNav));
      if (today && end >= today) end = null;
      S.commSel = end || today;
      loadCommWeek(end);
      return;
    }
    if (ev.target.closest('[data-comm-today]')) { S.commSel = null; loadCommWeek(null); }
  });

  // ---------- お知らせ ----------
  // 新しいものを上に足す。id は日付＋連番
  const NEWS = [
    { id: '2027-01-02-7', title: 'Google Health から消費カロリーも', body: ['Google Health をつなぐと、1日の消費カロリーも体の記録に入ります', '飲んだ日のアルコール分のカロリーと、その日に体を動かして消費した分を並べて見られます（もうつないでいる人は、一度つなぎ直してください）'] },
    { id: '2027-01-02-6', title: 'Google Health から心拍と体重も', body: ['健康タブで Google Health をつなぐと、睡眠のほかに安静時心拍数・心拍変動（HRV）・体重も体の記録に入ります（Fitbit のほか、Google Health に取り込んだヘルスケアの記録も入ります）', 'お酒を飲んだ翌朝と飲まなかった朝の心拍を並べて見られます（もうつないでいる人は、一度つなぎ直してください）'] },
    { id: '2027-01-02-5', title: 'Fitbit の睡眠を読み込めるように', body: ['健康タブの体の記録で「Fitbit の睡眠」をつなぐと、眠っていた時間が体の記録に入ります', '飲んだ次の朝の睡眠が6時間より短いときは、翌朝の体調の「あったこと」に寝不足が入ります（外せば入れ直しません）'] },
    { id: '2027-01-02-4', title: 'お店を二日酔いの少ない順に', body: ['お店ティア表の上で「二日酔いの少ない順」を選ぶと、行った次の朝に二日酔いになった割合の少ない順に並びます', 'よく行くお店ほど回数が多くなるので、回数ではなく割合で並べています（体調を2日以上入れたお店だけ）'] },
    { id: '2027-01-02-3', title: 'あったことごとの二日酔い・お店ごとの二日酔い', body: ['「あったこと」は、二日酔いがなかった日にもつけられます', 'つけた日が増えると、体調と量の関係に、寝不足の日とほかの日の二日酔いの割合が並びます（量の平均もいっしょに出ます）', 'お店の画面に、行った次の朝の二日酔いの割合が出ます', '設定から、翌朝の体調を CSV で書き出せます（あったこと・メモも入ります）'] },
    { id: '2027-01-02-2', title: '二日酔いの日のメモ・お店ごとの量', body: ['二日酔いを入れた日は、寝不足・空きっ腹などのあったことと、ひとことメモを残せます（体調と量の関係に、よくあったことが出ます）', 'お店の画面に、そのお店での1回あたりの量が出ます（ふだんより多めのお店はお知らせします）', '休肝日の曜日を変えても、前の月のふりかえりは、その月に選んでいた曜日で数えます'] },
    { id: '2027-01-02', title: '休肝日の予定の振り返り', body: ['月のふりかえりに、休肝日の予定の曜日に休めた日の数が出ます', '予定の曜日に飲まずに過ごせた次の日は、アプリを開いたときに一言出ます'] },
    { id: '2027-01-01-6', title: '休肝日の曜日・ペースの一言・1年のまとめ', body: ['休肝日にする曜日を選べるようになりました（健康タブのいちばん下の「性別・体重・休肝日の目標を変える」から）', '選んだ曜日は、今週の丸に「予定」と出ます（夕方5時ごろに通知で知らせることもできます）', '曜日ごとの「休肝日にしやすい曜日」から、そのまま休肝日の曜日にできます', '飲んでいるペースが速めのときは、記録したときに一言出ます（1日1回まで）', '集計タブの「年」に、1年のまとめが出ます（1月のうちは、カレンダーの上からも開けます）'] },
    { id: '2027-01-01-5', title: '曜日ごと・飲むペース', body: ['健康タブに「曜日ごと」を足しました（直近12週で、飲むことが多い曜日と休肝日にしやすい曜日がわかります）', 'カレンダーでその日を開くと、何時間で飲んだかと1時間あたりの量が出ます（記録が2回以上ある日）', '体調と量の関係に「飲むペース」を足しました（ゆっくり飲んだ日と速めの日で、二日酔いをくらべられます）'] },
    { id: '2027-01-01-4', title: '休肝日の続き具合・お酒ごとの目安', body: ['健康タブの今週に、休肝日が何日続いているかと、休肝日の目標を何週続けられたかが出ます', '月のふりかえりに、二日酔いなしの日の数が出ます（先月とくらべられます）', '体調の記録がたまると、体調と量の関係に「お酒ごとのあなたの目安」が、いつもの1杯で何杯までかで出ます'] },
    { id: '2027-01-01-3', title: '翌朝の体調をすぐ入れられるように', body: ['飲んだ次の日は、カレンダーの上でも翌朝の二日酔いをワンタップで入れられます', 'Android は、翌朝の通知の「なし」を押すだけで記録できます', '体調の記録が5日分たまると、健康タブの今週に「あなたの1日の目安」が出ます', 'その日の量があなたの目安を超えたときは、その日の画面でお知らせします'] },
    { id: '2027-01-01-2', title: 'お店に来た日・地図で探す', body: ['お店の評価の画面のいちばん下に、来店した日が並びます', '日付を押すと、その日の記録が開きます', '行きたいお店の画面の「地図で探す」で、店名とエリアから地図を開けます', 'メモに書いたリンクも、そこから開けます'] },
    { id: '2027-01-01', title: 'お店の名前の直し方・行きたいお店のメモ', body: ['お店の評価の画面で「ちがう名前で入れた来店」を選ぶと、その名前で入れた記録をこのお店の名前に直せます', '店名を、もう登録してあるお店の名前に変えると、来店の記録をそちらにまとめられます', '行きたいお店のメモは、何行でも書けるようになりました（1000文字まで）'] },
    { id: '2026-12-29-10', title: '話して入力', body: ['記録の画面の上にある「話して入力」で、飲んだものを話すと入ります', 'マイクを押して話し、話し終わったらもう一度押すと入ります（黙ると自動で止まります）', '何回でも続けて話せて、2回目からは前の続きに足されます', '「生中2杯とハイボール1杯、しみずで」「日本酒2合、8時から」のように話します', '「そのあと○○で」と話すと、はしご酒として2軒目に入ります', '入るだけで保存はされないので、内容を見て「記録する」を押してください'] },
    { id: '2026-12-29-9', title: '割り勘', body: ['お店ごとに金額・払った人・いた人を入れると、だれがだれにいくら渡すかが出ます', 'その日の画面のいちばん下の「割り勘を計算する」か、設定の「割り勘」から開けます', '途中の店だけ来た人や先に帰った人は、そのお店の「いた人」から外します', '結果はコピーして LINE などに貼れます'] },
    { id: '2026-12-29-8', title: 'みんなの行きたいお店', body: ['お店タブのいちばん下に、みんなが行きたいお店を多い順に出しました', '「＋ 行きたい」で、自分の行きたいお店に足せます', 'だれが入れたかとメモは出ず、人数だけが出ます', '出したくないときは、設定の「表示名と公開」で外せます'] },
    { id: '2026-12-29-7', title: '画面の整理', body: ['健康タブの体調と量の関係を1枚にまとめ、週ごとの量は集計タブに移しました', '性別・体重・休肝日の目標は、設定の「記録」か健康タブのいちばん下から変えられます', '集計タブは自分の数字を先に出し、「みんなの今日」をいちばん下にしました', '記録の「軒数」は、お酒の下の「＋ はしご酒」から足す形にしました'] },
    { id: '2026-12-29-6', title: '使い方', body: ['設定の「使い方」に、Pintfit でできることをまとめました', 'それぞれの項目から、その画面へそのまま移れます'] },
    { id: '2026-12-29-5', title: '設定を見やすく', body: ['設定は項目の一覧から選んで開く形にし、左上の「‹ 設定」で一覧に戻るようにしました', '通知のオン・オフは一覧でそのまま切り替えられ、受け取る内容と時間は「受け取る内容と時間」から選べます'] },
    { id: '2026-12-29-4', title: '水のリマインド', body: ['飲んでいる間、決まった間隔で「水を一杯どうぞ」と、その日ここまでの純アルコールが届きます', 'その日の最初の1杯から数えて、最後の記録から2時間たつと止まります', '設定の「通知」で、オン・オフと間隔（30〜90分）を選べます'] },
    { id: '2026-12-29-3', title: '体調と量の関係・みんなの前の週', body: ['体調の記録が5日分たまると、健康タブで量やお酒、飲み終わった時間ごとの二日酔いの割合が見られます', '「みんなの今日」は ‹ › で前の週も見られ、曜日を押すとその日の人数と平均が出ます'] },
    { id: '2026-12-29-2', title: '決まった時間の通知', body: ['飲んだ翌朝に体調をきく通知が届き、押すと体調の入力が開きます', '記録がない日の夜の通知と、月のはじめのふりかえりの通知もあります', '設定の「通知」で、それぞれのオン・オフと時刻を選べます'] },
    { id: '2026-12-29', title: 'スマホへの通知', body: ['設定の「通知」で、この端末で通知を受け取れます', '自分の WIN に ❤️ が届いたときと、お知らせが出たときに届きます', 'だれかが勝ったときの通知は、オンにしたときだけ届きます', 'iPhone はホーム画面に追加して開いたときに使えます'] },
    { id: '2026-12-28', title: 'ブランデーとテキーラ', body: ['お酒の種類に「ブランデー」と「テキーラ」を足しました', '度数は40%で入り、お酒に合わせて変えられます', 'テキーラのカクテルは、テキーラそのものの量（45ml）で数えます'] },
    { id: '2026-12-27-3', title: '勝った人に ❤️', body: ['お知らせの「勝った人」で ♡ を押すと ❤️ を送れて、もう一度押すと取り消せます', '自分の WIN に ❤️ が届くと、お知らせに点がつきます', '送った人のうち、名前を出している人は名前が出ます'] },
    { id: '2026-12-27-2', title: 'CSV の取り込み', body: ['設定の「データ」から、書き出した CSV やほかのアプリの飲酒記録を取り込めます', 'もう入っている記録は、二重にならないよう飛ばします'] },
    { id: '2026-12-27', title: '電波がないときも記録', body: ['地下のお店など電波がないところで記録すると、この端末に置いておき、つながったら送ります', 'まだ送っていない記録には「未送信」と出て、直したり消したりもできます', '電波がなくてもアプリを開け、前に読んだ記録が出ます'] },
    { id: '2026-12-26-4', title: '場所の候補', body: ['記録の「場所」の下に最近行った場所が並び、押すとそのまま入ります', '文字を入れると、名前に含むお店にしぼれます'] },
    { id: '2026-12-26-3', title: '月のふりかえり', body: ['集計の「月ごと」の上に、先月との比べ、いちばん飲んだ日、休肝日の連続、よく行ったお店などのふりかえりが出ます', '「画像にする」で、写真に保存したり友達に送ったりできます', '月が変わると、カレンダーの上に先月のふりかえりが出ます'] },
    { id: '2026-12-26-2', title: 'よく飲むお酒', body: ['設定の「よく飲むお酒」で選んだお酒が、記録のときの一覧の上に出ます', '選んだ順に並び、「お酒を足す」でもその順に出ます'] },
    { id: '2026-12-26', title: '果実酒', body: ['お酒の種類に「果実酒」（梅酒やあんず酒など）を足しました', '量はソーダや水を含めない、果実酒そのものの量です', '度数は12%で入り、お酒に合わせて変えられます'] },
    { id: '2026-12-25-3', title: 'ロゴでホームへ・勝利のひとこと', body: ['上の「Pintfit」を押すと、今日のカレンダーに戻って読み直します', 'WIN した日は、その日の画面から入れた「勝利のひとこと」がお知らせの「勝った人」に出ます'] },
    { id: '2026-12-25-2', title: 'みんなの今日・勝った人のお知らせ', body: ['「みんなの今日」で、今日飲んでいる人の数と1人あたりの量が見られます', '自分との戦いに勝った（WIN）人がいると、お知らせに届きます', '名前を出すかどうかは設定の「表示名と公開」で選べ、出さないときは「だれか」になります'] },
    { id: '2026-12-25', title: '＋1・王冠・行きたいお店', body: ['その日の記録の右にある「＋1」で、同じお酒をもう1杯足せます', 'カレンダーのマスは、ビール3L（純アルコール120g）でいっぱいになるようにしました', 'WIN は瓶ビールの王冠の形になりました', 'お店タブの「行きたいお店」は、行ったら評価待ちに並びます', 'お店の評価に、入れなくてもいい「好み」を足しました'] },
    { id: '2026-12-21', title: '見た目を選べるように', body: ['設定の「見た目」で、ビール・黒ビール・端末に合わせるから選べます', '健康タブで体重・血圧・睡眠を記録できます', '設定から記録を CSV で書き出せます'] },
    { id: '2026-12-20', title: '0.5杯とハイボールの量', body: ['杯数を 0.5杯ずつ入れられます', 'ハイボール・サワーの量を、氷を除いた中身の量にしました'] },
    { id: '2026-12-19', title: 'ヘルスケアに送る', body: ['設定の「ヘルスケア」から、iPhone のヘルスケアに飲酒量を送れます'] },
  ];
  const NEWS_KEY = 'pintfit.newsSeen';
  const ANN_KEY = 'pintfit.annSeen';
  const lsGet = (k) => { try { return localStorage.getItem(k) || ''; } catch (_) { return ''; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (_) { /* なくてもよい */ } };
  function newsUnread() {
    const annTop = S.ann.length ? String(S.ann[0].created_at) : '';
    return NEWS[0].id > lsGet(NEWS_KEY) || annTop > lsGet(ANN_KEY);
  }
  function markNewsSeen() {
    lsSet(NEWS_KEY, NEWS[0].id);
    if (S.ann.length) lsSet(ANN_KEY, String(S.ann[0].created_at));
  }
  // アプリに書いた更新と、管理者メニューから出したお知らせを、新しい順に並べる
  function newsItems() {
    const fixed = NEWS.map((n) => { const [y, m, d] = n.id.split('-').map(Number); return { t: new Date(y, m - 1, d, 12).getTime(), title: n.title, body: n.body }; });
    const ann = S.ann.map((a) => ({ t: new Date(a.created_at).getTime(), title: a.title, body: String(a.body).split(/\n+/).map((x) => x.trim()).filter(Boolean) }));
    return ann.concat(fixed).sort((a, b) => b.t - a.t);
  }
  function paintNewsDot() {
    const nu = newsUnread(), wu = newWins().length > 0 || newLikes() > 0;
    $('#winSegBtn').closest('.seg').hidden = S.wins === false && !S.isAdmin;
    $('#newsDot').hidden = !(nu || wu);
    $('#newsSegDot').hidden = !nu;
    $('#winSegDot').hidden = !wu;
  }
  function showNewsSeg(seg) {
    $$('[data-news]').forEach((b) => b.classList.toggle('on', b.dataset.news === seg));
    $('#winList').hidden = seg !== 'win';
    $('#newsList').hidden = seg !== 'news';
    if (seg === 'win') { renderWinList(); markWinsSeen(); }
    else markNewsSeen();
    paintNewsDot();
  }
  $('#newsBtn').addEventListener('click', () => {
    track('news');
    $('#newsList').innerHTML = newsItems().map((n) => {
      const d = new Date(n.t);
      return `<article class="news-item"><small>${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}</small><h4>${esc(n.title)}</h4>`
        + `<ul>${n.body.map((t) => `<li>${esc(t)}</li>`).join('')}</ul></article>`;
    }).join('');
    // 新しい更新があって WIN に新しいものがなければ、更新から見せる
    showNewsSeg((newsUnread() && !newWins().length && !newLikes()) || (S.wins === false && !S.isAdmin) ? 'news' : 'win');
    showSheet('#newsSheet');
  });
  $$('[data-news]').forEach((b) => b.addEventListener('click', () => showNewsSeg(b.dataset.news)));
  $('#winList').addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-like]');
    if (!b || b.disabled) return;
    const w = S.wins.find((x) => x.win_key === b.dataset.like);
    if (!w) return;
    const on = !w.liked;
    const before = { liked: w.liked, likes: w.likes };
    w.liked = on; w.likes = Math.max(0, Number(w.likes || 0) + (on ? 1 : -1));
    renderWinList();
    if (on) track('like');
    const { data, error } = await sb.rpc('like_win', { p_key: w.win_key, p_on: on });
    if (error) {
      Object.assign(w, before); renderWinList();
      toast(/win_not_found/.test(String(error.message)) ? 'この WIN には、もう押せません' : msg(error));
      return;
    }
    if (typeof data === 'number') { w.likes = data; renderWinList(); }
    if (on) notify('like', w.win_key);
  });
  // 管理者：ふさわしくないひとことを消す
  $('#winList').addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-cmt-del]');
    if (!b || !confirm('このひとことを消しますか？')) return;
    b.disabled = true;
    const { error } = await sb.rpc('admin_delete_win_comment', { p_id: b.dataset.cmtDel });
    if (error) { toast(msg(error)); b.disabled = false; return; }
    S.wins = S.wins.map((w) => (w.comment_id === b.dataset.cmtDel ? { ...w, comment: null, comment_id: null } : w));
    renderWinList(); toast('消しました');
  });
  paintNewsDot();
  function publicUrl() {
    return S.profile ? `${location.origin}${location.pathname}?tier=${S.profile.public_token}` : '';
  }
  function paintPublic() {
    const on = !!(S.profile && S.profile.tier_public);
    $('#pubLinkBox').hidden = !on;
    $('#inviteTierBox').hidden = !on;
    paintInvite();
    if (on) {
      $('#pubLink').value = publicUrl();
      $('#pubOpen').href = publicUrl();
    }
  }
  // ---------- パスキー ----------
  $('#passkeyLoginBox').hidden = !PASSKEY_OK;
  $('#passkeyLogin').addEventListener('click', async () => {
    const m = $('#authMsg');
    const btn = $('#passkeyLogin');
    m.className = 'msg'; m.textContent = '';
    btn.disabled = true;
    try {
      const { error } = await sb.auth.signInWithPasskey();
      if (error) throw error;
      // ログインできたら、画面の切り替えはログイン状態の変化で自動で行われる
    } catch (e) {
      m.textContent = msg(e);
    } finally {
      btn.disabled = false;
    }
  });

  async function refreshPasskeys() {
    const box = $('#passkeyBox');
    box.hidden = !PASSKEY_OK;
    $('#passkeyNo').hidden = PASSKEY_OK;
    if (!PASSKEY_OK) return;
    const list = $('#passkeyList');
    $('#passkeyMsg').className = 'msg';
    $('#passkeyMsg').textContent = '';
    list.innerHTML = '<p class="hint">確認しています…</p>';
    try {
      const { data, error } = await sb.auth.passkey.list();
      if (error) throw error;
      const keys = Array.isArray(data) ? data : (data && (data.passkeys || data.items)) || [];
      list.innerHTML = keys.length
        ? keys.map((k) => {
          const d = k.created_at ? new Date(k.created_at) : null;
          const used = k.last_used_at ? new Date(k.last_used_at) : null;
          return `<div class="pk-row"><div><b>${esc(k.friendly_name || 'パスキー')}</b>`
            + `<small>${d ? `登録 ${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}` : ''}${used ? `・最後に使用 ${used.getMonth() + 1}/${used.getDate()}` : ''}</small></div>`
            + `<button type="button" class="btn danger pk-del" data-pk="${esc(k.id)}">削除</button></div>`;
        }).join('')
        : '<p class="hint">まだ登録されていません</p>';
    } catch (e) {
      list.innerHTML = '';
      $('#passkeyMsg').textContent = msg(e);
    }
  }
  $('#passkeyAdd').addEventListener('click', async () => {
    const m = $('#passkeyMsg');
    const btn = $('#passkeyAdd');
    m.className = 'msg'; m.textContent = '';
    btn.disabled = true;
    try {
      const { error } = await sb.auth.registerPasskey();
      if (error) throw error;
      await refreshPasskeys();
      $('#passkeyMsg').className = 'msg ok';
      $('#passkeyMsg').textContent = 'パスキーを登録しました';
    } catch (e) {
      m.textContent = msg(e);
    } finally {
      btn.disabled = false;
    }
  });
  $('#passkeyList').addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-pk]');
    if (!b || !confirm('このパスキーを削除しますか？')) return;
    try {
      const { error } = await sb.auth.passkey.delete({ passkeyId: b.dataset.pk });
      if (error) throw error;
      await refreshPasskeys();
      toast('パスキーを削除しました');
    } catch (e) {
      $('#passkeyMsg').textContent = msg(e);
    }
  });

  function renderFavKinds() {
    const favs = favKinds();
    $('#favKinds').innerHTML = KINDS.map((k) => {
      const i = favs.indexOf(k.name);
      return `<button type="button" class="chip${i >= 0 ? ' on' : ''}" data-fav-kind="${esc(k.name)}" aria-pressed="${i >= 0}">`
        + `${i >= 0 ? `<i>${i + 1}</i>` : ''}${esc(k.name)}</button>`;
    }).join('');
  }
  let favSaveTimer = 0;
  $('#favKinds').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-fav-kind]');
    if (!b) return;
    const n = b.dataset.favKind;
    const favs = favKinds();
    S.favKinds = favs.includes(n) ? favs.filter((x) => x !== n) : favs.concat(n);
    track('fav_kinds');
    renderFavKinds();
    clearTimeout(favSaveTimer);
    favSaveTimer = setTimeout(async () => {
      const { error } = await sb.auth.updateUser({ data: { fav_kinds: S.favKinds } });
      if (error) toast(msg(error));
    }, 700);
  });
  const SET_TITLES = { guide: '使い方', fav: 'よく飲むお酒', push: '通知の内容と時間', invite: '友達に紹介', hk: 'ヘルスケア', pub: '表示名と公開', mfa: '二段階認証', passkey: 'パスキー', data: 'CSV の書き出し・取り込み', pw: 'パスワード' };
  function setPage(key) {
    const sheet = $('#settingsSheet');
    const page = key && sheet.querySelector(`.set-page[data-page="${key}"]`);
    sheet.classList.toggle('in-page', !!page);
    $$('#settingsSheet .set-page').forEach((p) => p.classList.toggle('on', p === page));
    $('#setBack').hidden = !page;
    $('#setTitle').textContent = page ? SET_TITLES[key] || '' : '設定';
    sheet.querySelector('.sheet').scrollTop = 0;
    if (!page) paintSetRows();
    else track('settings', key);
    if (key === 'guide') { renderGuide(); guideSeen(); }
  }

  // ---------- 使い方（できることの一覧。順に進める案内はしない） ----------
  const GUIDE_KEY = 'pintfit.guideSeen';
  function guideSeen() {
    try { localStorage.setItem(GUIDE_KEY, '1'); } catch (_) { /* なくてもよい */ }
    $('#guideBanner').hidden = true;
    paintA2hs();
  }
  function paintGuideBanner() {
    let seen = false;
    try { seen = !!localStorage.getItem(GUIDE_KEY); } catch (_) { seen = true; }
    // 記録がまだ少ない人にだけ、小さく出す
    $('#guideBanner').hidden = seen || !S.loaded || S.drinks.length >= 5;
    if (!$('#guideBanner').hidden) $('#a2hsBanner').hidden = true;
  }
  function renderGuide() {
    const go = (to, label) => `<button type="button" class="guide-go" data-guide-go="${to}">${label}<i aria-hidden="true">›</i></button>`;
    const sec = (title, items, link) => `<h5 class="guide-h">${title}</h5><div class="guide-card"><ul>${items.map((x) => `<li>${x}</li>`).join('')}</ul>${link || ''}</div>`;
    const pushOk = !$('#pushGroup').hidden;
    $('#guideBox').innerHTML = '<p class="hint guide-lead">飲んだ量を記録して、ふりかえるアプリです</p>'
      + sec('記録する', [
        '「＋ 飲んだ」でお酒と杯数を選ぶと、純アルコールの量が出ます',
        '1日は朝5時で区切るので、深夜に飲んだ分は前の日に入ります',
        'その日の記録の「＋1」で、同じお酒をもう1杯足せます',
        'お店の名前は、前に行ったところから選べます',
        '電波がない場所でも記録でき、つながったら送ります',
        '記録の画面の「話して入力」で、「生中2杯とハイボール1杯、しみずで」のように話すと入ります',
      ], go('record', '記録する'))
      + sec('カレンダー', [
        'マスは純アルコール120g（ビール3L）でいっぱいになります',
        '120g に届いた日は王冠の WIN になり、その日の画面で「勝利のひとこと」を入れられます',
        '月が変わると、先月のふりかえりが上に出ます',
      ], go('tab:cal', 'カレンダーを開く'))
      + sec('健康', [
        '今週の量と休肝日を、国の目安とくらべて見られます',
        '体重を入れると、アルコールが抜ける時刻の目安が出ます',
        '翌朝の体調を入れていくと、何gから二日酔いになりやすいかが見えてきます',
        '体重・血圧・睡眠も記録できます',
      ], go('tab:health', '健康を開く'))
      + sec('集計', [
        '月ごと・曜日ごと・時間帯ごとの量と、よく飲むお酒や場所が見られます',
        '月のふりかえりは「画像にする」で保存や共有ができます',
        '「みんなの今日」で、ほかの人が今日どれくらい飲んでいるかを人数と平均で見られます',
      ], go('tab:stats', '集計を開く'))
      + sec('お店', [
        '行ったお店に点をつけると自分のティア表ができ、公開もできます',
        '行きたいお店をメモしておけます',
        'みんなの行きたいお店から、自分の行きたいお店に足せます',
      ], go('tab:shops', 'お店を開く'))
      + sec('みんなと', [
        'WIN した人は「お知らせ」に出て、❤️ を送り合えます',
        '名前を出すかどうかは自分で選べ、出さないときは「だれか」になります',
      ], go('set:pub', '表示名と公開') + go('set:invite', '友達に紹介'))
      + (pushOk ? sec('通知', [
        '❤️ が届いたとき、飲んだ翌朝、飲んでいる間の水のリマインドなどに届きます',
        'どれを受け取るか、何時に届くかを選べます',
      ], go('set:push', '通知を設定する')) : '')
      + sec('あると便利', [
        'よく飲むお酒を選ぶと、記録のときに上に出ます',
        'ホーム画面に追加すると、アプリのように開けます',
        'iPhone のヘルスケアに飲酒量を送れます',
        '記録は CSV で書き出し・取り込みができます',
        '飲み会のあと、お店ごとに払った人を入れると、だれがだれにいくら渡すかが出ます',
      ], go('split', '割り勘') + go('set:fav', 'よく飲むお酒') + go('a2hs', 'ホーム画面に追加') + go('set:hk', 'ヘルスケア') + go('set:data', 'CSV'));
  }
  $('#guideBox').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-guide-go]');
    if (!b) return;
    const to = b.dataset.guideGo;
    track('guide_go', to);
    if (to.startsWith('set:')) { setPage(to.slice(4)); return; }
    if (to === 'a2hs') { openA2hs(); return; }
    if (to === 'split') { closeSheets(); openSplit(null); return; }
    closeSheets();
    const tab = to === 'record' ? 'cal' : to.slice(4);
    const tb = $(`.tab-btn[data-tab="${tab}"]`);
    if (tb && S.tab !== tab) tb.click();
    window.scrollTo(0, 0);
    if (to === 'record') $('#fab').click();
  });
  $('#guideOpen').addEventListener('click', () => { openSettings(); setPage('guide'); });
  $('#guideClose').addEventListener('click', guideSeen);
  function paintSetRows() {
    const favs = favKinds();
    $('#rowFav').textContent = favs.length ? favs.slice(0, 2).join('・') + (favs.length > 2 ? ` ほか${favs.length - 2}` : '') : 'なし';
    $('#rowHk').textContent = DEVICE !== 'ios' ? 'iPhone のみ' : hkOn() ? 'オン' : 'オフ';
    const pp = prof();
    $('#rowProf').textContent = [{ male: '男性', female: '女性' }[pp.sex], pp.weight_kg ? `${Number(pp.weight_kg)}kg` : ''].filter(Boolean).join('・') || '未設定';
    const nm = S.profile && S.profile.display_name;
    $('#rowPub').textContent = nm || '未設定';
    const ms = $('#mfaStatus').textContent;
    $('#rowMfa').textContent = ms === 'オン' || ms === 'オフ' ? ms : '';
    $('#rowA2hs').textContent = isStandalone() ? '追加済み' : '';
  }
  $('#settingsSheet').addEventListener('click', (ev) => {
    const r = ev.target.closest('[data-set-page]');
    if (r) { setPage(r.dataset.setPage); return; }
    if (ev.target.closest('#setBack')) { setPage(null); return; }
    if (ev.target.closest('#adminRow')) $('#adminOpen').click();
    if (ev.target.closest('#profRow')) openHealth();
    if (ev.target.closest('#splitRow')) openSplit(null);
  });
  function openSettings() {
    track('settings');
    setPage(null);
    renderPush();
    renderFavKinds();
    $('#setEmail').textContent = S.user && S.user.email ? `ログイン中：${S.user.email}` : '';
    $('#pubName').value = S.profile ? S.profile.display_name : '';
    $('#pubToggle').checked = !!(S.profile && S.profile.tier_public);
    $('#winPubToggle').checked = !!(S.profile && S.profile.win_public);
    $('#winPubBox').hidden = !can('winPub');
    $('#wishPubToggle').checked = !(S.profile && S.profile.wish_public === false);
    $('#wishPubBox').hidden = !S.ready.wishPub;
    $('#pubMsg').className = 'msg';
    $('#pubMsg').textContent = '';
    paintPublic();
    refreshMfa();
    refreshPasskeys();
    $('#adminSec').hidden = !S.isAdmin;
    $('#adminRow').hidden = !S.isAdmin;
    paintHk();
    $('#pwNew').value = ''; $('#pwMsg').textContent = '';
    paintSetRows();
    showSheet('#settingsSheet');
  }

  // ---------- 管理者メニュー ----------
  $('#adminOpen').addEventListener('click', () => {
    showSheet('#adminSheet');
    loadAdminPanel();
  });
  $('#adminReload').addEventListener('click', () => loadAdminPanel());
  $$('[data-admin-tab]').forEach((b) => b.addEventListener('click', () => {
    $$('[data-admin-tab]').forEach((x) => x.classList.toggle('on', x === b));
    $$('[data-admin-pane]').forEach((x) => { x.hidden = x.dataset.adminPane !== b.dataset.adminTab; });
    if (b.dataset.adminTab === 'ana') loadAnalytics();
  }));
  // 管理者メニュー：1つの欄の読み込みに失敗しても、ほかの欄は出す
  const adminFail = (e) => {
    const m = String((e && e.message) || '');
    return `<p class="hint">${esc(/not_admin/.test(m) ? '管理者として確認できませんでした' : /schema\.sql/.test(m) ? m : msg(e))}</p>`;
  };
  async function adminRpc(name, args) {
    const { data, error } = await sb.rpc(name, args || {});
    if (error) throw (/Could not find the function/i.test(String(error.message)) ? new Error('Supabase で schema.sql の全文を実行すると見られます') : error);
    return data || [];
  }
  function miniChart(rows, key, label, opts) {
    const o = opts || {};
    const max = Math.max(1, ...rows.map((r) => Number(r[key])));
    const total = o.head != null ? o.head : rows.reduce((a, r) => a + Number(r[key]), 0).toLocaleString('ja-JP');
    const name = o.name || ((r) => { const [, m, d] = String(r.day).split('-').map(Number); return `${m}/${d}`; });
    return `<div class="mini"><div class="mini-head"><span>${label}<small class="mini-pick"></small></span><b>${total}</b></div><div class="mini-bars">`
      + rows.map((r) => `<span class="col" data-pick="${esc(name(r))}　${Number(r[key]).toLocaleString('ja-JP')}${o.unit || ''}"><i style="height:${Number(r[key]) ? Math.max(4, Math.round((Number(r[key]) / max) * 100)) : 0}%"></i></span>`).join('')
      + `</div>${o.axis || ''}</div>`;
  }
  $('#adminSheet').addEventListener('click', (ev) => {
    const c = ev.target.closest('.mini-bars .col');
    if (!c) return;
    const mini = c.closest('.mini');
    mini.querySelectorAll('.col.on').forEach((x) => x.classList.remove('on'));
    c.classList.add('on');
    mini.querySelector('.mini-pick').textContent = c.dataset.pick;
  });
  // ---------- 分析 ----------
  const FEATURE_NAMES = {
    record: '記録する', edit: '記録を直す', plus1: '＋1', like: '勝った人に ❤️', push_on: '通知を受け取る', shop: 'お店を評価', shop_merge: 'お店をまとめる', wish: '行きたいお店', win_comment: '勝利のひとこと', split: '割り勘', cond: '翌朝の体調', plan_wday: '休肝日の曜日を決める', free_done: '休肝日にできた一言', cond_tag: '二日酔いの日にあったこと', csv_cond: '翌朝の体調 CSV', shop_hang: '二日酔いの少ない順', google_shape: 'Google Health（形）', google_err: 'Google Health（失敗）', google_link: 'Google Health 連携', google_sync: 'Google Health を読む', pace_tip: 'ペースの一言', voice: '話して入力', voice_err: '話して入力（聞き取れず）', voice_reconnect: '話して入力（つなぎ直し）', voice_sr: '話して入力（聞き取りの記録）',
    body: '体の記録', review_img: 'ふりかえりの画像', csv_export: 'CSV 書き出し', csv_import: 'CSV 取り込み', news: 'お知らせを見る',
    settings: '設定を開く', fav_kinds: 'よく飲むお酒', theme: '見た目を変える',
  };
  const TAB_NAMES = { cal: 'カレンダー', health: '健康', stats: '集計', shops: 'お店' };
  const DEVICE_NAMES = { ios: 'iPhone・iPad', android: 'Android', pc: 'パソコン' };
  let anaDays = 30;
  const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : '—');
  async function loadAnalytics() {
    const box = $('#anaBody');
    box.innerHTML = '<p class="hint">読み込んでいます…</p>';
    let a;
    try {
      const { data, error } = await sb.rpc('admin_analytics', { p_days: anaDays });
      if (error) throw (/Could not find the function/i.test(String(error.message)) ? new Error('Supabase で schema.sql の全文を実行すると見られます') : error);
      a = data || {};
    } catch (e) {
      const m = String((e && e.message) || '');
      box.innerHTML = `<p class="hint">${esc(/schema\.sql/.test(m) ? m : /not_admin/.test(m) ? '管理者として確認できませんでした' : msg(e))}</p>`;
      return;
    }
    const n = (v) => Number(v || 0).toLocaleString('ja-JP');
    const since = a.tracked_since ? new Date(a.tracked_since) : null;
    const fresh = !since || Date.now() - since.getTime() < anaDays * 864e5;
    const daily = a.daily || [];
    const f = (i) => { if (!daily[i]) return ''; const [, m, d] = String(daily[i].day).split('-').map(Number); return `${m}/${d}`; };
    // 棒の右の数字は、行ごとに決める
    const barList = (list) => (list.length
      ? `<div class="card ana-bars">${list.map((r) => { const max = Math.max(1, ...list.map((x) => x.v));
        return `<div class="ab-row"><div class="ab-top"><span>${esc(r.label)}</span><b>${r.text}</b></div><span class="ab-track"><i style="width:${r.v ? Math.max(1.5, (r.v / max) * 100) : 0}%"></i></span></div>`; }).join('')}</div>`
      : '<p class="empty card">まだありません</p>');
    const fu = a.funnel || {};
    const st = a.standalone || {};
    const devTotal = (a.devices || []).reduce((s, d) => s + Number(d.users), 0);
    const homeTotal = Number(st.home || 0) + Number(st.browser || 0);
    const cohortCell = (v) => { const [x, y] = String(v || '0/0').split('/').map(Number); return y ? `${Math.round((x / y) * 100)}%<small>${x}/${y}</small>` : '—'; };
    box.innerHTML = (fresh && since ? `<p class="hint">使われ方は ${since.getMonth() + 1}/${since.getDate()} から記録していて、それより前は記録の日付だけで数えます</p>` : '')
      + (!since ? '<p class="hint">使われ方は、アプリが開かれると記録されていきます</p>' : '')
      + '<div class="stats-grid">'
      + `<div class="card stat"><span>今日使った人</span><b>${n(a.dau)}人</b><small>開いたか記録した人</small></div>`
      + `<div class="card stat"><span>この7日</span><b>${n(a.wau)}人</b><small>30日では ${n(a.mau)}人</small></div>`
      + `<div class="card stat"><span>1日あたり</span><b>${Number(a.avg_dau || 0).toLocaleString('ja-JP')}人</b><small>この${a.days}日の平均</small></div>`
      + `<div class="card stat"><span>定着率</span><b>${pct(Number(a.avg_dau || 0), Number(a.mau || 0))}</b><small>1日あたり ÷ 30日の人数</small></div>`
      + '</div>'
      + `<h4 class="admin-h">使った人（日ごと）</h4><div class="card admin-daily">`
      + miniChart(daily, 'users', 'タップで数', { head: `${n(a.period_users)}人`, unit: '人', axis: `<div class="mini-axis"><span>${f(0)}</span><span>${f(daily.length - 1)}</span></div>` })
      + '</div>'
      + `<h4 class="admin-h">開いた時間帯</h4><div class="card admin-daily">`
      + miniChart((a.hours || []).map((v, h) => ({ h, v })), 'v', 'タップで数', { head: `${n((a.hours || []).reduce((s, v) => s + Number(v), 0))}回`, unit: '回', name: (r) => `${r.h}時台`,
        axis: '<div class="mini-axis"><span>0時</span><span>6時</span><span>12時</span><span>18時</span><span>23時</span></div>' })
      + '</div>'
      + `<h4 class="admin-h">はじめの一歩</h4><p class="hint">この${a.days}日に登録した人のうち</p>`
      + barList([
        { label: '登録した', v: Number(fu.signed_up || 0), text: `${n(fu.signed_up)}人` },
        { label: '1件以上記録', v: Number(fu.recorded || 0), text: `${n(fu.recorded)}人・${pct(fu.recorded, fu.signed_up)}` },
        { label: '3日以上記録', v: Number(fu.three_days || 0), text: `${n(fu.three_days)}人・${pct(fu.three_days, fu.signed_up)}` },
        { label: 'お店を評価', v: Number(fu.rated || 0), text: `${n(fu.rated)}人・${pct(fu.rated, fu.signed_up)}` },
      ])
      + `<h4 class="admin-h">続けて使っている人</h4><p class="hint">登録した週ごとに、その後の週にも使った人の割合</p>`
      + ((a.cohorts || []).length ? `<div class="card cohort"><table><thead><tr><th>登録した週</th><th>人数</th><th>1週後</th><th>2週後</th><th>4週後</th></tr></thead><tbody>`
        + a.cohorts.map((c) => { const d = parseYmd(String(c.week)); return `<tr><th>${d.getMonth() + 1}/${d.getDate()}〜</th><td>${n(c.users)}</td><td>${cohortCell(c.w1)}</td><td>${cohortCell(c.w2)}</td><td>${cohortCell(c.w4)}</td></tr>`; }).join('')
        + '</tbody></table></div>' : '<p class="empty card">まだありません</p>')
      + `<h4 class="admin-h">よく使われている機能</h4>`
      + barList((a.features || []).map((x) => ({ label: FEATURE_NAMES[x.name] || x.name, v: Number(x.users), text: `${n(x.users)}人・${n(x.count)}回` })))
      + `<h4 class="admin-h">よく開かれているタブ</h4>`
      + barList((a.tabs || []).map((x) => ({ label: TAB_NAMES[x.name] || x.name, v: Number(x.count), text: `${n(x.count)}回・${n(x.users)}人` })))
      + `<h4 class="admin-h">使っている端末</h4><p class="hint">この${a.days}日に開いた人の、いちばん新しい端末</p>`
      + barList((a.devices || []).map((x) => ({ label: DEVICE_NAMES[x.name] || x.name, v: Number(x.users), text: `${n(x.users)}人・${pct(x.users, devTotal)}` })))
      + barList(homeTotal ? [
        { label: 'ホーム画面から', v: Number(st.home || 0), text: `${n(st.home)}人・${pct(st.home, homeTotal)}` },
        { label: 'ブラウザから', v: Number(st.browser || 0), text: `${n(st.browser)}人・${pct(st.browser, homeTotal)}` },
      ] : []);
  }
  $('#anaRange').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-ana-days]');
    if (!b) return;
    anaDays = Number(b.dataset.anaDays);
    $$('[data-ana-days]').forEach((x) => x.classList.toggle('on', x === b));
    loadAnalytics();
  });
  async function loadAdminExtras() {
    adminUserRows = []; $('#adminUserCount').textContent = '';
    loadAdminUsers();
    const daily = $('#adminDaily'), top = $('#adminTopShops'), named = $('#adminNamed'), cmts = $('#adminCmts'), ann = $('#adminAnn'), setup = $('#adminSetup');
    [daily, top, named, cmts, ann, setup].forEach((el) => { el.innerHTML = '<p class="hint">読み込んでいます…</p>'; });
    $('#adminLogs').innerHTML = '<p class="hint">読み込んでいます…</p>';
    await Promise.all([
      adminRpc('admin_daily', { p_days: 30 }).then((rows) => {
        if (!rows.length) { daily.innerHTML = '<p class="hint">まだありません</p>'; return; }
        const f = (k) => { const [, m, d] = String(rows[k].day).split('-').map(Number); return `${m}/${d}`; };
        daily.innerHTML = miniChart(rows, 'active_users', '記録した人（日ごと・のべ）', { unit: '人' }) + miniChart(rows, 'drinks', '記録の件数', { unit: '件' }) + miniChart(rows, 'new_users', '新しく登録した人', { unit: '人' })
          + `<div class="mini-axis"><span>${f(0)}</span><span>${f(rows.length - 1)}</span></div>`;
      }).catch((e) => { daily.innerHTML = adminFail(e); }),
      adminRpc('admin_top_shops').then((rows) => {
        top.innerHTML = rows.length ? '<div class="card admin-list">' + rows.map((r, i) => `<div class="admin-row"><span class="rank">${i + 1}</span><b>${esc(r.name)}</b><small>${Number(r.users)}人・平均 ${Number(r.avg_score).toFixed(1)}</small></div>`).join('') + '</div>'
          : '<p class="empty card">まだありません</p>';
      }).catch((e) => { top.innerHTML = adminFail(e); }),
      adminRpc('admin_named_users').then((rows) => {
        named.innerHTML = rows.length ? rows.map((r) => `<div class="card admin-tier" data-ptoken="${esc(r.public_token)}"><div class="info"><b>${esc(r.display_name)}</b>`
          + `<small>${[r.tier_public ? 'ティア表を公開' : '', r.win_public ? 'お知らせに名前を出す' : ''].filter(Boolean).join('・')}</small></div>`
          + '<div class="admin-actions"><button type="button" class="btn" data-reset-name>名前を戻す</button><button type="button" class="btn" data-reset-hide>名前を戻して非公開</button></div></div>').join('')
          : '<p class="empty card">いません</p>';
      }).catch((e) => { named.innerHTML = adminFail(e); }),
      adminRpc('admin_win_comments').then((rows) => {
        cmts.innerHTML = rows.length ? rows.map((r) => { const [, m, d] = String(r.day).split('-').map(Number);
          return `<div class="card admin-tier" data-cmt-id="${esc(r.id)}"><div class="info"><b>「${esc(r.comment)}」</b><small>${esc(r.who)}・${m}/${d} の WIN</small></div>`
            + '<div class="admin-actions one"><button type="button" class="btn" data-cmt-remove>消す</button></div></div>'; }).join('')
          : '<p class="empty card">ありません</p>';
      }).catch((e) => { cmts.innerHTML = adminFail(e); }),
      sb.from('announcements').select('*').order('created_at', { ascending: false }).limit(50).then(({ data, error }) => {
        if (error) { ann.innerHTML = adminFail(isMissing(error) ? new Error('Supabase で schema.sql の全文を実行すると使えます') : error); return; }
        S.ann = data || [];
        ann.innerHTML = S.ann.length ? S.ann.map((a) => { const d = new Date(a.created_at);
          return `<div class="card admin-tier" data-ann-id="${esc(a.id)}"><div class="info"><b>${esc(a.title)}</b><small>${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()} ${hm(d)}</small>`
            + `<p class="ann-body">${esc(a.body).replace(/\n/g, '<br>')}</p></div>`
            + '<div class="admin-actions one"><button type="button" class="btn" data-ann-remove>消す</button></div></div>'; }).join('')
          : '<p class="empty card">まだありません</p>';
      }).catch((e) => { ann.innerHTML = adminFail(e); }),
      adminRpc('admin_logs').then((rows) => {
        const logs = $('#adminLogs');
        logs.innerHTML = rows.length ? '<div class="card admin-list">' + rows.map((r) => { const d = new Date(r.at);
          return `<div class="log-row"><div><b>${esc(r.action)}</b>${r.target ? `<span>${esc(r.target)}</span>` : ''}</div>`
            + (r.detail ? `<p>${esc(r.detail)}</p>` : '')
            + `<small>${d.getMonth() + 1}/${d.getDate()} ${hm(d)}・${esc(r.admin_email || '')}</small></div>`; }).join('') + '</div>'
          : '<p class="empty card">まだありません</p>';
      }).catch((e) => { $('#adminLogs').innerHTML = /schema\.sql/.test(String(e && e.message)) ? adminFail(new Error('Supabase で schema.sql の全文を実行すると見られます')) : adminFail(e); }),
      Promise.resolve(sb.rpc('google_status')).then((r) => {
        $('#googleKeyState').textContent = r && r.data && r.data.ready ? '入っています' : 'まだ入っていません';
        googleOpenBtn(!!(r && r.data && r.data.open));
      }, () => {}),
      refreshVoiceReady().then((on) => {
        $('#voiceKeyState').textContent = on ? '入っています（iPhone は録音して文字にします）' : 'まだ入っていません（iPhone は開いて1回だけ話せます）';
      }),
      adminRpc('admin_setup_status').then((rows) => {
        setup.innerHTML = rows.map((r) => `<div class="setup-row${r.ok ? ' ok' : ''}"><b>${esc(r.label)}</b><em>${r.ok ? '実行済み' : 'まだ'}</em></div>`).join('');
      }).catch((e) => { setup.innerHTML = adminFail(e); }),
    ]);
  }
  // 話して入力の文字起こしの鍵（管理者だけ。入れた鍵は画面に出さない）
  async function saveVoiceKey(del) {
    const inp = $('#voiceKeyInput');
    const v = del ? '' : inp.value.trim();
    if (!del && !/^gsk_\S{20,}$/.test(v)) { $('#voiceKeyState').textContent = 'gsk_ で始まる鍵を貼ってください'; return; }
    if (del && !confirm('文字起こしの鍵を消しますか？\niPhone は開いて1回だけ話せる状態に戻ります')) return;
    const { data, error } = await sb.rpc('admin_set_voice_key', { p_key: v });
    if (error) { $('#voiceKeyState').textContent = msg(error); return; }
    inp.value = '';
    S.voiceServer = !!data;
    $('#voiceKeyState').textContent = data ? '入れました（iPhone は録音して文字にします）' : '消しました';
  }
  async function saveGoogleKey(del) {
    const id = del ? '' : $('#googleIdInput').value.trim();
    const sec = del ? '' : $('#googleSecretInput').value.trim();
    if (!del && !/\.apps\.googleusercontent\.com$/.test(id)) { $('#googleKeyState').textContent = '….apps.googleusercontent.com で終わる ID を貼ってください'; return; }
    if (!del && sec.length < 10) { $('#googleKeyState').textContent = 'シークレットを貼ってください'; return; }
    if (del && !confirm('Google Health 連携の鍵を消しますか？\nみんなの連携が使えなくなります')) return;
    const { data, error } = await sb.rpc('admin_set_google', { p_id: id, p_secret: sec });
    if (error) { $('#googleKeyState').textContent = msg(error); return; }
    $('#googleIdInput').value = ''; $('#googleSecretInput').value = '';
    $('#googleKeyState').textContent = data ? '入れました（健康タブの体の記録に「Google Health」が出ます）' : '消しました';
    loadGoogle();
  }
  function googleOpenBtn(open) {
    const b = $('#googleOpen');
    b.dataset.open = open ? '1' : '';
    b.textContent = open ? '管理者だけにする（いまはみんなに出ています）' : 'みんなに出す';
  }
  $('#googleOpen').addEventListener('click', async () => {
    const open = !$('#googleOpen').dataset.open;
    if (open && !confirm('健康タブの「Google Health」をみんなに出しますか？\nGoogle Cloud をテスト中のままにしていると、テストユーザーに入れた人しかつなげません')) return;
    const { data, error } = await sb.rpc('admin_set_google_open', { p_open: open });
    if (error) { $('#googleKeyState').textContent = msg(error); return; }
    googleOpenBtn(!!data);
    loadGoogle();
  });
  $('#googleKeySave').addEventListener('click', () => saveGoogleKey(false));
  $('#googleKeyDel').addEventListener('click', () => saveGoogleKey(true));
  $('#voiceKeySave').addEventListener('click', () => saveVoiceKey(false));
  $('#voiceKeyDel').addEventListener('click', () => saveVoiceKey(true));
  // 登録者の一覧
  let adminUserRows = [];
  const dOr = (v) => { if (!v) return 'なし'; const d = new Date(v); return `${d.getFullYear() === new Date().getFullYear() ? '' : d.getFullYear() + '/'}${d.getMonth() + 1}/${d.getDate()}`; };
  function renderAdminUsers() {
    const q = $('#adminUserQ').value.trim().toLowerCase();
    const rows = q ? adminUserRows.filter((r) => `${r.email || ''} ${r.display_name || ''} ${r.suspended ? '停止中' : ''}`.toLowerCase().includes(q)) : adminUserRows;
    const canAct = adminUserRows.length > 0 && 'user_id' in adminUserRows[0];
    const acts = (r) => {
      if (!canAct || r.is_admin) return '';
      return `<div class="admin-actions" data-uid="${esc(r.user_id)}" data-email="${esc(r.email || '')}">`
        + (r.suspended ? '<button type="button" class="btn" data-unsuspend>利用を戻す</button>' : '<button type="button" class="btn" data-suspend>利用を止める</button>')
        + '<button type="button" class="btn danger" data-del-user>退会させる</button></div>';
    };
    $('#adminUserCount').textContent = q ? `${rows.length} / ${adminUserRows.length}人` : `${adminUserRows.length}人`;
    $('#adminUsers').innerHTML = (adminUserRows.length && !canAct ? '<p class="hint">Supabase で schema.sql の全文を実行すると、利用を止める・退会させるができます</p>' : '')
      + (rows.length ? rows.slice(0, 300).map((r) => `<div class="card admin-user${r.suspended ? ' stopped' : ''}">`
      + `<div class="au-top"><b>${esc(r.email || '（メールなし）')}</b>${r.suspended ? '<em class="stop">停止中</em>' : ''}${r.is_admin ? '<em>管理者</em>' : ''}${r.mfa ? '<em class="mfa">二段階認証</em>' : ''}</div>`
      + (r.suspended && r.suspend_reason ? `<small class="au-reason">理由：${esc(r.suspend_reason)}</small>` : '')
      + `<small class="au-name">${r.display_name ? esc(r.display_name) : '表示名なし'}</small>`
      + `<dl><div><dt>登録日</dt><dd>${dOr(r.created_at)}</dd></div><div><dt>最終ログイン</dt><dd>${dOr(r.last_sign_in_at)}</dd></div>`
      + `<div><dt>記録</dt><dd>${Number(r.drinks).toLocaleString('ja-JP')}件</dd></div><div><dt>最終記録</dt><dd>${dOr(r.last_drink_at)}</dd></div>`
      + `<div><dt>お店</dt><dd>${Number(r.shops).toLocaleString('ja-JP')}軒</dd></div></dl>${acts(r)}</div>`).join('')
      + (rows.length > 300 ? `<p class="hint">ほか ${rows.length - 300}人は、探すと出ます</p>` : '')
      : `<p class="empty card">${q ? '見つかりません' : 'いません'}</p>`);
  }
  $('#adminUserQ').addEventListener('input', renderAdminUsers);
  async function loadAdminUsers() {
    const users = $('#adminUsers');
    if (!adminUserRows.length) users.innerHTML = '<p class="hint">読み込んでいます…</p>';
    try {
      adminUserRows = await adminRpc('admin_users');
      renderAdminUsers();
    } catch (e) {
      adminUserRows = []; $('#adminUserCount').textContent = '';
      users.innerHTML = /schema\.sql/.test(String(e && e.message)) ? adminFail(new Error('Supabase で schema.sql の全文を実行すると見られます')) : adminFail(e);
    }
  }
  $('#adminUsers').addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-suspend], [data-unsuspend], [data-del-user]');
    if (!b) return;
    const box = b.closest('[data-uid]');
    const uid = box.dataset.uid, email = box.dataset.email || 'この人';
    let name, args, done;
    if (b.matches('[data-suspend]')) {
      const reason = prompt(`${email} の利用を止めると、ログインできず記録も見られなくなります\n理由のメモ（なくてもよい）`, '');
      if (reason === null) return;
      name = 'admin_suspend_user'; args = { p_user: uid, p_reason: reason }; done = '利用を止めました';
    } else if (b.matches('[data-unsuspend]')) {
      if (!confirm(`${email} の利用を戻しますか？`)) return;
      name = 'admin_unsuspend_user'; args = { p_user: uid }; done = '利用を戻しました';
    } else {
      const typed = prompt(`${email} を退会させると、記録もお店もすべて消え、元に戻せません\n確かめるため、メールアドレスを入れてください`, '');
      if (typed === null) return;
      if (typed.trim().toLowerCase() !== String(box.dataset.email).toLowerCase()) { toast('メールアドレスが違うので、やめました'); return; }
      name = 'admin_delete_user'; args = { p_user: uid }; done = '退会させました';
    }
    b.disabled = true;
    try {
      await adminRpc(name, args);
      toast(done);
      await loadAdminUsers();
      if (name !== 'admin_unsuspend_user') { await loadPublicTiers(); S.commAt = 0; loadCommunity(false); }
    } catch (e) {
      const m = String((e && e.message) || '');
      $('#adminMsg').textContent = /schema\.sql/.test(m) ? 'Supabase で schema.sql の全文を実行すると使えます' : msg(e);
      b.disabled = false;
    }
  });
  $('#adminUsersCsv').addEventListener('click', () => {
    if (!adminUserRows.length) return;
    const t = (v) => (v ? new Date(v).toLocaleString('ja-JP') : '');
    downloadCsv(`pintfit-users-${stamp()}.csv`, [['メールアドレス', '表示名', '登録', '最後のログイン', '記録の件数', '最後の記録', 'お店', '二段階認証', '管理者']]
      .concat(adminUserRows.map((r) => [r.email, r.display_name, t(r.created_at), t(r.last_sign_in_at), r.drinks, t(r.last_drink_at), r.shops, r.mfa ? 'オン' : '', r.is_admin ? '管理者' : ''])));
  });
  // 見回り：名前を戻す・非公開にする
  $('#adminNamed').addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-reset-name], [data-reset-hide]');
    if (!b) return;
    const card = b.closest('[data-ptoken]');
    const name = card.querySelector('b').textContent;
    const hide = b.matches('[data-reset-hide]');
    if (!confirm(hide ? `「${name}」の表示名を「名無しの酒呑み」に戻し、ティア表もお知らせの名前も出さないようにしますか？` : `「${name}」の表示名を「名無しの酒呑み」に戻しますか？`)) return;
    b.disabled = true;
    try {
      await adminRpc('admin_reset_profile', { p_token: card.dataset.ptoken, p_reset_name: true, p_hide: hide });
      toast('直しました'); await loadPublicTiers(); loadAdminPanel();
    } catch (e) { $('#adminMsg').textContent = msg(e); b.disabled = false; }
  });
  $('#adminCmts').addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-cmt-remove]');
    if (!b) return;
    const card = b.closest('[data-cmt-id]');
    if (!confirm('このひとことを消しますか？')) return;
    b.disabled = true;
    try {
      await adminRpc('admin_delete_win_comment', { p_id: card.dataset.cmtId });
      card.remove(); toast('消しました'); S.commAt = 0; loadCommunity(false);
    } catch (e) { $('#adminMsg').textContent = msg(e); b.disabled = false; }
  });
  // 運営からのお知らせ
  $('#annPost').addEventListener('click', async () => {
    const m = $('#annMsg'); m.className = 'msg'; m.textContent = '';
    const title = $('#annTitle').value.trim(), body = $('#annBody').value.trim();
    if (!title || !body) { m.textContent = '見出しと本文を入れてください'; return; }
    if (!confirm(`「${title}」を全員のお知らせに出しますか？`)) return;
    const btn = $('#annPost'); btn.disabled = true;
    try {
      const annId = await adminRpc('admin_post_announcement', { p_title: title, p_body: body });
      if (typeof annId === 'string') notify('ann', annId);
      $('#annTitle').value = ''; $('#annBody').value = '';
      m.className = 'msg ok'; m.textContent = '出しました';
      await loadAdminExtras(); paintNewsDot();
    } catch (e) { m.textContent = msg(e); } finally { btn.disabled = false; }
  });
  $('#adminAnn').addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-ann-remove]');
    if (!b) return;
    const card = b.closest('[data-ann-id]');
    if (!confirm(`「${card.querySelector('b').textContent}」を消しますか？`)) return;
    b.disabled = true;
    try {
      await adminRpc('admin_delete_announcement', { p_id: card.dataset.annId });
      S.ann = S.ann.filter((a) => a.id !== card.dataset.annId);
      card.remove(); toast('消しました'); paintNewsDot();
    } catch (e) { $('#adminMsg').textContent = msg(e); b.disabled = false; }
  });
  async function loadAdminPanel() {
    loadAdminExtras();
    const m = $('#adminMsg');
    m.className = 'msg'; m.textContent = '';
    $('#adminStats').innerHTML = '<p class="hint">読み込んでいます…</p>';
    $('#adminTiers').innerHTML = '';
    try {
      const f = await sb.auth.mfa.listFactors();
      const all = (f.data && (f.data.all || f.data.totp)) || [];
      $('#adminMfaWarn').hidden = all.some((x) => x.status === 'verified');
    } catch (_) { $('#adminMfaWarn').hidden = true; }
    try {
      const st = await sb.rpc('admin_stats');
      if (st.error) throw st.error;
      const a = (Array.isArray(st.data) ? st.data[0] : st.data) || {};
      const n = (k) => Number(a[k] || 0).toLocaleString('ja-JP');
      $('#adminStats').innerHTML = [
        ['登録している人', `${n('users')}人`, `この7日で +${n('new_users_7d')}人`],
        ['記録している人', `${n('active_7d')}人`, `30日では ${n('active_30d')}人`],
        ['飲んだ記録', `${n('drinks')}件`, `この7日で +${n('drinks_7d')}件`],
        ['評価したお店', `${n('shops')}軒`, 'みんなの合計'],
        ['公開中のティア表', `${n('public_tiers')}人`, ''],
        ['二段階認証', `${n('mfa_users')}人`, 'オンにしている人'],
      ].map(([l, v, sub]) => `<div class="card stat"><span>${l}</span><b>${v}</b><small>${sub || '　'}</small></div>`).join('');
      const tr = await sb.rpc('admin_public_tiers');
      if (tr.error) throw tr.error;
      const list = tr.data || [];
      $('#adminTiers').innerHTML = list.length ? list.map((t) => `<div class="card admin-tier" data-token="${esc(t.public_token)}">`
        + `<div class="info"><b>${esc(t.display_name)}</b><small>${Number(t.shop_count)}軒・${mdOf(new Date(t.updated_at))} 更新</small></div>`
        + `<div class="admin-actions"><a class="btn link-as-btn" href="?tier=${encodeURIComponent(t.public_token)}"${newTab()}>見る</a>`
        + '<button type="button" class="btn" data-hide>非公開にする</button>'
        + '<button type="button" class="btn" data-hide-name>名前も戻して非公開</button></div></div>').join('')
        : '<p class="empty card">公開中のティア表はありません</p>';
    } catch (e) {
      $('#adminStats').innerHTML = '';
      m.textContent = /not_admin/.test(String(e && e.message)) ? '管理者として確認できなかったので、ログインし直してください' : msg(e);
    }
  }
  $('#adminTiers').addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-hide], [data-hide-name]');
    if (!b) return;
    const card = b.closest('[data-token]');
    const name = card.querySelector('b').textContent;
    const resetName = b.matches('[data-hide-name]');
    if (!confirm(resetName ? `「${name}」のティア表を非公開にして、表示名を「名無しの酒呑み」に戻しますか？` : `「${name}」のティア表を非公開にしますか？`)) return;
    b.disabled = true;
    const { error } = await sb.rpc('admin_hide_tier', { p_token: card.dataset.token, p_reset_name: resetName });
    if (error) { $('#adminMsg').textContent = msg(error); b.disabled = false; return; }
    toast('非公開にしました');
    await loadPublicTiers();
    loadAdminPanel();
  });

  $('#pubSave').addEventListener('click', async () => {
    const m = $('#pubMsg');
    m.className = 'msg'; m.textContent = '';
    const btn = $('#pubSave');
    btn.disabled = true;
    try {
      const row = {
        user_id: S.user.id,
        display_name: $('#pubName').value.trim() || '名無しの酒呑み',
        tier_public: $('#pubToggle').checked,
        updated_at: new Date().toISOString(),
      };
      // WIN の名前は、出すとき（または前に出していて止めるとき）だけ送る
      if ($('#winPubToggle').checked || (S.profile && S.profile.win_public)) row.win_public = $('#winPubToggle').checked;
      if (S.ready.wishPub) row.wish_public = $('#wishPubToggle').checked;
      const { data, error } = await sb.from('profiles').upsert(row).select().single();
      if (error) throw error;
      S.profile = data;
      $('#pubName').value = data.display_name;
      paintPublic();
      await Promise.all([loadPublicTiers(), loadCommWishes()]);
      renderAll();
      m.className = 'msg ok';
      m.textContent = '保存しました';
      S.commAt = 0;
    } catch (e) {
      m.textContent = msg(e);
    } finally {
      btn.disabled = false;
    }
  });
  // ---------- 友達に紹介 ----------
  const APP_URL = `${location.origin}${location.pathname}`;
  function inviteText() {
    let t = `飲んだお酒の記録に「Pintfit」使ってる\nお店のティア表も作れるよ🍺\n${APP_URL}?openExternalBrowser=1`;
    if (S.profile && S.profile.tier_public && $('#inviteTier').checked) t += `\n\n自分のお店ティア表\n${publicUrl()}&openExternalBrowser=1`;
    return t;
  }
  function paintInvite() {
    $('#inviteLine').href = `https://line.me/R/share?text=${encodeURIComponent(inviteText())}`;
  }
  $('#inviteTier').addEventListener('change', paintInvite);
  async function copyInvite() {
    try {
      await navigator.clipboard.writeText(inviteText());
      toast('紹介文をコピーしました');
    } catch (_) {
      prompt('この紹介文をコピーして送ってください', inviteText());
    }
  }
  $('#inviteCopy').addEventListener('click', copyInvite);
  $('#inviteShare').addEventListener('click', async () => {
    if (!navigator.share) { copyInvite(); return; }
    try {
      await navigator.share({ title: 'Pintfit', text: inviteText() });
    } catch (e) {
      if (!(e && e.name === 'AbortError')) copyInvite();
    }
  });

  $('#pubCopy').addEventListener('click', async () => {
    const url = publicUrl();
    try {
      await navigator.clipboard.writeText(url);
      toast('URLをコピーしました');
    } catch (_) {
      $('#pubLink').select();
      toast('URLを長押ししてコピーしてください');
    }
  });

  async function refreshMfa() {
    S.mfaEnroll = null;
    $('#mfaEnrollBox').hidden = true;
    $('#mfaSetMsg').className = 'msg';
    $('#mfaSetMsg').textContent = '';
    $('#mfaBtn').hidden = true;
    $('#mfaAdd').hidden = true;
    $('#mfaList').innerHTML = '';
    $('#mfaStatus').textContent = '…';
    try {
      const { data, error } = await sb.auth.mfa.listFactors();
      if (error) throw error;
      const all = (data.all || data.totp || []).filter((f) => f.factor_type === 'totp' || !f.factor_type);
      S.mfaFactors = all.filter((f) => f.status === 'verified').sort((x, y) => String(x.created_at).localeCompare(String(y.created_at)));
      const n = S.mfaFactors.length;
      $('#mfaStatus').textContent = n ? 'オン' : 'オフ';
      $('#rowMfa').textContent = n ? 'オン' : 'オフ';
      $('#mfaList').innerHTML = n > 1 ? S.mfaFactors.map((f, i) => `<div class="pk-row"><span>${i === 0 ? '認証アプリ' : `予備 ${i}`}<small>${f.created_at ? mdOf(new Date(f.created_at)) + ' 登録' : ''}</small></span>`
        + `<button type="button" class="link-btn" data-mfa-del="${esc(f.id)}">削除</button></div>`).join('') : '';
      $('#mfaAdd').hidden = !n || n >= 3;
      $('#mfaBtn').textContent = n ? '二段階認証をオフにする' : '二段階認証を有効にする';
      $('#mfaBtn').className = n ? 'btn danger wide' : 'btn primary wide';
      $('#mfaBtn').hidden = false;
    } catch (e) {
      $('#mfaStatus').textContent = msg(e);
    }
  }

  async function startEnroll(backup) {
    // 途中でやめた設定を片づけてから、新しく QR コードを出す
    const { data: list } = await sb.auth.mfa.listFactors();
    const stale = ((list && list.all) || []).filter((f) => f.status !== 'verified');
    for (const f of stale) await sb.auth.mfa.unenroll({ factorId: f.id });
    const { data, error } = await sb.auth.mfa.enroll({ factorType: 'totp', issuer: 'Pintfit', friendlyName: `Pintfit ${backup ? '予備 ' : ''}${Date.now()}` });
    if (error) throw error;
    S.mfaEnroll = data;
    S.mfaBackup = backup;
    // QR コードは SVG の文字のまま届くことがあるので、画像として安全な形に直す
    const qr = (data.totp.qr_code || '').replace(/^data:image\/svg\+xml;(charset=)?utf-?8,/i, '');
    $('#mfaQr').src = qr.startsWith('data:') ? qr : 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(qr);
    $('#mfaSecret').value = data.totp.secret || '';
    $('#mfaUri').href = data.totp.uri || '#';
    $('#mfaEnrollCode').value = '';
    $('#mfaEnrollBox').hidden = false;
    $('#mfaAdd').hidden = true;
    $('#mfaBtn').textContent = backup ? '確認して追加' : '確認して有効にする';
    $('#mfaBtn').className = 'btn primary wide';
  }

  $('#mfaAdd').addEventListener('click', async () => {
    const m = $('#mfaSetMsg');
    m.className = 'msg'; m.textContent = '';
    $('#mfaAdd').disabled = true;
    try { await startEnroll(true); } catch (e) { m.textContent = msg(e); } finally { $('#mfaAdd').disabled = false; }
  });

  $('#mfaList').addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-mfa-del]');
    if (!b) return;
    if (!confirm('この認証アプリを削除しますか？')) return;
    try {
      const { error } = await sb.auth.mfa.unenroll({ factorId: b.dataset.mfaDel });
      if (error) throw error;
      await refreshMfa();
      toast('削除しました');
    } catch (e) {
      $('#mfaSetMsg').textContent = msg(e);
    }
  });

  $('#mfaBtn').addEventListener('click', async () => {
    const m = $('#mfaSetMsg');
    const btn = $('#mfaBtn');
    m.className = 'msg'; m.textContent = '';
    btn.disabled = true;
    try {
      if (S.mfaEnroll) {
        // 認証アプリのコードで確かめて、有効にする
        const code = $('#mfaEnrollCode').value.trim();
        if (!/^\d{6}$/.test(code)) { m.textContent = '6桁のコードを入れてください'; return; }
        const { error } = await sb.auth.mfa.challengeAndVerify({ factorId: S.mfaEnroll.id, code });
        if (error) throw error;
        const backup = S.mfaBackup;
        await refreshMfa();
        $('#mfaSetMsg').className = 'msg ok';
        $('#mfaSetMsg').textContent = backup ? '予備の認証アプリを追加しました' : '二段階認証をオンにしました';
      } else if (S.mfaFactors && S.mfaFactors.length) {
        if (!confirm('二段階認証をオフにしますか？')) return;
        for (const f of S.mfaFactors) {
          const { error } = await sb.auth.mfa.unenroll({ factorId: f.id });
          if (error) throw error;
        }
        await refreshMfa();
        toast('二段階認証をオフにしました');
      } else {
        await startEnroll(false);
      }
    } catch (e) {
      m.textContent = msg(e);
    } finally {
      btn.disabled = false;
    }
  });

  // ---------- 体の記録（体重・血圧・睡眠） ----------
  // 睡眠は「その日の朝までの睡眠」。前の日に飲んだかどうかで比べる
  // Fitbit の睡眠（Google Health API・サーバーの google 関数を通す）
  const SHORT_SLEEP_H = 6;
  async function googleCall(a, body) {
    const { data: { session } } = await sb.auth.getSession();
    const res = await fetch(`${cfg.url}/functions/v1/google?a=${a}`, {
      method: 'POST', headers: { Authorization: `Bearer ${session ? session.access_token : ''}`, apikey: cfg.key, 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}),
    });
    return res.json().catch(() => ({ error: `http_${res.status}` }));
  }
  const GOOGLE_BACK = {
    ok: 'Google Health とつなぎました', cancel: 'Google Health の連携をやめました', expired: '時間がたったので、もう一度つないでください',
    not_linked: 'Google Health アプリで Fitbit のアカウントを Google に移してから、もう一度つないでください',
    not_ready: 'まだ Google Health の連携の準備ができていません', error: 'Google Health とつなげませんでした',
  };
  async function loadGoogle() {
    const q = new URLSearchParams(location.search).get('google');
    if (q) {
      history.replaceState(null, '', location.pathname);
      toast(GOOGLE_BACK[q] || GOOGLE_BACK.error);
      if (q === 'ok') track('google_link');
    }
    let r = null;
    try { r = await sb.rpc('google_status'); } catch (_) { r = null; }
    S.google = r && !r.error && r.data ? r.data : null;
    renderAll();
    if (!S.google || !S.google.linked) return;
    const last = S.google.synced_at ? new Date(S.google.synced_at).getTime() : 0;
    if (q === 'ok' || Date.now() - last > 3 * 3600e3) syncSleep(false);
  }
  // 起きた日（その土地の日付）ごとに、メインの睡眠の「眠っていた時間」を足す
  function sleepByDay(nights) {
    const out = new Map();
    (nights || []).forEach((n) => {
      if (!n || !n.end || n.main === false) return;
      // 時差が 0 や空で来たときは、この端末の時刻（ふつうは日本時間）で起きた日を決める
      const m = /^(-?\d+(?:\.\d+)?)s$/.exec(n.endOffset || '');
      const off = m ? Number(m[1]) * 1000 : 0;
      const t = new Date(n.end);
      if (Number.isNaN(t.getTime())) return;
      const day = off ? new Date(t.getTime() + off).toISOString().slice(0, 10) : ymd(t);
      const min = Number(n.asleep) || Number(n.inBed) || 0;
      if (min > 0) out.set(day, (out.get(day) || 0) + min);
    });
    return out;
  }
  let sleepBusy = false;
  async function syncSleep(manual) {
    if (sleepBusy || !S.user) return;
    sleepBusy = true;
    try {
      const fixKey = `pintfit:sleepDay2:${S.user.id}`;
      const full = !localStorage.getItem(fixKey);
      const last = full ? null : S.body.filter((x) => x.sleep_src === 'fitbit').map((x) => x.day).pop();
      const from = addDays(last && last > addDays(todayKey(), -30) ? last : todayKey(), last ? -2 : -30);
      const out = await googleCall('sleep', { from });
      if (out.error) {
        if (out.error === 'relink') { S.google = { ...(S.google || {}), linked: false }; renderAll(); if (manual) toast('Google Health の連携が切れたので、もう一度つないでください'); }
        else if (out.error === 'not_linked_health') toast(GOOGLE_BACK.not_linked);
        else if (manual) toast('Google Health を読めませんでした');
        track('google_err', String(out.error).slice(0, 40));
        return;
      }
      const map = sleepByDay(out.nights);
      const patch = new Map();
      const put = (day, k, v) => { if (!/^\d{4}-\d{2}-\d{2}$/.test(day || '')) return; const o = patch.get(day) || {}; o[k] = v; patch.set(day, o); };
      map.forEach((min, day) => { const h = Math.round((min / 60) * 10) / 10; if (h > 0 && h <= 24) put(day, 'sleep_h', h); });
      (out.rhr || []).forEach((x) => { const v = Math.round(Number(x.bpm)); if (v >= 25 && v <= 200) put(x.date, 'rhr', v); });
      (out.hrv || []).forEach((x) => { const v = Math.round(Number(x.ms) * 10) / 10; if (v > 0 && v <= 500) put(x.date, 'hrv', v); });
      (out.weights || []).slice().sort((a, b) => String(a.time).localeCompare(String(b.time))).forEach((x) => {
        const v = Math.round(Number(x.kg) * 10) / 10;
        if (!(v >= 20 && v <= 300)) return;
        let day = x.date;
        if (!day && x.time) { const m = /^(-?\d+(?:\.\d+)?)s$/.exec(x.offset || ''); const off = m ? Number(m[1]) * 1000 : 0; const t = new Date(x.time); if (!Number.isNaN(t.getTime())) day = off ? new Date(t.getTime() + off).toISOString().slice(0, 10) : ymd(t); }
        put(day, 'weight_kg', v);
      });
      (out.kcal || []).forEach((x) => {
        if (x.total != null && x.total >= 0 && x.total <= 20000) put(x.date, 'kcal_total', Math.round(x.total));
        if (x.active != null && x.active >= 0 && x.active <= 20000) put(x.date, 'kcal_active', Math.round(x.active));
      });
      const COLS = ['weight_kg', 'bp_high', 'bp_low', 'sleep_h', 'sleep_src', 'rhr', 'hrv', 'weight_src', 'kcal_total', 'kcal_active'];
      const rows = [];
      patch.forEach((o, day) => {
        const rec = S.body.find((x) => x.day === day) || {};
        const row = {};
        COLS.forEach((k) => { row[k] = rec[k] != null ? rec[k] : null; });
        let changed = false;
        if (o.sleep_h != null && (rec.sleep_h == null || rec.sleep_src === 'fitbit') && !(rec.sleep_src === 'fitbit' && Number(rec.sleep_h) === o.sleep_h)) { row.sleep_h = o.sleep_h; row.sleep_src = 'fitbit'; changed = true; }
        if (o.rhr != null && Number(rec.rhr) !== o.rhr) { row.rhr = o.rhr; changed = true; }
        if (o.hrv != null && Number(rec.hrv) !== o.hrv) { row.hrv = o.hrv; changed = true; }
        if (o.kcal_total != null && Number(rec.kcal_total) !== o.kcal_total) { row.kcal_total = o.kcal_total; changed = true; }
        if (o.kcal_active != null && Number(rec.kcal_active) !== o.kcal_active) { row.kcal_active = o.kcal_active; changed = true; }
        if (o.weight_kg != null && (rec.weight_kg == null || rec.weight_src === 'fitbit') && !(rec.weight_src === 'fitbit' && Number(rec.weight_kg) === o.weight_kg)) { row.weight_kg = o.weight_kg; row.weight_src = 'fitbit'; changed = true; }
        if (changed) rows.push({ user_id: S.user.id, day, ...row, updated_at: new Date().toISOString() });
      });
      // 読んだ範囲にあるのに、今回の結果にない Fitbit の睡眠は外す（日付のずれの直し）
      const stale = S.body.filter((x) => x.sleep_src === 'fitbit' && x.day >= addDays(from, 1) && !map.has(x.day));
      for (const x of stale) {
        const keep = x.weight_kg != null || x.bp_high != null || x.bp_low != null || x.rhr != null || x.hrv != null || x.kcal_total != null || x.kcal_active != null;
        const r = keep
          ? await sb.from('body_logs').update({ sleep_h: null, sleep_src: null, updated_at: new Date().toISOString() }).eq('user_id', S.user.id).eq('day', x.day)
          : await sb.from('body_logs').delete().eq('user_id', S.user.id).eq('day', x.day);
        if (r && r.error) continue;
        S.body = keep ? S.body.map((y) => (y.day === x.day ? { ...y, sleep_h: null, sleep_src: null } : y)) : S.body.filter((y) => y.day !== x.day);
      }
      if (rows.length) {
        const { data, error } = await sb.from('body_logs').upsert(rows, { onConflict: 'user_id,day' }).select();
        if (error) { if (manual) toast(msg(error)); return; }
        const got = new Map((data && data.length ? data : rows).map((x) => [x.day, x]));
        S.body = S.body.filter((x) => !got.has(x.day)).concat(Array.from(got.values())).sort((x, y) => x.day.localeCompare(y.day));
      }
      localStorage.setItem(fixKey, '1');
      S.google = { ...(S.google || {}), linked: true, synced_at: new Date().toISOString() };
      for (const d of Array.from(S.conditions.keys())) await autoSleepTag(d);
      track('google_sync', String(rows.length));
      if (out.shape && !localStorage.getItem('pintfit:gshape')) { track('google_shape', String(out.shape).slice(0, 180)); localStorage.setItem('pintfit:gshape', '1'); }
      if (out.errs && out.errs.length) track('google_err', out.errs.join(',').slice(0, 80));
      renderAll();
      if (Array.isArray(out.rhr) && !out.missing && (out.rhr.length || out.hrv.length)) S.google.hr = true;
      if (Array.isArray(out.kcal) && !out.missing && out.kcal.length) S.google.act = true;
      if (manual) toast(rows.length ? `Google Health から${rows.length}日分入れました` : 'Google Health の記録は最新です');
    } catch (_) {
      if (manual) toast('Google Health を読めませんでした');
    } finally {
      sleepBusy = false;
    }
  }
  // 飲んだ日の次の朝、Fitbit の睡眠が短ければ「寝不足」を入れる（1日1回だけ。自分で外したら入れ直さない）
  async function autoSleepTag(day) {
    if (!S.user || !S.conditions.has(day)) return;
    const next = S.body.find((x) => x.day === addDays(day, 1));
    if (!next || next.sleep_src !== 'fitbit' || !(Number(next.sleep_h) < SHORT_SLEEP_H)) return;
    const key = `pintfit:autoSleep:${S.user.id}`;
    let done = [];
    try { done = JSON.parse(localStorage.getItem(key) || '[]'); } catch (_) { done = []; }
    if (done.includes(day)) return;
    const info = S.condInfo.get(day) || { tags: [], memo: '' };
    done.push(day);
    localStorage.setItem(key, JSON.stringify(done.slice(-120)));
    if (info.tags.includes('寝不足')) return;
    await saveCondInfo(day, { tags: info.tags.concat('寝不足') });
  }
  function googleRowHtml() {
    const g = S.google;
    if (!g || !g.ready) return '';
    if (!g.linked && !g.open && !S.isAdmin) return '';
    if (!g.linked) return '<div class="h-row google-row"><span>Google Health（Fitbit など）</span><button type="button" class="link-btn" id="googleLink">つなぐ</button>'
      + '<small>Google Health にある睡眠・消費カロリー・安静時心拍数・心拍変動・体重を読んで、体の記録に入れます（<a href="https://pintfit.jugemes.com/privacy/" target="_blank" rel="noopener">扱いについて</a>）</small></div>';
    const t = g.synced_at ? new Date(g.synced_at) : null;
    return `<div class="h-row google-row"><span>Google Health</span><small>${t ? `${t.getMonth() + 1}/${t.getDate()} ${hm(t)} に読みました` : 'つないであります'}</small>`
      + '<button type="button" class="link-btn" id="googleSync">読む</button><button type="button" class="link-btn muted" id="googleUnlink">やめる</button>'
      + (g.hr && g.act ? '' : '<small class="google-more">消費カロリー・心拍・体重も読むには、一度つなぎ直してください <button type="button" class="link-btn" id="googleLink">つなぎ直す</button></small>') + '</div>';
  }
  document.addEventListener('click', async (ev) => {
    if (ev.target.closest('#googleLink')) {
      const out = await googleCall('start');
      if (out.url) location.href = out.url; else toast(out.error === 'not_ready' ? GOOGLE_BACK.not_ready : GOOGLE_BACK.error);
    } else if (ev.target.closest('#googleSync')) {
      syncSleep(true);
    } else if (ev.target.closest('#googleUnlink')) {
      if (!confirm('Google Health の連携をやめますか？\n入れた記録は残ります')) return;
      await googleCall('unlink');
      S.google = { ...(S.google || {}), linked: false, synced_at: null };
      renderAll();
      toast('Google Health の連携をやめました');
    }
  });
  function bodySectionHtml(map) {
    if (!can('body')) return '';
    let html = '<h2 class="sec-title">体の記録<button type="button" class="link-btn sec-act" id="bodyAdd">記録する</button></h2><div class="card health-card">';
    if (!S.body.length) return html + '<p class="h-note">まだ記録がありません</p>' + googleRowHtml() + '</div>';
    const lastOf = (k) => { for (let i = S.body.length - 1; i >= 0; i--) if (S.body[i][k] != null) return S.body[i]; return null; };
    const w = lastOf('weight_kg');
    const bp = lastOf('bp_high');
    const sl = lastOf('sleep_h');
    if (w) {
      const ws = S.body.filter((x) => x.weight_kg != null);
      const prev = ws.length > 1 ? ws[ws.length - 2] : null;
      const diff = prev ? Math.round((Number(w.weight_kg) - Number(prev.weight_kg)) * 10) / 10 : null;
      html += `<div class="h-row"><span>体重</span><b>${Number(w.weight_kg)}kg</b><small>${mdk(w.day)}${diff != null ? `・前回から ${diff > 0 ? '+' : ''}${diff}kg` : ''}</small></div>`;
    }
    if (bp) html += `<div class="h-row"><span>血圧</span><b>${bp.bp_high}/${bp.bp_low != null ? bp.bp_low : '—'}</b><small>${mdk(bp.day)}</small></div>`;
    if (sl) html += `<div class="h-row"><span>睡眠</span><b>${Number(sl.sleep_h)}時間</b><small>${mdk(sl.day)}</small></div>`;
    const rh = lastOf('rhr');
    const hv = lastOf('hrv');
    const kc = lastOf('kcal_total') || lastOf('kcal_active');
    if (kc) html += `<div class="h-row"><span>消費カロリー</span><b>${Number(kc.kcal_total != null ? kc.kcal_total : kc.kcal_active).toLocaleString()}kcal</b><small>${mdk(kc.day)}${kc.kcal_total != null && kc.kcal_active != null ? `・うち体を動かした分 ${Number(kc.kcal_active).toLocaleString()}kcal` : ''}</small></div>`;
    // 飲んだ日の、アルコール分のカロリーと、その日の消費（純アルコール 1g＝7kcal）
    const kdays = S.body.filter((x) => (x.kcal_active != null || x.kcal_total != null) && map.get(x.day) && map.get(x.day).g > 0);
    if (kdays.length) {
      const avg = (arr) => Math.round(arr.reduce((t, v) => t + v, 0) / arr.length);
      const alc = avg(kdays.map((x) => map.get(x.day).g * 7));
      const act = kdays.filter((x) => x.kcal_active != null);
      html += `<div class="h-row"><span>飲んだ日のアルコール分</span><b>${alc.toLocaleString()}kcal</b><small>${act.length ? `その日に体を動かして消費 平均 ${avg(act.map((x) => Number(x.kcal_active))).toLocaleString()}kcal・` : ''}純アルコール 1g＝7kcal・糖分は含みません</small></div>`;
    }
    if (rh) html += `<div class="h-row"><span>安静時心拍数</span><b>${rh.rhr}</b><small>${mdk(rh.day)}</small></div>`;
    if (hv) html += `<div class="h-row"><span>心拍変動（HRV）</span><b>${Number(hv.hrv)}ms</b><small>${mdk(hv.day)}</small></div>`;
    const sleeps = S.body.filter((x) => x.sleep_h != null);
    const after = sleeps.filter((x) => { const v = map.get(addDays(x.day, -1)); return v && v.g > 0; });
    const notAfter = sleeps.filter((x) => !after.includes(x));
    if (after.length && notAfter.length) {
      const av = (a) => Math.round((a.reduce((t, x) => t + Number(x.sleep_h), 0) / a.length) * 10) / 10;
      html += `<div class="h-row"><span>飲んだ翌朝の睡眠</span><b>${av(after)}時間</b><small>飲まなかった翌朝 ${av(notAfter)}時間</small></div>`;
    }
    // 飲んだ翌朝とそうでない朝の比べ（3日ずつ以上あるとき）
    [['rhr', '飲んだ翌朝の安静時心拍数', '', 0], ['hrv', '飲んだ翌朝の心拍変動', 'ms', 1]].forEach(([k, label, unit, dig]) => {
      const xs = S.body.filter((x) => x[k] != null);
      const a = xs.filter((x) => { const v = map.get(addDays(x.day, -1)); return v && v.g > 0; });
      const b = xs.filter((x) => !a.includes(x));
      if (a.length < 3 || b.length < 3) return;
      const f = 10 ** dig;
      const av = (arr) => Math.round((arr.reduce((t, x) => t + Number(x[k]), 0) / arr.length) * f) / f;
      html += `<div class="h-row"><span>${label}</span><b>${av(a)}${unit}</b><small>飲まなかった翌朝 ${av(b)}${unit}</small></div>`;
    });
    html += googleRowHtml();
    html += '<div class="body-list">' + S.body.slice(-7).reverse().map((x) => `<button type="button" class="body-item" data-body="${x.day}"><span>${mdk(x.day)}</span>`
      + `<small>${[x.weight_kg != null ? Number(x.weight_kg) + 'kg' : '', x.bp_high != null ? `${x.bp_high}/${x.bp_low != null ? x.bp_low : '—'}` : '', x.sleep_h != null ? Number(x.sleep_h) + '時間' + (x.sleep_src === 'fitbit' ? '（自動）' : '') : '', x.kcal_total != null ? `${Number(x.kcal_total).toLocaleString()}kcal` : '', x.rhr != null ? `心拍 ${x.rhr}` : ''].filter(Boolean).join('・')}</small></button>`).join('') + '</div>';
    return html + '</div>';
  }
  function openBody(day) {
    const rec = S.body.find((x) => x.day === day);
    $('#bDate').value = day;
    $('#bWeight').value = rec && rec.weight_kg != null ? Number(rec.weight_kg) : '';
    $('#bHigh').value = rec && rec.bp_high != null ? rec.bp_high : '';
    $('#bLow').value = rec && rec.bp_low != null ? rec.bp_low : '';
    $('#bSleep').value = rec && rec.sleep_h != null ? Number(rec.sleep_h) : '';
    $('#bodyDelete').hidden = !rec;
    $('#bodyMsg').textContent = '';
    showSheet('#bodySheet');
  }
  $('#bDate').addEventListener('change', () => {
    const day = $('#bDate').value;
    if (S.body.some((x) => x.day === day)) openBody(day);
    else $('#bodyDelete').hidden = true;
  });
  $('#bodyForm').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const m = $('#bodyMsg');
    m.textContent = '';
    const day = $('#bDate').value;
    const num = (id) => { const t = $(id).value.trim(); return t === '' ? null : Number(t); };
    const row = { weight_kg: num('#bWeight'), bp_high: num('#bHigh'), bp_low: num('#bLow'), sleep_h: num('#bSleep') };
    if (!day) { m.textContent = '日付を入れてください'; return; }
    if (Object.values(row).every((x) => x == null)) { m.textContent = 'どれか1つ入れてください'; return; }
    if (row.weight_kg != null && !(row.weight_kg >= 20 && row.weight_kg <= 300)) { m.textContent = '体重は20〜300kgで入れてください'; return; }
    if (row.bp_high != null && !(row.bp_high >= 50 && row.bp_high <= 300)) { m.textContent = '血圧の上は50〜300で入れてください'; return; }
    if (row.bp_low != null && !(row.bp_low >= 30 && row.bp_low <= 200)) { m.textContent = '血圧の下は30〜200で入れてください'; return; }
    if (row.sleep_h != null && !(row.sleep_h >= 0 && row.sleep_h <= 24)) { m.textContent = '睡眠は0〜24時間で入れてください'; return; }
    if (row.weight_kg != null) row.weight_kg = Math.round(row.weight_kg * 10) / 10;
    if (row.sleep_h != null) row.sleep_h = Math.round(row.sleep_h * 10) / 10;
    if (row.bp_high != null) row.bp_high = Math.round(row.bp_high);
    if (row.bp_low != null) row.bp_low = Math.round(row.bp_low);
    const btn = $('#bodySave');
    btn.disabled = true;
    try {
      const old = S.body.find((x) => x.day === day);
      if (S.google && S.google.linked) {
        row.sleep_src = old && old.sleep_src === 'fitbit' && row.sleep_h != null && Number(old.sleep_h) === row.sleep_h ? 'fitbit' : null;
        row.weight_src = old && old.weight_src === 'fitbit' && row.weight_kg != null && Number(old.weight_kg) === row.weight_kg ? 'fitbit' : null;
      }
      const { data, error } = await sb.from('body_logs')
        .upsert({ user_id: S.user.id, day, ...row, updated_at: new Date().toISOString() }, { onConflict: 'user_id,day' })
        .select().single();
      if (error) throw error;
      S.body = S.body.filter((x) => x.day !== day).concat(data).sort((x, y) => x.day.localeCompare(y.day));
      track('body');
      closeSheets();
      renderAll();
      toast('保存しました');
    } catch (e) {
      m.textContent = msg(e);
    } finally {
      btn.disabled = false;
    }
  });
  $('#bodyDelete').addEventListener('click', async () => {
    const day = $('#bDate').value;
    if (!confirm(`${mdk(day)} の体の記録を削除しますか？`)) return;
    try {
      const { error } = await sb.from('body_logs').delete().eq('user_id', S.user.id).eq('day', day);
      if (error) throw error;
      S.body = S.body.filter((x) => x.day !== day);
      closeSheets();
      renderAll();
      toast('削除しました');
    } catch (e) {
      $('#bodyMsg').textContent = msg(e);
    }
  });

  // ---------- 見た目（ビール／黒ビール／端末に合わせる） ----------
  const THEME_KEY = 'pintfit.theme';
  const darkMq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  const themeNow = () => { try { return localStorage.getItem(THEME_KEY) || 'light'; } catch (_) { return 'light'; } };
  function applyTheme(t) {
    const dark = t === 'dark' || (t === 'auto' && darkMq && darkMq.matches);
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    $$('[data-theme-set]').forEach((b) => b.classList.toggle('on', b.dataset.themeSet === t));
  }
  if (darkMq) {
    const onMq = () => { if (themeNow() === 'auto') applyTheme('auto'); };
    if (darkMq.addEventListener) darkMq.addEventListener('change', onMq); else if (darkMq.addListener) darkMq.addListener(onMq);
  }
  // ほかの端末で選んだ見た目も引き継ぐ（この端末でまだ選んでいないとき）
  function themeFromAccount(user) {
    const t = user && user.user_metadata && user.user_metadata.theme;
    let local = null;
    try { local = localStorage.getItem(THEME_KEY); } catch (_) { /* なくてもよい */ }
    if (!local && ['light', 'dark', 'auto'].includes(t)) {
      try { localStorage.setItem(THEME_KEY, t); } catch (_) { /* なくてもよい */ }
      applyTheme(t);
    }
  }
  $('#themeSeg').addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-theme-set]');
    if (!b) return;
    const t = b.dataset.themeSet;
    track('theme', t);
    try { localStorage.setItem(THEME_KEY, t); } catch (_) { /* なくてもよい */ }
    applyTheme(t);
    if (S.user) {
      try { await sb.auth.updateUser({ data: { theme: t } }); } catch (_) { /* 端末には保存済み */ }
    }
  });
  applyTheme(themeNow());
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    navigator.serviceWorker.register('./sw.js').catch(() => { /* なくても動く */ });
  }

  // ---------- CSV 書き出し ----------
  function downloadCsv(name, rows) {
    const cell = (v) => {
      const t = v == null ? '' : String(v);
      return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
    };
    const text = '\ufeff' + rows.map((r) => r.map(cell).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
  const stamp = () => ymd(new Date()).replace(/-/g, '');
  $('#csvDrinks').addEventListener('click', () => {
    if (!S.drinks.length) { toast('記録がありません'); return; }
    const rows = [['飲んだ日', '日時', '種類', '1杯の量(ml)', '杯数', '度数(%)', '純アルコール(g)', '場所', 'メモ']];
    S.drinks.slice().sort(byTime).forEach((r) => {
      const d = r._d;
      rows.push([r._day, `${ymd(d)} ${hm(d)}`, r.kind, r.volume_ml, r.cups, r.abv, Math.round(alc(r) * 10) / 10, r.place || '', r.note || '']);
    });
    downloadCsv(`pintfit-drinks-${stamp()}.csv`, rows);
    track('csv_export');
  });
  // ---------- CSV の取り込み ----------
  // Pintfit で書き出した CSV のほか、見出しに「日時・種類・量・杯数・度数・場所・メモ」があれば読める
  function parseCsv(text) {
    const rows = [];
    let row = [], cell = '', q = false;
    const t = text.replace(/^\ufeff/, '');
    for (let i = 0; i < t.length; i++) {
      const c = t[i];
      if (q) {
        if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c;
      } else if (c === '"') q = true;
      else if (c === ',' || c === '\t') { row.push(cell); cell = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && t[i + 1] === '\n') i++;
        row.push(cell); cell = '';
        if (row.some((x) => x.trim() !== '')) rows.push(row);
        row = [];
      } else cell += c;
    }
    row.push(cell);
    if (row.some((x) => x.trim() !== '')) rows.push(row);
    return rows;
  }
  const IMPORT_COLS = {
    at: ['日時', 'drunkat', 'datetime', '日付と時刻'],
    date: ['日付', 'date', '飲んだ日'],
    time: ['時刻', 'time', '時間'],
    kind: ['種類', 'お酒', 'kind', '酒'],
    ml: ['1杯の量', '量', 'ml', 'volume', '容量'],
    cups: ['杯数', 'cups', '杯'],
    abv: ['度数', 'abv', 'アルコール度数', '%'],
    place: ['場所', 'place', '店', 'お店'],
    note: ['メモ', 'note', '備考'],
  };
  function importColumns(head) {
    const h = head.map((x) => String(x).normalize('NFKC').toLowerCase().replace(/[\s_()（）]/g, ''));
    const used = new Set();
    const find = (keys) => {
      for (const k of keys) {
        const i = h.findIndex((x, j) => !used.has(j) && (x === k || x.startsWith(k)));
        if (i >= 0) { used.add(i); return i; }
      }
      return -1;
    };
    // 「純アルコール(g)」は読まない（量と度数から計算し直す）
    h.forEach((x, j) => { if (x.startsWith('純アルコール')) used.add(j); });
    const c = {};
    ['at', 'kind', 'ml', 'cups', 'abv', 'place', 'note', 'date', 'time'].forEach((k) => { c[k] = find(IMPORT_COLS[k]); });
    return c;
  }
  function parseWhen(at, date, time) {
    const s = String(at || '').normalize('NFKC').trim();
    let m = s.match(/^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?(?:[ T]+(\d{1,2}):(\d{2}))?/);
    if (m) return new Date(+m[1], +m[2] - 1, +m[3], m[4] != null ? +m[4] : 20, m[5] != null ? +m[5] : 0);
    const d = String(date || '').normalize('NFKC').trim().match(/^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})/);
    if (!d) return null;
    m = String(time || '').normalize('NFKC').trim().match(/^(\d{1,2}):(\d{2})/);
    return new Date(+d[1], +d[2] - 1, +d[3], m ? +m[1] : 20, m ? +m[2] : 0);
  }
  const numOf = (v) => { const n = Number(String(v == null ? '' : v).normalize('NFKC').replace(/[^0-9.\-]/g, '')); return String(v || '').trim() === '' || Number.isNaN(n) ? null : n; };
  const dupKey = (iso, kind, ml, cups) => `${String(iso).slice(0, 16)}|${kind}|${Math.round(ml)}|${Number(cups)}`;
  let importRows = [];
  $('#csvImport').addEventListener('click', () => { $('#csvFile').value = ''; $('#csvFile').click(); });
  $('#csvFile').addEventListener('change', async () => {
    const f = $('#csvFile').files[0];
    if (!f) return;
    let text = '';
    try {
      const buf = await f.arrayBuffer();
      text = new TextDecoder('utf-8', { fatal: true }).decode(buf);
    } catch (_) {
      // Excel で保存した CSV（Shift_JIS）
      try { text = new TextDecoder('shift_jis').decode(await f.arrayBuffer()); } catch (e) { toast('ファイルを読めませんでした'); return; }
    }
    previewImport(text);
  });
  function previewImport(text) {
    const table = parseCsv(text);
    importRows = [];
    const body = $('#importBody'), go = $('#importGo');
    $('#importMsg').className = 'msg'; $('#importMsg').textContent = '';
    showSheet('#importSheet');
    const c = table.length ? importColumns(table[0]) : {};
    if (!table.length || (c.at < 0 && c.date < 0)) {
      body.innerHTML = '<p class="empty card">日時の列が見つからないので、1行目に「日時」か「日付」の見出しがある CSV を選んでください</p>';
      go.hidden = true;
      return;
    }
    const have = new Set(S.drinks.map((r) => dupKey(new Date(r.drunk_at).toISOString(), r.kind, r.volume_ml, r.cups)));
    let dup = 0, bad = 0;
    for (const r of table.slice(1)) {
      const cell = (k) => (c[k] >= 0 ? r[c[k]] : '');
      const d = parseWhen(cell('at'), cell('date'), cell('time'));
      const kind = String(cell('kind') || '').trim().slice(0, 30) || 'その他';
      const preset = KINDS.find((k) => k.name === kind) || KINDS.find((k) => k.name === 'その他');
      const ml = numOf(cell('ml')) ?? preset.ml;
      const abv = numOf(cell('abv')) ?? preset.abv;
      const cups = numOf(cell('cups')) ?? 1;
      if (!d || Number.isNaN(d.getTime()) || !(ml > 0 && ml <= 10000) || !(abv >= 0 && abv <= 100) || !(cups > 0 && cups <= 99)) { bad++; continue; }
      const iso = d.toISOString();
      const key = dupKey(iso, kind, ml, cups);
      if (have.has(key)) { dup++; continue; }
      have.add(key);
      importRows.push({
        drunk_at: iso, kind, volume_ml: Math.round(ml), abv: Math.round(abv * 10) / 10, cups: Math.round(cups * 2) / 2,
        place: String(cell('place') || '').trim().slice(0, 60) || null, note: String(cell('note') || '').trim().slice(0, 200) || null,
      });
    }
    importRows.sort((a, b) => (a.drunk_at < b.drunk_at ? -1 : 1));
    const n = importRows.length;
    const g = importRows.reduce((a, r) => a + alc(r), 0);
    const day = (iso) => { const x = parseYmd(dayKeyOf(new Date(iso))); return `${x.getFullYear()}/${x.getMonth() + 1}/${x.getDate()}`; };
    body.innerHTML = `<div class="card review import-sum"><dl>`
      + `<div><dt>取り込む記録</dt><dd>${n.toLocaleString('ja-JP')}件</dd></div>`
      + (n ? `<div><dt>期間</dt><dd>${day(importRows[0].drunk_at)} 〜 ${day(importRows[n - 1].drunk_at)}</dd></div>`
        + `<div><dt>純アルコール</dt><dd>${fmtG(g)}</dd></div>` : '')
      + (dup ? `<div><dt>もう入っている記録</dt><dd>${dup}件<small>取り込みません</small></dd></div>` : '')
      + (bad ? `<div><dt>読めなかった行</dt><dd>${bad}件<small>日時か量が読めません</small></dd></div>` : '')
      + '</dl></div>'
      + (n ? `<h4 class="admin-h">はじめの${Math.min(5, n)}件</h4><div class="card admin-list">`
        + importRows.slice(0, 5).map((r) => `<div class="imp-row"><b>${esc(r.kind)}　${fmtMl(r.volume_ml)}${r.cups !== 1 ? ' × ' + r.cups : ''}</b><small>${day(r.drunk_at)}${r.place ? '・' + esc(r.place) : ''}</small></div>`).join('')
        + '</div>' : '');
    go.hidden = !n;
    go.disabled = false;
    go.textContent = `${n.toLocaleString('ja-JP')}件を取り込む`;
  }
  $('#importGo').addEventListener('click', async () => {
    const go = $('#importGo'), m = $('#importMsg');
    if (!importRows.length) return;
    go.disabled = true;
    let done = 0;
    const added = [];
    try {
      for (let i = 0; i < importRows.length; i += 500) {
        const part = importRows.slice(i, i + 500).map((r) => ({ id: newId(), ...r, user_id: S.user.id }));
        go.textContent = `取り込んでいます… ${done} / ${importRows.length}`;
        const { data, error } = await sb.from('drinks').insert(part).select();
        if (error) throw error;
        done += part.length;
        added.push(...data);
      }
      S.drinks = S.drinks.concat(added.map(norm)).sort(byTime);
      importRows = [];
      closeSheets(); renderAll();
      track('csv_import', done);
      toast(`${done.toLocaleString('ja-JP')}件を取り込みました`);
    } catch (e) {
      if (added.length) { S.drinks = S.drinks.concat(added.map(norm)).sort(byTime); importRows = importRows.slice(done); renderAll(); }
      m.textContent = msg(e) + (done ? `（${done}件まで取り込み済み）` : '');
      go.disabled = false;
      go.textContent = `残り ${importRows.length.toLocaleString('ja-JP')}件を取り込む`;
    }
  });
  $('#csvBody').addEventListener('click', () => {
    if (!S.body.length) { toast('記録がありません'); return; }
    const rows = [['日付', '体重(kg)', '血圧 上', '血圧 下', '睡眠(時間)', '二日酔い']];
    S.body.forEach((x) => {
      const hv = S.conditions.get(addDays(x.day, -1));
      rows.push([x.day, x.weight_kg, x.bp_high, x.bp_low, x.sleep_h, hv != null ? HANG[hv] : '']);
    });
    downloadCsv(`pintfit-body-${stamp()}.csv`, rows);
  });
  $('#csvCond').addEventListener('click', () => {
    if (!S.conditions.size) { toast('記録がありません'); return; }
    const map = byDayMap(S.drinks);
    const rows = [['飲んだ日', '純アルコール(g)', '翌朝の二日酔い', 'あったこと', 'メモ']];
    Array.from(S.conditions.keys()).sort().forEach((k) => {
      const v = map.get(k), info = S.condInfo.get(k) || { tags: [], memo: '' };
      rows.push([k, v ? Math.round(v.g * 10) / 10 : 0, HANG[S.conditions.get(k)], info.tags.join('・'), info.memo]);
    });
    track('csv_cond');
    downloadCsv(`pintfit-condition-${stamp()}.csv`, rows);
  });

  // ---------- パスワードの変更 ----------
  $('#pwSave').addEventListener('click', async () => {
    const m = $('#pwMsg');
    m.className = 'msg'; m.textContent = '';
    const pw = $('#pwNew').value;
    if (pw.length < 6) { m.textContent = 'パスワードは6文字以上にしてください'; return; }
    $('#pwSave').disabled = true;
    try {
      const { error } = await sb.auth.updateUser({ password: pw });
      if (error) throw error;
      $('#pwNew').value = '';
      m.className = 'msg ok';
      m.textContent = 'パスワードを変更しました';
    } catch (e) {
      m.textContent = msg(e);
    } finally {
      $('#pwSave').disabled = false;
    }
  });

  // ---------- 退会 ----------
  $('#deleteAccount').addEventListener('click', async () => {
    if (!confirm('アカウントとすべての記録を削除します\n元には戻せません')) return;
    const typed = prompt('削除する場合は「削除」と入力してください');
    if (typed == null) return;
    if (typed.trim() !== '削除') { toast('削除しませんでした'); return; }
    try {
      const { error } = await sb.rpc('delete_my_account');
      if (error) throw error;
      try { localStorage.removeItem(hkKey() + '.sent'); localStorage.removeItem(hkKey() + '.on'); } catch (_) { /* なくてもよい */ }
      await sb.auth.signOut();
      toast('アカウントを削除しました');
    } catch (e) {
      toast(msg(e));
    }
  });

  // ---------- 公開ティア表（ログインなしで見る画面） ----------
  async function showPublic() {
    showView('#publicView');
    try {
      const { data } = await sb.auth.getSession();
      if (data && data.session) $('#pubCta').textContent = 'カレンダーに戻る';
    } catch (_) { /* そのまま */ }
    const fail = (text) => { $('#pubTitle').textContent = text; $('#pubBoard').hidden = true; };
    try {
      const { data, error } = await sb.rpc('get_public_tier', { p_token: PUBLIC_TOKEN });
      if (error || !Array.isArray(data) || !data.length) { fail('このティア表は公開されていません'); return; }
      const name = data[0].display_name;
      $('#pubTitle').textContent = `${name} さんのお店ティア表`;
      document.title = `${name} さんのお店ティア表 | Pintfit`;
      const shops = data.filter((r) => r.name).map(normShop).map((x) => ({ ...x, avg: shopAvg(x) }))
        .sort((a, b) => b.avg - a.avg || a.name.localeCompare(b.name, 'ja'));
      $('#pubLead').textContent = shops.length ? `${shops.length}軒` : 'まだお店が登録されていません';
      $('#pubBoard').innerHTML = tierBoardHtml(shops, false);
    } catch (_) {
      fail('ティア表を読み込めませんでした');
    }
  }

  // ---------- シート ----------
  let lockedY = null;
  function showSheet(sel) {
    closeSheets();
    $(sel).hidden = false;
    lockedY = window.scrollY;
    const b = document.body.style;
    b.position = 'fixed'; b.top = `-${lockedY}px`; b.left = '0'; b.right = '0'; b.overflow = 'hidden';
  }
  function closeSheets() {
    stopVoice();
    $$('.sheet-wrap').forEach((w) => { w.hidden = true; });
    if (lockedY === null) return;
    const b = document.body.style;
    b.position = ''; b.top = ''; b.left = ''; b.right = ''; b.overflow = '';
    window.scrollTo(0, lockedY);
    lockedY = null;
  }
  $$('.sheet-wrap').forEach((w) => {
    w.addEventListener('click', (ev) => {
      if (ev.target === w || ev.target.closest('[data-close]')) closeSheets();
    });
  });
  document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') closeSheets(); });

  // ロゴ：ページを読み直さず、今日のカレンダーに戻って記録を取り直す
  $('#homeBtn').addEventListener('click', (ev) => {
    ev.preventDefault();
    if (!S.user) { location.href = './'; return; }
    closeSheets();
    const t = parseYmd(todayKey());
    S.calY = t.getFullYear(); S.calM = t.getMonth(); S.sel = todayKey();
    if (S.tab !== 'cal') $('.tab-btn[data-tab="cal"]').click(); else { renderAll(); window.scrollTo(0, 0); }
    loadData();
    loadCommunity(true);
    flushOutbox(false);
  });

  window.__pfReady = true;
  if (/[?&]r=\d+/.test(location.search)) history.replaceState(null, '', location.pathname);
  if (PUBLIC_TOKEN) showPublic();
})();
