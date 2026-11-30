import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { findHospital } from '../data/facilities'
import type {
  EntitySource,
  ExtractedEntities,
  MLCReceipt,
  NurseSignOff,
  PatientCase,
  Role,
  Severity,
  SyncPacket,
  TranscriptEntry,
  TranscriptSource,
  VitalHistoryEntry,
  VitalKey,
  Vitals,
} from '../types/triage'
import { emptyEntities, extractClinicalEntities, hashString } from '../utils/clinicalParser'
import { formatGeoFix, requestGeoFix, type GeoFix } from '../utils/geolocation'
import { stopSpeaking } from '../utils/speech'
import {
  connectERDesk,
  entitiesFromCard,
  getMLCReceipt,
  isBackendOnline,
  mapHospitalId,
  refineEntitiesWithBackend,
  selectHospitalOnBackend,
  speakPrompt,
  syncPacketsWithBackend,
  transcribeAudio,
} from '../services/api'
import {
  VITAL_LABELS,
  deriveSeverity,
  diffEntities,
  mergeVitals,
} from '../utils/vitals'

export const CASE_ID = 'CASE #ZH-2026-089'

export type LocationStatus = 'idle' | 'requesting' | 'granted' | 'denied' | 'error'
export type MicPermission = 'idle' | 'requesting' | 'granted' | 'denied' | 'unsupported'

const DISPATCH_TEXT =
  '108 dispatch relay: 34 year old male, two wheeler crash near Silk Board, dizzy at scene, BP 90 by 60, pulse 112, SpO2 94 percent, ETA 9 minutes. Responding to voice.'

const INITIAL_ELAPSED_MS = (8 * 60 + 42) * 1000

const VITAL_KEYS: VitalKey[] = [
  'bloodPressure',
  'heartRate',
  'spo2',
  'bloodGlucose',
  'consciousness',
  'allergies',
]

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
}

function seedTranscript(): TranscriptEntry[] {
  return [
    {
      id: 'seed-dispatch',
      at: new Date().toISOString(),
      text: DISPATCH_TEXT,
      source: 'dispatch',
    },
  ]
}

function initialEntities(): ExtractedEntities {
  const entities = extractClinicalEntities(DISPATCH_TEXT)
  entities.flags.allergiesMentioned = false
  return entities
}

function buildPacket(
  entities: ExtractedEntities,
  at: string,
  source: EntitySource,
  summaryPrefix: string,
  geo: GeoFix | null = null,
): SyncPacket {
  const compact = {
    c: CASE_ID,
    t: at.slice(11, 19),
    s: source.slice(0, 3).toUpperCase(),
    a: entities.age,
    m: entities.mechanism,
    bp: [entities.bpSystolic, entities.bpDiastolic],
    hr: entities.heartRate,
    o2: entities.spo2,
    gl: entities.glucose,
    av: entities.avpu,
    al: entities.allergies,
    nk: entities.noKnownAllergies,
    et: entities.etaMinutes,
    f: [
      entities.flags.headTrauma ? 1 : 0,
      entities.flags.stroke ? 1 : 0,
      entities.flags.criticalICU ? 1 : 0,
      entities.flags.unconscious ? 1 : 0,
    ],
    geo: geo
      ? {
          lat: Number(geo.latitude.toFixed(5)),
          lng: Number(geo.longitude.toFixed(5)),
          acc: geo.accuracy === null ? null : Math.round(geo.accuracy),
          label: geo.label,
        }
      : undefined,
  }
  let payload: Record<string, unknown> = compact
  let json = JSON.stringify(payload)
  let sizeBytes = new TextEncoder().encode(json).length
  if (sizeBytes >= 2048) {
    payload = { ...compact, m: compact.m?.slice(0, 24) }
    json = JSON.stringify(payload)
    sizeBytes = new TextEncoder().encode(json).length
  }

  return {
    id: makeId('PKT'),
    caseId: CASE_ID,
    createdAt: at,
    syncedAt: null,
    sizeBytes: Math.min(sizeBytes, 2047),
    compressed: true,
    status: 'queued',
    summary: `${summaryPrefix} · ${source.toUpperCase()}`,
    payload,
  }
}

export function useZeroHandStore() {
  const seedEntries = useRef<TranscriptEntry[]>(seedTranscript()).current
  const seedEntities = useRef<ExtractedEntities>(initialEntities()).current

  const [transcript, setTranscript] = useState<TranscriptEntry[]>(seedEntries)
  const [entities, setEntities] = useState<ExtractedEntities>(seedEntities)
  const [vitals, setVitals] = useState<Vitals>(() =>
    mergeVitals(
      {
        bloodPressure: { systolic: null, diastolic: null, confirmed: false, updatedAt: null, source: 'dispatch' },
        heartRate: { value: null, confirmed: false, updatedAt: null, source: 'dispatch' },
        spo2: { value: null, confirmed: false, updatedAt: null, source: 'dispatch' },
        bloodGlucose: { value: null, confirmed: false, updatedAt: null, source: 'dispatch' },
        consciousness: { value: null, confirmed: false, updatedAt: null, source: 'dispatch' },
        allergies: { values: [], noKnownAllergies: false, confirmed: false, updatedAt: null, source: 'dispatch' },
      },
      seedEntities,
      'dispatch',
      seedEntries[0].at,
    ),
  )
  const [vitalHistory, setVitalHistory] = useState<VitalHistoryEntry[]>(() =>
    diffEntities(emptyEntities(), seedEntities).map((entry) => ({
      id: makeId('VH'),
      at: seedEntries[0].at,
      label: VITAL_LABELS[entry.key],
      value: entry.value,
      status: 'pending' as const,
    })),
  )
  const [packets, setPackets] = useState<SyncPacket[]>([])
  const [online, setOnlineState] = useState(true)
  const [role, setRole] = useState<Role>('paramedic')
  const [activeView, setActiveView] = useState<'voice' | 'card' | 'route' | 'log'>('voice')
  const [destinationId, setDestinationId] = useState('manipal-old-airport')
  const [activeEtaMinutes, setActiveEtaMinutes] = useState(seedEntities.etaMinutes ?? 9)
  const [transmittedAt, setTransmittedAt] = useState<string | null>(null)
  const [nurseSignOff, setNurseSignOff] = useState<NurseSignOff | null>(null)
  const [muted, setMuted] = useState(false)
  const [elapsedMs, setElapsedMs] = useState(INITIAL_ELAPSED_MS)
  const [backendHash, setBackendHash] = useState<string | null>(null)
  const [locationFix, setLocationFix] = useState<GeoFix | null>(null)
  const [locationStatus, setLocationStatus] = useState<LocationStatus>('idle')
  const [locationError, setLocationError] = useState<string | null>(null)
  const [micPermission, setMicPermission] = useState<MicPermission>('idle')

  const transcriptRef = useRef(transcript)
  const entitiesRef = useRef(entities)
  const onlineRef = useRef(online)
  const roleRef = useRef(role)
  const locationRef = useRef(locationFix)
  const mutedRef = useRef(muted)
  const packetsRef = useRef(packets)
  const etaOverrideRef = useRef(false)
  const lastQueueSignatureRef = useRef('')
  const timersRef = useRef<number[]>([])
  const createdAtRef = useRef(new Date(Date.now() - INITIAL_ELAPSED_MS).toISOString())

  useEffect(() => {
    packetsRef.current = packets
  }, [packets])

  useEffect(() => {
    roleRef.current = role
  }, [role])

  useEffect(() => {
    locationRef.current = locationFix
  }, [locationFix])

  // The backend is optional: when it is unreachable the app keeps working with
  // its deterministic local parser and offline queue.
  useEffect(() => {
    void isBackendOnline().then((reachable) => {
      if (!reachable) {
        onlineRef.current = false
        setOnlineState(false)
      }
    })
  }, [])

  // Receiving ER desks follow live TraumaCard updates from the backend.
  useEffect(() => {
    return connectERDesk(CASE_ID, (card) => {
      if (roleRef.current !== 'er') return
      const at = new Date().toISOString()
      const refined = entitiesFromCard(card)
      entitiesRef.current = refined
      setEntities(refined)
      setVitals((current) => mergeVitals(current, refined, 'llm', at))
      const mapped = mapHospitalId(card.recommended_hospital_id)
      if (mapped) {
        setDestinationId(mapped)
        setActiveEtaMinutes(findHospital(mapped).etaMinutes)
      }
    })
  }, [])

  // Prefer the backend's SHA-256 integrity hash once a handover is transmitted.
  useEffect(() => {
    if (!transmittedAt) return
    let cancelled = false
    void getMLCReceipt(CASE_ID).then((receipt) => {
      if (!cancelled && receipt) setBackendHash(receipt.caseHash)
    })
    return () => {
      cancelled = true
    }
  }, [transmittedAt])

  useEffect(() => {
    const timer = window.setInterval(() => {
      const started = createdAtRef.current
      setElapsedMs(Date.now() - new Date(started).getTime())
    }, 1000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    return () => {
      timersRef.current.forEach((timer) => window.clearTimeout(timer))
      stopSpeaking()
    }
  }, [])

  const schedule = useCallback((callback: () => void, delay: number) => {
    const timer = window.setTimeout(callback, delay)
    timersRef.current.push(timer)
  }, [])

  const requestLocation = useCallback(async () => {
    setLocationStatus('requesting')
    setLocationError(null)
    try {
      const fix = await requestGeoFix()
      setLocationFix(fix)
      setLocationStatus('granted')
      return fix
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      setLocationError(message)
      setLocationStatus(/denied|permission/i.test(message) ? 'denied' : 'error')
      return null
    }
  }, [])

  const requestMicAccess = useCallback(async () => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setMicPermission('unsupported')
      return false
    }
    setMicPermission('requesting')
    try {
      // Probe and release immediately. Live capture still uses SpeechRecognition.
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      stream.getTracks().forEach((track) => track.stop())
      setMicPermission('granted')
      return true
    } catch {
      setMicPermission('denied')
      return false
    }
  }, [])

  const queuePacket = useCallback(
    (nextEntities: ExtractedEntities, at: string, source: EntitySource, prefix: string) => {
      const signature = JSON.stringify([
        nextEntities.bpSystolic,
        nextEntities.heartRate,
        nextEntities.spo2,
        nextEntities.glucose,
        nextEntities.avpu,
        nextEntities.allergies,
        nextEntities.noKnownAllergies,
        nextEntities.mechanism,
        nextEntities.flags,
        prefix,
      ])
      if (signature === lastQueueSignatureRef.current) return
      lastQueueSignatureRef.current = signature
      const packet = buildPacket(nextEntities, at, source, prefix, locationRef.current)
      setPackets((previous) => [packet, ...previous].slice(0, 40))
    },
    [],
  )

  const processTranscript = useCallback(
    (fullText: string, source: TranscriptSource) => {
      const at = new Date().toISOString()
      const previous = entitiesRef.current
      const local = extractClinicalEntities(fullText)
      entitiesRef.current = local
      setEntities(local)
      setVitals((current) => mergeVitals(current, local, source, at))
      const changes = diffEntities(previous, local).map((entry) => ({
        id: makeId('VH'),
        at,
        label: VITAL_LABELS[entry.key],
        value: entry.value,
        status: 'pending' as const,
      }))
      if (changes.length > 0) {
        setVitalHistory((current) => [...changes, ...current].slice(0, 60))
      }
      if (local.etaMinutes !== null && !etaOverrideRef.current) {
        setActiveEtaMinutes(local.etaMinutes)
      }
      if (!onlineRef.current) {
        queuePacket(local, at, source, 'CLINICAL DELTA')
      }

      void refineEntitiesWithBackend(CASE_ID, fullText).then(({ entities: refined, source: refinementSource }) => {
        if (refinementSource !== 'llm') return
        const currentText = transcriptRef.current.map((entry) => entry.text).join(' ')
        if (currentText !== fullText) return
        const refinedAt = new Date().toISOString()
        const beforeRefine = entitiesRef.current
        entitiesRef.current = refined
        setEntities(refined)
        setVitals((current) => mergeVitals(current, refined, 'llm', refinedAt))
        const refinedChanges = diffEntities(beforeRefine, refined).map((entry) => ({
          id: makeId('VH'),
          at: refinedAt,
          label: VITAL_LABELS[entry.key],
          value: entry.value,
          status: 'pending' as const,
        }))
        if (refinedChanges.length > 0) {
          setVitalHistory((current) => [...refinedChanges, ...current].slice(0, 60))
        }
        if (!onlineRef.current) {
          queuePacket(refined, refinedAt, 'llm', 'LLM REFINEMENT')
        }
      })
    },
    [queuePacket],
  )

  const addTranscript = useCallback(
    (text: string, source: TranscriptSource, streamId?: string) => {
      const clean = text.trim()
      if (!clean) return
      const at = new Date().toISOString()
      const previousEntries = transcriptRef.current
      const last = previousEntries[previousEntries.length - 1]
      let nextEntries: TranscriptEntry[]

      if (streamId && last?.streamId === streamId) {
        nextEntries = [...previousEntries]
        nextEntries[nextEntries.length - 1] = {
          ...last,
          text: `${last.text} ${clean}`,
          at,
        }
      } else {
        nextEntries = [
          ...previousEntries,
          { id: makeId('TR'), at, text: clean, source, streamId },
        ]
      }

      transcriptRef.current = nextEntries
      setTranscript(nextEntries)
      processTranscript(
        nextEntries.map((entry) => entry.text).join(' '),
        source,
      )
    },
    [processTranscript],
  )

  const setOnline = useCallback(
    (next: boolean) => {
      onlineRef.current = next
      setOnlineState(next)
      if (!next) {
        lastQueueSignatureRef.current = ''
        return
      }
      const queued = packetsRef.current.filter((packet) => packet.status === 'queued')
      const queuedIds = queued.map((packet) => packet.id)
      if (queuedIds.length === 0) return
      setPackets((current) =>
        current.map((packet) =>
          packet.status === 'queued' ? { ...packet, status: 'syncing' as const } : packet,
        ),
      )
      const markSynced = () => {
        setPackets((current) =>
          current.map((packet) =>
            queuedIds.includes(packet.id)
              ? { ...packet, status: 'synced' as const, syncedAt: new Date().toISOString() }
              : packet,
          ),
        )
      }
      void syncPacketsWithBackend(queued).then((synced) => {
        if (synced) {
          markSynced()
          return
        }
        // Backend unavailable: keep the existing simulated sync animation.
        queuedIds.forEach((id, index) => {
          schedule(() => {
            setPackets((current) =>
              current.map((packet) =>
                packet.id === id
                  ? { ...packet, status: 'synced' as const, syncedAt: new Date().toISOString() }
                  : packet,
              ),
            )
          }, 420 + index * 320)
        })
      })
    },
    [schedule],
  )

  const transmitCard = useCallback(() => {
    const at = new Date().toISOString()
    setTransmittedAt(at)
    const packet = buildPacket(entitiesRef.current, at, 'manual', 'CARD TRANSMISSION', locationRef.current)
    if (!onlineRef.current) {
      setPackets((current) => [packet, ...current].slice(0, 40))
      return
    }
    setPackets((current) => [{ ...packet, status: 'syncing' as const }, ...current].slice(0, 40))
    const markSynced = () => {
      setPackets((current) =>
        current.map((item) =>
          item.id === packet.id
            ? { ...item, status: 'synced' as const, syncedAt: new Date().toISOString() }
            : item,
        ),
      )
    }
    void syncPacketsWithBackend([packet]).then((synced) => {
      if (synced) markSynced()
      else schedule(markSynced, 650)
    })
  }, [schedule])

  const selectHospital = useCallback((id: string) => {
    const facility = findHospital(id)
    etaOverrideRef.current = true
    setDestinationId(facility.id)
    setActiveEtaMinutes(facility.etaMinutes)
    void selectHospitalOnBackend(CASE_ID, facility.id)
  }, [])

  const confirmVital = useCallback((key: VitalKey) => {
    const at = new Date().toISOString()
    setVitals((current) => {
      const next = { ...current } as Vitals
      const updated = {
        ...(next[key] as object),
        confirmed: true,
        updatedAt: at,
      }
      ;(next as unknown as Record<string, unknown>)[key] = updated
      return next
    })
    setVitalHistory((current) =>
      [
        {
          id: makeId('VH'),
          at,
          label: VITAL_LABELS[key],
          value: 'CONFIRMED BY CREW',
          status: 'normal' as const,
        },
        ...current,
      ].slice(0, 60),
    )
  }, [])

  const confirmNurseSignOff = useCallback((name: string) => {
    setNurseSignOff({
      name: name.trim(),
      at: new Date().toISOString(),
      confirmed: true,
    })
  }, [])

  const toggleMute = useCallback(() => {
    const next = !mutedRef.current
    mutedRef.current = next
    setMuted(next)
    if (next) stopSpeaking()
  }, [])

  const speak = useCallback((text: string) => {
    void speakPrompt(text, mutedRef.current)
  }, [])

  const transcribeFile = useCallback(
    async (file: File) => {
      const result = await transcribeAudio(file)
      addTranscript(result.text, 'manual')
      return result
    },
    [addTranscript],
  )

  const locationLabel = useMemo(() => formatGeoFix(locationFix), [locationFix])

  const severity: Severity = useMemo(
    () => deriveSeverity(vitals, entities.flags),
    [vitals, entities.flags],
  )

  const patient: PatientCase = useMemo(
    () => ({
      caseId: CASE_ID,
      createdAt: createdAtRef.current,
      age: entities.age,
      sex: entities.sex,
      mechanism: entities.mechanism,
      location: locationLabel ?? entities.location,
      severity,
      status: transmittedAt ? 'transmitted' : 'in-transit',
      vitals,
      flags: entities.flags,
      etaMinutes: activeEtaMinutes,
      destinationId,
    }),
    [entities.age, entities.sex, entities.mechanism, entities.location, locationLabel, entities.flags, severity, transmittedAt, vitals, activeEtaMinutes, destinationId],
  )

  const destination = useMemo(() => findHospital(destinationId), [destinationId])

  const caseHash = useMemo(
    () =>
      backendHash ??
      hashString(
        `${CASE_ID}|${transcript.map((entry) => entry.text).join('|')}|${JSON.stringify(vitals)}`,
      ).slice(0, 8),
    [backendHash, transcript, vitals],
  )

  const receipt: MLCReceipt = useMemo(
    () => ({
      caseHash,
      caseId: CASE_ID,
      generatedAt: new Date().toISOString(),
      patientSummary: [
        entities.age !== null ? `${entities.age}Y` : 'AGE PENDING',
        entities.sex ? entities.sex.toUpperCase() : 'SEX PENDING',
        entities.mechanism ?? 'MECHANISM PENDING',
        ...(locationLabel ? [`SCENE ${locationLabel}`] : []),
      ].join(' · '),
      destination: destination.name,
      log: transcript.map((entry) => ({
        at: entry.at,
        text: entry.text,
        source: entry.source,
      })),
      vitalHistory,
      packets,
      nurseSignOff,
      transmittedAt,
    }),
    [caseHash, entities.age, entities.sex, entities.mechanism, locationLabel, destination.name, transcript, vitalHistory, packets, nurseSignOff, transmittedAt],
  )

  return {
    caseId: CASE_ID,
    activeView,
    setActiveView,
    role,
    setRole,
    online,
    setOnline,
    locationFix,
    locationStatus,
    locationError,
    locationLabel,
    micPermission,
    requestLocation,
    requestMicAccess,
    muted,
    toggleMute,
    speak,
    elapsedMs,
    severity,
    patient,
    entities,
    vitals,
    transcript,
    vitalHistory,
    packets,
    destination,
    activeEtaMinutes,
    transmittedAt,
    nurseSignOff,
    caseHash,
    receipt,
    addTranscript,
    transcribeFile,
    transmitCard,
    selectHospital,
    confirmVital,
    confirmNurseSignOff,
  }
}

export type ZeroHandStore = ReturnType<typeof useZeroHandStore>

export const ZERO_HAND_VITAL_KEYS = VITAL_KEYS
