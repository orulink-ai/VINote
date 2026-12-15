import { captureDiagnostic, captureFailure } from './captureDiagnostics'
import { startDesktopSystemAudioMixer } from './desktopSystemAudio'

export type MeetingMode = 'recording' | 'minutes'
export type MeetingType = 'audio' | 'video'

export interface MeetingCaptureOptions {
  sessionId: string
  mode: MeetingMode
  meetingType: MeetingType
  title: string
  microphoneId: string
  screen: boolean
  /** Capture computer/system audio via native desktop loopback (WASAPI on Windows). */
  systemAudio: boolean
  diarize: boolean
  speakerCount?: number
}

export const DISPLAY_CAPTURE_FAILED = '屏幕共享未能启动。请重新选择共享，或仅录麦克风继续。'

export const START_MEETING_EVENT = 'vinote-start-meeting'
export const DEFAULT_CAPTURE_OPTIONS: MeetingCaptureOptions = {
  sessionId: '', mode: 'recording', meetingType: 'audio',
  title: '', microphoneId: '', screen: false, systemAudio: false, diarize: true,
}

/** Permission prompts cannot be dismissed programmatically; dispose late results after cancellation. */
type CaptureStage = 'display' | 'microphone'

function captureStageError(stage: CaptureStage, reason: string) {
  return new Error(`${stage}_${reason}`)
}

function acquireStream(request: Promise<MediaStream>, signal?: AbortSignal, stage: CaptureStage = 'microphone') {
  const startedAt = Date.now()
  captureDiagnostic(`${stage}.requested`)
  return new Promise<MediaStream>((resolve, reject) => {
    let settled = false
    const finish = () => { settled = true; clearTimeout(timer); signal?.removeEventListener('abort', abort) }
    const abort = () => {
      if (!settled) {
        const error = captureStageError(stage, 'request_cancelled')
        captureFailure(`${stage}.cancelled`, error, startedAt)
        finish(); reject(error)
      }
    }
    // The screen picker is user-driven. Expiring it while it is still open
    // discards a subsequently authorized stream and looks like capture failure.
    // Explicit cancellation still releases any late result. Device startup
    // keeps its timeout because it does not require choosing a shared surface.
    const timer = stage === 'display' ? undefined : setTimeout(() => {
      if (!settled) {
        const error = captureStageError(stage, 'request_timeout')
        captureFailure(`${stage}.timeout`, error, startedAt)
        finish(); reject(error)
      }
    }, 20000)
    signal?.addEventListener('abort', abort, { once: true })
    if (signal?.aborted) abort()
    request.then(stream => {
      if (settled) { captureDiagnostic(`${stage}.late-result-released`); stream.getTracks().forEach(track => track.stop()); return }
      captureDiagnostic(`${stage}.acquired`, { elapsedMs: Date.now() - startedAt, audioTracks: stream.getAudioTracks().length, videoTracks: stream.getVideoTracks().length })
      finish(); resolve(stream)
    }, error => { captureFailure(`${stage}.rejected`, error, startedAt); if (!settled) { finish(); reject(error) } })
  })
}

function mediaErrorName(error: unknown) {
  return error instanceof DOMException ? error.name : error instanceof Error ? error.name : ''
}

function isPermissionFailure(error: unknown) {
  return ['NotAllowedError', 'SecurityError'].includes(mediaErrorName(error))
}

function isStaleDeviceSelection(error: unknown) {
  return ['OverconstrainedError', 'ConstraintNotSatisfiedError', 'NotFoundError', 'DevicesNotFoundError'].includes(mediaErrorName(error))
}

function isTemporaryDeviceFailure(error: unknown) {
  const name = mediaErrorName(error)
  if (['NotReadableError', 'AbortError', 'TrackStartError'].includes(name)) return true
  const message = error instanceof Error ? error.message.toLowerCase() : String(error || '').toLowerCase()
  return message.includes('could not start audio source') || message.includes('device is busy') || message.includes('track start')
}

function waitForDeviceRelease(signal?: AbortSignal, delayMs = 250) {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) { reject(new Error('microphone_request_cancelled')); return }
    const abort = () => { window.clearTimeout(timer); reject(new Error('microphone_request_cancelled')) }
    const timer = window.setTimeout(() => {
      signal?.removeEventListener('abort', abort)
      resolve()
    }, delayMs)
    signal?.addEventListener('abort', abort, { once: true })
  })
}

async function requestMicrophone(constraints: MediaTrackConstraints | true, signal?: AbortSignal) {
  return acquireStream(navigator.mediaDevices.getUserMedia({ audio: constraints }), signal, 'microphone')
}

/**
 * Windows can replace a headset's communication endpoint while it remains connected.
 * Retry a transient driver start once, then fall back from a stale selected endpoint to
 * the current system default. Permission failures are never retried or hidden.
 */
export async function acquireMeetingMicrophone(microphoneId = '', signal?: AbortSignal) {
  const selected = microphoneId ? { deviceId: { exact: microphoneId } } : true
  try {
    return await requestMicrophone(selected, signal)
  } catch (firstError) {
    if (isPermissionFailure(firstError)) throw firstError
    if (isTemporaryDeviceFailure(firstError)) {
      await waitForDeviceRelease(signal)
      try {
        return await requestMicrophone(selected, signal)
      } catch (retryError) {
        if (isPermissionFailure(retryError)) throw retryError
        if (!microphoneId || (!isTemporaryDeviceFailure(retryError) && !isStaleDeviceSelection(retryError))) throw retryError
      }
    } else if (!microphoneId || !isStaleDeviceSelection(firstError)) {
      throw firstError
    }
    return requestMicrophone(true, signal)
  }
}

/** Call in the originating click handler: screen capture requires user activation. */
export async function captureMeetingSources(options: MeetingCaptureOptions, signal?: AbortSignal) {
  const startedAt = Date.now()
  captureDiagnostic('capture.started', {
    screen: options.screen,
    audioSource: 'microphone',
    selectedMicrophone: Boolean(options.microphoneId),
  })
  const streams: MediaStream[] = []
  const extraCleanups: Array<() => void> = []
  let disposed = false
  const registerStream = (stream: MediaStream) => {
    if (disposed) {
      stream.getTracks().forEach(track => track.stop())
      return stream
    }
    streams.push(stream)
    return stream
  }
  const cleanup = () => {
    captureDiagnostic('capture.cleanup')
    disposed = true
    extraCleanups.forEach(fn => {
      try { fn() } catch { /* ignore */ }
    })
    extraCleanups.length = 0
    streams.forEach(stream => stream.getTracks().forEach(track => track.stop()))
    streams.length = 0
    signal?.removeEventListener('abort', cleanup)
  }
  const checkCancelled = () => { if (signal?.aborted) throw new Error('microphone_request_cancelled') }
  signal?.addEventListener('abort', cleanup, { once: true })
  try {
    checkCancelled()
    let display: MediaStream | undefined
    if (options.screen) {
      if (!navigator.mediaDevices?.getDisplayMedia) throw new Error(`${DISPLAY_CAPTURE_FAILED}（当前桌面环境不支持屏幕采集 API）`)
      // The display picker only chooses the recorded picture. Meeting sound always
      // comes from the selected microphone, including for persisted legacy options
      // that still carry systemAudio=true.
      display = await acquireStream(navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 30, max: 30 }, width: { ideal: 1920, max: 1920 }, height: { ideal: 1080, max: 1080 } },
        audio: false,
      }), signal, 'display').then(registerStream).catch(error => {
        if (signal?.aborted) throw error
        const reason = error instanceof Error ? `${error.name}: ${error.message}` : String(error)
        throw new Error(`${DISPLAY_CAPTURE_FAILED}（${reason}）`)
      })
    }
    checkCancelled()
    const microphone = await acquireMeetingMicrophone(options.microphoneId, signal).then(registerStream)
    checkCancelled()

    // When recording screen (or when systemAudio is explicitly requested), capture
    // computer playback audio natively via Tauri WASAPI loopback and mix with mic.
    let audioTracks = microphone.getAudioTracks()
    let systemAudioActive = false
    if (options.screen || options.systemAudio) {
      const mixed = await startDesktopSystemAudioMixer(microphone)
      if (disposed || signal?.aborted) {
        mixed?.stop()
        checkCancelled()
      }
      if (mixed) {
        extraCleanups.push(mixed.stop)
        registerStream(mixed.stream)
        audioTracks = mixed.stream.getAudioTracks()
        systemAudioActive = true
      } else {
        captureDiagnostic('system_audio.fallback_mic_only', { screen: options.screen })
      }
    }

    return {
      stream: new MediaStream([...audioTracks, ...(options.screen ? display?.getVideoTracks() || [] : [])]),
      display,
      systemAudioActive,
      cleanup,
    }
  } catch (error) {
    captureFailure('capture.failed', error, startedAt)
    cleanup()
    throw error
  }
}
