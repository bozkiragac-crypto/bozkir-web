import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const scriptsDir = path.join(process.cwd(), 'scripts');
const read = (name: string) => readFileSync(path.join(scriptsDir, name), 'utf8');

describe('admin CLI script güvenlik tutarlılığı', () => {
  it('reset-admin 2FA yalnızca --reset-2fa ile temizler', () => {
    const text = read('reset-admin.mjs');

    expect(text).toContain('totp_secret = CASE WHEN $4 THEN NULL ELSE totp_secret END');
    expect(text).toContain('totp_enabled = CASE WHEN $4 THEN FALSE ELSE totp_enabled END');
    expect(text).not.toContain('totp_secret = NULL');
    expect(text).toMatch(/if \(opts\.reset2fa\) \{[\s\S]*?DELETE FROM admin_recovery_codes/);
  });

  it('seed-admin --update oturumu düşürür ve şifre değişimini zorunlu kılar', () => {
    const text = read('seed-admin.mjs');

    expect(text).toContain('session_version = session_version + 1');
    expect(text).toContain('must_change_password = TRUE');
    expect(text).toContain('totp_secret = CASE WHEN $3 THEN NULL ELSE totp_secret END');
    expect(text).not.toContain('totp_secret = NULL');
  });

  it('break-glass admin-recover 2FA ve oturumları temizler', () => {
    const text = read('admin-recover.mjs');

    expect(text).toContain('totp_secret=NULL');
    expect(text).toContain('totp_enabled=false');
    expect(text).toContain('must_change_password=true');
    expect(text).toContain('session_version=session_version+1');
  });
});
