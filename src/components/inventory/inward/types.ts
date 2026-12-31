export type YardLot = 'Main Yard' | 'Bay 1' | 'Bay 2' | 'Sponge Bay' | 'Open Lot'

export type BillType = 'NC' | 'C'

export type BillTo = 'Ship to' | 'Godown'

export type DeductionUnit = 'kg' | 'MT'

export interface KnownVehicle {
  lorryNumber: string
  transporterName?: string
  transporterId?: string
  registeredTareMt?: number
  driverName?: string
  driverPhone?: string
}

export interface InwardFormData {
  // Step 1: Consignment
  transactionDate: string // YYYY-MM-DD (IST)
  partyId: string
  lorryNumber: string
  transporterName: string

  // Step 2: Material & Yard
  qualityGradeId: string
  targetYardLot: YardLot
  /** null = not set. Never defaulted. */
  billType: BillType | null
  billTo: BillTo
  /** Bill rate in the screen unit (Admin and Manager only). */
  billRate: number | ''
  /** Consignee / address when billTo is 'Ship to'. */
  shipToAddress: string

  // Step 3: Weighbridge Scale
  grossWeightMt: number | ''
  tareWeightMt: number | ''
  deductionValue: number | ''
  deductionUnit: DeductionUnit

  // Cross-docking optional fields
  isCrossDock: boolean
  outwardLorryNumber: string
  outwardPartyId: string
  outwardChallanNo: string
  outwardTargetWeightMt?: number | ''

  remarks?: string
}

export interface SavedWeighbridgeRecord {
  transactionId: string
  /** null on a slip reprinted from an entry that has none. */
  slipNumber: string | null
  transactionDate: string
  /** null = not kept with the entry, as are gross, tare and deduction below. */
  inwardTime: string | null
  partyName: string
  partyCode?: string
  partyCity?: string
  qualityName: string
  qualityCode?: string
  targetYardLot: string
  lorryNumber: string
  transporterName?: string
  saudaRatePerMt?: number
  /** Missing on slips reprinted from older records. */
  billType?: BillType | null
  billTo?: BillTo
  shipToAddress?: string
  grossWeightMt: number | null
  tareWeightMt: number | null
  deductionMt: number | null
  netWeightMt: number
  netWeightKg: number
  /** The slip then says CANCELLED. */
  cancelled?: boolean
  isCrossDock?: boolean
  outwardLorryNumber?: string
  outwardPartyName?: string
}

