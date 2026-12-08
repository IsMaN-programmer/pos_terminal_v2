import { useSyncExternalStore } from 'react'
import { dataStore } from '../services/dataStore'
import type { VatItem } from './vat'
import { receiptVat } from './vat'

export const SERVICE_PERCENT_KEY = 'pos_v2_service_percent'

export function loadServicePercent(): number {
  const value = Number(dataStore.getItem(SERVICE_PERCENT_KEY) || 0)
  return Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : 0
}

const subscribeService = (listener: () => void) => dataStore.subscribe(SERVICE_PERCENT_KEY, listener)
export function useServicePercent(): number {
  return useSyncExternalStore(subscribeService, loadServicePercent)
}

/** Same included-VAT allocation and rounding for the guest bill and payment. */
export function calculateOrderTotals(items: VatItem[], servicePercent = 0, discount = 0) {
  const subtotal = items.reduce((sum, item) => sum + item.total, 0)
  const service = Math.round(subtotal * servicePercent / 100)
  const appliedDiscount = Math.min(subtotal + service, Math.max(0, discount))
  return { subtotal, service, discount: appliedDiscount,
    vat: Math.round(receiptVat(items, service, appliedDiscount)),
    total: subtotal + service - appliedDiscount }
}
