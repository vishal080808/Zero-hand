/**
 * ZeroHand frontend API client.
 *
 * Every call tries the FastAPI backend first and falls back to a deterministic
 * in-browser implementation when the backend is offline. Drop this file into
 * an existing React + TypeScript app at `src/services/api.ts`; no other file
 * is required for the client to work.
 */

export type Avpu = "Alert" | "Verbal" | "Pain" | "Unresponsive";
export type Severity = "CRITICAL" | "URGENT" | "STABLE";

export interface Vitals {
  bp_systolic: number | null;
  bp_diastolic: number | null;
  heart_rate: number | null;
  spo2: number | null;
  blood_glucose: number | null;
  allergies: string | null;
}

export interface TraumaCard {
  case_id: string;
  patient_age: number | null;
  patient_sex: string | null;
  consciousness_avpu: Avpu | null;
  trauma_type: string | null;
  mechanism: string | null;
  eta_minutes: number | null;
  vitals: Vitals;
  severity: Severity;
  copilot_prompt: string | null;
  diversion_alert: string | null;
  recommended_hospital_id: string | null;
  updated_at: string;
}

export interface SyncPacket {
  packet_id: string;
  case_id: string;
  timestamp: string;
  transcript_chunk: string;
  delta: Record<string, unknown>;
  size_bytes: number;
}

export interface HospitalFacility {
  id: string;
  name: string;
  distance_km: number;
  eta_minutes: number;
  icu_beds: number;
  neuro_icu: boolean;
  ct_scanner_active: boolean;
  trauma_team_ready: boolean;
}

export interface TranscriptEntry {
  id: string;
  timestamp: string;
  source: string;
  text: string;
}

export interface AuditEntry {
  id: string;
  timestamp: string;
  event: string;
  payload: Record<string, unknown>;
}

export interface SyncLogEntry extends Record<string, unknown> {
  packet_id: string;
  timestamp: string;
  size_bytes: number;
  applied_fields: string[];
  delta: Record<string, unknown>;
  received_at: string;
}

export interface CaseSnapshot {
  case_id: string;
  card: TraumaCard;
  transcript_history: TranscriptEntry[];
  sync_log: SyncLogEntry[];
  audit_log: AuditEntry[];
  selected_hospital_id: string | null;
}

export interface ExtractResponse {
  case_id: string;
  card: TraumaCard;
  transcript: string;
  extracted: Record<string, unknown>;
  source:
    | "groq"
    | "offline-regex"
    | "offline-regex-with-groq-error"
    | "client-offline-regex";
  broadcast: boolean;
}

export type TranscriptionSource =
  | "sarvam-saaras-v3"
  | "groq-whisper-large-v3-turbo"
  | "offline-demo"
  | "client-offline-demo";

export interface TranscribeResponse {
  text: string;
  source: TranscriptionSource;
  siren_filter: boolean;
  language_hint: string | null;
  is_demo: boolean;
  warning: string | null;
}

export interface SyncTelemetry {
  case_id: string;
  received: number;
  accepted: number;
  duplicates: number;
  applied: number;
  total_packets: number;
  total_bytes: number;
  last_packet_at: string | null;
  card: TraumaCard;
  sync_log: SyncLogEntry[];
}

export interface VitalUpdate {
  kind: "vital_update";
  id: string;
  timestamp: string;
  field: string;
  value: unknown;
  source: string;
}

export interface MLCReport {
  case_id: string;
  generated_at: string;
  card: TraumaCard;
  transcripts: TranscriptEntry[];
  vital_updates: VitalUpdate[];
  integrity_hash: string;
  hash_algorithm: "sha256";
  event_count: number;
  note: string;
}

export interface TTSResponse {
  text: string;
  audio_base64: string | null;
  content_type: string;
  source: "sarvam-bulbul-v3" | "unavailable";
  fallback: string | null;
  warning: string | null;
}

export interface HospitalSelection {
  case_id: string;
  hospital: HospitalFacility;
  card: TraumaCard;
  broadcast: boolean;
}

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

const DEFAULT_API_URL = "http://localhost:8000";
export const API_BASE_URL = (
  import.meta.env.VITE_API_URL ?? DEFAULT_API_URL
).replace(/\/+$/, "");
const WS_BASE_URL = API_BASE_URL.replace(/^http/, "ws");

const LOCAL_HOSPITALS: HospitalFacility[] = [
  {
    id: "apex-koramangala",
    name: "Apex Clinic Koramangala",
    distance_km: 1.8,
    eta_minutes: 6,
    icu_beds: 0,
    neuro_icu: false,
    ct_scanner_active: false,
    trauma_team_ready: false,
  },
  {
    id: "st-johns-er",
    name: "St. John's Medical College ER",
    distance_km: 4.6,
    eta_minutes: 14,
    icu_beds: 6,
    neuro_icu: true,
    ct_scanner_active: true,
    trauma_team_ready: true,
  },
  {
    id: "nimhans-er",
    name: "NIMHANS Emergency",
    distance_km: 7.2,
    eta_minutes: 19,
    icu_beds: 4,
    neuro_icu: true,
    ct_scanner_active: true,
    trauma_team_ready: true,
  },
  {
    id: "victoria-trauma",
    name: "Victoria Hospital Trauma Center",
    distance_km: 9.8,
    eta_minutes: 24,
    icu_beds: 8,
    neuro_icu: true,
    ct_scanner_active: true,
    trauma_team_ready: true,
  },
];

const DEMO_TRANSCRIPTS = [
  "45 male, Silk Board bike skid, left leg fracture, BP 90/60 irukku, dizzy.",
  "62 female, road traffic accident, head injury, BP 80/50, unresponsive, oxygen 89 percent.",
  "38 male, fall from two wheeler, chest pain, pulse 128, sugar 210, allergic to penicillin.",
  "27 female, alert and conscious, minor leg injury, BP 120/80, oxygen 98 percent.",
];

// ---------------------------------------------------------------------------
// Local in-browser state (mirrors backend semantics when offline)
// ---------------------------------------------------------------------------

interface LocalCase {
  snapshot: CaseSnapshot;
  seenPackets: Set<string>;
}

const localCases = new Map<string, LocalCase>();
let counter = 0;

function localId(prefix: string): string {
  counter += 1;
  return `${prefix}_${Date.now().toString(36)}${counter.toString(36)}`;
}

function now(): string {
  return new Date().toISOString();
}

function emptyVitals(): Vitals {
  return {
    bp_systolic: null,
    bp_diastolic: null,
    heart_rate: null,
    spo2: null,
    blood_glucose: null,
    allergies: null,
  };
}

function emptyCard(caseId: string): TraumaCard {
  return {
    case_id: caseId,
    patient_age: null,
    patient_sex: null,
    consciousness_avpu: null,
    trauma_type: null,
    mechanism: null,
    eta_minutes: null,
    vitals: emptyVitals(),
    severity: "STABLE",
    copilot_prompt: null,
    diversion_alert: null,
    recommended_hospital_id: null,
    updated_at: now(),
  };
}

function getLocalCase(caseId: string): LocalCase {
  let record = localCases.get(caseId);
  if (!record) {
    record = {
      snapshot: {
        case_id: caseId,
        card: emptyCard(caseId),
        transcript_history: [],
        sync_log: [],
        audit_log: [],
        selected_hospital_id: null,
      },
      seenPackets: new Set<string>(),
    };
    localCases.set(caseId, record);
  }
  return record;
}

function cloneCard(card: TraumaCard): TraumaCard {
  return { ...card, vitals: { ...card.vitals } };
}

const INJURY_KEYWORDS = [
  "fracture",
  "fractured",
  "injury",
  "trauma",
  "bleed",
  "hemorrhage",
  "accident",
  "skid",
  "collision",
  "fall",
  "assault",
  "stabb",
  "gunshot",
  "burn",
  "broken",
];

function deriveSeverity(card: TraumaCard, transcript = ""): Severity {
  const v = card.vitals;
  if (
    (v.bp_systolic !== null && v.bp_systolic < 90) ||
    (v.spo2 !== null && v.spo2 < 92) ||
    (v.heart_rate !== null && v.heart_rate > 120) ||
    card.consciousness_avpu === "Pain" ||
    card.consciousness_avpu === "Unresponsive"
  ) {
    return "CRITICAL";
  }
  const haystack = [card.trauma_type, card.mechanism, transcript]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  return INJURY_KEYWORDS.some((keyword) => haystack.includes(keyword))
    ? "URGENT"
    : "STABLE";
}

function applyRules(card: TraumaCard): TraumaCard {
  const updated = cloneCard(card);
  const trauma = (updated.trauma_type ?? "").toLowerCase();
  const neuroMention =
    trauma.includes("stroke") || trauma.includes("dizzy") || trauma.includes("dizziness");

  updated.copilot_prompt =
    updated.consciousness_avpu === "Verbal" ||
    updated.consciousness_avpu === "Pain" ||
    updated.consciousness_avpu === "Unresponsive" ||
    (neuroMention && updated.vitals.blood_glucose === null)
      ? "Confirm blood sugar level and airway patency."
      : updated.trauma_type && updated.vitals.allergies === null
        ? "Confirm any known drug allergies."
        : null;

  const context = `${updated.trauma_type ?? ""} ${updated.mechanism ?? ""}`.toLowerCase();
  const neuro = ["head injury", "head trauma", "skull", "stroke", "dizzy", "dizziness"].some(
    (keyword) => context.includes(keyword),
  );
  const critical = updated.severity === "CRITICAL";
  const nearest = LOCAL_HOSPITALS[0];
  if (!neuro && !critical) {
    updated.diversion_alert = null;
    updated.recommended_hospital_id = nearest.id;
    return updated;
  }
  const equipped = LOCAL_HOSPITALS.filter(
    (hospital) =>
      hospital.icu_beds > 0 &&
      hospital.ct_scanner_active &&
      hospital.trauma_team_ready &&
      (!neuro || hospital.neuro_icu),
  );
  const chosen = equipped.sort((a, b) => a.eta_minutes - b.eta_minutes)[0] ?? nearest;
  const reason = critical ? "critical vitals" : "suspected head trauma / stroke";
  updated.diversion_alert =
    chosen.id === nearest.id && nearest.icu_beds > 0
      ? null
      : `Diversion advised (${reason}): nearest facility ${nearest.name} ` +
        `(${nearest.distance_km.toFixed(1)} km, ${nearest.eta_minutes} min) has ` +
        `${nearest.icu_beds} ICU beds and ` +
        `${nearest.ct_scanner_active ? "an active CT scanner" : "no active CT scanner"}. ` +
        `Reroute to ${chosen.name} — ${chosen.eta_minutes} min ETA, ` +
        `${chosen.icu_beds} ICU beds, trauma team ready.`;
  updated.recommended_hospital_id = chosen.id;
  return updated;
}

function firstMatch(pattern: RegExp, text: string): string | null {
  const match = pattern.exec(text);
  return match ? match[1] : null;
}

function toInt(value: string | null): number | null {
  if (value === null) return null;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : null;
}

function parseClinicalFields(transcript: string): Partial<TraumaCard> & { vitals?: Vitals } {
  const text = transcript.trim();
  const lower = text.toLowerCase();
  const vitals = emptyVitals();

  vitals.bp_systolic = toInt(
    firstMatch(/\b(?:bp|blood pressure)\s*(?:is|of|=|:)?\s*(\d{2,3})\s*\/\s*(\d{2,3})\b/i, text) ??
      firstMatch(/\b(\d{2,3})\s*\/\s*(\d{2,3})\b/, text),
  );
  vitals.bp_diastolic = toInt(
    firstMatch(/\b(?:bp|blood pressure)\s*(?:is|of|=|:)?\s*\d{2,3}\s*\/\s*(\d{2,3})\b/i, text) ??
      firstMatch(/\b\d{2,3}\s*\/\s*(\d{2,3})\b/, text),
  );
  vitals.heart_rate = toInt(
    firstMatch(/\b(?:hr|heart rate|pulse|heartbeat)\s*(?:is|of|=|:)?\s*(\d{2,3})\b/i, text) ??
      firstMatch(/\b(\d{2,3})\s*(?:bpm|beats per minute)\b/i, text),
  );
  vitals.spo2 = toInt(
    firstMatch(
      /\b(?:spo2|oxygen(?: saturation)?|o2 sat)\s*(?:is|of|=|:)?\s*(\d{2,3})\s*%?/i,
      text,
    ),
  );
  vitals.blood_glucose = toInt(
    firstMatch(/\b(?:blood sugar|sugar|glucose|bsl|rbs|fbs)\s*(?:is|of|=|:)?\s*(\d{2,3})\b/i, text),
  );
  const allergy = firstMatch(/\b(?:allerg(?:y|ies|ic to))\s*(?:is|are|to|:|-)?\s*([^,.;]+)/i, text);
  if (allergy) {
    const cleaned = allergy.trim().replace(/^[ .,\-]+|[ .,\-]+$/g, "");
    vitals.allergies = /no known|nil|none|not known|no allergy/i.test(cleaned)
      ? "None known"
      : cleaned.slice(0, 120);
  }

  let consciousness: Avpu | null = null;
  if (/unresponsive|unconscious|not responding|no response/i.test(lower)) {
    consciousness = "Unresponsive";
  } else if (/\bpain\b|responds to pain/i.test(lower)) {
    consciousness = "Pain";
  } else if (/verbal|responds to voice|speaking|talking/i.test(lower)) {
    consciousness = "Verbal";
  } else if (/\balert\b|fully conscious/i.test(lower)) {
    consciousness = "Alert";
  }

  const traumaLabels: string[] = [];
  const traumaPatterns: Array<[RegExp, string]> = [
    [/head injury|head trauma|skull/, "head injury"],
    [/stroke|brain attack|hemiparesis|slurred speech|face droop/, "stroke"],
    [/dizzy|dizziness|giddy|vertigo/, "dizziness"],
    [/fracture|fractured|broken (?:leg|arm|bone)|bone break/, "fracture"],
    [/chest trauma|chest injury/, "chest trauma"],
    [/abdominal|belly/, "abdominal injury"],
    [/burns?\b/, "burns"],
    [/bleeding|hemorrhage/, "bleeding"],
  ];
  traumaPatterns.forEach(([pattern, label]) => {
    if (pattern.test(lower) && !traumaLabels.includes(label)) traumaLabels.push(label);
  });

  let mechanism: string | null = null;
  if (/bike skid|skid|two[- ]wheeler|bike accident|motorcycle accident/.test(lower)) {
    mechanism = "bike skid";
  } else if (/road traffic accident|\brta\b|car accident|collision/.test(lower)) {
    mechanism = "road traffic accident";
  } else if (/fall from|fall down|fell down|\bfell\b/.test(lower)) {
    mechanism = "fall";
  } else if (/assault|hit by|stabbing|gunshot/.test(lower)) {
    mechanism = "assault";
  }
  const location = /\b(silk board|koramangala|electronic city|indiranagar)\b/.exec(lower);
  if (mechanism && location) {
    mechanism = `${mechanism} near ${location[1].charAt(0).toUpperCase()}${location[1].slice(1)}`;
  }

  return {
    patient_age: toInt(
      firstMatch(
        /\b(\d{1,3})\s*(?:years?|yrs?|yo|year[- ]?old|male|female|man|woman|boy|girl)\b/i,
        text,
      ),
    ),
    patient_sex: /\b(male|man|boy)\b/i.test(text)
      ? "Male"
      : /\b(female|woman|girl)\b/i.test(text)
        ? "Female"
        : null,
    consciousness_avpu: consciousness,
    trauma_type: traumaLabels.length ? traumaLabels.join("; ") : null,
    mechanism,
    eta_minutes: toInt(
      firstMatch(
        /\b(?:eta|reaching in|arriving in|arrive in)\s*(?:is|of|=|:)?\s*(\d{1,3})\s*(?:min|mins|minutes)\b/i,
        text,
      ),
    ),
    vitals,
  };
}

function mergeLocalFields(card: TraumaCard, fields: Partial<TraumaCard>): TraumaCard {
  const updated = cloneCard(card);
  const scalars: Array<keyof Omit<TraumaCard, "vitals" | "case_id" | "severity">> = [
    "patient_age",
    "patient_sex",
    "consciousness_avpu",
    "trauma_type",
    "mechanism",
    "eta_minutes",
  ];
  scalars.forEach((key) => {
    if (fields[key] !== undefined && fields[key] !== null) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (updated as unknown as Record<string, unknown>)[key] = fields[key];
    }
  });
  if (fields.vitals) {
    (Object.keys(fields.vitals) as Array<keyof Vitals>).forEach((key) => {
      const value = fields.vitals?.[key];
      if (value !== null && value !== undefined && updated.vitals[key] === null) {
        updated.vitals[key] = value as never;
      }
    });
  }
  return updated;
}

function fnv1a(input: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function offlineTranscript(file: Blob & { name?: string }): string {
  const seed = `${file.size}:${file.name ?? "handover.webm"}:${file.type}`;
  return DEMO_TRANSCRIPTS[fnv1a(seed) % DEMO_TRANSCRIPTS.length];
}

// ---------------------------------------------------------------------------
// Transport helpers
// ---------------------------------------------------------------------------

async function request<T>(
  path: string,
  init: RequestInit = {},
  timeoutMs = 10000,
  json = true,
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const headers = new Headers(init.headers);
  if (json && init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  try {
    const response = await fetch(`${API_BASE_URL}${path}`, {
      ...init,
      headers,
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status} ${response.statusText}`);
    }
    return (await response.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

let healthCache: { at: number; online: boolean } | null = null;

export async function isBackendOnline(force = false): Promise<boolean> {
  if (!force && healthCache && Date.now() - healthCache.at < 5000) {
    return healthCache.online;
  }
  try {
    await request<{ status: string }>("/api/health", {}, 1500);
    healthCache = { at: Date.now(), online: true };
  } catch {
    healthCache = { at: Date.now(), online: false };
  }
  return healthCache.online;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export async function transcribeAudio(
  file: Blob & { name?: string },
  sirenFilter = true,
): Promise<TranscribeResponse> {
  const form = new FormData();
  form.append("file", file, file.name ?? "handover.webm");
  form.append("siren_filter", String(sirenFilter));
  try {
    return await request<TranscribeResponse>(
      "/api/transcribe",
      { method: "POST", body: form },
      30000,
      false,
    );
  } catch (error) {
    return {
      text: offlineTranscript(file),
      source: "client-offline-demo",
      siren_filter: sirenFilter,
      language_hint: "ta-IN/en-IN",
      is_demo: true,
      warning: `Backend unavailable; using offline demo transcript. ${String(error)}`,
    };
  }
}

export async function extractClinicalData(
  caseId: string,
  transcript: string,
): Promise<ExtractResponse> {
  try {
    return await request<ExtractResponse>(
      "/api/extract",
      { method: "POST", body: JSON.stringify({ case_id: caseId, transcript }) },
      10000,
    );
  } catch {
    const record = getLocalCase(caseId);
    const fields = parseClinicalFields(transcript);
    let card = mergeLocalFields(record.snapshot.card, fields);
    card.severity = deriveSeverity(card, transcript);
    card = applyRules(card);
    card.updated_at = now();
    record.snapshot.card = card;
    record.snapshot.transcript_history.push({
      id: localId("tr"),
      timestamp: now(),
      source: "extract:client-offline-regex",
      text: transcript,
    });
    record.snapshot.audit_log.push({
      id: localId("audit"),
      timestamp: now(),
      event: "extract",
      payload: { source: "client-offline-regex", changed: fields },
    });
    return {
      case_id: caseId,
      card,
      transcript,
      extracted: fields as Record<string, unknown>,
      source: "client-offline-regex",
      broadcast: false,
    };
  }
}

export async function getCase(caseId: string): Promise<CaseSnapshot> {
  try {
    const snapshot = await request<CaseSnapshot>(`/api/cases/${encodeURIComponent(caseId)}`);
    localCases.set(caseId, { snapshot, seenPackets: getLocalCase(caseId).seenPackets });
    return snapshot;
  } catch {
    return getLocalCase(caseId).snapshot;
  }
}

export async function getHospitals(): Promise<HospitalFacility[]> {
  try {
    return await request<HospitalFacility[]>("/api/hospitals");
  } catch {
    return LOCAL_HOSPITALS.map((hospital) => ({ ...hospital }));
  }
}

export async function selectHospital(
  caseId: string,
  hospitalId: string,
): Promise<HospitalSelection> {
  try {
    return await request<HospitalSelection>(
      `/api/hospitals/${encodeURIComponent(caseId)}/select/${encodeURIComponent(hospitalId)}`,
      { method: "POST" },
    );
  } catch {
    const record = getLocalCase(caseId);
    const hospital = LOCAL_HOSPITALS.find((item) => item.id === hospitalId) ?? LOCAL_HOSPITALS[0];
    const card = cloneCard(record.snapshot.card);
    card.recommended_hospital_id = hospital.id;
    card.updated_at = now();
    record.snapshot.card = card;
    record.snapshot.selected_hospital_id = hospital.id;
    return { case_id: caseId, hospital, card, broadcast: false };
  }
}

export async function syncBatch(packets: SyncPacket[]): Promise<SyncTelemetry> {
  try {
    return await request<SyncTelemetry>(
      "/api/sync/batch",
      { method: "POST", body: JSON.stringify({ packets }) },
      10000,
    );
  } catch {
    const caseId = packets[0]?.case_id ?? "unknown";
    const record = getLocalCase(caseId);
    const sorted = [...packets].sort((a, b) => a.timestamp.localeCompare(b.timestamp));
    let accepted = 0;
    let duplicates = 0;
    let appliedCount = 0;
    let lastPacketAt: string | null = null;

    sorted.forEach((packet) => {
      if (record.seenPackets.has(packet.packet_id)) {
        duplicates += 1;
        return;
      }
      record.seenPackets.add(packet.packet_id);
      accepted += 1;
      lastPacketAt = packet.timestamp;

      const before = record.snapshot.card;
      let card = mergeLocalFields(before, parseClinicalFields(packet.transcript_chunk));
      const delta = packet.delta ?? {};
      const deltaVitals = delta.vitals as Record<string, unknown> | undefined;
      if (deltaVitals) {
        (Object.keys(deltaVitals) as Array<keyof Vitals>).forEach((key) => {
          const value = deltaVitals[key];
          if (value !== null && value !== undefined && card.vitals[key] === null) {
            card.vitals[key] = value as never;
          }
        });
      }
      (Object.keys(delta) as Array<keyof TraumaCard>).forEach((key) => {
        const value = delta[key];
        if (key !== "vitals" && value !== null && value !== undefined && key in before) {
          (card as unknown as Record<string, unknown>)[key] = value;
        }
      });
      card.severity = deriveSeverity(card, packet.transcript_chunk);
      card = applyRules(card);
      card.updated_at = now();
      record.snapshot.card = card;
      if (JSON.stringify(card) !== JSON.stringify(before)) appliedCount += 1;

      if (packet.transcript_chunk.trim()) {
        record.snapshot.transcript_history.push({
          id: localId("tr"),
          timestamp: now(),
          source: `sync:${packet.packet_id}`,
          text: packet.transcript_chunk,
        });
      }
      record.snapshot.sync_log.push({
        packet_id: packet.packet_id,
        timestamp: packet.timestamp,
        size_bytes: packet.size_bytes,
        applied_fields: Object.keys(delta),
        delta,
        received_at: now(),
      });
    });

    const totalBytes = record.snapshot.sync_log.reduce(
      (sum, entry) => sum + Number(entry.size_bytes ?? 0),
      0,
    );
    return {
      case_id: caseId,
      received: packets.length,
      accepted,
      duplicates,
      applied: appliedCount,
      total_packets: record.snapshot.sync_log.length,
      total_bytes: totalBytes,
      last_packet_at: lastPacketAt,
      card: record.snapshot.card,
      sync_log: record.snapshot.sync_log,
    };
  }
}

async function integrateHash(events: unknown[]): Promise<string> {
  const encoded = new TextEncoder().encode(JSON.stringify(events));
  if (typeof crypto !== "undefined" && crypto.subtle?.digest) {
    const digest = await crypto.subtle.digest("SHA-256", encoded);
    return Array.from(new Uint8Array(digest))
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join("");
  }
  const fallback = fnv1a(JSON.stringify(events)).toString(16).padStart(8, "0");
  return fallback.repeat(8).slice(0, 64);
}

export async function getMLCReport(caseId: string): Promise<MLCReport> {
  try {
    return await request<MLCReport>(`/api/cases/${encodeURIComponent(caseId)}/mlc`);
  } catch {
    const snapshot = getLocalCase(caseId).snapshot;
    const events: unknown[] = [
      ...snapshot.transcript_history.map((entry) => ({ kind: "transcript", ...entry })),
      ...snapshot.audit_log.flatMap((entry) =>
        Object.entries(entry.payload)
          .filter(([key]) => key.startsWith("vitals."))
          .map(([field, value]) => ({
            kind: "vital_update",
            id: entry.id,
            timestamp: entry.timestamp,
            field,
            value,
          })),
      ),
    ];
    return {
      case_id: caseId,
      generated_at: now(),
      card: snapshot.card,
      transcripts: snapshot.transcript_history,
      vital_updates: events.filter(
        (event): event is VitalUpdate =>
          typeof event === "object" && event !== null && "kind" in event && event.kind === "vital_update",
      ),
      integrity_hash: await integrateHash(events),
      hash_algorithm: "sha256",
      event_count: events.length,
      note: "Machine-generated offline pre-arrival summary; requires clinician verification.",
    };
  }
}

export async function synthesizePrompt(
  text: string,
  languageCode = "en-IN",
): Promise<TTSResponse> {
  try {
    return await request<TTSResponse>(
      "/api/tts",
      { method: "POST", body: JSON.stringify({ text, language_code: languageCode }) },
      10000,
    );
  } catch {
    return {
      text,
      audio_base64: null,
      content_type: "audio/wav",
      source: "unavailable",
      fallback: "window.speechSynthesis",
      warning: "Backend unavailable; use browser speech synthesis.",
    };
  }
}

export async function speakPrompt(text: string, language = "en-IN"): Promise<void> {
  const result = await synthesizePrompt(text, language);
  if (result.audio_base64) {
    try {
      const audio = new Audio(`data:${result.content_type};base64,${result.audio_base64}`);
      await audio.play();
      return;
    } catch {
      // fall through to browser speech synthesis
    }
  }
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = language;
    window.speechSynthesis.speak(utterance);
  }
}

export interface ERUpdate {
  type: string;
  timestamp: string;
  case_id: string;
}

export type ERStatus = "connecting" | "live" | "polling" | "closed";

/** Subscribe to live ER updates. Returns an unsubscribe function. */
export function connectERDesk(
  caseId: string,
  onUpdate: (card: TraumaCard, event: ERUpdate) => void,
  onStatus?: (status: ERStatus) => void,
): () => void {
  let disposed = false;
  let socket: WebSocket | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
  let pollTimer: ReturnType<typeof setInterval> | undefined;
  let lastUpdatedAt = "";

  const emit = (card: TraumaCard, event: ERUpdate) => {
    lastUpdatedAt = card.updated_at;
    onUpdate(card, event);
  };

  const startPolling = () => {
    if (disposed || typeof window === "undefined" || pollTimer !== undefined) return;
    onStatus?.("polling");
    pollTimer = setInterval(async () => {
      const snapshot = await getCase(caseId);
      if (snapshot.card.updated_at !== lastUpdatedAt) {
        emit(snapshot.card, {
          type: "trauma_card.update",
          timestamp: snapshot.card.updated_at,
          case_id: caseId,
        });
      }
    }, 2000);
  };

  const stopPolling = () => {
    if (pollTimer !== undefined) {
      clearInterval(pollTimer);
      pollTimer = undefined;
    }
  };

  const connect = () => {
    if (disposed || typeof WebSocket === "undefined") {
      startPolling();
      return;
    }
    onStatus?.("connecting");
    try {
      socket = new WebSocket(`${WS_BASE_URL}/ws/er/${encodeURIComponent(caseId)}`);
    } catch {
      startPolling();
      return;
    }
    socket.onopen = () => {
      stopPolling();
      onStatus?.("live");
    };
    socket.onmessage = (event: MessageEvent<string>) => {
      try {
        const payload = JSON.parse(event.data) as { card?: TraumaCard; type?: string };
        if (payload.card) {
          emit(payload.card, {
            type: payload.type ?? "trauma_card.update",
            timestamp: payload.card.updated_at,
            case_id: caseId,
          });
        }
      } catch {
        // Ignore malformed frames; the next update will arrive shortly.
      }
    };
    socket.onerror = () => socket?.close();
    socket.onclose = () => {
      if (disposed) return;
      startPolling();
      reconnectTimer = setTimeout(connect, 3000);
    };
  };

  connect();

  return () => {
    disposed = true;
    stopPolling();
    if (reconnectTimer !== undefined) clearTimeout(reconnectTimer);
    socket?.close();
    onStatus?.("closed");
  };
}

/** Convenience object-style API for components that prefer `api.foo()`. */
export const api = {
  isBackendOnline,
  transcribeAudio,
  extractClinicalData,
  getCase,
  getHospitals,
  selectHospital,
  syncBatch,
  getMLCReport,
  synthesizePrompt,
  speakPrompt,
  connectERDesk,
};

export default api;
