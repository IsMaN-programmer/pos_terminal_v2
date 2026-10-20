import { dataStore } from './dataStore'

export const EXTRA_PRINTERS_KEY = 'pos_v2_extra_printers'
export type PrintDestination = 'receipt' | 'kitchen' | 'waiter' | 'direct' | `extra:${string}`

export interface ExtraPrinter {
  id: string
  name: string
  terminal: string
  printer: string
  paperSize: '58' | '80'
}

export function loadExtraPrinters(): ExtraPrinter[] {
  try {
    const list = JSON.parse(dataStore.getItem(EXTRA_PRINTERS_KEY) || '[]')
    if (!Array.isArray(list)) return []
    return list.filter(p => p && typeof p.id === 'string' && typeof p.name === 'string')
      .map(p => ({ id: p.id, name: p.name, terminal: String(p.terminal || ''), printer: String(p.printer || ''), paperSize: p.paperSize === '80' ? '80' : '58' }))
  } catch { return [] }
}

export function saveExtraPrinters(printers: ExtraPrinter[]) {
  dataStore.setItem(EXTRA_PRINTERS_KEY, JSON.stringify(printers))
}
