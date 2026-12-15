import { useMemo, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Check, Play, UserRound, X } from 'lucide-react'
import type { TranscriptEvidence } from '@/lib/noteTranscript'
import {
  extractTranscriptNameSuggestions,
  replaceSpeakerInMarkdown,
} from '@/lib/speakerRename'
import { CRAFT_SPRING } from '@/components/ui/craft-primitives'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

interface SpeakerSample {
  speakerId: string
  sampleStart: number
  label: string
}

function defaultSpeakerLabel(speakerId: string): string {
  const match = speakerId.match(/(\d+)$/)
  return match ? `说话人 ${match[1]}` : speakerId
}

export function SpeakerQuickRenameBar({
  evidence,
  onSeek,
  onSaveAlias,
  onSyncMarkdown,
  zh = true,
}: {
  evidence: TranscriptEvidence | null
  onSeek?: (seconds: number) => void
  onSaveAlias: (speakerId: string, label: string) => Promise<void>
  onSyncMarkdown?: (speakerId: string, nextName: string, previousAlias?: string) => Promise<void>
  zh?: boolean
}) {
  const [editingId, setEditingId] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [syncToMinutes, setSyncToMinutes] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const samples = useMemo<SpeakerSample[]>(() => {
    if (!evidence?.segments?.length) return []
    const byId = new Map<string, { start: number; len: number }>()
    for (const seg of evidence.segments) {
      const sid = (seg.speaker_id || '').trim()
      if (!sid || sid === 'speaker_unknown' || sid === 'speaker_overlap') continue
      const textLen = (seg.text || '').trim().length
      const existing = byId.get(sid)
      if (!existing || textLen > existing.len) {
        byId.set(sid, { start: seg.start ?? 0, len: textLen })
      }
    }
    return [...byId.entries()].map(([speakerId, info]) => ({
      speakerId,
      sampleStart: info.start,
      label: evidence.aliases?.[speakerId]?.trim() || defaultSpeakerLabel(speakerId),
    }))
  }, [evidence])

  const suggestions = useMemo(() => {
    if (!evidence?.segments?.length) return []
    const fullText = evidence.segments.map(s => s.text || '').join('\n')
    return extractTranscriptNameSuggestions(fullText)
  }, [evidence])

  if (!samples.length) return null

  const editingSample = samples.find(s => s.speakerId === editingId)

  const handleConfirm = async () => {
    if (!editingSample || busy) return
    const nextName = draft.trim()
    if (!nextName) return
    setBusy(true)
    setError('')
    try {
      const previousAlias = evidence?.aliases?.[editingSample.speakerId]?.trim()
      await onSaveAlias(editingSample.speakerId, nextName)
      if (syncToMinutes && onSyncMarkdown) {
        await onSyncMarkdown(editingSample.speakerId, nextName, previousAlias)
      }
      setEditingId(null)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : zh ? '保存失败，请重试' : 'Failed to save')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="craft-card mx-auto mb-3 w-full max-w-3xl px-4 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
          <UserRound className="size-3.5 text-primary" aria-hidden="true" />
          {zh ? '参会说话人（点 ▶ 试听，点名字可同步改名）' : 'Speakers (click ▶ to audition, name to rename)'}
        </span>
      </div>

      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        {samples.map(item => {
          const active = editingId === item.speakerId
          return (
            <div
              key={item.speakerId}
              className={`inline-flex items-center overflow-hidden rounded-full border text-xs transition-colors ${
                active
                  ? 'border-primary/40 bg-accent text-foreground'
                  : 'border-border/80 bg-secondary/60 text-foreground hover:bg-[hsl(var(--surface-hover))]'
              }`}
            >
              {onSeek && (
                <button
                  type="button"
                  aria-label={`${zh ? '试听' : 'Audition'} ${item.label}`}
                  onClick={() => onSeek(item.sampleStart)}
                  className="grid place-items-center py-1.5 pl-2.5 pr-1.5 text-primary transition-colors hover:bg-primary/10"
                >
                  <Play className="size-3 fill-current" aria-hidden="true" />
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  if (active) {
                    setEditingId(null)
                  } else {
                    setEditingId(item.speakerId)
                    setDraft(item.label)
                    setError('')
                  }
                }}
                className="py-1.5 pl-1.5 pr-3 font-medium"
              >
                {item.label}
              </button>
            </div>
          )
        })}
      </div>

      <AnimatePresence initial={false}>
        {editingSample && (
          <motion.div
            key={editingSample.speakerId}
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={CRAFT_SPRING}
            className="overflow-hidden"
          >
            <div className="mt-3 flex flex-col gap-2.5 rounded-xl border border-border/70 bg-background/70 p-3">
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  value={draft}
                  onChange={e => setDraft(e.target.value)}
                  placeholder={zh ? '输入真实姓名或角色' : 'Enter speaker name'}
                  className="h-8 max-w-xs rounded-lg bg-card text-xs"
                  onKeyDown={e => {
                    if (e.key === 'Enter') void handleConfirm()
                    if (e.key === 'Escape') setEditingId(null)
                  }}
                />
                <Button size="sm" className="h-8 rounded-lg px-3 text-xs" disabled={busy || !draft.trim()} onClick={() => void handleConfirm()}>
                  <Check className="mr-1 size-3.5" />
                  {zh ? '保存' : 'Save'}
                </Button>
                <Button size="sm" variant="ghost" className="h-8 rounded-lg px-2 text-xs" disabled={busy} onClick={() => setEditingId(null)}>
                  <X className="size-3.5" />
                </Button>
              </div>

              {suggestions.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] text-muted-foreground">{zh ? '原文候选：' : 'Detected:'}</span>
                  {suggestions.map(name => (
                    <button
                      key={name}
                      type="button"
                      onClick={() => setDraft(name)}
                      className="rounded-full border border-border/80 bg-card px-2.5 py-0.5 text-[11px] text-foreground transition-colors hover:border-primary/40 hover:bg-accent"
                    >
                      {name}
                    </button>
                  ))}
                </div>
              )}

              {onSyncMarkdown && (
                <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={syncToMinutes}
                    onChange={e => setSyncToMinutes(e.target.checked)}
                    className="size-3.5 rounded border-border accent-primary"
                  />
                  <span>{zh ? '同步替换当前会议纪要中的对应称呼' : 'Also replace matching references in current minutes'}</span>
                </label>
              )}

              {error && <p className="text-xs text-destructive">{error}</p>}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

export { replaceSpeakerInMarkdown }
