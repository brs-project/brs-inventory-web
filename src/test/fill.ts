/** Test-only helpers that fill the three forms the way a person would. */
import { screen, waitFor, within } from '@testing-library/react'
import type { UserEvent } from '@testing-library/user-event'

export const FORBIDDEN_KEYS = ['actual_rate', 'rate_diff', 'rtgs_amount', 'contract_id', 'rate_source'] as const

export async function pickOption(user: UserEvent, triggerText: string, optionName: RegExp) {
  await user.click(screen.getByText(triggerText))
  await user.click(await screen.findByRole('option', { name: optionName }))
}

const seq = (container: HTMLElement, n: number) => container.querySelector<HTMLInputElement>(`[data-seq="${n}"]`) as HTMLInputElement

/** Inward add: lorry, supplier, grade, gross 10.000, tare 6.000 (net 4.000). Bill type stays unset. */
export async function fillInwardBase(user: UserEvent, container: HTMLElement) {
  await user.type(screen.getByPlaceholderText('MH12AB1234'), 'ZZSEED-LORRY-1')
  await pickOption(user, 'Search supplier', /ZZSEED Metals/)
  await pickOption(user, 'Search grade', /ZZSEED-HMS1/)
  await user.type(seq(container, 4), '10')
  await user.type(seq(container, 5), '6')
}

export async function openRates(user: UserEvent) {
  const b = screen.queryByText('Add rates (optional)')
  if (b) await user.click(b)
}

export async function saveInward(user: UserEvent) {
  await user.click(screen.getByRole('button', { name: 'Save' }))
}

/** All text a person could see or hear: markup incl. attributes (aria-label, title, placeholder, value). */
export const pageMarkup = (container: HTMLElement) => container.innerHTML

export const LEAK_WORDS = [/actual rate/i, /agreed/i, /\bpay\b/i, /\brecover\b/i, /billed above/i, /billed below/i]
export const leaks = (html: string, words: RegExp[] = LEAK_WORDS) => words.filter((w) => w.test(html)).map(String)

export { waitFor, within }
