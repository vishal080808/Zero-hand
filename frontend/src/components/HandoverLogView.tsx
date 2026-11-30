import { useState } from 'react'
import {
  Check,
  Cloud,
  CloudOff,
  Copy,
  FileJson,
  Printer,
  ShieldCheck,
  WifiOff,
} from 'lucide-react'
import type { ZeroHandStore } from '../hooks/useZeroHandStore'
import type { PacketStatus } from '../types/triage'
import { mapsUrl } from '../utils/geolocation'
import { formatClock } from '../utils/speech'
import { Badge, Button, Card, Label, SectionHeader } from './ui'

const packetTone: Record<PacketStatus, 'urgent' | 'normal'> = {
  queued: 'urgent',
  syncing: 'urgent',
  synced: 'normal',
}

export function HandoverLogView({ store }: { store: ZeroHandStore }) {
  const [copied, setCopied] = useState(false)
  const [nurseName, setNurseName] = useState('')

  const copyJson = async () => {
    const payload = JSON.stringify(store.receipt, null, 2)
    try {
      await navigator.clipboard.writeText(payload)
    } catch {
      const textarea = document.createElement('textarea')
      textarea.value = payload
      textarea.style.position = 'fixed'
      textarea.style.opacity = '0'
      document.body.appendChild(textarea)
      textarea.select()
      document.execCommand('copy')
      document.body.removeChild(textarea)
    }
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1800)
  }

  const pendingCount = store.packets.filter((packet) => packet.status !== 'synced').length
  const syncedCount = store.packets.filter((packet) => packet.status === 'synced').length

  return (
    <div className="space-y-4 p-4 md:p-6">
      <div className="no-print">
        <SectionHeader
          eyebrow="SPACE 04 / HANDOVER RECORD"
          title="Offline Sync Queue & MLC Receipt"
          description="Dead-zone-safe micro-packets and a printable medico-legal handover record."
          action={
            <>
              <Badge tone={store.online ? 'normal' : 'urgent'}>
                {store.online ? 'Online' : 'Dead zone'}
              </Badge>
              <Badge tone={pendingCount > 0 ? 'urgent' : 'neutral'}>
                {pendingCount} pending / {syncedCount} synced
              </Badge>
            </>
          }
        />
      </div>

      <Card className="no-print">
        <div className="flex flex-col gap-4 border-b border-hairline p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            {store.online ? (
              <Cloud size={18} strokeWidth={1.75} className="mt-0.5 text-success" aria-hidden="true" />
            ) : (
              <CloudOff size={18} strokeWidth={1.75} className="mt-0.5 text-urgent" aria-hidden="true" />
            )}
            <div>
              <div className="text-[13px] font-semibold text-ink">
                Simulate Highway Dead-Zone (Offline)
              </div>
              <div className="mt-1 text-[12px] leading-relaxed text-muted">
                {store.online
                  ? 'New voice extractions transmit immediately. Toggle offline to queue compressed micro-packets.'
                  : 'New extractions queue locally as < 2 KB packets. Reconnect to flush with simulated latency.'}
              </div>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={!store.online}
            onClick={() => store.setOnline(!store.online)}
            className={`flex min-h-10 shrink-0 items-center gap-3 rounded-md border px-3 py-2 text-[11px] font-bold uppercase tracking-[0.06em] shadow-none ${
              store.online
                ? 'border-hairline bg-surface text-muted'
                : 'border-urgent-line bg-urgent-fill text-urgent'
            }`}
          >
            <span
              className={`relative inline-flex h-4 w-8 items-center rounded-md border ${
                store.online ? 'border-hairline bg-inset' : 'border-urgent bg-urgent'
              }`}
            >
              <span
                className={`absolute h-2.5 w-2.5 rounded-sm bg-white transition-all ${
                  store.online ? 'left-0.5' : 'left-[18px]'
                }`}
              />
            </span>
            {store.online ? 'Go offline' : 'Reconnect & flush'}
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] border-collapse text-left">
            <thead className="bg-inset">
              <tr>
                {['Packet ID', 'Created', 'Size', 'Status', 'Contents'].map((heading) => (
                  <th
                    key={heading}
                    scope="col"
                    className="border-b border-hairline px-4 py-3 text-[11px] font-semibold uppercase tracking-[0.06em] text-muted"
                  >
                    {heading}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {store.packets.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center">
                    <Label>No packets queued in this session</Label>
                  </td>
                </tr>
              ) : (
                store.packets.map((packet) => (
                  <tr key={packet.id} className="border-b border-hairline last:border-b-0">
                    <td className="px-4 py-3 font-mono text-[11px] tabular-nums text-ink">
                      {packet.id.toUpperCase()}
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] tabular-nums text-muted">
                      {formatClock(packet.createdAt)}
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] tabular-nums text-ink">
                      {packet.sizeBytes} B
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={packetTone[packet.status]}>{packet.status}</Badge>
                    </td>
                    <td className="px-4 py-3 text-[12px] text-muted">{packet.summary}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-center gap-3 border-t border-hairline px-4 py-3">
          <Badge tone="neutral">Compressed JSON</Badge>
          <span className="font-mono text-[11px] tabular-nums text-muted">
            ALL PACKETS &lt; 2048 BYTES
          </span>
          {store.packets.some((packet) => packet.status === 'syncing') ? (
            <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-urgent">
              Flushing queue with simulated latency
            </span>
          ) : null}
        </div>
      </Card>

      <Card id="mlc-receipt" className="print-target">
        <div className="flex flex-col gap-3 border-b border-hairline px-4 py-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <Label>Medico-legal handover receipt</Label>
            <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-ink">
              {store.caseId}
            </div>
            <div className="mt-1 text-[12px] text-muted">
              Generated {formatClock(store.receipt.generatedAt)} · Case hash{' '}
              <span className="font-mono tabular-nums text-ink">{store.receipt.caseHash}</span>
            </div>
          </div>
          <div className="no-print flex flex-wrap gap-2">
            <Button variant="secondary" icon={copied ? Check : Copy} onClick={copyJson}>
              {copied ? 'JSON copied' : 'Copy JSON'}
            </Button>
            <Button variant="primary" icon={Printer} onClick={() => window.print()}>
              Print / Save PDF
            </Button>
          </div>
        </div>

        <div className="grid gap-4 border-b border-hairline p-4 sm:grid-cols-3">
          <div>
            <Label>Patient summary</Label>
            <div className="mt-1 text-[13px] font-medium text-ink">{store.receipt.patientSummary}</div>
          </div>
          <div>
            <Label>Destination</Label>
            <div className="mt-1 text-[13px] font-medium text-ink">{store.receipt.destination}</div>
          </div>
          <div>
            <Label>Arrival ETA / transmission</Label>
            <div className="mt-1 font-mono text-[13px] tabular-nums text-ink">
              {store.activeEtaMinutes} MIN · {store.transmittedAt ? formatClock(store.transmittedAt) : 'PENDING'}
            </div>
          </div>
          <div>
            <Label>Scene location</Label>
            <div className="mt-1 text-[12px] leading-snug text-ink">
              {store.locationLabel ?? 'NOT CAPTURED'}
            </div>
            {store.locationFix ? (
              <a
                href={mapsUrl(store.locationFix)}
                target="_blank"
                rel="noreferrer"
                className="no-print mt-1 inline-block text-[10px] font-semibold uppercase tracking-[0.06em] text-muted underline"
              >
                Open in maps
              </a>
            ) : null}
          </div>
        </div>

        <div className="grid gap-4 p-4 lg:grid-cols-2">
          <div>
            <Label>Timestamped clinical log</Label>
            <div className="mt-2 max-h-[280px] overflow-y-auto rounded-md border border-hairline">
              <table className="w-full border-collapse text-left">
                <thead className="bg-inset">
                  <tr>
                    <th className="border-b border-hairline px-3 py-2 text-[10px] font-semibold uppercase tracking-[0.06em] text-muted">
                      Time
                    </th>
                    <th className="border-b border-hairline px-3 py-2 text-[10px] font-semibold uppercase tracking-[0.06em] text-muted">
                      Entry
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {store.receipt.log.map((entry) => (
                    <tr key={`${entry.at}-${entry.text.slice(0, 12)}`} className="border-b border-hairline last:border-b-0">
                      <td className="whitespace-nowrap px-3 py-2 font-mono text-[10px] tabular-nums text-muted">
                        {formatClock(entry.at)}
                      </td>
                      <td className="px-3 py-2 text-[11px] leading-relaxed text-ink">
                        <span className="mr-1.5 font-semibold uppercase text-muted">{entry.source}</span>
                        {entry.text}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div>
            <Label>Vital history</Label>
            <div className="mt-2 max-h-[280px] overflow-y-auto rounded-md border border-hairline">
              <table className="w-full border-collapse text-left">
                <thead className="bg-inset">
                  <tr>
                    <th className="border-b border-hairline px-3 py-2 text-[10px] font-semibold uppercase tracking-[0.06em] text-muted">
                      Time
                    </th>
                    <th className="border-b border-hairline px-3 py-2 text-[10px] font-semibold uppercase tracking-[0.06em] text-muted">
                      Field
                    </th>
                    <th className="border-b border-hairline px-3 py-2 text-[10px] font-semibold uppercase tracking-[0.06em] text-muted">
                      Value
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {store.receipt.vitalHistory.map((entry) => (
                    <tr key={entry.id} className="border-b border-hairline last:border-b-0">
                      <td className="whitespace-nowrap px-3 py-2 font-mono text-[10px] tabular-nums text-muted">
                        {formatClock(entry.at)}
                      </td>
                      <td className="px-3 py-2 text-[10px] font-semibold uppercase tracking-[0.06em] text-muted">
                        {entry.label}
                      </td>
                      <td className="px-3 py-2 font-mono text-[11px] tabular-nums text-ink">
                        {entry.value}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <div className="grid gap-4 border-t border-hairline p-4 sm:grid-cols-2">
          <div>
            <Label>Sync state</Label>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Badge tone={store.online ? 'normal' : 'urgent'}>
                <WifiOff size={11} strokeWidth={1.75} aria-hidden="true" />
                {store.online ? 'Online' : 'Queued locally'}
              </Badge>
              <Badge tone="neutral">
                <FileJson size={11} strokeWidth={1.75} aria-hidden="true" />
                {store.packets.length} packets
              </Badge>
            </div>
          </div>

          <div className="no-print">
            <Label>Nurse sign-off confirmation</Label>
            {store.nurseSignOff?.confirmed ? (
              <div className="mt-2 flex items-center gap-2 text-[12px] font-semibold text-success">
                <ShieldCheck size={15} strokeWidth={1.75} aria-hidden="true" />
                CONFIRMED · {store.nurseSignOff.name.toUpperCase()} · {formatClock(store.nurseSignOff.at)}
              </div>
            ) : (
              <div className="mt-2 flex flex-col gap-2 sm:flex-row">
                <input
                  value={nurseName}
                  onChange={(event) => setNurseName(event.target.value)}
                  placeholder="Receiving nurse name"
                  aria-label="Receiving nurse name"
                  className="min-h-9 flex-1 rounded-md border border-hairline bg-surface px-3 text-[12px] text-ink outline-none placeholder:text-muted focus:border-ink"
                />
                <Button
                  variant="success"
                  icon={Check}
                  disabled={!nurseName.trim()}
                  onClick={() => store.confirmNurseSignOff(nurseName)}
                >
                  Confirm sign-off
                </Button>
              </div>
            )}
          </div>
        </div>

        <div className="border-t border-hairline px-4 py-3 text-[10px] uppercase tracking-[0.06em] text-muted">
          Generated by ZeroHand · Offline-first clinical handover · Retain with patient record
        </div>
      </Card>
    </div>
  )
}
