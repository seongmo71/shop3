import {
  buildRssXml,
  fetchActiveSeoProducts,
  type CloudflareSeoEnv,
} from '../server/cloudflareSeoHelper.ts';

export async function onRequestGet(context: { env: CloudflareSeoEnv }): Promise<Response> {
  const products = await fetchActiveSeoProducts(context.env);
  const xml = buildRssXml(products);

  return new Response(xml, {
    status: 200,
    headers: {
      'Content-Type': 'application/rss+xml; charset=utf-8',
      'Cache-Control': 'public, max-age=300, s-maxage=900',
    },
  });
}
