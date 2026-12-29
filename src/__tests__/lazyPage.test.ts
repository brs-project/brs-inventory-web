// @vitest-environment jsdom
/** Each release renames the page files and removes the old ones, so a tab opened before a release asks for a file that is gone. */
import { createElement, lazy, Suspense } from 'react'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ErrorBoundary } from '@components/common/ErrorBoundary'
import { loadPage } from '@lib/lazyPage'

const gone = () => Promise.reject(new TypeError('Failed to fetch dynamically imported module'))
const online = (v: boolean) => vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(v)
const settled = async (p: Promise<unknown>) => Promise.race([p.then(() => 'loaded', () => 'failed'), new Promise((r) => setTimeout(() => r('waiting'), 20))])

beforeEach(() => { sessionStorage.clear(); online(true) })
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers() })

describe('loading a page file', () => {
  it('a page that loads does not reload anything', async () => {
    const reload = vi.fn()
    expect(await loadPage(async () => 'page', reload)).toBe('page')
    expect(reload).not.toHaveBeenCalled()
  })
  it('a missing file reloads the app once, and shows no error meanwhile', async () => {
    const reload = vi.fn()
    expect(await settled(loadPage(gone, reload))).toBe('waiting')
    expect(reload).toHaveBeenCalledTimes(1)
  })
  it('if it is still missing after the reload, it stops and reports the error', async () => {
    const reload = vi.fn()
    void loadPage(gone, reload)
    await settled(Promise.resolve())
    expect(await settled(loadPage(gone, reload))).toBe('failed')
    expect(reload).toHaveBeenCalledTimes(1)
  })
  it('a later release can reload again', async () => {
    const reload = vi.fn()
    void loadPage(gone, reload)
    await settled(Promise.resolve())
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 61_000)
    void loadPage(gone, reload)
    await settled(Promise.resolve())
    expect(reload).toHaveBeenCalledTimes(2)
  })
  it('with no connection it does not reload, because that would lose the app', async () => {
    online(false)
    const reload = vi.fn()
    expect(await settled(loadPage(gone, reload))).toBe('failed')
    expect(reload).not.toHaveBeenCalled()
  })
  it('if the browser blocks storage it reports the error instead of reloading for ever', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked') })
    const reload = vi.fn()
    expect(await settled(loadPage(gone, reload))).toBe('failed')
    expect(reload).not.toHaveBeenCalled()
  })
})

describe('the error screen', () => {
  it('"Go to dashboard" stays inside the app', async () => {
    online(false)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const Page = lazy(() => loadPage(gone))
    render(createElement(ErrorBoundary, null, createElement(Suspense, { fallback: 'Loading' }, createElement(Page))))
    const link = await screen.findByRole('link', { name: 'Go to dashboard' })
    expect(link.getAttribute('href')).toBe(`${import.meta.env.BASE_URL}dashboard`)
  })
})

it('every page in App.tsx uses it', async () => {
  const { readFileSync } = await import('node:fs')
  const app = readFileSync('src/App.tsx', 'utf8')
  expect(app).not.toMatch(/\blazy\(/)
  expect(app.match(/lazyPage\(\(\) => import\(/g)?.length).toBeGreaterThan(15)
})
