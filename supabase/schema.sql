-- 멍득템샵 (Mung-Deuktem) Supabase PostgreSQL 스키마 및 RLS 보안 정책
-- Supabase Dashboard > SQL Editor에 전체 내용을 붙여넣고 실행하세요.

create extension if not exists pgcrypto;

-- 1. 회원 프로필 테이블 (공개/기본 멤버십 정보)
create table if not exists public.member_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 60),
  username text,
  terms_agreed_at timestamptz,
  tier text not null default 'pooch_club' check (tier in ('pooch_club', 'gold_dog', 'vip')),
  points integer not null default 3000 check (points >= 0),
  total_spent integer not null default 0 check (total_spent >= 0),
  welcome_bonus_claimed boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

do $$
begin
  alter table public.member_profiles add column if not exists username text;
  alter table public.member_profiles add column if not exists terms_agreed_at timestamptz;
  alter table public.member_profiles drop constraint if exists member_profiles_username_format;
  alter table public.member_profiles
    add constraint member_profiles_username_format
    check (username is null or username ~ '^[a-z0-9_]{4,20}$');
end $$;

create unique index if not exists member_profiles_username_unique_idx
  on public.member_profiles (lower(username))
  where username is not null;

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
create or replace function public.check_username_available(p_username text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_username text := lower(trim(coalesce(p_username, '')));
begin
  if v_username !~ '^[a-z0-9_]{4,20}$' then
    return false;
  end if;

  return not exists (
    select 1
    from public.member_profiles
    where lower(username) = v_username
  );
end;
$$;

grant execute on function public.check_username_available(text) to anon, authenticated;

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
  v_username text;
  v_phone text;
  v_terms_agreed_at timestamptz;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  perform pg_advisory_xact_lock(hashtext(v_uid::text));

  if exists (select 1 from public.member_profiles where id = v_uid) then
    return;
  end if;

  select
    coalesce(
      nullif(trim(raw_user_meta_data->>'contact_email'), ''),
      email,
      'member@mung-deuktem.co.kr'
    ),
    left(coalesce(nullif(trim(p_display_name), ''), nullif(trim(raw_user_meta_data->>'full_name'), ''), nullif(trim(raw_user_meta_data->>'name'), ''), nullif(trim(raw_user_meta_data->>'username'), ''), split_part(coalesce(email, '회원'), '@', 1), '멍득템 회원'), 60),
    case
      when lower(trim(coalesce(raw_user_meta_data->>'username', ''))) ~ '^[a-z0-9_]{4,20}$'
        then lower(trim(raw_user_meta_data->>'username'))
      else null
    end,
    left(regexp_replace(coalesce(raw_user_meta_data->>'phone', ''), '[^0-9+\-\s]', '', 'g'), 30),
    case
      when nullif(trim(coalesce(raw_user_meta_data->>'terms_agreed_at', '')), '') is not null
        then now()
      else null
    end
  into v_email, v_name, v_username, v_phone, v_terms_agreed_at
  from auth.users
  where id = v_uid;

  insert into public.member_profiles (id, display_name, username, terms_agreed_at, tier, points, total_spent, welcome_bonus_claimed)
  values (v_uid, v_name, v_username, v_terms_agreed_at, 'pooch_club', 3000, 0, true)
  on conflict (id) do nothing;

  insert into public.member_contacts (user_id, email, phone)
  values (v_uid, v_email, coalesce(v_phone, ''))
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
  v_username text;
  v_email text;
  v_phone text;
  v_terms_agreed_at timestamptz;
begin
  v_username := case
    when lower(trim(coalesce(new.raw_user_meta_data->>'username', ''))) ~ '^[a-z0-9_]{4,20}$'
      then lower(trim(new.raw_user_meta_data->>'username'))
    else null
  end;

  v_name := left(coalesce(
    nullif(trim(new.raw_user_meta_data->>'full_name'), ''),
    nullif(trim(new.raw_user_meta_data->>'name'), ''),
    v_username,
    split_part(coalesce(new.email, '회원'), '@', 1),
    '멍득템 회원'
  ), 60);

  v_email := coalesce(
    nullif(trim(new.raw_user_meta_data->>'contact_email'), ''),
    new.email,
    'member@mung-deuktem.co.kr'
  );

  v_phone := left(regexp_replace(coalesce(new.raw_user_meta_data->>'phone', ''), '[^0-9+\-\s]', '', 'g'), 30);

  v_terms_agreed_at := case
    when nullif(trim(coalesce(new.raw_user_meta_data->>'terms_agreed_at', '')), '') is not null
      then now()
    else null
  end;

  insert into public.member_profiles (id, display_name, username, terms_agreed_at, tier, points, total_spent, welcome_bonus_claimed)
  values (new.id, v_name, v_username, v_terms_agreed_at, 'pooch_club', 3000, 0, true)
  on conflict (id) do nothing;

  insert into public.member_contacts (user_id, email, phone)
  values (new.id, v_email, coalesce(v_phone, ''))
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

-- =====================================================================
-- 12. 관리자 페이지 (Admin) 권한·주문·상품·고객센터 확장 스키마
-- 기존 DB에 다시 실행해도 안전하도록 idempotent하게 작성되었습니다.
-- =====================================================================

-- 12-1. 회원 role 컬럼 추가 (기본값 member; 클라이언트에서 임의 승격 불가)
alter table public.member_profiles
  add column if not exists role text not null default 'member';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.member_profiles'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) like '%role%'
  ) then
    alter table public.member_profiles
      add constraint member_profiles_role_check check (role in ('member', 'admin'));
  end if;
end $$;

-- 12-2. 주문 송장번호 컬럼 추가 및 상태 제약 확장
alter table public.orders
  add column if not exists tracking_number text not null default '';

do $$
declare
  v_conname text;
begin
  for v_conname in
    select conname from pg_constraint
    where conrelid = 'public.orders'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) like '%status%'
  loop
    execute format('alter table public.orders drop constraint %I', v_conname);
  end loop;
  alter table public.orders
    add constraint orders_status_check
    check (status in ('confirmed', 'shipped', 'delivered', 'cancelled'));
end $$;

-- 12-3. 포인트 내역 type 제약 확장 (관리자 조정 내역 포함)
do $$
declare
  v_conname text;
begin
  for v_conname in
    select conname from pg_constraint
    where conrelid = 'public.points_history'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) like '%type%'
  loop
    execute format('alter table public.points_history drop constraint %I', v_conname);
  end loop;
  alter table public.points_history
    add constraint points_history_type_check
    check (type in ('signup_bonus', 'order_redeem', 'order_earn', 'admin_adjust'));
end $$;

-- 12-4. 관리자 권한 확인 함수 (SECURITY DEFINER로 RLS 재귀 방지)
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.member_profiles
    where id = auth.uid()
      and role = 'admin'
  );
$$;

-- 12-5. 관리자 전체 조회 RLS 정책 추가
drop policy if exists "member_profiles_select_admin" on public.member_profiles;
create policy "member_profiles_select_admin"
  on public.member_profiles for select
  using (public.is_admin());

drop policy if exists "member_contacts_select_admin" on public.member_contacts;
create policy "member_contacts_select_admin"
  on public.member_contacts for select
  using (public.is_admin());

drop policy if exists "orders_select_admin" on public.orders;
create policy "orders_select_admin"
  on public.orders for select
  using (public.is_admin());

drop policy if exists "order_items_select_admin" on public.order_items;
create policy "order_items_select_admin"
  on public.order_items for select
  using (public.is_admin());

drop policy if exists "points_history_select_admin" on public.points_history;
create policy "points_history_select_admin"
  on public.points_history for select
  using (public.is_admin());

-- 12-6. 상품 카탈로그 테이블
create table if not exists public.products (
  id integer generated by default as identity primary key,
  category text not null check (category in ('사료', '간식', '위생', '놀이', '의류')),
  name text not null check (char_length(trim(name)) between 1 and 120),
  option text not null default '' check (char_length(option) <= 80),
  price integer not null check (price >= 0),
  old_price integer check (old_price is null or old_price >= 0),
  rating numeric(2,1) not null default 5.0 check (rating between 0 and 5),
  reviews integer not null default 0 check (reviews >= 0),
  badge text not null default '' check (char_length(badge) <= 120),
  description text not null default '' check (char_length(description) <= 1000),
  image text not null default '' check (char_length(image) <= 500),
  detail_content text not null default '' check (char_length(detail_content) <= 10000),
  detail_images text[] not null default '{}',
  detail_sections jsonb not null default '{}'::jsonb,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

do $$
begin
  alter table public.products drop constraint if exists products_category_check;
  alter table public.products
    add constraint products_category_check
    check (category in ('사료', '간식', '위생', '놀이', '의류'));
  alter table public.products drop constraint if exists products_badge_check;
  alter table public.products
    add constraint products_badge_check
    check (char_length(badge) <= 120);
  alter table public.products
    add column if not exists detail_content text not null default '';
  alter table public.products
    add column if not exists detail_images text[] not null default '{}';
  alter table public.products
    add column if not exists detail_sections jsonb not null default '{}'::jsonb;
end $$;

alter table public.products enable row level security;

drop policy if exists "products_select_public" on public.products;
create policy "products_select_public"
  on public.products for select
  using (is_active = true or public.is_admin());

drop policy if exists "products_admin_write" on public.products;
create policy "products_admin_write"
  on public.products for all
  using (public.is_admin())
  with check (public.is_admin());

-- 초기 상품 시드 (이미 있으면 건너뜀)
insert into public.products (id, category, name, option, price, old_price, rating, reviews, badge, description, image, is_active)
values
  (1, '사료', '데일리 그레인 프리 사료', '연어·고구마 2kg', 29000, 34000, 4.8, 214, 'BEST',
   '연어와 고구마를 균형 있게 배합해 피모와 소화 건강을 함께 돌보는 데일리 그레인 프리 식단입니다.',
   '/src/assets/images/product_salmon_kibble_1797577841653.jpg', true),
  (2, '간식', '오늘의 부드러운 덴탈 트릿', '닭가슴살 120g', 8900, 12800, 4.9, 328, '22% SALE',
   '순수 닭가슴살을 저온 건조해 소형견과 노령견도 부담 없이 즐길 수 있는 부드러운 덴탈 간식입니다.',
   '/src/assets/images/product_dental_treats_1797577841339.jpg', true)
on conflict (id) do nothing;

select setval(
  pg_get_serial_sequence('public.products', 'id'),
  coalesce((select max(id) from public.products), 1),
  true
);

-- 12-7. 고객센터 공지사항 테이블
create table if not exists public.support_notices (
  id integer generated by default as identity primary key,
  category text not null check (category in ('공지', '배송', '혜택', '안내')),
  pinned boolean not null default false,
  title text not null check (char_length(trim(title)) between 1 and 200),
  content text not null check (char_length(trim(content)) between 1 and 4000),
  views integer not null default 0 check (views >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.support_notices enable row level security;

drop policy if exists "support_notices_select_public" on public.support_notices;
create policy "support_notices_select_public"
  on public.support_notices for select
  using (true);

drop policy if exists "support_notices_admin_write" on public.support_notices;
create policy "support_notices_admin_write"
  on public.support_notices for all
  using (public.is_admin())
  with check (public.is_admin());

insert into public.support_notices (id, category, pinned, title, content, views, created_at)
values
  (5, '공지', true, '멍득템 고객센터 운영시간 및 상담 채널 안내',
   '평일 오전 9시부터 오후 6시까지 전화(070-4833-6890) 및 이메일(support@mung-deuktem.co.kr) 상담을 운영하고 있습니다. 점심시간(12:00~13:00) 및 주말·공휴일에 접수된 Q&A 문의는 다음 영업일 오전 중 순차적으로 답변드립니다.',
   412, '2026-12-01T00:00:00Z'),
  (4, '배송', true, '평일 오후 2시 이전 주문 건 당일 출고 안내',
   '평일 오후 2시 이전 결제 완료된 주문은 당일 오후 택배사로 출고됩니다. 제주 및 도서·산간 지역은 평균 1~2일 정도 추가 소요될 수 있습니다.',
   328, '2026-11-18T00:00:00Z'),
  (3, '혜택', false, '신규 회원가입 웰컴 3,000P 지급 및 사용 기준 안내',
   '신규 회원가입 시 3,000P가 즉시 지급되며, 결제 시 1P = 10원 기준으로 사용할 수 있습니다. 첫 주문 실결제 금액의 5%는 포인트로 자동 적립됩니다.',
   589, '2026-10-25T00:00:00Z'),
  (2, '안내', false, '사료·간식 개봉 전 보관 및 유통기한 확인 안내',
   '모든 제품은 직사광선을 피한 서늘한 곳에 밀봉 보관해 주세요. 제품 뒷면 또는 하단에 표기된 제조일자 및 유통기한을 수령 직후 확인하실 수 있습니다.',
   214, '2026-09-30T00:00:00Z'),
  (1, '공지', false, '개인정보 보호 및 주문 정보 안전 관리 안내',
   '회원의 연락처 및 배송지 정보는 비공개 영역에 분리 저장되며, 주문 처리와 배송 안내 목적 외에는 사용되지 않습니다.',
   176, '2026-09-05T00:00:00Z')
on conflict (id) do nothing;

select setval(
  pg_get_serial_sequence('public.support_notices', 'id'),
  coalesce((select max(id) from public.support_notices), 1),
  true
);

-- 12-8. 고객센터 Q&A 테이블
create table if not exists public.support_qna (
  id integer generated by default as identity primary key,
  user_id uuid references auth.users(id) on delete set null,
  category text not null check (category in ('배송', '주문/결제', '회원/포인트', '교환/반품')),
  title text not null check (char_length(trim(title)) between 2 and 200),
  author text not null check (char_length(trim(author)) between 1 and 40),
  status text not null default 'pending' check (status in ('pending', 'answered')),
  question text not null check (char_length(trim(question)) between 5 and 3000),
  answer text not null default '' check (char_length(answer) <= 3000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.support_qna enable row level security;

drop policy if exists "support_qna_select_public" on public.support_qna;
create policy "support_qna_select_public"
  on public.support_qna for select
  using (true);

drop policy if exists "support_qna_admin_write" on public.support_qna;
create policy "support_qna_admin_write"
  on public.support_qna for all
  using (public.is_admin())
  with check (public.is_admin());

insert into public.support_qna (id, category, title, author, status, question, answer, created_at)
values
  (6, '배송', '오늘 주문하면 언제 받을 수 있나요?', '김*득', 'answered',
   '오전 11시쯤 주문하면 내일 도착하는지 궁금합니다. 급하게 필요해서 확인 부탁드립니다.',
   '안녕하세요, 멍득템 고객센터입니다. 평일 오후 2시 이전 주문 건은 당일 출고되며, 대부분 다음 영업일 수령 가능합니다. 다만 지역 택배사 물량에 따라 1일 정도 지연될 수 있습니다.',
   '2026-12-14T00:00:00Z'),
  (5, '회원/포인트', '가입할 때 받은 3,000P는 어떻게 사용하나요?', '박*영', 'answered',
   '포인트가 3,000P 적립되어 있는데 주문할 때 바로 적용할 수 있나요?',
   '네, 장바구니 또는 상품의 [주문] 버튼을 눌러 열리는 주문 창에서 사용하실 포인트를 입력하거나 [전액 사용] 버튼을 클릭하시면 1P = 10원 기준으로 즉시 할인됩니다.',
   '2026-12-10T00:00:00Z'),
  (4, '주문/결제', '주문 취소는 어디서 하나요?', '이*훈', 'answered',
   '주문을 잘못 넣어서 취소하고 싶은데 경로를 못 찾겠습니다.',
   '상단 헤더의 본인 이름(멤버십) 클릭 → [주문 내역] 탭에서 상태가 "주문 확정"인 주문의 [주문 취소] 버튼을 누르시면 바로 취소 처리됩니다. 출고(배송중) 이후에는 고객센터로 문의해 주세요.',
   '2026-12-06T00:00:00Z'),
  (3, '교환/반품', '개봉하지 않은 제품 교환·반품 기준이 궁금합니다.', '최*지', 'answered',
   '사이즈를 잘못 주문했는데 미개봉 상태면 반품 가능한가요?',
   '수령 후 7일 이내 미개봉·미훼손 상태라면 교환 및 반품이 가능합니다. 제품 하자 또는 오배송의 경우 배송비는 전액 당사가 부담하며, 단순 변심 시 왕복 배송비가 발생할 수 있습니다.',
   '2026-11-29T00:00:00Z'),
  (2, '회원/포인트', '골드로그, VIP 등급 산정 기준을 알려주세요.', '정*민', 'answered',
   '누적 구매 금액이 얼마 이상이면 등급이 올라가나요?',
   '누적 결제 금액 20만 원 이상 시 골드로그, 50만 원 이상 시 VIP 멤버로 자동 승급됩니다. 멤버십 혜택 메뉴에서 등급별 혜택을 상세히 확인하실 수 있습니다.',
   '2026-11-21T00:00:00Z'),
  (1, '배송', '배송지 요청사항 변경은 어떻게 하나요?', '한*서', 'pending',
   '방금 주문했는데 공동현관 비밀번호를 빠뜨렸습니다. 추가 반영 가능할까요?',
   '',
   '2026-11-12T00:00:00Z')
on conflict (id) do nothing;

select setval(
  pg_get_serial_sequence('public.support_qna', 'id'),
  coalesce((select max(id) from public.support_qna), 1),
  true
);

-- 12-9. Q&A 문의 등록 RPC (서버에서 상태 pending 강제 + 길이 검증)
create or replace function public.submit_support_qna(
  p_category text,
  p_title text,
  p_author text,
  p_question text
)
returns public.support_qna
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.support_qna%rowtype;
  v_title text := left(trim(coalesce(p_title, '')), 200);
  v_author text := left(trim(coalesce(p_author, '')), 40);
  v_question text := left(trim(coalesce(p_question, '')), 3000);
begin
  if p_category not in ('배송', '주문/결제', '회원/포인트', '교환/반품') then
    raise exception '올바르지 않은 문의 분류입니다.';
  end if;
  if char_length(v_title) < 2 or char_length(v_question) < 5 then
    raise exception '제목(2자 이상)과 문의 내용(5자 이상)을 입력해 주세요.';
  end if;
  if v_author = '' then
    v_author := '고*';
  end if;

  insert into public.support_qna (user_id, category, title, author, status, question, answer)
  values (auth.uid(), p_category, v_title, v_author, 'pending', v_question, '')
  returning * into v_row;

  return v_row;
end;
$$;

-- 12-10. 관리자 전용 RPC: 주문 상태 및 송장번호 변경
create or replace function public.admin_update_order_status(
  p_order_id uuid,
  p_status text,
  p_tracking_number text default ''
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception '관리자 권한이 필요합니다.';
  end if;

  if p_status not in ('confirmed', 'shipped', 'delivered', 'cancelled') then
    raise exception '올바르지 않은 주문 상태입니다.';
  end if;

  update public.orders
  set
    status = p_status,
    tracking_number = left(trim(coalesce(p_tracking_number, '')), 80),
    updated_at = now()
  where id = p_order_id;

  if not found then
    raise exception '주문을 찾을 수 없습니다.';
  end if;
end;
$$;

-- 12-11. 관리자 전용 RPC: 회원 적립금 수동 지급/차감 (원자적 원장 기록)
create or replace function public.admin_adjust_member_points(
  p_user_id uuid,
  p_amount integer,
  p_label text
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_profile public.member_profiles%rowtype;
  v_next_points integer;
  v_safe_label text := left(trim(coalesce(p_label, '')), 120);
begin
  if not public.is_admin() then
    raise exception '관리자 권한이 필요합니다.';
  end if;

  if p_amount is null or p_amount = 0 or abs(p_amount) > 10000000 then
    raise exception '적립금 조정 값은 0이 아닌 -10,000,000 ~ 10,000,000 사이여야 합니다.';
  end if;

  if v_safe_label = '' then
    v_safe_label := case when p_amount > 0 then '관리자 적립금 지급' else '관리자 적립금 차감' end;
  end if;

  select * into v_profile
  from public.member_profiles
  where id = p_user_id
  for update;

  if not found then
    raise exception '회원을 찾을 수 없습니다.';
  end if;

  v_next_points := v_profile.points + p_amount;
  if v_next_points < 0 then
    raise exception '차감 후 잔액이 0P 미만이 될 수 없습니다. (현재 잔액: %P)', v_profile.points;
  end if;

  update public.member_profiles
  set points = v_next_points, updated_at = now()
  where id = p_user_id;

  insert into public.points_history (user_id, label, amount, type)
  values (p_user_id, v_safe_label, p_amount, 'admin_adjust');

  return v_next_points;
end;
$$;

-- 12-12. 관리자 전용 RPC: 회원 등급 변경
create or replace function public.admin_update_member_tier(
  p_user_id uuid,
  p_tier text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception '관리자 권한이 필요합니다.';
  end if;

  if p_tier not in ('pooch_club', 'gold_dog', 'vip') then
    raise exception '올바르지 않은 회원 등급입니다.';
  end if;

  update public.member_profiles
  set tier = p_tier, updated_at = now()
  where id = p_user_id;

  if not found then
    raise exception '회원을 찾을 수 없습니다.';
  end if;
end;
$$;

-- 12-13. 확장 권한 부여
grant select on public.products, public.support_notices, public.support_qna to anon, authenticated;
grant insert, update, delete on public.products, public.support_notices, public.support_qna to authenticated;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.submit_support_qna(text, text, text, text) to anon, authenticated;
grant execute on function public.admin_update_order_status(uuid, text, text) to authenticated;
grant execute on function public.admin_adjust_member_points(uuid, integer, text) to authenticated;
grant execute on function public.admin_update_member_tier(uuid, text) to authenticated;

-- 12-14. 상품 이미지용 Supabase Storage 버킷 (공개 조회 + 관리자만 업로드/수정/삭제)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'product-images',
  'product-images',
  true,
  10485760,
  array['image/jpeg', 'image/png', 'image/webp', 'image/gif']
)
on conflict (id) do update set
  public = true,
  file_size_limit = 10485760,
  allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

drop policy if exists "product_images_public_select" on storage.objects;
create policy "product_images_public_select"
  on storage.objects for select
  using (bucket_id = 'product-images');

drop policy if exists "product_images_admin_insert" on storage.objects;
create policy "product_images_admin_insert"
  on storage.objects for insert
  to authenticated
  with check (bucket_id = 'product-images' and public.is_admin());

drop policy if exists "product_images_admin_update" on storage.objects;
create policy "product_images_admin_update"
  on storage.objects for update
  to authenticated
  using (bucket_id = 'product-images' and public.is_admin())
  with check (bucket_id = 'product-images' and public.is_admin());

drop policy if exists "product_images_admin_delete" on storage.objects;
create policy "product_images_admin_delete"
  on storage.objects for delete
  to authenticated
  using (bucket_id = 'product-images' and public.is_admin());

-- 12-15. 상품 구매 후기(리뷰) 테이블 및 RLS
create table if not exists public.product_reviews (
  id uuid primary key default gen_random_uuid(),
  product_id integer not null references public.products(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  user_name text not null default '보호자' check (char_length(trim(user_name)) between 1 and 40),
  rating smallint not null check (rating between 1 and 5),
  comment text not null check (char_length(trim(comment)) between 1 and 2000),
  created_at timestamptz not null default now()
);

create index if not exists product_reviews_product_id_idx
  on public.product_reviews (product_id, created_at desc);

alter table public.product_reviews enable row level security;

drop policy if exists "product_reviews_public_select" on public.product_reviews;
create policy "product_reviews_public_select"
  on public.product_reviews for select
  using (true);

drop policy if exists "product_reviews_owner_insert" on public.product_reviews;
create policy "product_reviews_owner_insert"
  on public.product_reviews for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "product_reviews_owner_or_admin_delete" on public.product_reviews;
create policy "product_reviews_owner_or_admin_delete"
  on public.product_reviews for delete
  to authenticated
  using (auth.uid() = user_id or public.is_admin());

grant select on public.product_reviews to anon, authenticated;
grant insert, delete on public.product_reviews to authenticated;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'product_reviews'
     ) then
    alter publication supabase_realtime add table public.product_reviews;
  end if;
exception
  when others then
    null;
end $$;

-- 12-16. 최초 관리자 계정 지정 방법 (SQL Editor에서 본인 이메일로 1회 실행):
-- update public.member_profiles
-- set role = 'admin', updated_at = now()
-- where id = (select id from auth.users where email = '여기에_관리자_이메일');

