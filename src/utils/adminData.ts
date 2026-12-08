import { useEffect, useState } from 'react'
import type { Branch, HistoryEntry, StaffRecord } from '../data/types'
import { dataStore } from '../services/dataStore'
import { entryItogo } from './historyTotals'

export function readAdminData<T>(key: string, fallback: T): T {
  try { return JSON.parse(dataStore.getItem(key) || 'null') ?? fallback } catch { return fallback }
}

export const ROLE_STAFF_KEY = 'pos_v2_staff'

export function readRoleStaff(): StaffRecord[] {
  const stored = readAdminData<StaffRecord[]>(ROLE_STAFF_KEY, [])
  if (!Array.isArray(stored)) return []
  return stored.filter(person => person
    && !(person.role === 'cashier' && person.pin === '0000' && ['Кассир', 'Kassir'].includes(person.name))
    && !(person.role === 'waiter' && person.pin === '1111' && ['Официант', 'Ofitsiant'].includes(person.name)))
    .map(({ id, name, pin, role, phone }) => ({ id, name, pin, role, phone: phone || '' }))
}

export function useRoleStaff() {
  const state = useState(readRoleStaff)
  const [, setStaff] = state
  useEffect(() => dataStore.subscribe(ROLE_STAFF_KEY, () => setStaff(readRoleStaff())), [])
  return state
}

export function useAdminBranches() {
  const key = 'pos_v2_branches'
  const [branches, setBranches] = useState(() => readAdminData<Branch[]>(key, []))
  useEffect(() => dataStore.subscribe(key, () => setBranches(readAdminData(key, []))), [])
  return branches
}

export function receiptDateKey(timestamp: string) {
  const match = /^(\d{1,2})\.(\d{1,2})\.(\d{4})/.exec(timestamp)
  if (match) return `${match[3]}-${match[2].padStart(2, '0')}-${match[1].padStart(2, '0')}`
  return /^\d{4}-\d{2}-\d{2}/.test(timestamp) ? timestamp.slice(0, 10) : ''
}

export function localDateKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

export function receiptInRange(entry: HistoryEntry, from: string, to: string) {
  const date = receiptDateKey(entry.timestamp)
  return (!from || date >= from) && (!to || (!!date && date <= to))
}

export function receiptBranch(entry: HistoryEntry, branches: Branch[]) {
  return branches.find(branch => !!entry.terminalId && branch.terminalId?.trim() === entry.terminalId.trim())
    ?? branches.find(branch => !!entry.factoryId && branch.licenseNumber?.trim() === entry.factoryId.trim())
}

export function isFiscalReceipt(entry: HistoryEntry) {
  return entry.status === 'paid' && !entry.localOnlyReceipt
    && !!(entry.fiscalSign || entry.receiptSeq || entry.qrCodeUrl || entry.cabinetReceiptId || entry.id.startsWith('cabinet:'))
}

export function isCashierHistory(entry: HistoryEntry) {
  return entry.status !== 'sent' && (entry.createdByRole === 'cashier' || (!entry.createdByRole && isFiscalReceipt(entry)))
}

export function matchesReceiptCashier(entry: HistoryEntry, cashier?: Pick<StaffRecord, 'id' | 'name'>) {
  if (!cashier) return true
  if (entry.createdById != null && !entry.id.startsWith('cabinet:')) return entry.createdById === cashier.id
  return !!entry.createdByName?.trim()
    && entry.createdByName.trim().toLocaleLowerCase() === cashier.name.trim().toLocaleLowerCase()
}

export function cashierStatus(entry: HistoryEntry): 'paid' | 'cancelled' | 'refunded' {
  return entry.status === 'cancelled' ? 'cancelled' : isFiscalReceipt(entry) && entryItogo(entry) < 0 ? 'refunded' : 'paid'
}

export function receiptNumber(entry: HistoryEntry) {
  if (entry.receiptSeq) return String(entry.receiptSeq)
  if (entry.id.startsWith('cabinet:')) return entry.cabinetReceiptId || entry.id.slice(8)
  return entry.id.slice(-8)
}
