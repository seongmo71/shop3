import {
  buildSitemapXml,
  fetchActiveSeoProducts,
  type CloudflareSeoEnv,
} from '../server/cloudflareSeoHelper.ts';

export async function onRequestGet(context: { env: CloudflareSeoEnv }): Promise<Response> {
  const products = await fetchActiveSeoProducts(context.env);
  const xml = buildSitemapXml(products);

  return new Response(xml, {
    status: 200,
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, max-age=300, s-maxage=900',
    },
  });
}
