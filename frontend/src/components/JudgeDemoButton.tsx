import { useCallback, useRef, useState } from 'react'
import { ChevronDown, Play, Square } from 'lucide-react'
import type { ZeroHandStore } from '../hooks/useZeroHandStore'
import { Button } from './ui'

interface DemoScript {
  id: string
  label: string
  text: string
  hospitalId: string
  summary: string
}

const DEMOS: DemoScript[] = [
  {
    id: 'tanglish',
    label: 'Tanglish',
    text: 'Control to St Johns, 45 year old male, bike skid near Silk Board, left leg fracture, BP 90 by 60 irukku, dizzy, ETA 8 minutes.',
    hospitalId: 'st-johns',
    summary: 'Tanglish handover complete.',
  },
  {
    id: 'kanadish',
    label: 'Kanadish',
    text: 'Control to Manipal, 52 year old male, two wheeler crash near Silk Board, left hand fracture, BP 88 by 56, dizzy, SpO2 93 percent, ETA 7 minutes.',
    hospitalId: 'manipal-old-airport',
    summary: 'Kanadish handover complete.',
  },
  {
    id: 'malayalish',
    label: 'Malayalish',
    text: 'Control to St Johns, 38 year old female, bike skid near Silk Board, head injury, BP 86 by 54, pulse 118, SpO2 92 percent, unresponsive, allergic to penicillin, ETA 6 minutes.',
    hospitalId: 'st-johns',
    summary: 'Malayalish critical handover complete.',
  },
]

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms))
}

/** Dropdown of code-mix demos: voice -> card -> routing -> MLC receipt. */
export function JudgeDemoButton({ store }: { store: ZeroHandStore }) {
  const [open, setOpen] = useState(false)
  const [runningId, setRunningId] = useState<string | null>(null)
  const cancelledRef = useRef(false)

  const stop = useCallback(() => {
    cancelledRef.current = true
    setRunningId(null)
    setOpen(false)
  }, [])

  const run = useCallback(
    async (demo: DemoScript) => {
      cancelledRef.current = false
      setRunningId(demo.id)
      setOpen(false)
      const alive = () => !cancelledRef.current

      store.setActiveView('voice')
      void store.requestLocation()
      void store.requestMicAccess()

      const streamId = `judge-${demo.id}-${Date.now().toString(36)}`
      const words = demo.text.split(/\s+/).filter(Boolean)
      const chunks: string[] = []
      for (let index = 0; index < words.length; index += 3) {
        chunks.push(words.slice(index, index + 3).join(' '))
      }

      for (const chunk of chunks) {
        if (!alive()) break
        store.addTranscript(chunk, 'simulation', streamId)
        await delay(200)
      }
      if (!alive()) {
        setRunningId(null)
        return
      }

      await delay(500)
      if (!alive()) {
        setRunningId(null)
        return
      }
      store.setActiveView('card')

      await delay(1600)
      if (!alive()) {
        setRunningId(null)
        return
      }
      store.setActiveView('route')
      store.selectHospital(demo.hospitalId)

      await delay(1200)
      if (!alive()) {
        setRunningId(null)
        return
      }
      store.transmitCard()
      store.setActiveView('log')
      store.speak(`${demo.label} demo complete. ${demo.summary}`)
      setRunningId(null)
    },
    [store],
  )

  return (
    <div className="relative">
      <Button
        variant={runningId ? 'danger' : 'primary'}
        icon={runningId ? Square : ChevronDown}
        aria-expanded={open}
        onClick={() => (runningId ? stop() : setOpen((value) => !value))}
      >
        {runningId ? 'Stop demo' : 'Demos'}
      </Button>

      {open ? (
        <div className="absolute right-0 top-[calc(100%+6px)] z-50 w-52 rounded-md border border-hairline bg-surface p-1 shadow-lg">
          <div className="px-2 py-1.5 text-[9px] font-semibold uppercase tracking-[0.12em] text-muted">
            Code-mix demos
          </div>
          {DEMOS.map((demo) => (
            <button
              key={demo.id}
              type="button"
              onClick={() => void run(demo)}
              className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-[12px] font-medium text-ink hover:bg-inset"
            >
              <Play size={12} strokeWidth={1.75} aria-hidden="true" className="shrink-0" />
              {demo.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  )
}
