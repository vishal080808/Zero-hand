import { useMemo, useState } from 'react'
import {
  AlertTriangle,
  BedDouble,
  Check,
  Clock3,
  MapPin,
  Navigation,
  Radio,
  ScanLine,
  Users,
} from 'lucide-react'
import { HOSPITALS } from '../data/facilities'
import type { ZeroHandStore } from '../hooks/useZeroHandStore'
import type { HospitalFacility } from '../types/triage'
import { Badge, Button, Card, Label, SectionHeader } from './ui'

function statusTone(status: HospitalFacility['status']) {
  if (status === 'ready') return 'normal' as const
  if (status === 'limited') return 'urgent' as const
  return 'critical' as const
}

export function HospitalRouteView({ store }: { store: ZeroHandStore }) {
  const [alertedId, setAlertedId] = useState<string | null>(null)

  const routing = useMemo(() => {
    const needsNeuro = store.entities.flags.headTrauma || store.entities.flags.stroke
    const needsIcu = store.entities.flags.criticalICU || store.severity === 'critical'
    const nearest = [...HOSPITALS].sort((a, b) => a.distanceKm - b.distanceKm)[0]
    const lacksNeuro = needsNeuro && (!nearest.ctScanner || !nearest.neuroTeam)
    const lacksIcu = needsIcu && nearest.icuBeds === 0
    return {
      needsNeuro,
      needsIcu,
      nearest,
      showDiversion: lacksNeuro || lacksIcu,
      reason: lacksNeuro
        ? 'No CT scanner / neuro team at the nearest stabilisation point.'
        : lacksIcu
          ? 'No ICU bed available at the nearest stabilisation point.'
          : '',
    }
  }, [store.entities.flags, store.severity])

  const selectFacility = (facility: HospitalFacility) => {
    store.selectHospital(facility.id)
    setAlertedId(facility.id)
    store.speak(
      `Destination alert sent to ${facility.name}. Estimated arrival ${facility.etaMinutes} minutes.`,
    )
  }

  return (
    <div className="space-y-4 p-4 md:p-6">
      <SectionHeader
        eyebrow="SPACE 03 / ROUTING"
        title="Smart Hospital Routing & Diversion"
        description="Capacity-aware destination selection for Bengaluru emergency facilities."
        action={
          <>
            <Badge tone={store.locationFix ? 'normal' : 'neutral'}>
              <MapPin size={11} strokeWidth={1.75} aria-hidden="true" />
              {store.locationFix ? 'GPS scene fix' : 'GPS pending'}
            </Badge>
            <Badge tone={store.online ? 'normal' : 'urgent'}>
              {store.online ? 'Capacity feed live' : 'Cached capacity'}
            </Badge>
            <Badge tone="dark">
              <Clock3 size={11} strokeWidth={1.75} aria-hidden="true" />
              ETA {store.activeEtaMinutes} MIN
            </Badge>
          </>
        }
      />

      {routing.showDiversion ? (
        <div className="rounded-md border border-critical-line bg-critical-fill p-4">
          <div className="flex items-start gap-3">
            <AlertTriangle size={18} strokeWidth={1.75} className="mt-0.5 shrink-0 text-critical" aria-hidden="true" />
            <div className="min-w-0">
              <div className="text-[11px] font-bold uppercase tracking-[0.06em] text-critical">
                Diversion alert · nearest facility not matched to need
              </div>
              <p className="mt-1 text-[13px] leading-relaxed text-ink">
                {routing.nearest.name} is {routing.nearest.distanceKm} km away but {routing.reason}
                {' '}Route to a capability-matched centre below.
              </p>
            </div>
          </div>
        </div>
      ) : null}

      <Card>
        <div className="grid gap-4 border-b border-hairline p-4 sm:grid-cols-3">
          <div>
            <Label>Active destination</Label>
            <div className="mt-1 text-[14px] font-semibold leading-snug text-ink">
              {store.destination.name}
            </div>
            <div className="mt-1 text-[11px] text-muted">{store.destination.area}</div>
          </div>
          <div>
            <Label>Route ETA</Label>
            <div className="mt-1 font-mono text-[22px] font-semibold tabular-nums text-ink">
              {store.activeEtaMinutes} MIN
            </div>
            <div className="mt-1 font-mono text-[11px] tabular-nums text-muted">
              {store.destination.distanceKm.toFixed(1)} KM FROM SCENE
            </div>
          </div>
          <div>
            <Label>Capability match</Label>
            <div className="mt-2 flex flex-wrap gap-2">
              <Badge tone={store.destination.ctScanner ? 'normal' : 'critical'}>
                <ScanLine size={11} strokeWidth={1.75} aria-hidden="true" />
                CT {store.destination.ctScanner ? 'YES' : 'NO'}
              </Badge>
              <Badge tone={store.destination.icuBeds > 0 ? 'normal' : 'critical'}>
                <BedDouble size={11} strokeWidth={1.75} aria-hidden="true" />
                ICU {store.destination.icuBeds}
              </Badge>
              <Badge tone={store.destination.traumaTeam ? 'normal' : 'urgent'}>
                <Users size={11} strokeWidth={1.75} aria-hidden="true" />
                TRAUMA {store.destination.traumaTeam ? 'YES' : 'NO'}
              </Badge>
            </div>
          </div>
        </div>

        <div className="hidden overflow-x-auto lg:block">
          <table className="w-full border-collapse text-left">
            <thead className="bg-inset">
              <tr>
                {['Facility', 'Distance / ETA', 'ICU Beds', 'CT Scanner', 'Trauma Team', 'Status', 'Action'].map(
                  (heading) => (
                    <th
                      key={heading}
                      scope="col"
                      className="border-b border-hairline px-4 py-3 text-[11px] font-semibold uppercase tracking-[0.06em] text-muted"
                    >
                      {heading}
                    </th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {HOSPITALS.map((facility) => {
                const active = facility.id === store.destination.id
                return (
                  <tr
                    key={facility.id}
                    className={`border-b border-hairline last:border-b-0 ${active ? 'bg-inset' : 'bg-surface'}`}
                  >
                    <td className="px-4 py-3 align-top">
                      <div className="flex items-start gap-2">
                        <MapPin size={15} strokeWidth={1.75} className="mt-0.5 shrink-0 text-muted" aria-hidden="true" />
                        <div>
                          <div className="text-[13px] font-semibold text-ink">{facility.name}</div>
                          <div className="mt-0.5 text-[11px] text-muted">{facility.area}</div>
                        </div>
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 align-top font-mono text-[12px] tabular-nums text-ink">
                      {facility.distanceKm.toFixed(1)} KM / {facility.etaMinutes} MIN
                    </td>
                    <td className="px-4 py-3 align-top font-mono text-[13px] tabular-nums text-ink">
                      {facility.icuBeds}
                    </td>
                    <td className="px-4 py-3 align-top font-mono text-[12px] text-ink">
                      {facility.ctScanner ? 'YES' : 'NO'}
                    </td>
                    <td className="px-4 py-3 align-top font-mono text-[12px] text-ink">
                      {facility.traumaTeam ? 'YES' : 'NO'}
                    </td>
                    <td className="px-4 py-3 align-top">
                      <Badge tone={statusTone(facility.status)}>{facility.status}</Badge>
                    </td>
                    <td className="px-4 py-3 align-top">
                      <Button
                        variant={active ? 'success' : 'secondary'}
                        icon={alertedId === facility.id ? Check : Navigation}
                        onClick={() => selectFacility(facility)}
                      >
                        {active ? 'Active · Re-alert' : 'Select & Alert'}
                      </Button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>

        <div className="grid gap-2 p-3 lg:hidden">
          {HOSPITALS.map((facility) => {
            const active = facility.id === store.destination.id
            return (
              <div
                key={facility.id}
                className={`rounded-md border p-3 shadow-none ${active ? 'border-ink bg-inset' : 'border-hairline bg-surface'}`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-[13px] font-semibold text-ink">{facility.name}</div>
                    <div className="mt-0.5 text-[11px] text-muted">{facility.area}</div>
                  </div>
                  <Badge tone={statusTone(facility.status)}>{facility.status}</Badge>
                </div>
                <div className="mt-3 grid grid-cols-3 gap-2 font-mono text-[11px] tabular-nums text-muted">
                  <div>
                    <Label>Distance / ETA</Label>
                    <div className="mt-1 text-ink">{facility.distanceKm.toFixed(1)} KM / {facility.etaMinutes} MIN</div>
                  </div>
                  <div>
                    <Label>ICU Beds</Label>
                    <div className="mt-1 text-ink">{facility.icuBeds}</div>
                  </div>
                  <div>
                    <Label>CT / Team</Label>
                    <div className="mt-1 text-ink">{facility.ctScanner ? 'YES' : 'NO'} / {facility.traumaTeam ? 'YES' : 'NO'}</div>
                  </div>
                </div>
                <Button
                  variant={active ? 'success' : 'secondary'}
                  icon={alertedId === facility.id ? Check : Navigation}
                  className="mt-3 w-full"
                  onClick={() => selectFacility(facility)}
                >
                  {active ? 'Active · Re-alert' : 'Select & Alert'}
                </Button>
              </div>
            )
          })}
        </div>
      </Card>

      <Card>
        <div className="flex items-center gap-2 border-b border-hairline px-4 py-3">
          <Radio size={15} strokeWidth={1.75} className="text-muted" aria-hidden="true" />
          <Label>Route note</Label>
        </div>
        <p className="p-4 text-[13px] leading-relaxed text-ink">{store.destination.note}</p>
      </Card>
    </div>
  )
}
