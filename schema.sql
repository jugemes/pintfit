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
create or replace function public.get_public_tier(p_token uuid)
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
