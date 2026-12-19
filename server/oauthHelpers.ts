import crypto from 'node:crypto';

const STATE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const MAX_PENDING_STATES = 1000;
const HANDOFF_TTL_MS = 2 * 60 * 1000; // 2 minutes (single-use Supabase OTP token hash handoff)
const MAX_PENDING_HANDOFFS = 1000;

interface PendingStateEntry {
  nonceHash: string;
  expiresAt: number;
}

export interface PendingNaverHandoff {
  tokenHash: string;
  email: string;
  displayName: string;
  phone?: string;
  expiresAt: number;
}

const globalStore = globalThis as typeof globalThis & {
  __naverOauthPendingStates?: Map<string, PendingStateEntry>;
  __naverOauthPendingHandoffs?: Map<string, PendingNaverHandoff>;
};

const pendingStates = (globalStore.__naverOauthPendingStates ??= new Map());
const pendingHandoffs = (globalStore.__naverOauthPendingHandoffs ??= new Map());

export const STATE_COOKIE_NAME = 'oauth_state_nonce';
export const SESSION_COOKIE_NAME = 'oauth_session';

export function getAppUrl(): string {
  const raw = (process.env['APP_URL'] || 'http://localhost:3000').trim();
  return raw.replace(/\/+$/, '');
}

export function getExpectedOrigin(): string {
  return new URL(getAppUrl()).origin;
}

export function isAllowedRequestOrigin(originHeader: string | undefined): boolean {
  if (!originHeader) return false;
  try {
    return originHeader === getExpectedOrigin();
  } catch {
    return false;
  }
}

export function getRedirectUri(callbackPath = '/auth/callback'): string {
  return `${getAppUrl()}${callbackPath}`;
}

export function normalizeEnvValue(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim().replace(/^['"]|['"]$/g, '').trim();
}

export function normalizeSupabaseUrl(value: unknown): string {
  const cleaned = normalizeEnvValue(value);
  if (!cleaned) return '';
  return cleaned
    .replace(/\/(rest|auth|realtime|storage|functions)\/v\d+\/?$/i, '')
    .replace(/\/+$/, '');
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function createOAuthState(): { state: string; nonce: string } {
  const now = Date.now();
  for (const [key, entry] of pendingStates.entries()) {
    if (entry.expiresAt <= now) pendingStates.delete(key);
  }
  while (pendingStates.size >= MAX_PENDING_STATES) {
    const oldestKey = pendingStates.keys().next().value;
    if (!oldestKey) break;
    pendingStates.delete(oldestKey);
  }
  const state = crypto.randomBytes(32).toString('hex');
  const nonce = crypto.randomBytes(32).toString('hex');
  pendingStates.set(state, {
    nonceHash: sha256Hex(nonce),
    expiresAt: now + STATE_TTL_MS,
  });
  return { state, nonce };
}

export function consumeOAuthState(
  incomingState: string | undefined,
  cookieNonce: string | undefined,
): boolean {
  if (!incomingState || !cookieNonce) return false;
  const entry = pendingStates.get(incomingState);
  if (!entry) return false;
  pendingStates.delete(incomingState); // Single-use
  if (entry.expiresAt <= Date.now()) return false;

  const expectedBuf = Buffer.from(entry.nonceHash, 'utf8');
  const actualBuf = Buffer.from(sha256Hex(cookieNonce), 'utf8');
  return (
    expectedBuf.length === actualBuf.length &&
    crypto.timingSafeEqual(expectedBuf, actualBuf)
  );
}

export function saveNaverHandoff(
  sessionId: string,
  payload: Omit<PendingNaverHandoff, 'expiresAt'>,
): void {
  const now = Date.now();
  for (const [key, entry] of pendingHandoffs.entries()) {
    if (entry.expiresAt <= now) pendingHandoffs.delete(key);
  }
  while (pendingHandoffs.size >= MAX_PENDING_HANDOFFS) {
    const oldestKey = pendingHandoffs.keys().next().value;
    if (!oldestKey) break;
    pendingHandoffs.delete(oldestKey);
  }
  pendingHandoffs.set(sessionId, {
    ...payload,
    expiresAt: now + HANDOFF_TTL_MS,
  });
}

export function hasNaverHandoff(sessionId: string | undefined): boolean {
  if (!sessionId) return false;
  const entry = pendingHandoffs.get(sessionId);
  if (!entry) return false;
  if (entry.expiresAt <= Date.now()) {
    pendingHandoffs.delete(sessionId);
    return false;
  }
  return true;
}

export function consumeNaverHandoff(sessionId: string | undefined): PendingNaverHandoff | null {
  if (!sessionId) return null;
  const entry = pendingHandoffs.get(sessionId);
  if (!entry) return null;
  pendingHandoffs.delete(sessionId); // Single-use
  if (entry.expiresAt <= Date.now()) return null;
  return entry;
}

export function deleteNaverHandoff(sessionId: string | undefined): void {
  if (sessionId) pendingHandoffs.delete(sessionId);
}

export function renderOAuthCallbackHtml(success: boolean, errorMessage?: string): string {
  const payload = success
    ? { type: 'OAUTH_AUTH_SUCCESS' }
    : { type: 'OAUTH_AUTH_ERROR', error: (errorMessage || '네이버 로그인에 실패했습니다.').slice(0, 180) };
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
