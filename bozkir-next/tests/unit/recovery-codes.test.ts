import { describe, expect, it } from 'vitest';
import {
  generateRecoveryCodes,
  normalizeRecoveryCode,
  verifyRecoveryCodeHash,
} from '@/lib/auth/recovery-codes';

describe('recovery codes', () => {
  it('belirlenen sayıda benzersiz kod üretir ve hashler', { timeout: 15000 }, async () => {
    const { plainCodes, hashes } = await generateRecoveryCodes(10);

    expect(plainCodes).toHaveLength(10);
    expect(hashes).toHaveLength(10);
    expect(new Set(plainCodes).size).toBe(10);
    for (const code of plainCodes) {
      expect(code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    }
    for (let i = 0; i < plainCodes.length; i++) {
      await expect(verifyRecoveryCodeHash(plainCodes[i]!, hashes[i]!)).resolves.toBe(true);
      await expect(verifyRecoveryCodeHash('AAAA-BBBB-CCCC', hashes[i]!)).resolves.toBe(false);
    }
  });

  it('kodu normalize eder', () => {
    expect(normalizeRecoveryCode('abcd-efgh-jkmn')).toBe('ABCD-EFGH-JKMN');
    expect(normalizeRecoveryCode('abcd efgh jkmn')).toBe('ABCD-EFGH-JKMN');
    expect(normalizeRecoveryCode('  abcdEFGHjkmn ')).toBe('ABCD-EFGH-JKMN');
  });
});
