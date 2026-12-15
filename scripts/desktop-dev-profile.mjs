import { desktopIntegrationUrl, serviceOrigin } from './service-environments.mjs'

export function resolveDesktopDevProfile({ environment = 'lan', version } = {}) {
  const server = serviceOrigin(environment)
  const lan = environment === 'lan'
  return {
    environment,
    server,
    integrationUrl: desktopIntegrationUrl,
    feishuTransport: process.env.VINOTE_FEISHU_TRANSPORT?.trim() || "oauth",
    productName: lan ? 'VINote Test Dev' : 'VINote Public Dev',
    identifier: lan ? 'app.vinote.desktop.test.dev' : 'app.vinote.desktop.dev',
    tracingEnvironment: 'development',
    release: `${version}-dev-${environment}`,
  }
}
