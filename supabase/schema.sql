-- 멍득템샵 (Mung-Deuktem) Supabase PostgreSQL 스키마 및 RLS 보안 정책
-- Supabase Dashboard > SQL Editor에 전체 내용을 붙여넣고 실행하세요.

create extension if not exists pgcrypto;

-- 1. 회원 프로필 테이블 (공개/기본 멤버십 정보)
create table if not exists public.member_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 60),
  tier text not null default 'pooch_club' check (tier in ('pooch_club', 'gold_dog', 'vip')),
  points integer not null default 3000 check (points >= 0),
  total_spent integer not null default 0 check (total_spent >= 0),
  welcome_bonus_claimed boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. 비공개 회원 연락처 및 배송지 테이블 (PII 분리)
create table if not exists public.member_contacts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  phone text not null default '',
  postcode text not null default '',
  address text not null default '',
  address_detail text not null default '',
  updated_at timestamptz not null default now()
);

-- 3. 주문 테이블
create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  order_number text not null,
  items_summary text not null,
  item_count integer not null check (item_count >= 1),
  subtotal integer not null check (subtotal >= 0),
  points_used integer not null default 0 check (points_used >= 0),
  points_earned integer not null default 0 check (points_earned >= 0),
  discount_won integer not null default 0 check (discount_won >= 0),
  total_amount integer not null check (total_amount >= 0),
  status text not null default 'confirmed' check (status in ('confirmed', 'cancelled')),
  recipient_name text not null,
  phone text not null,
  postcode text not null default '',
  address text not null,
  address_detail text not null default '',
  delivery_request text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 4. 주문 상세 품목 테이블
create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  product_id integer not null,
  name text not null,
  option text not null,
  price integer not null check (price >= 0),
  quantity integer not null check (quantity between 1 and 99),
  created_at timestamptz not null default now()
);

-- 5. 포인트 적립/사용 원장 테이블 (추가 전용)
create table if not exists public.points_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  label text not null,
  amount integer not null check (amount <> 0),
  type text not null check (type in ('signup_bonus', 'order_redeem', 'order_earn')),
  order_id uuid references public.orders(id) on delete set null,
  created_at timestamptz not null default now()
);

-- 6. 찜 목록 테이블
create table if not exists public.wishlist_items (
  user_id uuid not null references auth.users(id) on delete cascade,
  product_id integer not null,
  created_at timestamptz not null default now(),
  primary key (user_id, product_id)
);

-- 인덱스
create index if not exists idx_orders_user_created on public.orders(user_id, created_at desc);
create index if not exists idx_order_items_order on public.order_items(order_id);
create index if not exists idx_points_history_user_created on public.points_history(user_id, created_at desc);

-- RLS 활성화
alter table public.member_profiles enable row level security;
alter table public.member_contacts enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.points_history enable row level security;
alter table public.wishlist_items enable row level security;

-- RLS 정책 (본인 소유 데이터만 조회/수정)
drop policy if exists "member_profiles_select_own" on public.member_profiles;
create policy "member_profiles_select_own"
  on public.member_profiles for select
  using (auth.uid() = id);

drop policy if exists "member_profiles_update_name_own" on public.member_profiles;

drop policy if exists "member_contacts_select_own" on public.member_contacts;
create policy "member_contacts_select_own"
  on public.member_contacts for select
  using (auth.uid() = user_id);

drop policy if exists "member_contacts_upsert_own" on public.member_contacts;
create policy "member_contacts_upsert_own"
  on public.member_contacts for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "orders_select_own" on public.orders;
create policy "orders_select_own"
  on public.orders for select
  using (auth.uid() = user_id);

drop policy if exists "order_items_select_own" on public.order_items;
create policy "order_items_select_own"
  on public.order_items for select
  using (auth.uid() = user_id);

drop policy if exists "points_history_select_own" on public.points_history;
create policy "points_history_select_own"
  on public.points_history for select
  using (auth.uid() = user_id);

drop policy if exists "wishlist_items_all_own" on public.wishlist_items;
create policy "wishlist_items_all_own"
  on public.wishlist_items for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- 7. 신규 가입 자동 초기화 함수 & 트리거
create or replace function public.ensure_member_account(p_display_name text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_name text;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  perform pg_advisory_xact_lock(hashtext(v_uid::text));

  if exists (select 1 from public.member_profiles where id = v_uid) then
    return;
  end if;

  select
    coalesce(email, 'member@mung-deuktem.co.kr'),
    left(coalesce(nullif(trim(p_display_name), ''), nullif(trim(raw_user_meta_data->>'full_name'), ''), nullif(trim(raw_user_meta_data->>'name'), ''), split_part(coalesce(email, '회원'), '@', 1), '멍득템 회원'), 60)
  into v_email, v_name
  from auth.users
  where id = v_uid;

  insert into public.member_profiles (id, display_name, tier, points, total_spent, welcome_bonus_claimed)
  values (v_uid, v_name, 'pooch_club', 3000, 0, true)
  on conflict (id) do nothing;

  insert into public.member_contacts (user_id, email)
  values (v_uid, v_email)
  on conflict (user_id) do nothing;

  if not exists (
    select 1 from public.points_history where user_id = v_uid and type = 'signup_bonus'
  ) then
    insert into public.points_history (user_id, label, amount, type)
    values (v_uid, '신규 회원 가입 포인트 적립', 3000, 'signup_bonus');
  end if;
end;
$$;

create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text;
begin
  v_name := left(coalesce(
    nullif(trim(new.raw_user_meta_data->>'full_name'), ''),
    nullif(trim(new.raw_user_meta_data->>'name'), ''),
    split_part(coalesce(new.email, '회원'), '@', 1),
    '멍득템 회원'
  ), 60);

  insert into public.member_profiles (id, display_name, tier, points, total_spent, welcome_bonus_claimed)
  values (new.id, v_name, 'pooch_club', 3000, 0, true)
  on conflict (id) do nothing;

  insert into public.member_contacts (user_id, email)
  values (new.id, coalesce(new.email, 'member@mung-deuktem.co.kr'))
  on conflict (user_id) do nothing;

  insert into public.points_history (user_id, label, amount, type)
  values (new.id, '신규 회원 가입 포인트 적립', 3000, 'signup_bonus');

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_auth_user();

-- 8. 원자적 주문 생성 + 포인트 차감/적립 + 등급 갱신 RPC
create or replace function public.place_order_with_points(
  p_items jsonb,
  p_points_to_use integer,
  p_recipient_name text,
  p_phone text,
  p_postcode text,
  p_address text,
  p_address_detail text,
  p_delivery_request text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.member_profiles%rowtype;
  v_email text;
  v_item jsonb;
  v_subtotal integer := 0;
  v_item_count integer := 0;
  v_used_points integer := 0;
  v_discount_won integer := 0;
  v_total_amount integer := 0;
  v_earn_rate numeric;
  v_points_earned integer := 0;
  v_next_points integer := 0;
  v_next_total_spent integer := 0;
  v_next_tier text;
  v_order_id uuid;
  v_order_number text;
  v_summary text := '';
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if coalesce(trim(p_recipient_name), '') = '' or char_length(trim(p_phone)) < 6 or char_length(trim(p_address)) < 2 then
    raise exception '필수 배송 정보를 정확히 입력해 주세요.';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception '장바구니가 비어 있습니다.';
  end if;

  select * into v_profile
  from public.member_profiles
  where id = v_uid
  for update;

  if not found then
    perform public.ensure_member_account(null);
    select * into v_profile
    from public.member_profiles
    where id = v_uid
    for update;
  end if;

  for v_item in select * from jsonb_array_elements(p_items)
  loop
    v_subtotal := v_subtotal + ((v_item->>'price')::integer * greatest(1, least(99, (v_item->>'quantity')::integer)));
    v_item_count := v_item_count + greatest(1, least(99, (v_item->>'quantity')::integer));
    if v_summary <> '' then
      v_summary := v_summary || ', ';
    end if;
    v_summary := v_summary || (v_item->>'name') || ' x' || greatest(1, least(99, (v_item->>'quantity')::integer));
  end loop;

  v_used_points := least(v_profile.points, greatest(0, coalesce(p_points_to_use, 0)), floor(v_subtotal / 10)::integer);
  v_discount_won := v_used_points * 10;
  v_total_amount := greatest(0, v_subtotal - v_discount_won);

  v_earn_rate := case when v_profile.total_spent = 0 then 0.05 else 0.01 end;
  v_points_earned := case when v_total_amount > 0 then floor((v_total_amount * v_earn_rate) / 10)::integer else 0 end;

  v_next_points := greatest(0, v_profile.points - v_used_points + v_points_earned);
  v_next_total_spent := v_profile.total_spent + v_total_amount;
  v_next_tier := case
    when v_next_total_spent >= 500000 then 'vip'
    when v_next_total_spent >= 200000 then 'gold_dog'
    else 'pooch_club'
  end;

  v_order_number := 'MD-' || right(floor(extract(epoch from clock_timestamp()) * 1000)::text, 6);

  insert into public.orders (
    user_id, order_number, items_summary, item_count, subtotal,
    points_used, points_earned, discount_won, total_amount, status,
    recipient_name, phone, postcode, address, address_detail, delivery_request
  )
  values (
    v_uid, v_order_number, left(v_summary, 400), least(99, v_item_count), v_subtotal,
    v_used_points, v_points_earned, v_discount_won, v_total_amount, 'confirmed',
    left(trim(p_recipient_name), 60), left(trim(p_phone), 30), left(coalesce(trim(p_postcode), ''), 20),
    left(trim(p_address), 200), left(coalesce(trim(p_address_detail), ''), 120), left(coalesce(trim(p_delivery_request), ''), 200)
  )
  returning id into v_order_id;

  insert into public.order_items (order_id, user_id, product_id, name, option, price, quantity)
  select
    v_order_id,
    v_uid,
    (elem->>'id')::integer,
    left(elem->>'name', 120),
    left(elem->>'option', 80),
    (elem->>'price')::integer,
    greatest(1, least(99, (elem->>'quantity')::integer))
  from jsonb_array_elements(p_items) as elem;

  update public.member_profiles
  set
    points = v_next_points,
    total_spent = v_next_total_spent,
    tier = v_next_tier,
    updated_at = now()
  where id = v_uid;

  if v_used_points > 0 then
    insert into public.points_history (user_id, label, amount, type, order_id)
    values (v_uid, '주문 포인트 사용 (' || v_order_number || ')', -v_used_points, 'order_redeem', v_order_id);
  end if;

  if v_points_earned > 0 then
    insert into public.points_history (user_id, label, amount, type, order_id)
    values (
      v_uid,
      case when v_profile.total_spent = 0 then '첫 결제 5% 포인트 적립 (' || v_order_number || ')' else '구매 1% 포인트 적립 (' || v_order_number || ')' end,
      v_points_earned,
      'order_earn',
      v_order_id
    );
  end if;

  select coalesce(email, 'member@mung-deuktem.co.kr') into v_email from auth.users where id = v_uid;

  insert into public.member_contacts (user_id, email, phone, postcode, address, address_detail, updated_at)
  values (
    v_uid,
    v_email,
    left(trim(p_phone), 30),
    left(coalesce(trim(p_postcode), ''), 20),
    left(trim(p_address), 200),
    left(coalesce(trim(p_address_detail), ''), 120),
    now()
  )
  on conflict (user_id) do update
  set
    phone = excluded.phone,
    postcode = excluded.postcode,
    address = excluded.address,
    address_detail = excluded.address_detail,
    updated_at = now();

  return jsonb_build_object(
    'orderNumber', v_order_number,
    'pointsEarned', v_points_earned,
    'totalAmount', v_total_amount
  );
end;
$$;

-- 9. 주문 취소 RPC
create or replace function public.cancel_member_order(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  update public.orders
  set status = 'cancelled', updated_at = now()
  where id = p_order_id
    and user_id = v_uid
    and status = 'confirmed';
end;
$$;

-- 10. 회원 이름 변경 RPC (포인트/등급 임의 변경 차단)
create or replace function public.update_member_display_name(p_display_name text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_safe_name text := left(trim(coalesce(p_display_name, '')), 60);
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if v_safe_name = '' then
    raise exception '이름을 1자 이상 입력해 주세요.';
  end if;

  update public.member_profiles
  set display_name = v_safe_name, updated_at = now()
  where id = v_uid;
end;
$$;

-- 11. Supabase API 권한 부여
grant usage on schema public to anon, authenticated;
grant select on public.member_profiles, public.member_contacts, public.orders, public.order_items, public.points_history, public.wishlist_items to authenticated;
grant insert, update, delete on public.member_contacts, public.wishlist_items to authenticated;
grant execute on function public.ensure_member_account(text) to authenticated;
grant execute on function public.place_order_with_points(jsonb, integer, text, text, text, text, text, text) to authenticated;
grant execute on function public.cancel_member_order(uuid) to authenticated;
grant execute on function public.update_member_display_name(text) to authenticated;
