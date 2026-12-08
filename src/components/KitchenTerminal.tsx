import { useState } from 'react'
import PinScreen from '../PinScreen'
import type { TerminalStaff } from '../data/types'
import { signInToKitchen } from '../services/kitchen'
import { UpdaterProvider } from '../updater'
import KitchenDisplay from './KitchenDisplay'
import Layout from './Layout'

export default function KitchenTerminal() {
  const [staff, setStaff] = useState<TerminalStaff | null>(null)
  if (!staff) return <PinScreen onComplete={setStaff} validatePin={signInToKitchen} />
  return <UpdaterProvider>
    <Layout currentScreen="kitchen_display" onNavigate={() => {}} onLogout={() => setStaff(null)} role="kitchen" staffName={staff.name}>
      <KitchenDisplay staff={staff} />
    </Layout>
  </UpdaterProvider>
}
