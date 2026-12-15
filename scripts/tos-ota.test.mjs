import test from 'node:test'
import assert from 'node:assert/strict'
import { buildScopedObjectKey, buildTosAndroidLatest, buildTosDesktopLatest, publicTosUrl } from './tos-ota.mjs'
import { resolveDesktopUpdaterEndpoints, UPDATE_ENDPOINT } from './ota-release.mjs'

test('buildScopedObjectKey enforces vinote prefix isolation', () => {
  assert.equal(buildScopedObjectKey('vinote', 'desktop/latest.json'), 'vinote/desktop/latest.json')
  assert.equal(buildScopedObjectKey('/vinote/', '/android/v0.1.14/app.apk'), 'vinote/android/v0.1.14/app.apk')
  assert.throws(() => buildScopedObjectKey('vinote', '../other/file.json'))
  assert.throws(() => buildScopedObjectKey('../escape', 'desktop/latest.json'))
})

test('resolveDesktopUpdaterEndpoints prioritizes GitHub and appends TOS fallback', () => {
  const endpoints = resolveDesktopUpdaterEndpoints(
    { ORULINK_OTA_TOS_PUBLIC_BASE_URL: 'https://ota-bucket.tos-cn-beijing.volces.com' },
    { endpoints: [UPDATE_ENDPOINT] },
  )
  assert.deepEqual(endpoints, [
    UPDATE_ENDPOINT,
    'https://ota-bucket.tos-cn-beijing.volces.com/vinote/desktop/latest.json',
  ])
})

test('buildTosDesktopLatest rewrites asset URLs to TOS while preserving signatures', () => {
  const latest = buildTosDesktopLatest(
    {
      version: '0.3.12',
      latest: {
        version: '0.3.12',
        notes: 'Fix audio',
        pub_date: '2026-12-04T08:00:00Z',
        platforms: {
          'windows-x86_64': {
            signature: 'SIG_WIN',
            url: 'https://github.com/vilab-orulink/Vinote-public/releases/download/v0.3.12/VINote_0.3.12_x64-setup.exe',
          },
        },
      },
    },
    'https://ota-bucket.tos-cn-beijing.volces.com',
  )
  assert.equal(
    latest.platforms['windows-x86_64'].url,
    'https://ota-bucket.tos-cn-beijing.volces.com/vinote/desktop/v0.3.12/VINote_0.3.12_x64-setup.exe',
  )
  assert.equal(latest.platforms['windows-x86_64'].signature, 'SIG_WIN')
})

test('buildTosAndroidLatest emits Android release manifest compatible with App updater', () => {
  const manifest = buildTosAndroidLatest({
    version: '0.1.14',
    notes: 'UI polish',
    apkName: 'VINote-0.1.14.apk',
    apkBytes: 52428800,
    apkSha256: 'a'.repeat(64),
    publicBaseUrl: 'https://ota-bucket.tos-cn-beijing.volces.com',
  })
  assert.equal(manifest.tag_name, 'v0.1.14')
  assert.equal(manifest.assets[0].digest, `sha256:${'a'.repeat(64)}`)
  assert.equal(
    manifest.assets[0].browser_download_url,
    publicTosUrl('https://ota-bucket.tos-cn-beijing.volces.com', 'vinote', 'android/v0.1.14/VINote-0.1.14.apk'),
  )
})
