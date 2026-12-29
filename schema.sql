-- =========================================================
-- Pintfit 用のテーブルと RLS（何度実行してもエラーになりません）
-- Supabase の SQL Editor に全文を貼り付けて「Run」してください
-- =========================================================

-- 飲酒の記録
create table if not exists public.drinks (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  drunk_at    timestamptz not null default now(),
  kind        text not null default 'ビール',
  volume_ml   integer not null check (volume_ml > 0 and volume_ml <= 10000),
  abv         numeric(4,1) not null default 5 check (abv >= 0 and abv <= 100),
  cups        integer not null default 1 check (cups >= 1 and cups <= 99),
  place       text,
  note        text,
  created_at  timestamptz not null default now()
);
create index if not exists drinks_user_drunk_at_idx on public.drinks (user_id, drunk_at);

-- お店の評価
create table if not exists public.shops (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name         text not null,
  area         text,
  score_taste  smallint not null default 3 check (score_taste between 1 and 5),
  score_vibe   smallint not null default 3 check (score_vibe  between 1 and 5),
  score_value  smallint not null default 3 check (score_value between 1 and 5),
  comment      text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists shops_user_idx on public.shops (user_id);

-- RLS（本人のデータだけ読み書きできる）
alter table public.drinks enable row level security;
alter table public.shops  enable row level security;

drop policy if exists "drinks_select_own" on public.drinks;
drop policy if exists "drinks_insert_own" on public.drinks;
drop policy if exists "drinks_update_own" on public.drinks;
drop policy if exists "drinks_delete_own" on public.drinks;
create policy "drinks_select_own" on public.drinks for select to authenticated using ((select auth.uid()) = user_id);
create policy "drinks_insert_own" on public.drinks for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "drinks_update_own" on public.drinks for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "drinks_delete_own" on public.drinks for delete to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "shops_select_own" on public.shops;
drop policy if exists "shops_insert_own" on public.shops;
drop policy if exists "shops_update_own" on public.shops;
drop policy if exists "shops_delete_own" on public.shops;
create policy "shops_select_own" on public.shops for select to authenticated using ((select auth.uid()) = user_id);
create policy "shops_insert_own" on public.shops for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "shops_update_own" on public.shops for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "shops_delete_own" on public.shops for delete to authenticated using ((select auth.uid()) = user_id);

-- ログインした人がアプリからテーブルを使えるようにする
grant select, insert, update, delete on public.drinks to authenticated;
grant select, insert, update, delete on public.shops  to authenticated;

-- =========================================================
-- 追加（2回目）：評価の履歴・ティア表の公開・二段階認証
-- ここから下も、何度実行してもエラーになりません
-- =========================================================

-- お店の評価の履歴
create table if not exists public.shop_reviews (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  shop_id      uuid not null references public.shops(id) on delete cascade,
  score_taste  smallint not null check (score_taste between 1 and 5),
  score_vibe   smallint not null check (score_vibe  between 1 and 5),
  score_value  smallint not null check (score_value between 1 and 5),
  comment      text,
  created_at   timestamptz not null default now()
);
create index if not exists shop_reviews_shop_idx on public.shop_reviews (shop_id, created_at);
create index if not exists shop_reviews_user_idx on public.shop_reviews (user_id);

-- 今までの評価を、最初の履歴として入れておく（何度実行しても重複しない）
insert into public.shop_reviews (user_id, shop_id, score_taste, score_vibe, score_value, comment, created_at)
select s.user_id, s.id, s.score_taste, s.score_vibe, s.score_value, s.comment, s.updated_at
from public.shops s
where not exists (select 1 from public.shop_reviews r where r.shop_id = s.id);

alter table public.shop_reviews enable row level security;
drop policy if exists "reviews_select_own" on public.shop_reviews;
drop policy if exists "reviews_insert_own" on public.shop_reviews;
drop policy if exists "reviews_update_own" on public.shop_reviews;
drop policy if exists "reviews_delete_own" on public.shop_reviews;
create policy "reviews_select_own" on public.shop_reviews for select to authenticated using ((select auth.uid()) = user_id);
create policy "reviews_insert_own" on public.shop_reviews for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "reviews_update_own" on public.shop_reviews for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "reviews_delete_own" on public.shop_reviews for delete to authenticated using ((select auth.uid()) = user_id);
grant select, insert, update, delete on public.shop_reviews to authenticated;

-- 公開の設定（表示名・ティア表を公開するか・公開用の URL に使う合言葉）
create table if not exists public.profiles (
  user_id       uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  display_name  text not null default '名無しの酒呑み' check (char_length(display_name) between 1 and 30),
  tier_public   boolean not null default false,
  public_token  uuid not null default gen_random_uuid() unique,
  updated_at    timestamptz not null default now()
);
alter table public.profiles enable row level security;
drop policy if exists "profiles_select_own" on public.profiles;
drop policy if exists "profiles_insert_own" on public.profiles;
drop policy if exists "profiles_update_own" on public.profiles;
drop policy if exists "profiles_delete_own" on public.profiles;
create policy "profiles_select_own" on public.profiles for select to authenticated using ((select auth.uid()) = user_id);
create policy "profiles_insert_own" on public.profiles for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "profiles_update_own" on public.profiles for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "profiles_delete_own" on public.profiles for delete to authenticated using ((select auth.uid()) = user_id);
grant select, insert, update, delete on public.profiles to authenticated;

-- 公開されたティア表を読む（URL を知っていれば、ログインしなくても見られる）
-- 見せるのは 表示名・店名・エリア・3つの点数 だけ（飲んだ量やひとことは見せない）
drop function if exists public.get_public_tier(uuid);
create function public.get_public_tier(p_token uuid)
returns table (display_name text, name text, area text, score_taste smallint, score_vibe smallint, score_value smallint)
language sql stable security definer set search_path = ''
as $$
  select p.display_name, s.name, s.area, s.score_taste, s.score_vibe, s.score_value
  from public.profiles p
  left join public.shops s on s.user_id = p.user_id
  where p.public_token = p_token and p.tier_public;
$$;
revoke all on function public.get_public_tier(uuid) from public;
grant execute on function public.get_public_tier(uuid) to anon, authenticated;

-- 公開しているティア表の一覧（ログインした人だけが見られる）
create or replace function public.list_public_tiers()
returns table (display_name text, public_token uuid, shop_count bigint, updated_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select p.display_name, p.public_token, count(s.id), p.updated_at
  from public.profiles p
  left join public.shops s on s.user_id = p.user_id
  where p.tier_public
  group by p.user_id, p.display_name, p.public_token, p.updated_at
  order by p.updated_at desc
  limit 100;
$$;
revoke all on function public.list_public_tiers() from public, anon;
grant execute on function public.list_public_tiers() to authenticated;

-- 二段階認証：設定した人は、確認コードを入れてログインしたときだけデータを読み書きできる
create or replace function public.mfa_ok()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((auth.jwt() ->> 'aal') = 'aal2', false)
      or not exists (
        select 1 from auth.mfa_factors f
        where f.user_id = auth.uid() and f.status = 'verified'
      );
$$;
revoke all on function public.mfa_ok() from public, anon;
grant execute on function public.mfa_ok() to authenticated;

drop policy if exists "drinks_mfa" on public.drinks;
drop policy if exists "shops_mfa" on public.shops;
drop policy if exists "reviews_mfa" on public.shop_reviews;
drop policy if exists "profiles_mfa" on public.profiles;
create policy "drinks_mfa"   on public.drinks       as restrictive for all to authenticated using (public.mfa_ok()) with check (public.mfa_ok());
create policy "shops_mfa"    on public.shops        as restrictive for all to authenticated using (public.mfa_ok()) with check (public.mfa_ok());
create policy "reviews_mfa"  on public.shop_reviews as restrictive for all to authenticated using (public.mfa_ok()) with check (public.mfa_ok());
create policy "profiles_mfa" on public.profiles     as restrictive for all to authenticated using (public.mfa_ok()) with check (public.mfa_ok());

-- =========================================================
-- 追加（3回目）：管理者
-- ここから下も、何度実行してもエラーになりません
-- 管理者の登録は、このファイルではなく SQL Editor で別に行います
-- =========================================================

-- 管理者のリスト（アプリからは誰も読み書きできない。SQL Editor からだけ追加・削除できる）
create table if not exists public.admins (
  user_id     uuid primary key references auth.users(id) on delete cascade,
  created_at  timestamptz not null default now()
);
alter table public.admins enable row level security;
revoke all on public.admins from anon, authenticated;

-- ログイン中の人が管理者かどうか（二段階認証を設定している人は、確認コードを入れたときだけ）
create or replace function public.is_admin()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.admins a where a.user_id = auth.uid()) and public.mfa_ok();
$$;
revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

-- 利用状況（人数と件数だけ。だれが何を飲んだかは見えない）
drop function if exists public.admin_stats();
create function public.admin_stats()
returns table (users bigint, new_users_7d bigint, active_7d bigint, active_30d bigint,
               drinks bigint, drinks_7d bigint, shops bigint, public_tiers bigint, mfa_users bigint)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'not_admin' using errcode = '42501';
  end if;
  return query select
    (select count(*) from auth.users),
    (select count(*) from auth.users u where u.created_at >= now() - interval '7 days'),
    (select count(distinct d.user_id) from public.drinks d where d.created_at >= now() - interval '7 days'),
    (select count(distinct d.user_id) from public.drinks d where d.created_at >= now() - interval '30 days'),
    (select count(*) from public.drinks),
    (select count(*) from public.drinks d where d.created_at >= now() - interval '7 days'),
    (select count(*) from public.shops),
    (select count(*) from public.profiles p where p.tier_public),
    (select count(distinct f.user_id) from auth.mfa_factors f where f.status = 'verified');
end;
$$;
revoke all on function public.admin_stats() from public, anon;
grant execute on function public.admin_stats() to authenticated;

-- 公開中のティア表（見回り用）
drop function if exists public.admin_public_tiers();
create function public.admin_public_tiers()
returns table (display_name text, public_token uuid, shop_count bigint, updated_at timestamptz)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'not_admin' using errcode = '42501';
  end if;
  return query
    select p.display_name, p.public_token, count(s.id), p.updated_at
    from public.profiles p
    left join public.shops s on s.user_id = p.user_id
    where p.tier_public
    group by p.user_id, p.display_name, p.public_token, p.updated_at
    order by p.updated_at desc;
end;
$$;
revoke all on function public.admin_public_tiers() from public, anon;
grant execute on function public.admin_public_tiers() to authenticated;

-- 公開中のティア表を非公開にする（表示名がふさわしくないときは、名前も元に戻せる）
create or replace function public.admin_hide_tier(p_token uuid, p_reset_name boolean default false)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'not_admin' using errcode = '42501';
  end if;
  update public.profiles
     set tier_public = false,
         display_name = case when p_reset_name then '名無しの酒呑み' else display_name end,
         updated_at = now()
   where public_token = p_token;
end;
$$;
revoke all on function public.admin_hide_tier(uuid, boolean) from public, anon;
grant execute on function public.admin_hide_tier(uuid, boolean) to authenticated;

-- =========================================================
-- 追加（4回目）：健康（体のこと・目標・翌日の体調）
-- ここから下も、何度実行してもエラーになりません
-- =========================================================

-- 体のことと目標（本人だけが読み書きできる。公開ティア表や管理者メニューには出ない）
alter table public.profiles add column if not exists sex text check (sex in ('male', 'female', 'other'));
alter table public.profiles add column if not exists weight_kg numeric(4,1) check (weight_kg between 20 and 300);
alter table public.profiles add column if not exists goal_week_g smallint check (goal_week_g between 0 and 2000);
alter table public.profiles add column if not exists goal_free_days smallint check (goal_free_days between 0 and 7);

-- 飲んだ翌日の体調（二日酔い 0:なし 1:軽い 2:つらい 3:ひどい）
create table if not exists public.day_conditions (
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  day         date not null,
  hangover    smallint not null check (hangover between 0 and 3),
  updated_at  timestamptz not null default now(),
  primary key (user_id, day)
);
alter table public.day_conditions enable row level security;
drop policy if exists "conditions_select_own" on public.day_conditions;
drop policy if exists "conditions_insert_own" on public.day_conditions;
drop policy if exists "conditions_update_own" on public.day_conditions;
drop policy if exists "conditions_delete_own" on public.day_conditions;
drop policy if exists "conditions_mfa" on public.day_conditions;
create policy "conditions_select_own" on public.day_conditions for select to authenticated using ((select auth.uid()) = user_id);
create policy "conditions_insert_own" on public.day_conditions for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "conditions_update_own" on public.day_conditions for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "conditions_delete_own" on public.day_conditions for delete to authenticated using ((select auth.uid()) = user_id);
create policy "conditions_mfa" on public.day_conditions as restrictive for all to authenticated using (public.mfa_ok()) with check (public.mfa_ok());
grant select, insert, update, delete on public.day_conditions to authenticated;

-- =========================================================
-- 追加（5回目）：ヘルスケアに送った量
-- どの端末・ホーム画面から送っても二重にならないよう、送った量を保存する
-- ここから下も、何度実行してもエラーになりません
-- =========================================================
create table if not exists public.health_sent (
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  day         date not null,
  sent_g      numeric(7,1) not null default 0 check (sent_g >= 0),
  last_g      numeric(7,1) not null default 0 check (last_g >= 0),
  updated_at  timestamptz not null default now(),
  primary key (user_id, day)
);
alter table public.health_sent enable row level security;
drop policy if exists "health_sent_select_own" on public.health_sent;
drop policy if exists "health_sent_insert_own" on public.health_sent;
drop policy if exists "health_sent_update_own" on public.health_sent;
drop policy if exists "health_sent_delete_own" on public.health_sent;
drop policy if exists "health_sent_mfa" on public.health_sent;
create policy "health_sent_select_own" on public.health_sent for select to authenticated using ((select auth.uid()) = user_id);
create policy "health_sent_insert_own" on public.health_sent for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "health_sent_update_own" on public.health_sent for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "health_sent_delete_own" on public.health_sent for delete to authenticated using ((select auth.uid()) = user_id);
create policy "health_sent_mfa" on public.health_sent as restrictive for all to authenticated using (public.mfa_ok()) with check (public.mfa_ok());
grant select, insert, update, delete on public.health_sent to authenticated;

-- =========================================================
-- 追加（6回目）：杯数を 0.5 杯単位で入れられるようにする
-- ここから下も、何度実行してもエラーになりません
-- =========================================================
alter table public.drinks drop constraint if exists drinks_cups_check;
alter table public.drinks alter column cups type numeric(4,1);
alter table public.drinks alter column cups set default 1;
alter table public.drinks add constraint drinks_cups_check check (cups >= 0.5 and cups <= 99 and cups * 2 = trunc(cups * 2));

-- =========================================================
-- 追加（7回目）：体の記録（体重・血圧・睡眠）、退会、ハイボール・サワーの量の直し
-- ここから下も、何度実行してもエラーになりません
-- =========================================================
create table if not exists public.body_logs (
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  day         date not null,
  weight_kg   numeric(4,1) check (weight_kg between 20 and 300),
  bp_high     smallint check (bp_high between 50 and 300),
  bp_low      smallint check (bp_low between 30 and 200),
  sleep_h     numeric(3,1) check (sleep_h between 0 and 24),
  updated_at  timestamptz not null default now(),
  primary key (user_id, day)
);
alter table public.body_logs enable row level security;
drop policy if exists "body_logs_select_own" on public.body_logs;
drop policy if exists "body_logs_insert_own" on public.body_logs;
drop policy if exists "body_logs_update_own" on public.body_logs;
drop policy if exists "body_logs_delete_own" on public.body_logs;
drop policy if exists "body_logs_mfa" on public.body_logs;
create policy "body_logs_select_own" on public.body_logs for select to authenticated using ((select auth.uid()) = user_id);
create policy "body_logs_insert_own" on public.body_logs for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "body_logs_update_own" on public.body_logs for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "body_logs_delete_own" on public.body_logs for delete to authenticated using ((select auth.uid()) = user_id);
create policy "body_logs_mfa" on public.body_logs as restrictive for all to authenticated using (public.mfa_ok()) with check (public.mfa_ok());
grant select, insert, update, delete on public.body_logs to authenticated;

-- ハイボール・サワーの量を、氷を除いた中身の量に直す（1人1回だけ。2026/12/21 より前に入れた記録が対象）
alter table public.profiles add column if not exists iced_fixed_at timestamptz;
create or replace function public.fix_iced_volumes()
returns integer
language plpgsql security invoker set search_path = ''
as $$
declare n integer;
begin
  if auth.uid() is null then raise exception 'not_logged_in'; end if;
  if exists (select 1 from public.profiles where user_id = auth.uid() and iced_fixed_at is not null) then
    return 0;
  end if;
  update public.drinks
     set volume_ml = case volume_ml when 250 then 180 when 350 then 250 when 600 then 400 when 800 then 550 when 1000 then 700 end
   where user_id = auth.uid()
     and kind in ('ハイボール', 'サワー')
     and created_at < '2026-12-21'
     and volume_ml in (250, 350, 600, 800, 1000);
  get diagnostics n = row_count;
  insert into public.profiles (user_id, iced_fixed_at) values (auth.uid(), now())
  on conflict (user_id) do update set iced_fixed_at = now();
  return n;
end;
$$;
revoke all on function public.fix_iced_volumes() from public, anon;
grant execute on function public.fix_iced_volumes() to authenticated;

-- 退会：自分のアカウントと、すべての記録を消す
create or replace function public.delete_my_account()
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'not_logged_in'; end if;
  if not public.mfa_ok() then raise exception 'mfa_required'; end if;
  delete from auth.users where id = auth.uid();
end;
$$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

-- =========================================================
-- 追加（8回目）：行きたいお店、お店の評価に「好み」を足す
-- ここから下も、何度実行してもエラーになりません
-- =========================================================

-- 行きたいお店
create table if not exists public.wish_shops (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 80),
  area        text check (char_length(area) <= 60),
  memo        text check (char_length(memo) <= 200),
  created_at  timestamptz not null default now()
);
create index if not exists wish_shops_user_idx on public.wish_shops (user_id);
alter table public.wish_shops enable row level security;
drop policy if exists "wish_shops_select_own" on public.wish_shops;
drop policy if exists "wish_shops_insert_own" on public.wish_shops;
drop policy if exists "wish_shops_update_own" on public.wish_shops;
drop policy if exists "wish_shops_delete_own" on public.wish_shops;
drop policy if exists "wish_shops_mfa" on public.wish_shops;
create policy "wish_shops_select_own" on public.wish_shops for select to authenticated using ((select auth.uid()) = user_id);
create policy "wish_shops_insert_own" on public.wish_shops for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "wish_shops_update_own" on public.wish_shops for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "wish_shops_delete_own" on public.wish_shops for delete to authenticated using ((select auth.uid()) = user_id);
create policy "wish_shops_mfa" on public.wish_shops as restrictive for all to authenticated using (public.mfa_ok()) with check (public.mfa_ok());
grant select, insert, update, delete on public.wish_shops to authenticated;

-- 好み（1〜5。入れていないお店は空のまま）
alter table public.shops        add column if not exists score_fav smallint check (score_fav between 1 and 5);
alter table public.shop_reviews add column if not exists score_fav smallint check (score_fav between 1 and 5);

-- 公開ティア表にも好みを出す（返す列が変わるので作り直す）
drop function if exists public.get_public_tier(uuid);
create function public.get_public_tier(p_token uuid)
returns table (display_name text, name text, area text, score_taste smallint, score_vibe smallint, score_value smallint, score_fav smallint)
language sql stable security definer set search_path = ''
as $$
  select p.display_name, s.name, s.area, s.score_taste, s.score_vibe, s.score_value, s.score_fav
  from public.profiles p
  left join public.shops s on s.user_id = p.user_id
  where p.public_token = p_token and p.tier_public;
$$;
revoke all on function public.get_public_tier(uuid) from public;
grant execute on function public.get_public_tier(uuid) to anon, authenticated;

-- =========================================================
-- 追加（9回目）：みんなの集計、WIN のお知らせ、名前を出す設定
-- ここから下も、何度実行してもエラーになりません
-- 他の人の記録そのものは見えません。返すのは人数・平均と、名前を出すと決めた人の名前だけです
-- =========================================================

alter table public.profiles add column if not exists win_public boolean not null default false;

-- みんなの集計（日付は朝5時で区切る・日本時間）
create or replace function public.community_stats()
returns json
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_today date := ((now() at time zone 'Asia/Tokyo') - interval '5 hours')::date;
  v_res json;
begin
  if auth.uid() is null or not public.mfa_ok() then raise exception 'not_allowed'; end if;
  with d as (
    select dr.user_id,
           ((dr.drunk_at at time zone 'Asia/Tokyo') - interval '5 hours')::date as day,
           sum(dr.volume_ml * dr.cups * dr.abv / 100.0 * 0.8) as g
      from public.drinks dr
     where dr.drunk_at >= now() - interval '9 days'
     group by 1, 2
  ), w as (
    select d.user_id, sum(d.g) as g from d where d.day > v_today - 7 and d.day <= v_today group by 1 having sum(d.g) > 0
  ), days as (
    select s.day::date as day,
           count(d.user_id) filter (where d.g > 0) as users,
           count(d.user_id) filter (where d.g >= 119.999) as wins
      from generate_series(v_today - 6, v_today, interval '1 day') as s(day)
      left join d on d.day = s.day::date
     group by s.day
  )
  select json_build_object(
    'today', v_today,
    'days', (select coalesce(json_agg(json_build_object('day', days.day, 'users', days.users, 'wins', days.wins) order by days.day), '[]'::json) from days),
    'today_avg_g', (select case when count(*) >= 3 then round(avg(d.g)) end from d where d.day = v_today and d.g > 0),
    'week_users', (select count(*) from w),
    'week_avg_g', (select case when count(*) >= 3 then round(avg(w.g)) end from w),
    'my_week_g', (select coalesce(round(sum(w.g)), 0) from w where w.user_id = auth.uid()),
    'members', (select count(distinct dr.user_id) from public.drinks dr where dr.drunk_at >= now() - interval '30 days')
  ) into v_res;
  return v_res;
end;
$$;
revoke all on function public.community_stats() from public, anon;
grant execute on function public.community_stats() to authenticated;

-- この1週間の WIN（名前は、出すと決めた人だけ。自分の分は自分にだけ名前つき）
drop function if exists public.recent_wins();
create function public.recent_wins()
returns table (day date, who text, is_me boolean, last_at timestamptz)
language plpgsql stable security definer set search_path = ''
as $$
#variable_conflict use_column
begin
  if auth.uid() is null or not public.mfa_ok() then raise exception 'not_allowed'; end if;
  return query
  select x.day,
         case when x.user_id = auth.uid() or coalesce(p.win_public, false) then nullif(trim(p.display_name), '') end,
         x.user_id = auth.uid(),
         x.last_at
    from (
      select dr.user_id,
             ((dr.drunk_at at time zone 'Asia/Tokyo') - interval '5 hours')::date as day,
             sum(dr.volume_ml * dr.cups * dr.abv / 100.0 * 0.8) as g,
             max(dr.drunk_at) as last_at
        from public.drinks dr
       where dr.drunk_at >= now() - interval '8 days'
       group by 1, 2
    ) x
    left join public.profiles p on p.user_id = x.user_id
   where x.g >= 119.999
   order by x.last_at desc
   limit 50;
end;
$$;
revoke all on function public.recent_wins() from public, anon;
grant execute on function public.recent_wins() to authenticated;

-- =========================================================
-- 追加（10回目）：勝利のひとこと
-- ここから下も、何度実行してもエラーになりません
-- =========================================================

create table if not exists public.win_comments (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  day         date not null,
  comment     text not null check (char_length(comment) between 1 and 60),
  updated_at  timestamptz not null default now(),
  unique (user_id, day)
);
alter table public.win_comments enable row level security;
drop policy if exists "win_comments_select_own" on public.win_comments;
drop policy if exists "win_comments_insert_own" on public.win_comments;
drop policy if exists "win_comments_update_own" on public.win_comments;
drop policy if exists "win_comments_delete_own" on public.win_comments;
drop policy if exists "win_comments_mfa" on public.win_comments;
create policy "win_comments_select_own" on public.win_comments for select to authenticated using ((select auth.uid()) = user_id);
create policy "win_comments_insert_own" on public.win_comments for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "win_comments_update_own" on public.win_comments for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "win_comments_delete_own" on public.win_comments for delete to authenticated using ((select auth.uid()) = user_id);
create policy "win_comments_mfa" on public.win_comments as restrictive for all to authenticated using (public.mfa_ok()) with check (public.mfa_ok());
grant select, insert, update, delete on public.win_comments to authenticated;

-- 勝った人の一覧に、ひとことを足す（返す列が変わるので作り直す）
drop function if exists public.recent_wins();
create function public.recent_wins()
returns table (day date, who text, is_me boolean, last_at timestamptz, comment text, comment_id uuid)
language plpgsql stable security definer set search_path = ''
as $$
#variable_conflict use_column
begin
  if auth.uid() is null or not public.mfa_ok() then raise exception 'not_allowed'; end if;
  return query
  select x.day,
         case when x.user_id = auth.uid() or coalesce(p.win_public, false) then nullif(trim(p.display_name), '') end,
         x.user_id = auth.uid(),
         x.last_at,
         wc.comment,
         wc.id
    from (
      select dr.user_id,
             ((dr.drunk_at at time zone 'Asia/Tokyo') - interval '5 hours')::date as day,
             sum(dr.volume_ml * dr.cups * dr.abv / 100.0 * 0.8) as g,
             max(dr.drunk_at) as last_at
        from public.drinks dr
       where dr.drunk_at >= now() - interval '8 days'
       group by 1, 2
    ) x
    left join public.profiles p on p.user_id = x.user_id
    left join public.win_comments wc on wc.user_id = x.user_id and wc.day = x.day
   where x.g >= 119.999
   order by x.last_at desc
   limit 50;
end;
$$;
revoke all on function public.recent_wins() from public, anon;
grant execute on function public.recent_wins() to authenticated;

-- 管理者：ふさわしくないひとことを消す
create or replace function public.admin_delete_win_comment(p_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  delete from public.win_comments where id = p_id;
end;
$$;
revoke all on function public.admin_delete_win_comment(uuid) from public, anon;
grant execute on function public.admin_delete_win_comment(uuid) to authenticated;

-- =========================================================
-- 追加（11回目）：管理者メニューの強化
-- （利用の推移・見回り・運営からのお知らせ・SQL の準備状況・よく評価されているお店）
-- ここから下も、何度実行してもエラーになりません
-- =========================================================

-- 利用の推移（日ごと・日本時間）。人数と件数だけ
create or replace function public.admin_daily(p_days integer default 30)
returns table (day date, new_users bigint, active_users bigint, drinks bigint)
language plpgsql stable security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  v_today date := (now() at time zone 'Asia/Tokyo')::date;
  v_days integer := least(greatest(coalesce(p_days, 30), 7), 90);
begin
  if not public.is_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  return query
  select s.d::date,
         (select count(*) from auth.users u where (u.created_at at time zone 'Asia/Tokyo')::date = s.d::date),
         (select count(distinct dr.user_id) from public.drinks dr where (dr.created_at at time zone 'Asia/Tokyo')::date = s.d::date),
         (select count(*) from public.drinks dr where (dr.created_at at time zone 'Asia/Tokyo')::date = s.d::date)
    from generate_series(v_today - (v_days - 1), v_today, interval '1 day') as s(d)
   order by 1;
end;
$$;
revoke all on function public.admin_daily(integer) from public, anon;
grant execute on function public.admin_daily(integer) to authenticated;

-- 名前を出している人（ティア表かお知らせで）
create or replace function public.admin_named_users()
returns table (public_token uuid, display_name text, tier_public boolean, win_public boolean, updated_at timestamptz)
language plpgsql stable security definer set search_path = ''
as $$
#variable_conflict use_column
begin
  if not public.is_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  return query
  select p.public_token, p.display_name, p.tier_public, coalesce(p.win_public, false), p.updated_at
    from public.profiles p
   where p.tier_public or coalesce(p.win_public, false)
   order by p.updated_at desc
   limit 300;
end;
$$;
revoke all on function public.admin_named_users() from public, anon;
grant execute on function public.admin_named_users() to authenticated;

-- 名前を元に戻す・名前を出すのをやめさせる
create or replace function public.admin_reset_profile(p_token uuid, p_reset_name boolean, p_hide boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  update public.profiles
     set display_name = case when p_reset_name then '名無しの酒呑み' else display_name end,
         tier_public  = case when p_hide then false else tier_public end,
         win_public   = case when p_hide then false else win_public end,
         updated_at   = now()
   where public_token = p_token;
end;
$$;
revoke all on function public.admin_reset_profile(uuid, boolean, boolean) from public, anon;
grant execute on function public.admin_reset_profile(uuid, boolean, boolean) to authenticated;

-- 勝利のひとことの見回り（この30日）
create or replace function public.admin_win_comments()
returns table (id uuid, day date, comment text, who text, updated_at timestamptz)
language plpgsql stable security definer set search_path = ''
as $$
#variable_conflict use_column
begin
  if not public.is_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  return query
  select wc.id, wc.day, wc.comment, coalesce(nullif(trim(p.display_name), ''), '名前なし'), wc.updated_at
    from public.win_comments wc
    left join public.profiles p on p.user_id = wc.user_id
   where wc.updated_at >= now() - interval '30 days'
   order by wc.updated_at desc
   limit 200;
end;
$$;
revoke all on function public.admin_win_comments() from public, anon;
grant execute on function public.admin_win_comments() to authenticated;

-- 運営からのお知らせ（だれでも読める。書けるのは管理者だけ）
create table if not exists public.announcements (
  id          uuid primary key default gen_random_uuid(),
  title       text not null check (char_length(title) between 1 and 60),
  body        text not null check (char_length(body) between 1 and 1000),
  created_at  timestamptz not null default now(),
  created_by  uuid default auth.uid() references auth.users(id) on delete set null
);
alter table public.announcements enable row level security;
drop policy if exists "announcements_read" on public.announcements;
create policy "announcements_read" on public.announcements for select to authenticated using (true);
revoke all on public.announcements from anon;
grant select on public.announcements to authenticated;

create or replace function public.admin_post_announcement(p_title text, p_body text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid;
begin
  if not public.is_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  insert into public.announcements (title, body, created_by) values (trim(p_title), trim(p_body), auth.uid()) returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.admin_post_announcement(text, text) from public, anon;
grant execute on function public.admin_post_announcement(text, text) to authenticated;

create or replace function public.admin_delete_announcement(p_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  delete from public.announcements where id = p_id;
end;
$$;
revoke all on function public.admin_delete_announcement(uuid) from public, anon;
grant execute on function public.admin_delete_announcement(uuid) to authenticated;

-- よく評価されているお店（2人以上が評価したお店だけ。1人だけのお店は出さない）
create or replace function public.admin_top_shops()
returns table (name text, users bigint, avg_score numeric)
language plpgsql stable security definer set search_path = ''
as $$
#variable_conflict use_column
begin
  if not public.is_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  return query
  select min(s.name), count(distinct s.user_id), round(avg((s.score_taste + s.score_vibe + s.score_value) / 3.0), 1)
    from public.shops s
   group by lower(regexp_replace(normalize(s.name, NFKC), '\s', '', 'g'))
  having count(distinct s.user_id) >= 2
   order by 2 desc, 3 desc
   limit 20;
end;
$$;
revoke all on function public.admin_top_shops() from public, anon;
grant execute on function public.admin_top_shops() to authenticated;

-- SQL の準備状況（何回目まで実行したか）
create or replace function public.admin_setup_status()
returns table (part integer, label text, ok boolean)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  return query
  select v.part, v.label, v.ok from (values
    (1,  '記録とお店',                 to_regclass('public.drinks') is not null and to_regclass('public.shops') is not null),
    (2,  '評価の履歴・公開ティア表',   to_regclass('public.shop_reviews') is not null and to_regclass('public.profiles') is not null),
    (3,  '管理者メニュー',             to_regprocedure('public.admin_stats()') is not null),
    (4,  '健康・翌日の体調',           to_regclass('public.day_conditions') is not null),
    (5,  'ヘルスケアに送った量',       to_regclass('public.health_sent') is not null),
    (6,  '0.5杯',                      exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = 'drinks' and c.column_name = 'cups' and c.data_type = 'numeric')),
    (7,  '体の記録・退会',             to_regclass('public.body_logs') is not null and to_regprocedure('public.delete_my_account()') is not null),
    (8,  '行きたいお店・好み',         to_regclass('public.wish_shops') is not null and exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = 'shops' and c.column_name = 'score_fav')),
    (9,  'みんなの今日・勝った人',     to_regprocedure('public.community_stats()') is not null),
    (10, '勝利のひとこと',             to_regclass('public.win_comments') is not null),
    (11, '管理者メニューの強化',       to_regclass('public.announcements') is not null)
  ) as v(part, label, ok)
  order by v.part;
end;
$$;
revoke all on function public.admin_setup_status() from public, anon;
grant execute on function public.admin_setup_status() to authenticated;

-- =========================================================
-- 追加（12回目）：登録者の一覧（管理者だけ）
-- メールアドレス・表示名・登録日・最後のログイン・記録の件数。飲んだ中身は出さない
-- ここから下も、何度実行してもエラーになりません
-- =========================================================

drop function if exists public.admin_users();
create function public.admin_users()
returns table (email text, display_name text, created_at timestamptz, last_sign_in_at timestamptz,
               drinks bigint, last_drink_at timestamptz, shops bigint, mfa boolean, is_admin boolean)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  return query
  select u.email::text,
         p.display_name,
         u.created_at,
         u.last_sign_in_at,
         (select count(*) from public.drinks d where d.user_id = u.id),
         (select max(d.drunk_at) from public.drinks d where d.user_id = u.id),
         (select count(*) from public.shops s where s.user_id = u.id),
         exists (select 1 from auth.mfa_factors f where f.user_id = u.id and f.status = 'verified'),
         exists (select 1 from public.admins a where a.user_id = u.id)
    from auth.users u
    left join public.profiles p on p.user_id = u.id
   order by u.created_at desc
   limit 2000;
end;
$$;
revoke all on function public.admin_users() from public, anon;
grant execute on function public.admin_users() to authenticated;

-- SQL の準備状況に 12回目を足す
create or replace function public.admin_setup_status()
returns table (part integer, label text, ok boolean)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  return query
  select v.part, v.label, v.ok from (values
    (1,  '記録とお店',                 to_regclass('public.drinks') is not null and to_regclass('public.shops') is not null),
    (2,  '評価の履歴・公開ティア表',   to_regclass('public.shop_reviews') is not null and to_regclass('public.profiles') is not null),
    (3,  '管理者メニュー',             to_regprocedure('public.admin_stats()') is not null),
    (4,  '健康・翌日の体調',           to_regclass('public.day_conditions') is not null),
    (5,  'ヘルスケアに送った量',       to_regclass('public.health_sent') is not null),
    (6,  '0.5杯',                      exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = 'drinks' and c.column_name = 'cups' and c.data_type = 'numeric')),
    (7,  '体の記録・退会',             to_regclass('public.body_logs') is not null and to_regprocedure('public.delete_my_account()') is not null),
    (8,  '行きたいお店・好み',         to_regclass('public.wish_shops') is not null and exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = 'shops' and c.column_name = 'score_fav')),
    (9,  'みんなの今日・勝った人',     to_regprocedure('public.community_stats()') is not null),
    (10, '勝利のひとこと',             to_regclass('public.win_comments') is not null),
    (11, '管理者メニューの強化',       to_regclass('public.announcements') is not null),
    (12, '登録者の一覧',               to_regprocedure('public.admin_users()') is not null)
  ) as v(part, label, ok)
  order by v.part;
end;
$$;
revoke all on function public.admin_setup_status() from public, anon;
grant execute on function public.admin_setup_status() to authenticated;

-- =========================================================
-- 追加（13回目）：登録者の利用を止める・戻す・退会させる（管理者だけ）
-- ここから下も、何度実行してもエラーになりません
-- =========================================================

-- 利用を止めている人（アプリからは読み書きできない）
create table if not exists public.suspended_users (
  user_id     uuid primary key references auth.users(id) on delete cascade,
  reason      text check (char_length(reason) <= 200),
  created_at  timestamptz not null default now(),
  created_by  uuid references auth.users(id) on delete set null
);
alter table public.suspended_users enable row level security;
revoke all on public.suspended_users from anon, authenticated;

-- 利用を止められている人は、すべての表を読み書きできなくする
-- （どの表にもかかっている「二段階認証の確認」に、この条件を足す）
create or replace function public.mfa_ok()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select (coalesce((auth.jwt() ->> 'aal') = 'aal2', false)
          or not exists (
            select 1 from auth.mfa_factors f
            where f.user_id = auth.uid() and f.status = 'verified'
          ))
     and not exists (select 1 from public.suspended_users s where s.user_id = auth.uid());
$$;
revoke all on function public.mfa_ok() from public, anon;
grant execute on function public.mfa_ok() to authenticated;

-- 自分が止められているか（アプリがログインのたびに確かめる）
create or replace function public.am_i_suspended()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.suspended_users s where s.user_id = auth.uid());
$$;
revoke all on function public.am_i_suspended() from public, anon;
grant execute on function public.am_i_suspended() to authenticated;

-- 止める
create or replace function public.admin_suspend_user(p_user uuid, p_reason text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  if p_user = auth.uid() then raise exception 'target_self'; end if;
  if exists (select 1 from public.admins a where a.user_id = p_user) then raise exception 'target_admin'; end if;
  insert into public.suspended_users (user_id, reason, created_by)
  values (p_user, nullif(left(trim(coalesce(p_reason, '')), 200), ''), auth.uid())
  on conflict (user_id) do update set reason = excluded.reason, created_at = now(), created_by = excluded.created_by;
  update public.profiles set tier_public = false, win_public = false, updated_at = now() where user_id = p_user;
  -- ログインもできなくする（できない環境では、上の表だけで止める）
  begin
    update auth.users set banned_until = now() + interval '100 years' where id = p_user;
    delete from auth.sessions where user_id = p_user;
  exception when others then null;
  end;
end;
$$;
revoke all on function public.admin_suspend_user(uuid, text) from public, anon;
grant execute on function public.admin_suspend_user(uuid, text) to authenticated;

-- 戻す
create or replace function public.admin_unsuspend_user(p_user uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  delete from public.suspended_users where user_id = p_user;
  begin
    update auth.users set banned_until = null where id = p_user;
  exception when others then null;
  end;
end;
$$;
revoke all on function public.admin_unsuspend_user(uuid) from public, anon;
grant execute on function public.admin_unsuspend_user(uuid) to authenticated;

-- 退会させる（記録もお店もすべて消える。元に戻せない）
create or replace function public.admin_delete_user(p_user uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  if p_user = auth.uid() then raise exception 'target_self'; end if;
  if exists (select 1 from public.admins a where a.user_id = p_user) then raise exception 'target_admin'; end if;
  delete from auth.users where id = p_user;
end;
$$;
revoke all on function public.admin_delete_user(uuid) from public, anon;
grant execute on function public.admin_delete_user(uuid) to authenticated;

-- 登録者の一覧に、止めているかどうかを足す
drop function if exists public.admin_users();
create function public.admin_users()
returns table (user_id uuid, email text, display_name text, created_at timestamptz, last_sign_in_at timestamptz,
               drinks bigint, last_drink_at timestamptz, shops bigint, mfa boolean, is_admin boolean,
               suspended boolean, suspend_reason text)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  return query
  select u.id,
         u.email::text,
         p.display_name,
         u.created_at,
         u.last_sign_in_at,
         (select count(*) from public.drinks d where d.user_id = u.id),
         (select max(d.drunk_at) from public.drinks d where d.user_id = u.id),
         (select count(*) from public.shops s where s.user_id = u.id),
         exists (select 1 from auth.mfa_factors f where f.user_id = u.id and f.status = 'verified'),
         exists (select 1 from public.admins a where a.user_id = u.id),
         su.user_id is not null,
         su.reason
    from auth.users u
    left join public.profiles p on p.user_id = u.id
    left join public.suspended_users su on su.user_id = u.id
   order by u.created_at desc
   limit 2000;
end;
$$;
revoke all on function public.admin_users() from public, anon;
grant execute on function public.admin_users() to authenticated;

-- SQL の準備状況に 13回目を足す
create or replace function public.admin_setup_status()
returns table (part integer, label text, ok boolean)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  return query
  select v.part, v.label, v.ok from (values
    (1,  '記録とお店',                 to_regclass('public.drinks') is not null and to_regclass('public.shops') is not null),
    (2,  '評価の履歴・公開ティア表',   to_regclass('public.shop_reviews') is not null and to_regclass('public.profiles') is not null),
    (3,  '管理者メニュー',             to_regprocedure('public.admin_stats()') is not null),
    (4,  '健康・翌日の体調',           to_regclass('public.day_conditions') is not null),
    (5,  'ヘルスケアに送った量',       to_regclass('public.health_sent') is not null),
    (6,  '0.5杯',                      exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = 'drinks' and c.column_name = 'cups' and c.data_type = 'numeric')),
    (7,  '体の記録・退会',             to_regclass('public.body_logs') is not null and to_regprocedure('public.delete_my_account()') is not null),
    (8,  '行きたいお店・好み',         to_regclass('public.wish_shops') is not null and exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = 'shops' and c.column_name = 'score_fav')),
    (9,  'みんなの今日・勝った人',     to_regprocedure('public.community_stats()') is not null),
    (10, '勝利のひとこと',             to_regclass('public.win_comments') is not null),
    (11, '管理者メニューの強化',       to_regclass('public.announcements') is not null),
    (12, '登録者の一覧',               to_regprocedure('public.admin_users()') is not null),
    (13, '利用を止める・退会させる',   to_regclass('public.suspended_users') is not null)
  ) as v(part, label, ok)
  order by v.part;
end;
$$;
revoke all on function public.admin_setup_status() from public, anon;
grant execute on function public.admin_setup_status() to authenticated;

-- =========================================================
-- 追加（14回目）：管理者の操作の記録
-- だれが・いつ・何をしたかを残す（アプリからは管理者だけが読める。消すことはできない）
-- ここから下も、何度実行してもエラーになりません
-- =========================================================

create table if not exists public.admin_log (
  id           bigint generated always as identity primary key,
  at           timestamptz not null default now(),
  admin_id     uuid references auth.users(id) on delete set null,
  admin_email  text,
  action       text not null,
  target       text,
  detail       text
);
create index if not exists admin_log_at_idx on public.admin_log (at desc);
alter table public.admin_log enable row level security;
revoke all on public.admin_log from anon, authenticated;

-- 記録を1行足す（ほかの関数の中からだけ使う）
create or replace function public.admin_log_add(p_action text, p_target text, p_detail text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.admin_log (admin_id, admin_email, action, target, detail)
  values (auth.uid(), (select u.email::text from auth.users u where u.id = auth.uid()), p_action, left(p_target, 200), left(p_detail, 500));
end;
$$;
revoke all on function public.admin_log_add(text, text, text) from public, anon, authenticated;

-- 操作の記録を読む（新しい順に200件）
create or replace function public.admin_logs()
returns table (at timestamptz, admin_email text, action text, target text, detail text)
language plpgsql stable security definer set search_path = ''
as $$
#variable_conflict use_column
begin
  if not public.is_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  return query
  select l.at, l.admin_email, l.action, l.target, l.detail
    from public.admin_log l
   order by l.at desc
   limit 200;
end;
$$;
revoke all on function public.admin_logs() from public, anon;
grant execute on function public.admin_logs() to authenticated;

-- これまでの管理者の操作に、記録を足す（中身は同じ）
create or replace function public.admin_hide_tier(p_token uuid, p_reset_name boolean default false)
returns void
language plpgsql security definer set search_path = ''
as $$
declare v_name text;
begin
  if not public.is_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  select display_name into v_name from public.profiles where public_token = p_token;
  update public.profiles
     set tier_public = false,
         display_name = case when p_reset_name then '名無しの酒呑み' else display_name end,
         updated_at = now()
   where public_token = p_token;
  perform public.admin_log_add(case when p_reset_name then 'ティア表を非公開・名前を戻す' else 'ティア表を非公開' end, v_name);
end;
$$;
revoke all on function public.admin_hide_tier(uuid, boolean) from public, anon;
grant execute on function public.admin_hide_tier(uuid, boolean) to authenticated;

create or replace function public.admin_reset_profile(p_token uuid, p_reset_name boolean, p_hide boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
declare v_name text;
begin
  if not public.is_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  select display_name into v_name from public.profiles where public_token = p_token;
  update public.profiles
     set display_name = case when p_reset_name then '名無しの酒呑み' else display_name end,
         tier_public  = case when p_hide then false else tier_public end,
         win_public   = case when p_hide then false else win_public end,
         updated_at   = now()
   where public_token = p_token;
  perform public.admin_log_add(case when p_hide then '名前を戻して非公開' else '名前を戻す' end, v_name);
end;
$$;
revoke all on function public.admin_reset_profile(uuid, boolean, boolean) from public, anon;
grant execute on function public.admin_reset_profile(uuid, boolean, boolean) to authenticated;

create or replace function public.admin_delete_win_comment(p_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare v_text text; v_name text;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  select wc.comment, p.display_name into v_text, v_name
    from public.win_comments wc left join public.profiles p on p.user_id = wc.user_id
   where wc.id = p_id;
  delete from public.win_comments where id = p_id;
  if v_text is not null then perform public.admin_log_add('勝利のひとことを消す', v_name, v_text); end if;
end;
$$;
revoke all on function public.admin_delete_win_comment(uuid) from public, anon;
grant execute on function public.admin_delete_win_comment(uuid) to authenticated;

create or replace function public.admin_post_announcement(p_title text, p_body text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid;
begin
  if not public.is_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  insert into public.announcements (title, body, created_by) values (trim(p_title), trim(p_body), auth.uid()) returning id into v_id;
  perform public.admin_log_add('お知らせを出す', trim(p_title));
  return v_id;
end;
$$;
revoke all on function public.admin_post_announcement(text, text) from public, anon;
grant execute on function public.admin_post_announcement(text, text) to authenticated;

create or replace function public.admin_delete_announcement(p_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare v_title text;
begin
  if not public.is_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  select title into v_title from public.announcements where id = p_id;
  delete from public.announcements where id = p_id;
  if v_title is not null then perform public.admin_log_add('お知らせを消す', v_title); end if;
end;
$$;
revoke all on function public.admin_delete_announcement(uuid) from public, anon;
grant execute on function public.admin_delete_announcement(uuid) to authenticated;

create or replace function public.admin_suspend_user(p_user uuid, p_reason text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare v_email text;
begin
  if not public.is_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  if p_user = auth.uid() then raise exception 'target_self'; end if;
  if exists (select 1 from public.admins a where a.user_id = p_user) then raise exception 'target_admin'; end if;
  select u.email::text into v_email from auth.users u where u.id = p_user;
  insert into public.suspended_users (user_id, reason, created_by)
  values (p_user, nullif(left(trim(coalesce(p_reason, '')), 200), ''), auth.uid())
  on conflict (user_id) do update set reason = excluded.reason, created_at = now(), created_by = excluded.created_by;
  update public.profiles set tier_public = false, win_public = false, updated_at = now() where user_id = p_user;
  begin
    update auth.users set banned_until = now() + interval '100 years' where id = p_user;
    delete from auth.sessions where user_id = p_user;
  exception when others then null;
  end;
  perform public.admin_log_add('利用を止める', v_email, nullif(trim(coalesce(p_reason, '')), ''));
end;
$$;
revoke all on function public.admin_suspend_user(uuid, text) from public, anon;
grant execute on function public.admin_suspend_user(uuid, text) to authenticated;

create or replace function public.admin_unsuspend_user(p_user uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare v_email text;
begin
  if not public.is_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  select u.email::text into v_email from auth.users u where u.id = p_user;
  delete from public.suspended_users where user_id = p_user;
  begin
    update auth.users set banned_until = null where id = p_user;
  exception when others then null;
  end;
  perform public.admin_log_add('利用を戻す', v_email);
end;
$$;
revoke all on function public.admin_unsuspend_user(uuid) from public, anon;
grant execute on function public.admin_unsuspend_user(uuid) to authenticated;

create or replace function public.admin_delete_user(p_user uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare v_email text; v_n bigint;
begin
  if not public.is_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  if p_user = auth.uid() then raise exception 'target_self'; end if;
  if exists (select 1 from public.admins a where a.user_id = p_user) then raise exception 'target_admin'; end if;
  select u.email::text into v_email from auth.users u where u.id = p_user;
  select count(*) into v_n from public.drinks d where d.user_id = p_user;
  delete from auth.users where id = p_user;
  perform public.admin_log_add('退会させる', v_email, '記録 ' || v_n || '件');
end;
$$;
revoke all on function public.admin_delete_user(uuid) from public, anon;
grant execute on function public.admin_delete_user(uuid) to authenticated;

-- SQL の準備状況に 14回目を足す（15・16回目もここで数える）
create or replace function public.admin_setup_status()
returns table (part integer, label text, ok boolean)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  return query
  select v.part, v.label, v.ok from (values
    (1,  '記録とお店',                 to_regclass('public.drinks') is not null and to_regclass('public.shops') is not null),
    (2,  '評価の履歴・公開ティア表',   to_regclass('public.shop_reviews') is not null and to_regclass('public.profiles') is not null),
    (3,  '管理者メニュー',             to_regprocedure('public.admin_stats()') is not null),
    (4,  '健康・翌日の体調',           to_regclass('public.day_conditions') is not null),
    (5,  'ヘルスケアに送った量',       to_regclass('public.health_sent') is not null),
    (6,  '0.5杯',                      exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = 'drinks' and c.column_name = 'cups' and c.data_type = 'numeric')),
    (7,  '体の記録・退会',             to_regclass('public.body_logs') is not null and to_regprocedure('public.delete_my_account()') is not null),
    (8,  '行きたいお店・好み',         to_regclass('public.wish_shops') is not null and exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = 'shops' and c.column_name = 'score_fav')),
    (9,  'みんなの今日・勝った人',     to_regprocedure('public.community_stats()') is not null),
    (10, '勝利のひとこと',             to_regclass('public.win_comments') is not null),
    (11, '管理者メニューの強化',       to_regclass('public.announcements') is not null),
    (12, '登録者の一覧',               to_regprocedure('public.admin_users()') is not null),
    (13, '利用を止める・退会させる',   to_regclass('public.suspended_users') is not null),
    (14, '管理者の操作の記録',         to_regclass('public.admin_log') is not null),
    (15, '分析',                       to_regclass('public.app_events') is not null),
    (16, '勝った人に いいね',          to_regclass('public.win_likes') is not null),
    (17, 'スマホへの通知',             to_regclass('public.push_subs') is not null)
  ) as v(part, label, ok)
  order by v.part;
end;
$$;
revoke all on function public.admin_setup_status() from public, anon;
grant execute on function public.admin_setup_status() to authenticated;

-- =========================================================
-- 追加（15回目）：管理者メニューの分析
-- アプリの使われ方（開いた・どのタブ・どの機能）を残し、管理者には人数と割合だけを見せる
-- 本人も管理者も、1件ずつの中身は読めない
-- ここから下も、何度実行してもエラーになりません
-- =========================================================

create table if not exists public.app_events (
  id          bigint generated always as identity primary key,
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  at          timestamptz not null default now(),
  name        text not null check (char_length(name) between 1 and 40),
  detail      text check (char_length(detail) <= 60),
  device      text check (char_length(device) <= 20),
  standalone  boolean
);
create index if not exists app_events_at_idx on public.app_events (at);
create index if not exists app_events_user_at_idx on public.app_events (user_id, at);
alter table public.app_events enable row level security;
drop policy if exists "app_events_insert_own" on public.app_events;
drop policy if exists "app_events_mfa" on public.app_events;
create policy "app_events_insert_own" on public.app_events for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "app_events_mfa" on public.app_events as restrictive for all to authenticated using (public.mfa_ok()) with check (public.mfa_ok());
revoke all on public.app_events from anon, authenticated;
grant insert on public.app_events to authenticated;

-- 分析（期間は 7〜90日、日本時間）
create or replace function public.admin_analytics(p_days integer default 30)
returns json
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_days integer := least(greatest(coalesce(p_days, 30), 7), 90);
  v_today date := (now() at time zone 'Asia/Tokyo')::date;
  v_from date;
  v_out json;
begin
  if not public.is_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  v_from := v_today - (v_days - 1);
  with
  ev as (
    select e.user_id, e.name, e.detail, e.device, e.standalone, e.at,
           (e.at at time zone 'Asia/Tokyo')::date as d
      from public.app_events e
     where e.at >= (v_from::timestamp at time zone 'Asia/Tokyo')
  ),
  -- 使った日：アプリを開いた日か、記録した日
  act as (
    select user_id, d from ev
    union
    select dr.user_id, (dr.created_at at time zone 'Asia/Tokyo')::date
      from public.drinks dr
     where dr.created_at >= ((v_today - 89)::timestamp at time zone 'Asia/Tokyo')
  ),
  daily as (
    select s.d::date as d,
           (select count(distinct a.user_id) from act a where a.d = s.d::date) as users,
           (select count(*) from ev where ev.d = s.d::date and ev.name = 'open') as opens
      from generate_series(v_from, v_today, interval '1 day') s(d)
  ),
  last_dev as (
    select distinct on (user_id) user_id, device, standalone
      from ev where device is not null
     order by user_id, at desc
  ),
  cohort as (
    select date_trunc('week', (u.created_at at time zone 'Asia/Tokyo'))::date as wk, u.id
      from auth.users u
     where u.created_at >= ((v_today - 7 * 9)::timestamp at time zone 'Asia/Tokyo')
  ),
  signup as (
    select u.id from auth.users u where u.created_at >= (v_from::timestamp at time zone 'Asia/Tokyo')
  )
  select json_build_object(
    'days', v_days,
    'tracked_since', (select min(e.at) from public.app_events e),
    'dau', (select count(distinct user_id) from act where d = v_today),
    'wau', (select count(distinct user_id) from act where d > v_today - 7),
    'mau', (select count(distinct user_id) from act where d > v_today - 30),
    'period_users', (select count(distinct user_id) from act where d >= v_from),
    'avg_dau', (select round(avg(users), 1) from daily),
    'daily', (select json_agg(json_build_object('day', d, 'users', users, 'opens', opens) order by d) from daily),
    'hours', (select json_agg(n order by h) from (
               select h, (select count(*) from ev where ev.name = 'open' and extract(hour from ev.at at time zone 'Asia/Tokyo') = h) as n
                 from generate_series(0, 23) h) x),
    'features', (select coalesce(json_agg(json_build_object('name', name, 'users', users, 'count', cnt) order by users desc, cnt desc), '[]'::json) from (
               select name, count(distinct user_id) as users, count(*) as cnt from ev where name not in ('open', 'tab') group by name) x),
    'tabs', (select coalesce(json_agg(json_build_object('name', detail, 'users', users, 'count', cnt) order by cnt desc), '[]'::json) from (
               select detail, count(distinct user_id) as users, count(*) as cnt from ev where name = 'tab' and detail is not null group by detail) x),
    'devices', (select coalesce(json_agg(json_build_object('name', device, 'users', n) order by n desc), '[]'::json) from (
               select device, count(*) as n from last_dev group by device) x),
    'standalone', (select json_build_object('home', count(*) filter (where standalone), 'browser', count(*) filter (where not standalone)) from last_dev),
    'funnel', json_build_object(
       'signed_up', (select count(*) from signup),
       'recorded', (select count(*) from signup s where exists (select 1 from public.drinks d where d.user_id = s.id)),
       'three_days', (select count(*) from signup s where (select count(distinct (d.drunk_at at time zone 'Asia/Tokyo')::date) from public.drinks d where d.user_id = s.id) >= 3),
       'rated', (select count(*) from signup s where exists (select 1 from public.shops sh where sh.user_id = s.id))
    ),
    'cohorts', (select coalesce(json_agg(json_build_object('week', wk, 'users', users, 'w1', w1, 'w2', w2, 'w4', w4) order by wk desc), '[]'::json) from (
               select c.wk, count(*) as users,
                      count(*) filter (where c.wk + 7 <= v_today and exists (select 1 from act a where a.user_id = c.id and a.d between c.wk + 7 and c.wk + 13))
                        || '/' || count(*) filter (where c.wk + 7 <= v_today) as w1,
                      count(*) filter (where c.wk + 14 <= v_today and exists (select 1 from act a where a.user_id = c.id and a.d between c.wk + 14 and c.wk + 20))
                        || '/' || count(*) filter (where c.wk + 14 <= v_today) as w2,
                      count(*) filter (where c.wk + 28 <= v_today and exists (select 1 from act a where a.user_id = c.id and a.d between c.wk + 28 and c.wk + 34))
                        || '/' || count(*) filter (where c.wk + 28 <= v_today) as w4
                 from cohort c group by c.wk) x)
  ) into v_out;
  return v_out;
end;
$$;
revoke all on function public.admin_analytics(integer) from public, anon;
grant execute on function public.admin_analytics(integer) to authenticated;

-- SQL の準備状況に 15回目を足す
create or replace function public.admin_setup_status()
returns table (part integer, label text, ok boolean)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  return query
  select v.part, v.label, v.ok from (values
    (1,  '記録とお店',                 to_regclass('public.drinks') is not null and to_regclass('public.shops') is not null),
    (2,  '評価の履歴・公開ティア表',   to_regclass('public.shop_reviews') is not null and to_regclass('public.profiles') is not null),
    (3,  '管理者メニュー',             to_regprocedure('public.admin_stats()') is not null),
    (4,  '健康・翌日の体調',           to_regclass('public.day_conditions') is not null),
    (5,  'ヘルスケアに送った量',       to_regclass('public.health_sent') is not null),
    (6,  '0.5杯',                      exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = 'drinks' and c.column_name = 'cups' and c.data_type = 'numeric')),
    (7,  '体の記録・退会',             to_regclass('public.body_logs') is not null and to_regprocedure('public.delete_my_account()') is not null),
    (8,  '行きたいお店・好み',         to_regclass('public.wish_shops') is not null and exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = 'shops' and c.column_name = 'score_fav')),
    (9,  'みんなの今日・勝った人',     to_regprocedure('public.community_stats()') is not null),
    (10, '勝利のひとこと',             to_regclass('public.win_comments') is not null),
    (11, '管理者メニューの強化',       to_regclass('public.announcements') is not null),
    (12, '登録者の一覧',               to_regprocedure('public.admin_users()') is not null),
    (13, '利用を止める・退会させる',   to_regclass('public.suspended_users') is not null),
    (14, '管理者の操作の記録',         to_regclass('public.admin_log') is not null),
    (15, '分析',                       to_regclass('public.app_events') is not null),
    (16, '勝った人に いいね',          to_regclass('public.win_likes') is not null),
    (17, 'スマホへの通知',             to_regclass('public.push_subs') is not null)
  ) as v(part, label, ok)
  order by v.part;
end;
$$;
revoke all on function public.admin_setup_status() from public, anon;
grant execute on function public.admin_setup_status() to authenticated;

-- =========================================================
-- 追加（16回目）：勝った人に いいね（❤️）
-- だれの WIN かは、名前を出している人以外には分からないまま押せる
-- ここから下も、何度実行してもエラーになりません
-- =========================================================

create table if not exists public.win_likes (
  win_user    uuid not null references auth.users(id) on delete cascade,
  day         date not null,
  liker       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (win_user, day, liker)
);
create index if not exists win_likes_liker_idx on public.win_likes (liker);
alter table public.win_likes enable row level security;
revoke all on public.win_likes from anon, authenticated;

-- 勝った人の一覧に、いいねの数・自分が押したか・押した人（名前を出している人だけ）を足す
-- win_key は WIN ごとの合言葉。だれの WIN かは分からない
drop function if exists public.recent_wins();
create function public.recent_wins()
returns table (day date, who text, is_me boolean, last_at timestamptz, comment text, comment_id uuid,
               win_key text, likes integer, liked boolean, likers text)
language plpgsql stable security definer set search_path = ''
as $$
#variable_conflict use_column
begin
  if auth.uid() is null or not public.mfa_ok() then raise exception 'not_allowed'; end if;
  return query
  select x.day,
         case when x.user_id = auth.uid() or coalesce(p.win_public, false) then nullif(trim(p.display_name), '') end,
         x.user_id = auth.uid(),
         x.last_at,
         wc.comment,
         wc.id,
         md5(x.user_id::text || ':' || x.day::text),
         (select count(*)::integer from public.win_likes l where l.win_user = x.user_id and l.day = x.day),
         exists (select 1 from public.win_likes l where l.win_user = x.user_id and l.day = x.day and l.liker = auth.uid()),
         (select string_agg(n, '、') from (
            select nullif(trim(lp.display_name), '') as n
              from public.win_likes l join public.profiles lp on lp.user_id = l.liker
             where l.win_user = x.user_id and l.day = x.day and coalesce(lp.win_public, false) and nullif(trim(lp.display_name), '') is not null
             order by l.created_at desc limit 3) q)
    from (
      select dr.user_id,
             ((dr.drunk_at at time zone 'Asia/Tokyo') - interval '5 hours')::date as day,
             sum(dr.volume_ml * dr.cups * dr.abv / 100.0 * 0.8) as g,
             max(dr.drunk_at) as last_at
        from public.drinks dr
       where dr.drunk_at >= now() - interval '8 days'
       group by 1, 2
    ) x
    left join public.profiles p on p.user_id = x.user_id
    left join public.win_comments wc on wc.user_id = x.user_id and wc.day = x.day
   where x.g >= 119.999
   order by x.last_at desc
   limit 50;
end;
$$;
revoke all on function public.recent_wins() from public, anon;
grant execute on function public.recent_wins() to authenticated;

-- いいねを押す・取り消す（自分の WIN には押せない）。押したあとの数を返す
create or replace function public.like_win(p_key text, p_on boolean default true)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare v_user uuid; v_day date; v_n integer;
begin
  if auth.uid() is null or not public.mfa_ok() then raise exception 'not_allowed'; end if;
  select x.user_id, x.day into v_user, v_day
    from (
      select dr.user_id, ((dr.drunk_at at time zone 'Asia/Tokyo') - interval '5 hours')::date as day,
             sum(dr.volume_ml * dr.cups * dr.abv / 100.0 * 0.8) as g
        from public.drinks dr
       where dr.drunk_at >= now() - interval '8 days'
       group by 1, 2
    ) x
   where x.g >= 119.999 and md5(x.user_id::text || ':' || x.day::text) = p_key
   limit 1;
  if v_user is null then raise exception 'win_not_found'; end if;
  if v_user = auth.uid() then raise exception 'own_win'; end if;
  if p_on then
    insert into public.win_likes (win_user, day, liker) values (v_user, v_day, auth.uid()) on conflict do nothing;
  else
    delete from public.win_likes where win_user = v_user and day = v_day and liker = auth.uid();
  end if;
  select count(*)::integer into v_n from public.win_likes where win_user = v_user and day = v_day;
  return v_n;
end;
$$;
revoke all on function public.like_win(text, boolean) from public, anon;
grant execute on function public.like_win(text, boolean) to authenticated;

-- =========================================================
-- 追加（17回目）：スマホへの通知
-- 端末ごとの通知の宛先を残し、❤️・勝った人・お知らせを届ける
-- 送るのは Supabase の Edge Function「notify」。宛先や鍵は、その関数からしか読めない
-- ここから下も、何度実行してもエラーになりません
-- =========================================================

-- 端末ごとの通知の宛先と、何を受け取るか
create table if not exists public.push_subs (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  endpoint    text not null unique check (char_length(endpoint) <= 1000),
  p256dh      text not null check (char_length(p256dh) <= 200),
  auth        text not null check (char_length(auth) <= 100),
  device      text check (char_length(device) <= 20),
  like_on     boolean not null default true,
  win_on      boolean not null default false,
  ann_on      boolean not null default true,
  created_at  timestamptz not null default now()
);
create index if not exists push_subs_user_idx on public.push_subs (user_id);
alter table public.push_subs enable row level security;
drop policy if exists "push_subs_own_read" on public.push_subs;
drop policy if exists "push_subs_mfa" on public.push_subs;
create policy "push_subs_own_read" on public.push_subs for select to authenticated using ((select auth.uid()) = user_id);
create policy "push_subs_mfa" on public.push_subs as restrictive for all to authenticated using (public.mfa_ok()) with check (public.mfa_ok());
revoke all on public.push_subs from anon, authenticated;
grant select on public.push_subs to authenticated;

-- 通知を送るための鍵（関数が最初に作って、ここに置く）
create table if not exists public.push_config (
  id           integer primary key default 1 check (id = 1),
  public_key   text not null,
  private_jwk  jsonb not null,
  created_at   timestamptz not null default now()
);
alter table public.push_config enable row level security;
revoke all on public.push_config from anon, authenticated;

-- 同じ通知を二度送らないための控え
create table if not exists public.push_sent (
  kind     text not null,
  ref      text not null,
  user_id  uuid,
  at       timestamptz not null default now(),
  primary key (kind, ref)
);
create index if not exists push_sent_at_idx on public.push_sent (at);
alter table public.push_sent enable row level security;
revoke all on public.push_sent from anon, authenticated;

-- この端末で通知を受け取る（同じ端末で別の人がログインしたら、その人に付け替える）
create or replace function public.push_subscribe(p_endpoint text, p_p256dh text, p_auth text, p_device text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null or not public.mfa_ok() then raise exception 'not_allowed'; end if;
  if p_endpoint !~ '^https://' then raise exception 'bad_endpoint'; end if;
  insert into public.push_subs (user_id, endpoint, p256dh, auth, device)
  values (auth.uid(), p_endpoint, p_p256dh, p_auth, left(p_device, 20))
  on conflict (endpoint) do update
    set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, device = excluded.device,
        like_on = case when public.push_subs.user_id = excluded.user_id then public.push_subs.like_on else true end,
        win_on  = case when public.push_subs.user_id = excluded.user_id then public.push_subs.win_on else false end,
        ann_on  = case when public.push_subs.user_id = excluded.user_id then public.push_subs.ann_on else true end;
end;
$$;
revoke all on function public.push_subscribe(text, text, text, text) from public, anon;
grant execute on function public.push_subscribe(text, text, text, text) to authenticated;

-- この端末の通知をやめる
create or replace function public.push_unsubscribe(p_endpoint text)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'not_allowed'; end if;
  delete from public.push_subs where endpoint = p_endpoint and user_id = auth.uid();
end;
$$;
revoke all on function public.push_unsubscribe(text) from public, anon;
grant execute on function public.push_unsubscribe(text) to authenticated;

-- 何を受け取るか（自分のすべての端末に同じ設定）
create or replace function public.push_set_prefs(p_like boolean, p_win boolean, p_ann boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null or not public.mfa_ok() then raise exception 'not_allowed'; end if;
  update public.push_subs set like_on = p_like, win_on = p_win, ann_on = p_ann where user_id = auth.uid();
end;
$$;
revoke all on function public.push_set_prefs(boolean, boolean, boolean) from public, anon;
grant execute on function public.push_set_prefs(boolean, boolean, boolean) to authenticated;

-- ここから下は Edge Function「notify」だけが使う（アプリからは呼べない）
create or replace function public.push_get_config()
returns json
language sql stable security definer set search_path = ''
as $$
  select json_build_object('public_key', c.public_key, 'private_jwk', c.private_jwk) from public.push_config c where c.id = 1;
$$;

create or replace function public.push_set_config(p_public text, p_private jsonb)
returns json
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.push_config (id, public_key, private_jwk) values (1, p_public, p_private) on conflict (id) do nothing;
  return public.push_get_config();
end;
$$;

-- 届かなくなった宛先を消す
create or replace function public.push_drop(p_endpoints text[])
returns void
language sql security definer set search_path = ''
as $$
  delete from public.push_subs where endpoint = any (p_endpoints);
$$;

-- 何を・だれに送るかを決める。確かめられないものや、もう送ったものは空で返す
create or replace function public.push_targets(p_kind text, p_actor uuid, p_ref text)
returns table (endpoint text, p256dh text, auth text, title text, body text, url text, tag text)
language plpgsql security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  v_owner uuid; v_day date; v_name text; v_title text; v_body text; v_n integer;
begin
  if p_actor is null or exists (select 1 from public.suspended_users s where s.user_id = p_actor) then return; end if;
  -- 名前を出している人だけ、名前を使う
  select nullif(trim(p.display_name), '') into v_name
    from public.profiles p where p.user_id = p_actor and coalesce(p.win_public, false);

  if p_kind = 'test' then
    -- 試しに送る：自分の端末だけ。10秒に1回まで
    if exists (select 1 from public.push_sent s where s.kind = 'test' and s.ref = p_actor::text and s.at > now() - interval '10 seconds') then return; end if;
    insert into public.push_sent (kind, ref, user_id) values ('test', p_actor::text, p_actor)
      on conflict (kind, ref) do update set at = now();
    return query select s.endpoint, s.p256dh, s.auth, 'Pintfit'::text, '通知が届きました'::text, './'::text, 'test'::text
      from public.push_subs s where s.user_id = p_actor;

  elsif p_kind = 'like' then
    -- ❤️：押した記録があるときだけ、WIN の本人に。同じ人からの同じ WIN には一度だけ
    select x.user_id, x.day into v_owner, v_day
      from (
        select dr.user_id, ((dr.drunk_at at time zone 'Asia/Tokyo') - interval '5 hours')::date as day,
               sum(dr.volume_ml * dr.cups * dr.abv / 100.0 * 0.8) as g
          from public.drinks dr
         where dr.drunk_at >= now() - interval '8 days'
         group by 1, 2
      ) x
     where x.g >= 119.999 and md5(x.user_id::text || ':' || x.day::text) = p_ref
     limit 1;
    if v_owner is null or v_owner = p_actor then return; end if;
    if not exists (select 1 from public.win_likes l where l.win_user = v_owner and l.day = v_day and l.liker = p_actor) then return; end if;
    insert into public.push_sent (kind, ref, user_id) values ('like', v_owner::text || ':' || v_day::text || ':' || p_actor::text, p_actor)
      on conflict (kind, ref) do nothing;
    get diagnostics v_n = row_count;
    if v_n = 0 then return; end if;
    return query select s.endpoint, s.p256dh, s.auth, 'Pintfit'::text,
        (case when v_name is not null then v_name || 'さんから ❤️ が届きました' else '自分の WIN に ❤️ が届きました' end)::text,
        './?open=win'::text, ('like-' || v_day::text)::text
      from public.push_subs s where s.user_id = v_owner and s.like_on;

  elsif p_kind = 'win' then
    -- 勝った人：その日の量が本当に 120g を超えていて、昨日か今日のときだけ。1人1日一度
    begin v_day := p_ref::date; exception when others then return; end;
    if v_day < ((now() at time zone 'Asia/Tokyo') - interval '5 hours')::date - 1 then return; end if;
    if coalesce((select sum(dr.volume_ml * dr.cups * dr.abv / 100.0 * 0.8) from public.drinks dr
                  where dr.user_id = p_actor and ((dr.drunk_at at time zone 'Asia/Tokyo') - interval '5 hours')::date = v_day), 0) < 119.999 then return; end if;
    insert into public.push_sent (kind, ref, user_id) values ('win', p_actor::text || ':' || v_day::text, p_actor)
      on conflict (kind, ref) do nothing;
    get diagnostics v_n = row_count;
    if v_n = 0 then return; end if;
    return query select s.endpoint, s.p256dh, s.auth, 'Pintfit'::text,
        (case when v_name is not null then v_name || 'さんが自分との戦いに勝利' else '自分との戦いに勝った人がいます' end)::text,
        './?open=win'::text, 'win'::text
      from public.push_subs s
     where s.win_on and s.user_id <> p_actor
       and not exists (select 1 from public.suspended_users su where su.user_id = s.user_id);

  elsif p_kind = 'ann' then
    -- お知らせ：管理者が出したものを、一度だけ
    if not exists (select 1 from public.admins a where a.user_id = p_actor) then return; end if;
    select a.title, a.body into v_title, v_body from public.announcements a where a.id::text = p_ref and a.created_at > now() - interval '1 day';
    if v_title is null then return; end if;
    insert into public.push_sent (kind, ref, user_id) values ('ann', p_ref, p_actor) on conflict (kind, ref) do nothing;
    get diagnostics v_n = row_count;
    if v_n = 0 then return; end if;
    return query select s.endpoint, s.p256dh, s.auth, v_title, left(v_body, 120), './?open=news'::text, ('ann-' || p_ref)::text
      from public.push_subs s
     where s.ann_on and not exists (select 1 from public.suspended_users su where su.user_id = s.user_id);
  end if;
  -- 古い控えは消す
  delete from public.push_sent ps where ps.at < now() - interval '30 days';
end;
$$;

revoke all on function public.push_get_config() from public, anon, authenticated;
revoke all on function public.push_set_config(text, jsonb) from public, anon, authenticated;
revoke all on function public.push_drop(text[]) from public, anon, authenticated;
revoke all on function public.push_targets(text, uuid, text) from public, anon, authenticated;
grant execute on function public.push_get_config() to service_role;
grant execute on function public.push_set_config(text, jsonb) to service_role;
grant execute on function public.push_drop(text[]) to service_role;
grant execute on function public.push_targets(text, uuid, text) to service_role;

-- SQL の準備状況に 17回目を足す
create or replace function public.admin_setup_status()
returns table (part integer, label text, ok boolean)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  return query
  select v.part, v.label, v.ok from (values
    (1,  '記録とお店',                 to_regclass('public.drinks') is not null and to_regclass('public.shops') is not null),
    (2,  '評価の履歴・公開ティア表',   to_regclass('public.shop_reviews') is not null and to_regclass('public.profiles') is not null),
    (3,  '管理者メニュー',             to_regprocedure('public.admin_stats()') is not null),
    (4,  '健康・翌日の体調',           to_regclass('public.day_conditions') is not null),
    (5,  'ヘルスケアに送った量',       to_regclass('public.health_sent') is not null),
    (6,  '0.5杯',                      exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = 'drinks' and c.column_name = 'cups' and c.data_type = 'numeric')),
    (7,  '体の記録・退会',             to_regclass('public.body_logs') is not null and to_regprocedure('public.delete_my_account()') is not null),
    (8,  '行きたいお店・好み',         to_regclass('public.wish_shops') is not null and exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = 'shops' and c.column_name = 'score_fav')),
    (9,  'みんなの今日・勝った人',     to_regprocedure('public.community_stats()') is not null),
    (10, '勝利のひとこと',             to_regclass('public.win_comments') is not null),
    (11, '管理者メニューの強化',       to_regclass('public.announcements') is not null),
    (12, '登録者の一覧',               to_regprocedure('public.admin_users()') is not null),
    (13, '利用を止める・退会させる',   to_regclass('public.suspended_users') is not null),
    (14, '管理者の操作の記録',         to_regclass('public.admin_log') is not null),
    (15, '分析',                       to_regclass('public.app_events') is not null),
    (16, '勝った人に いいね',          to_regclass('public.win_likes') is not null),
    (17, 'スマホへの通知',             to_regclass('public.push_subs') is not null)
  ) as v(part, label, ok)
  order by v.part;
end;
$$;
revoke all on function public.admin_setup_status() from public, anon;
grant execute on function public.admin_setup_status() to authenticated;

-- =========================================================
-- 追加（18回目）：決まった時間の通知
-- 翌朝の体調・夜に記録がない日・月のはじめのふりかえり
-- 10分ごとに Supabase の中から Edge Function「notify」を呼び、届ける時間になった人に送る
-- ここから下も、何度実行してもエラーになりません
-- =========================================================

alter table public.push_subs add column if not exists morning_on boolean not null default true;
alter table public.push_subs add column if not exists morning_at time not null default '09:00';
alter table public.push_subs add column if not exists night_on   boolean not null default false;
alter table public.push_subs add column if not exists night_at   time not null default '23:00';
alter table public.push_subs add column if not exists month_on   boolean not null default true;
alter table public.push_config add column if not exists cron_secret text;
alter table public.push_config add column if not exists fn_url text;

-- この端末で通知を受け取る（ほかの端末の設定があれば、それを引き継ぐ）
create or replace function public.push_subscribe(p_endpoint text, p_p256dh text, p_auth text, p_device text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare r public.push_subs%rowtype;
begin
  if auth.uid() is null or not public.mfa_ok() then raise exception 'not_allowed'; end if;
  if p_endpoint !~ '^https://' then raise exception 'bad_endpoint'; end if;
  select * into r from public.push_subs s where s.user_id = auth.uid() and s.endpoint <> p_endpoint order by s.created_at limit 1;
  insert into public.push_subs (user_id, endpoint, p256dh, auth, device, like_on, win_on, ann_on, morning_on, morning_at, night_on, night_at, month_on)
  values (auth.uid(), p_endpoint, p_p256dh, p_auth, left(p_device, 20),
          coalesce(r.like_on, true), coalesce(r.win_on, false), coalesce(r.ann_on, true),
          coalesce(r.morning_on, true), coalesce(r.morning_at, '09:00'), coalesce(r.night_on, false), coalesce(r.night_at, '23:00'), coalesce(r.month_on, true))
  on conflict (endpoint) do update
    set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, device = excluded.device,
        like_on    = case when public.push_subs.user_id = excluded.user_id then public.push_subs.like_on    else excluded.like_on end,
        win_on     = case when public.push_subs.user_id = excluded.user_id then public.push_subs.win_on     else excluded.win_on end,
        ann_on     = case when public.push_subs.user_id = excluded.user_id then public.push_subs.ann_on     else excluded.ann_on end,
        morning_on = case when public.push_subs.user_id = excluded.user_id then public.push_subs.morning_on else excluded.morning_on end,
        morning_at = case when public.push_subs.user_id = excluded.user_id then public.push_subs.morning_at else excluded.morning_at end,
        night_on   = case when public.push_subs.user_id = excluded.user_id then public.push_subs.night_on   else excluded.night_on end,
        night_at   = case when public.push_subs.user_id = excluded.user_id then public.push_subs.night_at   else excluded.night_at end,
        month_on   = case when public.push_subs.user_id = excluded.user_id then public.push_subs.month_on   else excluded.month_on end;
end;
$$;
revoke all on function public.push_subscribe(text, text, text, text) from public, anon;
grant execute on function public.push_subscribe(text, text, text, text) to authenticated;

-- 決まった時間の通知の設定（自分のすべての端末に同じ設定）
create or replace function public.push_set_schedule(p_morning boolean, p_morning_at time, p_night boolean, p_night_at time, p_month boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null or not public.mfa_ok() then raise exception 'not_allowed'; end if;
  update public.push_subs
     set morning_on = p_morning, morning_at = coalesce(p_morning_at, morning_at),
         night_on = p_night, night_at = coalesce(p_night_at, night_at), month_on = p_month
   where user_id = auth.uid();
end;
$$;
revoke all on function public.push_set_schedule(boolean, time, boolean, time, boolean) from public, anon;
grant execute on function public.push_set_schedule(boolean, time, boolean, time, boolean) to authenticated;

-- 関数が使う設定に、呼び出しの合言葉と関数の場所を足す
create or replace function public.push_get_config()
returns json
language sql stable security definer set search_path = ''
as $$
  select json_build_object('public_key', c.public_key, 'private_jwk', c.private_jwk, 'cron_secret', c.cron_secret, 'fn_url', c.fn_url)
    from public.push_config c where c.id = 1;
$$;
revoke all on function public.push_get_config() from public, anon, authenticated;
grant execute on function public.push_get_config() to service_role;

create or replace function public.push_set_cron(p_url text, p_secret text)
returns json
language plpgsql security definer set search_path = ''
as $$
begin
  update public.push_config set cron_secret = coalesce(cron_secret, p_secret), fn_url = p_url where id = 1;
  return public.push_get_config();
end;
$$;
revoke all on function public.push_set_cron(text, text) from public, anon, authenticated;
grant execute on function public.push_set_cron(text, text) to service_role;

-- 今、届ける時間になった通知（選んだ時刻から3時間のうちに一度だけ。日本時間、1日は朝5時で区切る）
create or replace function public.push_due(p_now timestamptz default now())
returns table (endpoint text, p256dh text, auth text, title text, body text, url text, tag text)
language plpgsql security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  v_local timestamp := p_now at time zone 'Asia/Tokyo';
  v_dday  date;
  v_min   integer;
begin
  v_dday := (v_local - interval '5 hours')::date;
  v_min := floor(extract(epoch from (v_local - (v_dday + time '05:00'))) / 60);
  delete from public.push_sent ps where ps.at < p_now - interval '30 days';
  return query
  with prefs as (
    select distinct on (s.user_id) s.user_id, s.morning_on, s.night_on, s.month_on,
           ((extract(epoch from (s.morning_at - time '05:00')) / 60)::integer + 1440) % 1440 as m_off,
           ((extract(epoch from (s.night_at - time '05:00')) / 60)::integer + 1440) % 1440 as n_off
      from public.push_subs s
     where not exists (select 1 from public.suspended_users su where su.user_id = s.user_id)
     order by s.user_id, s.created_at
  ),
  day_g as (
    select dr.user_id, ((dr.drunk_at at time zone 'Asia/Tokyo') - interval '5 hours')::date as day,
           sum(dr.volume_ml * dr.cups * dr.abv / 100.0 * 0.8) as g
      from public.drinks dr
     where dr.drunk_at >= p_now - interval '40 days' and dr.user_id in (select p.user_id from prefs p)
     group by 1, 2
  ),
  cand as (
    select p.user_id, 'morning'::text as kind, (v_dday - 1)::text as ref_day,
           ('今朝の体調はどうですか。昨日は純アルコール ' || round(g.g)::text || 'g でした')::text as msg,
           ('./?open=cond&day=' || (v_dday - 1)::text)::text as link
      from prefs p join day_g g on g.user_id = p.user_id and g.day = v_dday - 1 and g.g > 0
     where p.morning_on and v_min >= p.m_off and v_min < p.m_off + 180
       and not exists (select 1 from public.day_conditions c where c.user_id = p.user_id and c.day = v_dday - 1)
    union all
    select p.user_id, 'night', v_dday::text,
           '今日はまだ記録がありません。飲んでいなければ、このまま休肝日です', './?open=night'
      from prefs p
     where p.night_on and v_min >= p.n_off and v_min < p.n_off + 180
       and not exists (select 1 from day_g g where g.user_id = p.user_id and g.day = v_dday)
    union all
    select p.user_id, 'month', to_char(v_dday - 1, 'YYYY-MM'),
           extract(month from v_dday - 1)::integer || '月のふりかえりができました', './?open=review&m=' || to_char(v_dday - 1, 'YYYY-MM')
      from prefs p
     where p.month_on and extract(day from v_dday) = 1 and v_min >= p.m_off and v_min < p.m_off + 180
       and exists (select 1 from day_g g where g.user_id = p.user_id and g.day >= date_trunc('month', v_dday - 1)::date and g.day < v_dday)
  ),
  ins as (
    insert into public.push_sent (kind, ref, user_id)
    select c.kind, c.user_id::text || ':' || c.ref_day, c.user_id from cand c
    on conflict (kind, ref) do nothing
    returning push_sent.kind, push_sent.user_id
  )
  select s.endpoint, s.p256dh, s.auth, 'Pintfit'::text, c.msg, c.link, (c.kind || '-' || c.ref_day)::text
    from ins i
    join cand c on c.kind = i.kind and c.user_id = i.user_id
    join public.push_subs s on s.user_id = i.user_id;
end;
$$;
revoke all on function public.push_due(timestamptz) from public, anon, authenticated;
grant execute on function public.push_due(timestamptz) to service_role;

-- 10分ごとに関数を呼ぶ（関数の場所と合言葉は、関数が最初に呼ばれたときに入る）
create or replace function public.push_cron_tick()
returns void
language plpgsql security definer set search_path = ''
as $$
declare v_url text; v_secret text;
begin
  select c.fn_url, c.cron_secret into v_url, v_secret from public.push_config c where c.id = 1;
  if v_url is null or v_secret is null then return; end if;
  perform net.http_post(
    url := v_url,
    body := '{"type":"cron"}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-pintfit-cron', v_secret),
    timeout_milliseconds := 30000
  );
end;
$$;
revoke all on function public.push_cron_tick() from public, anon, authenticated;

do $$
begin
  begin
    create extension if not exists pg_net with schema extensions;
  exception when others then raise notice 'pg_net を有効にできませんでした: %', sqlerrm;
  end;
  begin
    create extension if not exists pg_cron;
  exception when others then raise notice 'pg_cron を有効にできませんでした: %', sqlerrm;
  end;
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('pintfit-push', '*/10 * * * *', 'select public.push_cron_tick()');
  end if;
end;
$$;

-- SQL の準備状況に 18回目を足す
create or replace function public.admin_setup_status()
returns table (part integer, label text, ok boolean)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  return query
  select v.part, v.label, v.ok from (values
    (1,  '記録とお店',                 to_regclass('public.drinks') is not null and to_regclass('public.shops') is not null),
    (2,  '評価の履歴・公開ティア表',   to_regclass('public.shop_reviews') is not null and to_regclass('public.profiles') is not null),
    (3,  '管理者メニュー',             to_regprocedure('public.admin_stats()') is not null),
    (4,  '健康・翌日の体調',           to_regclass('public.day_conditions') is not null),
    (5,  'ヘルスケアに送った量',       to_regclass('public.health_sent') is not null),
    (6,  '0.5杯',                      exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = 'drinks' and c.column_name = 'cups' and c.data_type = 'numeric')),
    (7,  '体の記録・退会',             to_regclass('public.body_logs') is not null and to_regprocedure('public.delete_my_account()') is not null),
    (8,  '行きたいお店・好み',         to_regclass('public.wish_shops') is not null and exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = 'shops' and c.column_name = 'score_fav')),
    (9,  'みんなの今日・勝った人',     to_regprocedure('public.community_stats()') is not null),
    (10, '勝利のひとこと',             to_regclass('public.win_comments') is not null),
    (11, '管理者メニューの強化',       to_regclass('public.announcements') is not null),
    (12, '登録者の一覧',               to_regprocedure('public.admin_users()') is not null),
    (13, '利用を止める・退会させる',   to_regclass('public.suspended_users') is not null),
    (14, '管理者の操作の記録',         to_regclass('public.admin_log') is not null),
    (15, '分析',                       to_regclass('public.app_events') is not null),
    (16, '勝った人に いいね',          to_regclass('public.win_likes') is not null),
    (17, 'スマホへの通知',             to_regclass('public.push_subs') is not null),
    (18, '決まった時間の通知',         exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = 'push_subs' and c.column_name = 'morning_on')
                                        and exists (select 1 from pg_extension e where e.extname = 'pg_cron'))
  ) as v(part, label, ok)
  order by v.part;
end;
$$;
revoke all on function public.admin_setup_status() from public, anon;
grant execute on function public.admin_setup_status() to authenticated;

-- =========================================================
-- 追加（19回目）：みんなの今日を、前の週もさかのぼって見る
-- 人数と平均だけ（3人に満たない日は平均を出さない）。さかのぼれるのは1年まで
-- ここから下も、何度実行してもエラーになりません
-- =========================================================

create or replace function public.community_week(p_end date default null)
returns json
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_today date := ((now() at time zone 'Asia/Tokyo') - interval '5 hours')::date;
  v_end   date;
  v_start date;
  v_res   json;
begin
  if auth.uid() is null or not public.mfa_ok() then raise exception 'not_allowed'; end if;
  v_end := least(coalesce(p_end, v_today), v_today);
  if v_end < v_today - 371 then v_end := v_today - 371; end if;
  v_start := v_end - 6;
  with d as (
    select dr.user_id,
           ((dr.drunk_at at time zone 'Asia/Tokyo') - interval '5 hours')::date as day,
           sum(dr.volume_ml * dr.cups * dr.abv / 100.0 * 0.8) as g
      from public.drinks dr
     where dr.drunk_at >= ((v_start + time '05:00') at time zone 'Asia/Tokyo')
       and dr.drunk_at <  (((v_end + 1) + time '05:00') at time zone 'Asia/Tokyo')
     group by 1, 2
  ), w as (
    select d.user_id, sum(d.g) as g from d group by 1 having sum(d.g) > 0
  ), days as (
    select s.day::date as day,
           count(d.user_id) filter (where d.g > 0) as users,
           count(d.user_id) filter (where d.g >= 119.999) as wins,
           case when count(d.user_id) filter (where d.g > 0) >= 3 then round(avg(d.g) filter (where d.g > 0)) end as avg_g
      from generate_series(v_start, v_end, interval '1 day') as s(day)
      left join d on d.day = s.day::date
     group by s.day
  )
  select json_build_object(
    'today', v_today,
    'start', v_start,
    'end', v_end,
    'days', (select coalesce(json_agg(json_build_object('day', days.day, 'users', days.users, 'wins', days.wins, 'avg_g', days.avg_g) order by days.day), '[]'::json) from days),
    'week_users', (select count(*) from w),
    'week_avg_g', (select case when count(*) >= 3 then round(avg(w.g)) end from w),
    'my_week_g', (select coalesce(round(sum(w.g)), 0) from w where w.user_id = auth.uid())
  ) into v_res;
  return v_res;
end;
$$;
revoke all on function public.community_week(date) from public, anon;
grant execute on function public.community_week(date) to authenticated;

-- SQL の準備状況に 19回目を足す
create or replace function public.admin_setup_status()
returns table (part integer, label text, ok boolean)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  return query
  select v.part, v.label, v.ok from (values
    (1,  '記録とお店',                 to_regclass('public.drinks') is not null and to_regclass('public.shops') is not null),
    (2,  '評価の履歴・公開ティア表',   to_regclass('public.shop_reviews') is not null and to_regclass('public.profiles') is not null),
    (3,  '管理者メニュー',             to_regprocedure('public.admin_stats()') is not null),
    (4,  '健康・翌日の体調',           to_regclass('public.day_conditions') is not null),
    (5,  'ヘルスケアに送った量',       to_regclass('public.health_sent') is not null),
    (6,  '0.5杯',                      exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = 'drinks' and c.column_name = 'cups' and c.data_type = 'numeric')),
    (7,  '体の記録・退会',             to_regclass('public.body_logs') is not null and to_regprocedure('public.delete_my_account()') is not null),
    (8,  '行きたいお店・好み',         to_regclass('public.wish_shops') is not null and exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = 'shops' and c.column_name = 'score_fav')),
    (9,  'みんなの今日・勝った人',     to_regprocedure('public.community_stats()') is not null),
    (10, '勝利のひとこと',             to_regclass('public.win_comments') is not null),
    (11, '管理者メニューの強化',       to_regclass('public.announcements') is not null),
    (12, '登録者の一覧',               to_regprocedure('public.admin_users()') is not null),
    (13, '利用を止める・退会させる',   to_regclass('public.suspended_users') is not null),
    (14, '管理者の操作の記録',         to_regclass('public.admin_log') is not null),
    (15, '分析',                       to_regclass('public.app_events') is not null),
    (16, '勝った人に いいね',          to_regclass('public.win_likes') is not null),
    (17, 'スマホへの通知',             to_regclass('public.push_subs') is not null),
    (18, '決まった時間の通知',         exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = 'push_subs' and c.column_name = 'morning_on')
                                        and exists (select 1 from pg_extension e where e.extname = 'pg_cron')),
    (19, 'みんなの今日をさかのぼる',   to_regprocedure('public.community_week(date)') is not null)
  ) as v(part, label, ok)
  order by v.part;
end;
$$;
revoke all on function public.admin_setup_status() from public, anon;
grant execute on function public.admin_setup_status() to authenticated;

-- =========================================================
-- 追加（20回目）：飲んでいる間の水のリマインド
-- その日に飲みはじめてから決まった分ごとに届く。最後の記録から2時間たつと止まる
-- ここから下も、何度実行してもエラーになりません
-- =========================================================

alter table public.push_subs add column if not exists water_on  boolean not null default true;
alter table public.push_subs add column if not exists water_min integer not null default 60;
do $$ begin
  alter table public.push_subs add constraint push_subs_water_min_chk check (water_min in (30, 45, 60, 90));
exception when duplicate_object then null; end $$;

create or replace function public.push_subscribe(p_endpoint text, p_p256dh text, p_auth text, p_device text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare r public.push_subs%rowtype;
begin
  if auth.uid() is null or not public.mfa_ok() then raise exception 'not_allowed'; end if;
  if p_endpoint !~ '^https://' then raise exception 'bad_endpoint'; end if;
  select * into r from public.push_subs s where s.user_id = auth.uid() and s.endpoint <> p_endpoint order by s.created_at limit 1;
  insert into public.push_subs (user_id, endpoint, p256dh, auth, device, like_on, win_on, ann_on, morning_on, morning_at, night_on, night_at, month_on, water_on, water_min)
  values (auth.uid(), p_endpoint, p_p256dh, p_auth, left(p_device, 20),
          coalesce(r.like_on, true), coalesce(r.win_on, false), coalesce(r.ann_on, true),
          coalesce(r.morning_on, true), coalesce(r.morning_at, '09:00'), coalesce(r.night_on, false), coalesce(r.night_at, '23:00'), coalesce(r.month_on, true), coalesce(r.water_on, true), coalesce(r.water_min, 60))
  on conflict (endpoint) do update
    set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, device = excluded.device,
        like_on    = case when public.push_subs.user_id = excluded.user_id then public.push_subs.like_on    else excluded.like_on end,
        win_on     = case when public.push_subs.user_id = excluded.user_id then public.push_subs.win_on     else excluded.win_on end,
        ann_on     = case when public.push_subs.user_id = excluded.user_id then public.push_subs.ann_on     else excluded.ann_on end,
        morning_on = case when public.push_subs.user_id = excluded.user_id then public.push_subs.morning_on else excluded.morning_on end,
        morning_at = case when public.push_subs.user_id = excluded.user_id then public.push_subs.morning_at else excluded.morning_at end,
        night_on   = case when public.push_subs.user_id = excluded.user_id then public.push_subs.night_on   else excluded.night_on end,
        night_at   = case when public.push_subs.user_id = excluded.user_id then public.push_subs.night_at   else excluded.night_at end,
        month_on   = case when public.push_subs.user_id = excluded.user_id then public.push_subs.month_on   else excluded.month_on end,
        water_on   = case when public.push_subs.user_id = excluded.user_id then public.push_subs.water_on   else excluded.water_on end,
        water_min  = case when public.push_subs.user_id = excluded.user_id then public.push_subs.water_min  else excluded.water_min end;
end;
$$;
revoke all on function public.push_subscribe(text, text, text, text) from public, anon;
grant execute on function public.push_subscribe(text, text, text, text) to authenticated;

create or replace function public.push_set_water(p_on boolean, p_min integer)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null or not public.mfa_ok() then raise exception 'not_allowed'; end if;
  if p_min not in (30, 45, 60, 90) then raise exception 'bad_value'; end if;
  update public.push_subs s set water_on = p_on, water_min = p_min where s.user_id = auth.uid();
end;
$$;
revoke all on function public.push_set_water(boolean, integer) from public, anon;
grant execute on function public.push_set_water(boolean, integer) to authenticated;

create or replace function public.push_due(p_now timestamptz default now())
returns table (endpoint text, p256dh text, auth text, title text, body text, url text, tag text)
language plpgsql security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  v_local timestamp := p_now at time zone 'Asia/Tokyo';
  v_dday  date;
  v_min   integer;
begin
  v_dday := (v_local - interval '5 hours')::date;
  v_min := floor(extract(epoch from (v_local - (v_dday + time '05:00'))) / 60);
  delete from public.push_sent ps where ps.at < p_now - interval '30 days';
  return query
  with prefs as (
    select distinct on (s.user_id) s.user_id, s.morning_on, s.night_on, s.month_on, s.water_on, s.water_min,
           ((extract(epoch from (s.morning_at - time '05:00')) / 60)::integer + 1440) % 1440 as m_off,
           ((extract(epoch from (s.night_at - time '05:00')) / 60)::integer + 1440) % 1440 as n_off
      from public.push_subs s
     where not exists (select 1 from public.suspended_users su where su.user_id = s.user_id)
     order by s.user_id, s.created_at
  ),
  day_g as (
    select dr.user_id, ((dr.drunk_at at time zone 'Asia/Tokyo') - interval '5 hours')::date as day,
           sum(dr.volume_ml * dr.cups * dr.abv / 100.0 * 0.8) as g
      from public.drinks dr
     where dr.drunk_at >= p_now - interval '40 days' and dr.user_id in (select p.user_id from prefs p)
     group by 1, 2
  ),
  sess as (
    select dr.user_id, min(dr.drunk_at) as first_at, max(dr.drunk_at) as last_at,
           sum(dr.volume_ml * dr.cups * dr.abv / 100.0 * 0.8) as g
      from public.drinks dr
     where dr.drunk_at >= ((v_dday + time '05:00') at time zone 'Asia/Tokyo') and dr.drunk_at <= p_now
       and dr.abv > 0 and dr.user_id in (select p.user_id from prefs p where p.water_on)
     group by 1
  ),
  cand as (
    select p.user_id, 'morning'::text as kind, (v_dday - 1)::text as ref_day,
           ('今朝の体調はどうですか。昨日は純アルコール ' || round(g.g)::text || 'g でした')::text as msg,
           ('./?open=cond&day=' || (v_dday - 1)::text)::text as link
      from prefs p join day_g g on g.user_id = p.user_id and g.day = v_dday - 1 and g.g > 0
     where p.morning_on and v_min >= p.m_off and v_min < p.m_off + 180
       and not exists (select 1 from public.day_conditions c where c.user_id = p.user_id and c.day = v_dday - 1)
    union all
    select p.user_id, 'night', v_dday::text,
           '今日はまだ記録がありません。飲んでいなければ、このまま休肝日です', './?open=night'
      from prefs p
     where p.night_on and v_min >= p.n_off and v_min < p.n_off + 180
       and not exists (select 1 from day_g g where g.user_id = p.user_id and g.day = v_dday)
    union all
    select p.user_id, 'month', to_char(v_dday - 1, 'YYYY-MM'),
           extract(month from v_dday - 1)::integer || '月のふりかえりができました', './?open=review&m=' || to_char(v_dday - 1, 'YYYY-MM')
      from prefs p
     where p.month_on and extract(day from v_dday) = 1 and v_min >= p.m_off and v_min < p.m_off + 180
       and exists (select 1 from day_g g where g.user_id = p.user_id and g.day >= date_trunc('month', v_dday - 1)::date and g.day < v_dday)
    union all
    select p.user_id, 'water', v_dday::text || ':' || floor(extract(epoch from (p_now - x.first_at)) / 60 / p.water_min)::integer::text,
           ('水を一杯どうぞ。今日はここまで純アルコール ' || round(x.g)::text || 'g')::text, './'
      from prefs p join sess x on x.user_id = p.user_id
     where p.water_on and x.last_at >= p_now - interval '2 hours'
       and extract(epoch from (p_now - x.first_at)) / 60 >= p.water_min
  ),
  ins as (
    insert into public.push_sent (kind, ref, user_id)
    select c.kind, c.user_id::text || ':' || c.ref_day, c.user_id from cand c
    on conflict (kind, ref) do nothing
    returning push_sent.kind, push_sent.user_id
  )
  select s.endpoint, s.p256dh, s.auth, 'Pintfit'::text, c.msg, c.link, (c.kind || '-' || c.ref_day)::text
    from ins i
    join cand c on c.kind = i.kind and c.user_id = i.user_id
    join public.push_subs s on s.user_id = i.user_id;
end;
$$;
revoke all on function public.push_due(timestamptz) from public, anon, authenticated;
grant execute on function public.push_due(timestamptz) to service_role;

-- SQL の準備状況に 20回目を足す
create or replace function public.admin_setup_status()
returns table (part integer, label text, ok boolean)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  return query
  select v.part, v.label, v.ok from (values
    (1,  '記録とお店',                 to_regclass('public.drinks') is not null and to_regclass('public.shops') is not null),
    (2,  '評価の履歴・公開ティア表',   to_regclass('public.shop_reviews') is not null and to_regclass('public.profiles') is not null),
    (3,  '管理者メニュー',             to_regprocedure('public.admin_stats()') is not null),
    (4,  '健康・翌日の体調',           to_regclass('public.day_conditions') is not null),
    (5,  'ヘルスケアに送った量',       to_regclass('public.health_sent') is not null),
    (6,  '0.5杯',                      exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = 'drinks' and c.column_name = 'cups' and c.data_type = 'numeric')),
    (7,  '体の記録・退会',             to_regclass('public.body_logs') is not null and to_regprocedure('public.delete_my_account()') is not null),
    (8,  '行きたいお店・好み',         to_regclass('public.wish_shops') is not null and exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = 'shops' and c.column_name = 'score_fav')),
    (9,  'みんなの今日・勝った人',     to_regprocedure('public.community_stats()') is not null),
    (10, '勝利のひとこと',             to_regclass('public.win_comments') is not null),
    (11, '管理者メニューの強化',       to_regclass('public.announcements') is not null),
    (12, '登録者の一覧',               to_regprocedure('public.admin_users()') is not null),
    (13, '利用を止める・退会させる',   to_regclass('public.suspended_users') is not null),
    (14, '管理者の操作の記録',         to_regclass('public.admin_log') is not null),
    (15, '分析',                       to_regclass('public.app_events') is not null),
    (16, '勝った人に いいね',          to_regclass('public.win_likes') is not null),
    (17, 'スマホへの通知',             to_regclass('public.push_subs') is not null),
    (18, '決まった時間の通知',         exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = 'push_subs' and c.column_name = 'morning_on')
                                        and exists (select 1 from pg_extension e where e.extname = 'pg_cron')),
    (19, 'みんなの今日をさかのぼる',   to_regprocedure('public.community_week(date)') is not null),
    (20, '水のリマインド',             exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = 'push_subs' and c.column_name = 'water_on'))
  ) as v(part, label, ok)
  order by v.part;
end;
$$;
revoke all on function public.admin_setup_status() from public, anon;
grant execute on function public.admin_setup_status() to authenticated;

-- =========================================================
-- 追加（21回目）：通知の1行目を、アプリ名ではなく中身の見出しにする
-- （iPhone は2行目に「from Pintfit」と出すため、1行目の「Pintfit」が重なっていた）
-- ここから下も、何度実行してもエラーになりません
-- =========================================================

create or replace function public.push_targets(p_kind text, p_actor uuid, p_ref text)
returns table (endpoint text, p256dh text, auth text, title text, body text, url text, tag text)
language plpgsql security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  v_owner uuid; v_day date; v_name text; v_title text; v_body text; v_n integer;
begin
  if p_actor is null or exists (select 1 from public.suspended_users s where s.user_id = p_actor) then return; end if;
  -- 名前を出している人だけ、名前を使う
  select nullif(trim(p.display_name), '') into v_name
    from public.profiles p where p.user_id = p_actor and coalesce(p.win_public, false);

  if p_kind = 'test' then
    -- 試しに送る：自分の端末だけ。10秒に1回まで
    if exists (select 1 from public.push_sent s where s.kind = 'test' and s.ref = p_actor::text and s.at > now() - interval '10 seconds') then return; end if;
    insert into public.push_sent (kind, ref, user_id) values ('test', p_actor::text, p_actor)
      on conflict (kind, ref) do update set at = now();
    return query select s.endpoint, s.p256dh, s.auth, '試しの通知'::text, 'この端末に通知が届いています'::text, './'::text, 'test'::text
      from public.push_subs s where s.user_id = p_actor;

  elsif p_kind = 'like' then
    -- ❤️：押した記録があるときだけ、WIN の本人に。同じ人からの同じ WIN には一度だけ
    select x.user_id, x.day into v_owner, v_day
      from (
        select dr.user_id, ((dr.drunk_at at time zone 'Asia/Tokyo') - interval '5 hours')::date as day,
               sum(dr.volume_ml * dr.cups * dr.abv / 100.0 * 0.8) as g
          from public.drinks dr
         where dr.drunk_at >= now() - interval '8 days'
         group by 1, 2
      ) x
     where x.g >= 119.999 and md5(x.user_id::text || ':' || x.day::text) = p_ref
     limit 1;
    if v_owner is null or v_owner = p_actor then return; end if;
    if not exists (select 1 from public.win_likes l where l.win_user = v_owner and l.day = v_day and l.liker = p_actor) then return; end if;
    insert into public.push_sent (kind, ref, user_id) values ('like', v_owner::text || ':' || v_day::text || ':' || p_actor::text, p_actor)
      on conflict (kind, ref) do nothing;
    get diagnostics v_n = row_count;
    if v_n = 0 then return; end if;
    return query select s.endpoint, s.p256dh, s.auth, '自分の WIN に ❤️'::text,
        (case when v_name is not null then v_name || 'さんから届きました' else 'だれかから届きました' end)::text,
        './?open=win'::text, ('like-' || v_day::text)::text
      from public.push_subs s where s.user_id = v_owner and s.like_on;

  elsif p_kind = 'win' then
    -- 勝った人：その日の量が本当に 120g を超えていて、昨日か今日のときだけ。1人1日一度
    begin v_day := p_ref::date; exception when others then return; end;
    if v_day < ((now() at time zone 'Asia/Tokyo') - interval '5 hours')::date - 1 then return; end if;
    if coalesce((select sum(dr.volume_ml * dr.cups * dr.abv / 100.0 * 0.8) from public.drinks dr
                  where dr.user_id = p_actor and ((dr.drunk_at at time zone 'Asia/Tokyo') - interval '5 hours')::date = v_day), 0) < 119.999 then return; end if;
    insert into public.push_sent (kind, ref, user_id) values ('win', p_actor::text || ':' || v_day::text, p_actor)
      on conflict (kind, ref) do nothing;
    get diagnostics v_n = row_count;
    if v_n = 0 then return; end if;
    return query select s.endpoint, s.p256dh, s.auth, '勝った人がいます'::text,
        (case when v_name is not null then v_name || 'さんが自分との戦いに勝利' else 'だれかが自分との戦いに勝ちました' end)::text,
        './?open=win'::text, 'win'::text
      from public.push_subs s
     where s.win_on and s.user_id <> p_actor
       and not exists (select 1 from public.suspended_users su where su.user_id = s.user_id);

  elsif p_kind = 'ann' then
    -- お知らせ：管理者が出したものを、一度だけ
    if not exists (select 1 from public.admins a where a.user_id = p_actor) then return; end if;
    select a.title, a.body into v_title, v_body from public.announcements a where a.id::text = p_ref and a.created_at > now() - interval '1 day';
    if v_title is null then return; end if;
    insert into public.push_sent (kind, ref, user_id) values ('ann', p_ref, p_actor) on conflict (kind, ref) do nothing;
    get diagnostics v_n = row_count;
    if v_n = 0 then return; end if;
    return query select s.endpoint, s.p256dh, s.auth, v_title, left(v_body, 120), './?open=news'::text, ('ann-' || p_ref)::text
      from public.push_subs s
     where s.ann_on and not exists (select 1 from public.suspended_users su where su.user_id = s.user_id);
  end if;
  -- 古い控えは消す
  delete from public.push_sent ps where ps.at < now() - interval '30 days';
end;
$$;
revoke all on function public.push_targets(text, uuid, text) from public, anon, authenticated;
grant execute on function public.push_targets(text, uuid, text) to service_role;

create or replace function public.push_due(p_now timestamptz default now())
returns table (endpoint text, p256dh text, auth text, title text, body text, url text, tag text)
language plpgsql security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  v_local timestamp := p_now at time zone 'Asia/Tokyo';
  v_dday  date;
  v_min   integer;
begin
  v_dday := (v_local - interval '5 hours')::date;
  v_min := floor(extract(epoch from (v_local - (v_dday + time '05:00'))) / 60);
  delete from public.push_sent ps where ps.at < p_now - interval '30 days';
  return query
  with prefs as (
    select distinct on (s.user_id) s.user_id, s.morning_on, s.night_on, s.month_on, s.water_on, s.water_min,
           ((extract(epoch from (s.morning_at - time '05:00')) / 60)::integer + 1440) % 1440 as m_off,
           ((extract(epoch from (s.night_at - time '05:00')) / 60)::integer + 1440) % 1440 as n_off
      from public.push_subs s
     where not exists (select 1 from public.suspended_users su where su.user_id = s.user_id)
     order by s.user_id, s.created_at
  ),
  day_g as (
    select dr.user_id, ((dr.drunk_at at time zone 'Asia/Tokyo') - interval '5 hours')::date as day,
           sum(dr.volume_ml * dr.cups * dr.abv / 100.0 * 0.8) as g
      from public.drinks dr
     where dr.drunk_at >= p_now - interval '40 days' and dr.user_id in (select p.user_id from prefs p)
     group by 1, 2
  ),
  sess as (
    select dr.user_id, min(dr.drunk_at) as first_at, max(dr.drunk_at) as last_at,
           sum(dr.volume_ml * dr.cups * dr.abv / 100.0 * 0.8) as g
      from public.drinks dr
     where dr.drunk_at >= ((v_dday + time '05:00') at time zone 'Asia/Tokyo') and dr.drunk_at <= p_now
       and dr.abv > 0 and dr.user_id in (select p.user_id from prefs p where p.water_on)
     group by 1
  ),
  cand as (
    select p.user_id, 'morning'::text as kind, (v_dday - 1)::text as ref_day,
           '今朝の体調はどうですか'::text as ttl,
           ('昨日は純アルコール ' || round(g.g)::text || 'g でした。押すと体調を記録できます')::text as msg,
           ('./?open=cond&day=' || (v_dday - 1)::text)::text as link
      from prefs p join day_g g on g.user_id = p.user_id and g.day = v_dday - 1 and g.g > 0
     where p.morning_on and v_min >= p.m_off and v_min < p.m_off + 180
       and not exists (select 1 from public.day_conditions c where c.user_id = p.user_id and c.day = v_dday - 1)
    union all
    select p.user_id, 'night', v_dday::text,
           '今日はまだ記録がありません', '飲んでいなければ、このまま休肝日です', './?open=night'
      from prefs p
     where p.night_on and v_min >= p.n_off and v_min < p.n_off + 180
       and not exists (select 1 from day_g g where g.user_id = p.user_id and g.day = v_dday)
    union all
    select p.user_id, 'month', to_char(v_dday - 1, 'YYYY-MM'),
           extract(month from v_dday - 1)::integer || '月のふりかえり', 'できました。押すと見られます', './?open=review&m=' || to_char(v_dday - 1, 'YYYY-MM')
      from prefs p
     where p.month_on and extract(day from v_dday) = 1 and v_min >= p.m_off and v_min < p.m_off + 180
       and exists (select 1 from day_g g where g.user_id = p.user_id and g.day >= date_trunc('month', v_dday - 1)::date and g.day < v_dday)
    union all
    select p.user_id, 'water', v_dday::text || ':' || floor(extract(epoch from (p_now - x.first_at)) / 60 / p.water_min)::integer::text,
           '水を一杯どうぞ', ('今日はここまで純アルコール ' || round(x.g)::text || 'g')::text, './'
      from prefs p join sess x on x.user_id = p.user_id
     where p.water_on and x.last_at >= p_now - interval '2 hours'
       and extract(epoch from (p_now - x.first_at)) / 60 >= p.water_min
  ),
  ins as (
    insert into public.push_sent (kind, ref, user_id)
    select c.kind, c.user_id::text || ':' || c.ref_day, c.user_id from cand c
    on conflict (kind, ref) do nothing
    returning push_sent.kind, push_sent.user_id
  )
  select s.endpoint, s.p256dh, s.auth, c.ttl, c.msg, c.link, (c.kind || '-' || c.ref_day)::text
    from ins i
    join cand c on c.kind = i.kind and c.user_id = i.user_id
    join public.push_subs s on s.user_id = i.user_id;
end;
$$;
revoke all on function public.push_due(timestamptz) from public, anon, authenticated;
grant execute on function public.push_due(timestamptz) to service_role;

-- SQL の準備状況に 21回目を足す
create or replace function public.admin_setup_status()
returns table (part integer, label text, ok boolean)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  return query
  select v.part, v.label, v.ok from (values
    (1,  '記録とお店',                 to_regclass('public.drinks') is not null and to_regclass('public.shops') is not null),
    (2,  '評価の履歴・公開ティア表',   to_regclass('public.shop_reviews') is not null and to_regclass('public.profiles') is not null),
    (3,  '管理者メニュー',             to_regprocedure('public.admin_stats()') is not null),
    (4,  '健康・翌日の体調',           to_regclass('public.day_conditions') is not null),
    (5,  'ヘルスケアに送った量',       to_regclass('public.health_sent') is not null),
    (6,  '0.5杯',                      exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = 'drinks' and c.column_name = 'cups' and c.data_type = 'numeric')),
    (7,  '体の記録・退会',             to_regclass('public.body_logs') is not null and to_regprocedure('public.delete_my_account()') is not null),
    (8,  '行きたいお店・好み',         to_regclass('public.wish_shops') is not null and exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = 'shops' and c.column_name = 'score_fav')),
    (9,  'みんなの今日・勝った人',     to_regprocedure('public.community_stats()') is not null),
    (10, '勝利のひとこと',             to_regclass('public.win_comments') is not null),
    (11, '管理者メニューの強化',       to_regclass('public.announcements') is not null),
    (12, '登録者の一覧',               to_regprocedure('public.admin_users()') is not null),
    (13, '利用を止める・退会させる',   to_regclass('public.suspended_users') is not null),
    (14, '管理者の操作の記録',         to_regclass('public.admin_log') is not null),
    (15, '分析',                       to_regclass('public.app_events') is not null),
    (16, '勝った人に いいね',          to_regclass('public.win_likes') is not null),
    (17, 'スマホへの通知',             to_regclass('public.push_subs') is not null),
    (18, '決まった時間の通知',         exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = 'push_subs' and c.column_name = 'morning_on')
                                        and exists (select 1 from pg_extension e where e.extname = 'pg_cron')),
    (19, 'みんなの今日をさかのぼる',   to_regprocedure('public.community_week(date)') is not null),
    (20, '水のリマインド',             exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = 'push_subs' and c.column_name = 'water_on')),
    (21, '通知の見出し',               position('試しの通知' in coalesce(pg_get_functiondef(to_regprocedure('public.push_targets(text,uuid,text)')), '')) > 0)
  ) as v(part, label, ok)
  order by v.part;
end;
$$;
revoke all on function public.admin_setup_status() from public, anon;
grant execute on function public.admin_setup_status() to authenticated;
