-- =====================================================================
-- 개인정보 보호법 제22조의2(아동의 개인정보 보호) 준수 마이그레이션
-- (만 14세 이상 확인 시각 기록 · 생년월일 원문 미저장 최소 수집 원칙)
-- Supabase Dashboard > SQL Editor에서 실행해 주세요.
-- =====================================================================

-- 1. member_profiles 테이블에 만 14세 이상 확인 시각 컬럼 추가 (생년월일 미저장)
alter table public.member_profiles
  add column if not exists age_14_confirmed_at timestamptz;

comment on column public.member_profiles.age_14_confirmed_at is
  '개인정보 보호법 제22조의2에 따른 만 14세 이상 확인 완료 시각 (생년월일 원문 미저장)';

-- 2. 신규 가입 시 전달된 age_14_confirmed_at 메타데이터를 함께 저장하도록 ensure_member_account 갱신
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
  v_age_14_confirmed_at timestamptz;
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
    end,
    case
      when nullif(trim(coalesce(raw_user_meta_data->>'age_14_confirmed_at', '')), '') is not null
        then now()
      else null
    end
  into v_email, v_auth_email, v_provider, v_name, v_username, v_phone, v_terms_agreed_at, v_age_14_confirmed_at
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

  insert into public.member_profiles (
    id,
    display_name,
    username,
    terms_agreed_at,
    age_14_confirmed_at,
    tier,
    points,
    total_spent,
    welcome_bonus_claimed,
    is_withdrawn
  )
  values (
    v_uid,
    v_name,
    v_username,
    v_terms_agreed_at,
    v_age_14_confirmed_at,
    'pooch_club',
    3000,
    0,
    true,
    false
  )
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

-- 3. 소셜 로그인·기존 회원의 만 14세 이상 확인 시각 저장 RPC (본인 계정 전용)
create or replace function public.confirm_age_14_plus()
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_confirmed_at timestamptz;
begin
  if v_uid is null then
    raise exception '로그인이 필요합니다.';
  end if;

  if exists (
    select 1 from public.member_profiles where id = v_uid and is_withdrawn = true
  ) then
    raise exception '탈퇴 처리된 계정입니다.';
  end if;

  update public.member_profiles
     set age_14_confirmed_at = coalesce(age_14_confirmed_at, now()),
         updated_at = now()
   where id = v_uid
  returning age_14_confirmed_at into v_confirmed_at;

  if v_confirmed_at is null then
    raise exception '회원 프로필을 찾을 수 없습니다.';
  end if;

  return v_confirmed_at;
end;
$$;

grant execute on function public.confirm_age_14_plus() to authenticated;
