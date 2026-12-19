import {
  SESSION_COOKIE_NAME,
  clearCookieHeader,
  decryptHandoffCookie,
  getCookie,
  isAllowedCfOrigin,
  type CloudflareNaverEnv,
} from '../../../../server/cloudflareNaverHelper.ts';

export async function onRequestPost(context: {
  request: Request;
  env: CloudflareNaverEnv;
}): Promise<Response> {
  const { request, env } = context;
  if (!isAllowedCfOrigin(request, env)) {
    return Response.json({ error: '허용되지 않은 요청 출처입니다.' }, { status: 403 });
  }

  const handoff = await decryptHandoffCookie(getCookie(request, SESSION_COOKIE_NAME), env);
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  headers.append('Set-Cookie', clearCookieHeader(SESSION_COOKIE_NAME, '/'));

  if (!handoff) {
    return new Response(
      JSON.stringify({ error: '만료되었거나 유효하지 않은 네이버 인증 세션입니다.' }),
      { status: 400, headers },
    );
  }

  return new Response(
    JSON.stringify({
      tokenHash: handoff.tokenHash,
      displayName: handoff.displayName,
      ...(handoff.phone ? { phone: handoff.phone } : {}),
    }),
    { status: 200, headers },
  );
}
