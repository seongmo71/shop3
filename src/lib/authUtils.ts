export const USERNAME_AUTH_DOMAIN = 'id.mung-deuktem.shop';
export const USERNAME_REGEX = /^[a-z0-9_]{4,20}$/;

export function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase();
}

export function isValidUsername(raw: string): boolean {
  return USERNAME_REGEX.test(normalizeUsername(raw));
}

export function isValidEmail(raw: string): boolean {
  const value = raw.trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value) && value.length <= 254;
}

export function sanitizePhone(raw: string): string {
  return raw.replace(/[^0-9+\-\s]/g, '').trim().slice(0, 30);
}

export function isValidPhone(raw: string): boolean {
  const digits = raw.replace(/\D/g, '');
  return digits.length >= 9 && digits.length <= 13;
}

export function buildInternalAuthEmail(username: string): string {
  return `${normalizeUsername(username)}@${USERNAME_AUTH_DOMAIN}`;
}

export function isInternalAuthEmail(email?: string | null): boolean {
  if (!email) return false;
  return email.trim().toLowerCase().endsWith(`@${USERNAME_AUTH_DOMAIN}`);
}

export function resolveSignInAuthEmail(identifier: string): string {
  const trimmed = identifier.trim().toLowerCase();
  if (trimmed.includes('@')) {
    return trimmed;
  }
  return buildInternalAuthEmail(trimmed);
}

export function formatAuthAccountLabel(user: {
  email?: string | null;
  user_metadata?: Record<string, unknown>;
}): string {
  const metaUsername =
    typeof user.user_metadata?.username === 'string' ? user.user_metadata.username.trim() : '';
  if (metaUsername) return metaUsername;

  const metaContactEmail =
    typeof user.user_metadata?.contact_email === 'string'
      ? user.user_metadata.contact_email.trim()
      : '';
  if (metaContactEmail) return metaContactEmail;

  if (user.email && !isInternalAuthEmail(user.email)) {
    return user.email;
  }

  return user.email ? user.email.split('@')[0] : '회원';
}
