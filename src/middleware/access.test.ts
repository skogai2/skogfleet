import assert from 'node:assert/strict';
import test from 'node:test';
import type { Request, Response } from 'express';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { accessConfig, guardHost } from './access.ts';

const config = { host: 'fleet.example.com', team: 'team.example.com', aud: 'aud1', allow: ['me@example.com'] };
const good = await generateKeyPair('RS256');
const other = await generateKeyPair('RS256');
const keys = createLocalJWKSet({ keys: [{ ...(await exportJWK(good.publicKey)), alg: 'RS256' }] });

const sign = (email: string, { aud = 'aud1', iss = 'https://team.example.com', exp = '1h', key = good.privateKey } = {}) =>
  new SignJWT({ email }).setProtectedHeader({ alg: 'RS256' }).setIssuer(iss).setAudience(aud).setExpirationTime(exp).sign(key);

/** 200 when the request got through, else the status it was refused with. */
async function ask(hostname: string, headers: Record<string, string> = {}, cfg: typeof config | null = config) {
  let status = 0;
  const res = { status: (code: number) => ((status = code), { json: () => undefined }) };
  const req = { hostname, get: (name: string) => headers[name.toLowerCase()] };
  await guardHost(cfg, keys)(req as unknown as Request, res as unknown as Response, () => (status = 200));
  return status;
}
const withToken = (token: string) => ask(config.host, { 'cf-access-jwt-assertion': token });

test('this machine passes, other names do not', async () => {
  assert.equal(await ask('127.0.0.1'), 200);
  assert.equal(await ask('[::1]'), 200);
  assert.equal(await ask('localhost', {}, null), 200);
  assert.equal(await ask('evil.example.com'), 403);
  assert.equal(await ask(config.host, {}, null), 403);
  assert.equal(await ask('localhost', { 'cf-ray': 'x' }), 403);
});

test('the public host needs a valid token for an allowed person', async () => {
  assert.equal(await ask(config.host), 401);
  assert.equal(await withToken(await sign('Me@example.com')), 200);
  assert.equal(await withToken(await sign('you@example.com')), 403);
  assert.equal(await withToken(await sign('me@example.com', { aud: 'aud2' })), 401);
  assert.equal(await withToken(await sign('me@example.com', { iss: 'https://evil.example.com' })), 401);
  assert.equal(await withToken(await sign('me@example.com', { exp: '-1h' })), 401);
  assert.equal(await withToken(await sign('me@example.com', { key: other.privateKey })), 401);
});

test('a public host without its Access settings stops the server', () => {
  assert.equal(accessConfig({}), null);
  assert.throws(() => accessConfig({ FLEET_PUBLIC_HOST: 'fleet.example.com' }));
});
