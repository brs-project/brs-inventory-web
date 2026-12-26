// @vitest-environment jsdom
/** Enter on the shared list: with enterSkips it never picks what the user did not choose; without it nothing changes. */
import { createElement, useState } from 'react'
import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { SearchableSelect } from '@components/inventory/SearchableSelect'

afterEach(() => cleanup())

function setup(enterSkips?: boolean, start = '') {
  const onChange = vi.fn()
  const onCommit = vi.fn()
  const onFormKey = vi.fn()
  function Host() {
    const [value, setValue] = useState(start)
    return createElement('div', { onKeyDown: (e: React.KeyboardEvent) => e.key === 'Enter' && onFormKey() },
      createElement(SearchableSelect, {
        id: 'list', placeholder: 'Pick', searchPlaceholder: 'Search', value, onCommit, enterSkips,
        options: [{ value: 'a', label: 'Alpha' }, { value: 'b', label: 'Beta' }, { value: 'c', label: 'Gamma' }],
        onChange: (v: string) => { onChange(v); setValue(v) },
      }))
  }
  render(createElement(Host))
  const trigger = document.querySelector('#list') as HTMLButtonElement
  trigger.focus()
  const opened = () => trigger.getAttribute('aria-expanded') === 'true'
  const searchReady = () => waitFor(() => expect(document.activeElement).toBe(screen.getByPlaceholderText('Search')))
  return { user: userEvent.setup(), onChange, onCommit, onFormKey, opened, searchReady }
}

describe('SearchableSelect with enterSkips', () => {
  it.each(['', 'b'])('Enter on the closed list moves on and leaves the value alone (value "%s")', async (start) => {
    const t = setup(true, start)
    await t.user.keyboard('{Enter}')
    expect(t.opened()).toBe(false)
    expect(t.onChange).not.toHaveBeenCalled()
    expect(t.onCommit).toHaveBeenCalledTimes(1)
  })
  it.each(['{ArrowDown}', ' '])('%s opens the list; Enter with nothing highlighted closes it, picks nothing and moves on', async (key) => {
    const t = setup(true)
    await t.user.keyboard(key)
    await t.searchReady()
    await t.user.keyboard('{Enter}')
    expect(t.opened()).toBe(false)
    expect(t.onChange).not.toHaveBeenCalled()
    expect(t.onCommit).toHaveBeenCalledTimes(1)
  })
  it('Enter picks the option highlighted with the arrow keys', async () => {
    const t = setup(true)
    await t.user.keyboard('{ArrowDown}')
    await t.searchReady()
    await t.user.keyboard('{ArrowDown}{ArrowDown}{Enter}')
    expect(t.onChange.mock.calls).toEqual([['b']])
    expect(t.onCommit).toHaveBeenCalledTimes(1)
  })
  it('the up arrow starts from the last option', async () => {
    const t = setup(true)
    await t.user.keyboard('{ArrowDown}')
    await t.searchReady()
    await t.user.keyboard('{ArrowUp}{Enter}')
    expect(t.onChange.mock.calls).toEqual([['c']])
  })
  it('Enter picks the first match of a search', async () => {
    const t = setup(true)
    await t.user.keyboard('{ArrowDown}')
    await t.searchReady()
    await t.user.keyboard('gam{Enter}')
    expect(t.onChange.mock.calls).toEqual([['c']])
  })
  it('a search that was erased again picks nothing', async () => {
    const t = setup(true)
    await t.user.keyboard('{ArrowDown}')
    await t.searchReady()
    await t.user.keyboard('g{Backspace}{Enter}')
    expect(t.onChange).not.toHaveBeenCalled()
  })
  it('a search with no match keeps the user in the list', async () => {
    const t = setup(true)
    await t.user.keyboard('{ArrowDown}')
    await t.searchReady()
    await t.user.keyboard('zzz{Enter}')
    expect(t.opened()).toBe(true)
    expect(t.onChange).not.toHaveBeenCalled()
    expect(t.onCommit).not.toHaveBeenCalled()
    expect(t.onFormKey).not.toHaveBeenCalled() // the form must not move on either
  })
  it('a list that opens under a resting mouse highlights nothing; moving the mouse does', async () => {
    const t = setup(true)
    await t.user.keyboard('{ArrowDown}')
    await t.searchReady()
    const beta = screen.getByRole('option', { name: 'Beta' })
    fireEvent.mouseEnter(beta)
    await t.user.keyboard('{Enter}')
    expect(t.onChange).not.toHaveBeenCalled()
    await t.user.click(document.querySelector('#list') as HTMLElement)
    await t.searchReady()
    fireEvent.mouseMove(screen.getByRole('option', { name: 'Beta' }))
    await t.user.keyboard('{Enter}')
    expect(t.onChange.mock.calls).toEqual([['b']])
  })
  it('a click still picks', async () => {
    const t = setup(true)
    await t.user.click(document.querySelector('#list') as HTMLElement)
    await t.user.click(screen.getByRole('option', { name: 'Beta' }))
    expect(t.onChange.mock.calls).toEqual([['b']])
  })
})

describe('SearchableSelect without enterSkips (every other screen) works as before', () => {
  it('Enter opens the closed list, and Enter again picks the first option', async () => {
    const t = setup()
    await t.user.keyboard('{Enter}')
    expect(t.opened()).toBe(true)
    expect(t.onCommit).not.toHaveBeenCalled()
    await t.searchReady()
    await t.user.keyboard('{Enter}')
    expect(t.onChange.mock.calls).toEqual([['a']])
  })
  it('the mouse entering an option highlights it', async () => {
    const t = setup()
    await t.user.keyboard('{Enter}')
    await t.searchReady()
    fireEvent.mouseEnter(screen.getByRole('option', { name: 'Beta' }))
    await t.user.keyboard('{Enter}')
    expect(t.onChange.mock.calls).toEqual([['b']])
  })
  it('only the Inward add Transporter list opts in', () => {
    const root = resolve(__dirname, '../..')
    const uses = readdirSync(root, { recursive: true, encoding: 'utf8' })
      .filter((f) => f.endsWith('.tsx') && !f.endsWith('SearchableSelect.tsx'))
      .flatMap((f) => (readFileSync(join(root, f), 'utf8').match(/<SearchableSelect\b[^]*?\/>/g) ?? []).filter((x) => /\benterSkips\b/.test(x)))
    expect(uses).toHaveLength(1)
    expect(uses[0]).toContain('id="inward-transporter"')
  })
})
