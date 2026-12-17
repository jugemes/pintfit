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
