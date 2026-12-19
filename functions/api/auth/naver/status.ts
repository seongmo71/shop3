import {
  SESSION_COOKIE_NAME,
  decryptHandoffCookie,
  getCookie,
  type CloudflareNaverEnv,
} from '../../../../server/cloudflareNaverHelper.ts';

export async function onRequestGet(context: {
  request: Request;
  env: CloudflareNaverEnv;
}): Promise<Response> {
  const handoff = await decryptHandoffCookie(
    getCookie(context.request, SESSION_COOKIE_NAME),
    context.env,
  );
  return Response.json(
    { pending: Boolean(handoff) },
    { status: 200, headers: { 'Cache-Control': 'no-store' } },
  );
}
