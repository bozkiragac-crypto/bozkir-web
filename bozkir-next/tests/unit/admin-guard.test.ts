import { beforeEach, describe, expect, it, vi } from 'vitest';

const { getSession, getDb } = vi.hoisted(() => ({
  getSession: vi.fn(),
  getDb: vi.fn(),
}));

let rows: Record<string, unknown>[] = [];

vi.mock('server-only', () => ({}));
vi.mock('@/lib/auth/session', () => ({ getSession }));
vi.mock('@/lib/db/client', () => ({ getDb }));
vi.mock('@/lib/db/schema', () => ({
  adminUsers: { id: 'id' },
  activityLog: {},
}));
vi.mock('drizzle-orm', () => ({
  eq: (...args: unknown[]) => args,
}));

import { requireAdminUser, requireAdminUserAllowPasswordChange } from '@/lib/admin/guard';

beforeEach(() => {
  rows = [];
  getSession.mockReset();
  getDb.mockReturnValue({
    select: () => ({
      from: () => ({
        where: () => ({ limit: async () => rows }),
      }),
    }),
  });
});

function session(sv = 1) {
  return { sub: 'u1', username: 'bozkir', role: 'owner', sv, admin: true };
}

describe('requireAdminUser', () => {
  it('zorunlu şifre değişimi bekleyen oturumu reddeder', async () => {
    getSession.mockResolvedValue(session());
    rows = [
      {
        id: 'u1',
        username: 'bozkir',
        role: 'owner',
        isActive: true,
        sessionVersion: 1,
        mustChangePassword: true,
      },
    ];

    await expect(requireAdminUser()).rejects.toThrow(/şifre/i);
  });

  it('şifre değişimi tamamlanmış oturumu kabul eder', async () => {
    getSession.mockResolvedValue(session());
    rows = [
      {
        id: 'u1',
        username: 'bozkir',
        role: 'owner',
        isActive: true,
        sessionVersion: 1,
        mustChangePassword: false,
      },
    ];

    await expect(requireAdminUser()).resolves.toMatchObject({ id: 'u1' });
  });

  it('pasif veya bayat sürümlü oturumu reddeder', async () => {
    getSession.mockResolvedValue(session());
    rows = [
      {
        id: 'u1',
        username: 'bozkir',
        role: 'owner',
        isActive: false,
        sessionVersion: 1,
        mustChangePassword: false,
      },
    ];

    await expect(requireAdminUser()).rejects.toThrow();
  });
});

describe('requireAdminUserAllowPasswordChange', () => {
  it('zorunlu şifre değişimi akışında oturuma izin verir', async () => {
    getSession.mockResolvedValue(session());
    rows = [
      {
        id: 'u1',
        username: 'bozkir',
        role: 'owner',
        isActive: true,
        sessionVersion: 1,
        mustChangePassword: true,
      },
    ];

    await expect(requireAdminUserAllowPasswordChange()).resolves.toMatchObject({ id: 'u1' });
  });

  it('geçersiz oturumu yine reddeder', async () => {
    getSession.mockResolvedValue(session());
    rows = [];

    await expect(requireAdminUserAllowPasswordChange()).rejects.toThrow();
  });
});
