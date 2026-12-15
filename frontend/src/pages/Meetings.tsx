import { MEETING_DISPLAY_CHANGED } from '@/hooks/useMeetingDisplay';
import { useMeetingTaskStates } from '@/hooks/useMeetingTaskStates';
import { ImportedMeetingSources } from '@/components/MeetingRecorder/ImportedMeetingSources';
import { isMeetingProcessing } from "../lib/meetingProcessing";
import { MeetingWorkbench, type MeetingArchiveView, type MeetingLocator } from "../components/MeetingRecorder/MeetingWorkbench";
import { PageReturn } from '@/components/Layout/PageReturn';
import { resolvePageParent } from '@/lib/navigation';
import { useLibraryNotes, libraryNoteUrl } from "@/hooks/useLibraryNotes";
import { publishToFeishu } from "../lib/feishu";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { Mic, Upload } from "lucide-react";
import { fetchTaskStatus } from "../lib/noteGenerationClient";
import { apiJson, ApiError } from '@/lib/api';
import type { MeetingRow } from '@/lib/meetingGroups';
import { readMeetingDeletion, writeMeetingDeletion, clearMeetingDeletion, type MeetingDeletionIntent } from '@/lib/meetingDeletionJournal';
import { withMeetingDeletionLock } from '@/lib/meetingDeletionLock';
import { hideDeletedMeetingTasks } from '@/lib/deletedMeetingTasks';
import {
  listPendingMeetings,
  updatePendingMeeting,
  deleteLocalRecording,
  getPendingMeeting,
  getRecordedAudio,
  type PendingMeeting,
} from "../lib/audioStorage";
import {
  acquireMeetingMicrophone,
  DEFAULT_CAPTURE_OPTIONS,
  START_MEETING_EVENT,
} from "../lib/meetingCapture";
import { mapMicrophoneError } from "../lib/microphonePermission";
import { useAuthStore } from "../stores/authStore";
import {
  isMeetingBusy,
  useMeetingRecorderStore,
} from "../stores/meetingRecorderStore";
import { useNoteLibraryStore } from "../stores/noteLibraryStore";
import { useWorkspaceStore } from "../stores/workspaceStore";
import { getWorkspaceLabel, useTeamStore } from "../stores/teamStore";
import { useI18n } from "../lib/i18n";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

import { StartMeetingButton } from "../components/MeetingRecorder/StartMeetingButton";
import { SavedRecordingChoice } from "../components/MeetingRecorder/SavedRecordingChoice";
import { MeetingCaptureWorkspace } from "../components/MeetingRecorder/MeetingCaptureWorkspace";
import { MicrophoneCheck } from '../components/MeetingRecorder/MicrophoneCheck';

const capturePhases = ["requesting", "recording", "paused", "stopping"];

function meetingLocator(params: URLSearchParams, state: unknown, ownerId: string | undefined, requestId: string): MeetingLocator | undefined {
  const saved = state && typeof state === 'object' && 'meetingLocator' in state ? state.meetingLocator : undefined;
  const fields = { noteId: 'locate_note', taskId: 'locate_task', recordingId: 'locate_recording' } as const;
  if (!saved && ![...Object.values(fields), 'locate_focus'].some(key => params.has(key))) return undefined;
  const record = saved && typeof saved === 'object' && !Array.isArray(saved) ? saved as Record<string, unknown> : {};
  let invalid = !!saved && (!Object.keys(record).length || record.ownerId !== ownerId);
  const target: MeetingLocator = { requestId, ownerId };
  for (const [field, key] of Object.entries(fields) as [keyof typeof fields, string][]) {
    const fromUrl = params.get(key), fromState = record[field];
    if (params.getAll(key).length > 1 || fromUrl !== null && fromState !== undefined && fromUrl !== fromState) invalid = true;
    const value = fromUrl ?? fromState;
    if (value !== undefined && value !== null) {
      if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,160}$/.test(value)) invalid = true;
      else target[field] = value;
    }
  }
  const fromUrl = params.get('locate_focus'), fromState = record.focus;
  if (params.getAll('locate_focus').length > 1 || fromUrl !== null && fromState !== undefined && fromUrl !== fromState) invalid = true;
  const focus = params.has('locate_focus') ? fromUrl : fromState;
  if (focus !== undefined) {
    if (focus !== 'meeting') invalid = true;
    else target.focus = focus;
  }
  return { ...target, invalid };
}

export function Meetings() {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  // Old ?archived= links still open the complete meeting collection. Personal
  // archive metadata no longer defines whether content has a meeting dossier.
  const meetingView: MeetingArchiveView = params.get('view') === 'pending' ? 'pending' : 'meetings';
  const userId = useAuthStore((state) => state.user?.id);
  const [pending, setPending] = useState<PendingMeeting[]>([]);
  const [deletionIntent, setDeletionIntent] = useState<MeetingDeletionIntent | null>(null);
  const [deletionRecoveryError, setDeletionRecoveryError] = useState('');
  const [verifiedTasks, setVerifiedTasks] = useState<Record<string, string>>({});
  const identityEpoch = useRef(0);
  useEffect(() => useAuthStore.subscribe?.((next, previous) => { if (next.user?.id !== previous.user?.id) identityEpoch.current++; }), []);
  useEffect(() => {
    setDeletionIntent(null); setDeletionRecoveryError(''); setVerifiedTasks({});
    if (!userId) return;
    try { setDeletionIntent(readMeetingDeletion(userId)); } catch { setDeletionRecoveryError('待完成的会议删除记录无法读取，请检查本地资料。'); }
    let active = true;
    void apiJson<{ items: { id: string; task_id?: string; canonical_task_id?: string }[] }>('/api/files').then(result => {
      if (!active || useAuthStore.getState().user?.id !== userId || !Array.isArray(result.items)) return;
      const values: Record<string, string> = {};
      for (const item of result.items) {
        const canonical = item.canonical_task_id;
        if (canonical && /^[A-Za-z0-9_-]{1,160}$/.test(canonical)) {
          if (item.task_id) values[item.task_id] = canonical;
          if (item.id === `task:${canonical}`) values[canonical] = canonical;
        }
      }
      setVerifiedTasks(values);
    }).catch(() => undefined);
    return () => { active = false; };
  }, [userId]);
  useEffect(() => {
    const reload = () => { if (userId) void listPendingMeetings(userId).then(items => { if (useAuthStore.getState().user?.id === userId) setPending(items); }); };
    window.addEventListener(MEETING_DISPLAY_CHANGED, reload);
    return () => window.removeEventListener(MEETING_DISPLAY_CHANGED, reload);
  }, [userId]);
  const [importedSourceCount, setImportedSourceCount] = useState(0);
  const [options, setOptions] = useState(DEFAULT_CAPTURE_OPTIONS);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [error, setError] = useState("");
  const [historyError, setHistoryError] = useState("");
  const [historyAttempt, setHistoryAttempt] = useState(0);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [setupOpen, setSetupOpen] = useState(false);
  const [inputTesting, setInputTesting] = useState(false);
  const [microphoneCheckOpen, setMicrophoneCheckOpen] = useState(false);
  const startAttempt = useRef<string | null>(null);
  useEffect(() => {
    if (params.get('capture') === '1') {
      setSetupOpen(true);
      const next = new URLSearchParams(params); next.delete('capture');
      setParams(next, { replace: true });
    }
  }, [params, setParams]);
  const feishuRetryAfter = useRef(new Map<string, number>());
  const navigate = useNavigate();
  const { locale } = useI18n();
  const zh = locale.startsWith("zh");
  const { loading, error: notesError, loadNotes } = useNoteLibraryStore();
  const notes = useLibraryNotes();
  const { currentWorkspace, teams } = useTeamStore();
  const hasTrashedMeeting = useWorkspaceStore(state => state.ready && state.owner === userId &&
    state.items.some(item => item.deleted && ["meeting_recording", "meeting_video"].includes(item.source_type)));
  const readScope = JSON.stringify([userId, currentWorkspace]);
  const [readiness, setReadiness] = useState({ scope: '', ready: false });
  const locator = meetingLocator(params, location.state, userId, JSON.stringify([location.key, location.search, readScope]));
  const filesParent = [params.get('returnTo'), params.get('sourceReturnTo'), location.state?.returnTo, location.state?.sourceReturnTo]
    .map(value => resolvePageParent(value, '')).find(value => ['/files', '/meetings/files'].includes(value.split(/[?#]/)[0]));
  const readonlyArchiveVisit = !!locator || !!filesParent;
  const withoutLocatorState = () => {
    const state = location.state && typeof location.state === 'object' ? { ...location.state } : {};
    delete state.meetingLocator;
    return state;
  };
  const clearLocator = () => {
    const next = new URLSearchParams(params);
    for (const key of ['locate_note', 'locate_task', 'locate_recording', 'locate_focus']) next.delete(key);
    navigate({ pathname: location.pathname, search: next.toString() ? '?' + next.toString() : '', hash: location.hash }, { replace: true, state: withoutLocatorState() });
  };
  const session = useMeetingRecorderStore();
  const isCapturing = capturePhases.includes(session.phase);
  const busy = isMeetingBusy(session);
  useEffect(() => {
    if (session.phase === 'failed' && startAttempt.current === session.captureOptions?.sessionId && !session.hasRecoverableRecording) {
      startAttempt.current = null;
      setSetupOpen(true);
    }
  }, [session.phase, session.captureOptions?.sessionId, session.hasRecoverableRecording]);
  const workspace = getWorkspaceLabel(
    currentWorkspace,
    teams,
    zh ? "个人空间" : "Personal workspace",
  );
  const workspacePending = pending.filter(
    (item) =>
      item.workspace.scope === currentWorkspace.scope &&
      (item.workspace.scope === "personal" ||
        (currentWorkspace.scope === "team" &&
          item.workspace.teamId === currentWorkspace.teamId)),
  );
  const meetingNotes = notes.filter(
    (note) =>
      !!note.meetingSource && note.meetingSource.ownerId === userId || ["meeting_recording", "meeting_video"].includes(note.sourceType || ""),
  );

  const meetingTaskStates = useMeetingTaskStates(meetingNotes, JSON.stringify([location.key, location.pathname, location.search, currentWorkspace]), workspacePending.flatMap(recording => recording.taskId ? [recording.taskId] : []));

  const canonicalFor = (row: MeetingRow) => {
    const ids = [...new Set([...row.notes.flatMap(note => note.meetingSource && note.meetingSource.ownerId === userId ? [note.meetingSource.canonicalTaskId] : []), ...row.recordings.flatMap(recording => recording.taskId && verifiedTasks[recording.taskId] ? [verifiedTasks[recording.taskId]] : [])])];
    return ids.length === 1 ? ids[0] : undefined;
  };
  const canDeleteMeeting = (row: MeetingRow) => currentWorkspace.scope === 'personal' && !!userId &&
    (row.recordings.every(recording => !isMeetingProcessing(recording.id) && ['idle', 'completed', 'failed'].includes(recording.processingStatus))) &&
    (!!canonicalFor(row) || !row.notes.length && row.recordings.length > 0 && row.recordings.every(recording => !recording.taskId && !recording.generationOperation));
  const deleteMeeting = (row: MeetingRow, sourceCanonical?: string, recovery?: MeetingDeletionIntent) => {
    if (!userId) return Promise.reject(new Error('请先登录后删除会议。'));
    return withMeetingDeletionLock(userId, () => deleteMeetingLocked(row, sourceCanonical, recovery));
  };
  const deleteMeetingLocked = async (row: MeetingRow, sourceCanonical?: string, recovery?: MeetingDeletionIntent) => {
    if (!userId || useAuthStore.getState().user?.id !== userId || currentWorkspace.scope !== 'personal' || !sourceCanonical && !canDeleteMeeting(row)) throw new Error('会议状态已变化，请重新读取后操作。');
    const owner = userId, identity = identityEpoch.current, canonical = sourceCanonical || canonicalFor(row), cache = useWorkspaceStore.getState();
    const keys = new Set(row.notes.flatMap(note => [note.workspaceKey, ...[note.id, note.localId, ...(note.sourceIds || [])].flatMap(id => id ? [cache.mappings[id]?.key, `desktop-${id}`] : [])].filter((key): key is string => !!key)));
    const cacheItems = cache.items.map(item => ({ key: item.key, revision: item.revision }));
    if (canonical && (!cache.ready || cache.owner !== owner || cache.busy)) throw new Error('会议缓存尚未准备好，请重新读取。');
    const current = () => identityEpoch.current === identity && useAuthStore.getState().user?.id === owner;
    let resultTaskIds = new Set<string>(), resultNoteIds = new Set<string>();
    const previousIntent = canonical ? readMeetingDeletion(owner) : null;
    const intent: MeetingDeletionIntent | undefined = canonical ? recovery || previousIntent && { ...previousIntent, recordings: [...new Set([...previousIntent.recordings, ...row.recordings.map(recording => recording.id)])] } || { canonical, recordings: row.recordings.map(recording => recording.id), entries: cacheItems.filter(item => keys.has(item.key)) } : undefined;
    if (intent && intent.canonical !== canonical) throw new Error('请先完成上一场会议的删除。');
    if (intent) { writeMeetingDeletion(owner, intent); setDeletionIntent(intent); }
    try {
      if (canonical) {
        let result: { deleted: boolean; note_ids: string[]; task_ids: string[] };
        try {
          result = await apiJson(`/api/files/${encodeURIComponent(`task:${canonical}`)}/meeting`, { method: 'DELETE' });
        } catch (error) {
          if (current() && error instanceof ApiError && [404, 409].includes(error.status) &&
              error.detail && typeof error.detail === 'object' && 'code' in error.detail && error.detail.code === 'deletion_not_started') {
            // Do not remove a changed intent written by another actor.
            try {
              if (JSON.stringify(readMeetingDeletion(owner)) === JSON.stringify(intent)) {
                clearMeetingDeletion(owner); setDeletionIntent(null);
              }
            } catch { /* Corrupt state remains available for inspection. */ }
          }
          throw error;
        }
        if (!current()) throw new Error('账号已变化，请重新读取会议。');
        if (result?.deleted !== true || !Array.isArray(result.note_ids) || !Array.isArray(result.task_ids) || !result.task_ids.includes(canonical)) throw new Error('删除结果未确认，请重新读取会议。');
        if (!result.task_ids.every(id => typeof id === 'string')) throw new Error('删除结果未确认，请重新读取会议。');
        resultTaskIds = new Set(result.task_ids); resultNoteIds = new Set(result.note_ids);
        hideDeletedMeetingTasks(owner, result.task_ids);
        if (row.notes.some(note => !note.workspaceKey && note.meetingSource && !result.note_ids.includes(note.id))) throw new Error('部分关联纪要的删除未确认，请重新读取会议。');
        for (const id of result.note_ids) { if (typeof id !== 'string') throw new Error('删除结果未确认，请重新读取会议。'); keys.add(cache.mappings[id]?.key || `desktop-${id}`); }
        const entries = cacheItems.filter(item => keys.has(item.key));
        for (const entry of intent!.entries) {
          if (cacheItems.some(item => item.key === entry.key)) {
            if (!keys.has(entry.key)) throw new Error('会议缓存关联已变化，请重新读取。');
            const existing = entries.find(item => item.key === entry.key);
            if (existing && existing.revision !== entry.revision) throw new Error('会议缓存已变化，请重新读取。');
          }
        }
        intent!.entries = entries; writeMeetingDeletion(owner, intent!); setDeletionIntent({ ...intent! });
        if (entries.length) await useWorkspaceStore.getState().clearDeletedMeetingCache(owner, entries);
      }
      const recordingIds = intent?.recordings || row.recordings.map(recording => recording.id);
      for (const id of recordingIds) {
        if (!current() || isMeetingProcessing(id)) throw new Error('会议状态已变化，请重新读取。');
        const recording = await getPendingMeeting(id) || await getRecordedAudio(`cleanup:${id}`) as unknown as PendingMeeting | null;
        if (!recording) continue;
        if (recording.ownerId !== owner || canonical && !((recording.taskId && resultTaskIds.has(recording.taskId)) || (recording.noteId && resultNoteIds.has(recording.noteId)) || (recording.draftNoteId && resultNoteIds.has(recording.draftNoteId)))) throw new Error('录制关联已变化，请重新读取。');
        await deleteLocalRecording(id, owner);
        if (current()) setPending(items => items.filter(item => item.id !== id));
      }
      if (intent) { clearMeetingDeletion(owner); setDeletionIntent(null); }
    } finally {
      if (current()) { await loadNotes(currentWorkspace); window.dispatchEvent(new Event(MEETING_DISPLAY_CHANGED)); }
    }
  };

  useEffect(() => {
    let active = true;
    setReadiness({ scope: readScope, ready: false });
    void Promise.resolve(loadNotes(currentWorkspace)).finally(() => { if (active) setReadiness({ scope: readScope, ready: true }); });
    setPending([]);
    setHistoryError("");
    setHistoryLoading(!!userId);
    if (userId)
      void listPendingMeetings(userId)
        .then((items) => {
          if (active) setPending(items);
        })
        .catch(() => {
          if (active)
            setHistoryError(
              zh
                ? "无法读取本地录制，原件尚未删除。"
                : "Cannot load local recordings. Originals have not been deleted.",
            );
        })
        .finally(() => {
          if (active) setHistoryLoading(false);
        });
    return () => {
      active = false;
    };
  }, [currentWorkspace, loadNotes, session.phase, userId, zh, historyAttempt]);
  useEffect(() => {
    // File-library navigation only reads the dossier. It must not activate the
    // legacy restore event or pending Feishu publication while locating it.
    if (readonlyArchiveVisit) return;
    let active = true;
    let refreshing = false;
    const refresh = () => {
      if (userId && !refreshing && active) {
        refreshing = true;
        void listPendingMeetings(userId)
          .then(async (items) => {
            if (active) setPending(items);
            for (const item of items) {
              if (!active) return;
              if (
                item.feishuPending &&
                item.noteId &&
                item.processingStatus === "completed" &&
                (feishuRetryAfter.current.get(item.id) || 0) <= Date.now()
              ) {
                feishuRetryAfter.current.set(item.id, Date.now() + 60000);
                const note = await useNoteLibraryStore
                  .getState()
                  .loadNoteById(item.noteId);
                if (
                  active &&
                  useAuthStore.getState().user?.id === item.ownerId &&
                  note
                ) {
                  try {
                    await publishToFeishu(
                      note.id,
                      note.title,
                      note.content,
                      true,
                    );
                    await updatePendingMeeting(item.id, {
                      feishuPending: false,
                    });
                  } catch {
                    /* Keep the durable submission for the next refresh. */
                  }
                }
              }
              if (
                isMeetingProcessing(item.id) ||
                ["idle", "completed", "failed"].includes(
                  item.processingStatus,
                ) ||
                (session.recordingId === item.id && isMeetingBusy(session))
              )
                continue;
              if (!item.taskId) {
                await updatePendingMeeting(item.id, {
                  processingStatus: "failed",
                  processingError: "处理被中断，原始媒体已保存，请重试。",
                });
                continue;
              }
              try {
                const status = await fetchTaskStatus(item.taskId);
                if (!active) return;
                if (status.status === "success") {
                  window.dispatchEvent(
                    new CustomEvent("vinote-restore-meeting", { detail: item }),
                  );
                } else if (["failed", "not_found"].includes(status.status)) {
                  await updatePendingMeeting(item.id, {
                    processingStatus: "failed",
                    failedStage: status.failed_stage || item.processingStatus,
                    processingError: status.message,
                  });
                } else {
                  const stages: Record<
                    string,
                    PendingMeeting["processingStatus"]
                  > = {
                    preparing: "preparing_media",
                    preparing_media: "preparing_media",
                    uploaded: "preparing_media",
                    transcribing: "transcribing",
                    diarizing: "diarizing",
                    parallel_analysis: "parallel_analysis",
                    aligning: "aligning",
                    analyzing_video: "analyzing_video",
                    summarizing: "generating",
                    screenshots: "generating",
                    saving: "saving_result",
                    saving_result: "saving_result",
                  };
                  await updatePendingMeeting(item.id, {
                    processingStatus:
                      stages[status.stage || status.status] ||
                      item.processingStatus,
                    progress: status.progress ?? undefined,
                    processedSeconds: status.processed_seconds ?? undefined,
                    totalSeconds: status.total_seconds ?? undefined,
                    etaSeconds: status.eta_seconds ?? undefined,
                  });
                }
              } catch {
                await updatePendingMeeting(item.id, {
                  processingStatus: "failed",
                  processingError:
                    "暂时无法连接处理服务。原始媒体已保留，重试将检查并继续现有任务。",
                });
              }
            }
          })
          .catch(() => undefined)
          .finally(() => {
            refreshing = false;
          });
      }
    };
    refresh();
    const timer = window.setInterval(refresh, 2000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [userId, session.recordingId, session.phase, readonlyArchiveVisit]);
  useEffect(() => {
    const refresh = () => {
      void navigator.mediaDevices
        ?.enumerateDevices()
        .then((items) =>
          setDevices(items.filter((item) => item.kind === "audioinput")),
        )
        .catch(() => undefined);
    };
    refresh();
    navigator.mediaDevices?.addEventListener("devicechange", refresh);
    return () =>
      navigator.mediaDevices?.removeEventListener("devicechange", refresh);
  }, []);

  const refreshDevices = async () => {
    setError("");
    try {
      const stream = await acquireMeetingMicrophone(options.microphoneId);
      stream.getTracks().forEach((track) => track.stop());
      const nextDevices = (
        await navigator.mediaDevices.enumerateDevices()
      ).filter((device) => device.kind === "audioinput");
      setDevices(nextDevices);
      if (
        options.microphoneId &&
        !nextDevices.some((device) => device.deviceId === options.microphoneId)
      ) {
        setOptions((current) => ({ ...current, microphoneId: "" }));
      }
    } catch (deviceError) {
      const reason = mapMicrophoneError(deviceError);
      setError(
        reason === "denied"
          ? zh
            ? "麦克风权限未开启，请在 Windows 隐私设置中允许 VINote 使用麦克风。"
            : "Microphone permission is disabled. Allow VINote to use it in Windows privacy settings."
          : reason === "no-device"
            ? zh
              ? "没有检测到可用的麦克风，请重新连接耳机后检测。"
              : "No microphone was detected. Reconnect the headset and check again."
            : zh
              ? "暂时无法启动这个麦克风。请重新检测，或改用“系统默认麦克风”。"
              : "This microphone could not start. Check again or use the system default microphone.",
      );
    }
  };
  const startRecording = (meetingType: "audio" | "video") => {
    if (busy) return;
    setSetupOpen(false);
    setError("");
    const nextOptions = {
      ...options,
      sessionId: crypto.randomUUID(),
      mode: "recording" as const,
      meetingType,
      screen: meetingType === "video",
      // The microphone is the required meeting audio source. Screen capture must
      // never be blocked by optional WebView/Windows system-audio capture.
      systemAudio: false,
      diarize: true,
      speakerCount: undefined,
    };
    setOptions(nextOptions);
    startAttempt.current = nextOptions.sessionId;
    window.dispatchEvent(
      new CustomEvent(START_MEETING_EVENT, { detail: nextOptions }),
    );
  };

  return (
    <div className="workspace-page pb-24">
      {filesParent && <PageReturn contextual={false} to={filesParent} label={filesParent.split(/[?#]/)[0] === '/files' ? '返回文件库' : '返回会议原文件'} />}
      <SavedRecordingChoice />
      <header className="page-heading flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-medium tracking-tight">
              {isCapturing
                ? session.phase === "requesting"
                  ? zh
                    ? "正在准备录制"
                    : "Preparing recording"
                  : session.phase === "stopping"
                    ? zh
                      ? "正在保存录制"
                      : "Saving recording"
                    : zh
                      ? "会议正在进行"
                      : "Meeting in progress"
                : zh
                  ? "会议"
                  : "Recordings"}
          </h1>
          {!isCapturing && (
            <div className="mt-1.5 flex items-center gap-3 text-xs tabular-nums text-muted-foreground">
              <span><strong className="font-semibold text-foreground">{meetingNotes.length}</strong> {zh ? '份纪要' : 'minutes'}</span>
              <span aria-hidden="true">·</span>
              <span><strong className="font-semibold text-foreground">{workspacePending.length}</strong> {zh ? '条本地录音' : 'local recordings'}</span>
            </div>
          )}
          {isCapturing && (
            <p className="mt-1.5 text-xs leading-5 text-muted-foreground">
              {zh
                ? "录制结束后先保存原文件，再选择是否生成纪要。"
                : "Audio saves first; choose whether to generate minutes after stopping."}
            </p>
          )}
        </div>
        {isCapturing ? <span className="pt-1 text-xs text-muted-foreground">{workspace}</span> : <div className="flex flex-wrap gap-2"><Button className="rounded-xl px-4 shadow-sm" onClick={() => setSetupOpen(true)} disabled={busy}><Mic />{zh ? '录制会议' : 'Record meeting'}</Button><Button variant="outline" className="rounded-xl bg-card px-4" onClick={() => navigate(`/generate?meeting=1&intent=import&draft=${crypto.randomUUID()}`, { state: { returnTo: location.pathname + location.search + location.hash } })}><Upload />{zh ? '导入会议' : 'Import meeting'}</Button></div>}
      </header>

      {isCapturing ? (
        <MeetingCaptureWorkspace title={options.title} />
      ) : (
        <Dialog open={setupOpen} onOpenChange={setSetupOpen}>
          <DialogContent closeLabel={zh ? "关闭准备录制" : "Close recording setup"} className="max-h-[85vh] overflow-auto sm:max-w-lg">
            <DialogHeader>
              <DialogTitle>准备录制</DialogTitle>
              <DialogDescription>选择录制方式，检查声音是否清晰。</DialogDescription>
            </DialogHeader>
            <section aria-label="采集设备" className="flex flex-col gap-4 py-2">
              <Field>
                <FieldLabel htmlFor="meeting-title">{zh ? "会议标题（可选）" : "Meeting title (optional)"}</FieldLabel>
                <Input id="meeting-title" value={options.title} disabled={busy} placeholder={zh ? "留空将按录制时间命名" : "Leave blank to name by recording time"} onChange={event => setOptions(current => ({ ...current, title: event.target.value }))} />
              </Field>
              <Field>
                <div className="flex items-center justify-between gap-2">
                  <FieldLabel htmlFor="meeting-microphone">麦克风</FieldLabel>
                  <Button variant="ghost" size="sm" disabled={busy || inputTesting} onClick={() => void refreshDevices()}>重新检测</Button>
                </div>
                <Select disabled={busy || inputTesting} value={options.microphoneId || "default"} onValueChange={value => setOptions({ ...options, microphoneId: value === "default" ? "" : value })}>
                  <SelectTrigger id="meeting-microphone"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="default">系统默认麦克风</SelectItem>
                    {devices.filter(device => device.deviceId && device.deviceId !== "default").map((device, index) => <SelectItem key={device.deviceId} value={device.deviceId}>{device.label || `麦克风 ${index + 1}`}</SelectItem>)}
                  </SelectContent>
                </Select>
              </Field>
              <details onToggle={event => setMicrophoneCheckOpen(event.currentTarget.open)}>
                <summary className="w-fit cursor-pointer rounded text-sm text-muted-foreground focus-visible:outline focus-visible:outline-ring">{zh ? '测试麦克风（可选）' : 'Test microphone (optional)'}</summary>
                {microphoneCheckOpen && <MicrophoneCheck deviceId={options.microphoneId || ''} onActiveChange={setInputTesting} />}
              </details>
            </section>
            {(error || session.error) && <Alert variant="destructive"><AlertDescription>{error || session.error} 检查设备后可再次开始。</AlertDescription></Alert>}
            <div className="flex flex-col gap-3 border-t pt-4">
              <StartMeetingButton disabled={busy || inputTesting} type={options.meetingType} onTypeChange={meetingType => setOptions(current => ({ ...current, meetingType, screen: meetingType === "video" }))} onStart={startRecording} />
              <Button variant="ghost" disabled={busy} onClick={() => setSetupOpen(false)}>{zh ? "取消准备，返回会议" : "Cancel setup and return to meetings"}</Button>
            </div>
          </DialogContent>
        </Dialog>
      )}

      {!isCapturing && (historyError || notesError) && (
        <Alert variant="destructive">
          <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
            <span>{[historyError, notesError].filter(Boolean).join(" ")}</span>
            <Button
              variant="outline"
              disabled={loading || historyLoading}
              onClick={() => setHistoryAttempt((value) => value + 1)}
            >
              {zh ? "重新读取记录" : "Reload recordings"}
            </Button>
          </AlertDescription>
        </Alert>
      )}
      {!isCapturing && (deletionIntent || deletionRecoveryError) && <Alert variant="destructive"><AlertDescription className="flex flex-wrap items-center gap-3">
        <span>{deletionRecoveryError || '上次会议删除尚未完成，请继续清理关联内容和原录制。'}</span>
        {deletionIntent && <Button variant="outline" onClick={() => {
          setDeletionRecoveryError('');
          void deleteMeeting({ kind: 'meeting', key: '', title: '', date: '', dateKind: 'unknown', state: '', notes: [], recordings: [] }, deletionIntent.canonical, deletionIntent).catch(error => setDeletionRecoveryError(error instanceof Error ? error.message : '删除尚未完成，请重试。'));
        }}>继续删除会议</Button>}
      </AlertDescription></Alert>}
      {!isCapturing && hasTrashedMeeting && currentWorkspace.scope === "personal" && meetingView === "meetings" && (
        <p className="text-sm text-muted-foreground">
          {hasTrashedMeeting && (zh ? "有会议内容在回收站。" : "Meeting content is in the trash. ")}
          <Link className="underline underline-offset-4" to="/settings/storage#trash">{zh ? "前往内容回收站" : "Open content trash"}</Link>
        </p>
      )}
      {!isCapturing && (
        <MeetingWorkbench
          taskStates={meetingTaskStates}
          key={userId + JSON.stringify(currentWorkspace)}
          recordings={workspacePending}
          importedSourceCount={importedSourceCount}
          importedSources={(query, filter, date) => <ImportedMeetingSources owner={userId} query={query} filter={filter} date={date} onSourceCount={setImportedSourceCount} onDeleteTask={canonical => deleteMeeting({ kind: 'meeting', key: '', title: '', date: '', dateKind: 'unknown', state: '', notes: [], recordings: [] }, canonical)} coveredTasks={[
        ...notes.flatMap(note => [note.taskId, note.meetingSource && note.meetingSource.ownerId === userId ? note.meetingSource.canonicalTaskId : undefined]),
        ...pending.map(record => record.taskId),
      ].filter((id): id is string => !!id)} returnTo={location.pathname + location.search + location.hash} />}
          notes={meetingNotes}
          view={meetingView}
          locator={locator}
          locateError={notesError || historyError}
          onLocateRetry={() => setHistoryAttempt(value => value + 1)}
          onClearLocator={clearLocator}
          associationContextKey={JSON.stringify([location.key, location.pathname, location.search, location.hash, currentWorkspace])}
          onAssociated={() => loadNotes(currentWorkspace)}
          onViewChange={value => {
            const next = new URLSearchParams(params);
            next.delete('archived');
            for (const key of ['locate_note', 'locate_task', 'locate_recording', 'locate_focus']) next.delete(key);
            value === 'pending' ? next.set('view', 'pending') : next.delete('view');
            navigate({ pathname: location.pathname, search: next.toString() ? '?' + next.toString() : '', hash: location.hash }, { state: withoutLocatorState() });
          }}
          loading={loading || historyLoading || !!locator && (readiness.scope !== readScope || !readiness.ready)}
          onOpenNote={(id, edit) => {
            const note = notes.find((n) => n.id === id);
            const target = new URL(note ? libraryNoteUrl(note) : "/note/" + encodeURIComponent(id), 'https://vinote.invalid');
            if (edit) target.searchParams.set('edit', '1');
            navigate(target.pathname + target.search, {
              state: { returnTo: location.pathname + location.search + location.hash },
            });
          }}
          onDeleted={(id) =>
            setPending((items) => items.filter((item) => item.id !== id))
          }
          onDeleteMeeting={deleteMeeting}
          canDeleteMeeting={canDeleteMeeting}
          actions={<Button variant="outline" onClick={() => setSetupOpen(true)} disabled={busy}>录制第一场会议</Button>}

        />
      )}

    </div>
  );
}
