import { Link, useLocation } from 'react-router-dom'
import { formatMeetingTitle } from '../../lib/meetingTitle'
import { MeetingDisplayEditor } from './MeetingDisplayEditor'
import { useMeetingDisplay } from '@/hooks/useMeetingDisplay'
import { calendarDay } from '@/lib/contentDates'
import { TranscriptionProgress } from './TranscriptionProgress'
import { useEffect, useRef, useState } from 'react'
import { CheckCircle2, Download, FileText, Maximize2, Pause, Play, RotateCcw, Sparkles, Trash2, Volume2, VolumeX } from 'lucide-react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { getRecordedAudio, getPendingMeeting, type PendingMeeting, type MeetingGenerationSelection } from '../../lib/audioStorage'
import { processSavedMeeting, isMeetingProcessing } from '../../lib/meetingProcessing'
import { ModelSourcePanel } from '../Settings/ModelSourcePanel'
import { useAppModeStore } from '../../stores/appModeStore'
import { useModelProfileStore } from '../../stores/modelProfileStore'
import { useSTTProfileStore } from '../../stores/sttProfileStore'
import { downloadRecording, downloadProgressMessage, downloadResultMessage } from '../../lib/recordingDownload'
import { useI18n } from '../../lib/i18n'
import { OriginalLocationButton } from '@/components/OriginalLocationButton'
import { useAuthStore } from '@/stores/authStore'
import { readRuntimeConfig } from '@/lib/runtimeConfig'

interface LocalRecordingPreviewProps { recording: PendingMeeting; onDeleted: () => void; onOpenNote?: (noteId: string) => void; confirmOnOpen?: boolean; onRecordingUpdated?: (recording: PendingMeeting) => void }
const stageCopy: Record<PendingMeeting['processingStatus'], string> = { idle: '尚未生成纪要', queued: '等待处理', preparing_media: '准备和校验媒体', transcribing: '云端转写完整音频', diarizing: '区分说话人', parallel_analysis: '转写与说话人分析同时进行', aligning: '对齐逐字稿', analyzing_video: '整理共享画面与发言资料', generating: '生成并校验纪要', saving_result: '保存结果', completed: '纪要已完成', failed: '处理失败' }

function formatClock(seconds: number) {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00'
  const total = Math.floor(seconds)
  const mins = Math.floor(total / 60)
  const secs = total % 60
  return `${mins}:${String(secs).padStart(2, '0')}`
}

function LocalMediaPlayer({
  src,
  isVideo,
  fallbackDuration,
  label,
  onError,
}: {
  src: string
  isVideo: boolean
  fallbackDuration?: number
  label: string
  onError: () => void
}) {
  const mediaRef = useRef<HTMLVideoElement | HTMLAudioElement | null>(null)
  const [playing, setPlaying] = useState(false)
  const [muted, setMuted] = useState(false)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(() =>
    fallbackDuration && Number.isFinite(fallbackDuration) && fallbackDuration > 0 ? fallbackDuration : 0,
  )
  const resolvingDuration = useRef(false)

  useEffect(() => {
    setPlaying(false)
    setCurrentTime(0)
    setDuration(fallbackDuration && Number.isFinite(fallbackDuration) && fallbackDuration > 0 ? fallbackDuration : 0)
    resolvingDuration.current = false
  }, [src, fallbackDuration])

  const handleLoadedMetadata = () => {
    const el = mediaRef.current
    if (!el) return
    if (Number.isFinite(el.duration) && el.duration > 0) {
      setDuration(el.duration)
      return
    }
    // Chromium MediaRecorder WebM blobs omit Matroska Duration/Cues; seeking
    // once to a huge offset forces Chromium to index clusters and compute duration.
    if (!resolvingDuration.current) {
      resolvingDuration.current = true
      try {
        el.currentTime = 1e101
      } catch {
        resolvingDuration.current = false
      }
    }
  }

  const handleTimeUpdate = () => {
    const el = mediaRef.current
    if (!el) return
    if (resolvingDuration.current) {
      resolvingDuration.current = false
      if (Number.isFinite(el.duration) && el.duration > 0) {
        setDuration(el.duration)
      }
      try {
        el.currentTime = 0
      } catch {
        // ignore
      }
      setCurrentTime(0)
      return
    }
    setCurrentTime(el.currentTime || 0)
    if (Number.isFinite(el.duration) && el.duration > 0) {
      setDuration(el.duration)
    }
  }

  const handleDurationChange = () => {
    const el = mediaRef.current
    if (el && Number.isFinite(el.duration) && el.duration > 0) {
      setDuration(el.duration)
    }
  }

  const togglePlay = () => {
    const el = mediaRef.current
    if (!el) return
    if (el.paused) {
      void el.play().catch(() => undefined)
    } else {
      el.pause()
    }
  }

  const toggleMute = () => {
    const el = mediaRef.current
    if (!el) return
    el.muted = !el.muted
    setMuted(el.muted)
  }

  const handleSeek = (next: number) => {
    const el = mediaRef.current
    if (!el || !Number.isFinite(next)) return
    el.currentTime = next
    setCurrentTime(next)
  }

  const toggleFullscreen = () => {
    const el = mediaRef.current
    if (el && 'requestFullscreen' in el && typeof el.requestFullscreen === 'function') {
      void el.requestFullscreen().catch(() => undefined)
    }
  }

  const effectiveDuration = Math.max(duration, currentTime, 0.1)
  const progressPct = Math.min(100, Math.max(0, (currentTime / effectiveDuration) * 100))

  return (
    <div className="overflow-hidden rounded-xl border bg-slate-950 shadow-sm">
      {isVideo ? (
        <video
          ref={node => { mediaRef.current = node }}
          src={src}
          preload="metadata"
          playsInline
          aria-label={label}
          onClick={togglePlay}
          onLoadedMetadata={handleLoadedMetadata}
          onDurationChange={handleDurationChange}
          onTimeUpdate={handleTimeUpdate}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => setPlaying(false)}
          onError={onError}
          className="max-h-64 w-full cursor-pointer bg-black object-contain"
        />
      ) : (
        <audio
          ref={node => { mediaRef.current = node }}
          src={src}
          preload="metadata"
          aria-label={label}
          onLoadedMetadata={handleLoadedMetadata}
          onDurationChange={handleDurationChange}
          onTimeUpdate={handleTimeUpdate}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => setPlaying(false)}
          onError={onError}
          className="hidden"
        />
      )}
      <div className="flex items-center gap-2.5 bg-slate-950/95 px-3 py-2.5 text-white">
        <button
          type="button"
          onClick={togglePlay}
          aria-label={playing ? '暂停' : '播放'}
          className="grid size-8 shrink-0 place-items-center rounded-full bg-white/15 text-white transition-colors hover:bg-white/25"
        >
          {playing ? <Pause className="size-3.5" /> : <Play className="size-3.5 translate-x-[1px]" />}
        </button>
        <span className="shrink-0 font-mono text-[11px] tabular-nums text-white/80">
          {formatClock(currentTime)} / {formatClock(duration)}
        </span>
        <input
          type="range"
          min={0}
          max={effectiveDuration}
          step={0.1}
          value={Math.min(currentTime, effectiveDuration)}
          aria-label="播放进度"
          onChange={event => handleSeek(Number(event.target.value))}
          style={{
            background: `linear-gradient(to right, hsl(var(--primary)) ${progressPct}%, rgba(255,255,255,0.22) ${progressPct}%)`,
          }}
          className="h-1.5 flex-1 cursor-pointer appearance-none rounded-full accent-primary"
        />
        <button
          type="button"
          onClick={toggleMute}
          aria-label={muted ? '取消静音' : '静音'}
          className="grid size-7 shrink-0 place-items-center rounded-md text-white/80 transition-colors hover:bg-white/10 hover:text-white"
        >
          {muted ? <VolumeX className="size-3.5" /> : <Volume2 className="size-3.5" />}
        </button>
        {isVideo && (
          <button
            type="button"
            onClick={toggleFullscreen}
            aria-label="全屏播放"
            className="grid size-7 shrink-0 place-items-center rounded-md text-white/80 transition-colors hover:bg-white/10 hover:text-white"
          >
            <Maximize2 className="size-3.5" />
          </button>
        )}
      </div>
    </div>
  )
}

export function LocalRecordingPreview({ recording, onOpenNote, confirmOnOpen = false, onRecordingUpdated }: LocalRecordingPreviewProps) {
  const { locale } = useI18n(); const zh = locale.startsWith('zh')
  const owner = useAuthStore(state => state.user?.id)
  const display = useMeetingDisplay(recording.taskId ? owner : undefined)
  const location = useLocation()
  const meetingPath = '/meetings?' + new URLSearchParams({ locate_recording: recording.id, locate_focus: 'meeting', ...(recording.taskId ? { locate_task: recording.taskId } : {}), returnTo: location.pathname + location.search + location.hash }).toString()
  const displayKey = recording.taskId ? `task:${recording.taskId}` : undefined
  const displayInfo = displayKey ? display[displayKey] : undefined
  const [url, setUrl] = useState(''); const [error, setError] = useState(''); const [expanded, setExpanded] = useState(false)
  const [renamedTitle, setRenamedTitle] = useState('')
  const [loading, setLoading] = useState(false)
  const [confirmGeneration, setConfirmGeneration] = useState(false)
  const [generating, setGenerating] = useState(false)
  const [generationStatus, setGenerationStatus] = useState('')
  const [frozenSelection, setFrozenSelection] = useState<MeetingGenerationSelection | null>(null)
  const generationLock = useRef(false)
  const mediaLock = useRef(false)
  const downloadAbort = useRef<AbortController | null>(null)
  const [downloadStatus, setDownloadStatus] = useState('')
  const { config, saving: modelSaving, error: modeError, load: loadMode } = useAppModeStore()
  const models = useModelProfileStore()
  const speech = useSTTProfileStore()
  const request = useRef(0)
  useEffect(() => useAuthStore.subscribe((next, previous) => {
    if (next.user?.id !== previous.user?.id) {
      ++request.current; downloadAbort.current?.abort(); mediaLock.current = false
      setUrl(''); setExpanded(false); setError(''); setLoading(false); setDownloadStatus('')
    }
  }), [])
  useEffect(() => {
    request.current += 1; setUrl(''); setExpanded(false); setError(''); setLoading(false); setDownloadStatus(''); setConfirmGeneration(false); setGenerating(false); setGenerationStatus(''); setFrozenSelection(null)
    return () => { request.current += 1; downloadAbort.current?.abort() }
  }, [recording.id, recording.ownerId, owner])
  useEffect(() => { setRenamedTitle('') }, [recording.options.title])
  useEffect(() => {
    if (confirmOnOpen && recording.processingStatus !== 'completed') { setConfirmGeneration(true); void loadMode() }
  }, [confirmOnOpen, recording.id, recording.ownerId, loadMode])
  const title = (displayInfo ? displayInfo.title : renamedTitle || recording.displayTitle || recording.options.title) || formatMeetingTitle(recording.startedAt, '', locale)
  const isVideo = recording.options.meetingType === 'video' || recording.options.screen
  const processing = generating || !['idle', 'completed', 'failed'].includes(recording.processingStatus)
  useEffect(() => () => { if (url.startsWith('blob:')) URL.revokeObjectURL(url) }, [url])
  const load = async (download: boolean) => {
    if (mediaLock.current) return
    if (useAuthStore.getState().user?.id !== recording.ownerId) { setError(zh ? '账号已变化，请重新打开当前账号的录制文件。' : 'Account changed. Open a recording from the current account.'); return }
    mediaLock.current = true
    const current = request.current; setError(''); setLoading(true); setDownloadStatus('')
    const controller = new AbortController(); downloadAbort.current = controller
    const active = () => request.current === current && useAuthStore.getState().user?.id === recording.ownerId
    const valid = () => active() && !controller.signal.aborted
    try {
      const read = async () => {
        const blob = await getRecordedAudio(recording.id)
        if (!blob) throw new Error(zh ? '找不到此设备上的录制文件' : 'Recording not found on this device')
        return blob
      }
      if (download) {
        setDownloadStatus(zh ? '正在准备并导出原文件…' : 'Preparing and exporting original…')
        const result = await downloadRecording(read, title, recording.fileName, valid, undefined, progress => {
          if (valid()) setDownloadStatus(downloadProgressMessage(progress, zh))
        })
        if (active()) setDownloadStatus(downloadResultMessage(result, zh))
      } else {
        if (recording.taskId) {
          // Accepted media has a server-owned indexed derivative. Raw
          // MediaRecorder blobs omit WebM duration/Cues and can appear short.
          if (valid()) { setUrl(`${readRuntimeConfig('VITE_API_BASE_URL')}/api/task/${encodeURIComponent(recording.taskId)}/media?playback=true`); setExpanded(true) }
        } else {
          const blob = await read()
          if (valid()) { setUrl(URL.createObjectURL(blob)); setExpanded(true) }
        }
      }
    } catch (cause) {
      if (active()) { if (controller.signal.aborted) setDownloadStatus(downloadResultMessage('cancelled', zh)); else { setDownloadStatus(''); setError(cause instanceof Error ? cause.message : String(cause)) } }
    } finally { if (request.current === current) { mediaLock.current = false; setLoading(false) } }
  }

  const playbackFailed = () => { setUrl(''); setError(zh ? '文件暂时无法播放，请重新加载；也可以下载后使用播放器打开。' : 'Playback failed. Reload the file or download it to play.') }
  const selectedASR = speech.profiles.find(profile => profile.id === speech.selectedProfileId && profile.isActive)
  const selectedLLM = models.profiles.find(profile => profile.id === models.selectedProfileId && profile.isActive)
  const selection: MeetingGenerationSelection | null = config?.mode === 'cloud'
    ? config.configured && config.asr_model && config.llm_model ? { mode: 'cloud', asr: config.asr_model, llm: config.llm_model, asrLabel: config.asr_model, llmLabel: config.llm_model } : null
    : config?.mode === 'local' && selectedASR && selectedLLM ? { mode: 'local', asr: selectedASR.id, llm: selectedLLM.id, asrLabel: `${selectedASR.name} · ${selectedASR.modelName || selectedASR.provider}`, llmLabel: `${selectedLLM.name} · ${selectedLLM.modelName}` } : null
  const displaySelection = generating ? frozenSelection : selection
  const modelError = modeError || (config?.mode === 'local' ? models.error || speech.error : '')
  const reloadModelConfiguration = () => {
    void loadMode()
    if (config?.mode === 'local') {
      void models.loadProfiles()
      void speech.loadProfiles()
    }
  }
  const needsConfirmation = recording.generationConfirmationRequired || (!recording.taskId && !recording.generationOperation)
  const generate = async (confirm = false) => {
    if (generationLock.current || isMeetingProcessing(recording.id)) return
    if (confirm && (!selection || modelSaving || modelError)) return
    generationLock.current = true
    if (confirm) setFrozenSelection(selection)
    const current = request.current
    setGenerating(true); setError(''); setGenerationStatus('正在处理会议资料，原录制保留…')
    try {
      await processSavedMeeting(recording, locale, undefined, confirm ? { selection: selection!, previousTaskId: recording.taskId, previousOperationId: recording.generationOperation?.id } : undefined)
      if (request.current !== current) return
      const updated = await getPendingMeeting(recording.id)
      if (request.current !== current) return
      if (updated && updated.ownerId === recording.ownerId) onRecordingUpdated?.(updated)
      if (updated?.processingStatus === 'failed') { setGenerationStatus(''); setError(updated.processingError || '处理未完成，原录制保留。') }
      else { setConfirmGeneration(false); setGenerationStatus(updated?.processingStatus === 'completed' ? '会议纪要已完成，可在会议列表查看。' : '已查询处理记录，请查看当前处理状态；不会再次提交。') }
    } catch (cause) { if (request.current === current) { setGenerationStatus(''); setError(cause instanceof Error ? cause.message : String(cause)) } }
    finally { generationLock.current = false; if (request.current === current) setGenerating(false) }
  }
  const restore = () => {
    if (needsConfirmation) { setConfirmGeneration(true); setError(''); void loadMode() }
    else void generate()
  }
  const statusText = zh ? (generating && ['idle', 'failed'].includes(recording.processingStatus) ? '正在处理会议资料' : stageCopy[recording.processingStatus]) : recording.processingStatus.replace(/_/g, ' ')

  return <article className="flex min-w-0 flex-col gap-4">
    {expanded ? (
      url ? (
        <LocalMediaPlayer
          src={url}
          isVideo={isVideo}
          fallbackDuration={recording.elapsedSeconds}
          label={isVideo ? (zh ? '录屏回放' : 'Recording playback') : (zh ? '录音回放' : 'Recording playback')}
          onError={playbackFailed}
        />
      ) : (
        <button type="button" disabled={loading} onClick={() => void load(false)} className="flex min-h-32 w-full flex-col items-center justify-center rounded-xl border border-dashed bg-muted/25 text-sm text-muted-foreground transition-colors hover:bg-muted/40"><Play className="mb-2 size-5" />{loading ? (zh ? '正在读取文件…' : 'Loading file…') : (zh ? '重新加载并回放' : 'Reload and play')}</button>
      )
    ) : null}
    <div className="flex flex-col gap-3.5">
      <div className="flex items-center justify-between gap-3 rounded-xl border bg-muted/30 p-3.5">
        <div className="flex min-w-0 items-start gap-2.5">
          {recording.processingStatus === 'completed' ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600" /> : <FileText className="mt-0.5 size-4 shrink-0 text-primary" />}
          <div className="min-w-0">
            <p className="text-sm font-medium text-foreground">{statusText}</p>
            {(processing || recording.processingStatus !== 'idle') && <p className="mt-0.5 text-xs leading-5 text-muted-foreground">{recording.processingStatus === 'failed' ? (zh ? '原录制与已有处理结果已保留。' : 'Original recording and existing results are preserved.') : processing ? (zh ? '后台处理中，录制控制已经退出。' : 'Processing in the background; capture controls are closed.') : recording.processingStatus === 'completed' ? (zh ? isVideo ? '在详情中查看逐字稿、画面证据和纪要。' : '在详情中查看逐字稿和纪要。' : isVideo ? 'Open transcript, visual evidence and notes.' : 'Open transcript and notes.') : null}</p>}
          </div>
        </div>
        <div className="shrink-0">
          <MeetingDisplayEditor sourceKey={displayKey} recording={recording} title={(displayInfo ? displayInfo.title : recording.displayTitle || (recording.titleEdited ? recording.options.title : '')) || ''} date={(displayInfo ? displayInfo.meeting_date : recording.displayDate) || calendarDay(recording.startedAt)} onSaved={() => { void getPendingMeeting(recording.id).then(updated => { if (updated && updated.ownerId === useAuthStore.getState().user?.id) { setRenamedTitle(updated.displayTitle || ''); onRecordingUpdated?.(updated); } }); }} />
        </div>
      </div>
      {recording.processingStatus === 'transcribing' ? <TranscriptionProgress processedSeconds={recording.processedSeconds} totalSeconds={recording.totalSeconds} etaSeconds={recording.etaSeconds} zh={zh} /> : null}
      {recording.generationOperation && <details className="rounded-lg border bg-card px-3 py-2 text-xs leading-5 text-muted-foreground"><summary className="cursor-pointer font-medium text-foreground">{zh ? '本次处理模型' : 'Processing models'}</summary><p className="mt-1.5 [overflow-wrap:anywhere]">{zh ? '语音转写：' : 'Transcription: '}{recording.generationOperation.selection.asrLabel}<br />{zh ? '总结：' : 'Summary: '}{recording.generationOperation.selection.llmLabel}</p></details>}
      {recording.generationConfirmationRequired && recording.processingStatus !== 'failed' && recording.processingError && <p role="status" className="text-sm text-muted-foreground">{recording.processingError}</p>}
      <Dialog open={confirmGeneration} onOpenChange={setConfirmGeneration}><DialogContent closeLabel="关闭模型确认" className="max-h-[85dvh] overflow-y-auto">
        <DialogTitle>{recording.taskId || recording.generationOperation ? '确认另建生成操作' : '确认本次生成'}</DialogTitle>
        <DialogDescription>{recording.taskId || recording.generationOperation ? '原操作不会自动重新提交。确认后从同一份原录制另建操作，原有纪要保留。' : '原录制已保存。此处仅确认模型，点击“确认模型并开始生成”后才开始会后处理。'}</DialogDescription>
        {generating ? <p role="status">正在处理，原录制保留…</p> : <ModelSourcePanel compact />}
        {displaySelection && <p className="text-sm">语音转写：{displaySelection.asrLabel}；内容总结：{displaySelection.llmLabel}</p>}
        {!selection && <p role="status" className="text-sm text-muted-foreground">请明确选择可用的转写和总结模型，不使用尚未核验的默认配置。</p>}
        {modelError && !generating && <Alert variant="destructive">
          <AlertDescription>
            <p>{modelError}</p>
            <Button variant="outline" size="sm" className="mt-2" disabled={modelSaving} onClick={reloadModelConfiguration}>重新读取模型配置</Button>
          </AlertDescription>
        </Alert>}
        <div className="flex flex-wrap gap-2">
          <Button disabled={generating || !selection || modelSaving || !!modelError || models.loading || speech.loading} onClick={() => void generate(true)}>{generating ? '正在处理…' : '确认模型并开始生成'}</Button>
          <Button variant="outline" onClick={() => setConfirmGeneration(false)}>{generating ? '收起处理进度' : '暂不生成'}</Button>
        </div>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </DialogContent></Dialog>
      <div className="grid gap-2.5">{recording.processingStatus === 'failed' ? <Alert variant="destructive"><AlertDescription>{recording.failedStage ? (zh ? '失败阶段：' : 'Failed stage: ') + (stageCopy[recording.failedStage as keyof typeof stageCopy] || recording.failedStage) + '。' : ''}{recording.processingError}</AlertDescription></Alert> : null}{recording.processingStatus === 'completed' && recording.noteId ? <Button className="w-full" onClick={() => onOpenNote?.(recording.noteId!)}><FileText />{zh ? '查看会议纪要' : 'Open meeting notes'}</Button> : <Button className="w-full" disabled={processing} onClick={restore}>{recording.processingStatus === 'failed' ? <RotateCcw /> : <Sparkles />}{processing ? statusText : recording.processingStatus === 'failed' ? (zh ? '重试会后处理' : 'Retry processing') : (zh ? '生成会议纪要' : 'Generate meeting notes')}</Button>}
        {needsConfirmation && !processing && recording.processingStatus !== 'completed' && <p className="text-xs text-muted-foreground">点击后选择并确认本次模型，确认前不会开始处理。</p>}
        <div className="grid grid-cols-2 gap-2">
          <Button variant="outline" size="sm" disabled={loading} onClick={() => { if (expanded && url) { setExpanded(false) } else { void load(false) } }}><Play />{loading ? (zh ? '正在读取…' : 'Loading…') : expanded && url ? (zh ? '收起预览' : 'Hide preview') : (zh ? '预览' : 'Preview')}</Button>
          <Button variant="outline" size="sm" disabled={loading} aria-busy={loading && !!downloadStatus} onClick={() => void load(true)}><Download />{loading && downloadStatus ? (zh ? '正在保存…' : 'Saving…') : (zh ? '另存为…' : 'Save as…')}</Button>
          {recording.taskId && <div className="col-span-2"><OriginalLocationButton taskId={recording.taskId} disabled={loading} zh={zh} /></div>}
          {loading && downloadStatus && <Button variant="ghost" size="sm" className="col-span-2" onClick={() => downloadAbort.current?.abort()}>{zh ? '取消导出' : 'Cancel export'}</Button>}
        </div>
        <details className="border-t pt-2 text-xs text-muted-foreground">
          <summary className="cursor-pointer py-1.5 font-medium hover:text-foreground">{zh ? '录制管理' : 'Manage recording'}</summary>
          <Button variant="ghost" size="sm" className="h-auto whitespace-normal px-2 text-destructive hover:bg-destructive/10 hover:text-destructive" asChild>
            <Link to={meetingPath}><Trash2 />{zh ? '前往会议档案 · 删除整场会议' : 'Meeting dossier · Delete entire meeting'}</Link>
          </Button>
          <p>{zh ? '原录制与相关纪要一起删除，请到会议档案确认。' : 'Delete the original and related notes together from the meeting dossier.'}</p>
        </details>
        {generationStatus && !confirmGeneration && <p role="status" className="text-sm text-muted-foreground">{generationStatus}</p>}
        {downloadStatus && <p role="status" aria-live="polite" className="text-sm text-muted-foreground">{downloadStatus}</p>}
        {error && !confirmGeneration ? <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert> : null}
      </div>
    </div>
  </article>
}
