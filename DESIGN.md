# VINote Design System (`DESIGN.md`)

> Single source of truth across **VINote Desktop** (`frontend/`) and **VINote Mobile** (`VINote-app/`).
> Synthesized from Anti-AI-Slop engineering discipline (`@Kubai087`), single-surface micro-interactions (`@dev_ya`), atmospheric card anatomy (`@nxtxan`), and borderless tabular KPI / floating dock craft (`@GaoShanZkk` / `@benjitaylor`).

## 1. Visual Tokens
- **Canvas (Light)**: Warm Stone `#F2F0EB` (`hsl(40 16% 94.5%)`) — never cold flat gray.
- **Elevated Surface (Light)**: Pure White `#FFFFFF` with `1px` warm hairline `#E6E2D9` and whisper ambient shadow.
- **Canvas / Surface (Dark)**: Warm Obsidian `#111110` / Elevated `#1B1B19` / Hairline `#2B2A27`.
- **Interactive Grammar**:
  - Hover / Press: Warm Beige `#F3F0EB` (Dark `#262522`)
  - Active Selection: Pale Cobalt `#EAF2FF` + Brand Cobalt `#2563EB`
  - Floating Dock (Mobile): High-contrast Obsidian Glass `rgba(22, 22, 24, 0.92)` + Luminous White active indicator
  - Semantic Status: Emerald `#15803D / #ECFDF3` (done), Cobalt `#1D4ED8 / #EAF2FF` (processing), Rose `#B91C1C / #FEF2F2` (error), Stone `#57534E / #F3F0EB` (pending).

## 2. Concentric Radii & 4px Grid
- Strictly enforce `outerRadius = innerRadius + padding`:
  - Modal / Auth Card: `24px` outer (`8px` pad -> `16px` inner controls)
  - Primary List / Settings Card: `20px` outer (`8px` pad -> `12px` inner rows -> `8px` pills)
  - Floating Dock: `29px` pill (`6px` pad -> `23px` active blob)
- Every gap and padding MUST be a multiple of `4px` (`4, 8, 12, 16, 20, 24`).

## 3. Anti-AI-Slop UX Rules (Hard Constraints)
1. **Single Entry Principle**: NEVER place two buttons with the same primary action on the same screen (e.g., on Mobile home, the floating Record FAB is the ONLY record button; never duplicate a top "录制会议" button on the same screen).
2. **Minimalist Copy**: Strip conversational filler and redundant helper paragraphs. Show crisp titles + `tabular-nums` `key · value` metadata (`时长 · 日期 · 纪要数`).
3. **Single-Surface Continuity**: Use inline accordions (`@dev_ya`) and sliding pill tabs instead of unnecessary subpage jumps or native select boxes.
4. **Card Anatomy (`@nxtxan`)**: Icon badge + title + status pill on top; optional 2-line preview; separated by a hairline divider from a compact single-line metadata footer.
5. **Borderless Tabular KPIs (`@GaoShanZkk`)**: Display counts (`12 场会议 · 3 份待生成`) cleanly without heavy metric boxes.
