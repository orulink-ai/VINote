import { useId } from 'react'
import { Mic2, Monitor } from 'lucide-react'
import { useI18n } from '../../lib/i18n'
import type { MeetingType } from '../../lib/meetingCapture'
import { Button } from '@/components/ui/button'

export function StartMeetingButton({ disabled, type, onTypeChange, onStart }: { disabled: boolean; type: MeetingType; onTypeChange: (type: MeetingType) => void; onStart: (type: MeetingType) => void }) {
  const { locale } = useI18n()
  const zh = locale.startsWith('zh')
  const sourceId = useId()
  const start = (type: MeetingType) => {
    if (disabled) return
    // Keep display acquisition in the user's click, without an async boundary.
    onStart(type)
  }
  return <div className="grid w-full gap-4">
    <fieldset disabled={disabled} className="grid gap-3 sm:grid-cols-2 disabled:opacity-60">
      <legend className="mb-2 text-sm font-medium">{zh ? '录制内容' : 'Recording source'}</legend>
      {(['audio', 'video'] as const).map(value => <label key={value} className={`flex min-w-0 items-start gap-3 rounded-xl border p-4 text-sm transition-all focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2 ${disabled ? 'cursor-not-allowed' : 'cursor-pointer hover:border-primary/40 hover:bg-primary/[0.02]'} ${type === value ? 'border-primary bg-primary/[0.05] shadow-xs' : 'border-border bg-card'}`}>
        <input className="mt-1 size-4 shrink-0 accent-[hsl(var(--primary))]" type="radio" name={sourceId} aria-labelledby={`${sourceId}-${value}-label`} aria-describedby={`${sourceId}-${value}-description`} checked={type === value} onChange={() => onTypeChange(value)} />
        <span className="min-w-0">
          <span id={`${sourceId}-${value}-label`} className={`flex items-center gap-2 font-semibold ${type === value ? 'text-primary' : 'text-foreground'}`}>
            {value === 'audio' ? <Mic2 aria-hidden="true" className={`size-4 shrink-0 ${type === value ? 'text-primary' : 'text-muted-foreground'}`} /> : <Monitor aria-hidden="true" className={`size-4 shrink-0 ${type === value ? 'text-primary' : 'text-muted-foreground'}`} />}
            {value === 'audio' ? (zh ? '仅录音' : 'Audio') : (zh ? '录音与屏幕' : 'Audio and screen')}
          </span>
          <span id={`${sourceId}-${value}-description`} className="mt-1.5 block text-xs leading-5 text-muted-foreground">
            {value === 'audio' ? (zh ? '录制麦克风声音，适合线下或纯语音讨论' : 'Capture sound from the selected microphone') : (zh ? '录制屏幕画面，并自动同步录制麦克风与电脑系统声音' : 'Record a window or screen with microphone and system audio')}
          </span>
        </span>
      </label>)}
    </fieldset>
    <Button size="lg" disabled={disabled} onClick={() => start(type)}><Mic2 />{zh ? '开始录制' : 'Start recording'}</Button>
  </div>
}
