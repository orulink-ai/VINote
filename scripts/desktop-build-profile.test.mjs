import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveDesktopProfile, publicTracingReceipt, validateDesktopIntegrationUrl } from './desktop-build-profile.mjs'

const tracing = { LANGFUSE_PUBLIC_KEY: 'pk-test', LANGFUSE_SECRET_KEY: 'sk-test' }
const input = { env: tracing, version: '0.5.0', buildId: '20260914T180000Z', publicConfig: {
  VINOTE_SUPABASE_URL: 'https://example.supabase.co', VINOTE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
} }

test('test and release packages use separate identities and one fixed public origin', () => {
  const release = resolveDesktopProfile(input)
  const testing = resolveDesktopProfile({ ...input, channel: 'test' })
  assert.equal(release.version, '0.5.0')
  assert.equal(testing.version, '0.5.0-test')
  assert.notEqual(release.identifier, testing.identifier)
  assert.notEqual(release.binaryName, testing.binaryName)
  assert.notEqual(release.backendName, testing.backendName)
  assert.equal(release.config.VILAB_SERVER_URL, 'https://api-hk.orulink.ai')
  assert.equal(testing.config.VILAB_SERVER_URL, 'https://api-hk.orulink.ai')
  assert.equal(testing.config.MEETING_REVIEW_MODEL, 'gpt-6-astra')
  assert.equal(release.config.MEETING_REVIEW_MODEL, testing.config.MEETING_REVIEW_MODEL)
})

test('review model preference can explicitly reuse the primary model', () => {
  const profile = resolveDesktopProfile({ ...input, env: { ...tracing, MEETING_REVIEW_MODEL: '' } })
  assert.equal(profile.config.MEETING_REVIEW_MODEL, '')
})

for (const channel of ['test', 'release']) test(`${channel} bundles the fixed shared integration endpoint without development Feishu secrets`, () => {
  const profile = resolveDesktopProfile({ ...input, channel, env: { ...tracing,
    VINOTE_INTEGRATION_URL: 'http://127.0.0.1:8900',
    FEISHU_APP_ID: 'fixture-id', FEISHU_APP_SECRET: 'fixture-secret',
    FEISHU_TENANT_KEY: 'fixture-tenant', VINOTE_WORKSPACE_URL: 'https://untrusted.invalid',
    VINOTE_STORAGE_SERVICE_KEY: 'fixture-private',
  }, publicConfig: { ...input.publicConfig, VINOTE_INTEGRATION_URL: 'https://untrusted.invalid' } })
  assert.equal(profile.config.VINOTE_INTEGRATION_URL, 'https://supabase-vinote.orulink.ai/vinote-api')
  assert.equal(profile.config.VINOTE_FEISHU_TRANSPORT, 'oauth')
  for (const key of ['FEISHU_APP_ID', 'FEISHU_APP_SECRET', 'FEISHU_TENANT_KEY', 'VINOTE_WORKSPACE_URL', 'VINOTE_STORAGE_SERVICE_KEY']) {
    assert.equal(Object.hasOwn(profile.config, key), false)
  }
})

test('both channels share accounts and integration but ignore legacy model origin overrides', () => {
  const integration = 'https://supabase-vinote.orulink.ai/vinote-api'
  for (const [channel, expected, opposite] of [
    ['test', 'https://api-hk.orulink.ai', 'https://api.orulink.ai'],
    ['release', 'https://api-hk.orulink.ai', 'http://192.168.1.143:9876'],
  ]) {
    const profile = resolveDesktopProfile({ ...input, channel, env: { ...tracing,
      VINOTE_INTEGRATION_URL: 'https://untrusted.invalid', VILAB_SERVER_URL: opposite,
      VINOTE_TEST_VILAB_SERVER_URL: opposite, VINOTE_RELEASE_VILAB_SERVER_URL: opposite,
    } })
    assert.equal(profile.config.VINOTE_INTEGRATION_URL, integration)
    assert.equal(profile.config.VILAB_SERVER_URL, expected)
    assert.equal(profile.config.VINOTE_SUPABASE_URL, input.publicConfig.VINOTE_SUPABASE_URL)
    assert.equal(profile.config.VINOTE_SUPABASE_PUBLISHABLE_KEY, input.publicConfig.VINOTE_SUPABASE_PUBLISHABLE_KEY)
  }
})

test('release integration validation rejects alternate origins, credentials, transport and extra routes', () => {
  const expected = 'https://supabase-vinote.orulink.ai/vinote-api'
  assert.equal(validateDesktopIntegrationUrl(expected), expected)
  assert.equal(validateDesktopIntegrationUrl(expected + '/'), expected)
  for (const value of ['', 'http://127.0.0.1:8900', 'https://api-hk.orulink.ai',
    'https://untrusted.invalid/vinote-api', expected + '/api', expected + '?key=fixture', expected + '#fragment',
    'https://user:fixture@supabase-vinote.orulink.ai/vinote-api',
    'https://supabase-vinote.orulink.ai:8443/vinote-api']) {
    assert.throws(() => validateDesktopIntegrationUrl(value))
  }
})

test('stale URL overrides cannot change the bundled public server or leak credentials', () => {
  const profile = resolveDesktopProfile({ ...input, env: { ...tracing,
    VILAB_SERVER_URL: 'http://localhost:1111', VILAB_API_KEY: 'private', APP_JWT_SECRET: 'private',
    VINOTE_RELEASE_VILAB_SERVER_URL: 'https://api.example.com/',
  } })
  assert.equal(profile.config.VILAB_SERVER_URL, 'https://api-hk.orulink.ai')
  assert.equal(profile.config.VILAB_API_KEY, undefined)
  assert.equal(profile.config.APP_JWT_SECRET, undefined)
})

test('invalid channel, file identifiers and bundled secret keys fail early', () => {
  assert.throws(() => resolveDesktopProfile({ ...input, channel: 'other' }))
  for (const buildId of ['../escape', '.', '..']) assert.throws(() => resolveDesktopProfile({ ...input, buildId }))
  assert.throws(() => resolveDesktopProfile({ ...input, env: { ...tracing, VINOTE_SUPABASE_PUBLISHABLE_KEY: 'sb_secret_bad' } }))
})

for (const channel of ['test', 'release']) {
  test(`${channel} defaults to tracing and supports an explicitly disabled package`, () => {
    const profile = resolveDesktopProfile({ ...input, channel, env: tracing })
    assert.equal(profile.config.LANGFUSE_ENABLED, 'true')
    assert.equal(profile.config.LANGFUSE_TRACING_ENVIRONMENT, channel === 'test' ? 'test' : 'production')
    assert.equal(profile.config.LANGFUSE_SECRET_KEY, tracing.LANGFUSE_SECRET_KEY)
    const disabled = resolveDesktopProfile({ ...input, channel, env: { ...tracing, LANGFUSE_ENABLED: 'false' } })
    assert.equal(disabled.config.LANGFUSE_ENABLED, 'false')
    assert.equal(disabled.config.LANGFUSE_SECRET_KEY, undefined)
    assert.equal(disabled.config.LANGFUSE_PUBLIC_KEY, undefined)
    assert.doesNotThrow(() => resolveDesktopProfile({ ...input, channel, env: { LANGFUSE_ENABLED: 'false' } }))
    assert.throws(() => resolveDesktopProfile({ ...input, channel, env: {} }), /Langfuse/)
    assert.throws(() => resolveDesktopProfile({ ...input, channel, env: { ...tracing, LANGFUSE_SECRET_KEY: ' ' } }), /Langfuse/)
    assert.throws(() => resolveDesktopProfile({ ...input, channel, env: { ...tracing, LANGFUSE_BASE_URL: 'https://user:password@example.com' } }), /Langfuse/)
  })
}

test('public tracing receipts omit deployment and trace coordinates', () => {
  assert.deepEqual(publicTracingReceipt({ observations: 8, mock_provider: true,
    environment: 'production', release: '0.3.0', trace_url: 'https://private.invalid/trace',
    trace_id: 'private-id', task_id: 'private-task', secret: 'private-secret' }),
  { observations: 8, mock_provider: true, environment: 'production', release: '0.3.0' })
})
