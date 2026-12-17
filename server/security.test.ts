import test from 'node:test';
import assert from 'node:assert/strict';
import {
  areDemoAccountsEnabled,
  assertProductionSecurityConfig,
  hashPassword,
  LoginBruteForceGuard,
  signSessionToken,
  verifyPassword,
  verifySessionToken,
} from './auth.ts';
import { isPrivateOrReservedIp, validateSafeExternalUrl } from './domain.ts';
import { validateConnectorAuthEnvName } from './scanner.ts';

test('assertProductionSecurityConfig rejects missing or weak SESSION_SECRET in production', () => {
  const prevNodeEnv = process.env.NODE_ENV;
  const prevSecret = process.env.SESSION_SECRET;

  try {
    process.env.NODE_ENV = 'production';
    delete process.env.SESSION_SECRET;
    assert.throws(() => assertProductionSecurityConfig(), /SESSION_SECRET/);

    process.env.SESSION_SECRET = 'short-secret';
    assert.throws(() => assertProductionSecurityConfig(), /SESSION_SECRET/);

    process.env.SESSION_SECRET = 'MY_SESSION_SECRET';
    assert.throws(() => assertProductionSecurityConfig(), /SESSION_SECRET/);

    process.env.SESSION_SECRET = '0123456789abcdef0123456789abcdef_strong_prod_key';
    assert.doesNotThrow(() => assertProductionSecurityConfig());
  } finally {
    process.env.NODE_ENV = prevNodeEnv;
    if (prevSecret === undefined) delete process.env.SESSION_SECRET;
    else process.env.SESSION_SECRET = prevSecret;
  }
});

test('areDemoAccountsEnabled strictly disables demo sessions in production', () => {
  const prevNodeEnv = process.env.NODE_ENV;
  const prevDemo = process.env.ALLOW_DEMO_ACCOUNTS;

  try {
    process.env.NODE_ENV = 'production';
    process.env.ALLOW_DEMO_ACCOUNTS = 'true';
    assert.equal(areDemoAccountsEnabled(), false);

    process.env.NODE_ENV = 'development';
    process.env.ALLOW_DEMO_ACCOUNTS = 'false';
    assert.equal(areDemoAccountsEnabled(), false);

    delete process.env.ALLOW_DEMO_ACCOUNTS;
    assert.equal(areDemoAccountsEnabled(), true);
  } finally {
    process.env.NODE_ENV = prevNodeEnv;
    if (prevDemo === undefined) delete process.env.ALLOW_DEMO_ACCOUNTS;
    else process.env.ALLOW_DEMO_ACCOUNTS = prevDemo;
  }
});

test('scrypt password hashing and HMAC session signing reject tampered tokens', () => {
  const hash = hashPassword('RwandaStrongPass!2026');
  assert.equal(verifyPassword('RwandaStrongPass!2026', hash), true);
  assert.equal(verifyPassword('wrong-password', hash), false);

  const token = signSessionToken({ id: 'usr-1', email: 'admin@rw.com', role: 'super_admin' });
  const verified = verifySessionToken(token);
  assert.equal(verified?.userId, 'usr-1');
  assert.equal(verified?.role, 'super_admin');

  const tampered = `${token.slice(0, -3)}xyz`;
  assert.equal(verifySessionToken(tampered), null);
});

test('LoginBruteForceGuard enforces lockout after threshold and resets on success', () => {
  const guard = new LoginBruteForceGuard(3, 30_000);
  const key = 'user:1.2.3.4:test@rw';
  const t0 = 1_700_000_000_000;

  guard.recordFailure(key, t0);
  guard.recordFailure(key, t0 + 1000);
  assert.equal(guard.checkAllowed(key, t0 + 1500).allowed, true);

  guard.recordFailure(key, t0 + 2000);
  const locked = guard.checkAllowed(key, t0 + 3000);
  assert.equal(locked.allowed, false);
  assert.ok(locked.retryAfterSeconds >= 25);

  guard.recordSuccess(key);
  assert.equal(guard.checkAllowed(key, t0 + 3500).allowed, true);
});

test('SSRF URL and IP validators block loopback, metadata, CGNAT, IPv6 ULA, and integer/hex IPs', () => {
  assert.equal(isPrivateOrReservedIp('127.0.0.1'), true);
  assert.equal(isPrivateOrReservedIp('100.64.0.5'), true);
  assert.equal(isPrivateOrReservedIp('169.254.169.254'), true);
  assert.equal(isPrivateOrReservedIp('::ffff:127.0.0.1'), true);
  assert.equal(isPrivateOrReservedIp('fd00::1'), true);
  assert.equal(isPrivateOrReservedIp('197.243.14.1'), false);

  assert.equal(validateSafeExternalUrl('http://0x7f000001/admin').valid, false);
  assert.equal(validateSafeExternalUrl('http://2130706433/admin').valid, false);
  assert.equal(validateSafeExternalUrl('https://user:pass@example.rw/feed.json').valid, false);
  assert.equal(validateSafeExternalUrl('file:///etc/passwd').valid, false);
  assert.equal(validateSafeExternalUrl('https://partner.kigalitech.rw/api/products').valid, true);
});

test('validateConnectorAuthEnvName blocks reserved server secrets', () => {
  assert.equal(validateConnectorAuthEnvName('SESSION_SECRET').valid, false);
  assert.equal(validateConnectorAuthEnvName('PGPASSWORD').valid, false);
  assert.equal(validateConnectorAuthEnvName('DATABASE_URL').valid, false);
  assert.equal(validateConnectorAuthEnvName('GEMINI_API_KEY').valid, false);
  assert.equal(validateConnectorAuthEnvName('lowercase_bad').valid, false);
  assert.equal(validateConnectorAuthEnvName('PARTNER_FEED_TOKEN').valid, true);
});
