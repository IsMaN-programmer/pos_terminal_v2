import type { HistoryEntry } from '../data/types'
import { receiptVat } from './vat'

export function entryDiscount(entry: HistoryEntry): number {
  return entry.discountType === 'percent'
    ? Math.round(entry.total * (entry.discountPercent || 0) / 100)
    : (entry.discountAmount || 0)
}

export function entryService(entry: HistoryEntry): number {
  return Math.round(entry.total * (entry.servicePercent || 0) / 100)
}

export function entryItogo(entry: HistoryEntry): number {
  return entry.total + entryService(entry) - entryDiscount(entry)
}

export function entryQqs(entry: HistoryEntry): number {
  return Math.round(entryVat(entry))
}

export function entryVat(entry: HistoryEntry): number {
  if (entry.vatSum != null) return entry.vatSum
  const items = entry.items || []
  if (items.length && items.every(item => item.vatSum != null)) {
    return items.reduce((sum, item) => sum + Math.round(item.vatSum! * 100), 0) / 100
  }
  if (items.some(item => item.vatPercent != null)) {
    return receiptVat(items, entryService(entry), entryDiscount(entry))
  }
  // Old issued receipts were registered using this formula. Preserve their
  // historical amount instead of rewriting already fiscalized transactions.
  return Math.round(entryItogo(entry) * 12 / 100)
}

export function entryReceiptItems(entry: HistoryEntry) {
  return (entry.items || []).map(item => ({
    ...item,
    mxik: item.mxik || '',
    vatPercent: item.vatPercent ?? (item.vatSum == null ? 12 : undefined),
    vatSum: item.vatSum ?? (item.vatPercent == null ? Math.round(item.total * 12 / 100) : undefined),
  }))
}
