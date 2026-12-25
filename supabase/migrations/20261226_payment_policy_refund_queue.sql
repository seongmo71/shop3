-- =====================================================================
-- 6.5 결제·환불 운영 정책 마이그레이션
-- (환불 요청 시각 requested_at, 미결제 24시간 만료 expires_at, 만료 정리 RPC)
-- Supabase Dashboard > SQL Editor에서 실행해 주세요.
-- =====================================================================

-- 1. orders 테이블에 환불 요청 시각 및 미결제 만료 시각 컬럼 추가
alter table public.orders
  add column if not exists requested_at timestamptz;
alter table public.orders
  add column if not exists expires_at timestamptz;

-- 기존 데이터 백필
update public.orders
   set expires_at = created_at + interval '24 hours'
 where status in ('pending_payment', 'payment_failed')
   and expires_at is null;

update public.orders
   set requested_at = updated_at
 where status in ('cancel_requested', 'return_requested')
   and requested_at is null;

create index if not exists idx_orders_refund_queue
  on public.orders (status, requested_at);

create index if not exists idx_orders_stale_pending
  on public.orders (status, expires_at)
  where status in ('pending_payment', 'payment_failed');

-- 2. 신규 결제 대기 주문 생성 시 자동으로 24시간 만료 시각 부여
create or replace function public.set_pending_order_expiry()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.status = 'pending_payment' and new.expires_at is null then
    new.expires_at := coalesce(new.created_at, now()) + interval '24 hours';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_orders_set_expires_at on public.orders;
create trigger trg_orders_set_expires_at
  before insert on public.orders
  for each row
  execute function public.set_pending_order_expiry();

-- 3. 고객 취소 요청 / 교환·반품 신청 RPC: requested_at 자동 기록 (3영업일 기한 기산점)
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
  v_next_status text;
  v_clean_reason text := left(trim(coalesce(p_reason, '')), 300);
begin
  if v_uid is null then
    raise exception '로그인이 필요합니다.';
  end if;

  select * into v_order
    from public.orders
   where id = p_order_id
   for update;

  if not found then
    raise exception '주문을 찾을 수 없습니다.';
  end if;

  if v_order.user_id <> v_uid then
    raise exception '본인 주문만 요청할 수 있습니다.';
  end if;

  if p_action = 'cancel_request' then
    if v_order.status <> 'preparing' then
      raise exception '상품준비중 상태의 주문만 취소 요청이 가능합니다.';
    end if;
    v_next_status := 'cancel_requested';
  elsif p_action = 'return_request' then
    if v_order.status not in ('shipped', 'delivered') then
      raise exception '배송중 또는 배송 완료 상태의 주문만 교환/반품 신청이 가능합니다.';
    end if;
    v_next_status := 'return_requested';
  else
    raise exception '지원하지 않는 요청 유형입니다.';
  end if;

  update public.orders
     set status = v_next_status,
         request_reason = v_clean_reason,
         requested_at = now(),
         updated_at = now()
   where id = v_order.id;

  return jsonb_build_object(
    'orderId', v_order.id,
    'status', v_next_status,
    'requestedAt', now()
  );
end;
$$;

grant execute on function public.request_order_action(uuid, text, text) to authenticated;

-- 4. 미결제(결제 대기)·결제 실패 주문 24시간 경과 자동 만료 RPC (관리자 전용)
create or replace function public.expire_stale_pending_orders()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_role text;
  v_expired_count integer := 0;
begin
  if v_uid is not null then
    select role into v_role from public.member_profiles where id = v_uid;
    if coalesce(v_role, 'member') <> 'admin' then
      raise exception '관리자 권한이 필요합니다.';
    end if;
  end if;

  update public.orders
     set status = 'cancelled',
         request_reason = case
           when coalesce(trim(request_reason), '') = '' then '미결제 24시간 경과 자동 만료'
           else request_reason
         end,
         updated_at = now()
   where status in ('pending_payment', 'payment_failed')
     and coalesce(expires_at, created_at + interval '24 hours') <= now();

  get diagnostics v_expired_count = row_count;
  return v_expired_count;
end;
$$;

grant execute on function public.expire_stale_pending_orders() to authenticated;
