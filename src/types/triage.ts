export type ViewId = 'voice' | 'card' | 'route' | 'log'
export type Role = 'paramedic' | 'er'
export type Severity = 'critical' | 'urgent' | 'normal'
export type Avpu = 'A' | 'V' | 'P' | 'U'
export type TranscriptSource = 'microphone' | 'simulation' | 'dispatch' | 'manual'
export type EntitySource = TranscriptSource | 'llm'

export interface TranscriptEntry {
  id: string
  at: string
  text: string
  source: TranscriptSource
  streamId?: string
}

export interface ClinicalFlags {
  headTrauma: boolean
  stroke: boolean
  criticalICU: boolean
  unconscious: boolean
  dizziness: boolean
  allergiesMentioned: boolean
}

export interface ExtractedEntities {
  age: number | null
  sex: 'male' | 'female' | null
  mechanism: string | null
  bpSystolic: number | null
  bpDiastolic: number | null
  heartRate: number | null
  spo2: number | null
  glucose: number | null
  avpu: Avpu | null
  allergies: string[]
  noKnownAllergies: boolean
  etaMinutes: number | null
  location: string | null
  flags: ClinicalFlags
  evidence: Record<string, string | undefined>
}

export interface VitalValue<T> {
  value: T | null
  confirmed: boolean
  updatedAt: string | null
  source: EntitySource
}

export interface BloodPressureVital {
  systolic: number | null
  diastolic: number | null
  confirmed: boolean
  updatedAt: string | null
  source: EntitySource
}

export interface AllergyVital {
  values: string[]
  noKnownAllergies: boolean
  confirmed: boolean
  updatedAt: string | null
  source: EntitySource
}

export interface Vitals {
  bloodPressure: BloodPressureVital
  heartRate: VitalValue<number>
  spo2: VitalValue<number>
  bloodGlucose: VitalValue<number>
  consciousness: VitalValue<Avpu>
  allergies: AllergyVital
}

export type VitalKey = keyof Vitals

export interface VitalHistoryEntry {
  id: string
  at: string
  label: string
  value: string
  status: Severity | 'pending'
}

export interface PatientCase {
  caseId: string
  createdAt: string
  age: number | null
  sex: 'male' | 'female' | null
  mechanism: string | null
  location: string | null
  severity: Severity
  status: 'in-transit' | 'handover-ready' | 'transmitted'
  vitals: Vitals
  flags: ClinicalFlags
  etaMinutes: number | null
  destinationId: string
}

export type FacilityStatus = 'ready' | 'limited' | 'diversion'

export interface HospitalFacility {
  id: string
  name: string
  area: string
  distanceKm: number
  etaMinutes: number
  icuBeds: number
  ctScanner: boolean
  traumaTeam: boolean
  neuroTeam: boolean
  status: FacilityStatus
  note: string
}

export type PacketStatus = 'queued' | 'syncing' | 'synced'

export interface SyncPacket {
  id: string
  caseId: string
  createdAt: string
  syncedAt: string | null
  sizeBytes: number
  compressed: boolean
  status: PacketStatus
  summary: string
  payload: Record<string, unknown>
}

export interface ReceiptLogEntry {
  at: string
  text: string
  source: TranscriptSource | 'llm'
}

export interface NurseSignOff {
  name: string
  at: string
  confirmed: boolean
}

export interface MLCReceipt {
  caseHash: string
  caseId: string
  generatedAt: string
  patientSummary: string
  destination: string
  log: ReceiptLogEntry[]
  vitalHistory: VitalHistoryEntry[]
  packets: SyncPacket[]
  nurseSignOff: NurseSignOff | null
  transmittedAt: string | null
}
