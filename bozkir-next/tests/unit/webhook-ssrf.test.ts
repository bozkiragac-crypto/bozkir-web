import { describe, expect, it, beforeEach, vi } from 'vitest';

const { lookup } = vi.hoisted(() => ({ lookup: vi.fn() }));

vi.mock('node:dns/promises', () => ({ lookup }));
vi.mock('@/lib/data/settings', () => ({
  getSiteSettings: vi.fn(async () => ({ webhookUrl: '' })),
}));

import {
  createPinnedLookup,
  isDisallowedHost,
  isDisallowedIp,
  resolveWebhookTarget,
  validateWebhookUrl,
} from '@/lib/webhooks';

beforeEach(() => {
  lookup.mockReset();
});

describe('webhook SSRF guard', () => {
  it('özel/ayrılmış ana bilgisayarları reddeder', () => {
    const blocked = [
      'localhost',
      'app.localhost',
      'printer.local',
      '127.0.0.1',
      '0.0.0.0',
      '10.0.0.5',
      '172.16.0.1',
      '172.31.255.255',
      '192.168.1.1',
      '169.254.169.254',
      'metadata.google.internal',
      '2130706433', // ondalık 127.0.0.1
      '0x7f000001', // onaltılık 127.0.0.1
      '::1',
      'fd00::1',
      'fe80::1',
    ];
    for (const h of blocked) expect(isDisallowedHost(h), h).toBe(true);
  });

  it('genel adreslere izin verir', () => {
    for (const h of ['example.com', 'hooks.slack.com', '8.8.8.8', '1.1.1.1']) {
      expect(isDisallowedHost(h), h).toBe(false);
    }
  });

  it('webhook URL doğrulaması https ve özel ağları reddeder', async () => {
    await expect(validateWebhookUrl('')).resolves.toBeNull();
    await expect(validateWebhookUrl('http://example.com/hook')).resolves.toBeTruthy();
    await expect(validateWebhookUrl('https://localhost/hook')).resolves.toBeTruthy();
    await expect(validateWebhookUrl('https://127.0.0.1/hook')).resolves.toBeTruthy();
    await expect(validateWebhookUrl('ftp://example.com/hook')).resolves.toBeTruthy();
    await expect(validateWebhookUrl('https://user:pass@example.com/hook')).resolves.toBeTruthy();
  });

  it('IPv4/IPv6 ayrımını ve ayrılmış aralıkları doğru yapar', () => {
    expect(isDisallowedIp('192.168.0.10')).toBe(true);
    expect(isDisallowedIp('100.64.0.1')).toBe(true);
    expect(isDisallowedIp('198.18.0.1')).toBe(true);
    expect(isDisallowedIp('192.0.0.5')).toBe(true);
    expect(isDisallowedIp('240.0.0.1')).toBe(true);
    expect(isDisallowedIp('8.8.4.4')).toBe(false);
    expect(isDisallowedIp('::ffff:10.0.0.1')).toBe(true);
    expect(isDisallowedIp('::ffff:7f00:1')).toBe(true);
    expect(isDisallowedIp('::ffff:a9fe:a9fe')).toBe(true);
    expect(isDisallowedIp('2606:4700::1111')).toBe(false);
    expect(isDisallowedIp('not-an-ip')).toBe(false);
  });
});

describe('webhook DNS sabitleme', () => {
  it('genel adresi çözümleyip sabitler', async () => {
    lookup.mockResolvedValue([{ address: '93.184.216.34', family: 4 }]);

    await expect(resolveWebhookTarget('example.com')).resolves.toEqual({
      address: '93.184.216.34',
      family: 4,
    });
  });

  it('çözümlemede özel adres varsa tamamen reddeder (DNS rebinding)', async () => {
    lookup.mockResolvedValue([
      { address: '93.184.216.34', family: 4 },
      { address: '127.0.0.1', family: 4 },
    ]);

    await expect(resolveWebhookTarget('evil.example')).resolves.toBeNull();
  });

  it('sabitlenen adres istenen ana bilgisayardan bağımsız döner', () => {
    const cb = vi.fn();
    const pinned = createPinnedLookup('93.184.216.34', 4);

    pinned('evil.example', { all: true }, cb);

    expect(cb).toHaveBeenCalledWith(null, '93.184.216.34', 4);
  });
});
