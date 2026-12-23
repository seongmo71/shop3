import fs from 'node:fs';
import path from 'node:path';

const SITE_ORIGIN = 'https://mung-deuktem.shop';
const SITE_NAME = '멍득템';
const DEFAULT_DESCRIPTION =
  '연어·고구마 그레인 프리 사료부터 부드러운 덴탈 트릿, 산책·위생 용품까지 엄선한 반려견 전문 스토어 멍득템.';

const STATIC_ROUTES = [
  { path: '/', changefreq: 'daily', priority: '1.0' },
  { path: '/shop', changefreq: 'daily', priority: '0.9' },
  { path: '/benefit', changefreq: 'weekly', priority: '0.8' },
  { path: '/guide', changefreq: 'weekly', priority: '0.8' },
  { path: '/support', changefreq: 'monthly', priority: '0.6' },
  { path: '/terms', changefreq: 'yearly', priority: '0.3' },
  { path: '/privacy', changefreq: 'yearly', priority: '0.3' },
  { path: '/refund', changefreq: 'yearly', priority: '0.3' },
];

function normalizeEnv(value) {
  if (!value) return '';
  return String(value).trim().replace(/^['"]|['"]$/g, '').trim();
}

function normalizeSupabaseUrl(value) {
  return normalizeEnv(value)
    .replace(/\/(rest|auth|realtime|storage|functions)\/v\d+\/?$/i, '')
    .replace(/\/+$/, '');
}

function escapeXml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function formatIsoDate(value) {
  if (value) {
    const ms = Date.parse(value);
    if (!Number.isNaN(ms)) return new Date(ms).toISOString().slice(0, 10);
  }
  return new Date().toISOString().slice(0, 10);
}

function formatRfc822Date(value) {
  if (value) {
    const ms = Date.parse(value);
    if (!Number.isNaN(ms)) return new Date(ms).toUTCString();
  }
  return new Date().toUTCString();
}

async function fetchActiveProducts() {
  const url = normalizeSupabaseUrl(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL);
  const key =
    normalizeEnv(process.env.VITE_SUPABASE_PUBLISHABLE_KEY) ||
    normalizeEnv(process.env.VITE_SUPABASE_ANON_KEY) ||
    normalizeEnv(process.env.SUPABASE_ANON_KEY);

  if (!/^https?:\/\/.+/.test(url) || !key) {
    return null;
  }

  const headers = { apikey: key, Accept: 'application/json' };
  if (key.startsWith('eyJ')) {
    headers.Authorization = `Bearer ${key}`;
  }

  try {
    const endpoint =
      `${url}/rest/v1/products` +
      `?select=id,category,name,option,price,description,updated_at` +
      `&is_active=eq.true&order=id.asc&limit=500`;
    const res = await fetch(endpoint, { headers, signal: AbortSignal.timeout(8000) });
    if (!res.ok) {
      console.warn(`[seo] Supabase products fetch skipped (HTTP ${res.status})`);
      return null;
    }
    const rows = await res.json();
    if (!Array.isArray(rows)) return null;
    return rows
      .filter((row) => row && Number.isInteger(Number(row.id)) && Number(row.id) > 0 && String(row.name ?? '').trim())
      .map((row) => ({
        id: Number(row.id),
        category: String(row.category ?? '').trim(),
        name: String(row.name ?? '').trim(),
        option: String(row.option ?? '').trim(),
        price: Math.max(0, Math.floor(Number(row.price ?? 0) || 0)),
        description: String(row.description ?? '').trim(),
        updated_at: typeof row.updated_at === 'string' ? row.updated_at : null,
      }));
  } catch (err) {
    console.warn(`[seo] Supabase products fetch skipped (${err instanceof Error ? err.message : 'error'})`);
    return null;
  }
}

function buildSitemapXml(products) {
  const today = new Date().toISOString().slice(0, 10);
  const urls = [];

  for (const route of STATIC_ROUTES) {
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

function buildRssXml(products) {
  const latestMs = products.reduce((max, item) => {
    const parsed = item.updated_at ? Date.parse(item.updated_at) : NaN;
    return !Number.isNaN(parsed) && parsed > max ? parsed : max;
  }, 0);
  const lastBuildDate = latestMs > 0 ? new Date(latestMs).toUTCString() : new Date().toUTCString();

  const items = products.map((product) => {
    const link = `${SITE_ORIGIN}/product/${product.id}`;
    const descParts = [
      product.category ? `[${product.category}]` : '',
      product.option,
      product.price > 0 ? `${product.price.toLocaleString('ko-KR')}원` : '',
      product.description,
    ]
      .filter(Boolean)
      .join(' · ');

    return (
      `    <item>\n` +
      `      <title>${escapeXml(product.name)}</title>\n` +
      `      <link>${escapeXml(link)}</link>\n` +
      `      <guid isPermaLink="true">${escapeXml(link)}</guid>\n` +
      (product.category ? `      <category>${escapeXml(product.category)}</category>\n` : '') +
      `      <description>${escapeXml(descParts || DEFAULT_DESCRIPTION)}</description>\n` +
      `      <pubDate>${formatRfc822Date(product.updated_at)}</pubDate>\n` +
      `    </item>`
    );
  });

  if (items.length === 0) {
    items.push(
      `    <item>\n` +
        `      <title>${escapeXml('멍득템 전체 상품 스토어')}</title>\n` +
        `      <link>${escapeXml(`${SITE_ORIGIN}/shop`)}</link>\n` +
        `      <guid isPermaLink="true">${escapeXml(`${SITE_ORIGIN}/shop`)}</guid>\n` +
        `      <category>스토어</category>\n` +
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

async function main() {
  const distDir = path.resolve(process.cwd(), 'dist');
  if (!fs.existsSync(distDir)) return;

  const products = await fetchActiveProducts();
  if (!products) {
    console.log('[seo] Using static public/sitemap.xml and public/rss.xml in dist/');
    return;
  }

  fs.writeFileSync(path.join(distDir, 'sitemap.xml'), buildSitemapXml(products), 'utf8');
  fs.writeFileSync(path.join(distDir, 'rss.xml'), buildRssXml(products), 'utf8');
  console.log(`[seo] Generated dist/sitemap.xml and dist/rss.xml with ${products.length} products`);
}

await main();
