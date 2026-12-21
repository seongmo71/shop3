export const MAX_BADGE_COUNT = 8;
export const MAX_BADGE_STRING_LENGTH = 120;

export const PRESET_BADGES = ['추천', 'BEST', 'NEW', 'SALE 50%', '무료배송', '한정판'] as const;

export function parseBadges(raw?: string | null): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  const result: string[] = [];

  for (const part of raw.split(',')) {
    const clean = part.trim();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    result.push(clean);
    if (result.length >= MAX_BADGE_COUNT) break;
  }

  return result;
}

export function formatBadges(badges: string[]): string {
  return parseBadges(badges.join(', ')).join(', ').slice(0, MAX_BADGE_STRING_LENGTH);
}

export function hasRecommendedBadge(raw?: string | null): boolean {
  return parseBadges(raw).some((badge) => badge.includes('추천'));
}

export function toggleBadgeValue(raw: string, badgeToToggle: string): string {
  const current = parseBadges(raw);
  const exists = current.includes(badgeToToggle);
  const next = exists
    ? current.filter((item) => item !== badgeToToggle)
    : [...current, badgeToToggle];
  return formatBadges(next);
}

export function getBadgeStyleClass(badge: string): string {
  const normalized = badge.trim().toUpperCase();

  if (
    normalized.includes('SALE') ||
    normalized.includes('%') ||
    normalized.includes('할인') ||
    normalized.includes('특가')
  ) {
    return 'bg-[#FDF4F2] text-[#9A4329] border-[#E7C2B8]';
  }

  if (normalized.includes('BEST') || normalized.includes('인기')) {
    return 'bg-[#1C1B19] text-[#FAF9F6] border-[#1C1B19]';
  }

  if (normalized.includes('NEW') || normalized.includes('신상') || normalized.includes('추천')) {
    return 'bg-[#EEF5F0] text-[#245C3E] border-[#C3DEC9]';
  }

  return 'bg-[#F4F1EA] text-[#57524C] border-[#D9D2C7]';
}
