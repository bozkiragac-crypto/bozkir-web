import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_GROUPS = 3;
const CODE_GROUP_LENGTH = 4;
const DEFAULT_COUNT = 10;

export function normalizeRecoveryCode(value: string): string {
  const clean = String(value ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  const groups: string[] = [];
  for (let i = 0; i < CODE_GROUPS; i++) {
    const start = i * CODE_GROUP_LENGTH;
    const part = clean.slice(start, start + CODE_GROUP_LENGTH);
    if (part) groups.push(part);
  }
  return groups.join('-');
}

function randomCode(): string {
  let raw = '';
  const total = CODE_GROUPS * CODE_GROUP_LENGTH;
  for (let i = 0; i < total; i++) raw += ALPHABET[crypto.randomInt(ALPHABET.length)];
  return normalizeRecoveryCode(raw);
}

export async function generateRecoveryCodes(
  count = DEFAULT_COUNT,
): Promise<{ plainCodes: string[]; hashes: string[] }> {
  const plainCodes: string[] = [];
  const seen = new Set<string>();
  while (plainCodes.length < count) {
    const code = randomCode();
    if (seen.has(code)) continue;
    seen.add(code);
    plainCodes.push(code);
  }
  const hashes = await Promise.all(plainCodes.map((code) => bcrypt.hash(code, 10)));
  return { plainCodes, hashes };
}

export async function verifyRecoveryCodeHash(code: string, hash: string): Promise<boolean> {
  const normalized = normalizeRecoveryCode(code);
  if (!/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(normalized)) return false;
  try {
    return await bcrypt.compare(normalized, hash);
  } catch {
    return false;
  }
}
