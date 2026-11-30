import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  AudioLines,
  MapPin,
  Mic,
  Pause,
  Play,
  SlidersHorizontal,
  Square,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react'
import type { ZeroHandStore } from '../hooks/useZeroHandStore'
import type { TranscriptSource } from '../types/triage'
import { formatClock } from '../utils/speech'
import { Badge, Button, Card, Label, SectionHeader } from './ui'

interface SpeechAlternativeLike {
  transcript: string
}

interface SpeechResultLike {
  isFinal: boolean
  length: number
  0: SpeechAlternativeLike
}

interface SpeechResultEventLike {
  resultIndex: number
  results: ArrayLike<SpeechResultLike>
}

interface SpeechRecognitionLike {
  lang: string
  continuous: boolean
  interimResults: boolean
  maxAlternatives: number
  onresult: ((event: SpeechResultEventLike) => void) | null
  onerror: ((event: { error: string }) => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
  abort: () => void
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionLike

interface Preset {
  id: string
  title: string
  detail: string
  text: string
}

const PRESETS: Preset[] = [
  {
    id: 'tanglish-bike',
    title: 'Preset 1: Tanglish Bike Crash',
    detail: 'Two-wheeler · head hit · low BP',
    text: 'Control to St Johns, 34 year old male, two wheeler crash near Silk Board. Head hit on road, BP 90 by 60, pulse 112, SpO2 94 percent. Responding to voice, allergy to penicillin. ETA 8 minutes.',
  },
  {
    id: 'hinglish-stroke',
    title: 'Preset 2: Hinglish Stroke Alert',
    detail: 'Stroke · high BP · no allergy',
    text: '108 ambulance, 62 year old female, sudden one side weakness and slurred speech at Hosur Road. BP 180 over 100, pulse 88, oxygen saturation 96 percent, fully alert. No known allergies. ETA 6 minutes.',
  },
  {
    id: 'missing-glucose',
    title: 'Preset 3: Missing Glucose Follow-up',
    detail: 'Dizzy · glucose missing · co-pilot prompt',
    text: 'Follow up from field, 27 year old male, dizzy and unconscious episode near Airport Road. Pulse 104, SpO2 96 percent, responding to voice, no known drug allergy. Glucose reading pending. ETA 11 minutes.',
  },
]

const BAR_COUNT = 32

function idleLevels(): number[] {
  return Array.from({ length: BAR_COUNT }, () => 0.05)
}

const sourceLabel: Record<TranscriptSource, string> = {
  microphone: 'MIC',
  simulation: 'SIM',
  dispatch: 'DISPATCH',
  manual: 'MANUAL',
}

export function LiveVoiceView({ store }: { store: ZeroHandStore }) {
  const [listening, setListening] = useState(false)
  const [partial, setPartial] = useState('')
  const [levels, setLevels] = useState<number[]>(idleLevels)
  const [sirenFilter, setSirenFilter] = useState(true)
  const [micMessage, setMicMessage] = useState('MIC STANDBY · SPEECH RECOGNITION IDLE')
  const [presetRunning, setPresetRunning] = useState<string | null>(null)
  const [uploading, setUploading] = useState(false)
  const [uploadMessage, setUploadMessage] = useState('UPLOAD WAV/WEBM FOR BACKEND STT')

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null)
  const uploadRef = useRef<HTMLInputElement | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const audioContextRef = useRef<AudioContext | null>(null)
  const analyserRef = useRef<AnalyserNode | null>(null)
  const filterRef = useRef<BiquadFilterNode | null>(null)
  const frequencyDataRef = useRef<Uint8Array<ArrayBuffer> | null>(null)
  const frameRef = useRef<number | null>(null)
  const restartTimerRef = useRef<number | null>(null)
  const presetTimerRef = useRef<number | null>(null)
  const shouldListenRef = useRef(false)
  const lastPromptRef = useRef('')

  const missingPrompt = useMemo(() => {
    const { flags } = store.entities
    const needsGlucose =
      (flags.headTrauma || flags.stroke || flags.unconscious || flags.dizziness) &&
      store.vitals.bloodGlucose.value === null
    if (needsGlucose) {
      return 'Blood glucose check pending. Confirm bedside glucose now before arrival.'
    }
    if (!store.vitals.allergies.noKnownAllergies && store.vitals.allergies.values.length === 0) {
      return 'Allergy history unconfirmed. Confirm known drug allergies with the crew.'
    }
    return null
  }, [store.entities.flags, store.vitals.allergies, store.vitals.bloodGlucose.value])

  useEffect(() => {
    if (!missingPrompt) {
      lastPromptRef.current = ''
      return
    }
    if (store.muted || lastPromptRef.current === missingPrompt) return
    lastPromptRef.current = missingPrompt
    store.speak(missingPrompt)
  }, [missingPrompt, store.muted, store.speak])

  useEffect(() => {
    const node = filterRef.current
    if (!node) return
    if (sirenFilter) {
      node.type = 'highpass'
      node.frequency.value = 180
      node.Q.value = 0.7
    } else {
      node.type = 'allpass'
      node.frequency.value = 1000
    }
  }, [sirenFilter])

  const stopAudio = useCallback(() => {
    if (frameRef.current !== null) {
      window.cancelAnimationFrame(frameRef.current)
      frameRef.current = null
    }
    streamRef.current?.getTracks().forEach((track) => track.stop())
    streamRef.current = null
    analyserRef.current = null
    filterRef.current = null
    frequencyDataRef.current = null
    if (audioContextRef.current) {
      void audioContextRef.current.close()
      audioContextRef.current = null
    }
    setLevels(idleLevels())
  }, [])

  const startAudio = useCallback(async () => {
    const media = navigator.mediaDevices
    const audioWindow = window as unknown as {
      AudioContext?: typeof AudioContext
      webkitAudioContext?: typeof AudioContext
    }
    const AudioCtor = audioWindow.AudioContext ?? audioWindow.webkitAudioContext
    if (!media?.getUserMedia || !AudioCtor) {
      setMicMessage('AUDIO API UNAVAILABLE · USE SIMULATED PRESETS')
      return
    }
    try {
      const stream = await media.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
      })
      const context = new AudioCtor()
      const source = context.createMediaStreamSource(stream)
      const filter = context.createBiquadFilter()
      filter.type = sirenFilter ? 'highpass' : 'allpass'
      filter.frequency.value = sirenFilter ? 180 : 1000
      filter.Q.value = 0.7
      const analyser = context.createAnalyser()
      analyser.fftSize = 256
      analyser.smoothingTimeConstant = 0.6
      source.connect(filter)
      filter.connect(analyser)

      streamRef.current = stream
      audioContextRef.current = context
      filterRef.current = filter
      analyserRef.current = analyser
      frequencyDataRef.current = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount))
      setMicMessage('MIC LIVE · AUDIO ANALYSER ACTIVE')

      const draw = () => {
        const currentAnalyser = analyserRef.current
        const data = frequencyDataRef.current
        if (!currentAnalyser || !data) return
        currentAnalyser.getByteFrequencyData(data)
        const usableBins = Math.max(8, Math.floor(data.length * 0.45))
        const next = Array.from({ length: BAR_COUNT }, (_, index) => {
          const start = Math.floor((index / BAR_COUNT) * usableBins)
          const end = Math.max(start + 1, Math.floor(((index + 1) / BAR_COUNT) * usableBins))
          let sum = 0
          for (let bin = start; bin < end && bin < data.length; bin += 1) sum += data[bin]
          const average = sum / (end - start) / 255
          return Math.min(1, 0.06 + average * 1.35)
        })
        setLevels(next)
        frameRef.current = window.requestAnimationFrame(draw)
      }
      frameRef.current = window.requestAnimationFrame(draw)
    } catch {
      setMicMessage('MIC ACCESS DENIED · USE SIMULATED PRESETS')
    }
  }, [sirenFilter])

  const stopListening = useCallback(() => {
    shouldListenRef.current = false
    setListening(false)
    setPartial('')
    if (restartTimerRef.current !== null) {
      window.clearTimeout(restartTimerRef.current)
      restartTimerRef.current = null
    }
    recognitionRef.current?.abort()
    recognitionRef.current = null
    stopAudio()
    setMicMessage('MIC STOPPED · TRANSCRIPT HELD')
  }, [stopAudio])

  const startRecognition = useCallback(() => {
    const speechWindow = window as unknown as {
      SpeechRecognition?: SpeechRecognitionConstructor
      webkitSpeechRecognition?: SpeechRecognitionConstructor
    }
    const Ctor = speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition
    if (!Ctor) {
      setMicMessage('SPEECH API UNAVAILABLE · USE SIMULATED PRESETS')
      return
    }

    const recognition = new Ctor()
    recognition.lang = 'en-IN'
    recognition.continuous = true
    recognition.interimResults = true
    recognition.maxAlternatives = 1
    recognition.onresult = (event) => {
      let finalText = ''
      let interimText = ''
      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        const result = event.results[index]
        const transcript = result[0]?.transcript?.trim() ?? ''
        if (!transcript) continue
        if (result.isFinal) finalText += `${transcript} `
        else interimText += `${transcript} `
      }
      if (finalText.trim()) store.addTranscript(finalText.trim(), 'microphone')
      setPartial(interimText.trim())
    }
    recognition.onerror = (event) => {
      if (event.error === 'no-speech') return
      shouldListenRef.current = false
      setListening(false)
      setMicMessage(`RECOGNITION ERROR · ${event.error.toUpperCase()}`)
    }
    recognition.onend = () => {
      if (!shouldListenRef.current) return
      restartTimerRef.current = window.setTimeout(() => {
        if (shouldListenRef.current) {
          try {
            recognition.start()
          } catch {
            shouldListenRef.current = false
            setListening(false)
          }
        }
      }, 250)
    }
    recognitionRef.current = recognition
    try {
      recognition.start()
    } catch {
      setMicMessage('RECOGNITION COULD NOT START · USE SIMULATED PRESETS')
    }
  }, [store])

  const startListening = useCallback(() => {
    shouldListenRef.current = true
    setListening(true)
    setMicMessage('REQUESTING MICROPHONE ACCESS')
    void startAudio()
    startRecognition()
  }, [startAudio, startRecognition])

  const stopPreset = useCallback(() => {
    if (presetTimerRef.current !== null) {
      window.clearInterval(presetTimerRef.current)
      presetTimerRef.current = null
    }
    setPresetRunning(null)
  }, [])

  const runPreset = useCallback(
    (preset: Preset) => {
      stopPreset()
      if (listening) stopListening()
      setPresetRunning(preset.id)
      setMicMessage(`SIMULATING · ${preset.title.toUpperCase()}`)
      const words = preset.text.split(/\s+/).filter(Boolean)
      const streamId = `${preset.id}-${Date.now().toString(36)}`
      let index = 0
      presetTimerRef.current = window.setInterval(() => {
        if (index >= words.length) {
          stopPreset()
          setMicMessage('SIMULATION COMPLETE · ENTITIES EXTRACTED')
          return
        }
        store.addTranscript(words[index], 'simulation', streamId)
        index += 1
      }, 240)
    },
    [listening, stopListening, stopPreset, store],
  )

  const handleAudioUpload = useCallback(
    async (file: File) => {
      setUploading(true)
      setUploadMessage(`UPLOADING ${file.name}`)
      try {
        const result = await store.transcribeFile(file)
        setUploadMessage(
          result.warning ??
            `${result.isDemo ? 'OFFLINE DEMO' : 'TRANSCRIBED'} VIA ${result.source.toUpperCase()}`,
        )
      } catch (error) {
        setUploadMessage(`UPLOAD FAILED: ${String(error)}`)
      } finally {
        setUploading(false)
      }
    },
    [store],
  )

  useEffect(() => {
    return () => {
      shouldListenRef.current = false
      if (restartTimerRef.current !== null) window.clearTimeout(restartTimerRef.current)
      if (presetTimerRef.current !== null) window.clearInterval(presetTimerRef.current)
      recognitionRef.current?.abort()
      if (frameRef.current !== null) window.cancelAnimationFrame(frameRef.current)
      streamRef.current?.getTracks().forEach((track) => track.stop())
      if (audioContextRef.current) void audioContextRef.current.close()
    }
  }, [])

  const entityRows = [
    { label: 'AGE', value: store.entities.age !== null ? `${store.entities.age} YRS` : null, evidence: store.entities.evidence.age },
    { label: 'SEX', value: store.entities.sex ? store.entities.sex.toUpperCase() : null, evidence: store.entities.evidence.sex },
    { label: 'INJURY MECHANISM', value: store.entities.mechanism, evidence: store.entities.evidence.mechanism },
    {
      label: 'BLOOD PRESSURE',
      value:
        store.entities.bpSystolic !== null && store.entities.bpDiastolic !== null
          ? `${store.entities.bpSystolic}/${store.entities.bpDiastolic}`
          : null,
      evidence: store.entities.evidence.bloodPressure,
    },
    { label: 'PULSE', value: store.entities.heartRate !== null ? `${store.entities.heartRate} BPM` : null, evidence: store.entities.evidence.heartRate },
    { label: 'SPO2', value: store.entities.spo2 !== null ? `${store.entities.spo2}%` : null, evidence: store.entities.evidence.spo2 },
    { label: 'BLOOD GLUCOSE', value: store.entities.glucose !== null ? `${store.entities.glucose} MG/DL` : null, evidence: store.entities.evidence.glucose },
    { label: 'CONSCIOUSNESS', value: store.entities.avpu ? `AVPU ${store.entities.avpu}` : null, evidence: store.entities.evidence.avpu },
    {
      label: 'ALLERGIES',
      value: store.entities.noKnownAllergies
        ? 'NONE KNOWN'
        : store.entities.allergies.length > 0
          ? store.entities.allergies.join(', ').toUpperCase()
          : null,
      evidence: store.entities.evidence.allergies,
    },
    {
      label: 'ETA',
      value: store.entities.etaMinutes !== null ? `${store.entities.etaMinutes} MIN` : null,
      evidence: store.entities.evidence.eta,
    },
  ]

  return (
    <div className="space-y-4 p-4 md:p-6">
      <SectionHeader
        eyebrow="SPACE 01 / LIVE CAPTURE"
        title="Live Voice Triage Capture"
        description="Hands-free code-mixed speech capture with deterministic clinical extraction. No API key required."
        action={
          <>
            <Badge tone={listening ? 'normal' : 'neutral'}>
              {listening ? 'Mic active' : 'Mic idle'}
            </Badge>
            <Badge tone={store.online ? 'normal' : 'urgent'}>
              {store.online ? 'Local parser online' : 'Offline queue'}
            </Badge>
          </>
        }
      />

      {missingPrompt ? (
        <div className="flex flex-col gap-2 rounded-md border border-urgent-line bg-urgent-fill px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5">
            <AlertTriangle size={17} strokeWidth={1.75} className="mt-0.5 shrink-0 text-urgent" aria-hidden="true" />
            <div>
              <div className="text-[11px] font-bold uppercase tracking-[0.06em] text-urgent">
                MISSING CRITICAL CHECK · AUDIO PROMPT SENT
              </div>
              <div className="mt-1 text-[13px] text-ink">{missingPrompt}</div>
            </div>
          </div>
          <Button
            variant="secondary"
            icon={store.muted ? VolumeX : Volume2}
            onClick={store.toggleMute}
            className="shrink-0"
          >
            {store.muted ? 'Unmute earpiece' : 'Mute earpiece'}
          </Button>
        </div>
      ) : null}

      <Card>
        <div className="flex flex-col gap-4 border-b border-hairline p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <AudioLines size={18} strokeWidth={1.75} className="text-muted" aria-hidden="true" />
            <div>
              <Label>Amplitude monitor</Label>
              <div className="mt-1 font-mono text-[11px] tabular-nums text-muted">{micMessage}</div>
              <div className="mt-1 font-mono text-[10px] tabular-nums text-muted">
                {store.locationLabel
                  ? `SCENE FIX · ${store.locationLabel.toUpperCase()}`
                  : store.locationError ?? 'LOCATION NOT CAPTURED'}
              </div>
              <div className="mt-1 font-mono text-[10px] tabular-nums text-muted">{uploadMessage}</div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant={sirenFilter ? 'primary' : 'secondary'}
              icon={SlidersHorizontal}
              onClick={() => setSirenFilter((value) => !value)}
              aria-pressed={sirenFilter}
            >
              Siren Noise Filter: {sirenFilter ? 'On' : 'Off'}
            </Button>
            <Button
              variant="secondary"
              icon={store.muted ? VolumeX : Volume2}
              onClick={store.toggleMute}
            >
              {store.muted ? 'Audio muted' : 'Audio on'}
            </Button>
            <Button
              variant={listening ? 'danger' : 'primary'}
              icon={listening ? Square : Mic}
              onClick={listening ? stopListening : startListening}
            >
              {listening ? 'Stop mic' : 'Start mic'}
            </Button>
            <input
              ref={uploadRef}
              type="file"
              accept="audio/*"
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0]
                if (file) void handleAudioUpload(file)
                event.target.value = ''
              }}
            />
            <Button
              variant="secondary"
              icon={Upload}
              disabled={uploading}
              onClick={() => uploadRef.current?.click()}
            >
              {uploading ? 'Transcribing...' : 'Upload audio'}
            </Button>
            <Button
              variant="secondary"
              icon={MapPin}
              disabled={store.locationStatus === 'requesting'}
              onClick={() => void store.requestLocation()}
            >
              {store.locationFix ? 'Refresh location' : 'Use my location'}
            </Button>
            <Button
              variant="secondary"
              icon={Mic}
              disabled={store.micPermission === 'requesting'}
              onClick={() => void store.requestMicAccess()}
            >
              {store.micPermission === 'granted'
                ? 'Mic ready'
                : store.micPermission === 'denied'
                  ? 'Mic blocked'
                  : 'Grant mic'}
            </Button>
          </div>
        </div>

        <div className="p-4">
          <div className="flex h-24 items-end gap-[3px] overflow-hidden rounded-md border border-ink bg-inset px-3 py-2">
            {levels.map((level, index) => (
              <div
                key={index}
                aria-hidden="true"
                style={{
                  width: 2,
                  height: `${Math.max(3, Math.round(level * 68))}px`,
                  backgroundColor: '#141413',
                }}
              />
            ))}
          </div>
          <div className="mt-2 flex items-center justify-between">
            <Label>Web audio analyser · 2px monochrome bars</Label>
            <Label>{sirenFilter ? 'High-pass 180 Hz' : 'Filter bypassed'}</Label>
          </div>
          <div className="mt-1 text-[10px] leading-relaxed text-muted">
            MIC AUDIO AND GPS STAY ON-DEVICE · ONLY CLINICAL DELTA PACKETS ARE SENT
          </div>
        </div>

        <div className="border-t border-hairline p-4">
          <Label>Simulated voice presets · word-by-word parser test</Label>
          <div className="mt-3 grid gap-2 lg:grid-cols-3">
            {PRESETS.map((preset) => {
              const active = presetRunning === preset.id
              return (
                <div
                  key={preset.id}
                  className={`rounded-md border bg-surface p-3 ${active ? 'border-ink' : 'border-hairline'}`}
                >
                  <div className="text-[12px] font-semibold leading-snug text-ink">{preset.title}</div>
                  <div className="mt-1 text-[11px] leading-snug text-muted">{preset.detail}</div>
                  <Button
                    variant={active ? 'danger' : 'secondary'}
                    icon={active ? Pause : Play}
                    className="mt-3 w-full"
                    onClick={() => (active ? stopPreset() : runPreset(preset))}
                  >
                    {active ? 'Stop stream' : 'Stream to parser'}
                  </Button>
                </div>
              )
            })}
          </div>
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <div className="flex items-center justify-between border-b border-hairline px-4 py-3">
            <Label>Raw code-mixed transcript</Label>
            <span className="font-mono text-[11px] tabular-nums text-muted">
              {store.transcript.length} SEGMENTS
            </span>
          </div>
          <div className="h-[340px] overflow-y-auto bg-inset p-3">
            <div className="space-y-2">
              {store.transcript.map((entry) => (
                <div key={entry.id} className="rounded-md border border-hairline bg-surface p-3">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[10px] font-bold uppercase tracking-[0.06em] text-muted">
                      {sourceLabel[entry.source]}
                    </span>
                    <span className="font-mono text-[10px] tabular-nums text-muted">
                      {formatClock(entry.at)}
                    </span>
                  </div>
                  <p className="mt-1.5 text-[13px] leading-relaxed text-ink">{entry.text}</p>
                </div>
              ))}
            </div>
            {partial ? (
              <div className="mt-2 rounded-md border border-dashed border-muted bg-surface p-3">
                <Label>Interim · awaiting final</Label>
                <p className="mt-1 text-[13px] italic leading-relaxed text-muted">{partial}</p>
              </div>
            ) : null}
          </div>
        </Card>

        <Card>
          <div className="flex items-center justify-between border-b border-hairline px-4 py-3">
            <Label>Extracted clinical entities</Label>
            <Badge tone={store.entities.age !== null || store.entities.bpSystolic !== null ? 'normal' : 'neutral'}>
              Deterministic
            </Badge>
          </div>
          <div className="grid h-[340px] content-start gap-2 overflow-y-auto p-3 sm:grid-cols-2">
            {entityRows.map((row) => (
              <div
                key={row.label}
                className={`rounded-md border p-3 ${
                  row.value ? 'border-hairline bg-surface' : 'border-dashed border-urgent-line bg-urgent-fill'
                }`}
              >
                <Label>{row.label}</Label>
                <div
                  className={`mt-1.5 font-mono text-[14px] font-semibold tabular-nums ${
                    row.value ? 'text-ink' : 'text-urgent'
                  }`}
                >
                  {row.value ?? 'PENDING'}
                </div>
                {row.evidence ? (
                  <div className="mt-1 truncate text-[10px] text-muted" title={row.evidence}>
                    {row.evidence}
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  )
}
