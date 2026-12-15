from app.services.meeting_visual_speaker_alignment import (
    align_speakers_from_multimodal_evidence,
    apply_speaker_rename_to_markdown,
    format_auto_speaker_guidance,
    parse_visual_speaker_cues,
)


def test_parse_visual_speaker_cues_extracts_active_sharer_and_participants():
    text = """
    [00:15] 展示产品架构图。
    - 当前发言高亮：张三
    - 共享屏幕：李四
    - 可见参会人：张三、李四、王五

    [01:20] 讨论上线计划。
    - 当前发言高亮：张三
    """
    cues = parse_visual_speaker_cues(text)
    assert len(cues) == 2
    assert cues[0].timestamp == 15.0
    assert cues[0].active_speakers == ("张三",)
    assert cues[0].screen_sharer == "李四"
    assert cues[0].participants == ("张三", "李四", "王五")
    assert cues[1].timestamp == 80.0
    assert cues[1].active_speakers == ("张三",)


def test_multimodal_alignment_auto_binds_repeated_visual_active_speaker_and_suggests_transcript_cues():
    visual_text = """
    [00:10]
    - 当前发言高亮：张三
    - 可见参会人：张三、李四、王五
    [00:45]
    - 当前发言高亮：张三
    [01:15]
    - 当前发言高亮：李四
    """
    turns = [
        {"speaker_id": "speaker_1", "start": 5.0, "end": 20.0},
        {"speaker_id": "speaker_1", "start": 40.0, "end": 55.0},
        {"speaker_id": "speaker_2", "start": 70.0, "end": 90.0},
        {"speaker_id": "speaker_3", "start": 95.0, "end": 115.0},
    ]
    segments = [
        {"speaker_id": "speaker_2", "start": 71.0, "end": 78.0, "text": "下面请王五介绍一下测试进度。"},
        {"speaker_id": "speaker_3", "start": 96.0, "end": 105.0, "text": "好的，我这边测试已经完成。"},
    ]
    rows = align_speakers_from_multimodal_evidence(turns=turns, segments=segments, visual_text=visual_text)
    by_id = {row.speaker_id: row for row in rows}

    assert by_id["speaker_1"].bound_name == "张三"
    assert by_id["speaker_1"].confidence == "high"
    # Single frame overlap for speaker_2 -> medium suggestion, not auto-bound
    assert by_id["speaker_2"].bound_name is None
    assert by_id["speaker_2"].candidates[0].name == "李四"
    assert by_id["speaker_2"].candidates[0].confidence == "medium"
    # Call-out cue suggests 王五 for speaker_3
    assert by_id["speaker_3"].bound_name is None
    assert any(c.name == "王五" and "transcript_callout_next_turn" in c.reasons for c in by_id["speaker_3"].candidates)

    guidance = format_auto_speaker_guidance(rows)
    assert "speaker_1 (说话人1) -> 张三" in guidance
    assert "李四" not in guidance


def test_conflicting_visual_claims_downgrade_both_speakers():
    visual_text = """
    [00:10]
    - 当前发言高亮：张三
    [00:30]
    - 当前发言高亮：张三
    [01:10]
    - 当前发言高亮：张三
    [01:30]
    - 当前发言高亮：张三
    """
    turns = [
        {"speaker_id": "speaker_1", "start": 5.0, "end": 35.0},
        {"speaker_id": "speaker_2", "start": 65.0, "end": 95.0},
    ]
    rows = align_speakers_from_multimodal_evidence(turns=turns, visual_text=visual_text)
    assert all(row.bound_name is None for row in rows)


def test_apply_speaker_rename_to_markdown_respects_digit_boundaries():
    md = "- 说话人 1 提出新方案。\n- 说话人10补充了成本数据。\n- 说话人1确认下周评审。"
    updated = apply_speaker_rename_to_markdown(md, "speaker_1", "张三")
    assert "- 张三 提出新方案。" in updated or "- 张三提出新方案。" in updated
    assert "说话人10补充了成本数据" in updated
    assert "张三确认下周评审" in updated
