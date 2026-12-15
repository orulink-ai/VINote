import { createHash, createHmac } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { basename } from 'node:path'

export const DEFAULT_TOS_REGION = 'cn-beijing'
export const DEFAULT_TOS_PREFIX = 'vinote'

function sha256Hex(data) {
  return createHash('sha256').update(data).digest('hex')
}

function hmac(key, message) {
  return createHmac('sha256', key).update(message).digest()
}

export function normalizeTosPrefix(prefix = DEFAULT_TOS_PREFIX) {
  const cleaned = String(prefix || DEFAULT_TOS_PREFIX).replace(/^\/+|\/+$/g, '')
  if (!cleaned || !/^[a-z0-9][a-z0-9/_-]*$/i.test(cleaned) || cleaned.includes('..')) {
    throw new Error(`Invalid TOS prefix: ${prefix}`)
  }
  return cleaned
}

export function readTosConfig(env = process.env) {
  const accessKeyId = env.ORULINK_OTA_TOS_ACCESS_KEY_ID?.trim() || ''
  const accessKeySecret = env.ORULINK_OTA_TOS_ACCESS_KEY_SECRET?.trim() || ''
  const bucket = env.ORULINK_OTA_TOS_BUCKET?.trim() || ''
  const region = env.ORULINK_OTA_TOS_REGION?.trim() || DEFAULT_TOS_REGION
  const prefix = normalizeTosPrefix(env.ORULINK_OTA_TOS_PREFIX || DEFAULT_TOS_PREFIX)
  const s3Host = env.ORULINK_OTA_TOS_S3_HOST?.trim() || (bucket ? `${bucket}.tos-s3-${region}.volces.com` : '')
  const publicBaseUrl = (
    env.ORULINK_OTA_TOS_PUBLIC_BASE_URL?.trim() ||
    (bucket ? `https://${bucket}.tos-${region}.volces.com` : '')
  ).replace(/\/+$/, '')

  return {
    configured: Boolean(accessKeyId && accessKeySecret && bucket && s3Host && publicBaseUrl),
    accessKeyId,
    accessKeySecret,
    bucket,
    region,
    prefix,
    s3Host,
    publicBaseUrl,
  }
}

/**
 * Ensures every write stays strictly inside `<prefix>/` so other bucket directories
 * are never touched.
 */
export function buildScopedObjectKey(prefix, relativePath) {
  const root = normalizeTosPrefix(prefix)
  const rel = String(relativePath || '').replace(/^\/+/, '')
  if (!rel || rel.includes('..') || rel.includes('\\')) {
    throw new Error(`Invalid TOS object relative path: ${relativePath}`)
  }
  const key = `${root}/${rel}`
  if (!key.startsWith(`${root}/`)) {
    throw new Error(`Refusing to write outside TOS prefix ${root}/`)
  }
  return key
}

export function publicTosUrl(publicBaseUrl, prefix, relativePath) {
  const base = String(publicBaseUrl || '').replace(/\/+$/, '')
  if (!/^https:\/\//i.test(base)) {
    throw new Error(`Invalid TOS public base URL: ${publicBaseUrl}`)
  }
  const key = buildScopedObjectKey(prefix, relativePath)
  const encoded = key.split('/').map(segment => encodeURIComponent(segment)).join('/')
  return `${base}/${encoded}`
}

export function signTosRequest({ method, host, region, path, query = '', body = Buffer.alloc(0), contentType = '', accessKeyId, accessKeySecret, now = new Date() }) {
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '')
  const dateStamp = amzDate.slice(0, 8)
  const payloadHash = sha256Hex(body)
  const headersToSign = {
    ...(contentType ? { 'content-type': contentType } : {}),
    host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  }
  const sortedKeys = Object.keys(headersToSign).sort()
  const canonicalHeaders = sortedKeys.map(k => `${k}:${headersToSign[k]}\n`).join('')
  const signedHeaders = sortedKeys.join(';')
  const canonicalPath = '/' + path.replace(/^\/+/, '').split('/').map(s => encodeURIComponent(s)).join('/')
  const canonicalRequest = [
    method.toUpperCase(),
    canonicalPath,
    query,
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n')

  const credentialScope = `${dateStamp}/${region}/s3/aws4_request`
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n')

  const kDate = hmac(`AWS4${accessKeySecret}`, dateStamp)
  const kRegion = hmac(kDate, region)
  const kService = hmac(kRegion, 's3')
  const kSigning = hmac(kService, 'aws4_request')
  const signature = createHmac('sha256', kSigning).update(stringToSign).digest('hex')

  return {
    url: `https://${host}${canonicalPath}${query ? `?${query}` : ''}`,
    headers: {
      ...(contentType ? { 'Content-Type': contentType } : {}),
      'x-amz-date': amzDate,
      'x-amz-content-sha256': payloadHash,
      Authorization: `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
    },
  }
}

export async function uploadTosObject(config, relativePath, body, { contentType = 'application/octet-stream', cacheControl = 'public, max-age=31536000, immutable' } = {}) {
  if (!config.configured) {
    throw new Error('Volcengine TOS is not configured (set ORULINK_OTA_TOS_ACCESS_KEY_ID, ORULINK_OTA_TOS_ACCESS_KEY_SECRET, and ORULINK_OTA_TOS_BUCKET)')
  }
  const key = buildScopedObjectKey(config.prefix, relativePath)
  const buffer = Buffer.isBuffer(body) ? body : Buffer.from(body)
  const signed = signTosRequest({
    method: 'PUT',
    host: config.s3Host,
    region: config.region,
    path: key,
    body: buffer,
    contentType,
    accessKeyId: config.accessKeyId,
    accessKeySecret: config.accessKeySecret,
  })
  const response = await fetch(signed.url, {
    method: 'PUT',
    headers: {
      ...signed.headers,
      'Cache-Control': cacheControl,
    },
    body: buffer,
  })
  if (!response.ok) {
    const detail = await response.text().catch(() => '')
    throw new Error(`TOS upload failed (${response.status}) for ${key}: ${detail.slice(0, 300)}`)
  }
  return {
    key,
    url: publicTosUrl(config.publicBaseUrl, config.prefix, relativePath),
    bytes: buffer.length,
    sha256: sha256Hex(buffer),
  }
}

export async function uploadTosFile(config, relativePath, filePath, options = {}) {
  const bytes = readFileSync(filePath)
  return uploadTosObject(config, relativePath, bytes, options)
}

export function buildTosDesktopLatest(plan, publicBaseUrl, prefix = DEFAULT_TOS_PREFIX) {
  const platforms = {}
  for (const [target, entry] of Object.entries(plan.latest.platforms || {})) {
    const fileName = decodeURIComponent(basename(new URL(entry.url).pathname))
    platforms[target] = {
      signature: entry.signature,
      url: publicTosUrl(publicBaseUrl, prefix, `desktop/v${plan.version}/${fileName}`),
    }
  }
  return {
    version: plan.latest.version,
    notes: plan.latest.notes,
    pub_date: plan.latest.pub_date,
    platforms,
  }
}

export function buildTosAndroidLatest({ version, notes = '', apkName, apkBytes, apkSha256, publicBaseUrl, prefix = DEFAULT_TOS_PREFIX }) {
  const tag = version.startsWith('v') ? version : `v${version}`
  const url = publicTosUrl(publicBaseUrl, prefix, `android/${tag}/${apkName}`)
  return {
    tag_name: tag,
    draft: false,
    prerelease: false,
    body: notes,
    html_url: url,
    source: 'tos',
    assets: [
      {
        name: apkName,
        size: apkBytes,
        digest: `sha256:${apkSha256.toLowerCase()}`,
        browser_download_url: url,
      },
    ],
  }
}
