import { useCallback, useRef, useState } from 'react'
import { Play, Square } from 'lucide-react'
import type { ZeroHandStore } from '../hooks/useZeroHandStore'
import { Button } from './ui'

const DEMO_TEXT =
  'Control to St Johns, 45 year old male, bike skid near Silk Board, left leg fracture, BP 90 by 60, pulse 112, SpO2 94 percent, dizzy, ETA 8 minutes.'

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms))
}

/** One-click walkthrough: capture permissions -> voice -> card -> routing -> MLC. */
export function JudgeDemoButton({ store }: { store: ZeroHandStore }) {
  const [running, setRunning] = useState(false)
  const cancelledRef = useRef(false)

  const run = useCallback(async () => {
    if (running) {
      cancelledRef.current = true
      return
    }

    cancelledRef.current = false
    setRunning(true)
    store.setActiveView('voice')
    void store.requestLocation()
    void store.requestMicAccess()

    const streamId = `judge-demo-${Date.now().toString(36)}`
    const words = DEMO_TEXT.split(/\s+/).filter(Boolean)
    const chunks: string[] = []
    for (let index = 0; index < words.length; index += 3) {
      chunks.push(words.slice(index, index + 3).join(' '))
    }

    for (const chunk of chunks) {
      if (cancelledRef.current) break
      store.addTranscript(chunk, 'simulation', streamId)
      await delay(220)
    }
    if (cancelledRef.current) {
      setRunning(false)
      return
    }

    await delay(600)
    if (cancelledRef.current) {
      setRunning(false)
      return
    }
    store.setRole('er')
    store.setActiveView('card')

    await delay(1800)
    if (cancelledRef.current) {
      setRunning(false)
      return
    }
    store.setActiveView('route')
    store.selectHospital('st-johns')

    await delay(1400)
    if (cancelledRef.current) {
      setRunning(false)
      return
    }
    store.transmitCard()
    store.setActiveView('log')
    store.speak('Judge demo complete. Trauma card transmitted with medico-legal hash.')
    setRunning(false)
  }, [running, store])

  return (
    <Button
      variant={running ? 'danger' : 'primary'}
      icon={running ? Square : Play}
      onClick={() => void run()}
    >
      {running ? 'Stop demo' : 'Run 20s demo'}
    </Button>
  )
}
