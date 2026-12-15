import { describe, expect, it } from 'vitest'
import {
  detectMentionedSpeakers,
  extractTranscriptNameSuggestions,
  replaceSpeakerInMarkdown,
} from './speakerRename'

describe('speakerRename helpers', () => {
  it('detects distinct speaker labels in numeric order', () => {
    expect(detectMentionedSpeakers('说话人 10 和 说话人 2 与 说话人1 讨论')).toEqual([
      'speaker_1',
      'speaker_2',
      'speaker_10',
    ])
  })

  it('replaces speaker_1 cleanly without touching speaker_10', () => {
    const md = '- 说话人 1 确认需求\n- 说话人10 补充排期\n- 说话人1负责发布'
    const next = replaceSpeakerInMarkdown(md, 'speaker_1', '张三')
    expect(next).toBe('- 张三 确认需求\n- 说话人10 补充排期\n- 张三负责发布')
  })

  it('extracts self-intro and call-out candidate names while ignoring generic pronouns', () => {
    const text = '大家好我是张三，下面请李四介绍一下进展，请大家看一下文档。'
    expect(extractTranscriptNameSuggestions(text)).toEqual(['张三', '李四'])
  })
})
