import type { User } from '@prisma/client';

/** Strip secrets. Never return passwordHash/tokenVersion. */
/** Name shown to other users: the nickname, otherwise "Martin K." (first name + initial). */
export const displayName = (u: { name: string; nickname?: string | null }) => {
  if (u.nickname) return u.nickname;
  const [first, ...rest] = u.name.trim().split(/\s+/);
  const last = rest.at(-1);
  return last ? `${first} ${last[0]!.toUpperCase()}.` : first!;
};

/** Minimal public user (reviews, rental lists, handovers). */
export const publicUserSelect = { id: true, name: true, nickname: true, avatarUrl: true } as const;
export const brief = <U extends { id: string; name: string; nickname: string | null; avatarUrl: string | null }>(u: U) => ({
  id: u.id,
  name: displayName(u),
  avatarUrl: u.avatarUrl,
});

export const privateUser = (u: User) => ({
  id: u.id,
  name: u.name,
  nickname: u.nickname,
  displayName: displayName(u),
  email: u.email,
  phone: u.phone,
  city: u.city,
  bio: u.bio,
  avatarUrl: u.avatarUrl,
  role: u.role,
  isActive: u.isActive,
  // Own home location – only ever sent to the user themself
  address: u.address,
  latitude: u.latitude,
  longitude: u.longitude,
  createdAt: u.createdAt,
});

/** Public view of a user: nickname only – no full name, e-mail or phone. */
export const publicUser = (u: Pick<User, 'id' | 'name' | 'nickname' | 'city' | 'bio' | 'avatarUrl' | 'createdAt'>) => ({
  id: u.id,
  name: displayName(u),
  city: u.city,
  bio: u.bio,
  avatarUrl: u.avatarUrl,
  createdAt: u.createdAt,
});

export const maskPhone = (phone: string): string => {
  const digits = phone.replace(/\s+/g, '');
  if (digits.length < 4) return '***';
  return `${digits.slice(0, 4)} *** ${digits.slice(-2)}`;
};
