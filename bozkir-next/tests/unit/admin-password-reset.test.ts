import { beforeEach, describe, expect, it, vi } from 'vitest';

const { getDb, hash, logActivity, requireOwner } = vi.hoisted(() => ({
  getDb: vi.fn(),
  hash: vi.fn(async () => 'hashed-temp'),
  logActivity: vi.fn(async () => undefined),
  requireOwner: vi.fn(),
}));

const updates: Record<string, unknown>[] = [];
let target: Record<string, unknown> | null = null;

vi.mock('bcryptjs', () => ({ default: { hash, compare: vi.fn() } }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/db/client', () => ({ getDb }));
vi.mock('drizzle-orm', () => ({
  and: (...args: unknown[]) => args,
  eq: (...args: unknown[]) => args,
  ne: (...args: unknown[]) => args,
  sql: (strings: TemplateStringsArray, ...values: unknown[]) => ({ strings, values }),
}));
vi.mock('@/lib/db/schema', () => ({
  adminUsers: {
    id: 'id',
    username: 'username',
    role: 'role',
    isActive: 'isActive',
    totpEnabled: 'totpEnabled',
  },
  adminRecoveryCodes: { userId: 'userId' },
}));
vi.mock('@/lib/admin/guard', () => ({ logActivity, requireOwner }));

import { resetUserPassword } from '@/app/admin/users-actions';

beforeEach(() => {
  updates.length = 0;
  target = { id: 'u2', username: 'editor', role: 'editor', isActive: true, totpEnabled: true };
  requireOwner.mockResolvedValue({ id: 'owner1', username: 'owner', role: 'owner' });
  hash.mockClear();
  logActivity.mockClear();
  getDb.mockReturnValue({
    select: () => ({
      from: () => ({
        where: () => ({ limit: async () => (target ? [target] : []) }),
      }),
    }),
    update: () => ({
      set: (patch: Record<string, unknown>) => {
        updates.push(patch);
        return { where: async () => undefined };
      },
    }),
    delete: () => ({ where: async () => undefined }),
  });
});

describe('resetUserPassword', () => {
  it('owner geçici şifre üretir, 2FA ve kilidi temizler, zorunlu değişim ister', async () => {
    const res = await resetUserPassword('u2');

    expect(res.ok).toBe(true);
    expect(typeof res.temporaryPassword).toBe('string');
    expect(res.temporaryPassword?.length).toBeGreaterThanOrEqual(12);
    expect(hash).toHaveBeenCalled();
    expect(updates[0]).toMatchObject({
      failedAttempts: 0,
      lockedUntil: null,
      totpEnabled: false,
      totpSecret: null,
      mustChangePassword: true,
    });
    expect(updates[0]?.sessionVersion).toBeTruthy();
    expect(logActivity).toHaveBeenCalled();
  });
});
