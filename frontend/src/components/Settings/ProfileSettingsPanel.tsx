import { useEffect, useState } from 'react'
import { Laptop, Mail, RefreshCw, Smartphone, Trash2 } from 'lucide-react'
import { useI18n } from '../../lib/i18n'
import { apiFetch } from '../../lib/api'
import { Button } from '../ui/button'

interface ProfileSettingsPanelProps {
  email?: string
}

interface DeviceSessionItem {
  sessionId: string
  deviceName: string
  createdAt: string
  revokedAt?: string | null
  current?: boolean
}

export function ProfileSettingsPanel({ email }: ProfileSettingsPanelProps) {
  const { copy, locale } = useI18n()
  const zh = locale.startsWith('zh')
  const [sessions, setSessions] = useState<DeviceSessionItem[]>([])
  const [loading, setLoading] = useState(false)
  const [revokingId, setRevokingId] = useState<string | null>(null)

  const loadSessions = async () => {
    setLoading(true)
    try {
      const resp = await apiFetch('/api/v1/auth/device-sessions')
      if (resp.ok) {
        const data = await resp.json()
        setSessions(Array.isArray(data.sessions) ? data.sessions.filter((s: DeviceSessionItem) => !s.revokedAt) : [])
      }
    } catch {
      // keep silent when offline
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (email) void loadSessions()
  }, [email])

  const handleRevoke = async (sessionId: string) => {
    setRevokingId(sessionId)
    try {
      const resp = await apiFetch(`/api/v1/auth/device-sessions/${encodeURIComponent(sessionId)}`, { method: 'DELETE' })
      if (resp.ok) {
        setSessions(prev => prev.filter(s => s.sessionId !== sessionId))
      }
    } finally {
      setRevokingId(null)
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">{copy.settings.email}</p>
        <div className="flex min-w-0 items-center gap-2.5 rounded-xl border border-border/70 bg-card px-4 py-3 text-sm">
          <Mail className="size-4 text-muted-foreground" />
          <span className="min-w-0 break-all font-medium">{email || copy.settings.notSignedIn}</span>
        </div>
      </div>

      {email && (
        <div>
          <div className="mb-2 flex items-center justify-between">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              {zh ? '已登录设备' : 'Active devices'}
            </p>
            <Button type="button" variant="ghost" size="sm" onClick={() => void loadSessions()} disabled={loading} className="h-7 gap-1.5 text-xs text-muted-foreground">
              <RefreshCw className={`size-3.5 ${loading ? 'animate-spin' : ''}`} />
              {zh ? '刷新' : 'Refresh'}
            </Button>
          </div>
          <div className="divide-y divide-border/70 overflow-hidden rounded-xl border border-border/70 bg-card">
            {sessions.length === 0 ? (
              <div className="px-4 py-4 text-xs text-muted-foreground">
                {loading ? (zh ? '正在加载设备列表…' : 'Loading devices…') : (zh ? '仅当前设备在线' : 'Only this device is signed in')}
              </div>
            ) : (
              sessions.map(session => {
                const isMobile = /android|iphone|ios|mobile/i.test(session.deviceName)
                const Icon = isMobile ? Smartphone : Laptop
                return (
                  <div key={session.sessionId} className="flex items-center justify-between gap-3 px-4 py-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-secondary text-foreground/80">
                        <Icon className="size-4" />
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-sm font-medium text-foreground">{session.deviceName}</span>
                          {session.current && (
                            <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                              {zh ? '当前设备' : 'This device'}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground">
                          {session.createdAt ? new Date(session.createdAt).toLocaleString() : ''}
                        </p>
                      </div>
                    </div>
                    {!session.current && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={revokingId === session.sessionId}
                        onClick={() => void handleRevoke(session.sessionId)}
                        className="h-8 gap-1 text-xs text-muted-foreground hover:text-destructive"
                      >
                        <Trash2 className="size-3.5" />
                        {zh ? '下线' : 'Revoke'}
                      </Button>
                    )}
                  </div>
                )
              })
            )}
          </div>
        </div>
      )}
    </div>
  )
}
