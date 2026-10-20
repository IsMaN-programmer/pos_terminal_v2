import { useEffect, useState } from 'react'
import { dataStore } from '../services/dataStore'
import { EXTRA_PRINTERS_KEY, loadExtraPrinters } from '../services/extraPrinters'

export function useExtraPrinters() {
  const [printers, setPrinters] = useState(loadExtraPrinters)
  useEffect(() => dataStore.subscribe(EXTRA_PRINTERS_KEY, () => setPrinters(loadExtraPrinters())), [])
  return printers
}
