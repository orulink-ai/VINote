"""Compact document notifications with grounded core highlights."""
from __future__ import annotations

import re

_HEADING_RE = re.compile(r"^\s{0,3}#{1,6}\s+(.*)$")
_BULLET_RE = re.compile(r"^\s*(?:[-*+•]|\d+[.)、])\s+(.*)$")
_IMAGE_RE = re.compile(r"!\[[^\]]*\]\([^)]*\)")
_LINK_RE = re.compile(r"\[([^\]]+)\]\([^)]+\)")
_CODE_FENCE_RE = re.compile(r"^\s*(?:```|~~~)")
_HR_RE = re.compile(r"^\s*(?:[-*_]\s*){3,}$")
_TABLE_SEP_RE = re.compile(r"^\s*\|?[\s:|-]+\|[\s:|-]*$")


def _clean_line(text: str) -> str:
    cleaned = _IMAGE_RE.sub("", text)
    cleaned = _LINK_RE.sub(r"\1", cleaned)
    cleaned = cleaned.replace("**", "").replace("__", "").replace("`", "")
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    return cleaned


def extract_card_highlights(markdown: str | None, *, max_items: int = 3, max_chars: int = 260) -> list[str]:
    """Deterministically extract 2-3 high-signal takeaways from published Markdown."""
    if not isinstance(markdown, str) or not markdown.strip():
        return []
    bullets: list[str] = []
    paragraphs: list[str] = []
    in_code = False
    for raw_line in markdown.splitlines():
        if _CODE_FENCE_RE.match(raw_line):
            in_code = not in_code
            continue
        if in_code:
            continue
        stripped = raw_line.strip()
        if not stripped or _HR_RE.match(stripped) or _TABLE_SEP_RE.match(stripped):
            continue
        if stripped.startswith("|") and stripped.endswith("|"):
            continue
        if _HEADING_RE.match(stripped):
            continue
        bullet_match = _BULLET_RE.match(stripped)
        cleaned = _clean_line(bullet_match.group(1) if bullet_match else stripped)
        if len(cleaned) < 6:
            continue
        if bullet_match:
            bullets.append(cleaned)
        else:
            paragraphs.append(cleaned)

    candidates = bullets + paragraphs
    selected: list[str] = []
    seen: set[str] = set()
    total = 0
    for item in candidates:
        if len(selected) >= max_items:
            break
        short = item[:84].rstrip() + ("…" if len(item) > 84 else "")
        key = short.lower()
        if key in seen:
            continue
        if selected and total + len(short) > max_chars:
            break
        seen.add(key)
        selected.append(short)
        total += len(short)
    return selected


def document_card(title, destination, document_url, markdown=None):
    path = destination.get("path") if isinstance(destination, dict) else None
    names = [name.strip() for name in path if isinstance(name, str) and name.strip()] if isinstance(path, list) else []
    location = " / ".join(names) or "飞书云文档"
    elements: list[dict] = [
        {"tag": "div", "text": {"tag": "plain_text", "content": "已发布至：" + location}},
    ]
    highlights = extract_card_highlights(markdown)
    if highlights:
        summary_md = "**核心要点**\n" + "\n".join(f"• {item}" for item in highlights)
        elements.append({"tag": "div", "text": {"tag": "lark_md", "content": summary_md}})
    elements.extend([
        {"tag": "action", "actions": [{
            "tag": "button", "text": {"tag": "plain_text", "content": "打开文档"},
            "url": document_url, "type": "primary",
        }]},
        {"tag": "note", "elements": [{"tag": "plain_text", "content": "由 VINote 发布"}]},
    ])
    return {
        "config": {"wide_screen_mode": True},
        "header": {"template": "blue", "title": {"tag": "plain_text", "content": title}},
        "elements": elements,
    }
