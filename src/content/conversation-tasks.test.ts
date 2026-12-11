import { describe, expect, it } from 'vitest'
import { fileURLToPath } from 'node:url'
import { loadContentFile } from './validate'

const bundle = loadContentFile(fileURLToPath(new URL('../../content/bundle.json', import.meta.url)))

// Each turn of a conversation tells the learner, in English, their situation and what to say,
// under the partner's German line, so they know what to reply.
describe('conversation tasks', () => {
  it('every conversation turn has an English task', () => {
    const missing = bundle.conversations.filter((n) => !n.task?.trim()).map((n) => n.id)
    expect(missing).toEqual([])
  })

  it('tasks are short instructions in English, not the answer in German', () => {
    for (const node of bundle.conversations) {
      const task = node.task!
      expect(task.length, node.id).toBeLessThanOrEqual(140)
      for (const answer of node.modelAnswers) expect(task, node.id).not.toContain(answer)
    }
  })
})
