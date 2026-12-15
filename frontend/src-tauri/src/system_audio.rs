use serde::Serialize;
use std::sync::{
    atomic::{AtomicBool, AtomicU64, Ordering},
    Arc, Mutex,
};
use std::thread::JoinHandle;
use tauri::{ipc::Channel, State};

static SESSION_COUNTER: AtomicU64 = AtomicU64::new(1);

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemAudioCapabilities {
    pub supported: bool,
    pub backend: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemAudioStreamInfo {
    pub session_id: String,
    pub sample_rate: u32,
    pub channels: u16,
    pub backend: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemAudioChunk {
    pub session_id: String,
    pub samples: Vec<f32>,
    pub frames: usize,
}

struct ActiveCapture {
    session_id: String,
    stop_flag: Arc<AtomicBool>,
    thread: Option<JoinHandle<()>>,
}

#[derive(Default)]
pub struct SystemAudioState {
    active: Mutex<Option<ActiveCapture>>,
}

impl SystemAudioState {
    pub fn stop_all(&self) {
        let active = self.active.lock().ok().and_then(|mut guard| guard.take());
        stop_capture_handle(active);
    }

    fn stop_session(&self, session_id: Option<&str>) {
        let active = self.active.lock().ok().and_then(|mut guard| {
            let should_stop = match (guard.as_ref(), session_id) {
                (Some(current), Some(expected)) => current.session_id == expected,
                (Some(_), None) => true,
                (None, _) => false,
            };
            if should_stop {
                guard.take()
            } else {
                None
            }
        });
        stop_capture_handle(active);
    }
}

fn stop_capture_handle(active: Option<ActiveCapture>) {
    if let Some(mut handle) = active {
        handle.stop_flag.store(true, Ordering::SeqCst);
        if let Some(thread) = handle.thread.take() {
            let _ = thread.join();
        }
    }
}

#[tauri::command]
pub fn system_audio_capabilities() -> SystemAudioCapabilities {
    #[cfg(target_os = "windows")]
    {
        SystemAudioCapabilities {
            supported: true,
            backend: "wasapi-loopback".into(),
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        SystemAudioCapabilities {
            supported: false,
            backend: "unsupported".into(),
        }
    }
}

#[tauri::command]
pub fn stop_system_audio_capture(
    state: State<'_, SystemAudioState>,
    session_id: Option<String>,
) -> Result<(), String> {
    state.stop_session(session_id.as_deref());
    Ok(())
}

#[cfg(target_os = "windows")]
#[tauri::command]
pub fn start_system_audio_capture(
    state: State<'_, SystemAudioState>,
    on_chunk: Channel<SystemAudioChunk>,
) -> Result<SystemAudioStreamInfo, String> {
    use std::collections::VecDeque;
    use std::sync::mpsc;
    use wasapi::{get_default_device, initialize_mta, Direction, SampleType, ShareMode, WaveFormat};

    state.stop_all();

    let session_id = format!(
        "sysaudio-{}",
        SESSION_COUNTER.fetch_add(1, Ordering::Relaxed)
    );
    let stop_flag = Arc::new(AtomicBool::new(false));
    let thread_stop = Arc::clone(&stop_flag);
    let thread_session = session_id.clone();
    let (ready_tx, ready_rx) = mpsc::sync_channel::<Result<SystemAudioStreamInfo, String>>(1);

    let thread = std::thread::Builder::new()
        .name(format!("vinote-{session_id}"))
        .spawn(move || {
            let com = initialize_mta();
            if let Err(err) = com.ok() {
                let _ = ready_tx.send(Err(format!("wasapi_com_init_failed: {err}")));
                return;
            }

            let device = match get_default_device(&Direction::Render) {
                Ok(dev) => dev,
                Err(err) => {
                    let _ = ready_tx.send(Err(format!("wasapi_no_render_device: {err}")));
                    return;
                }
            };

            let mut audio_client = match device.get_iaudioclient() {
                Ok(client) => client,
                Err(err) => {
                    let _ = ready_tx.send(Err(format!("wasapi_client_failed: {err}")));
                    return;
                }
            };

            let mix_format = match audio_client.get_mixformat() {
                Ok(fmt) => fmt,
                Err(err) => {
                    let _ = ready_tx.send(Err(format!("wasapi_mixformat_failed: {err}")));
                    return;
                }
            };

            let sample_rate = mix_format.get_samplespersec();
            let desired_format = WaveFormat::new(32, 32, &SampleType::Float, sample_rate as usize, 1, None);
            let block_align = desired_format.get_blockalign() as usize;

            let (_def_time, min_time) = match audio_client.get_periods() {
                Ok(periods) => periods,
                Err(err) => {
                    let _ = ready_tx.send(Err(format!("wasapi_periods_failed: {err}")));
                    return;
                }
            };

            if let Err(err) = audio_client.initialize_client(
                &desired_format,
                min_time,
                &Direction::Capture,
                &ShareMode::Shared,
                true,
            ) {
                let _ = ready_tx.send(Err(format!("wasapi_initialize_failed: {err}")));
                return;
            }

            let event_handle = match audio_client.set_get_eventhandle() {
                Ok(handle) => handle,
                Err(err) => {
                    let _ = ready_tx.send(Err(format!("wasapi_event_failed: {err}")));
                    return;
                }
            };

            let capture_client = match audio_client.get_audiocaptureclient() {
                Ok(client) => client,
                Err(err) => {
                    let _ = ready_tx.send(Err(format!("wasapi_capture_client_failed: {err}")));
                    return;
                }
            };

            if let Err(err) = audio_client.start_stream() {
                let _ = ready_tx.send(Err(format!("wasapi_start_failed: {err}")));
                return;
            }

            let info = SystemAudioStreamInfo {
                session_id: thread_session.clone(),
                sample_rate,
                channels: 1,
                backend: "wasapi-loopback".into(),
            };
            let _ = ready_tx.send(Ok(info));

            let mut byte_queue: VecDeque<u8> = VecDeque::with_capacity(block_align * 4096);
            // Emit ~40ms chunks to keep IPC overhead tiny and latency smooth.
            let target_frames = ((sample_rate as usize) / 25).max(480);
            let target_bytes = target_frames * block_align;

            while !thread_stop.load(Ordering::Relaxed) {
                let _ = event_handle.wait_for_event(50);
                if thread_stop.load(Ordering::Relaxed) {
                    break;
                }

                loop {
                    match capture_client.get_next_nbr_frames() {
                        Ok(Some(0)) | Ok(None) => break,
                        Ok(Some(_)) => {
                            if capture_client
                                .read_from_device_to_deque(&mut byte_queue)
                                .is_err()
                            {
                                break;
                            }
                        }
                        Err(_) => break,
                    }
                }

                while byte_queue.len() >= target_bytes {
                    let mut samples = Vec::with_capacity(target_frames);
                    for _ in 0..target_frames {
                        let b0 = byte_queue.pop_front().unwrap_or(0);
                        let b1 = byte_queue.pop_front().unwrap_or(0);
                        let b2 = byte_queue.pop_front().unwrap_or(0);
                        let b3 = byte_queue.pop_front().unwrap_or(0);
                        let sample = f32::from_le_bytes([b0, b1, b2, b3]);
                        samples.push(if sample.is_finite() {
                            sample.clamp(-1.0, 1.0)
                        } else {
                            0.0
                        });
                    }
                    let chunk = SystemAudioChunk {
                        session_id: thread_session.clone(),
                        frames: samples.len(),
                        samples,
                    };
                    if on_chunk.send(chunk).is_err() {
                        thread_stop.store(true, Ordering::SeqCst);
                        break;
                    }
                }
            }

            let _ = audio_client.stop_stream();
        })
        .map_err(|err| format!("system_audio_thread_spawn_failed: {err}"))?;

    match ready_rx.recv() {
        Ok(Ok(info)) => {
            if let Ok(mut guard) = state.active.lock() {
                *guard = Some(ActiveCapture {
                    session_id,
                    stop_flag,
                    thread: Some(thread),
                });
            }
            Ok(info)
        }
        Ok(Err(err)) => {
            stop_flag.store(true, Ordering::SeqCst);
            let _ = thread.join();
            Err(err)
        }
        Err(_) => {
            stop_flag.store(true, Ordering::SeqCst);
            let _ = thread.join();
            Err("system_audio_init_interrupted".into())
        }
    }
}

#[cfg(not(target_os = "windows"))]
#[tauri::command]
pub fn start_system_audio_capture(
    _state: State<'_, SystemAudioState>,
    _on_chunk: Channel<SystemAudioChunk>,
) -> Result<SystemAudioStreamInfo, String> {
    Err("system_audio_unsupported_platform".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn capabilities_reflect_target_platform() {
        let caps = system_audio_capabilities();
        #[cfg(target_os = "windows")]
        {
            assert!(caps.supported);
            assert_eq!(caps.backend, "wasapi-loopback");
        }
        #[cfg(not(target_os = "windows"))]
        {
            assert!(!caps.supported);
        }
    }

    #[test]
    fn stop_all_is_safe_when_idle() {
        let state = SystemAudioState::default();
        state.stop_all();
    }
}
