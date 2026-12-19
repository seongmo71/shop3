import 'dotenv/config';
import crypto from 'node:crypto';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import express from 'express';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { createServer as createViteServer } from 'vite';
import {
  SESSION_COOKIE_NAME,
  STATE_COOKIE_NAME,
  consumeNaverHandoff,
  consumeOAuthState,
  createOAuthState,
  deleteNaverHandoff,
  getRedirectUri,
  hasNaverHandoff,
  isAllowedRequestOrigin,
  normalizeEnvValue,
  normalizeSupabaseUrl,
  renderOAuthCallbackHtml,
  saveNaverHandoff,
} from './server/oauthHelpers.ts';

const NAVER_AUTHORIZE_URL = 'https://nid.naver.com/oauth2.0/authorize';
const NAVER_TOKEN_URL = 'https://nid.naver.com/oauth2.0/token';
const NAVER_PROFILE_URL = 'https://openapi.naver.com/v1/nid/me';

const app = express();
// Trust reverse proxy so Secure SameSite=None cookies emit correctly behind Nginx TLS termination.
app.set('trust proxy', 1);
app.use(express.json());
app.use(cookieParser());

const BASE_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: '/',
};

const STATE_COOKIE_BASE = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: '/auth/callback',
};

function getNaverConfig() {
  return {
    clientId: normalizeEnvValue(process.env['NAVER_CLIENT_ID']),
    clientSecret: normalizeEnvValue(process.env['NAVER_CLIENT_SECRET']),
  };
}

function getSupabaseAdmin(): SupabaseClient | null {
  const supabaseUrl = normalizeSupabaseUrl(
    process.env['SUPABASE_URL'] || process.env['VITE_SUPABASE_URL'],
  );
  const serviceRoleKey = normalizeEnvValue(process.env['SUPABASE_SERVICE_ROLE_KEY']);
  if (!supabaseUrl || !/^https?:\/\/.+/.test(supabaseUrl) || !serviceRoleKey) {
    return null;
  }
  return createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

function sanitizeAvatarUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    // ignore invalid avatar URL
  }
  return undefined;
}

function sanitizePhone(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const cleaned = raw.replace(/[^0-9+\-\s]/g, '').trim().slice(0, 30);
  return cleaned.length >= 8 ? cleaned : undefined;
}

// 1. Return Naver OAuth authorization URL and set browser-bound CSRF state nonce cookie
app.get('/api/auth/naver/url', (_req, res) => {
  const { clientId, clientSecret } = getNaverConfig();
  const missing: string[] = [];
  if (!clientId) missing.push('NAVER_CLIENT_ID');
  if (!clientSecret) missing.push('NAVER_CLIENT_SECRET');

  const supabaseUrl = normalizeSupabaseUrl(
    process.env['SUPABASE_URL'] || process.env['VITE_SUPABASE_URL'],
  );
  const serviceRoleKey = normalizeEnvValue(process.env['SUPABASE_SERVICE_ROLE_KEY']);
  if (!supabaseUrl || !/^https?:\/\/.+/.test(supabaseUrl)) missing.push('VITE_SUPABASE_URL');
  if (!serviceRoleKey) missing.push('SUPABASE_SERVICE_ROLE_KEY');

  if (missing.length > 0) {
    res.status(500).json({
      error: `AI Studio Settings > Secrets에 다음 환경 변수가 설정되지 않았습니다: ${missing.join(', ')}`,
    });
    return;
  }

  const { state, nonce } = createOAuthState();
  res.cookie(STATE_COOKIE_NAME, nonce, {
    ...STATE_COOKIE_BASE,
    maxAge: 10 * 60 * 1000,
  });

  const params = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: getRedirectUri('/auth/callback'),
    state,
  });

  res.setHeader('Cache-Control', 'no-store');
  res.json({ url: `${NAVER_AUTHORIZE_URL}?${params.toString()}` });
});

// 2. Naver OAuth callback - register BOTH with and without trailing slash
app.get(['/auth/callback', '/auth/callback/'], async (req, res) => {
  const error = typeof req.query['error'] === 'string' ? req.query['error'] : undefined;
  const errorDescription =
    typeof req.query['error_description'] === 'string'
      ? req.query['error_description']
      : undefined;
  const code = typeof req.query['code'] === 'string' ? req.query['code'] : undefined;
  const state = typeof req.query['state'] === 'string' ? req.query['state'] : undefined;
  const stateNonce = req.cookies?.[STATE_COOKIE_NAME] as string | undefined;

  res.clearCookie(STATE_COOKIE_NAME, STATE_COOKIE_BASE);

  if (error || !code || !state || !consumeOAuthState(state, stateNonce)) {
    res
      .status(400)
      .type('html')
      .send(renderOAuthCallbackHtml(false, errorDescription || error || '잘못된 OAuth 요청 상태입니다.'));
    return;
  }

  const { clientId, clientSecret } = getNaverConfig();
  const supabaseAdmin = getSupabaseAdmin();
  if (!clientId || !clientSecret || !supabaseAdmin) {
    res
      .status(500)
      .type('html')
      .send(renderOAuthCallbackHtml(false, '서버의 네이버 로그인 환경 변수가 설정되지 않았습니다.'));
    return;
  }

  try {
    const tokenResp = await fetch(NAVER_TOKEN_URL, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: clientId,
        client_secret: clientSecret,
        code,
        state,
        redirect_uri: getRedirectUri('/auth/callback'),
      }),
    });

    const tokenData = (await tokenResp.json()) as {
      access_token?: string;
      error?: string;
      error_description?: string;
    };

    if (!tokenResp.ok || !tokenData.access_token) {
      throw new Error(tokenData.error_description || tokenData.error || '네이버 토큰 발급에 실패했습니다.');
    }

    const profileResp = await fetch(NAVER_PROFILE_URL, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${tokenData.access_token}`,
        Accept: 'application/json',
      },
    });

    const profilePayload = (await profileResp.json()) as {
      resultcode?: string;
      message?: string;
      response?: {
        id?: string;
        email?: string;
        name?: string;
        nickname?: string;
        mobile?: string;
        profile_image?: string;
      };
    };

    if (!profileResp.ok || profilePayload.resultcode !== '00' || !profilePayload.response) {
      throw new Error(profilePayload.message || '네이버 회원 정보를 불러오지 못했습니다.');
    }

    const naverUser = profilePayload.response;
    const email = typeof naverUser.email === 'string' ? naverUser.email.trim().toLowerCase() : '';
    const naverId = typeof naverUser.id === 'string' ? naverUser.id.trim() : '';

    if (!email || !naverId) {
      res
        .status(400)
        .type('html')
        .send(
          renderOAuthCallbackHtml(
            false,
            '네이버 개발자 센터의 제공 정보에서 회원이메일(필수)을 허용해 주세요.',
          ),
        );
      return;
    }

    const displayNameRaw =
      (typeof naverUser.name === 'string' && naverUser.name.trim()) ||
      (typeof naverUser.nickname === 'string' && naverUser.nickname.trim()) ||
      email.split('@')[0];
    const displayName = displayNameRaw.slice(0, 60);
    const phone = sanitizePhone(naverUser.mobile);
    const avatarUrl = sanitizeAvatarUrl(naverUser.profile_image);

    const baseMetadata = {
      full_name: displayName,
      name: displayName,
      ...(phone ? { phone } : {}),
      ...(avatarUrl ? { avatar_url: avatarUrl } : {}),
      naver_id: naverId,
      login_provider: 'naver',
    };

    let linkResult = await supabaseAdmin.auth.admin.generateLink({
      type: 'magiclink',
      email,
      options: { data: baseMetadata },
    });

    if (linkResult.error) {
      const createRes = await supabaseAdmin.auth.admin.createUser({
        email,
        email_confirm: true,
        user_metadata: baseMetadata,
      });
      if (createRes.error && !createRes.error.message.toLowerCase().includes('already')) {
        throw new Error(createRes.error.message);
      }
      linkResult = await supabaseAdmin.auth.admin.generateLink({
        type: 'magiclink',
        email,
      });
    }

    const hashedToken = linkResult.data?.properties?.hashed_token;
    const linkedUser = linkResult.data?.user;
    if (linkResult.error || !hashedToken || !linkedUser) {
      throw new Error(linkResult.error?.message || 'Supabase 로그인 토큰 생성에 실패했습니다.');
    }

    // Populate display name / phone / confirm email without altering privileged app_metadata or role.
    const existingMeta = (linkedUser.user_metadata ?? {}) as Record<string, unknown>;
    if (!linkedUser.email_confirmed_at || !existingMeta['full_name'] || (phone && !existingMeta['phone'])) {
      await supabaseAdmin.auth.admin.updateUserById(linkedUser.id, {
        email_confirm: true,
        user_metadata: {
          ...existingMeta,
          full_name: existingMeta['full_name'] || displayName,
          name: existingMeta['name'] || displayName,
          ...(phone && !existingMeta['phone'] ? { phone } : {}),
          ...(avatarUrl && !existingMeta['avatar_url'] ? { avatar_url: avatarUrl } : {}),
          naver_id: existingMeta['naver_id'] || naverId,
        },
      });
    }

    const sessionId = crypto.randomBytes(32).toString('hex');
    saveNaverHandoff(sessionId, {
      tokenHash: hashedToken,
      email,
      displayName,
      ...(phone ? { phone } : {}),
    });

    res.cookie(SESSION_COOKIE_NAME, sessionId, {
      ...BASE_COOKIE_OPTIONS,
      maxAge: 2 * 60 * 1000,
    });

    res.type('html').send(renderOAuthCallbackHtml(true));
  } catch (err) {
    console.error('Naver OAuth callback error:', err instanceof Error ? err.message : 'unknown');
    // Avoid 502/503/504 because AI Studio's proxy intercepts them with warmup.html.
    res
      .status(500)
      .type('html')
      .send(renderOAuthCallbackHtml(false, '네이버 로그인 처리 중 오류가 발생했습니다.'));
  }
});

// 3. Check whether a completed Naver OAuth handoff is waiting (fallback if popup opener was severed)
app.get('/api/auth/naver/status', (req, res) => {
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  res.json({ pending: hasNaverHandoff(sid) });
});

// 4. Consume the single-use Supabase OTP tokenHash over same-origin POST with strict Origin check
app.post('/api/auth/naver/exchange', (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    res.status(403).json({ error: '허용되지 않은 요청 출처입니다.' });
    return;
  }

  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  res.clearCookie(SESSION_COOKIE_NAME, BASE_COOKIE_OPTIONS);

  const handoff = consumeNaverHandoff(sid);
  if (!handoff) {
    res.status(400).json({ error: '만료되었거나 유효하지 않은 네이버 인증 세션입니다.' });
    return;
  }

  res.json({
    tokenHash: handoff.tokenHash,
    displayName: handoff.displayName,
    ...(handoff.phone ? { phone: handoff.phone } : {}),
  });
});

// 5. Clear any pending OAuth handoff cookie with strict Origin CSRF protection
app.post('/api/auth/logout', (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  deleteNaverHandoff(sid);
  res.clearCookie(SESSION_COOKIE_NAME, BASE_COOKIE_OPTIONS);
  res.json({ ok: true });
});

async function startServer() {
  const port = Number(process.env['PORT'] || 3000);
  if (process.env['NODE_ENV'] !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve('dist');
    app.use(express.static(distPath));
    app.get(/.*/, (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${port}`);
  });
}

startServer();
