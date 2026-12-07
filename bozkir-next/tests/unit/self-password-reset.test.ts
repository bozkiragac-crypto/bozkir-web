import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  user: null as null | Record<string, unknown>,
  updates: [] as Record<string, unknown>[],
  recoveryRows: [] as Array<Record<string, unknown>>,
  deletedRecovery: false,
  consumeFails: false,
  insertedRecovery: [] as Record<string, unknown>[],
  rateLimited: false,
  verifyTotp: vi.fn(async () => true),
  compare: vi.fn(async () => true),
}));

vi.mock('bcryptjs', () => ({
  default: { compare: state.compare, hash: vi.fn(async () => 'hashed-new') },
}));
vi.mock('next/headers', () => ({ headers: async () => new Headers({ 'x-real-ip': '1.2.3.4' }) }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
vi.mock('@/lib/ratelimit', () => ({
  isRateLimited: () => state.rateLimited,
  pickClientIp: () => '1.2.3.4',
  resetRateLimit: vi.fn(),
}));
vi.mock('@/lib/auth/totp', () => ({
  createTotpSecret: vi.fn(),
  totpKeyUri: vi.fn(),
  verifyTotp: state.verifyTotp,
}));
vi.mock('@/lib/auth/totp-crypto', () => ({
  decryptTotpSecret: (v: string) => `dec:${v}`,
  encryptTotpSecret: (v: string) => `enc:${v}`,
}));
vi.mock('@/lib/auth/session', () => ({ createSession: vi.fn(), destroySession: vi.fn() }));
vi.mock('@/lib/admin/guard', () => ({
  logActivity: vi.fn(async () => undefined),
  requireAdminUser: vi.fn(),
  requireOwner: vi.fn(),
}));
vi.mock('@/lib/db/client', () => ({ getDb: () => db }));
vi.mock('drizzle-orm', () => ({
  and: (...args: unknown[]) => ({ and: args }),
  eq: (...args: unknown[]) => ({ eq: args }),
  inArray: (...args: unknown[]) => args,
  ne: (...args: unknown[]) => args,
  or: (...args: unknown[]) => args,
  sql: (strings: TemplateStringsArray, ...values: unknown[]) => ({ strings, values }),
}));
vi.mock('@/lib/db/schema', () => ({
  adminUsers: {
    id: 'id',
    username: 'username',
    email: 'email',
    isActive: 'isActive',
    role: 'role',
    totpEnabled: 'totpEnabled',
    totpSecret: 'totpSecret',
    sessionVersion: 'sessionVersion',
  },
  adminRecoveryCodes: { id: 'id', userId: 'userId', codeHash: 'codeHash', usedAt: 'usedAt' },
  brands: {},
  campaigns: {},
  catalogs: {},
  categories: {},
  contentBlocks: {},
  contentItems: {},
  products: {},
  quoteRequests: {},
}));

const db = {
  select: () => ({
    from: (table: unknown) => ({
      where: () => ({
        limit: async () => {
          const t = table as { username?: string; id?: string };
          if (t?.username) return state.user ? [state.user] : [];
          if (t?.id === 'id') return state.recoveryRows;
          return [];
        },
        then: (resolve: (v: unknown[]) => unknown) => {
          const t = table as { id?: string };
          if (t?.id === 'id') return Promise.resolve(state.recoveryRows).then(resolve);
          return Promise.resolve([]).then(resolve);
        },
      }),
    }),
  }),
  update: (table: unknown) => ({
    set: (patch: Record<string, unknown>) => ({
      where: () => {
        const isRecovery = typeof (table as { codeHash?: string })?.codeHash === 'string';
        const run = async () => {
          if (isRecovery) {
            const unused = state.recoveryRows.find((r) => !r.usedAt);
            if (unused && !state.consumeFails) Object.assign(unused, patch);
          } else {
            state.updates.push(patch);
          }
        };
        return {
          then: (resolve: (v: unknown[]) => unknown, reject: (e: unknown) => unknown) =>
            run().then(() => resolve([]), reject),
          returning: async () => {
            if (!isRecovery || state.consumeFails) return [];
            const unused = state.recoveryRows.find((r) => !r.usedAt);
            if (!unused) return [];
            Object.assign(unused, patch);
            return [{ id: unused.id }];
          },
        };
      },
    }),
  }),
  delete: () => ({
    where: async () => {
      state.deletedRecovery = true;
    },
  }),
  insert: () => ({
    values: async (v: unknown) => {
      state.insertedRecovery.push(v as Record<string, unknown>);
    },
  }),
};

import { selfResetPassword } from '@/app/admin/actions';
import { logActivity } from '@/lib/admin/guard';

beforeEach(() => {
  state.user = {
    id: 'u1',
    username: 'bozkir',
    email: 'a@b.com',
    name: 'Admin',
    role: 'owner',
    isActive: true,
    totpEnabled: true,
    totpSecret: 'secret',
    sessionVersion: 2,
    failedAttempts: 3,
    lockedUntil: new Date(Date.now() + 60_000),
  };
  state.updates = [];
  state.recoveryRows = [];
  state.deletedRecovery = false;
  state.consumeFails = false;
  state.insertedRecovery = [];
  state.rateLimited = false;
  state.verifyTotp.mockReset();
  state.verifyTotp.mockResolvedValue(true);
  vi.mocked(logActivity).mockClear();
});

describe('selfResetPassword', () => {
  it('TOTP kodu ile şifreyi sıfırlar, 2FA ve kilidi temizler, oturumu düşürür', async () => {
    const res = await selfResetPassword({
      identifier: 'bozkir',
      code: '123456',
      newPassword: 'YeniSifre123',
    });

    expect(res.ok).toBe(true);
    expect(state.verifyTotp).toHaveBeenCalled();
    expect(state.updates[0]).toMatchObject({
      failedAttempts: 0,
      lockedUntil: null,
      totpSecret: null,
      totpEnabled: false,
      mustChangePassword: false,
    });
    expect(state.updates[0]?.sessionVersion).toBeTruthy();
    expect(logActivity).toHaveBeenCalled();
  });

  it('yanlış TOTP kodunda genel hata döner', async () => {
    state.verifyTotp.mockResolvedValue(false);
    const res = await selfResetPassword({
      identifier: 'bozkir',
      code: '000000',
      newPassword: 'YeniSifre123',
    });
    expect(res.ok).toBe(false);
    expect(res.error).toContain('rulanamad');
    expect(state.updates).toHaveLength(0);
  });

  it('kurtarma kodu ile şifreyi sıfırlar ve kodu tüketir', async () => {
    state.user = { ...state.user!, totpEnabled: false, totpSecret: null };
    state.recoveryRows = [{ id: 'rc1', userId: 'u1', codeHash: 'good-hash', usedAt: null }];
    state.compare.mockImplementation(
      (async (_code: string, hash: string) =>
        hash === 'good-hash') as unknown as () => Promise<boolean>,
    );

    const res = await selfResetPassword({
      identifier: 'bozkir',
      code: 'ABCD-EFGH-JKMN',
      newPassword: 'YeniSifre123',
    });

    expect(res.ok).toBe(true);
    expect(state.updates[0]).toMatchObject({ totpEnabled: false, mustChangePassword: false });
    expect(state.deletedRecovery).toBe(true);
  });

  it('kurtarma kodu eşzamanlı tüketildiyse ikinci istek şifreyi sıfırlamaz', async () => {
    state.user = { ...state.user!, totpEnabled: false, totpSecret: null };
    state.recoveryRows = [{ id: 'rc1', userId: 'u1', codeHash: 'good-hash', usedAt: null }];
    state.consumeFails = true;
    state.compare.mockImplementation(
      (async (_code: string, hash: string) =>
        hash === 'good-hash') as unknown as () => Promise<boolean>,
    );

    const res = await selfResetPassword({
      identifier: 'bozkir',
      code: 'ABCD-EFGH-JKMN',
      newPassword: 'YeniSifre123',
    });

    expect(res.ok).toBe(false);
    expect(state.updates).toHaveLength(0);
    expect(state.deletedRecovery).toBe(false);
  });
});
