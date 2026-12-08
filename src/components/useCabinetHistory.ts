import { useEffect, useRef, useState } from 'react'
import { tr } from '../i18n'
import { isNativeMobile } from '../services/capacitor'
import { dataStore } from '../services/dataStore'
import { syncCabinetReceiptHistory } from '../services/receiptSync'
import type { ToastTone } from './PosToast'

export function useCabinetHistory(enabled: boolean, notify: (message: string, tone: ToastTone) => void) {
  const [syncing, setSyncing] = useState(false)
  const alive = useRef(false)
  const busy = useRef(false)

  async function refresh(manual = true) {
    if (busy.current) return
    busy.current = true
    setSyncing(true)
    try {
      const count = await syncCabinetReceiptHistory()
      if (alive.current && (count || manual)) notify(count
        ? tr(`Получено чеков: ${count}`, `Qabul qilingan cheklar: ${count}`, `Receipts received: ${count}`)
        : tr('Обновлений нет', 'Yangilanish yo‘q', 'No updates'), 'success')
    } catch (error) {
      if (alive.current) notify(error instanceof Error ? error.message : tr('Ошибка синхронизации', 'Sinxronlash xatosi', 'Sync error'), 'error')
    } finally {
      busy.current = false
      if (alive.current) setSyncing(false)
    }
  }

  useEffect(() => {
    alive.current = true
    if (enabled && !isNativeMobile() && dataStore.getItem('pos_v2_cabinet_token')) void refresh(false)
    return () => { alive.current = false }
  }, [enabled])

  return { syncing, refresh }
}
