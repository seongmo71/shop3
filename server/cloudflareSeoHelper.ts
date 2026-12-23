export interface CloudflareSeoEnv {
  SUPABASE_URL?: string;
  VITE_SUPABASE_URL?: string;
  SUPABASE_ANON_KEY?: string;
  VITE_SUPABASE_ANON_KEY?: string;
  VITE_SUPABASE_PUBLISHABLE_KEY?: string;
  APP_URL?: string;
  ASSETS?: {
    fetch: (input: Request | string) => Promise<Response>;
  };
}

export interface SeoProduct {
  id: number;
  category: string;
  name: string;
  option: string;
  price: number;
  description: string;
  image: string;
  updated_at?: string | null;
}

export interface RouteSeoMeta {
  title: string;
  description: string;
  canonicalUrl: string;
  ogType: 'website' | 'product';
  ogImage: string;
  ogImageAlt: string;
  robots: string;
  productJsonLd?: Record<string, unknown> | null;
}

export const SITE_ORIGIN = 'https://mung-deuktem.shop';
export const SITE_NAME = '멍득템';
export const DEFAULT_TITLE = '멍득템 | 반려견 프리미엄 사료·간식·케어 스토어';
export const DEFAULT_DESCRIPTION =
  '연어·고구마 그레인 프리 사료부터 부드러운 덴탈 트릿, 산책·위생 용품까지 엄선한 반려견 전문 스토어 멍득템. 신규 가입 시 즉시 사용 가능한 3,000P를 드립니다.';
export const DEFAULT_OG_IMAGE = `${SITE_ORIGIN}/images/site/og_banner.jpg`;
export const DEFAULT_OG_ALT = '멍득템 매장 내부와 쇼핑백을 멘 반려견';
const PRODUCT_JSON_LD_ID = 'mung-product-jsonld';

export interface StaticRouteSeoEntry {
  path: string;
  title: string;
  description: string;
  changefreq: 'daily' | 'weekly' | 'monthly' | 'yearly';
  priority: string;
}

export const STATIC_PUBLIC_ROUTES: StaticRouteSeoEntry[] = [
  {
    path: '/',
    title: DEFAULT_TITLE,
    description: DEFAULT_DESCRIPTION,
    changefreq: 'daily',
    priority: '1.0',
  },
  {
    path: '/shop',
    title: `전체 상품 스토어 | ${SITE_NAME}`,
    description:
      '사료, 간식, 위생, 놀이, 의류까지 반려견을 위한 멍득템 전체 상품을 카테고리별로 살펴보세요.',
    changefreq: 'daily',
    priority: '0.9',
  },
  {
    path: '/benefit',
    title: `멤버십 혜택 및 적립금 | ${SITE_NAME}`,
    description:
      '신규 가입 3,000P 즉시 적립과 등급별 무료배송·추가 적립 혜택을 멍득템 멤버십에서 확인하세요.',
    changefreq: 'weekly',
    priority: '0.8',
  },
  {
    path: '/guide',
    title: `반려견 케어 가이드 | ${SITE_NAME}`,
    description:
      '영양 급여 기준, 실내 노즈워크, 계절별 산책 팁 등 반려견과 건강하게 생활하는 케어 가이드를 확인하세요.',
    changefreq: 'weekly',
    priority: '0.8',
  },
  {
    path: '/support',
    title: `고객센터 · 공지 · Q&A | ${SITE_NAME}`,
    description:
      '멍득템 공지사항, 자주 묻는 질문(FAQ), 배송·상품 1:1 문의를 빠르고 편리하게 확인하세요.',
    changefreq: 'monthly',
    priority: '0.6',
  },
  {
    path: '/terms',
    title: `이용약관 | ${SITE_NAME}`,
    description: '멍득템 온라인 스토어 서비스 이용약관 안내 페이지입니다.',
    changefreq: 'yearly',
    priority: '0.3',
  },
  {
    path: '/privacy',
    title: `개인정보처리방침 | ${SITE_NAME}`,
    description: '멍득템 온라인 스토어 개인정보처리방침 안내 페이지입니다.',
    changefreq: 'yearly',
    priority: '0.3',
  },
  {
    path: '/refund',
    title: `교환 및 환불 정책 | ${SITE_NAME}`,
    description: '멍득템 주문 취소, 교환, 반품 및 환불 절차 안내 페이지입니다.',
    changefreq: 'yearly',
    priority: '0.3',
  },
];

function normalizeEnv(value: string | undefined): string {
  if (!value) return '';
  return value.trim().replace(/^['"]|['"]$/g, '').trim();
}

function normalizeSupabaseUrl(value: string | undefined): string {
  const cleaned = normalizeEnv(value);
  if (!cleaned) return '';
  return cleaned
    .replace(/\/(rest|auth|realtime|storage|functions)\/v\d+\/?$/i, '')
    .replace(/\/+$/, '');
}

export function getSupabasePublicConfig(env: CloudflareSeoEnv): {
  url: string;
  key: string;
} | null {
  const url = normalizeSupabaseUrl(env.SUPABASE_URL || env.VITE_SUPABASE_URL);
  const key =
    normalizeEnv(env.VITE_SUPABASE_PUBLISHABLE_KEY) ||
    normalizeEnv(env.VITE_SUPABASE_ANON_KEY) ||
    normalizeEnv(env.SUPABASE_ANON_KEY);

  if (!/^https?:\/\/.+/.test(url) || !key) {
    return null;
  }
  return { url, key };
}

function buildSupabaseHeaders(key: string): HeadersInit {
  const headers: Record<string, string> = {
    apikey: key,
    Accept: 'application/json',
  };
  // 기존 JWT anon 키(eyJ...)는 Authorization 헤더도 함께 전달하고,
  // 신규 sb_publishable_ 키는 apikey 헤더만 전달해 양쪽 모두 호환되게 처리
  if (key.startsWith('eyJ')) {
    headers.Authorization = `Bearer ${key}`;
  }
  return headers;
}

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function escapeHtmlText(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function escapeJsonLdForScript(data: Record<string, unknown>): string {
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

export function toAbsoluteUrl(rawUrl: string | undefined | null, fallback = DEFAULT_OG_IMAGE): string {
  const trimmed = (rawUrl ?? '').trim();
  if (!trimmed) return fallback;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (trimmed.startsWith('//')) return fallback;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) return fallback;
  const normalized = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  return `${SITE_ORIGIN}${normalized}`;
}

function mapSeoProductRow(row: Record<string, unknown>): SeoProduct | null {
  const id = Number(row.id);
  const name = String(row.name ?? '').trim();
  if (!Number.isInteger(id) || id <= 0 || !name) return null;
  return {
    id,
    category: String(row.category ?? '').trim(),
    name,
    option: String(row.option ?? '').trim(),
    price: Math.max(0, Math.floor(Number(row.price ?? 0) || 0)),
    description: String(row.description ?? '').trim(),
    image: String(row.image ?? '').trim(),
    updated_at: typeof row.updated_at === 'string' ? row.updated_at : null,
  };
}

export async function fetchActiveSeoProducts(env: CloudflareSeoEnv): Promise<SeoProduct[]> {
  const config = getSupabasePublicConfig(env);
  if (!config) return [];

  try {
    const endpoint =
      `${config.url}/rest/v1/products` +
      `?select=id,category,name,option,price,description,image,updated_at` +
      `&is_active=eq.true&order=id.asc&limit=500`;
    const response = await fetch(endpoint, {
      method: 'GET',
      headers: buildSupabaseHeaders(config.key),
      signal: AbortSignal.timeout(4000),
    });
    if (!response.ok) return [];

    const rows = (await response.json()) as unknown;
    if (!Array.isArray(rows)) return [];
    return rows
      .map((item) =>
        item && typeof item === 'object' ? mapSeoProductRow(item as Record<string, unknown>) : null,
      )
      .filter((item): item is SeoProduct => item !== null);
  } catch {
    return [];
  }
}

export async function fetchActiveSeoProductById(
  env: CloudflareSeoEnv,
  productId: number,
): Promise<{ configured: boolean; product: SeoProduct | null }> {
  const config = getSupabasePublicConfig(env);
  if (!config) return { configured: false, product: null };

  try {
    const endpoint =
      `${config.url}/rest/v1/products` +
      `?select=id,category,name,option,price,description,image,updated_at` +
      `&id=eq.${productId}&is_active=eq.true&limit=1`;
    const response = await fetch(endpoint, {
      method: 'GET',
      headers: buildSupabaseHeaders(config.key),
      signal: AbortSignal.timeout(4000),
    });
    if (!response.ok) return { configured: false, product: null };

    const rows = (await response.json()) as unknown;
    if (!Array.isArray(rows) || rows.length === 0) {
      return { configured: true, product: null };
    }
    const first = rows[0];
    const mapped =
      first && typeof first === 'object'
        ? mapSeoProductRow(first as Record<string, unknown>)
        : null;
    return { configured: true, product: mapped };
  } catch {
    return { configured: false, product: null };
  }
}

function formatIsoDate(value?: string | null): string {
  if (value) {
    const ms = Date.parse(value);
    if (!Number.isNaN(ms)) {
      return new Date(ms).toISOString().slice(0, 10);
    }
  }
  return new Date().toISOString().slice(0, 10);
}

function formatRfc822Date(value?: string | null): string {
  if (value) {
    const ms = Date.parse(value);
    if (!Number.isNaN(ms)) {
      return new Date(ms).toUTCString();
    }
  }
  return new Date().toUTCString();
}

export function buildSitemapXml(products: SeoProduct[]): string {
  const today = new Date().toISOString().slice(0, 10);
  const urls: string[] = [];

  for (const route of STATIC_PUBLIC_ROUTES) {
    urls.push(
      `  <url>\n` +
        `    <loc>${escapeXml(`${SITE_ORIGIN}${route.path}`)}</loc>\n` +
        `    <lastmod>${today}</lastmod>\n` +
        `    <changefreq>${route.changefreq}</changefreq>\n` +
        `    <priority>${route.priority}</priority>\n` +
        `  </url>`,
    );
  }

  for (const product of products) {
    urls.push(
      `  <url>\n` +
        `    <loc>${escapeXml(`${SITE_ORIGIN}/product/${product.id}`)}</loc>\n` +
        `    <lastmod>${formatIsoDate(product.updated_at)}</lastmod>\n` +
        `    <changefreq>weekly</changefreq>\n` +
        `    <priority>0.8</priority>\n` +
        `  </url>`,
    );
  }

  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    `${urls.join('\n')}\n` +
    `</urlset>\n`
  );
}

export function buildRssXml(products: SeoProduct[]): string {
  const latestMs = products.reduce((max, item) => {
    const parsed = item.updated_at ? Date.parse(item.updated_at) : NaN;
    return !Number.isNaN(parsed) && parsed > max ? parsed : max;
  }, 0);
  const lastBuildDate = latestMs > 0 ? new Date(latestMs).toUTCString() : new Date().toUTCString();

  const items: string[] = [];

  for (const product of products) {
    const link = `${SITE_ORIGIN}/product/${product.id}`;
    const descParts = [
      product.category ? `[${product.category}]` : '',
      product.option,
      product.price > 0 ? `${product.price.toLocaleString('ko-KR')}원` : '',
      product.description,
    ]
      .filter(Boolean)
      .join(' · ');

    items.push(
      `    <item>\n` +
        `      <title>${escapeXml(product.name)}</title>\n` +
        `      <link>${escapeXml(link)}</link>\n` +
        `      <guid isPermaLink="true">${escapeXml(link)}</guid>\n` +
        (product.category ? `      <category>${escapeXml(product.category)}</category>\n` : '') +
        `      <description>${escapeXml(descParts || DEFAULT_DESCRIPTION)}</description>\n` +
        `      <pubDate>${formatRfc822Date(product.updated_at)}</pubDate>\n` +
        `    </item>`,
    );
  }

  // 상품 데이터가 비어 있을 때도 네이버가 정상 RSS로 인식하도록 대표 채널 아이템 포함
  if (items.length === 0) {
    items.push(
      `    <item>\n` +
        `      <title>${escapeXml(DEFAULT_TITLE)}</title>\n` +
        `      <link>${escapeXml(`${SITE_ORIGIN}/shop`)}</link>\n` +
        `      <guid isPermaLink="true">${escapeXml(`${SITE_ORIGIN}/shop`)}</guid>\n` +
        `      <description>${escapeXml(DEFAULT_DESCRIPTION)}</description>\n` +
        `      <pubDate>${lastBuildDate}</pubDate>\n` +
        `    </item>`,
    );
  }

  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">\n` +
    `  <channel>\n` +
    `    <title>${escapeXml(SITE_NAME)}</title>\n` +
    `    <link>${escapeXml(`${SITE_ORIGIN}/`)}</link>\n` +
    `    <atom:link href="${escapeXml(`${SITE_ORIGIN}/rss.xml`)}" rel="self" type="application/rss+xml" />\n` +
    `    <description>${escapeXml(DEFAULT_DESCRIPTION)}</description>\n` +
    `    <language>ko</language>\n` +
    `    <lastBuildDate>${lastBuildDate}</lastBuildDate>\n` +
    `${items.join('\n')}\n` +
    `  </channel>\n` +
    `</rss>\n`
  );
}

function replaceMetaByAttr(
  html: string,
  attr: 'name' | 'property',
  key: string,
  content: string,
): string {
  const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(
    `<meta\\b[^>]*\\b${attr}\\s*=\\s*["']${escapedKey}["'][^>]*\\/?>`,
    'i',
  );
  const replacementTag = `<meta ${attr}="${key}" content="${escapeHtmlAttr(content)}" />`;
  if (pattern.test(html)) {
    return html.replace(pattern, () => replacementTag);
  }
  return html.replace(/<\/head>/i, () => `    ${replacementTag}\n  </head>`);
}

function replaceCanonical(html: string, href: string): string {
  const pattern = /<link\b[^>]*\brel\s*=\s*["']canonical["'][^>]*\/?>/i;
  const replacementTag = `<link rel="canonical" href="${escapeHtmlAttr(href)}" />`;
  if (pattern.test(html)) {
    return html.replace(pattern, () => replacementTag);
  }
  return html.replace(/<\/head>/i, () => `    ${replacementTag}\n  </head>`);
}

export function injectSeoIntoHtml(html: string, meta: RouteSeoMeta): string {
  let out = html;

  const titlePattern = /<title\b[^>]*>[\s\S]*?<\/title>/i;
  const titleTag = `<title>${escapeHtmlText(meta.title)}</title>`;
  out = titlePattern.test(out)
    ? out.replace(titlePattern, () => titleTag)
    : out.replace(/<\/head>/i, () => `    ${titleTag}\n  </head>`);

  out = replaceMetaByAttr(out, 'name', 'description', meta.description);
  out = replaceMetaByAttr(out, 'name', 'robots', meta.robots);
  out = replaceCanonical(out, meta.canonicalUrl);
  out = replaceMetaByAttr(out, 'property', 'og:type', meta.ogType);
  out = replaceMetaByAttr(out, 'property', 'og:url', meta.canonicalUrl);
  out = replaceMetaByAttr(out, 'property', 'og:title', meta.title);
  out = replaceMetaByAttr(out, 'property', 'og:description', meta.description);
  out = replaceMetaByAttr(out, 'property', 'og:image', meta.ogImage);
  out = replaceMetaByAttr(out, 'property', 'og:image:alt', meta.ogImageAlt);
  out = replaceMetaByAttr(out, 'name', 'twitter:title', meta.title);
  out = replaceMetaByAttr(out, 'name', 'twitter:description', meta.description);
  out = replaceMetaByAttr(out, 'name', 'twitter:image', meta.ogImage);
  out = replaceMetaByAttr(out, 'name', 'twitter:image:alt', meta.ogImageAlt);

  if (meta.productJsonLd) {
    const jsonLdScript =
      `<script id="${PRODUCT_JSON_LD_ID}" type="application/ld+json">` +
      escapeJsonLdForScript(meta.productJsonLd) +
      `</script>`;
    out = out.replace(/<\/head>/i, () => `    ${jsonLdScript}\n  </head>`);
  }

  return out;
}

export async function fetchSpaShellHtml(
  request: Request,
  env: CloudflareSeoEnv,
): Promise<Response | null> {
  if (!env.ASSETS || typeof env.ASSETS.fetch !== 'function') {
    return null;
  }
  const rootUrl = new URL('/', request.url);
  const res = await env.ASSETS.fetch(new Request(rootUrl.toString(), { method: 'GET' }));
  if (!res.ok) return null;
  return res;
}

export async function serveStaticRouteSeo(
  context: {
    request: Request;
    env: CloudflareSeoEnv;
    next: () => Promise<Response>;
  },
  routePath: string,
): Promise<Response> {
  const reqUrl = new URL(context.request.url);
  const entry =
    STATIC_PUBLIC_ROUTES.find((item) => item.path === routePath) ?? STATIC_PUBLIC_ROUTES[0];

  let title = entry.title;
  let description = entry.description;
  let canonicalUrl = `${SITE_ORIGIN}${entry.path}`;

  if (routePath === '/shop') {
    const category = reqUrl.searchParams.get('category')?.trim();
    if (category && category.length <= 40) {
      title = `${category} 전체 상품 | ${SITE_NAME}`;
      description = `멍득템에서 엄선한 반려견 ${category} 상품을 한눈에 비교하고 합리적인 가격으로 만나보세요.`;
      canonicalUrl = `${SITE_ORIGIN}/shop?category=${encodeURIComponent(category)}`;
    }
  }

  const shellRes = (await fetchSpaShellHtml(context.request, context.env)) ?? (await context.next());
  const contentType = shellRes.headers.get('content-type') || '';
  if (!contentType.toLowerCase().includes('text/html')) {
    return shellRes;
  }

  const html = await shellRes.text();
  const updatedHtml = injectSeoIntoHtml(html, {
    title,
    description,
    canonicalUrl,
    ogType: 'website',
    ogImage: DEFAULT_OG_IMAGE,
    ogImageAlt: DEFAULT_OG_ALT,
    robots: 'index, follow',
  });

  const headers = new Headers(shellRes.headers);
  headers.set('Content-Type', 'text/html; charset=utf-8');
  headers.set('Cache-Control', 'public, max-age=120, s-maxage=300');
  headers.delete('Content-Length');
  return new Response(updatedHtml, { status: 200, headers });
}

export function buildProductSeoMeta(product: SeoProduct): RouteSeoMeta {
  const canonicalUrl = `${SITE_ORIGIN}/product/${product.id}`;
  const description = (
    product.description ||
    [product.category, product.option].filter(Boolean).join(' · ') ||
    DEFAULT_DESCRIPTION
  ).slice(0, 155);
  const imageUrl = toAbsoluteUrl(product.image, DEFAULT_OG_IMAGE);

  return {
    title: `${product.name} | ${SITE_NAME}`,
    description,
    canonicalUrl,
    ogType: 'product',
    ogImage: imageUrl,
    ogImageAlt: product.name,
    robots: 'index, follow',
    productJsonLd: {
      '@context': 'https://schema.org',
      '@type': 'Product',
      name: product.name,
      image: [imageUrl],
      description,
      category: product.category || undefined,
      sku: `MUNG-${product.id}`,
      brand: {
        '@type': 'Brand',
        name: SITE_NAME,
      },
      offers: {
        '@type': 'Offer',
        url: canonicalUrl,
        priceCurrency: 'KRW',
        price: String(product.price),
        availability: 'https://schema.org/InStock',
      },
    },
  };
}
