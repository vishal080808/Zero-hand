import { useEffect, useState } from 'react'
import {
  Check,
  ClipboardCheck,
  Clock3,
  Radio,
  Send,
  Volume2,
} from 'lucide-react'
import { ZERO_HAND_VITAL_KEYS, type ZeroHandStore } from '../hooks/useZeroHandStore'
import type { Role, VitalKey } from '../types/triage'
import { formatClock } from '../utils/speech'
import {
  VITAL_LABELS,
  classifyVital,
  vitalConfirmed,
  vitalUnit,
  vitalValue,
  type VitalStatus,
} from '../utils/vitals'
import { Badge, Button, Card, Label, SectionHeader } from './ui'

const VITAL_KEYS: VitalKey[] = ZERO_HAND_VITAL_KEYS

const statusTone: Record<VitalStatus, 'critical' | 'urgent' | 'normal'> = {
  critical: 'critical',
  urgent: 'urgent',
  pending: 'urgent',
  normal: 'normal',
}

export function TraumaCardView({ store }: { store: ZeroHandStore }) {
  const [mode, setMode] = useState<Role>(store.role)
  const [readbackAt, setReadbackAt] = useState<string | null>(null)

  useEffect(() => {
    setMode(store.role)
  }, [store.role])

  const dark = mode === 'er'

  const changeMode = (next: Role) => {
    setMode(next)
    store.setRole(next)
  }

  const readBack = () => {
    const values = VITAL_KEYS.map((key) => {
      const unit = vitalUnit(key)
      return `${VITAL_LABELS[key]} ${vitalValue(key, store.vitals)}${unit ? ` ${unit}` : ''}`
    })
    store.speak(
      `Read back vitals for ${store.caseId}. ${values.join('. ')}. Confirm each value aloud.`,
    )
    setReadbackAt(new Date().toISOString())
  }

  return (
    <div className="space-y-4 p-4 md:p-6">
      <SectionHeader
        eyebrow="SPACE 02 / STRUCTURED HANDOVER"
        title="ER Trauma Card"
        description="Single source of truth for ambulance crew and the receiving triage desk."
        action={
          <>
            <Badge tone={store.severity === 'critical' ? 'critical' : store.severity === 'urgent' ? 'urgent' : 'normal'}>
              {store.severity} triage
            </Badge>
            {store.transmittedAt ? (
              <Badge tone="normal">
                <Check size={11} strokeWidth={1.75} aria-hidden="true" />
                Transmitted
              </Badge>
            ) : null}
          </>
        }
      />

      <Card className="p-1">
        <div className="grid grid-cols-2 gap-1">
          {(['paramedic', 'er'] as const).map((option) => {
            const active = mode === option
            return (
              <button
                key={option}
                type="button"
                onClick={() => changeMode(option)}
                className={`min-h-10 rounded-md border px-3 py-2 text-[11px] font-semibold uppercase tracking-[0.06em] transition-colors ${
                  active
                    ? 'border-ink bg-ink text-white'
                    : 'border-transparent text-muted hover:bg-inset'
                }`}
                aria-pressed={active}
              >
                {option === 'paramedic' ? 'Ambulance Crew View' : 'Receiving ER Desk Monitor'}
              </button>
            )
          })}
        </div>
      </Card>

      <div
        className={`rounded-md border shadow-none ${
          dark ? 'border-ink bg-ink text-white' : 'border-hairline bg-surface text-ink'
        }`}
      >
        <div
          className={`flex flex-col gap-4 border-b p-4 sm:flex-row sm:items-start sm:justify-between ${
            dark ? 'border-[#5C5C58]' : 'border-hairline'
          }`}
        >
          <div>
            <Label className={dark ? 'text-[#C9C9C4]' : ''}>
              {dark ? 'Receiving ER Desk Monitor' : 'Ambulance Crew View'}
            </Label>
            <div className={`mt-1 font-mono text-2xl font-semibold tabular-nums ${dark ? 'text-white' : 'text-ink'}`}>
              {store.caseId}
            </div>
            <div className={`mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] ${dark ? 'text-[#D8D8D3]' : 'text-muted'}`}>
              <span>{store.patient.age !== null ? `${store.patient.age} YRS` : 'AGE PENDING'}</span>
              <span>{store.patient.sex?.toUpperCase() ?? 'SEX PENDING'}</span>
              <span>{store.patient.mechanism ?? 'MECHANISM PENDING'}</span>
              {store.patient.location ? <span>NEAR {store.patient.location.toUpperCase()}</span> : null}
            </div>
          </div>
          <div className="flex flex-col items-start gap-2 sm:items-end">
            <div className="flex flex-wrap gap-2">
              <Badge tone={store.severity === 'critical' ? 'critical' : store.severity === 'urgent' ? 'urgent' : 'normal'}>
                {store.severity}
              </Badge>
              <Badge tone={dark ? 'dark' : 'neutral'}>
                <Clock3 size={11} strokeWidth={1.75} aria-hidden="true" />
                ETA {store.activeEtaMinutes} MIN
              </Badge>
            </div>
            <div className={`font-mono text-[11px] tabular-nums ${dark ? 'text-[#C9C9C4]' : 'text-muted'}`}>
              DESTINATION · {store.destination.name.toUpperCase()}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 p-3 md:grid-cols-3">
          {VITAL_KEYS.map((key) => {
            const status = classifyVital(key, store.vitals)
            const value = vitalValue(key, store.vitals)
            const unit = vitalUnit(key)
            const hasValue = value !== '--'
            const confirmed = vitalConfirmed(key, store.vitals)
            const border =
              status === 'critical'
                ? 'border-critical'
                : status === 'pending'
                  ? 'border-dashed border-urgent-line'
                  : dark
                    ? 'border-[#5C5C58]'
                    : 'border-hairline'

            return (
              <div
                key={key}
                className={`flex min-h-[118px] flex-col justify-between rounded-md border bg-surface p-3 shadow-none ${border}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted">
                    {VITAL_LABELS[key]}
                  </span>
                  <Badge tone={statusTone[status]}>{status}</Badge>
                </div>
                <div>
                  <div className="break-words font-mono text-[22px] font-semibold tabular-nums leading-tight text-ink md:text-[24px]">
                    {value}
                  </div>
                  <div className="mt-1 flex items-center justify-between gap-2">
                    <span className="font-mono text-[10px] tabular-nums text-muted">
                      {unit || (hasValue ? 'CLASSIFICATION' : 'AWAITING INPUT')}
                    </span>
                    {hasValue && !confirmed ? (
                      <span className="text-[10px] font-bold uppercase tracking-[0.06em] text-urgent">
                        Pending
                      </span>
                    ) : null}
                    {hasValue && !confirmed ? (
                      <button
                        type="button"
                        onClick={() => store.confirmVital(key)}
                        className="rounded-md border border-urgent-line bg-urgent-fill px-2 py-1 text-[10px] font-bold uppercase tracking-[0.06em] text-urgent hover:bg-[#FDE7A0]"
                      >
                        Confirm
                      </button>
                    ) : null}
                  </div>
                </div>
              </div>
            )
          })}
        </div>

        <div
          className={`grid gap-3 border-t p-4 sm:grid-cols-2 ${
            dark ? 'border-[#5C5C58]' : 'border-hairline'
          }`}
        >
          <div className={`rounded-md border p-3 ${dark ? 'border-[#5C5C58]' : 'border-hairline bg-inset'}`}>
            <Label className={dark ? 'text-[#C9C9C4]' : ''}>Read-back status</Label>
            <div className={`mt-1 font-mono text-[12px] tabular-nums ${dark ? 'text-white' : 'text-ink'}`}>
              {readbackAt ? `LAST READ-BACK ${formatClock(readbackAt)}` : 'NOT READ BACK'}
            </div>
            <Button
              variant={dark ? 'secondary' : 'primary'}
              icon={Volume2}
              className="mt-3 w-full"
              onClick={readBack}
            >
              Read Back Vitals via Earpiece
            </Button>
          </div>

          <div className={`rounded-md border p-3 ${dark ? 'border-[#5C5C58]' : 'border-hairline bg-inset'}`}>
            <Label className={dark ? 'text-[#C9C9C4]' : ''}>ER transmission</Label>
            <div className={`mt-1 font-mono text-[12px] tabular-nums ${dark ? 'text-white' : 'text-ink'}`}>
              {store.transmittedAt ? `SENT ${formatClock(store.transmittedAt)}` : 'AWAITING TRANSMISSION'}
            </div>
            <Button
              variant={dark ? 'secondary' : 'primary'}
              icon={store.transmittedAt ? ClipboardCheck : Send}
              className="mt-3 w-full"
              onClick={store.transmitCard}
            >
              {store.transmittedAt ? 'Transmit Card to ER Again' : 'Transmit Card to ER'}
            </Button>
            {!store.online ? (
              <div className="mt-2 text-[10px] font-semibold uppercase tracking-[0.06em] text-urgent">
                Offline · card queued locally
              </div>
            ) : null}
          </div>
        </div>
      </div>

      <Card>
        <div className="flex items-center gap-2 border-b border-hairline px-4 py-3">
          <Radio size={15} strokeWidth={1.75} className="text-muted" aria-hidden="true" />
          <Label>Handover narrative</Label>
        </div>
        <div className="p-4 text-[13px] leading-relaxed text-ink">
          {store.entities.mechanism ? `${store.entities.mechanism}. ` : ''}
          {store.patient.location ? `Incident near ${store.patient.location}. ` : ''}
          {store.entities.avpu ? `AVPU ${store.entities.avpu} on assessment. ` : ''}
          {store.vitals.allergies.noKnownAllergies
            ? 'No known allergies reported. '
            : store.vitals.allergies.values.length > 0
              ? `Known allergies: ${store.vitals.allergies.values.join(', ')}. `
              : 'Allergy history pending. '}
          {store.vitals.bloodGlucose.value === null
            ? 'Bedside glucose check pending.'
            : `Bedside glucose ${store.vitals.bloodGlucose.value} mg/dL.`}
        </div>
      </Card>
    </div>
  )
}
