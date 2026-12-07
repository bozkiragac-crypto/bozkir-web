import { beforeEach, describe, expect, it, vi } from 'vitest';

const { getDb, logActivity, requireAdminUser, isRateLimitedSpy, resetRateLimitSpy, verifyTotp } =
  vi.hoisted(() => ({
    getDb: vi.fn(),
    logActivity: vi.fn(async () => undefined),
    requireAdminUser: vi.fn(),
    isRateLimitedSpy: vi.fn((_key: string, _max?: number) => false),
    resetRateLimitSpy: vi.fn(),
    verifyTotp: vi.fn(async () => false),
  }));

vi.mock('bcryptjs', () => ({ default: { compare: vi.fn(async () => true), hash: vi.fn() } }));
vi.mock('next/headers', () => ({ headers: async () => new Headers() }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
vi.mock('@/lib/db/client', () => ({ getDb }));
vi.mock('drizzle-orm', () => ({
  and: (...args: unknown[]) => args,
  eq: (...args: unknown[]) => args,
  inArray: (...args: unknown[]) => args,
  or: (...args: unknown[]) => args,
  sql: (strings: TemplateStringsArray, ...values: unknown[]) => ({ strings, values }),
}));
vi.mock('@/lib/db/schema', () => ({
  adminUsers: {
    id: 'id',
    sessionVersion: 'sessionVersion',
    totpSecret: 'totpSecret',
    totpEnabled: 'totpEnabled',
  },
  adminRecoveryCodes: { userId: 'userId' },
  brands: {},
  campaigns: {},
  catalogs: {},
  categories: {},
  contentBlocks: {},
  contentItems: {},
  products: {},
  quoteRequests: {},
}));
vi.mock('@/lib/auth/session', () => ({
  createSession: vi.fn(),
  destroySession: vi.fn(),
  getSession: vi.fn(),
}));
vi.mock('@/lib/admin/guard', () => ({
  logActivity,
  getCurrentAdmin: vi.fn(),
  requireAdminUser,
  requireAdminUserAllowPasswordChange: requireAdminUser,
  requireOwner: vi.fn(),
}));
vi.mock('@/lib/auth/totp', () => ({
  createTotpSecret: vi.fn(),
  totpKeyUri: vi.fn(),
  verifyTotp,
}));
vi.mock('@/lib/auth/totp-crypto', () => ({
  decryptTotpSecret: vi.fn(() => 'JBSWY3DPEHPK3PXP'),
  encryptTotpSecret: vi.fn(() => 'encrypted'),
}));
vi.mock('@/lib/media', () => ({
  parseImageField: vi.fn(),
  serializeImageField: vi.fn(),
  validateUpload: vi.fn(),
  validateImageSignature: vi.fn(),
  MAX_PDF_MB: 10,
  ALLOWED_PDF_MIME: [],
}));
vi.mock('@/lib/image-optimize', () => ({ optimizeImage: vi.fn() }));
vi.mock('@/lib/safe-url', () => ({ safeHref: vi.fn() }));
vi.mock('@/lib/data/tags', () => ({
  DATA_TAGS: { products: 'p', content: 'c', campaigns: 'k', catalogs: 'l' },
}));
vi.mock('@/lib/storage/s3', () => ({
  deleteObject: vi.fn(),
  putObject: vi.fn(),
  publicUrl: vi.fn(),
  toObjectKey: vi.fn(),
}));
vi.mock('@/lib/csv', () => ({ parseCsv: vi.fn() }));
vi.mock('@/lib/data/category-key', () => ({ categorySlugOf: vi.fn() }));
vi.mock('@/lib/quotes/status', () => ({ isQuoteStatus: vi.fn(), QUOTE_STATUSES: [] }));
vi.mock('@/lib/slug', () => ({ slugify: vi.fn() }));
vi.mock('@/lib/product-availability', () => ({ parseAvailabilityStatus: vi.fn() }));
vi.mock('@/lib/ratelimit', () => ({
  isRateLimited: isRateLimitedSpy,
  pickClientIp: vi.fn(() => '1.2.3.4'),
  resetRateLimit: resetRateLimitSpy,
}));

import { changeOwnPassword, disableTotp, generateOwnRecoveryCodes } from '@/app/admin/actions';

const admin = {
  id: 'u1',
  username: 'bozkir',
  role: 'owner',
  isActive: true,
  passwordHash: 'hash',
  totpEnabled: true,
  totpSecret: 'encrypted',
  sessionVersion: 0,
  mustChangePassword: false,
};

beforeEach(() => {
  logActivity.mockClear();
  isRateLimitedSpy.mockReset();
  isRateLimitedSpy.mockReturnValue(false);
  resetRateLimitSpy.mockClear();
  verifyTotp.mockReset();
  verifyTotp.mockResolvedValue(false);
  requireAdminUser.mockReset();
  requireAdminUser.mockResolvedValue(admin);
  getDb.mockReturnValue({
    update: () => ({ set: () => ({ where: async () => undefined }) }),
    delete: () => ({ where: async () => undefined }),
    insert: () => ({ values: async () => undefined }),
  });
});

describe('2FA ve step-up hız sınırı', () => {
  it('2FA kapatma denemesi sınır aşıldığında kodu doğrulamaz ve audit yazar', async () => {
    isRateLimitedSpy.mockImplementation((key: string, max?: number) => {
      return key === 'totp-disable:u1' && max === 5;
    });

    const res = await disableTotp('123456');

    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/Çok fazla/);
    expect(verifyTotp).not.toHaveBeenCalled();
    expect(logActivity).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'u1' }),
      'totp_disable_rate_limited',
      'auth',
      'u1',
      expect.any(String),
    );
  });

  it('hatalı 2FA kapatma kodu audit kaydı oluşturur', async () => {
    const res = await disableTotp('000000');

    expect(res.ok).toBe(false);
    expect(verifyTotp).toHaveBeenCalled();
    expect(logActivity).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'u1' }),
      'totp_disable_failed',
      'auth',
      'u1',
      expect.any(String),
    );
  });

  it('kurtarma kodu üretimi sınır aşıldığında durdurulur', async () => {
    isRateLimitedSpy.mockImplementation((key: string, max?: number) => {
      return key === 'stepup:recovery:u1' && max === 5;
    });

    const res = await generateOwnRecoveryCodes({ password: 'dogru-sifre' });

    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/Çok fazla/);
    expect(res.codes).toBeUndefined();
    expect(logActivity).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'u1' }),
      'stepup_rate_limited',
      'auth',
      'u1',
      expect.any(String),
    );
  });

  it('şifre değişimi step-up denemesi sınır aşıldığında durdurulur', async () => {
    isRateLimitedSpy.mockImplementation((key: string, max?: number) => {
      return key === 'stepup:password:u1' && max === 10;
    });

    const res = await changeOwnPassword('mevcut', 'yeni-sifre-123');

    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/Çok fazla/);
    expect(logActivity).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'u1' }),
      'stepup_rate_limited',
      'auth',
      'u1',
      expect.any(String),
    );
  });
});
