import {
  HANDOFF_TTL_MS,
  SESSION_COOKIE_NAME,
  STATE_COOKIE_NAME,
  clearCookieHeader,
  encryptHandoffCookie,
  getCfAppOrigin,
  getCfMissingEnv,
  getCookie,
  makeCookieHeader,
  normalizeEnv,
  normalizeSupabaseUrl,
  renderCfCallbackHtml,
  sanitizeAvatarUrl,
  verifySignedStateCookie,
  type CloudflareNaverEnv,
} from '../../server/cloudflareNaverHelper.ts';

const NAVER_TOKEN_URL = 'https://nid.naver.com/oauth2.0/token';
const NAVER_PROFILE_URL = 'https://openapi.naver.com/v1/nid/me';

function htmlResponse(status: number, success: boolean, errorMessage?: string, extraCookies: string[] = []): Response {
  const headers = new Headers({
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  headers.append('Set-Cookie', clearCookieHeader(STATE_COOKIE_NAME, '/auth/callback'));
  for (const cookie of extraCookies) {
    headers.append('Set-Cookie', cookie);
  }
  return new Response(renderCfCallbackHtml(success, errorMessage), { status, headers });
}

interface GoTrueLinkResponse {
  id?: string;
  email_confirmed_at?: string | null;
  user_metadata?: Record<string, unknown>;
  hashed_token?: string;
  properties?: { hashed_token?: string };
  user?: {
    id?: string;
    email_confirmed_at?: string | null;
    user_metadata?: Record<string, unknown>;
  };
  msg?: string;
  error_description?: string;
  message?: string;
}

async function generateMagicLink(
  supabaseUrl: string,
  serviceRoleKey: string,
  email: string,
  metadata?: Record<string, unknown>,
): Promise<{ ok: boolean; data: GoTrueLinkResponse }> {
  const res = await fetch(`${supabaseUrl}/auth/v1/admin/generate_link`, {
    method: 'POST',
    headers: {
      apikey: serviceRoleKey,
      Authorization: `Bearer ${serviceRoleKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      type: 'magiclink',
      email,
      ...(metadata ? { data: metadata } : {}),
    }),
  });
  const data = (await res.json()) as GoTrueLinkResponse;
  return { ok: res.ok, data };
}

export async function onRequestGet(context: {
  request: Request;
  env: CloudflareNaverEnv;
}): Promise<Response> {
  const { request, env } = context;
  const reqUrl = new URL(request.url);
  const error = reqUrl.searchParams.get('error') || undefined;
  const errorDescription = reqUrl.searchParams.get('error_description') || undefined;
  const code = reqUrl.searchParams.get('code') || undefined;
  const state = reqUrl.searchParams.get('state') || undefined;
  const stateCookie = getCookie(request, STATE_COOKIE_NAME);

  if (error || !code || !state || !(await verifySignedStateCookie(stateCookie, state, env))) {
    return htmlResponse(400, false, errorDescription || error || '잘못된 OAuth 요청 상태입니다.');
  }

  const missing = getCfMissingEnv(env);
  if (missing.length > 0) {
    return htmlResponse(500, false, '서버의 네이버 로그인 환경 변수가 설정되지 않았습니다.');
  }

  const clientId = normalizeEnv(env.NAVER_CLIENT_ID);
  const clientSecret = normalizeEnv(env.NAVER_CLIENT_SECRET);
  const supabaseUrl = normalizeSupabaseUrl(env.SUPABASE_URL || env.VITE_SUPABASE_URL);
  const serviceRoleKey = normalizeEnv(env.SUPABASE_SERVICE_ROLE_KEY);
  const redirectUri = `${getCfAppOrigin(request, env)}/auth/callback`;

  try {
    const tokenResp = await fetch(NAVER_TOKEN_URL, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: clientId,
        client_secret: clientSecret,
        code,
        state,
        redirect_uri: redirectUri,
      }),
    });

    const tokenData = (await tokenResp.json()) as {
      access_token?: string;
      error?: string;
      error_description?: string;
    };
    if (!tokenResp.ok || !tokenData.access_token) {
      throw new Error(tokenData.error_description || tokenData.error || '네이버 토큰 발급 실패');
    }

    const profileResp = await fetch(NAVER_PROFILE_URL, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${tokenData.access_token}`,
        Accept: 'application/json',
      },
    });
    const profilePayload = (await profileResp.json()) as {
      resultcode?: string;
      message?: string;
      response?: {
        id?: string;
        email?: string;
        name?: string;
        nickname?: string;
        mobile?: string;
        profile_image?: string;
      };
    };
    if (!profileResp.ok || profilePayload.resultcode !== '00' || !profilePayload.response) {
      throw new Error(profilePayload.message || '네이버 회원 정보 조회 실패');
    }

    const naverUser = profilePayload.response;
    const email = typeof naverUser.email === 'string' ? naverUser.email.trim().toLowerCase() : '';
    const naverId = typeof naverUser.id === 'string' ? naverUser.id.trim() : '';
    if (!email || !naverId) {
      return htmlResponse(
        400,
        false,
        '네이버 개발자 센터의 제공 정보에서 회원이메일(필수)을 허용해 주세요.',
      );
    }

    const displayName = (
      (typeof naverUser.name === 'string' && naverUser.name.trim()) ||
      (typeof naverUser.nickname === 'string' && naverUser.nickname.trim()) ||
      email.split('@')[0]
    ).slice(0, 60);
    const rawMobile = typeof naverUser.mobile === 'string' ? naverUser.mobile.replace(/[^0-9+\-\s]/g, '').trim().slice(0, 30) : '';
    const phone = rawMobile.length >= 8 ? rawMobile : undefined;
    const avatarUrl = sanitizeAvatarUrl(naverUser.profile_image);
    const baseMetadata = {
      full_name: displayName,
      name: displayName,
      ...(phone ? { phone } : {}),
      ...(avatarUrl ? { avatar_url: avatarUrl } : {}),
      naver_id: naverId,
      login_provider: 'naver',
    };

    let linkResult = await generateMagicLink(supabaseUrl, serviceRoleKey, email, baseMetadata);
    if (!linkResult.ok) {
      await fetch(`${supabaseUrl}/auth/v1/admin/users`, {
        method: 'POST',
        headers: {
          apikey: serviceRoleKey,
          Authorization: `Bearer ${serviceRoleKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email,
          email_confirm: true,
          user_metadata: baseMetadata,
        }),
      });
      linkResult = await generateMagicLink(supabaseUrl, serviceRoleKey, email);
    }

    const hashedToken = linkResult.data.properties?.hashed_token || linkResult.data.hashed_token;
    const linkedUser = linkResult.data.user || linkResult.data;
    if (!linkResult.ok || !hashedToken) {
      throw new Error(linkResult.data.msg || linkResult.data.message || 'Supabase 세션 생성 실패');
    }

    const existingMeta = linkedUser.user_metadata ?? {};
    if (linkedUser.id && (!linkedUser.email_confirmed_at || !existingMeta['full_name'] || (phone && !existingMeta['phone']))) {
      await fetch(`${supabaseUrl}/auth/v1/admin/users/${encodeURIComponent(linkedUser.id)}`, {
        method: 'PUT',
        headers: {
          apikey: serviceRoleKey,
          Authorization: `Bearer ${serviceRoleKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email_confirm: true,
          user_metadata: {
            ...existingMeta,
            full_name: existingMeta['full_name'] || displayName,
            name: existingMeta['name'] || displayName,
            ...(phone && !existingMeta['phone'] ? { phone } : {}),
            ...(avatarUrl && !existingMeta['avatar_url'] ? { avatar_url: avatarUrl } : {}),
            naver_id: existingMeta['naver_id'] || naverId,
          },
        }),
      });
    }

    const encrypted = await encryptHandoffCookie(
      { tokenHash: hashedToken, displayName, ...(phone ? { phone } : {}) },
      env,
    );
    const sessionCookie = makeCookieHeader(SESSION_COOKIE_NAME, encrypted, {
      path: '/',
      maxAge: Math.floor(HANDOFF_TTL_MS / 1000),
    });
    return htmlResponse(200, true, undefined, [sessionCookie]);
  } catch {
    return htmlResponse(500, false, '네이버 로그인 처리 중 오류가 발생했습니다.');
  }
}
