import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  ExternalLink,
  Minus,
  Pause,
  Play,
  RotateCcw,
  Square,
} from "lucide-react";
import {
  listenMeetingState,
  sendMeetingAction,
} from "../../lib/meetingController";
import {
  showMainWindow,
  startCurrentRecorderWindowDrag,
} from "../../lib/desktopRecorderWindow";
import { useI18n } from "../../lib/i18n";
import type { MeetingRecorderExternalSnapshot } from "../../stores/meetingRecorderStore";
import { Button } from "../ui/button";

export function MeetingRecorderController() {
  const [state, setState] = useState<MeetingRecorderExternalSnapshot>({
    phase: "requesting",
  });
  const [confirmingStop, setConfirmingStop] = useState(false);
  const { copy, locale } = useI18n();
  const zh = locale.startsWith("zh");
  useEffect(() => {
    let disposed = false;
    let unsubscribe: (() => void) | undefined;
    void listenMeetingState((next) => {
      setState(next);
      if (!["recording", "paused"].includes(next.phase || "")) {
        setConfirmingStop(false);
      }
    }).then((cleanup) => {
      if (disposed) cleanup();
      else {
        unsubscribe = cleanup;
        void sendMeetingAction("sync");
      }
    });
    return () => {
      disposed = true;
      unsubscribe?.();
    };
  }, []);
  const phase = state.phase || "requesting";
  const seconds = state.elapsedSeconds || 0;
  const notePath = state.noteId ? "/note/" + state.noteId : "/meetings";
  const canRecordControl = ["paused", "recording"].includes(phase);
  return (
    <section className="recorder-surface flex h-full flex-col overflow-hidden rounded-xl border bg-card/95 text-foreground shadow-lg backdrop-blur-md">
      <header className="flex h-10 items-center justify-between border-b px-3">
        <button
          type="button"
          onPointerDown={() => void startCurrentRecorderWindowDrag()}
          className="flex min-w-0 flex-1 cursor-grab items-center gap-2 text-left text-sm font-medium"
        >
          <span className="relative flex size-2.5">
            {phase === "recording" && (
              <span className="absolute inline-flex size-full motion-pulse rounded-full bg-destructive/50" />
            )}
            <span
              className={`relative inline-flex size-2.5 rounded-full ${
                phase === "paused" ? "bg-amber-500" : "bg-destructive"
              }`}
            />
          </span>
          {confirmingStop
            ? zh
              ? "确认结束录制？"
              : "Finish recording?"
            : phase === "paused"
              ? zh
                ? "录制已暂停"
                : "Recording paused"
              : zh
                ? "正在录制会议"
                : "Recording meeting"}
        </button>
        <Button
          size="icon"
          variant="ghost"
          className="size-7"
          aria-label={zh ? "隐藏悬浮窗" : "Hide controls"}
          onClick={() => void getCurrentWindow().hide()}
        >
          <Minus className="size-3.5" />
        </Button>
      </header>
      <div className="flex flex-1 items-center justify-between gap-3 px-3 py-2.5">
        {confirmingStop && canRecordControl ? (
          <>
            <p className="min-w-0 flex-1 text-xs leading-5 text-muted-foreground">
              {zh ? "结束后自动保存原录制。" : "Saves recording immediately."}
            </p>
            <div className="flex shrink-0 items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() => setConfirmingStop(false)}
              >
                {zh ? "继续录" : "Cancel"}
              </Button>
              <Button
                size="sm"
                variant="destructive"
                onClick={() => {
                  setConfirmingStop(false);
                  void sendMeetingAction("stop");
                }}
              >
                <Square className="size-3.5" />
                {zh ? "确认结束" : "End"}
              </Button>
            </div>
          </>
        ) : (
          <>
            <div className="min-w-0">
              <div className="font-mono text-lg font-semibold tabular-nums">
                {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
              </div>
              <p
                className="max-w-36 truncate text-xs text-muted-foreground"
                title={state.error}
              >
                {state.error || copy.meetingRecorder.phases[phase]}
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              {phase === "recording" && (
                <Button
                  size="sm"
                  className="h-9 px-3"
                  variant="outline"
                  onClick={() => void sendMeetingAction("pause")}
                >
                  <Pause className="size-3.5" />
                  {copy.meetingRecorder.pause}
                </Button>
              )}
              {phase === "paused" && (
                <Button
                  size="sm"
                  className="h-9 px-3"
                  onClick={() => void sendMeetingAction("resume")}
                >
                  <Play className="size-3.5" />
                  {copy.meetingRecorder.resume}
                </Button>
              )}
              {canRecordControl && (
                <Button
                  size="sm"
                  className="h-9 px-3"
                  variant="destructive"
                  onClick={() => setConfirmingStop(true)}
                >
                  <Square className="size-3.5" />
                  {zh ? "结束" : copy.meetingRecorder.stop}
                </Button>
              )}
              {phase === "stopped" && (
                <Button size="sm" onClick={() => void showMainWindow("/meetings")}>
                  <Play className="size-3.5" />
                  {zh ? "查看录制" : "View recording"}
                </Button>
              )}
              {phase === "failed" && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void sendMeetingAction("retry")}
                >
                  <RotateCcw className="size-3.5" />
                  {zh ? "重试" : "Retry"}
                </Button>
              )}
              <Button
                size="icon"
                variant="outline"
                className="size-9"
                aria-label={zh ? "打开工作台" : "Open workspace"}
                onClick={() => void showMainWindow(notePath)}
              >
                <ExternalLink className="size-3.5" />
              </Button>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
