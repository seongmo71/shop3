-- =====================================================================
-- 토스페이먼츠 테스트/실결제 연동 마이그레이션 (Supabase SQL Editor 실행용)
-- =====================================================================

-- 1. orders 테이블 결제 관련 컬럼 추가
alter table public.orders add column if not exists payment_provider text not null default 'legacy';
alter table public.orders add column if not exists payment_key text;
alter table public.orders add column if not exists payment_method text not null default '';
alter table public.orders add column if not exists paid_at timestamptz;
alter table public.orders add column if not exists cancelled_at timestamptz;
alter table public.orders add column if not exists cancel_reason text not null default '';

do $$
begin
  alter table public.orders drop constraint if exists orders_status_check;
  alter table public.orders
    add constraint orders_status_check
    check (status in ('pending_payment', 'payment_failed', 'confirmed', 'shipped', 'delivered', 'cancelled'));

  alter table public.orders drop constraint if exists orders_payment_provider_check;
  alter table public.orders
    add constraint orders_payment_provider_check
    check (payment_provider in ('legacy', 'toss', 'points_only'));
end $$;

create unique index if not exists idx_orders_payment_key_unique
  on public.orders (payment_key)
  where payment_key is not null;

create unique index if not exists idx_orders_order_number_unique
  on public.orders (order_number);

-- 2. points_history type 체크 제약에 취소/환불 유형 추가
do $$
begin
  alter table public.points_history drop constraint if exists points_history_type_check;
  alter table public.points_history
    add constraint points_history_type_check
    check (type in ('signup_bonus', 'order_redeem', 'order_earn', 'admin_adjust', 'order_refund'));
end $$;

-- 3. 결제 대기 주문 생성 RPC (DB 상품 가격 기준 서버 재계산, 위변조 방지)
create or replace function public.create_pending_order(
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
  v_product record;
  v_qty integer;
  v_product_id integer;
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
  v_order_name text := '';
  v_first_name text := '';
  v_unique_item_count integer := 0;
begin
  if v_uid is null then
    raise exception '로그인이 필요합니다.';
  end if;

  if coalesce(trim(p_recipient_name), '') = '' or char_length(trim(p_phone)) < 6 or char_length(trim(p_address)) < 2 then
    raise exception '필수 배송 정보를 정확히 입력해 주세요.';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception '장바구니가 비어 있습니다.';
  end if;

  if jsonb_array_length(p_items) > 50 then
    raise exception '한 번에 최대 50종까지 주문할 수 있습니다.';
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

  -- DB 상품 가격으로 서버 재계산 (클라이언트 전송 가격 무시)
  for v_item in select * from jsonb_array_elements(p_items)
  loop
    v_product_id := (v_item->>'id')::integer;
    v_qty := greatest(1, least(99, coalesce((v_item->>'quantity')::integer, 1)));

    select id, name, option, price
    into v_product
    from public.products
    where id = v_product_id and is_active = true;

    if not found then
      raise exception '판매 중이 아니거나 존재하지 않는 상품이 포함되어 있습니다. (상품 ID: %)', v_product_id;
    end if;

    v_subtotal := v_subtotal + (v_product.price * v_qty);
    v_item_count := v_item_count + v_qty;
    v_unique_item_count := v_unique_item_count + 1;

    if v_first_name = '' then
      v_first_name := v_product.name;
    end if;
    if v_summary <> '' then
      v_summary := v_summary || ', ';
    end if;
    v_summary := v_summary || v_product.name || ' x' || v_qty;
  end loop;

  if v_unique_item_count > 1 then
    v_order_name := left(v_first_name || ' 외 ' || (v_unique_item_count - 1) || '건', 100);
  else
    v_order_name := left(v_first_name, 100);
  end if;

  -- 1P = 1원 기준으로 사용 가능 포인트 및 결제 금액 확정
  v_used_points := least(v_profile.points, greatest(0, coalesce(p_points_to_use, 0)), v_subtotal);
  v_discount_won := v_used_points;
  v_total_amount := greatest(0, v_subtotal - v_discount_won);

  v_order_number := 'MD-' || right(floor(extract(epoch from clock_timestamp()) * 1000)::text, 6)
    || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));

  -- 0원 주문(전액 포인트 결제)은 즉시 주문 확정 처리
  if v_total_amount = 0 then
    v_next_points := greatest(0, v_profile.points - v_used_points);

    insert into public.orders (
      user_id, order_number, items_summary, item_count, subtotal,
      points_used, points_earned, discount_won, total_amount, status,
      payment_provider, payment_method, paid_at,
      recipient_name, phone, postcode, address, address_detail, delivery_request
    )
    values (
      v_uid, v_order_number, left(v_summary, 400), least(99, v_item_count), v_subtotal,
      v_used_points, 0, v_discount_won, 0, 'confirmed',
      'points_only', '포인트 전액 결제', now(),
      left(trim(p_recipient_name), 60), left(trim(p_phone), 30), left(coalesce(trim(p_postcode), ''), 20),
      left(trim(p_address), 200), left(coalesce(trim(p_address_detail), ''), 120), left(coalesce(trim(p_delivery_request), ''), 200)
    )
    returning id into v_order_id;

    insert into public.order_items (order_id, user_id, product_id, name, option, price, quantity)
    select
      v_order_id,
      v_uid,
      p.id,
      left(p.name, 120),
      left(p.option, 80),
      p.price,
      greatest(1, least(99, coalesce((elem->>'quantity')::integer, 1)))
    from jsonb_array_elements(p_items) as elem
    join public.products p on p.id = (elem->>'id')::integer and p.is_active = true;

    update public.member_profiles
    set points = v_next_points, updated_at = now()
    where id = v_uid;

    if v_used_points > 0 then
      insert into public.points_history (user_id, label, amount, type, order_id)
      values (v_uid, '주문 포인트 사용 (' || v_order_number || ')', -v_used_points, 'order_redeem', v_order_id);
    end if;

    select coalesce(email, '') into v_email from auth.users where id = v_uid;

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
      'requiresPayment', false,
      'orderId', v_order_id,
      'orderNumber', v_order_number,
      'orderName', v_order_name,
      'amount', 0,
      'totalAmount', 0,
      'pointsUsed', v_used_points,
      'pointsEarned', 0
    );
  end if;

  -- 토스 결제 대기 주문 생성 (승인 완료 전까지 포인트 차감/적립 보류)
  v_earn_rate := case when v_profile.total_spent = 0 then 0.05 else 0.01 end;
  v_points_earned := floor(v_total_amount * v_earn_rate)::integer;

  insert into public.orders (
    user_id, order_number, items_summary, item_count, subtotal,
    points_used, points_earned, discount_won, total_amount, status,
    payment_provider, payment_method,
    recipient_name, phone, postcode, address, address_detail, delivery_request
  )
  values (
    v_uid, v_order_number, left(v_summary, 400), least(99, v_item_count), v_subtotal,
    v_used_points, v_points_earned, v_discount_won, v_total_amount, 'pending_payment',
    'toss', '',
    left(trim(p_recipient_name), 60), left(trim(p_phone), 30), left(coalesce(trim(p_postcode), ''), 20),
    left(trim(p_address), 200), left(coalesce(trim(p_address_detail), ''), 120), left(coalesce(trim(p_delivery_request), ''), 200)
  )
  returning id into v_order_id;

  insert into public.order_items (order_id, user_id, product_id, name, option, price, quantity)
  select
    v_order_id,
    v_uid,
    p.id,
    left(p.name, 120),
    left(p.option, 80),
    p.price,
    greatest(1, least(99, coalesce((elem->>'quantity')::integer, 1)))
  from jsonb_array_elements(p_items) as elem
  join public.products p on p.id = (elem->>'id')::integer and p.is_active = true;

  return jsonb_build_object(
    'requiresPayment', true,
    'orderId', v_order_id,
    'orderNumber', v_order_number,
    'orderName', v_order_name,
    'amount', v_total_amount,
    'totalAmount', v_total_amount,
    'pointsUsed', v_used_points,
    'pointsEarned', v_points_earned
  );
end;
$$;

-- 4. 토스 승인 완료 후 주문 확정 + 포인트 차감/적립 + 등급 갱신 RPC (service_role 전용)
create or replace function public.confirm_paid_order(
  p_order_number text,
  p_payment_key text,
  p_payment_method text,
  p_paid_amount integer
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders%rowtype;
  v_profile public.member_profiles%rowtype;
  v_used_points integer := 0;
  v_points_earned integer := 0;
  v_earn_rate numeric;
  v_next_points integer := 0;
  v_next_total_spent integer := 0;
  v_next_tier text;
  v_email text;
begin
  select * into v_order
  from public.orders
  where order_number = p_order_number
  for update;

  if not found then
    raise exception '주문을 찾을 수 없습니다.';
  end if;

  -- 이미 같은 paymentKey로 확정된 경우 멱등 응답
  if v_order.status = 'confirmed' and v_order.payment_key = p_payment_key then
    return jsonb_build_object(
      'orderNumber', v_order.order_number,
      'pointsEarned', v_order.points_earned,
      'totalAmount', v_order.total_amount,
      'paymentMethod', v_order.payment_method,
      'alreadyConfirmed', true
    );
  end if;

  if v_order.status <> 'pending_payment' then
    raise exception '결제 확정 가능한 상태가 아닙니다. (현재 상태: %)', v_order.status;
  end if;

  if v_order.total_amount <> p_paid_amount then
    raise exception '결제 금액이 주문 금액과 일치하지 않습니다.';
  end if;

  select * into v_profile
  from public.member_profiles
  where id = v_order.user_id
  for update;

  if not found then
    raise exception '회원 정보를 찾을 수 없습니다.';
  end if;

  v_used_points := least(v_profile.points, greatest(0, v_order.points_used));
  v_earn_rate := case when v_profile.total_spent = 0 then 0.05 else 0.01 end;
  v_points_earned := case when v_order.total_amount > 0 then floor(v_order.total_amount * v_earn_rate)::integer else 0 end;

  v_next_points := greatest(0, v_profile.points - v_used_points + v_points_earned);
  v_next_total_spent := v_profile.total_spent + v_order.total_amount;
  v_next_tier := case
    when v_next_total_spent >= 500000 then 'vip'
    when v_next_total_spent >= 200000 then 'gold_dog'
    else 'pooch_club'
  end;

  update public.orders
  set
    status = 'confirmed',
    payment_provider = 'toss',
    payment_key = p_payment_key,
    payment_method = left(trim(coalesce(p_payment_method, '')), 60),
    points_used = v_used_points,
    points_earned = v_points_earned,
    paid_at = now(),
    updated_at = now()
  where id = v_order.id;

  update public.member_profiles
  set
    points = v_next_points,
    total_spent = v_next_total_spent,
    tier = v_next_tier,
    updated_at = now()
  where id = v_order.user_id;

  if v_used_points > 0 then
    insert into public.points_history (user_id, label, amount, type, order_id)
    values (v_order.user_id, '주문 포인트 사용 (' || v_order.order_number || ')', -v_used_points, 'order_redeem', v_order.id);
  end if;

  if v_points_earned > 0 then
    insert into public.points_history (user_id, label, amount, type, order_id)
    values (
      v_order.user_id,
      case when v_profile.total_spent = 0 then '첫 결제 5% 포인트 적립 (' || v_order.order_number || ')' else '구매 1% 포인트 적립 (' || v_order.order_number || ')' end,
      v_points_earned,
      'order_earn',
      v_order.id
    );
  end if;

  select coalesce(email, '') into v_email from auth.users where id = v_order.user_id;

  insert into public.member_contacts (user_id, email, phone, postcode, address, address_detail, updated_at)
  values (
    v_order.user_id,
    v_email,
    v_order.phone,
    v_order.postcode,
    v_order.address,
    v_order.address_detail,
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
    'orderNumber', v_order.order_number,
    'pointsEarned', v_points_earned,
    'totalAmount', v_order.total_amount,
    'paymentMethod', left(trim(coalesce(p_payment_method, '')), 60),
    'alreadyConfirmed', false
  );
end;
$$;

-- 5. 결제 취소 후 주문 취소 + 포인트 환불/회수 + 등급 재계산 RPC (service_role 전용)
create or replace function public.cancel_paid_order_atomic(
  p_order_id uuid,
  p_cancel_reason text default '고객 요청 취소'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders%rowtype;
  v_profile public.member_profiles%rowtype;
  v_next_points integer := 0;
  v_next_total_spent integer := 0;
  v_next_tier text;
begin
  select * into v_order
  from public.orders
  where id = p_order_id
  for update;

  if not found then
    raise exception '주문을 찾을 수 없습니다.';
  end if;

  if v_order.status = 'cancelled' then
    return jsonb_build_object('orderId', v_order.id, 'alreadyCancelled', true);
  end if;

  if v_order.status not in ('confirmed', 'shipped', 'delivered') then
    raise exception '취소할 수 없는 주문 상태입니다. (현재 상태: %)', v_order.status;
  end if;

  select * into v_profile
  from public.member_profiles
  where id = v_order.user_id
  for update;

  if found then
    v_next_points := greatest(0, v_profile.points + v_order.points_used - v_order.points_earned);
    v_next_total_spent := greatest(0, v_profile.total_spent - v_order.total_amount);
    v_next_tier := case
      when v_next_total_spent >= 500000 then 'vip'
      when v_next_total_spent >= 200000 then 'gold_dog'
      else 'pooch_club'
    end;

    update public.member_profiles
    set
      points = v_next_points,
      total_spent = v_next_total_spent,
      tier = v_next_tier,
      updated_at = now()
    where id = v_order.user_id;

    if v_order.points_used > 0 then
      insert into public.points_history (user_id, label, amount, type, order_id)
      values (v_order.user_id, '주문 취소 포인트 환불 (' || v_order.order_number || ')', v_order.points_used, 'order_refund', v_order.id);
    end if;

    if v_order.points_earned > 0 then
      insert into public.points_history (user_id, label, amount, type, order_id)
      values (v_order.user_id, '주문 취소 적립 회수 (' || v_order.order_number || ')', -v_order.points_earned, 'order_refund', v_order.id);
    end if;
  end if;

  update public.orders
  set
    status = 'cancelled',
    cancelled_at = now(),
    cancel_reason = left(trim(coalesce(p_cancel_reason, '고객 요청 취소')), 200),
    updated_at = now()
  where id = v_order.id;

  return jsonb_build_object(
    'orderId', v_order.id,
    'orderNumber', v_order.order_number,
    'alreadyCancelled', false
  );
end;
$$;

-- 6. 권한 설정 (민감 확정/취소 RPC는 service_role만 실행 가능)
grant execute on function public.create_pending_order(jsonb, integer, text, text, text, text, text, text) to authenticated;

revoke all on function public.confirm_paid_order(text, text, text, integer) from public, anon, authenticated;
grant execute on function public.confirm_paid_order(text, text, text, integer) to service_role;

revoke all on function public.cancel_paid_order_atomic(uuid, text) from public, anon, authenticated;
grant execute on function public.cancel_paid_order_atomic(uuid, text) to service_role;
