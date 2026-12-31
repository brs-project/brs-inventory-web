import { NOT_AVAILABLE } from './payables'
import type { Transport } from '@types'

/** The lorry list as CSV cells, heading row first. Freight and trip charges only for roles that may see money. */
export function fleetExport(lorries: Transport[], withCharges: boolean): (string | number)[][] {
  const charges = <T,>(cells: T[]) => (withCharges ? cells : [])
  return [
    [
      'Vehicle Number', 'Transporter Name', 'Transporter Code', 'Driver Name', 'Driver Phone', 'Tare Weight (MT)',
      ...charges(['Freight Rate (INR/MT)', 'Fixed Trip Charge (INR)']),
      'Default Route', 'Material Type', 'Status',
    ],
    ...lorries.map((t) => [
      t.vehicle_number,
      t.transporter_name || t.parties?.name || 'Self / Direct',
      t.parties?.code || '',
      t.driver_name || '',
      t.driver_phone || '',
      t.default_tare_weight_mt ? t.default_tare_weight_mt.toFixed(3) : NOT_AVAILABLE,
      ...charges([t.default_freight_rate_per_mt, t.fixed_trip_charge].map((n) => (n ? n.toFixed(2) : NOT_AVAILABLE))),
      t.default_route || '',
      t.material_type || '',
      t.is_active ? 'Active' : 'Inactive',
    ]),
  ]
}
