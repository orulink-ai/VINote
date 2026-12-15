import { createHash } from 'node:crypto'
import { desktopIntegrationUrl, serviceOrigin } from './service-environments.mjs'

export function validateDesktopIntegrationUrl(value) {
  const url = new URL(value)
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash
      || ![desktopIntegrationUrl, desktopIntegrationUrl + '/'].includes(value)) {
    throw new Error('Desktop packages require the fixed shared VINote integration endpoint')
  }
  return desktopIntegrationUrl
}

export function resolveDesktopProfile({ channel = 'release', version, env = {}, publicConfig, buildId }) {
  if (!['release', 'test'].includes(channel)) throw new Error('Channel must be release or test')
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error('Base version must be major.minor.patch')
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(buildId)) throw new Error('Invalid build ID')
  const tracingEnabled = env.LANGFUSE_ENABLED !== 'false'
  const test = channel === 'test'
  const origin = serviceOrigin(test ? 'lan' : 'public')
  const url = new URL(origin)
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash || url.pathname !== '/') {
    throw new Error('VILab URL must be an HTTP(S) origin without credentials, query or path')
  }
  const config = {
    VILAB_SERVER_URL: url.origin,
    VINOTE_FEISHU_TRANSPORT: env.VINOTE_FEISHU_TRANSPORT?.trim() || 'oauth',
    VINOTE_INTEGRATION_URL: validateDesktopIntegrationUrl(desktopIntegrationUrl),
    VINOTE_SUPABASE_URL: env.VINOTE_SUPABASE_URL || publicConfig.VINOTE_SUPABASE_URL,
    VINOTE_SUPABASE_PUBLISHABLE_KEY: env.VINOTE_SUPABASE_PUBLISHABLE_KEY || publicConfig.VINOTE_SUPABASE_PUBLISHABLE_KEY,
    LANGFUSE_RELEASE: test ? `${version}-test` : version,
    LANGFUSE_ENABLED: String(tracingEnabled),
    LANGFUSE_BASE_URL: env.LANGFUSE_BASE_URL || 'http://192.168.1.118:3000',
    LANGFUSE_PUBLIC_KEY: tracingEnabled ? env.LANGFUSE_PUBLIC_KEY?.trim() : undefined,
    LANGFUSE_SECRET_KEY: tracingEnabled ? env.LANGFUSE_SECRET_KEY?.trim() : undefined,
    LANGFUSE_CAPTURE_CONTENT: 'true',
    LANGFUSE_TRACING_ENVIRONMENT: test ? 'test' : 'production',
    MEETING_REVIEW_MODEL: env.MEETING_REVIEW_MODEL ?? publicConfig.MEETING_REVIEW_MODEL ?? 'gpt-6-astra',
  }
  if (!config.VINOTE_SUPABASE_URL || !config.VINOTE_SUPABASE_PUBLISHABLE_KEY?.startsWith('sb_publishable_')) {
    throw new Error('Email accounts require a Supabase URL and publishable key; secret keys cannot be bundled')
  }
  if (tracingEnabled && (!config.LANGFUSE_PUBLIC_KEY || !config.LANGFUSE_SECRET_KEY)) {
    throw new Error('Langfuse project credentials are required for both desktop channels')
  }
  const tracingUrl = new URL(config.LANGFUSE_BASE_URL)
  if (!['http:', 'https:'].includes(tracingUrl.protocol) || tracingUrl.username || tracingUrl.password
      || tracingUrl.search || tracingUrl.hash || tracingUrl.pathname !== '/') {
    throw new Error('Langfuse URL must be an HTTP(S) origin without credentials, query or path')
  }
  config.LANGFUSE_BASE_URL = tracingUrl.origin
  return {
    channel, buildId, version: config.LANGFUSE_RELEASE,
    productName: test ? 'VINote Test' : 'VINote',
    identifier: test ? 'app.vinote.desktop.test' : 'app.vinote.desktop',
    binaryName: test ? 'vinote-test' : 'vinote',
    backendName: test ? 'vinote-test-backend' : 'vinote-backend',
    config,
  }
}

export function checksum(contents) {
  return createHash('sha256').update(contents).digest('hex')
}

// Release assets contain validation results, never deployment coordinates.
export function publicTracingReceipt(receipt) {
  return Object.fromEntries(['observations', 'mock_provider', 'environment', 'release']
    .filter(key => Object.hasOwn(receipt, key)).map(key => [key, receipt[key]]))
}
