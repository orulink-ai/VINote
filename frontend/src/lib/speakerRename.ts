const SPEAKER_LABEL_RE = /说话人\s*(\d+)(?!\d)/g
const NON_NAME_WORDS = new Set([
  '我们', '大家', '各位', '这个', '那个', '一下', '这边', '那边', '你们', '他们',
  '自己', '同事', '同学', '老师', '老板', '产品', '研发', '测试', '设计',
])

export function detectMentionedSpeakers(markdown: string): string[] {
  if (!markdown) return []
  const ids = new Set<string>()
  let match: RegExpExecArray | null
  SPEAKER_LABEL_RE.lastIndex = 0
  while ((match = SPEAKER_LABEL_RE.exec(markdown)) !== null) {
    ids.add(`speaker_${match[1]}`)
  }
  return [...ids].sort((a, b) => Number(a.split('_').pop()) - Number(b.split('_').pop()))
}

export function replaceSpeakerInMarkdown(
  markdown: string,
  speakerId: string,
  newName: string,
  previousName?: string,
): string {
  const cleanNew = newName.trim()
  if (!markdown || !cleanNew) return markdown
  let updated = markdown
  const match = speakerId.match(/^speaker_(\d+)$/)
  if (match) {
    const num = match[1]
    updated = updated.replace(new RegExp(`说话人\\s*${num}(?!\\d)`, 'g'), cleanNew)
  }
  const cleanPrev = previousName?.trim()
  if (cleanPrev && cleanPrev !== cleanNew && !/^speaker_\d+$/.test(cleanPrev)) {
    updated = updated.split(cleanPrev).join(cleanNew)
  }
  return updated
}

export function extractTranscriptNameSuggestions(text?: string): string[] {
  if (!text) return []
  const found: string[] = []
  const patterns = [
    /(?:大家好[，,\s]*)?(?:我是|我叫|我这边是)\s*([\u4e00-\u9fa5]{2,4}|[A-Za-z][A-Za-z0-9_.-]{1,18})/g,
    /(?:请|让|有请|接下来由|下面请)\s*([\u4e00-\u9fa5]{2,4}|[A-Za-z][A-Za-z0-9_.-]{1,18})\s*(?:讲|说|介绍|分享|补充|同步|汇报)/g,
  ]
  for (const pattern of patterns) {
    let m: RegExpExecArray | null
    while ((m = pattern.exec(text)) !== null) {
      const candidate = (m[1] || '').trim()
      if (candidate.length >= 2 && !NON_NAME_WORDS.has(candidate) && !found.includes(candidate)) {
        found.push(candidate)
        if (found.length >= 8) return found
      }
    }
  }
  return found
}
