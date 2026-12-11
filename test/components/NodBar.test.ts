// The nod bar (story 2.2) in a fake DOM: next change steps through the changes and wraps.
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import NodBar from '~/components/NodBar.vue'
import { nextChange } from '~/utils/changes'

const props = { file: true, changes: true, count: 3, current: -1, busy: false }
const nextBtn = (w: ReturnType<typeof mount>) => w.get('button.next')

describe('NodBar', () => {
  it('steps to the next change and wraps to the first (E02-REQ-07)', async () => {
    const w = mount(NodBar, { props })
    expect(nextBtn(w).text()).toContain('–/3')
    // ✓ and ✗ for one change wait until a change is in view.
    const one = w.findAll('[aria-label="One change"] button')
    expect(one[1]!.attributes('disabled')).toBeDefined()
    const seen: string[] = []
    let current = -1
    for (let i = 0; i < 4; i++) {
      await nextBtn(w).trigger('click')
      current = nextChange(current, 3)
      await w.setProps({ current })
      seen.push(nextBtn(w).text().replace(/\s+/g, ''))
    }
    expect(w.emitted('next')).toHaveLength(4)
    expect(seen).toEqual(['↓1/3', '↓2/3', '↓3/3', '↓1/3'])
    expect(nextBtn(w).attributes('aria-label')).toBe('Next change, 1 of 3')
    expect(w.get('[aria-label="Accept change 1"]').attributes('disabled')).toBeUndefined()
  })

  it('emits the verdicts, and none while a nod is on its way', async () => {
    const w = mount(NodBar, { props: { ...props, current: 1 } })
    await w.get('[aria-label="Accept file"]').trigger('click')
    await w.get('[aria-label="Reject change 2"]').trigger('click')
    expect(w.emitted('file')).toEqual([['accept']])
    expect(w.emitted('change')).toEqual([['reject']])
    await w.setProps({ busy: true })
    for (const b of w.findAll('button')) expect(b.attributes('disabled')).toBeDefined()
  })

  it('offers whole-file nods only for a binary file, and nothing without changes', async () => {
    const w = mount(NodBar, { props: { ...props, changes: false } })
    expect(w.find('button.next').exists()).toBe(false)
    expect(w.findAll('button')).toHaveLength(2)
    expect(nextChange(0, 0)).toBe(-1)
  })
})
