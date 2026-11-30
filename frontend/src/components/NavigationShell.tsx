import type { ReactNode } from 'react'
import {
  ClipboardList,
  Clock3,
  FileClock,
  MapPin,
  Mic,
  Radio,
  RefreshCw,
  Wifi,
  WifiOff,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { ZeroHandStore } from '../hooks/useZeroHandStore'
import type { Severity, ViewId } from '../types/triage'
import { formatDuration } from '../utils/speech'
import { JudgeDemoButton } from './JudgeDemoButton'
import { Badge, Label } from './ui'

interface TabDefinition {
  id: ViewId
  label: string
  shortLabel: string
  icon: LucideIcon
}

const TABS: TabDefinition[] = [
  { id: 'voice', label: 'Live Voice', shortLabel: 'Voice', icon: Mic },
  { id: 'card', label: 'Trauma Card', shortLabel: 'Card', icon: ClipboardList },
  { id: 'route', label: 'Hospital Route', shortLabel: 'Route', icon: MapPin },
  { id: 'log', label: 'Handover Log', shortLabel: 'Log', icon: FileClock },
]

const severityTone: Record<Severity, 'critical' | 'urgent' | 'normal'> = {
  critical: 'critical',
  urgent: 'urgent',
  normal: 'normal',
}

function RoleSwitcher({ store, compact = false }: { store: ZeroHandStore; compact?: boolean }) {
  return (
    <div className="inline-flex rounded-md border border-hairline bg-surface p-0.5">
      {(['paramedic', 'er'] as const).map((option) => {
        const active = store.role === option
        return (
          <button
            key={option}
            type="button"
            onClick={() => store.setRole(option)}
            className={`min-h-7 rounded-md px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.06em] transition-colors ${
              active ? 'bg-ink text-white' : 'text-muted hover:bg-inset'
            }`}
            aria-pressed={active}
          >
            {option === 'paramedic' ? (compact ? 'Crew' : 'Paramedic') : compact ? 'ER Desk' : 'ER Desk'}
          </button>
        )
      })}
    </div>
  )
}

export function NavigationShell({
  store,
  children,
}: {
  store: ZeroHandStore
  children: ReactNode
}) {
  return (
    <div className="min-h-screen bg-canvas font-sans text-ink">
      <aside className="no-print fixed inset-y-0 left-0 z-40 hidden w-[220px] flex-col border-r border-hairline bg-surface md:flex">
        <div className="flex h-16 items-center gap-2.5 border-b border-hairline px-5">
          <div className="flex h-8 w-8 items-center justify-center rounded-md border border-ink bg-ink text-white">
            <Radio size={18} strokeWidth={1.75} aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <div className="text-[15px] font-bold leading-none tracking-[-0.02em]">ZEROHAND</div>
            <div className="mt-1 text-[9px] font-semibold uppercase tracking-[0.12em] text-muted">
              Clinical Handover
            </div>
          </div>
        </div>

        <nav className="flex-1 space-y-1 px-3 py-4" aria-label="Primary navigation">
          {TABS.map((tab) => {
            const active = store.activeView === tab.id
            const Icon = tab.icon
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => store.setActiveView(tab.id)}
                className={`flex w-full items-center gap-3 rounded-md border px-3 py-3 text-left text-[13px] font-medium transition-colors ${
                  active
                    ? 'border-ink bg-inset text-ink'
                    : 'border-transparent text-muted hover:bg-inset hover:text-ink'
                }`}
                aria-current={active ? 'page' : undefined}
              >
                <Icon size={17} strokeWidth={1.75} aria-hidden="true" />
                <span className="flex-1">{tab.label}</span>
                {active ? <span className="h-1.5 w-1.5 rounded-full bg-ink" /> : null}
              </button>
            )
          })}
        </nav>

        <div className="border-t border-hairline p-4">
          <Label>Session link</Label>
          <div className="mt-2 flex items-center gap-2 text-[12px] font-medium">
            {store.online ? (
              <Wifi size={15} strokeWidth={1.75} aria-hidden="true" />
            ) : (
              <WifiOff size={15} strokeWidth={1.75} aria-hidden="true" />
            )}
            {store.online ? 'Network online' : 'Dead-zone mode'}
          </div>
          <div className="mt-3 font-mono text-[11px] tabular-nums text-muted">
            {store.packets.filter((packet) => packet.status !== 'synced').length} PENDING PACKETS
          </div>
          <div className="mt-2 flex items-start gap-2 text-[11px] leading-snug text-muted">
            <MapPin size={13} strokeWidth={1.75} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span className="truncate">
              {store.locationLabel ??
                (store.locationStatus === 'requesting' ? 'LOCATING SCENE...' : 'GPS NOT CAPTURED')}
            </span>
          </div>
        </div>
      </aside>

      <div className="md:pl-[220px]">
        <header className="no-print sticky top-0 z-30 border-b border-hairline bg-canvas">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 md:px-6">
            <div className="flex items-center gap-2.5">
              <Label>Case ID</Label>
              <span className="font-mono text-[13px] font-semibold tabular-nums text-ink">
                {store.caseId}
              </span>
            </div>
            <div className="h-5 w-px bg-hairline" />
            <div className="flex items-center gap-2">
              <Clock3 size={14} strokeWidth={1.75} className="text-muted" aria-hidden="true" />
              <div>
                <Label>Golden hour elapsed</Label>
                <div className="font-mono text-[13px] font-semibold tabular-nums leading-tight text-ink">
                  {formatDuration(store.elapsedMs)}
                </div>
              </div>
            </div>
            <div className="h-5 w-px bg-hairline" />
            <Badge tone={severityTone[store.severity]}>{store.severity}</Badge>
            <div className="ml-auto flex items-center gap-2">
              <JudgeDemoButton store={store} />
              <div className="hidden lg:block">
                <Label>View as</Label>
              </div>
              <div className="hidden md:block">
                <RoleSwitcher store={store} />
              </div>
              <div className="md:hidden">
                <RoleSwitcher store={store} compact />
              </div>
            </div>
          </div>
        </header>

        <main className="pb-[80px] md:pb-0">{children}</main>
      </div>

      <nav
        className="no-print fixed inset-x-0 bottom-0 z-40 h-16 border-t border-hairline bg-surface md:hidden"
        aria-label="Mobile navigation"
      >
        <div className="grid h-full grid-cols-4">
          {TABS.map((tab) => {
            const active = store.activeView === tab.id
            const Icon = tab.icon
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => store.setActiveView(tab.id)}
                className={`flex h-full flex-col items-center justify-center gap-1 border-r border-hairline text-[10px] font-semibold uppercase tracking-[0.06em] last:border-r-0 ${
                  active ? 'bg-inset text-ink' : 'text-muted'
                }`}
                aria-current={active ? 'page' : undefined}
              >
                <Icon size={17} strokeWidth={1.75} aria-hidden="true" />
                {tab.shortLabel}
              </button>
            )
          })}
        </div>
      </nav>

      <div className="no-print fixed bottom-[76px] right-4 z-30 hidden md:block">
        <button
          type="button"
          onClick={() => store.setActiveView('log')}
          className="inline-flex items-center gap-2 rounded-md border border-hairline bg-surface px-3 py-2 text-[10px] font-semibold uppercase tracking-[0.06em] text-muted shadow-none hover:bg-inset"
        >
          <RefreshCw size={13} strokeWidth={1.75} aria-hidden="true" />
          {store.online ? 'Sync ready' : 'Queue active'}
        </button>
      </div>
    </div>
  )
}
