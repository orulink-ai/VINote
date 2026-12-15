"""Orthogonal content depth and presentation; no inference or model selection."""
from contextlib import contextmanager
from contextvars import ContextVar
from typing import Literal
from dataclasses import dataclass, field

ContentDepth = Literal['brief', 'concise', 'detailed', 'actions']
Presentation = Literal['text', 'illustrated', 'html', 'comic', 'infographic']
_depth = ContextVar('meeting_content_depth', default=None)
_state = ContextVar('meeting_presentation_state', default=None)
_direct_markdown = ContextVar('meeting_direct_markdown', default=False)


def direct_markdown_active():
    return _direct_markdown.get()


@contextmanager
def direct_markdown_scope():
    token = _direct_markdown.set(True)
    try:
        yield
    finally:
        _direct_markdown.reset(token)


@dataclass
class PresentationState:
    depth: str | None
    presentation: str | None
    figures: list = field(default_factory=list)
    raw_review: str | None = None
    review_attempts_started: int = 0
    review_attempts_completed: int = 0
    empty_review_responses: int = 0
    review_attempt_details: list = field(default_factory=list)
    active_review_attempt: dict | None = None
    visual_review: dict | None = None


def presentation_state():
    return _state.get()


@contextmanager
def presentation_scope(depth: ContentDepth | None, presentation=None):
    token = _depth.set(depth)
    state = PresentationState(depth, presentation)
    state_token = _state.set(state)
    try:
        yield state
    finally:
        _state.reset(state_token)
        _depth.reset(token)


def depth_instructions(depth=None):
    depth = depth or _depth.get()
    instructions = {
        'brief': 'Content depth: brief. Aim for about 30–45 seconds of reading: lead with a 1-sentence executive takeaway, then prioritize only confirmed decisions, explicit action items (owner + action + deadline), and critical blockers/constraints. Omit secondary comparisons, peripheral wording, examples and repetition rather than itemizing everything. This is a reading goal, not a fixed section count or a hard truncation. Brevity may select facts but must never change their relationships, status, uncertainty, owners or deadlines.',
        'concise': 'Content depth: concise. Cover the substantive topics, outcomes, rationale, key disagreements and explicit follow-ups compactly by topic rather than chronological transcript order. Remove repetition and secondary examples while preserving material conditions and disagreements.',
        'detailed': 'Content depth: detailed. Preserve substantive source-supported explanations, examples, option comparisons, exact figures/parameters, constraints, disagreements and changes of plan without repeating facts.',
        'actions': 'Content depth: actions. Focus strictly on actionable follow-ups, confirmed decisions that unlock execution, explicit owners, deadlines, prerequisites, and open questions blocking next steps. Omit general background discussion unless needed as a condition for an action; if no explicit action items were raised, state that plainly rather than inventing tasks.',
    }
    return instructions.get(depth, '') + ('\nFormat the reader-facing minutes as structured Markdown: one # meeting title, ## headings for substantive topics, and ### subheadings only where useful. Begin with a short overview, then organize discussion by actual topic rather than transcript order. Use short paragraphs and bullet lists with blank lines between sections. Bold key conclusions sparingly. Include decisions, open questions and action items only when supported by the source; preserve explicit owners and deadlines, never invent them. Do not create empty sections or repeat facts. The report field contains Markdown facts only; do not generate HTML, images, image URLs or screenshot placeholders.' if depth else '')


def final_depth_selection(depth):
    """Resolve publication selection separately from complete source checking."""
    choices = {
        'brief': ('Select a short introduction to the meeting purpose, main substantive results or arrangements, '
                  'and constraints necessary to understand them. Secondary specifications, comparisons, examples '
                  'and supporting detail may remain out of the report even when valid and material. '
                  'Do not turn an introduction into a topic-by-topic source inventory.'),
        'concise': ('Select a compact account of the substantive topics, their important outcomes or open choices, '
                    'rationale and actionable follow-ups. Secondary valid details may remain out of the report; '
                    'keep a necessary condition or disagreement with every selected proposition.'),
        'detailed': ('Include every still-valid material proposition, naturally consolidating duplicates without '
                     'losing distinct relationships or qualifiers. Do not use omitted_for_depth for material=true.'),
        'actions': ('Select only explicit action items, execution-enabling decisions, owners, deadlines, '
                    'prerequisites, and unresolved blockers. Omit background exposition and secondary comparisons '
                    'using omitted_for_depth rather than rejecting valid claims.'),
    }
    if depth not in choices:
        return ''
    return ('\nFINAL REPORT SELECTION PRIORITY. Complete source checking is not complete source publication. '
            'The requested depth controls which valid propositions enter reader-facing blocks; generic '
            'preserve/restore instructions require accuracy of the selected propositions, not publication of '
            'every checked detail at every depth. ' + choices[depth] +
            (' For brief and concise, use omitted_for_depth with a real selection reason for a valid unselected '
             'claim, including material=true; keep its frozen id, field and material unchanged. Do not falsely '
             'reject or reclassify it to shorten the report.' if depth != 'detailed' else '') +
            ' The complete claim ledger may be longer than the report. Keep its accounting outside the '
            'reader-facing blocks. No truncation, forced thematic templates or extra model call.')


def presentation_availability(*, has_visuals):
    return {
        'text': {'available': True},
        'html': {'available': True},
        'illustrated': {'available': bool(has_visuals), 'reason': None if has_visuals else '缺少已核验的原视频截图，无法生成图文。'},
        'comic': {'available': bool(has_visuals), 'reason': None if has_visuals else '缺少已核验的原视频截图，画面分镜不可用。'},
        'infographic': {'available': True},
    }
