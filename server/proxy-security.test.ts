import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildUpstreamChatSpec,
  isRestrictedIpv4,
  normalizeModelForProvider,
  resolveApiKey,
  SlidingWindowRateLimiter,
  validateCustomBaseUrl,
  validatePushEndpointUrl,
} from './proxy-security';

test('isRestrictedIpv4 blocks loopback, private, metadata, and non-IPv4 addresses', () => {
  assert.equal(isRestrictedIpv4('127.0.0.1'), true);
  assert.equal(isRestrictedIpv4('10.0.0.5'), true);
  assert.equal(isRestrictedIpv4('172.16.4.2'), true);
  assert.equal(isRestrictedIpv4('192.168.1.10'), true);
  assert.equal(isRestrictedIpv4('169.254.169.254'), true);
  assert.equal(isRestrictedIpv4('::1'), true);
  assert.equal(isRestrictedIpv4('93.184.216.34'), false);
});

test('buildUpstreamChatSpec sets Forge the Swarm X-Title on OpenRouter and strips groq/ prefix', () => {
  const orSpec = buildUpstreamChatSpec(
    'openrouter',
    'meta-llama/llama-3.3-70b-instruct',
    'or-key',
    undefined,
    { appOrigin: 'https://forge.example.com' }
  );
  assert.equal(orSpec.headers['X-Title'], 'Forge the Swarm');
  assert.equal(orSpec.headers['HTTP-Referer'], 'https://forge.example.com');
  assert.equal(orSpec.normalizedModel, 'meta-llama/llama-3.3-70b-instruct');

  assert.equal(normalizeModelForProvider('groq', 'groq/llama-3.3-70b-versatile'), 'llama-3.3-70b-versatile');
  assert.equal(normalizeModelForProvider('groq', 'llama-3.1-8b-instant'), 'llama-3.1-8b-instant');
});

test('resolveApiKey prioritizes user key and requires valid serverAccessToken for server keys', () => {
  const env = {
    groqApiKey: 'server-groq-key',
    serverCreditAccessToken: 'secret-credit-token',
  };

  // User key always takes precedence
  const r1 = resolveApiKey('groq', 'user-key', 'secret-credit-token', env);
  assert.deepEqual(r1, { apiKey: 'user-key', source: 'user' });

  // Anonymous visitor gets no server key
  const r2 = resolveApiKey('groq', '', undefined, env);
  assert.deepEqual(r2, { apiKey: null, source: 'none' });

  // Wrong token gets no server key
  const r3 = resolveApiKey('groq', '', 'wrong-token', env);
  assert.deepEqual(r3, { apiKey: null, source: 'none' });

  // Matching token unlocks server key
  const r4 = resolveApiKey('groq', '', 'secret-credit-token', env);
  assert.deepEqual(r4, { apiKey: 'server-groq-key', source: 'server' });
});

test('validateCustomBaseUrl enforces allowlist, public IPv4 DNS, and explicit Ollama bridge exception', async () => {
  const env = {
    customApiOrigins: 'https://inference.example.com',
    ollamaBridgeUrl: 'http://localhost:11434/v1',
  };

  // Unapproved origin rejected
  const unapproved = await validateCustomBaseUrl('https://evil.example.com/v1', env, async () => [
    { address: '93.184.216.34', family: 4 },
  ]);
  assert.equal(unapproved.allowed, false);

  // Approved origin resolving to private IP rejected
  const privateDns = await validateCustomBaseUrl('https://inference.example.com/v1', env, async () => [
    { address: '169.254.169.254', family: 4 },
  ]);
  assert.equal(privateDns.allowed, false);

  // Approved origin resolving to public IPv4 allowed
  const publicDns = await validateCustomBaseUrl('https://inference.example.com/v1', env, async () => [
    { address: '93.184.216.34', family: 4 },
  ]);
  assert.equal(publicDns.allowed, true);
  assert.equal(publicDns.isOllamaBridge, false);

  // Exact configured Ollama bridge allowed
  const bridge = await validateCustomBaseUrl('http://localhost:11434/v1', env);
  assert.equal(bridge.allowed, true);
  assert.equal(bridge.isOllamaBridge, true);
});

test('validatePushEndpointUrl blocks non-https and private endpoints', () => {
  assert.equal(validatePushEndpointUrl('https://fcm.googleapis.com/fcm/send/abc'), true);
  assert.equal(validatePushEndpointUrl('http://fcm.googleapis.com/fcm/send/abc'), false);
  assert.equal(validatePushEndpointUrl('https://127.0.0.1/push'), false);
  assert.equal(validatePushEndpointUrl('https://localhost/push'), false);
});

test('SlidingWindowRateLimiter enforces 60 req/min limit', () => {
  const limiter = new SlidingWindowRateLimiter(3, 60_000);
  const t = 1_000_000;
  assert.equal(limiter.check('1.2.3.4', t).allowed, true);
  assert.equal(limiter.check('1.2.3.4', t + 10).allowed, true);
  assert.equal(limiter.check('1.2.3.4', t + 20).allowed, true);
  assert.equal(limiter.check('1.2.3.4', t + 30).allowed, false);
  assert.equal(limiter.check('1.2.3.4', t + 61_000).allowed, true);
});
