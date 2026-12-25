-- =====================================================================
-- 회원 계정 보안 · 법적 준수 마이그레이션
-- (회원 탈퇴 소프트 딜리트·익명화, 5년 분리 보관, 탈퇴 후 90일 재가입 제한 해시)
-- Supabase Dashboard > SQL Editor에서 실행해 주세요.
-- =====================================================================

-- 1. member_profiles 탈퇴 상태·분리 보관 기한 컬럼 추가
alter table public.member_profiles
  add column if not exists is_withdrawn boolean not null default false;
alter table public.member_profiles
  add column if not exists withdrawn_at timestamptz;
alter table public.member_profiles
  add column if not exists retention_until timestamptz;

-- 2. points_history type 체크 제약에 탈퇴 포인트 소멸 유형 추가
do $$
begin
  alter table public.points_history drop constraint if exists points_history_type_check;
  alter table public.points_history
    add constraint points_history_type_check
    check (
      type in (
        'signup_bonus',
        'order_redeem',
        'order_earn',
        'admin_adjust',
        'order_refund',
        'withdrawal_forfeit'
      )
    );
end $$;

-- 3. 탈퇴 계정 90일 재가입 제한 해시 테이블 (원문 이메일/소셜 ID 미보관)
create table if not exists public.withdrawn_account_blocks (
  id uuid primary key default gen_random_uuid(),
  identifier_type text not null check (identifier_type in ('email', 'username', 'social_uid')),
  identifier_hash text not null,
  provider text not null default 'email',
  blocked_until timestamptz not null,
  created_at timestamptz not null default now()
);

create unique index if not exists idx_withdrawn_account_blocks_unique
  on public.withdrawn_account_blocks (identifier_type, identifier_hash);

create index if not exists idx_withdrawn_account_blocks_until
  on public.withdrawn_account_blocks (blocked_until);

alter table public.withdrawn_account_blocks enable row level security;
-- 외부 직접 조회/수정/삭제 전면 차단 (SECURITY DEFINER RPC로만 접근)

-- 4. 식별자 정규화 후 SHA-256 해시 생성 헬퍼 (내부 전용)
create or replace function public.hash_account_identifier(p_value text)
returns text
language sql
immutable
strict
set search_path = public
as $$
  select encode(sha256(convert_to(lower(trim(p_value)), 'UTF8')), 'hex');
$$;

revoke all on function public.hash_account_identifier(text) from public, anon, authenticated;

-- 5. 아이디 중복 확인 RPC (90일 재가입 제한 아이디 포함)
create or replace function public.check_username_available(p_username text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_norm text := lower(trim(coalesce(p_username, '')));
begin
  if v_norm !~ '^[a-z0-9_]{4,20}$' then
    return false;
  end if;

  if exists (
    select 1 from public.member_profiles where lower(username) = v_norm
  ) then
    return false;
  end if;

  if exists (
    select 1 from public.withdrawn_account_blocks
    where identifier_type = 'username'
      and identifier_hash = public.hash_account_identifier(v_norm)
      and blocked_until > now()
  ) then
    return false;
  end if;

  return true;
end;
$$;

grant execute on function public.check_username_available(text) to anon, authenticated;

-- 6. 재가입 허용 여부 확인 RPC (해시 비교만 수행, 회원 개인정보 미노출)
create or replace function public.check_rejoin_allowed(
  p_email text default null,
  p_username text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
  v_username text := lower(trim(coalesce(p_username, '')));
  v_blocked_until timestamptz;
begin
  if v_email <> '' and v_email not like '%@id.mung-deuktem.shop' then
    select max(blocked_until)
      into v_blocked_until
      from public.withdrawn_account_blocks
     where identifier_type = 'email'
       and identifier_hash = public.hash_account_identifier(v_email)
       and blocked_until > now();
  end if;

  if v_blocked_until is null and v_username <> '' then
    select max(blocked_until)
      into v_blocked_until
      from public.withdrawn_account_blocks
     where identifier_type = 'username'
       and identifier_hash = public.hash_account_identifier(v_username)
       and blocked_until > now();
  end if;

  if v_blocked_until is not null then
    return jsonb_build_object(
      'allowed', false,
      'blockedUntil', v_blocked_until
    );
  end if;

  return jsonb_build_object(
    'allowed', true,
    'blockedUntil', null
  );
end;
$$;

grant execute on function public.check_rejoin_allowed(text, text) to anon, authenticated;

-- 7. 회원 초기화 시 탈퇴 완료 계정의 재진입 차단 및 90일 제한 소셜 계정 방어
create or replace function public.ensure_member_account(p_display_name text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_auth_email text;
  v_provider text;
  v_name text;
  v_username text;
  v_phone text;
  v_terms_agreed_at timestamptz;
  v_is_withdrawn boolean;
  v_blocked_until timestamptz;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  perform pg_advisory_xact_lock(hashtext(v_uid::text));

  select is_withdrawn
    into v_is_withdrawn
    from public.member_profiles
   where id = v_uid;

  if found then
    if coalesce(v_is_withdrawn, false) then
      raise exception '탈퇴 처리된 계정입니다. 탈퇴 후 90일간 동일 계정으로 재가입 및 이용이 제한됩니다.';
    end if;
    return;
  end if;

  select
    coalesce(
      nullif(trim(raw_user_meta_data->>'contact_email'), ''),
      email,
      'member@mung-deuktem.co.kr'
    ),
    lower(trim(coalesce(email, ''))),
    coalesce(
      nullif(trim(raw_user_meta_data->>'login_provider'), ''),
      nullif(trim(raw_app_meta_data->>'provider'), ''),
      'email'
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
  into v_email, v_auth_email, v_provider, v_name, v_username, v_phone, v_terms_agreed_at
  from auth.users
  where id = v_uid;

  -- 탈퇴 후 90일 제한 검증 (소셜 계정 포함)
  select max(blocked_until)
    into v_blocked_until
    from public.withdrawn_account_blocks
   where blocked_until > now()
     and (
       (identifier_type = 'social_uid' and identifier_hash = public.hash_account_identifier(v_uid::text))
       or (v_email <> '' and v_email not like '%@id.mung-deuktem.shop' and identifier_type = 'email' and identifier_hash = public.hash_account_identifier(v_email))
       or (v_auth_email <> '' and v_auth_email not like '%@id.mung-deuktem.shop' and identifier_type = 'email' and identifier_hash = public.hash_account_identifier(v_auth_email))
       or (v_username is not null and identifier_type = 'username' and identifier_hash = public.hash_account_identifier(v_username))
     );

  if v_blocked_until is not null then
    raise exception '탈퇴 후 90일간 동일 이메일 또는 소셜 계정으로 재가입할 수 없습니다. (해제 예정일: %)', to_char(v_blocked_until at time zone 'Asia/Seoul', 'YYYY-MM-DD');
  end if;

  insert into public.member_profiles (id, display_name, username, terms_agreed_at, tier, points, total_spent, welcome_bonus_claimed, is_withdrawn)
  values (v_uid, v_name, v_username, v_terms_agreed_at, 'pooch_club', 3000, 0, true, false)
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

-- 8. 아이디 기반 회원의 연락용 이메일 업데이트 RPC (비밀번호 재인증 완료 후 호출)
create or replace function public.update_member_contact_email(p_email text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_clean text := lower(trim(coalesce(p_email, '')));
begin
  if v_uid is null then
    raise exception '로그인이 필요합니다.';
  end if;

  if v_clean = '' or v_clean !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or v_clean like '%@id.mung-deuktem.shop' then
    raise exception '올바른 이메일 주소를 입력해 주세요.';
  end if;

  if exists (
    select 1 from public.member_profiles where id = v_uid and is_withdrawn = true
  ) then
    raise exception '탈퇴한 계정은 정보를 수정할 수 없습니다.';
  end if;

  insert into public.member_contacts (user_id, email, updated_at)
  values (v_uid, v_clean, now())
  on conflict (user_id)
  do update set email = excluded.email, updated_at = now();
end;
$$;

grant execute on function public.update_member_contact_email(text) to authenticated;

-- 9. 회원 탈퇴 RPC: 진행 중 주문 차단 + 익명화/소프트 딜리트 + 5년 분리 보관 + 90일 재가입 제한 해시
create or replace function public.withdraw_member_account(p_reason text default '')
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.member_profiles%rowtype;
  v_contact_email text := '';
  v_auth_email text := '';
  v_meta_email text := '';
  v_provider text := 'email';
  v_active_order_count integer := 0;
  v_blocked_until timestamptz := now() + interval '90 days';
  v_retention_until timestamptz := now() + interval '5 years';
  v_clean_reason text := left(trim(coalesce(p_reason, '')), 200);
begin
  if v_uid is null then
    raise exception '로그인이 필요합니다.';
  end if;

  perform pg_advisory_xact_lock(hashtext(v_uid::text));

  select * into v_profile
    from public.member_profiles
   where id = v_uid
   for update;

  if not found then
    raise exception '회원 프로필을 찾을 수 없습니다.';
  end if;

  if coalesce(v_profile.is_withdrawn, false) then
    raise exception '이미 탈퇴 처리된 계정입니다.';
  end if;

  -- 진행 중인 주문 또는 취소·반품 신청 건 확인 (서버 강제 차단)
  select count(*)
    into v_active_order_count
    from public.orders
   where user_id = v_uid
     and status in ('confirmed', 'preparing', 'cancel_requested', 'shipped', 'return_requested');

  if v_active_order_count > 0 then
    raise exception '진행 중인 주문 또는 취소·반품 건(%건)이 있어 탈퇴할 수 없습니다. 모든 처리가 완료된 후 다시 시도해 주세요.', v_active_order_count;
  end if;

  select coalesce(email, '')
    into v_contact_email
    from public.member_contacts
   where user_id = v_uid;

  select
    lower(trim(coalesce(email, ''))),
    lower(trim(coalesce(raw_user_meta_data->>'contact_email', ''))),
    coalesce(
      nullif(trim(raw_user_meta_data->>'login_provider'), ''),
      nullif(trim(raw_app_meta_data->>'provider'), ''),
      'email'
    )
    into v_auth_email, v_meta_email, v_provider
    from auth.users
   where id = v_uid;

  -- 탈퇴 후 90일 재가입 제한 해시 저장 (원문 미보관)
  if v_contact_email <> '' and lower(trim(v_contact_email)) not like '%@id.mung-deuktem.shop' then
    insert into public.withdrawn_account_blocks (identifier_type, identifier_hash, provider, blocked_until)
    values ('email', public.hash_account_identifier(v_contact_email), v_provider, v_blocked_until)
    on conflict (identifier_type, identifier_hash)
    do update set blocked_until = greatest(public.withdrawn_account_blocks.blocked_until, excluded.blocked_until),
                  provider = excluded.provider;
  end if;

  if v_meta_email <> '' and v_meta_email not like '%@id.mung-deuktem.shop' then
    insert into public.withdrawn_account_blocks (identifier_type, identifier_hash, provider, blocked_until)
    values ('email', public.hash_account_identifier(v_meta_email), v_provider, v_blocked_until)
    on conflict (identifier_type, identifier_hash)
    do update set blocked_until = greatest(public.withdrawn_account_blocks.blocked_until, excluded.blocked_until),
                  provider = excluded.provider;
  end if;

  if v_auth_email <> '' and v_auth_email not like '%@id.mung-deuktem.shop' then
    insert into public.withdrawn_account_blocks (identifier_type, identifier_hash, provider, blocked_until)
    values ('email', public.hash_account_identifier(v_auth_email), v_provider, v_blocked_until)
    on conflict (identifier_type, identifier_hash)
    do update set blocked_until = greatest(public.withdrawn_account_blocks.blocked_until, excluded.blocked_until),
                  provider = excluded.provider;
  end if;

  if v_profile.username is not null and trim(v_profile.username) <> '' then
    insert into public.withdrawn_account_blocks (identifier_type, identifier_hash, provider, blocked_until)
    values ('username', public.hash_account_identifier(v_profile.username), v_provider, v_blocked_until)
    on conflict (identifier_type, identifier_hash)
    do update set blocked_until = greatest(public.withdrawn_account_blocks.blocked_until, excluded.blocked_until),
                  provider = excluded.provider;
  end if;

  insert into public.withdrawn_account_blocks (identifier_type, identifier_hash, provider, blocked_until)
  values ('social_uid', public.hash_account_identifier(v_uid::text), v_provider, v_blocked_until)
  on conflict (identifier_type, identifier_hash)
  do update set blocked_until = greatest(public.withdrawn_account_blocks.blocked_until, excluded.blocked_until),
                provider = excluded.provider;

  -- 잔여 포인트 소멸 이력 기록 (거래 보존 원장 유지)
  if coalesce(v_profile.points, 0) > 0 then
    insert into public.points_history (user_id, label, amount, type)
    values (
      v_uid,
      case when v_clean_reason <> '' then '회원 탈퇴 포인트 소멸 (' || v_clean_reason || ')' else '회원 탈퇴 포인트 소멸' end,
      -v_profile.points,
      'withdrawal_forfeit'
    );
  end if;

  -- member_profiles 익명화 + 소프트 딜리트 (5년 분리 보관 기한 설정)
  update public.member_profiles
     set display_name = '탈퇴한 회원',
         username = null,
         points = 0,
         tier = 'pooch_club',
         role = 'member',
         is_withdrawn = true,
         withdrawn_at = now(),
         retention_until = v_retention_until,
         updated_at = now()
   where id = v_uid;

  -- 개인 연락처·배송지 정보 즉시 비식별 삭제
  update public.member_contacts
     set email = '',
         phone = '',
         postcode = '',
         address = '',
         address_detail = '',
         updated_at = now()
   where user_id = v_uid;

  -- 찜 목록 즉시 삭제 (거래·결제·포인트 원장 orders/order_items/points_history는 5년 보존)
  delete from public.wishlist_items where user_id = v_uid;

  return jsonb_build_object(
    'withdrawn', true,
    'blockedUntil', v_blocked_until,
    'retentionUntil', v_retention_until
  );
end;
$$;

grant execute on function public.withdraw_member_account(text) to authenticated;

-- 10. 만료된 재가입 제한 해시 정리용 함수 (관리자/스케줄러 수동 실행 가능)
create or replace function public.purge_expired_withdrawn_blocks()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_deleted integer := 0;
begin
  delete from public.withdrawn_account_blocks
   where blocked_until <= now();
  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;

revoke all on function public.purge_expired_withdrawn_blocks() from public, anon, authenticated;
