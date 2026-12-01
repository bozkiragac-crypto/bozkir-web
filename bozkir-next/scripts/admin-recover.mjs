/**
 * Acil durum admin şifre kurtarma (break-glass).
 * Kullanım: node scripts/admin-recover.mjs --username admin
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { Client } from 'pg';

const ROOT = path.resolve(import.meta.dirname, '..');
for (const file of ['.env.local', '.env']) {
  const p = path.join(ROOT, file);
  if (!fs.existsSync(p)) continue;
  for (const line of fs.readFileSync(p, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim();
  }
}

const args = process.argv.slice(2);
const userIdx = args.indexOf('--username');
const username = (userIdx >= 0 ? args[userIdx + 1] : '').trim().toLowerCase();
if (!username) {
  console.error('Kullanım: node scripts/admin-recover.mjs --username <kullanici>');
  process.exit(1);
}
if (!process.env.DATABASE_URL) {
  console.error('HATA: DATABASE_URL tanımlı değil.');
  process.exit(1);
}

function generateTemporaryPassword(length = 12) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  let out = '';
  for (let i = 0; i < length; i++) out += chars[crypto.randomInt(chars.length)];
  return out;
}

const client = new Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
try {
  const found = await client.query(
    `SELECT id, username, role, is_active FROM admin_users WHERE lower(username)=lower($1) OR lower(email)=lower($1) LIMIT 1`,
    [username],
  );
  const user = found.rows[0];
  if (!user) {
    console.error('Kullanıcı bulunamadı:', username);
    process.exit(1);
  }
  if (!user.is_active) {
    console.error('Hesap pasif. Önce hesabı aktifleştirin.');
    process.exit(1);
  }

  const temp = generateTemporaryPassword(12);
  const hash = await bcrypt.hash(temp, 10);
  await client.query('BEGIN');
  await client.query(
    `UPDATE admin_users
     SET password_hash=$2, failed_attempts=0, locked_until=NULL, totp_secret=NULL, totp_enabled=false,
         must_change_password=true, session_version=session_version+1
     WHERE id=$1`,
    [user.id, hash],
  );
  await client.query(`DELETE FROM admin_recovery_codes WHERE user_id=$1`, [user.id]);
  await client.query(
    `INSERT INTO activity_log (user_id, username, action, entity, entity_id, summary)
     VALUES ($1::uuid, $2, 'update', 'auth', $1::text, $3)`,
    [user.id, user.username, 'CLI break-glass ile şifre sıfırlandı (2FA temizlendi)'],
  );
  await client.query('COMMIT');
  console.log('Kullanıcı:', user.username);
  console.log('Geçici şifre:', temp);
  console.log('Bu şifre bir kez gösteriliyor. Girişten sonra yeni şifre belirlenmeli.');
} catch (e) {
  await client.query('ROLLBACK').catch(() => {});
  console.error('HATA:', e instanceof Error ? e.message : e);
  process.exitCode = 1;
} finally {
  await client.end();
}
