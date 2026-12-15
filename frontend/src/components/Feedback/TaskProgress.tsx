import { AlertCircle, CheckCircle2, Clock3, Loader2 } from 'lucide-react';
import type { CenterTask } from '@/hooks/useTaskCenter';
import { StepProgressTrack } from '@/components/ui/craft-primitives';

const MEETING_STEPS = ['音频整理', '语音识别', '说话人对齐', '纪要生成'];

function inferStepIndex(task: CenterTask): number {
  if (task.noteId) return 3;
  const label = `${task.label || ''} ${task.status || ''}`;
  if (/纪要|总结|生成|核查|整理笔记|summar/i.test(label)) return 3;
  if (/说话人|声纹|对齐|diariz|speaker/i.test(label)) return 2;
  if (/转写|识别|语音|asr|transcrib/i.test(label)) return 1;
  if (typeof task.progress === 'number') {
    if (task.progress >= 80) return 3;
    if (task.progress >= 55) return 2;
    if (task.progress >= 20) return 1;
  }
  return 0;
}

/** Only verified stage measurements are rendered as percentages. */
export function TaskProgress({ task }: { task: CenterTask }) {
  const Icon = task.failed || task.unavailable ? AlertCircle : task.noteId ? CheckCircle2 : task.terminal || !task.status ? Clock3 : Loader2;
  const spinning = Icon === Loader2;
  const measured = typeof task.progress === 'number' && Number.isFinite(task.progress) && task.progress >= 0 && task.progress <= 100;
  const showTrack = !task.terminal && !task.noteId && !!task.status;
  return <div className="min-w-0 max-w-md space-y-2.5">
    <div className={`flex items-center gap-2 text-xs ${task.failed ? 'text-destructive' : task.noteId ? 'text-emerald-700 dark:text-emerald-400' : 'text-foreground/85 font-medium'}`}>
      <Icon aria-hidden="true" className={`size-3.5 shrink-0 ${spinning ? 'motion-safe:animate-spin text-primary' : ''}`} />
      <span>{task.label}</span>
    </div>
    {showTrack && (
      <StepProgressTrack
        steps={MEETING_STEPS}
        activeIndex={inferStepIndex(task)}
        failed={!!task.failed}
      />
    )}
    {measured && <div role="progressbar" aria-label="转写进度" aria-valuemin={0} aria-valuemax={100} aria-valuenow={task.progress} aria-valuetext={task.measure} className="h-1.5 overflow-hidden rounded-full bg-secondary">
      <div className="h-full rounded-full bg-primary motion-safe:transition-[width] motion-safe:duration-300" style={{ width: `${task.progress}%` }} />
    </div>}
    {task.measure && <p className="text-xs tabular-nums text-muted-foreground">{task.measure}</p>}
    {task.unavailable && <p className="text-xs text-muted-foreground">暂时无法更新进度，保留上次状态；正在重新查询。</p>}
  </div>;
}
