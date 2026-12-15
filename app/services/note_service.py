"""
Core note generation pipeline orchestration.
"""
import logging
import json
import math
import re
import os
import time
from dataclasses import dataclass, replace
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Optional

from app.config import settings
from app.services.task_model_source import freeze_generation_models
from app.services.tracing_service import (content_summary, observation, traced,
                                          update_current, update_trace_input)
from app.downloaders.base import Downloader
from app.downloaders.ytdlp_downloader import YtdlpDownloader
from app.llm.prompts import normalize_output_language, normalize_summary_mode
from app.models.audio import AudioDownloadResult
from app.models.note import NoteResult
from app.models.transcript import TranscriptResult, TranscriptSegment
from app.services.llm_service import LLMService
from app.services.note_media_service import NoteMediaService
from app.services.screenshot_service import ScreenshotService
from app.services.task_artifact_service import TaskArtifactService
from app.services.transcription_service import TranscriptionService

logger = logging.getLogger(__name__)


def should_partition_audio_summary(segments, *, style, depth, presentation, mode, video):
    # Meeting length never authorizes splitting the user's source.
    return False


@dataclass(slots=True)
class PipelineContext:
    task_id: str
    task_dir: Path
    audio_meta: AudioDownloadResult
    style: str
    summary_mode: str
    extras: str | None
    output_language: str | None
    model_profile_id: str | None
    stt_profile_id: str | None
    model_name: str | None
    api_key: str | None
    base_url: str | None
    user_id: str | None
    source_video_url: str | None
    task_start_time: float
    step_timings: dict[str, float]
    diarize: bool = False
    speaker_count: int | None = None
    preloaded_transcript: TranscriptResult | None = None
    video_evidence: object | None = None
    content_depth: str | None = None
    presentation: str | None = None
    presentation_figures: list | None = None
    presentation_visual: dict | None = None


class NoteService:
    def __init__(
        self,
        downloader: Downloader | None = None,
        transcription_service: TranscriptionService | None = None,
        llm_service: LLMService | None = None,
        artifact_service: TaskArtifactService | None = None,
        screenshot_service: ScreenshotService | None = None,
        media_service: NoteMediaService | None = None,
    ):
        self.downloader: Downloader = downloader or YtdlpDownloader()
        self.transcription_service = transcription_service or TranscriptionService()
        self.llm_service = llm_service or LLMService()
        self.artifact_service = artifact_service or TaskArtifactService()
        self.screenshot_service = screenshot_service or ScreenshotService(self.downloader)
        self.media_service = media_service or NoteMediaService()
        llm_config = self.llm_service.resolve_config(
            user_id=None,
            model_profile_id=None,
            model_name=None,
            api_key=None,
            base_url=None,
        )
        logger.info(
            "[NoteService] init transcriber=%s llm=%s",
            settings.transcriber_type,
            llm_config.model_name,
        )

    @traced("笔记生成全链路", root=True, as_type="chain")
    @freeze_generation_models
    def generate(
        self,
        video_url: str,
        task_id: str,
        platform: str = "auto",
        style: str = "detailed",
        summary_mode: str = "default",
        extras: Optional[str] = None,
        output_language: str | None = None,
        model_profile_id: Optional[str] = None,
        stt_profile_id: Optional[str] = None,
        model_name: Optional[str] = None,
        api_key: Optional[str] = None,
        base_url: Optional[str] = None,
        user_id: Optional[str] = None,
        diarize: bool = False,
        speaker_count: int | None = None,
        asr_model: str | None = None,
    ) -> NoteResult:
        del platform

        task_start_time = time.time()
        task_dir = self.artifact_service.create_task_dir(task_id)
        if user_id:
            (task_dir / "recording_owner").write_text(user_id, encoding="utf-8")
        step_timings: dict[str, float] = {}

        try:
            from app.services.vilab_cloud_service import VILabCloudService

            VILabCloudService().validate_ready(user_id, needs_stt=True)
            step_start = time.time()
            self.artifact_service.update_status(task_dir, "downloading", "Downloading audio...")
            audio_meta = self._download_audio(video_url=video_url, task_dir=task_dir)
            step_timings["download"] = time.time() - step_start
            update_trace_input(title=audio_meta.title, duration_seconds=audio_meta.duration,
                               platform=audio_meta.platform)

            return self._run_pipeline(
                task_id=task_id,
                task_dir=task_dir,
                audio_meta=audio_meta,
                style=style,
                summary_mode=summary_mode,
                extras=extras,
                output_language=output_language,
                model_profile_id=model_profile_id,
                stt_profile_id=stt_profile_id,
                model_name=model_name,
                api_key=api_key,
                base_url=base_url,
                preloaded_transcript=None,
                user_id=user_id,
                source_video_url=None if audio_meta.platform == "bilibili" else video_url,
                task_start_time=task_start_time,
                step_timings=step_timings,
                diarize=diarize,
                speaker_count=speaker_count,
            )
        except Exception as exc:
            logger.error("[Pipeline] task=%s failed: %s", task_id, exc, exc_info=True)
            failed_dir = self.artifact_service.find_task_dir(task_id) or task_dir
            if failed_dir.exists():
                from app.services.task_failure import failure_details
                self.artifact_service.update_status(failed_dir, "failed", str(exc), **failure_details(exc))
            raise

    @traced("笔记生成全链路", root=True, as_type="chain")
    @freeze_generation_models
    def generate_from_file(
        self,
        file_path: str,
        task_id: str,
        title: Optional[str] = None,
        style: str = "meeting",
        summary_mode: str = "default",
        extras: Optional[str] = None,
        output_language: str | None = None,
        model_profile_id: Optional[str] = None,
        stt_profile_id: Optional[str] = None,
        model_name: Optional[str] = None,
        api_key: Optional[str] = None,
        base_url: Optional[str] = None,
        user_id: Optional[str] = None,
        diarize: bool = False,
        speaker_count: int | None = None,
        asr_model: str | None = None,
    ) -> NoteResult:
        task_start_time = time.time()
        if not os.path.exists(file_path):
            raise FileNotFoundError(f"Audio file does not exist: {file_path}")

        task_dir = self.artifact_service.create_task_dir(task_id)
        if user_id:
            (task_dir / "recording_owner").write_text(user_id, encoding="utf-8")
        step_timings: dict[str, float] = {}

        try:
            from app.services.vilab_cloud_service import VILabCloudService

            VILabCloudService().validate_ready(user_id, needs_stt=True)
            step_start = time.time()
            self.artifact_service.update_status(task_dir, "preparing", "Preparing local audio file...")
            audio_meta = self._build_local_audio_meta(file_path=file_path, task_id=task_id, title=title)
            self.artifact_service.save_audio_meta(task_dir, audio_meta)
            step_timings["prepare"] = time.time() - step_start
            update_trace_input(title=audio_meta.title, duration_seconds=audio_meta.duration,
                               file_size_bytes=Path(file_path).stat().st_size)

            return self._run_pipeline(
                task_id=task_id,
                task_dir=task_dir,
                audio_meta=audio_meta,
                style=style,
                summary_mode=summary_mode,
                extras=extras,
                output_language=output_language,
                model_profile_id=model_profile_id,
                stt_profile_id=stt_profile_id,
                model_name=model_name,
                api_key=api_key,
                base_url=base_url,
                user_id=user_id,
                source_video_url=None,
                diarize=diarize,
                speaker_count=speaker_count,
                task_start_time=task_start_time,
                preloaded_transcript=None,
                step_timings=step_timings,
            )
        except Exception as exc:
            logger.error("[Pipeline] local task=%s failed: %s", task_id, exc, exc_info=True)
            failed_dir = self.artifact_service.find_task_dir(task_id) or task_dir
            if failed_dir.exists():
                from app.services.task_failure import failure_details
                self.artifact_service.update_status(failed_dir, "failed", str(exc), **failure_details(exc))
            raise

    @traced("笔记生成全链路", root=True, as_type="chain")
    @freeze_generation_models
    def generate_from_transcript(
        self,
        transcript: TranscriptResult,
        task_id: str,
        title: str | None = None,
        style: str = "meeting",
        summary_mode: str = "default",
        extras: Optional[str] = None,
        output_language: str | None = None,
        model_profile_id: Optional[str] = None,
        stt_profile_id: Optional[str] = None,
        model_name: str | None = None,
        api_key: str | None = None,
        base_url: str | None = None,
        user_id: Optional[str] = None,
        asr_model: str | None = None,
        content_depth: str | None = None,
        presentation: str | None = None,
        video_evidence=None,
    ) -> NoteResult:
        task_start_time = time.time()
        task_dir = self.artifact_service.create_task_dir(task_id)
        if user_id:
            (task_dir / "recording_owner").write_text(user_id, encoding="utf-8")
        step_timings: dict[str, float] = {}

        try:
            from app.services.vilab_cloud_service import VILabCloudService

            VILabCloudService().validate_ready(user_id, needs_stt=False)
            step_start = time.time()
            self.artifact_service.update_status(task_dir, "preparing", "Preparing uploaded transcript...")
            audio_meta = self._build_transcript_audio_meta(transcript=transcript, task_id=task_id, title=title)
            self.artifact_service.save_audio_meta(task_dir, audio_meta)
            step_timings["prepare"] = time.time() - step_start
            update_trace_input(title=audio_meta.title, duration_seconds=audio_meta.duration,
                               transcript=content_summary(transcript.full_text),
                               transcript_segments=len(transcript.segments), stt_skipped=True)

            return self._run_pipeline(
                task_id=task_id,
                task_dir=task_dir,
                audio_meta=audio_meta,
                style=style,
                summary_mode=summary_mode,
                extras=extras,
                output_language=output_language,
                model_profile_id=model_profile_id,
                stt_profile_id=stt_profile_id,
                model_name=model_name,
                api_key=api_key,
                base_url=base_url,
                user_id=user_id,
                source_video_url=None,
                preloaded_transcript=transcript,
                content_depth=content_depth,
                presentation=presentation,
                video_evidence=video_evidence,
                task_start_time=task_start_time,
                step_timings=step_timings,
            )
        except Exception as exc:
            logger.error("[Pipeline] transcript task=%s failed: %s", task_id, exc, exc_info=True)
            failed_dir = self.artifact_service.find_task_dir(task_id) or task_dir
            if failed_dir.exists():
                from app.services.task_failure import failure_details
                self.artifact_service.update_status(failed_dir, "failed", str(exc), **failure_details(exc))
            raise

    @traced("下载源媒体")
    def _download_audio(self, *, video_url: str, task_dir: Path) -> AudioDownloadResult:
        cached_audio = self.artifact_service.load_audio_meta(task_dir)
        if cached_audio:
            if cached_audio.platform == "bilibili":
                # Historical caches may point at an unbound global download.
                # Do not migrate, re-download or transcribe those implicitly.
                owner = task_dir / "recording_owner"
                retained = self.artifact_service.resolve_source_media(task_dir)
                cached_path = Path(cached_audio.file_path)
                if (task_dir.is_symlink() or (task_dir / "media").is_symlink()
                        or (task_dir / "source_media.json").is_symlink()
                        or owner.is_symlink() or not owner.is_file()
                        or not owner.read_text(encoding="utf-8").strip()
                        or not retained or cached_path.is_symlink()
                        or retained.parent != (task_dir.resolve() / "media")
                        or cached_path.resolve() != retained):
                    raise ValueError("已保留的视频音轨暂不可用，请新建任务或导入原文件；已有资料已保留")
            logger.info("[Download] cache hit for task_dir=%s", task_dir)
            return cached_audio

        audio_meta = self.downloader.download(video_url=video_url, output_dir=str(settings.data_dir))
        if audio_meta.platform == "bilibili":
            # Bind the unmodified device-downloaded track to this task before
            # ASR. Copy/record only: never remove the retained download.
            original = self.artifact_service.stage_source_media(
                task_dir, audio_meta.file_path, media_kind="audio")
            audio_meta.file_path = str(original)
            request_path = task_dir / "request.json"
            if request_path.is_file() and not request_path.is_symlink():
                saved = json.loads(request_path.read_text(encoding="utf-8"))
                if saved.get("kind") == "media_url":
                    owner_path = task_dir / "recording_owner"
                    if owner_path.is_file() and not owner_path.is_symlink():
                        from app.services.task_original_service import TaskOriginalService
                        TaskOriginalService().register(owner_path.read_text(encoding="utf-8"),
                                                       task_dir, f"{audio_meta.title}{original.suffix}")
        self.artifact_service.save_audio_meta(task_dir, audio_meta)
        return audio_meta

    @traced("准备本地媒体")
    def _build_local_audio_meta(self, *, file_path: str, task_id: str, title: str | None) -> AudioDownloadResult:
        audio_title = title or os.path.splitext(os.path.basename(file_path))[0]
        return AudioDownloadResult(
            file_path=file_path,
            title=audio_title,
            duration=self.transcription_service.get_audio_duration(file_path),
            video_id=task_id,
            platform="local",
            cover_url=None,
            raw_info={},
        )

    @traced("准备上传字幕")
    def _build_transcript_audio_meta(
        self,
        *,
        transcript: TranscriptResult,
        task_id: str,
        title: str | None,
    ) -> AudioDownloadResult:
        transcript_title = title or "Uploaded transcript"
        return AudioDownloadResult(
            file_path="",
            title=transcript_title,
            duration=max(
                0.0,
                max((segment.end for segment in transcript.segments), default=0.0),
            ),
            video_id=task_id,
            platform="transcript",
            cover_url=None,
            raw_info={},
        )


    from app.services.meeting_model_boundary import meeting_pipeline

    @meeting_pipeline
    def _run_pipeline(
        self,
        *,
        task_id: str,
        task_dir: Path,
        audio_meta: AudioDownloadResult,
        style: str,
        summary_mode: str,
        extras: str | None,
        output_language: str | None,
        model_profile_id: str | None,
        stt_profile_id: str | None,
        model_name: str | None,
        api_key: str | None,
        base_url: str | None,
        preloaded_transcript: TranscriptResult | None = None,
        user_id: str | None,
        source_video_url: str | None,
        task_start_time: float,
        step_timings: dict[str, float],
        diarize: bool = False,
        speaker_count: int | None = None,
        content_depth: str | None = None,
        presentation: str | None = None,
        video_evidence=None,
    ) -> NoteResult:
        resolved_output_language = normalize_output_language(output_language)
        resolved_summary_mode = normalize_summary_mode(summary_mode)
        final_dir = self.artifact_service.finalize_task_dir(task_dir, audio_meta.title, task_id)
        self._rebase_audio_meta_path_after_finalize(audio_meta, original_task_dir=task_dir, final_dir=final_dir)
        self.artifact_service.save_audio_meta(final_dir, audio_meta)
        context = PipelineContext(
            task_id=task_id,
            task_dir=final_dir,
            audio_meta=audio_meta,
            style=style,
            summary_mode=resolved_summary_mode,
            extras=extras,
            output_language=resolved_output_language,
            model_profile_id=model_profile_id,
            stt_profile_id=stt_profile_id,
            model_name=model_name,
            api_key=api_key,
            base_url=base_url,
            user_id=user_id,
            preloaded_transcript=preloaded_transcript,
            content_depth=content_depth,
            presentation=presentation,
            video_evidence=video_evidence,
            diarize=diarize,
            speaker_count=speaker_count,
            source_video_url=source_video_url,
            task_start_time=task_start_time,
            step_timings=step_timings,
        )

        try:
            from app.services.vilab_cloud_service import VILabCloudService

            with VILabCloudService().task_snapshot(user_id):
                source = self.artifact_service.resolve_source_media(context.task_dir)
                is_video = source is not None and source.suffix.lower() in {'.webm', '.mp4', '.mkv', '.mov', '.m4v', '.avi'}
                # Audio-only WebM is disambiguated by the retained source manifest.
                if is_video and source.suffix.lower() == '.webm':
                    manifest = context.task_dir / 'source_media.json'
                    if manifest.exists():
                        is_video = json.loads(manifest.read_text(encoding='utf-8')).get('media_kind') == 'video'
                    else:
                        reference = context.task_dir / 'source_reference.json'
                        parent = (json.loads(reference.read_text(encoding='utf-8')).get('parent_task_id')
                                  if reference.exists() else None)
                        canonical = self.artifact_service.find_task_dir(parent) if parent else None
                        manifest = canonical / 'source_media.json' if canonical else None
                        is_video = bool(manifest and manifest.is_file() and
                            json.loads(manifest.read_text(encoding='utf-8')).get('media_kind') == 'video')
                if context.style == 'meeting' and is_video and context.video_evidence is None:
                    if (context.task_dir / 'summary_presentation.json').exists():
                        raise ValueError('缺少已保存的视频证据，未重新扫描或提交推理')
                    from app.services.video_evidence_service import VideoEvidenceService
                    with ThreadPoolExecutor(max_workers=1, thread_name_prefix='meeting-video') as pool:
                        video = pool.submit(VideoEvidenceService().collect, local_video_path=source,
                                            task_dir=context.task_dir, transcript_segments=[],
                                            owner_id=context.user_id)
                        transcript = self._transcribe_audio(context)
                        self.artifact_service.update_status(context.task_dir, 'summarizing',
                            '正在核对共享画面与发言…', stage='analyzing_video')
                        context.video_evidence = video.result().align(
                            transcript.segments, transcript.metadata.get('speaker_evidence', []))
                else:
                    transcript = self._transcribe_audio(context)
                markdown = self._summarize_audio(context, transcript)
            markdown = self._enrich_markdown_with_media(context, transcript, markdown)
            result = self._build_result(context, transcript, markdown)

            with observation(
                "保存结果",
                input={"task_id": context.task_id, "markdown_characters": len(markdown)},
            ) as span:
                self.artifact_service.update_status(
                    final_dir, "summarizing", "正在保存生成结果…", stage="saving_result")
                self.artifact_service.save_markdown(final_dir, markdown)
                self.artifact_service.save_result(final_dir, result)
                self.artifact_service.update_status(final_dir, "success", "Note generated successfully")
                if span is not None:
                    span.update(output={"status": "success", "task_id": context.task_id})
            self._maybe_schedule_visual_slides(context)
            update_current(metadata={"stage_duration_ms": {
                key: round(value * 1000) for key, value in context.step_timings.items()
            }})
            logger.info("[Pipeline] task=%s completed timings=%s", task_id, step_timings)
            return result
        except Exception as exc:
            from app.services.task_failure import failure_details
            previous = self.artifact_service.get_status(task_id)
            details = failure_details(exc)
            failed_stage = previous.get('stage')
            if failed_stage not in {'failed', 'error', 'success', None}:
                details['failed_stage'] = failed_stage
            self.artifact_service.update_status(final_dir, "failed", str(exc), **details)
            raise

    @staticmethod
    def _should_auto_generate_visual_slides(user_id: str | None) -> bool:
        if not settings.visual_slides_enabled or not user_id:
            return False
        try:
            from app.services.preferences_repository import PreferenceRepository

            return PreferenceRepository().visual_slides_auto_generate_enabled(user_id)
        except Exception as exc:
            logger.warning(
                "[VisualSlides] preference lookup failed for user=%s: kind=%s",
                user_id,
                type(exc).__name__,
            )
            return bool(settings.visual_slides_auto_generate)

    def _maybe_schedule_visual_slides(self, context: PipelineContext) -> None:
        if not (
            context.style == "meeting"
            and context.presentation in (None, "text")
            and self._should_auto_generate_visual_slides(context.user_id)
        ):
            return
        try:
            import threading
            from app.services.visual_slide_service import generate_visual_slides_for_task

            owner = context.user_id
            task_id = context.task_id
            output_language = context.output_language or "zh-CN"

            def _run() -> None:
                try:
                    generate_visual_slides_for_task(
                        self.artifact_service,
                        owner,
                        task_id,
                        output_language=output_language,
                    )
                except Exception as exc:
                    logger.warning(
                        "[VisualSlides] background task=%s failed: kind=%s",
                        task_id,
                        type(exc).__name__,
                    )

            threading.Thread(
                target=_run,
                name=f"visual-slides-{task_id[:8]}",
                daemon=True,
            ).start()
        except Exception as exc:
            logger.warning(
                "[VisualSlides] failed to schedule task=%s: kind=%s",
                context.task_id,
                type(exc).__name__,
            )

    @staticmethod
    def _rebase_audio_meta_path_after_finalize(
        audio_meta: AudioDownloadResult,
        *,
        original_task_dir: Path,
        final_dir: Path,
    ) -> None:
        if not audio_meta.file_path:
            return

        source_path = Path(audio_meta.file_path)
        try:
            relative_path = source_path.resolve().relative_to(original_task_dir.resolve())
        except ValueError:
            return

        audio_meta.file_path = str(final_dir / relative_path)

    @traced("语音转写", as_type="chain")
    def _transcribe_audio(self, context: PipelineContext):
        from app.services.asr_execution_binding import require_task_execution
        if context.preloaded_transcript is not None:
            update_current(
                input={"source": "uploaded_transcript", "stt_skipped": True},
                metadata={"source": "uploaded_transcript", "stt_skipped": True},
                output={"text": content_summary(context.preloaded_transcript.full_text),
                        "segment_count": len(context.preloaded_transcript.segments)},
            )
            self.artifact_service.update_status(context.task_dir, "transcribing", "Using uploaded transcript...")
            self.artifact_service.save_transcript(context.task_dir, context.preloaded_transcript)
            context.step_timings["transcribe"] = 0.0
            return context.preloaded_transcript

        require_task_execution(context.user_id, context.task_id, context.task_dir, context.audio_meta.file_path)
        step_start = time.time()
        update_current(input={"audio_duration_seconds": context.audio_meta.duration,
                              "diarization": context.diarize,
                              "speaker_count": context.speaker_count or "auto"})
        self.artifact_service.update_status(context.task_dir, "transcribing", "Transcribing audio...")
        transcript = self.transcription_service.transcribe(
            audio_path=context.audio_meta.file_path,
            load_cached=lambda: self.artifact_service.load_transcript(context.task_dir),
            save_transcript=lambda result: self.artifact_service.save_transcript(context.task_dir, result),
            update_status=lambda status, message, **details: self.artifact_service.update_status(
                context.task_dir,
                status,
                message,
                **details,
            ),
            user_id=context.user_id,
            stt_profile_id=context.stt_profile_id,
            chunk_cache_dir=context.task_dir / "transcription_chunks",
            **({"diarize": True, "speaker_count": context.speaker_count} if context.diarize else {}),
        )
        duration = context.audio_meta.duration
        completed_audio = duration if math.isfinite(duration) and duration > 0 else None
        self.artifact_service.update_status(
            context.task_dir, "transcribing", "完整转写已保存，准备生成正文…", stage="transcript_ready",
            processed_seconds=completed_audio, total_seconds=completed_audio,
        )
        context.step_timings["transcribe"] = time.time() - step_start
        update_current(
            output={"text": content_summary(transcript.full_text),
                    "language": transcript.language,
                    "segment_count": len(transcript.segments),
                    "metadata": transcript.metadata},
            metadata={"segment_count": len(transcript.segments),
                      "latency_ms": round(context.step_timings["transcribe"] * 1000)},
        )
        return transcript

    @traced("生成总结", as_type="chain")
    def _summarize_audio(self, context: PipelineContext, transcript):
        step_start = time.time()
        self.artifact_service.update_status(context.task_dir, "summarizing", "Generating note...")
        llm = self.llm_service.create_summarizer(
            user_id=context.user_id,
            model_profile_id=context.model_profile_id,
            model_name=context.model_name,
            api_key=context.api_key,
            base_url=context.base_url,
        )
        summary_extras = context.extras
        # The user cancelled generated illustrations, not original-video evidence.
        if context.style == "meeting" and transcript.metadata.get("unrecognized_segments"):
            coverage = json.dumps(transcript.metadata["unrecognized_segments"], ensure_ascii=False)
            summary_extras = "\n\n".join(filter(None, [summary_extras,
                "【识别覆盖缺口，时间为录音偏移秒数】" + coverage +
                "\n这些区间未识别出文字，不代表确定静音；不得推断缺失发言、决定或行动。只依据已有转写和独立视觉证据总结。"
                "这是内部处理信息，不要在纪要正文附加识别缺口、静音或技术报告。"
            ]))
        summary_segments = transcript.segments
        if context.style == "meeting" and transcript.metadata.get("asr_evidence"):
            # Supply independent evidence rather than estimated sentence attribution.
            from app.services.meeting_evidence import original_asr_evidence
            raw = original_asr_evidence(transcript.metadata["asr_evidence"])
            turns = transcript.metadata.get("speaker_evidence", [])
            summary_segments = [TranscriptSegment(**segment) for segment in raw["segments"]] or [
                TranscriptSegment(0, context.audio_meta.duration, raw["full_text"])]
            for segment in summary_segments:
                segment.timestamp_estimated = (segment.timestamp_estimated or
                    raw.get("metadata", {}).get("timestamp_granularity") != "segment")
                segment.speaker_evidence = [turn for turn in turns
                                           if turn["end"] > segment.start and turn["start"] < segment.end]
        video_kwargs = {}
        if getattr(context, 'video_evidence', None) is not None:
            from app.services.video_model_capability import verify_image_input
            model = getattr(llm, 'model', None)
            if context.user_id and getattr(llm, 'user_id', None) == context.user_id:
                from app.services.vilab_cloud_service import VILabCloudService
                entry = next((row for row in VILabCloudService().models(context.user_id)
                              if row.get('id') == model and row.get('modelType') == 'llm'), None)
                if entry is None:
                    raise ValueError('所选模型不在当前服务目录，未提交画面')
                verified = verify_image_input(context.user_id, model, catalog_entry=entry)
                # Meeting wire images retain original JPEGs; no optional codec probe is needed.
                llm.configure_video_capabilities(entry.get('capabilities'), image_input_verified=verified)
            video_kwargs['video_evidence'] = context.video_evidence.align(
                summary_segments, transcript.metadata.get('speaker_evidence', []))
        from app.llm.source_references import capture_working_draft
        from app.services.meeting_draft_artifact import save_working_draft, save_working_draft_retry
        from app.llm.vilab_llm import VILabLLM
        source_reads_enabled = getattr(llm, 'source_reading_enabled', False) is True
        if source_reads_enabled:
            from app.services.meeting_draft_artifact import save_source_reads
            llm.attach_source_reads_observer(lambda diagnostic: save_source_reads(
                self.artifact_service, context.task_dir, {'task_id': context.task_id, **diagnostic}))
        # Diagnostic working material only: never a saved result, a checkpoint
        # authorizing another model call, or evidence of a successful review.
        if context.style == "meeting":
            try:
                from app.services.meeting_visual_speaker_alignment import (
                    align_speakers_from_multimodal_evidence,
                    format_auto_speaker_guidance,
                )
                visual_obs_path = context.task_dir / "visual_observations.json"
                visual_text = ""
                if visual_obs_path.exists():
                    visual_payload = json.loads(visual_obs_path.read_text(encoding="utf-8"))
                    if isinstance(visual_payload, dict) and isinstance(visual_payload.get("text"), str):
                        visual_text = visual_payload["text"]
                aligned_speakers = align_speakers_from_multimodal_evidence(
                    turns=transcript.metadata.get("speaker_evidence", []),
                    segments=[
                        {
                            "speaker_id": getattr(s, "speaker_id", None),
                            "start": getattr(s, "start", 0.0),
                            "end": getattr(s, "end", 0.0),
                            "text": getattr(s, "text", ""),
                            "timestamp_estimated": getattr(s, "timestamp_estimated", False),
                        }
                        for s in summary_segments
                    ],
                    visual_text=visual_text,
                )
                if aligned_speakers:
                    self.artifact_service.write_json(
                        context.task_dir / "speaker_identities.json",
                        {
                            "protocol": 1,
                            "speakers": [
                                {
                                    "speaker_id": row.speaker_id,
                                    "bound_name": row.bound_name,
                                    "confidence": row.confidence,
                                    "candidates": [
                                        {
                                            "name": c.name,
                                            "confidence": c.confidence,
                                            "auto_bound": c.auto_bound,
                                            "reasons": list(c.reasons),
                                        }
                                        for c in row.candidates
                                    ],
                                }
                                for row in aligned_speakers
                            ],
                        },
                    )
                    auto_guidance = format_auto_speaker_guidance(aligned_speakers)
                    if auto_guidance:
                        summary_extras = "\n\n".join(part for part in (summary_extras, auto_guidance) if part)
            except Exception as error:
                logger.warning("Visual-audio speaker alignment skipped: kind=%s", type(error).__name__)
        from app.llm.meeting_presentation import presentation_scope
        with presentation_scope(getattr(context, 'content_depth', None), getattr(context, 'presentation', None)) as presentation_state, capture_working_draft(lambda text: save_working_draft(self.artifact_service, context.task_dir, text), lambda text: save_working_draft_retry(self.artifact_service, context.task_dir, text)):
            try:
                markdown = llm.summarize(
                    title=context.audio_meta.title,
                    segments=summary_segments,
                    style=context.style,
                    summary_mode=context.summary_mode,
                    extras=summary_extras,
                    output_language=context.output_language,
                    progress_callback=lambda message: self.artifact_service.update_status(
                        context.task_dir,
                        "summarizing",
                        message,
                    ),
                    **video_kwargs,
                )
            finally:
                import sys
                original_failure = sys.exc_info()[0] is not None
                if presentation_state.review_attempts_started:
                    try:
                        self.artifact_service.write_json(context.task_dir / 'meeting_review_diagnostic.json', {
                            'protocol': 1,
                            'attempts_started': presentation_state.review_attempts_started,
                            'attempts_completed': presentation_state.review_attempts_completed,
                            'empty_responses': presentation_state.empty_review_responses,
                            'attempts': presentation_state.review_attempt_details,
                        })
                    except Exception as error:
                        if not original_failure:
                            raise
                        logger.warning('Review diagnostic could not be persisted: kind=%s', type(error).__name__)
                if presentation_state.raw_review is not None:
                    try:
                        self.artifact_service.write_json(context.task_dir / 'meeting_fact_review.json', {
                            'protocol': 1, 'raw_response': presentation_state.raw_review})
                    except Exception as error:
                        if not original_failure:
                            raise
                        logger.warning('Raw review could not be persisted: kind=%s', type(error).__name__)
                if source_reads_enabled:
                    try:
                        diagnostic = llm.source_reads_diagnostic()
                        if diagnostic is not None:
                            save_source_reads(self.artifact_service, context.task_dir,
                                              {'task_id': context.task_id, **diagnostic})
                    except Exception as error:
                        if not original_failure:
                            raise
                        logger.warning('Source reading metadata could not be persisted: kind=%s', type(error).__name__)
                visual = video_kwargs.get('video_evidence')
                if visual is not None:
                    prepared_input = visual.input_receipt()
                    if prepared_input is not None:
                        try:
                            self.artifact_service.write_json(context.task_dir / 'video_model_input.json', {
                                **prepared_input, 'task_id': context.task_id, 'model_name': getattr(llm, 'model', None)})
                        except Exception as error:
                            if not original_failure:
                                raise
                            logger.warning('Video input metadata could not be persisted: kind=%s', type(error).__name__)
            if getattr(context, 'presentation', None) == 'illustrated':
                context.presentation_figures = presentation_state.figures
            if getattr(context, 'presentation', None) in {'comic', 'infographic'}:
                context.presentation_visual = presentation_state.visual_review
        context.step_timings["summarize"] = time.time() - step_start
        update_current(
            input={"title": context.audio_meta.title, "summary_mode": context.summary_mode,
                   "style": context.style, "transcript": content_summary(transcript.full_text)},
            output={"note": content_summary(markdown)},
            metadata={"latency_ms": round(context.step_timings["summarize"] * 1000)},
        )
        return markdown

    @traced("提取关键帧")
    def _enrich_markdown_with_media(self, context: PipelineContext, transcript, markdown: str) -> str:
        if getattr(context, 'presentation', None) is not None:
            from app.services.summary_presentation_artifact import render_presentation
            return render_presentation(self.artifact_service, context, markdown)
        self.artifact_service.update_status(
            context.task_dir, "summarizing", "正在整理正文与媒体引用…", stage="enriching_media")
        if (context.audio_meta.platform == "bilibili" or context.style == "meeting"
                or transcript.metadata.get("source_kind") == "document"):
            # Bilibili intake has already acquired its source audio on-device.
            # Do not fetch a full video or invoke ScreenshotService's fallback.
            return re.sub(r"\[\[Screenshot:\d{1,3}:\d{2}\]\]", "", markdown)
        update_current(input={"duration_seconds": context.audio_meta.duration})
        media_url = ""
        if self.artifact_service.resolve_source_media(context.task_dir) or (context.audio_meta.file_path and os.path.exists(context.audio_meta.file_path)):
            local_audio_file = self.artifact_service.resolve_source_media(context.task_dir) or self.artifact_service.stage_media_file(
                context.task_dir,
                context.audio_meta.file_path,
                target_stem="source_audio",
            )
            media_url = f"/api/task/{context.task_id}/artifacts/media/{local_audio_file.name}"
        local_video_path = None

        if context.source_video_url:
            prepared_video = self.screenshot_service.prepare_local_video(
                video_url=context.source_video_url,
                task_dir=context.task_dir,
                task_id=context.task_id,
            )
            if prepared_video:
                local_video_path, media_url = prepared_video
        else:
            manifest_path = context.task_dir / "source_media.json"
            try:
                manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
            except (OSError, ValueError):
                manifest = {}
            if manifest.get("media_kind") == "video":
                local_video_path = self.artifact_service.resolve_source_media(context.task_dir)
                if local_video_path:
                    media_url = f"/api/task/{context.task_id}/artifacts/media/{local_video_path.name}"
            if not local_video_path:
                update_current(output={"status": "skipped", "reason": "audio_only"})
                return re.sub(r"\[\[Screenshot:\d{1,3}:\d{2}\]\]", "", markdown)

        markdown = self.media_service.enrich_markdown(
            markdown=markdown,
            transcript_segments=transcript.segments,
            video_url=media_url,
            output_language=context.output_language,
        )

        step_start = time.time()
        self.artifact_service.update_status(context.task_dir, "screenshots", "Processing screenshots...")
        markdown = self.screenshot_service.inject_screenshots(
            video_url=context.source_video_url or "",
            markdown=markdown,
            task_dir=context.task_dir,
            task_id=context.task_id,
            media_url=media_url,
            local_video_path=local_video_path,
        )
        context.step_timings["screenshots"] = time.time() - step_start
        update_current(output={"status": "success", "note": content_summary(markdown)},
                       metadata={"latency_ms": round(context.step_timings["screenshots"] * 1000)})
        return markdown

    def _build_result(self, context: PipelineContext, transcript, markdown: str) -> NoteResult:
        context.step_timings["total"] = time.time() - context.task_start_time
        audio_meta = context.audio_meta
        video_duration = getattr(getattr(context, 'video_evidence', None), 'duration', None)
        if (context.style == 'meeting' and type(video_duration) in (int, float)
                and math.isfinite(video_duration) and video_duration > 0):
            # A transcript may end before the retained video. Display its actual
            # media duration without changing the source or ASR coverage clock.
            audio_meta = replace(audio_meta, duration=video_duration)
        if context.style == 'meeting':
            snapshot = context.presentation_visual
            review = snapshot.get('review') if isinstance(snapshot, dict) else None
            if (context.presentation in {'comic', 'infographic'} and isinstance(review, dict)
                    and type(review.get('protocol')) is int and review['protocol'] == 7):
                from app.llm.meeting_single_copy_projection7 import project_review7, metadata_title7
                from app.llm.meeting_final_claim_ledger import FinalLedgerError
                core, _ = project_review7(review, presentation=context.presentation)
                if '\n\n'.join(row['markdown'] for row in core['blocks']).strip() != markdown:
                    raise FinalLedgerError('changed_final_body')
                title = metadata_title7(review, presentation=context.presentation, source_title=audio_meta.title)
                audio_meta = replace(audio_meta, title=title)
            else:
                heading = re.search(r'^#\s+([^\n]+)', markdown, re.M)
                if heading:
                    topic = re.sub(r'[*_`]', '', heading.group(1)).strip().strip('#').strip()
                    source_time = re.match(r'^(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2})\s*[|｜]', audio_meta.title or '')
                    if topic:
                        title = f'{source_time.group(1)} | {topic}' if source_time and not topic.startswith(source_time.group(1)) else topic
                        audio_meta = replace(audio_meta, title=title[:180].rstrip())
        return NoteResult(
            markdown=markdown,
            transcript=transcript,
            audio_meta=audio_meta,
            summary_mode=context.summary_mode,
            output_dir=str(context.task_dir),
        )

    def get_status(self, task_id: str) -> dict:
        return self.artifact_service.get_status(task_id)

    def get_result(self, task_id: str) -> Optional[dict]:
        return self.artifact_service.get_result(task_id)
