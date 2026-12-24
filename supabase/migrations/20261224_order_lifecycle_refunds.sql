-- =====================================================================
-- 주문 상태 확장(상품준비중/취소요청/교환·반품신청) 및 부분 환불 마이그레이션
-- Supabase Dashboard > SQL Editor에서 실행해 주세요.
-- =====================================================================

-- 1. orders 테이블 환불 금액·요청 사유 컬럼 추가
alter table public.orders add column if not exists refunded_amount integer not null default 0;
alter table public.orders add column if not exists request_reason text not null default '';

do $$
begin
  alter table public.orders drop constraint if exists orders_status_check;
  alter table public.orders
    add constraint orders_status_check
    check (
      status in (
        'pending_payment',
        'payment_failed',
        'confirmed',
        'preparing',
        'cancel_requested',
        'shipped',
        'delivered',
        'return_requested',
        'cancelled'
      )
    );

  alter table public.orders drop constraint if exists orders_refunded_amount_check;
  alter table public.orders
    add constraint orders_refunded_amount_check
    check (refunded_amount >= 0);
end $$;

-- 2. 고객 전용 RPC: 취소 요청(preparing -> cancel_requested) / 교환·반품 신청(shipped|delivered -> return_requested)
create or replace function public.request_order_action(
  p_order_id uuid,
  p_action text,
  p_reason text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_order public.orders%rowtype;
  v_safe_reason text := left(trim(coalesce(p_reason, '')), 200);
  v_next_status text;
begin
  if v_uid is null then
    raise exception '로그인이 필요합니다.';
  end if;

  select * into v_order
  from public.orders
  where id = p_order_id
    and user_id = v_uid
  for update;

  if not found then
    raise exception '주문을 찾을 수 없습니다.';
  end if;

  if p_action = 'cancel_request' then
    if v_order.status <> 'preparing' then
      raise exception '상품준비중 상태의 주문만 취소 요청할 수 있습니다.';
    end if;
    v_next_status := 'cancel_requested';
    if v_safe_reason = '' then
      v_safe_reason := '고객 취소 요청';
    end if;
  elsif p_action = 'return_request' then
    if v_order.status not in ('shipped', 'delivered') then
      raise exception '배송중 또는 배송완료 상태의 주문만 교환/반품 신청할 수 있습니다.';
    end if;
    v_next_status := 'return_requested';
    if v_safe_reason = '' then
      v_safe_reason := '고객 교환/반품 신청';
    end if;
  else
    raise exception '올바르지 않은 요청 유형입니다.';
  end if;

  update public.orders
  set
    status = v_next_status,
    request_reason = v_safe_reason,
    updated_at = now()
  where id = v_order.id;

  return jsonb_build_object(
    'orderId', v_order.id,
    'status', v_next_status,
    'requestReason', v_safe_reason
  );
end;
$$;

-- 3. 관리자 전용 주문 상태 변경 RPC 확장 (preparing, cancel_requested, return_requested 포함)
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

  if p_status not in ('confirmed', 'preparing', 'cancel_requested', 'shipped', 'delivered', 'return_requested', 'cancelled') then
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

-- 4. 전액 취소 RPC 확장 (preparing/cancel_requested/return_requested 상태 지원 + refunded_amount 기록)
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
  v_remaining_amount integer := 0;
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
    return jsonb_build_object('orderId', v_order.id, 'alreadyCancelled', true, 'refundedAmount', v_order.refunded_amount);
  end if;

  if v_order.status not in ('confirmed', 'preparing', 'cancel_requested', 'shipped', 'delivered', 'return_requested') then
    raise exception '취소할 수 없는 주문 상태입니다. (현재 상태: %)', v_order.status;
  end if;

  v_remaining_amount := greatest(0, v_order.total_amount - coalesce(v_order.refunded_amount, 0));

  select * into v_profile
  from public.member_profiles
  where id = v_order.user_id
  for update;

  if found then
    v_next_points := greatest(0, v_profile.points + v_order.points_used - v_order.points_earned);
    v_next_total_spent := greatest(0, v_profile.total_spent - v_remaining_amount);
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
    refunded_amount = v_order.total_amount,
    cancelled_at = now(),
    cancel_reason = left(trim(coalesce(p_cancel_reason, '고객 요청 취소')), 200),
    updated_at = now()
  where id = v_order.id;

  return jsonb_build_object(
    'orderId', v_order.id,
    'orderNumber', v_order.order_number,
    'status', 'cancelled',
    'refundedAmount', v_order.total_amount,
    'alreadyCancelled', false
  );
end;
$$;

-- 5. 부분 취소(일부 금액 환불) RPC (service_role 전용)
create or replace function public.partial_refund_order_atomic(
  p_order_id uuid,
  p_refund_amount integer,
  p_cancel_reason text default '부분 환불'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders%rowtype;
  v_profile public.member_profiles%rowtype;
  v_new_refunded integer;
  v_next_status text;
  v_clawback_points integer := 0;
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

  if v_order.status not in ('confirmed', 'preparing', 'cancel_requested', 'shipped', 'delivered', 'return_requested') then
    raise exception '부분 환불할 수 없는 주문 상태입니다.';
  end if;

  if p_refund_amount is null or p_refund_amount <= 0 or (coalesce(v_order.refunded_amount, 0) + p_refund_amount) > v_order.total_amount then
    raise exception '환불 금액이 남은 결제 금액을 초과합니다.';
  end if;

  v_new_refunded := coalesce(v_order.refunded_amount, 0) + p_refund_amount;
  v_next_status := case when v_new_refunded >= v_order.total_amount then 'cancelled' else v_order.status end;

  select * into v_profile
  from public.member_profiles
  where id = v_order.user_id
  for update;

  if found then
    if v_order.total_amount > 0 and v_order.points_earned > 0 then
      v_clawback_points := least(
        v_order.points_earned,
        floor((v_order.points_earned::numeric * p_refund_amount::numeric) / v_order.total_amount::numeric)::integer
      );
    end if;

    v_next_points := greatest(0, v_profile.points - v_clawback_points);
    v_next_total_spent := greatest(0, v_profile.total_spent - p_refund_amount);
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

    if v_clawback_points > 0 then
      insert into public.points_history (user_id, label, amount, type, order_id)
      values (v_order.user_id, '부분 환불 적립 회수 (' || v_order.order_number || ')', -v_clawback_points, 'order_refund', v_order.id);
    end if;
  end if;

  update public.orders
  set
    status = v_next_status,
    refunded_amount = v_new_refunded,
    cancel_reason = left(trim(coalesce(p_cancel_reason, '부분 환불')), 200),
    cancelled_at = case when v_next_status = 'cancelled' then now() else cancelled_at end,
    updated_at = now()
  where id = v_order.id;

  return jsonb_build_object(
    'orderId', v_order.id,
    'orderNumber', v_order.order_number,
    'status', v_next_status,
    'refundedAmount', v_new_refunded,
    'partial', v_next_status <> 'cancelled'
  );
end;
$$;

-- 6. 권한 설정
grant execute on function public.request_order_action(uuid, text, text) to authenticated;
grant execute on function public.admin_update_order_status(uuid, text, text) to authenticated;

revoke all on function public.cancel_paid_order_atomic(uuid, text) from public, anon, authenticated;
grant execute on function public.cancel_paid_order_atomic(uuid, text) to service_role;

revoke all on function public.partial_refund_order_atomic(uuid, integer, text) from public, anon, authenticated;
grant execute on function public.partial_refund_order_atomic(uuid, integer, text) to service_role;
