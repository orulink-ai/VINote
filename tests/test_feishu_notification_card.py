from app.services.feishu_notification_card import document_card


def test_document_notification_keeps_title_and_location_without_raw_body():
    card = document_card("会议纪要 · 产品评审", {"path": ["项目资料", "评审"]}, "https://example.feishu.cn/docx/test")
    assert card["header"]["title"] == {"tag": "plain_text", "content": "会议纪要 · 产品评审"}
    assert card["elements"][0]["text"]["content"] == "已发布至：项目资料 / 评审"
    button = card["elements"][1]["actions"][0]
    assert button["text"]["content"] == "打开文档"
    assert button["url"] == "https://example.feishu.cn/docx/test"
    assert "版本" not in str(card)


def test_legacy_destination_does_not_expose_technical_identifiers():
    card = document_card("笔记", {"kind": "folder", "folder_token": "private-token", "path": None}, "https://example.feishu.cn/docx/test")
    assert card["elements"][0]["text"]["content"] == "已发布至：飞书云文档"
    assert "private-token" not in str(card)


def test_document_notification_includes_grounded_highlights_when_markdown_supplied():
    md = "# Q4 产品评审\n\n## 核心结论\n- 确认桌面端与手机端主导航统一精简为会议与笔记。\n- 飞书通知卡片增加 3 条核心要点摘要，方便群内速览。\n- 本周五前完成全量回归测试并发布。"
    card = document_card("Q4 产品评审", {"path": ["软件研发", "会议纪要"]}, "https://example.feishu.cn/docx/test", markdown=md)
    assert card["elements"][0]["text"]["content"] == "已发布至：软件研发 / 会议纪要"
    assert card["elements"][1]["text"]["tag"] == "lark_md"
    assert "核心要点" in card["elements"][1]["text"]["content"]
    assert "主导航统一精简" in card["elements"][1]["text"]["content"]
    assert card["elements"][2]["actions"][0]["text"]["content"] == "打开文档"
