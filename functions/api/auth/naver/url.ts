import {
  STATE_COOKIE_NAME,
  STATE_TTL_MS,
  createSignedStateCookie,
  getCfAppOrigin,
  getCfMissingEnv,
  makeCookieHeader,
  normalizeEnv,
  randomHex,
  type CloudflareNaverEnv,
} from '../../../../server/cloudflareNaverHelper.ts';

const NAVER_AUTHORIZE_URL = 'https://nid.naver.com/oauth2.0/authorize';

export async function onRequestGet(context: {
  request: Request;
  env: CloudflareNaverEnv;
}): Promise<Response> {
  const { request, env } = context;
  const missing = getCfMissingEnv(env);
  if (missing.length > 0) {
    return Response.json(
      {
        error: `Cloudflare Pages 환경 변수에 다음 값이 설정되지 않았습니다: ${missing.join(', ')}`,
      },
      { status: 500 },
    );
  }

  const clientId = normalizeEnv(env.NAVER_CLIENT_ID);
  const redirectUri = `${getCfAppOrigin(request, env)}/auth/callback`;
  const state = randomHex(32);
  const signedCookie = await createSignedStateCookie(state, env);

  const params = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: redirectUri,
    state,
  });

  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  headers.append(
    'Set-Cookie',
    makeCookieHeader(STATE_COOKIE_NAME, signedCookie, {
      path: '/auth/callback',
      maxAge: Math.floor(STATE_TTL_MS / 1000),
    }),
  );

  return new Response(
    JSON.stringify({ url: `${NAVER_AUTHORIZE_URL}?${params.toString()}` }),
    { status: 200, headers },
  );
}
