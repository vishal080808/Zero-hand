import { HandoverLogView } from './components/HandoverLogView'
import { HospitalRouteView } from './components/HospitalRouteView'
import { LiveVoiceView } from './components/LiveVoiceView'
import { NavigationShell } from './components/NavigationShell'
import { TraumaCardView } from './components/TraumaCardView'
import { useZeroHandStore } from './hooks/useZeroHandStore'

export default function App() {
  const store = useZeroHandStore()

  return (
    <NavigationShell store={store}>
      {store.activeView === 'voice' ? <LiveVoiceView store={store} /> : null}
      {store.activeView === 'card' ? <TraumaCardView store={store} /> : null}
      {store.activeView === 'route' ? <HospitalRouteView store={store} /> : null}
      {store.activeView === 'log' ? <HandoverLogView store={store} /> : null}
    </NavigationShell>
  )
}
