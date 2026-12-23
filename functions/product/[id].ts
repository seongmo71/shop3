import {
  DEFAULT_DESCRIPTION,
  DEFAULT_OG_ALT,
  DEFAULT_OG_IMAGE,
  DEFAULT_TITLE,
  SITE_NAME,
  SITE_ORIGIN,
  buildProductSeoMeta,
  fetchActiveSeoProductById,
  fetchSpaShellHtml,
  injectSeoIntoHtml,
  type CloudflareSeoEnv,
} from '../../server/cloudflareSeoHelper.ts';

export async function onRequestGet(context: {
  request: Request;
  env: CloudflareSeoEnv;
  params: { id?: string };
  next: () => Promise<Response>;
}): Promise<Response> {
  const rawId = String(context.params?.id ?? '').trim();
  const isValidId = /^\d+$/.test(rawId);
  const productId = isValidId ? Number(rawId) : 0;

  const shellRes =
    (await fetchSpaShellHtml(context.request, context.env)) ?? (await context.next());
  const contentType = shellRes.headers.get('content-type') || '';
  if (!contentType.toLowerCase().includes('text/html')) {
    return shellRes;
  }

  const html = await shellRes.text();

  if (!isValidId || !Number.isSafeInteger(productId) || productId <= 0) {
    const updatedHtml = injectSeoIntoHtml(html, {
      title: `상품을 찾을 수 없습니다 | ${SITE_NAME}`,
      description: DEFAULT_DESCRIPTION,
      canonicalUrl: `${SITE_ORIGIN}/shop`,
      ogType: 'website',
      ogImage: DEFAULT_OG_IMAGE,
      ogImageAlt: DEFAULT_OG_ALT,
      robots: 'noindex, nofollow',
    });
    const headers = new Headers(shellRes.headers);
    headers.set('Content-Type', 'text/html; charset=utf-8');
    headers.set('Cache-Control', 'no-store');
    headers.delete('Content-Length');
    return new Response(updatedHtml, { status: 404, headers });
  }

  const { configured, product } = await fetchActiveSeoProductById(context.env, productId);
  const headers = new Headers(shellRes.headers);
  headers.set('Content-Type', 'text/html; charset=utf-8');
  headers.delete('Content-Length');

  if (product) {
    const updatedHtml = injectSeoIntoHtml(html, buildProductSeoMeta(product));
    headers.set('Cache-Control', 'public, max-age=120, s-maxage=300');
    return new Response(updatedHtml, { status: 200, headers });
  }

  if (configured) {
    const updatedHtml = injectSeoIntoHtml(html, {
      title: `상품을 찾을 수 없습니다 | ${SITE_NAME}`,
      description: DEFAULT_DESCRIPTION,
      canonicalUrl: `${SITE_ORIGIN}/shop`,
      ogType: 'website',
      ogImage: DEFAULT_OG_IMAGE,
      ogImageAlt: DEFAULT_OG_ALT,
      robots: 'noindex, nofollow',
    });
    headers.set('Cache-Control', 'public, max-age=60');
    return new Response(updatedHtml, { status: 404, headers });
  }

  // Supabase 환경 변수가 없는 경우 안전한 기본 메타 유지
  const updatedHtml = injectSeoIntoHtml(html, {
    title: DEFAULT_TITLE,
    description: DEFAULT_DESCRIPTION,
    canonicalUrl: `${SITE_ORIGIN}/product/${productId}`,
    ogType: 'product',
    ogImage: DEFAULT_OG_IMAGE,
    ogImageAlt: DEFAULT_OG_ALT,
    robots: 'index, follow',
  });
  headers.set('Cache-Control', 'public, max-age=60');
  return new Response(updatedHtml, { status: 200, headers });
}
