/**
 * Long pages and wide tables must print in full. jsdom cannot lay out a page, so this guards the rules;
 * how the paper looks was checked by printing the real screens.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (p: string) => readFileSync(resolve(__dirname, '..', p), 'utf8')
const css = read('index.css').replace(/\/\*[\s\S]*?\*\//g, '')
const PAGE = 'body:not(:has(.slip-sheet, .print-alone))'

/** The declarations of every rule whose selector list holds this selector. */
function rules(selector: string): string {
  const flat = (s: string) => s.replace(/\s+/g, ' ').trim()
  return [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => flat(m[1]).includes(flat(selector))).map((m) => flat(m[2])).join(' ')
}

describe('printing a page', () => {
  it('lets go of the one-screen frame, so later pages are printed', () => {
    for (const part of ['.print-frame', 'main']) {
      const r = rules(`${PAGE} ${part}`)
      expect(r, part).toContain('height: auto !important')
      expect(r, part).toContain('overflow: visible !important')
    }
  })
  it('the app frame carries that name on every fixed-height layer', () => {
    const layers = read('components/layout/AppLayout.tsx').match(/className="[^"]*\bh-screen\b[^"]*"/g) ?? []
    expect(layers).toHaveLength(2)
    for (const l of layers) expect(l).toContain('print-frame')
  })
  it('prints sideways, with table text that fits the width', () => {
    expect(rules(PAGE)).toContain('page: report')
    expect(css).toMatch(/@page report \{[^}]*size: A4 landscape/)
    expect(rules(`${PAGE} main :is(th, td)`)).toContain('white-space: normal !important')
  })
  it('prints totals once, headings on every page, and values that are also buttons', () => {
    expect(rules(`${PAGE} main tfoot`)).toContain('display: table-row-group !important')
    expect(rules(`${PAGE} main th button`)).toContain('display: contents !important')
    for (const [file, value] of [['RateVarianceReport', "{r.lorry_no || 'Open'}"], ['RateVarianceReport', '{firmLabel(g.party_code'], ['SaudaRateReport', '{row.scrapGradeName}']]) {
      const button = (read(`pages/reports/${file}.tsx`).match(/<button[\s\S]*?<\/button>/g) ?? []).find((b) => b.includes(value))
      expect(button, value).toContain('print-keep')
    }
  })
  it('the lists print as tables, not in the phone layout', () => {
    for (const f of ['components/inventory/TransactionTable.tsx', 'components/dispatch/DispatchTable.tsx']) {
      expect(read(f), f).toMatch(/hidden md:block print:block/)
      expect(read(f), f).toMatch(/md:hidden print:hidden/)
    }
  })
  it('slips keep their own paper and the frame that stops them repeating', () => {
    expect(css).toMatch(/@page slip \{ size: A5 portrait; margin: 0; \}/)
    expect(rules('body:has(.slip-sheet) *')).toContain('visibility: hidden !important')
  })
  it('an open detail window prints by itself', () => {
    expect(rules('body:has(.print-alone) *')).toContain('visibility: hidden !important')
    for (const f of ['components/dispatch/DispatchDetailModal.tsx', 'components/inventory/TransactionDetailModal.tsx']) expect(read(f), f).toMatch(/className="[^"]*\bprint-alone\b/)
  })
})
