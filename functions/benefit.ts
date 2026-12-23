import { serveStaticRouteSeo, type CloudflareSeoEnv } from '../server/cloudflareSeoHelper.ts';

export async function onRequestGet(context: {
  request: Request;
  env: CloudflareSeoEnv;
  next: () => Promise<Response>;
}): Promise<Response> {
  return serveStaticRouteSeo(context, '/benefit');
}
