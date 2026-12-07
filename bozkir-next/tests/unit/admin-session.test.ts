import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  getDb,
  requireAdminUser,
  requireAdminUserAllowPasswordChange,
  logActivity,
  destroySession,
} = vi.hoisted(() => ({
  getDb: vi.fn(),
  requireAdminUser: vi.fn(),
  requireAdminUserAllowPasswordChange: vi.fn(),
  logActivity: vi.fn(async () => undefined),
  destroySession: vi.fn(async () => undefined),
}));

vi.mock('bcryptjs', () => ({ default: { compare: vi.fn(), hash: vi.fn() } }));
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
  },
  adminRecoveryCodes: {},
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
  destroySession,
  getSession: vi.fn(),
}));
vi.mock('@/lib/admin/guard', () => ({
  logActivity,
  getCurrentAdmin: vi.fn(),
  requireAdminUser,
  requireAdminUserAllowPasswordChange,
  requireOwner: vi.fn(),
}));
vi.mock('@/lib/auth/totp', () => ({
  createTotpSecret: vi.fn(),
  totpKeyUri: vi.fn(),
  verifyTotp: vi.fn(),
}));
vi.mock('@/lib/auth/totp-crypto', () => ({
  decryptTotpSecret: vi.fn(),
  encryptTotpSecret: vi.fn(),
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
  DATA_TAGS: {
    products: 'products',
    content: 'content',
    campaigns: 'campaigns',
    catalogs: 'catalogs',
  },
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
  isRateLimited: vi.fn(() => false),
  pickClientIp: vi.fn(() => '1.2.3.4'),
  resetRateLimit: vi.fn(),
}));

import { decideAdminGate } from '@/lib/auth/admin-gate';
import { signOut } from '@/app/admin/actions';

const updates: Record<string, unknown>[] = [];

beforeEach(() => {
  updates.length = 0;
  requireAdminUser.mockReset();
  requireAdminUserAllowPasswordChange.mockReset();
  logActivity.mockReset();
  destroySession.mockReset();
  getDb.mockReturnValue({
    update: () => ({
      set: (patch: Record<string, unknown>) => {
        updates.push(patch);
        return { where: async () => undefined };
      },
    }),
  });
});

describe('decideAdminGate', () => {
  it('imzalı ama bayat olabilecek çerezle /admin/login → /admin döngüsü kurmaz', () => {
    expect(decideAdminGate('/admin/login', true)).toBe('allow');
    expect(decideAdminGate('/admin/login', false)).toBe('allow');
  });

  it('oturumsuz /admin isteğini girişe yönlendirir', () => {
    expect(decideAdminGate('/admin', false)).toBe('redirect-login');
    expect(decideAdminGate('/admin/urunler', false)).toBe('redirect-login');
  });

  it('imzalı çerezle /admin isteğini geçirir (DB doğrulaması layout/guard tarafında)', () => {
    expect(decideAdminGate('/admin', true)).toBe('allow');
    expect(decideAdminGate('/admin/urunler', true)).toBe('allow');
  });
});

describe('signOut oturum iptali', () => {
  it('çıkışta sessionVersion artırır ve çerezi siler', async () => {
    requireAdminUserAllowPasswordChange.mockResolvedValue({ id: 'u1', username: 'bozkir' });

    await signOut();

    expect(updates).toHaveLength(1);
    expect(updates[0]).toHaveProperty('sessionVersion');
    expect(destroySession).toHaveBeenCalledTimes(1);
    expect(logActivity).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'u1' }),
      'logout',
      'auth',
      'u1',
      expect.any(String),
    );
  });

  it('geçersiz/bayat oturumda da çerezi temizler', async () => {
    requireAdminUserAllowPasswordChange.mockRejectedValue(new Error('Yetkisiz'));

    await signOut();

    expect(updates).toHaveLength(0);
    expect(destroySession).toHaveBeenCalledTimes(1);
  });
});
