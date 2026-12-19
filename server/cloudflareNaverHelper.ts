export interface CloudflareNaverEnv {
  NAVER_CLIENT_ID?: string;
  NAVER_CLIENT_SECRET?: string;
  NAVER_STATE_SECRET?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  SUPABASE_URL?: string;
  VITE_SUPABASE_URL?: string;
  APP_URL?: string;
}

export interface CfHandoffPayload {
  tokenHash: string;
  displayName: string;
  phone?: string;
  expiresAt: number;
}

export const STATE_COOKIE_NAME = 'oauth_state_nonce';
export const SESSION_COOKIE_NAME = 'oauth_session';
export const STATE_TTL_MS = 10 * 60 * 1000;
export const HANDOFF_TTL_MS = 2 * 60 * 1000;

export function normalizeEnv(value: string | undefined): string {
  if (!value) return '';
  return value.trim().replace(/^['"]|['"]$/g, '').trim();
}

export function normalizeSupabaseUrl(value: string | undefined): string {
  const cleaned = normalizeEnv(value);
  if (!cleaned) return '';
  return cleaned
    .replace(/\/(rest|auth|realtime|storage|functions)\/v\d+\/?$/i, '')
    .replace(/\/+$/, '');
}

export function getCfMissingEnv(env: CloudflareNaverEnv): string[] {
  const missing: string[] = [];
  if (!normalizeEnv(env.NAVER_CLIENT_ID)) missing.push('NAVER_CLIENT_ID');
  if (!normalizeEnv(env.NAVER_CLIENT_SECRET)) missing.push('NAVER_CLIENT_SECRET');
  const supabaseUrl = normalizeSupabaseUrl(env.SUPABASE_URL || env.VITE_SUPABASE_URL);
  if (!supabaseUrl || !/^https?:\/\/.+/.test(supabaseUrl)) missing.push('VITE_SUPABASE_URL');
  if (!normalizeEnv(env.SUPABASE_SERVICE_ROLE_KEY)) missing.push('SUPABASE_SERVICE_ROLE_KEY');
  return missing;
}

export function getCfAppOrigin(request: Request, env: CloudflareNaverEnv): string {
  const configured = normalizeEnv(env.APP_URL);
  if (configured && /^https?:\/\/.+/.test(configured)) {
    return new URL(configured).origin;
  }
  return new URL(request.url).origin;
}

export function isAllowedCfOrigin(request: Request, env: CloudflareNaverEnv): boolean {
  const origin = request.headers.get('Origin');
  if (!origin) return false;
  try {
    return origin === getCfAppOrigin(request, env);
  } catch {
    return false;
  }
}

export function getCookie(request: Request, name: string): string | undefined {
  const raw = request.headers.get('Cookie');
  if (!raw) return undefined;
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return undefined;
}

export function makeCookieHeader(
  name: string,
  value: string,
  options: { path: string; maxAge: number },
): string {
  return `${name}=${encodeURIComponent(value)}; Path=${options.path}; Max-Age=${options.maxAge}; HttpOnly; Secure; SameSite=None`;
}

export function clearCookieHeader(name: string, path: string): string {
  return makeCookieHeader(name, '', { path, maxAge: 0 });
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(input: string): Uint8Array<ArrayBuffer> {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  const binary = atob(padded + '='.repeat(padLen));
  const buffer = new ArrayBuffer(binary.length);
  const out = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function getCookieSecret(env: CloudflareNaverEnv): string {
  return normalizeEnv(env.NAVER_STATE_SECRET) || normalizeEnv(env.NAVER_CLIENT_SECRET);
}

async function deriveHmacKey(secret: string): Promise<CryptoKey> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(`naver-state-hmac:${secret}`),
  );
  return crypto.subtle.importKey('raw', digest, { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
    'verify',
  ]);
}

async function deriveAesKey(secret: string): Promise<CryptoKey> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(`naver-handoff-aes:${secret}`),
  );
  return crypto.subtle.importKey('raw', digest, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

export function randomHex(byteLength = 32): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function createSignedStateCookie(
  state: string,
  env: CloudflareNaverEnv,
): Promise<string> {
  const secret = getCookieSecret(env);
  const expiresAt = Date.now() + STATE_TTL_MS;
  const data = `${state}.${expiresAt}`;
  const key = await deriveHmacKey(secret);
  const sig = new Uint8Array(
    await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(data)),
  );
  return `${data}.${bytesToBase64Url(sig)}`;
}

export async function verifySignedStateCookie(
  cookieVal: string | undefined,
  incomingState: string | undefined,
  env: CloudflareNaverEnv,
): Promise<boolean> {
  if (!cookieVal || !incomingState) return false;
  const parts = cookieVal.split('.');
  if (parts.length !== 3) return false;
  const [savedState, expiresRaw, sigRaw] = parts;
  const expiresAt = Number(expiresRaw);
  if (!savedState || !Number.isFinite(expiresAt) || expiresAt <= Date.now()) return false;
  if (savedState !== incomingState) return false;
  try {
    const key = await deriveHmacKey(getCookieSecret(env));
    const sigBytes = base64UrlToBytes(sigRaw);
    return crypto.subtle.verify(
      'HMAC',
      key,
      sigBytes,
      new TextEncoder().encode(`${savedState}.${expiresRaw}`),
    );
  } catch {
    return false;
  }
}

export async function encryptHandoffCookie(
  payload: Omit<CfHandoffPayload, 'expiresAt'>,
  env: CloudflareNaverEnv,
): Promise<string> {
  const key = await deriveAesKey(getCookieSecret(env));
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);
  const body: CfHandoffPayload = {
    ...payload,
    expiresAt: Date.now() + HANDOFF_TTL_MS,
  };
  const encrypted = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      key,
      new TextEncoder().encode(JSON.stringify(body)),
    ),
  );
  return `${bytesToBase64Url(iv)}.${bytesToBase64Url(encrypted)}`;
}

export async function decryptHandoffCookie(
  cookieVal: string | undefined,
  env: CloudflareNaverEnv,
): Promise<CfHandoffPayload | null> {
  if (!cookieVal) return null;
  const parts = cookieVal.split('.');
  if (parts.length !== 2) return null;
  try {
    const key = await deriveAesKey(getCookieSecret(env));
    const iv = base64UrlToBytes(parts[0]);
    const ciphertext = base64UrlToBytes(parts[1]);
    const decrypted = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ciphertext);
    const parsed = JSON.parse(new TextDecoder().decode(decrypted)) as Partial<CfHandoffPayload>;
    if (
      typeof parsed.tokenHash !== 'string' ||
      !parsed.tokenHash ||
      typeof parsed.displayName !== 'string' ||
      typeof parsed.expiresAt !== 'number' ||
      parsed.expiresAt <= Date.now()
    ) {
      return null;
    }
    const phone =
      typeof parsed.phone === 'string' && parsed.phone.trim().length >= 8
        ? parsed.phone.replace(/[^0-9+\-\s]/g, '').trim().slice(0, 30)
        : undefined;
    return {
      tokenHash: parsed.tokenHash,
      displayName: parsed.displayName,
      ...(phone ? { phone } : {}),
      expiresAt: parsed.expiresAt,
    };
  } catch {
    return null;
  }
}

export function renderCfCallbackHtml(success: boolean, errorMessage?: string): string {
  const payload = success
    ? { type: 'OAUTH_AUTH_SUCCESS' }
    : {
        type: 'OAUTH_AUTH_ERROR',
        error: (errorMessage || '네이버 로그인에 실패했습니다.').slice(0, 180),
      };
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const statusText = success
    ? '네이버 인증이 완료되었습니다. 창이 자동으로 닫힙니다.'
    : '네이버 인증에 실패했습니다. 이 창을 닫고 다시 시도해 주세요.';

  return `<!doctype html>
<html lang="ko">
  <head><meta charset="utf-8" /><title>네이버 로그인 처리</title></head>
  <body style="font-family: sans-serif; padding: 24px; color: #1C1B19; background: #FAF9F6;">
    <script>
      (function () {
        var msg = ${safeJson};
        if (window.opener) {
          window.opener.postMessage(msg, window.location.origin);
          window.close();
        } else {
          window.location.href = '/';
        }
      })();
    </script>
    <p>${statusText}</p>
  </body>
</html>`;
}

export function sanitizeAvatarUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    // ignore invalid URL
  }
  return undefined;
}
