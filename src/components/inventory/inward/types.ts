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
  supplierChallanNo: string

  // Step 2: Material & Yard
  qualityGradeId: string
  targetYardLot: YardLot
  saudaRatePerMt?: number | ''
  basicRatePerKg?: number | ''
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

  // Slip & meta
  slipNumber: string
  remarks?: string
}

export interface SavedWeighbridgeRecord {
  transactionId: string
  slipNumber: string
  transactionDate: string
  inwardTime: string
  partyName: string
  partyCode?: string
  partyCity?: string
  qualityName: string
  qualityCode?: string
  targetYardLot: YardLot
  lorryNumber: string
  transporterName?: string
  supplierChallanNo?: string
  saudaRatePerMt?: number
  basicRatePerKg?: number
  /** Missing on slips reprinted from older records. */
  billType?: BillType | null
  billTo?: BillTo
  shipToAddress?: string
  grossWeightMt: number
  tareWeightMt: number
  deductionMt: number
  netWeightMt: number
  netWeightKg: number
  isCrossDock?: boolean
  outwardLorryNumber?: string
  outwardPartyName?: string
}

