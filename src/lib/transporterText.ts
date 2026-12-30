import type { DispatchEntry } from '@types'
import { NOT_AVAILABLE } from './payables'

export const OWN_VEHICLE = 'Own vehicle'

/** No transporter saved means own vehicle. One that is saved but cannot be named is not. */
export function transporterText(d: Pick<DispatchEntry, 'transporter' | 'transporter_id'>): string {
  return d.transporter || (d.transporter_id ? NOT_AVAILABLE : OWN_VEHICLE)
}
