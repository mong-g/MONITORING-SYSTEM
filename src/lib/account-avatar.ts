export const AVATAR_ICONS = [
  'user',
  'shield',
  'crown',
  'star',
  'heart',
  'sparkles',
  'coffee',
  'briefcase',
  'monitor',
  'wrench',
  'flower',
  'building',
] as const;
export const AVATAR_COLORS = ['gold', 'blue', 'green', 'purple', 'rose', 'slate'] as const;
export const AVATAR_PHOTO_LIMIT = 16000;
export type AccountAvatar =
  | { kind: 'initials'; color: string }
  | { kind: 'icon'; color: string; icon: string }
  | { kind: 'photo'; photo: string };
export const DEFAULT_AVATAR: AccountAvatar = { kind: 'initials', color: 'gold' };

export function validAccountAvatar(value: unknown): value is AccountAvatar {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  if (v.kind === 'photo')
    return (
      Object.keys(v).every((k) => ['kind', 'photo'].includes(k)) &&
      typeof v.photo === 'string' &&
      v.photo.length <= AVATAR_PHOTO_LIMIT &&
      /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(v.photo)
    );
  if (!AVATAR_COLORS.includes(v.color as (typeof AVATAR_COLORS)[number])) return false;
  if (v.kind === 'initials') return Object.keys(v).every((k) => ['kind', 'color'].includes(k));
  return (
    v.kind === 'icon' &&
    Object.keys(v).every((k) => ['kind', 'color', 'icon'].includes(k)) &&
    AVATAR_ICONS.includes(v.icon as (typeof AVATAR_ICONS)[number])
  );
}
export function readAccountAvatar(raw?: string): AccountAvatar {
  try {
    const value = JSON.parse(raw || 'null');
    return validAccountAvatar(value) ? value : DEFAULT_AVATAR;
  } catch {
    return DEFAULT_AVATAR;
  }
}
