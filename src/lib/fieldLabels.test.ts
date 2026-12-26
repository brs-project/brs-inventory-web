import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { FormSection, type FormSectionProps } from '@components/inventory/transaction-form/FormSection'
import { FIELD_LABELS } from './fieldLabels'

const SRC = resolve(__dirname, '..')
const sources = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
  .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f))
  .map((f) => ({ path: relative(SRC, join(SRC, f)).replace(/\\/g, '/'), text: readFileSync(join(SRC, f), 'utf8') }))
/** Files with a static import, re-export, dynamic import or require of the module. */
const importersOf = (module: string) =>
  sources.filter((s) => new RegExp(`(from|import|import\\(|require\\()\\s*['"][^'"]*\\b${module}['"]`).test(s.text)).map((s) => s.path)

describe('shared field labels', () => {
  it('names the two dispatch bill-number columns differently', () => {
    expect(FIELD_LABELS.dispatchBillNo).toBe('Dispatch bill no.')
    expect(FIELD_LABELS.purchaseRef).toBe('Purchase ref.')
  })
  it('keeps Transporter and Challan no. as two labels', () => {
    expect(FIELD_LABELS.transporter).toBe('Transporter')
    expect(FIELD_LABELS.challanNo).toBe('Challan No.')
  })
  it('holds no admin-only wording', () => {
    expect(Object.values(FIELD_LABELS).join('\n')).not.toMatch(/agreed|actual|sauda|recover|billed (above|below)/i)
  })
})

describe('admin-only field labels', () => {
  it('are imported by the Admin field alone, never by a component other roles render or by the shared labels', () => {
    expect(importersOf('adminFieldLabels')).toEqual(['components/inventory/inward/AgreedRateField.tsx'])
  })
  it('the Admin field is used once, behind the Admin gate', () => {
    expect(importersOf('AgreedRateField')).toEqual(['components/inventory/inward/InwardQuickForm.tsx'])
    const form = sources.find((s) => s.path === 'components/inventory/inward/InwardQuickForm.tsx')!.text
    expect(form.match(/<AgreedRateField\b/g)).toHaveLength(1)
    expect(form).toMatch(/\{showAgreedRate && \(\s*<AgreedRateField\b/)
  })
})

describe('FormSection', () => {
  const html = (props: object) => renderToStaticMarkup(createElement(FormSection, { title: 'T', ...props } as FormSectionProps, 'body'))
  it('defaults to the boxed card that Inward edit uses', () => {
    expect(html({})).toBe(html({ variant: 'card' }))
    expect(html({})).toContain('bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden')
    expect(html({})).toContain('<h3')
  })
  it('plain has no box of its own', () => {
    expect(html({ variant: 'plain' })).not.toMatch(/rounded-xl|shadow/)
  })
})
