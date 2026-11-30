import type {
  Avpu,
  EntitySource,
  ExtractedEntities,
  Severity,
  VitalKey,
  Vitals,
} from '../types/triage'

export type VitalStatus = Severity | 'pending'

export const VITAL_LABELS: Record<VitalKey, string> = {
  bloodPressure: 'BLOOD PRESSURE',
  heartRate: 'HEART RATE',
  spo2: 'SPO2',
  bloodGlucose: 'BLOOD GLUCOSE',
  consciousness: 'CONSCIOUSNESS (AVPU)',
  allergies: 'ALLERGIES',
}

const AVPU_LABELS: Record<Avpu, string> = {
  A: 'A · ALERT',
  V: 'V · VOICE',
  P: 'P · PAIN',
  U: 'U · UNRESPONSIVE',
}

export function vitalValue(key: VitalKey, vitals: Vitals): string {
  switch (key) {
    case 'bloodPressure': {
      const { systolic, diastolic } = vitals.bloodPressure
      return systolic !== null && diastolic !== null ? `${systolic}/${diastolic}` : '--/--'
    }
    case 'heartRate':
      return vitals.heartRate.value !== null ? String(vitals.heartRate.value) : '--'
    case 'spo2':
      return vitals.spo2.value !== null ? String(vitals.spo2.value) : '--'
    case 'bloodGlucose':
      return vitals.bloodGlucose.value !== null ? String(vitals.bloodGlucose.value) : '--'
    case 'consciousness':
      return vitals.consciousness.value !== null ? AVPU_LABELS[vitals.consciousness.value] : '--'
    case 'allergies':
      if (vitals.allergies.values.length > 0) return vitals.allergies.values.join(', ').toUpperCase()
      if (vitals.allergies.noKnownAllergies) return 'NONE KNOWN'
      return '--'
  }
}

export function vitalUnit(key: VitalKey): string {
  switch (key) {
    case 'bloodPressure':
      return 'MMHG'
    case 'heartRate':
      return 'BPM'
    case 'spo2':
      return '%'
    case 'bloodGlucose':
      return 'MG/DL'
    case 'consciousness':
    case 'allergies':
      return ''
  }
}

function isAbnormal(key: VitalKey, vitals: Vitals): boolean {
  switch (key) {
    case 'bloodPressure': {
      const { systolic, diastolic } = vitals.bloodPressure
      if (systolic === null || diastolic === null) return false
      return systolic <= 90 || systolic > 180 || diastolic <= 60 || diastolic > 110
    }
    case 'heartRate':
      return vitals.heartRate.value !== null && (vitals.heartRate.value < 50 || vitals.heartRate.value > 120)
    case 'spo2':
      return vitals.spo2.value !== null && vitals.spo2.value < 94
    case 'bloodGlucose':
      return vitals.bloodGlucose.value !== null && (vitals.bloodGlucose.value < 70 || vitals.bloodGlucose.value > 200)
    case 'consciousness':
      return vitals.consciousness.value !== null && vitals.consciousness.value !== 'A'
    case 'allergies':
      return vitals.allergies.values.length > 0
  }
}

function isPresent(key: VitalKey, vitals: Vitals): boolean {
  switch (key) {
    case 'bloodPressure':
      return vitals.bloodPressure.systolic !== null && vitals.bloodPressure.diastolic !== null
    case 'heartRate':
      return vitals.heartRate.value !== null
    case 'spo2':
      return vitals.spo2.value !== null
    case 'bloodGlucose':
      return vitals.bloodGlucose.value !== null
    case 'consciousness':
      return vitals.consciousness.value !== null
    case 'allergies':
      return vitals.allergies.values.length > 0 || vitals.allergies.noKnownAllergies
  }
}

export function vitalConfirmed(key: VitalKey, vitals: Vitals): boolean {
  switch (key) {
    case 'bloodPressure':
      return vitals.bloodPressure.confirmed
    case 'heartRate':
      return vitals.heartRate.confirmed
    case 'spo2':
      return vitals.spo2.confirmed
    case 'bloodGlucose':
      return vitals.bloodGlucose.confirmed
    case 'consciousness':
      return vitals.consciousness.confirmed
    case 'allergies':
      return vitals.allergies.confirmed
  }
}

export function classifyVital(key: VitalKey, vitals: Vitals): VitalStatus {
  if (!isPresent(key, vitals)) return 'pending'
  if (isAbnormal(key, vitals)) return 'critical'
  if (!vitalConfirmed(key, vitals)) return 'pending'
  return 'normal'
}

export function deriveSeverity(vitals: Vitals, flags: ExtractedEntities['flags']): Severity {
  if (
    flags.headTrauma ||
    flags.stroke ||
    vitals.consciousness.value === 'U' ||
    vitals.consciousness.value === 'P' ||
    (vitals.bloodPressure.systolic !== null && vitals.bloodPressure.systolic <= 90) ||
    (vitals.spo2.value !== null && vitals.spo2.value < 94) ||
    (vitals.bloodGlucose.value !== null && vitals.bloodGlucose.value < 70)
  ) {
    return 'critical'
  }

  if (
    (vitals.heartRate.value !== null && vitals.heartRate.value > 120) ||
    (vitals.bloodPressure.systolic !== null && vitals.bloodPressure.systolic > 180) ||
    (vitals.bloodGlucose.value !== null && vitals.bloodGlucose.value > 200) ||
    flags.criticalICU
  ) {
    return 'urgent'
  }

  return 'normal'
}

export function mergeVitals(
  previous: Vitals,
  next: ExtractedEntities,
  source: EntitySource,
  at: string,
): Vitals {
  const result: Vitals = { ...previous }
  const bpChanged =
    (next.bpSystolic !== null && previous.bloodPressure.systolic !== next.bpSystolic) ||
    (next.bpDiastolic !== null && previous.bloodPressure.diastolic !== next.bpDiastolic)
  if (bpChanged) {
    result.bloodPressure = {
      systolic: next.bpSystolic ?? previous.bloodPressure.systolic,
      diastolic: next.bpDiastolic ?? previous.bloodPressure.diastolic,
      confirmed: false,
      updatedAt: at,
      source,
    }
  }

  const simpleUpdates: Array<{
    key: 'heartRate' | 'spo2' | 'bloodGlucose' | 'consciousness'
    value: number | Avpu | null
  }> = [
    { key: 'heartRate', value: next.heartRate },
    { key: 'spo2', value: next.spo2 },
    { key: 'bloodGlucose', value: next.glucose },
    { key: 'consciousness', value: next.avpu },
  ]

  simpleUpdates.forEach(({ key, value }) => {
    if (value !== null && previous[key].value !== value) {
      ;(result as unknown as Record<string, unknown>)[key] = {
        value,
        confirmed: false,
        updatedAt: at,
        source,
      }
    }
  })

  const nextAllergies = next.noKnownAllergies
    ? []
    : next.allergies
  const allergyChanged =
    (next.noKnownAllergies && !previous.allergies.noKnownAllergies) ||
    (nextAllergies.length > 0 && nextAllergies.join('|') !== previous.allergies.values.join('|'))
  if (allergyChanged) {
    result.allergies = {
      values: nextAllergies,
      noKnownAllergies: next.noKnownAllergies,
      confirmed: false,
      updatedAt: at,
      source,
    }
  }

  return result
}

interface HistoryCandidate {
  key: VitalKey
  value: string
}

export function diffEntities(
  previous: ExtractedEntities,
  next: ExtractedEntities,
): HistoryCandidate[] {
  const candidates: HistoryCandidate[] = []
  const push = (key: VitalKey, value: string | null) => {
    if (value !== null) candidates.push({ key, value })
  }

  if (
    next.bpSystolic !== null &&
    (previous.bpSystolic !== next.bpSystolic || previous.bpDiastolic !== next.bpDiastolic)
  ) {
    push('bloodPressure', `${next.bpSystolic}/${next.bpDiastolic} MMHG`)
  }
  if (next.heartRate !== null && previous.heartRate !== next.heartRate) {
    push('heartRate', `${next.heartRate} BPM`)
  }
  if (next.spo2 !== null && previous.spo2 !== next.spo2) {
    push('spo2', `${next.spo2}%`)
  }
  if (next.glucose !== null && previous.glucose !== next.glucose) {
    push('bloodGlucose', `${next.glucose} MG/DL`)
  }
  if (next.avpu !== null && previous.avpu !== next.avpu) {
    push('consciousness', AVPU_LABELS[next.avpu])
  }
  const nextAllergies = next.noKnownAllergies ? [] : next.allergies
  if (
    (next.noKnownAllergies && !previous.noKnownAllergies) ||
    (nextAllergies.length > 0 && nextAllergies.join('|') !== previous.allergies.join('|'))
  ) {
    push('allergies', next.noKnownAllergies ? 'NONE KNOWN' : nextAllergies.join(', ').toUpperCase())
  }

  return candidates
}
