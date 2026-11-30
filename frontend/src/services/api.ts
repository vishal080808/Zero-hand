/**
 * ZeroHand backend adapter.
 *
 * Calls the FastAPI backend through VITE_API_URL and falls back to the app's
 * existing deterministic parser / browser speech synthesis when the backend
 * is offline. Every backend type is kept private; the rest of the app keeps
 * using the types in src/types/triage.ts.
 */

import type {
  Avpu,
  ExtractedEntities,
  HospitalFacility,
  MLCReceipt,
  ReceiptLogEntry,
  SyncPacket,
  VitalHistoryEntry,
} from '../types/triage'
import { extractWithFallback } from '../utils/clinicalParser'
import { speakText } from '../utils/speech'

const DEFAULT_API_URL = 'http://localhost:8000'
export const API_BASE_URL = (import.meta.env.VITE_API_URL ?? DEFAULT_API_URL).replace(/\/+$/, '')
const WS_BASE_URL = API_BASE_URL.replace(/^http/, 'ws')

interface BackendVitals {
  bp_systolic: number | null
  bp_diastolic: number | null
  heart_rate: number | null
  spo2: number | null
  blood_glucose: number | null
  allergies: string | null
}

export interface BackendCard {
  case_id: string
  patient_age: number | null
  patient_sex: string | null
  consciousness_avpu: 'Alert' | 'Verbal' | 'Pain' | 'Unresponsive' | null
  trauma_type: string | null
  mechanism: string | null
  eta_minutes: number | null
  vitals: BackendVitals
  severity: 'CRITICAL' | 'URGENT' | 'STABLE'
  copilot_prompt: string | null
  diversion_alert: string | null
  recommended_hospital_id: string | null
  updated_at: string
}

interface BackendExtractResponse {
  case_id: string
  card: BackendCard
  transcript: string
  source: string
  broadcast: boolean
}

interface BackendHospital {
  id: string
  name: string
  distance_km: number
  eta_minutes: number
  icu_beds: number
  neuro_icu: boolean
  ct_scanner_active: boolean
  trauma_team_ready: boolean
}

interface BackendTranscriptEntry {
  id: string
  timestamp: string
  source: string
  text: string
}

interface BackendVitalUpdate {
  field: string
  value: number | string | null
  timestamp: string
  source: string
}

interface BackendMLC {
  case_id: string
  generated_at: string
  card: BackendCard
  transcripts: BackendTranscriptEntry[]
  vital_updates: BackendVitalUpdate[]
  integrity_hash: string
  event_count: number
}

interface BackendTTS {
  audio_base64: string | null
  content_type: string
  source: string
  fallback: string | null
}

interface BackendSyncPacket {
  packet_id: string
  case_id: string
  timestamp: string
  transcript_chunk: string
  delta: Record<string, unknown>
  size_bytes: number
}

/** Backend facility ids -> ids used by src/data/facilities.ts. */
const HOSPITAL_ID_MAP: Record<string, string> = {
  'apex-koramangala': 'silk-board-108',
  'st-johns-er': 'st-johns',
  'nimhans-er': 'nimhans',
  'victoria-trauma': 'victoria-trauma',
}

export function mapHospitalId(backendId: string | null): string | null {
  return backendId ? HOSPITAL_ID_MAP[backendId] ?? null : null
}

async function apiFetch<T>(path: string, init: RequestInit = {}, timeoutMs = 10000): Promise<T> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  const headers = new Headers(init.headers)
  if (
    init.body &&
    !(typeof FormData !== 'undefined' && init.body instanceof FormData) &&
    !headers.has('Content-Type')
  ) {
    headers.set('Content-Type', 'application/json')
  }
  try {
    const response = await fetch(`${API_BASE_URL}${path}`, { ...init, headers, signal: controller.signal })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    return (await response.json()) as T
  } finally {
    clearTimeout(timer)
  }
}

let healthCache: { at: number; online: boolean } | null = null

export async function isBackendOnline(force = false): Promise<boolean> {
  if (!force && healthCache && Date.now() - healthCache.at < 5000) return healthCache.online
  try {
    await apiFetch<{ status: string }>('/api/health', {}, 1500)
    healthCache = { at: Date.now(), online: true }
  } catch {
    healthCache = { at: Date.now(), online: false }
  }
  return healthCache.online
}

export function entitiesFromCard(card: BackendCard): ExtractedEntities {
  const trauma = (card.trauma_type ?? '').toLowerCase()
  const mechanism = card.mechanism ?? ''
  const allergies = card.vitals.allergies
  const avpuMap: Record<string, Avpu> = {
    Alert: 'A',
    Verbal: 'V',
    Pain: 'P',
    Unresponsive: 'U',
  }
  const near = /\bnear\s+(.+)$/i.exec(mechanism)
  return {
    age: card.patient_age,
    sex: card.patient_sex === 'Male' ? 'male' : card.patient_sex === 'Female' ? 'female' : null,
    mechanism: card.mechanism,
    bpSystolic: card.vitals.bp_systolic,
    bpDiastolic: card.vitals.bp_diastolic,
    heartRate: card.vitals.heart_rate,
    spo2: card.vitals.spo2,
    glucose: card.vitals.blood_glucose,
    avpu: card.consciousness_avpu ? avpuMap[card.consciousness_avpu] ?? null : null,
    allergies: allergies && !/none known/i.test(allergies) ? [allergies] : [],
    noKnownAllergies: allergies ? /none known/i.test(allergies) : false,
    etaMinutes: card.eta_minutes,
    location: near ? near[1] : null,
    flags: {
      headTrauma: /head injury|head trauma|skull/i.test(trauma),
      stroke: /stroke/i.test(trauma),
      criticalICU: card.severity === 'CRITICAL',
      unconscious: card.consciousness_avpu === 'Unresponsive',
      dizziness: /dizzy|dizziness/i.test(trauma),
      allergiesMentioned: allergies !== null,
    },
    evidence: {},
  }
}

/** Backend-first entity refinement; falls back to the existing local/LLM path. */
export async function refineEntitiesWithBackend(
  caseId: string,
  transcript: string,
): Promise<{ entities: ExtractedEntities; source: 'local' | 'llm' }> {
  try {
    const response = await apiFetch<BackendExtractResponse>(
      '/api/extract',
      { method: 'POST', body: JSON.stringify({ case_id: caseId, transcript }) },
      12000,
    )
    return { entities: entitiesFromCard(response.card), source: 'llm' }
  } catch {
    return extractWithFallback(transcript)
  }
}

export interface BackendTranscription {
  text: string
  source: string
  sirenFilter: boolean
  isDemo: boolean
  warning: string | null
}

const DEMO_LINES = [
  '45 male, Silk Board bike skid, left leg fracture, BP 90/60 irukku, dizzy.',
  '62 female, road traffic accident, head injury, BP 80/50, unresponsive, oxygen 89 percent.',
  '38 male, fall from two wheeler, chest pain, pulse 128, sugar 210, allergic to penicillin.',
]

function demoTranscript(file: Blob & { name?: string }): string {
  const seed = `${file.size}:${file.name ?? 'handover.webm'}:${file.type}`
  let hash = 0x811c9dc5
  for (let index = 0; index < seed.length; index += 1) {
    hash ^= seed.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }
  return DEMO_LINES[(hash >>> 0) % DEMO_LINES.length]
}

/** POST /api/transcribe with a graceful deterministic offline fallback. */
export async function transcribeAudio(
  file: Blob & { name?: string },
  sirenFilter = true,
): Promise<BackendTranscription> {
  const form = new FormData()
  form.append('file', file, file.name ?? 'handover.webm')
  form.append('siren_filter', String(sirenFilter))
  try {
    const response = await apiFetch<{
      text: string
      source: string
      siren_filter: boolean
      is_demo: boolean
      warning: string | null
    }>('/api/transcribe', { method: 'POST', body: form }, 30000)
    return {
      text: response.text,
      source: response.source,
      sirenFilter: response.siren_filter,
      isDemo: response.is_demo,
      warning: response.warning,
    }
  } catch (error) {
    return {
      text: demoTranscript(file),
      source: 'client-offline-demo',
      sirenFilter,
      isDemo: true,
      warning: `Backend unavailable; using offline demo transcript. ${String(error)}`,
    }
  }
}

function numeric(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null
}

function toBackendPacket(packet: SyncPacket): BackendSyncPacket {
  const payload = packet.payload
  const bp = Array.isArray(payload.bp) ? payload.bp : []
  const allergies = Array.isArray(payload.al) ? payload.al.join(', ') : null
  const geo = payload.geo as
    | { lat?: number; lng?: number; label?: string | null }
    | undefined
  return {
    packet_id: packet.id,
    case_id: packet.caseId,
    timestamp: packet.createdAt,
    transcript_chunk: packet.summary,
    delta: {
      patient_age: numeric(payload.a),
      mechanism: text(payload.m),
      eta_minutes: numeric(payload.et),
      scene_location: geo?.label ?? (geo?.lat !== undefined && geo.lng !== undefined ? `${geo.lat}, ${geo.lng}` : null),
      vitals: {
        bp_systolic: numeric(bp[0]),
        bp_diastolic: numeric(bp[1]),
        heart_rate: numeric(payload.hr),
        spo2: numeric(payload.o2),
        blood_glucose: numeric(payload.gl),
        allergies: allergies ?? (payload.nk === true ? 'None known' : null),
      },
    },
    size_bytes: packet.sizeBytes,
  }
}

/** Flush offline packets to POST /api/sync/batch. */
export async function syncPacketsWithBackend(packets: SyncPacket[]): Promise<boolean> {
  if (packets.length === 0) return true
  try {
    await apiFetch(
      '/api/sync/batch',
      { method: 'POST', body: JSON.stringify({ packets: packets.map(toBackendPacket) }) },
      12000,
    )
    return true
  } catch {
    return false
  }
}

export async function getHospitalsFromBackend(): Promise<HospitalFacility[]> {
  const remote = await apiFetch<BackendHospital[]>('/api/hospitals')
  return remote.map((hospital) => ({
    id: mapHospitalId(hospital.id) ?? hospital.id,
    name: hospital.name,
    area: 'Bengaluru',
    distanceKm: hospital.distance_km,
    etaMinutes: hospital.eta_minutes,
    icuBeds: hospital.icu_beds,
    ctScanner: hospital.ct_scanner_active,
    traumaTeam: hospital.trauma_team_ready,
    neuroTeam: hospital.neuro_icu,
    status:
      hospital.icu_beds === 0 || !hospital.ct_scanner_active
        ? 'diversion'
        : !hospital.trauma_team_ready
          ? 'limited'
          : 'ready',
    note: `${hospital.icu_beds} ICU beds · CT ${hospital.ct_scanner_active ? 'active' : 'offline'} · trauma team ${hospital.trauma_team_ready ? 'ready' : 'not ready'}`,
  }))
}

export async function selectHospitalOnBackend(caseId: string, localId: string): Promise<void> {
  const backendId = Object.entries(HOSPITAL_ID_MAP).find(([, value]) => value === localId)?.[0]
  if (!backendId) return
  try {
    await apiFetch(
      `/api/hospitals/${encodeURIComponent(caseId)}/select/${backendId}`,
      { method: 'POST' },
      8000,
    )
  } catch {
    // The local selection still stands when the backend cannot be reached.
  }
}

function receiptSource(source: string): ReceiptLogEntry['source'] {
  if (source.includes('extract')) return 'llm'
  if (source.includes('sync')) return 'manual'
  if (source.includes('simulation')) return 'simulation'
  return 'dispatch'
}

/** GET /api/cases/{case_id}/mlc mapped into the app's MLCReceipt shape. */
export async function getMLCReceipt(caseId: string): Promise<MLCReceipt | null> {
  try {
    const report = await apiFetch<BackendMLC>(
      `/api/cases/${encodeURIComponent(caseId)}/mlc`,
      {},
      10000,
    )
    const card = report.card
    const vitalHistory: VitalHistoryEntry[] = report.vital_updates.map((update, index) => ({
      id: `backend-vh-${index}`,
      at: update.timestamp,
      label: update.field.replace(/^vitals\./, '').replace(/_/g, ' ').toUpperCase(),
      value: String(update.value ?? '—'),
      status: 'pending',
    }))
    return {
      caseHash: report.integrity_hash.slice(0, 8).toUpperCase(),
      caseId: report.case_id,
      generatedAt: report.generated_at,
      patientSummary: [
        card.patient_age !== null ? `${card.patient_age}Y` : 'AGE PENDING',
        card.patient_sex?.toUpperCase() ?? 'SEX PENDING',
        card.mechanism ?? 'MECHANISM PENDING',
      ].join(' · '),
      destination: card.recommended_hospital_id ?? 'DESTINATION PENDING',
      log: report.transcripts.map((entry) => ({
        at: entry.timestamp,
        text: entry.text,
        source: receiptSource(entry.source),
      })),
      vitalHistory,
      packets: [],
      nurseSignOff: null,
      transmittedAt: null,
    }
  } catch {
    return null
  }
}

async function getBackendCard(caseId: string): Promise<BackendCard | null> {
  try {
    const snapshot = await apiFetch<{ card: BackendCard }>(
      `/api/cases/${encodeURIComponent(caseId)}`,
      {},
      8000,
    )
    return snapshot.card
  } catch {
    return null
  }
}

/** Live ER feed with polling fallback when the WebSocket cannot connect. */
export function connectERDesk(caseId: string, onCard: (card: BackendCard) => void): () => void {
  let disposed = false
  let socket: WebSocket | null = null
  let reconnectTimer: ReturnType<typeof setTimeout> | undefined
  let pollTimer: ReturnType<typeof setInterval> | undefined
  let lastUpdatedAt = ''

  const emit = (card: BackendCard) => {
    if (card.updated_at === lastUpdatedAt) return
    lastUpdatedAt = card.updated_at
    onCard(card)
  }

  const startPolling = () => {
    if (disposed || pollTimer !== undefined) return
    pollTimer = setInterval(async () => {
      const card = await getBackendCard(caseId)
      if (card) emit(card)
    }, 2500)
  }

  const connect = () => {
    if (disposed || typeof WebSocket === 'undefined') {
      startPolling()
      return
    }
    try {
      socket = new WebSocket(`${WS_BASE_URL}/ws/er/${encodeURIComponent(caseId)}`)
    } catch {
      startPolling()
      return
    }
    socket.onmessage = (event: MessageEvent<string>) => {
      try {
        const payload = JSON.parse(event.data) as { card?: BackendCard }
        if (payload.card) emit(payload.card)
      } catch {
        // Ignore malformed frames.
      }
    }
    socket.onerror = () => socket?.close()
    socket.onclose = () => {
      if (disposed) return
      startPolling()
      reconnectTimer = setTimeout(connect, 3000)
    }
  }

  connect()
  return () => {
    disposed = true
    if (pollTimer !== undefined) clearInterval(pollTimer)
    if (reconnectTimer !== undefined) clearTimeout(reconnectTimer)
    socket?.close()
  }
}

/** Backend Bulbul audio when available, otherwise browser speech synthesis. */
export async function speakPrompt(text: string, muted = false): Promise<void> {
  if (muted || !text.trim()) return
  try {
    const response = await apiFetch<BackendTTS>(
      '/api/tts',
      { method: 'POST', body: JSON.stringify({ text, language_code: 'en-IN' }) },
      10000,
    )
    if (response.audio_base64) {
      const audio = new Audio(`data:${response.content_type};base64,${response.audio_base64}`)
      await audio.play()
      return
    }
  } catch {
    // Fall through to browser speech synthesis.
  }
  speakText(text)
}

export default {
  API_BASE_URL,
  isBackendOnline,
  entitiesFromCard,
  refineEntitiesWithBackend,
  transcribeAudio,
  syncPacketsWithBackend,
  getHospitalsFromBackend,
  selectHospitalOnBackend,
  getMLCReceipt,
  connectERDesk,
  speakPrompt,
}
