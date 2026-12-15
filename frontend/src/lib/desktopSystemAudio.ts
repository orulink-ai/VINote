import { Channel, invoke } from '@tauri-apps/api/core'
import { isTauriRuntime } from './desktopMicrophonePermission'
import { captureDiagnostic, captureFailure } from './captureDiagnostics'

export interface SystemAudioCapabilities {
  supported: boolean
  backend: string
}

interface SystemAudioStreamInfo {
  sessionId: string
  sampleRate: number
  channels: number
  backend: string
}

interface SystemAudioChunk {
  sessionId: string
  samples: number[]
  frames: number
}

export interface MixedDesktopAudio {
  stream: MediaStream
  backend: string
  sampleRate: number
  stop: () => void
}

export async function getDesktopSystemAudioCapabilities(): Promise<SystemAudioCapabilities> {
  if (!isTauriRuntime()) {
    return { supported: false, backend: 'browser' }
  }
  try {
    return await invoke<SystemAudioCapabilities>('system_audio_capabilities')
  } catch {
    return { supported: false, backend: 'unavailable' }
  }
}

/**
 * Mixes the user's microphone MediaStream with native Tauri system-audio loopback
 * (Windows WASAPI loopback) into a single Web Audio MediaStream suitable for MediaRecorder.
 */
export async function startDesktopSystemAudioMixer(
  microphone: MediaStream,
): Promise<MixedDesktopAudio | null> {
  if (!isTauriRuntime()) return null
  if (typeof AudioContext === 'undefined') return null

  const startedAt = Date.now()
  let sessionId = ''
  let stopped = false
  let audioContext: AudioContext | null = null
  let nextPlayTime = 0
  let sysGain: GainNode | null = null
  let streamSampleRate = 48000

  const channel = new Channel<SystemAudioChunk>()
  channel.onmessage = (chunk) => {
    if (stopped || !audioContext || !sysGain || !chunk?.samples?.length) return
    if (audioContext.state === 'suspended') {
      void audioContext.resume().catch(() => undefined)
    }
    const now = audioContext.currentTime
    if (nextPlayTime < now - 0.02 || nextPlayTime > now + 0.35) {
      nextPlayTime = now + 0.04
    }
    try {
      const buffer = audioContext.createBuffer(1, chunk.samples.length, streamSampleRate)
      buffer.copyToChannel(Float32Array.from(chunk.samples), 0)
      const source = audioContext.createBufferSource()
      source.buffer = buffer
      source.connect(sysGain)
      source.start(nextPlayTime)
      nextPlayTime += buffer.duration
    } catch {
      // Ignore transient scheduling errors during teardown.
    }
  }

  let info: SystemAudioStreamInfo
  try {
    info = await invoke<SystemAudioStreamInfo>('start_system_audio_capture', {
      onChunk: channel,
    })
  } catch (error) {
    captureFailure('system_audio.start_failed', error, startedAt)
    return null
  }

  sessionId = info.sessionId
  streamSampleRate = info.sampleRate || 48000

  try {
    audioContext = new AudioContext({ sampleRate: streamSampleRate })
    if (audioContext.state === 'suspended') {
      await audioContext.resume().catch(() => undefined)
    }

    const destination = audioContext.createMediaStreamDestination()
    const compressor = audioContext.createDynamicsCompressor()
    compressor.threshold.value = -10
    compressor.knee.value = 18
    compressor.ratio.value = 6
    compressor.attack.value = 0.005
    compressor.release.value = 0.12
    compressor.connect(destination)

    const micSource = audioContext.createMediaStreamSource(microphone)
    const micGain = audioContext.createGain()
    micGain.gain.value = 0.95
    micSource.connect(micGain)
    micGain.connect(compressor)

    sysGain = audioContext.createGain()
    sysGain.gain.value = 0.9
    sysGain.connect(compressor)

    nextPlayTime = audioContext.currentTime + 0.05
    captureDiagnostic('system_audio.started', {
      backend: info.backend,
      sampleRate: streamSampleRate,
      elapsedMs: Date.now() - startedAt,
    })

    const stop = () => {
      if (stopped) return
      stopped = true
      try {
        micSource.disconnect()
        micGain.disconnect()
        sysGain?.disconnect()
        compressor.disconnect()
      } catch {
        // Ignore disconnect errors during cleanup.
      }
      void audioContext?.close().catch(() => undefined)
      audioContext = null
      sysGain = null
      if (sessionId) {
        void invoke('stop_system_audio_capture', { sessionId }).catch(() => undefined)
        sessionId = ''
      }
    }

    return {
      stream: destination.stream,
      backend: info.backend,
      sampleRate: streamSampleRate,
      stop,
    }
  } catch (error) {
    stopped = true
    void audioContext?.close().catch(() => undefined)
    if (sessionId) {
      void invoke('stop_system_audio_capture', { sessionId }).catch(() => undefined)
    }
    captureFailure('system_audio.mixer_failed', error, startedAt)
    return null
  }
}
