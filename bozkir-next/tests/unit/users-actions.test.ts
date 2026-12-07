import { beforeEach, describe, expect, it, vi } from 'vitest';

const { getDb, logActivity, requireOwner } = vi.hoisted(() => ({
  getDb: vi.fn(),
  logActivity: vi.fn(async () => undefined),
  requireOwner: vi.fn(),
}));

const updates: Record<string, unknown>[] = [];
let selectResults: unknown[][] = [];

vi.mock('bcryptjs', () => ({ default: { hash: vi.fn(), compare: vi.fn() } }));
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
    sessionVersion: 'sessionVersion',
  },
  adminRecoveryCodes: { userId: 'userId' },
}));
vi.mock('@/lib/admin/guard', () => ({ logActivity, requireOwner }));

import { updateUser } from '@/app/admin/users-actions';

beforeEach(() => {
  updates.length = 0;
  selectResults = [];
  requireOwner.mockResolvedValue({ id: 'owner1', username: 'owner', role: 'owner' });
  getDb.mockReturnValue({
    select: () => ({
      from: () => ({
        where: () => {
          const result = selectResults.shift() ?? [];
          return {
            limit: async () => result,
            then: (resolve: (value: unknown[]) => unknown) => Promise.resolve(result).then(resolve),
          };
        },
      }),
    }),
    update: () => ({
      set: (patch: Record<string, unknown>) => {
        updates.push(patch);
        return { where: async () => undefined };
      },
    }),
  });
});

const input = {
  id: 'u2',
  username: 'editor',
  name: 'Editör',
  email: 'editor@example.com',
  role: 'editor' as const,
  isActive: true,
};

describe('updateUser oturum geçersizleştirme', () => {
  it('rol değişiminde sessionVersion artırır', async () => {
    selectResults = [[], [{ role: 'editor', isActive: true }]];

    const res = await updateUser({ ...input, role: 'owner' });

    expect(res.ok).toBe(true);
    expect(updates[0]).toMatchObject({ role: 'owner' });
    expect(updates[0]?.sessionVersion).toBeTruthy();
  });

  it('pasifleştirmede sessionVersion artırır', async () => {
    selectResults = [[], [{ role: 'editor', isActive: true }]];

    const res = await updateUser({ ...input, isActive: false });

    expect(res.ok).toBe(true);
    expect(updates[0]).toMatchObject({ isActive: false });
    expect(updates[0]?.sessionVersion).toBeTruthy();
  });

  it('yalnızca isim/ad değişiminde sessionVersion artırmaz', async () => {
    selectResults = [[], [{ role: 'editor', isActive: true }]];

    const res = await updateUser({ ...input, name: 'Yeni İsim' });

    expect(res.ok).toBe(true);
    expect(updates[0]).not.toHaveProperty('sessionVersion');
  });
});
