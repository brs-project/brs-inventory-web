/** Test-only helpers that fill the three forms the way a person would. */
import { screen, waitFor, within } from '@testing-library/react'
import { expect } from 'vitest'
import type { UserEvent } from '@testing-library/user-event'

export const FORBIDDEN_KEYS = ['actual_rate', 'rate_diff', 'rtgs_amount', 'contract_id', 'rate_source'] as const

export async function pickOption(user: UserEvent, triggerText: string, optionName: RegExp) {
  await user.click(screen.getByText(triggerText))
  await user.click(await screen.findByRole('option', { name: optionName }))
}

/** The input under a visible label, wherever the field sits on the form. */
export const inputUnder = (container: HTMLElement, label: string) =>
  (within(container).getByText(label).closest('.space-y-1\\.5') as HTMLElement).querySelector('input') as HTMLInputElement

/** The name of the field that holds an element: its label, or a button's own text. */
export const fieldName = (e: Element) =>
  e.closest('.space-y-1\\.5')?.querySelector('label, span[id]')?.textContent?.trim() || (e.textContent || '').trim()

/** Inward add: lorry, supplier, grade, gross 10.000, tare 6.000 (net 4.000). Bill type stays unset. */
export async function fillInwardBase(user: UserEvent, container: HTMLElement) {
  await user.type(screen.getByPlaceholderText('MH12AB1234'), 'ZZSEED-LORRY-1')
  await pickOption(user, 'Search supplier', /ZZSEED Metals/)
  await pickOption(user, 'Search grade', /ZZSEED-HMS1/)
  await user.type(inputUnder(container, 'Gross weight (MT)'), '10')
  await user.type(inputUnder(container, 'Tare weight (MT)'), '6')
}

export async function openRates(user: UserEvent) {
  const b = screen.queryByText('Add rates (optional)')
  if (b) await user.click(b)
}

/**
 * Saves, then waits until the cursor is back in the first field. The page moves it there on a 50 ms timer;
 * left running, that timer would steal the focus from the next test's form.
 */
export async function saveInward(user: UserEvent) {
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(fieldName(document.activeElement as HTMLElement)).toBe('Date'))
}

/** All text a person could see or hear: markup incl. attributes (aria-label, title, placeholder, value). */
export const pageMarkup = (container: HTMLElement) => container.innerHTML

export const LEAK_WORDS = [/actual rate/i, /agreed/i, /\bpay\b/i, /\brecover\b/i, /billed above/i, /billed below/i]
export const leaks = (html: string, words: RegExp[] = LEAK_WORDS) => words.filter((w) => w.test(html)).map(String)

export { waitFor, within }
