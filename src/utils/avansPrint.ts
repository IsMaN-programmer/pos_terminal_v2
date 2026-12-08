import { snapshotOrderItems } from './vat'
import { calculateOrderTotals, loadServicePercent } from './orderTotals'
import { dataStore } from '../services/dataStore'
import type { OrderItem } from '../data/types'
import type { Table } from '../data/types'
import { getCompanyTin, getCompanyName, getCompanyAddress, getCompanyPhone, fetchAndStoreCompanyData } from './companyInfo'
import { buildAvansReceiptHtml, printReceiptHtml, type PaperSize } from './receiptHtml'
import { formatAvansReceipt, printText, resolveLogicalPrinter } from './printService'
import { locale, tr } from '../i18n'

const PRINTERS_KEY = 'pos_v2_printer_name'
const PAPER_KEY = 'pos_v2_paper_size'
const WAITER_PRINTERS_KEY = 'pos_v2_waiter_printer_name'
const ORDER_COUNTER_KEY = 'pos_v2_order_counter'


export async function getAvansPrinter(userRole = 'waiter'): Promise<string> {
  if (userRole === 'cashier') return resolveLogicalPrinter('receipt')
  const resolved = await resolveLogicalPrinter('waiter')
  if (resolved) return resolved
  return dataStore.getItem(WAITER_PRINTERS_KEY) || dataStore.getItem(PRINTERS_KEY) || ''
}

export function getNextOrderNumber(): number {
  const today = new Date().toISOString().slice(0, 10)
  try {
    const raw = dataStore.getItem(ORDER_COUNTER_KEY)
    const counter: Record<string, number> = raw ? JSON.parse(raw) : {}
    const next = (counter[today] || 0) + 1
    counter[today] = next
    dataStore.setItem(ORDER_COUNTER_KEY, JSON.stringify(counter))
    return next
  } catch {
    return Math.floor(Math.random() * 9000) + 1000
  }
}

export interface AvansPrintParams {
  orderItems: OrderItem[]
  table: Table | null
  guestCount: number
  staffName: string
  userRole: string
  shiftNumber?: string
  orderNum: number
  servicePercent?: number
}

export async function runAvansPrint(params: AvansPrintParams): Promise<void> {
  const { orderItems, table, guestCount, staffName, userRole, shiftNumber = '001', orderNum } = params
  const printer = await getAvansPrinter(userRole)
  const destination = userRole === 'cashier' ? 'receipt' : 'waiter'
  const paperSize: PaperSize = ((dataStore.getItem(PAPER_KEY) as PaperSize) || '58')
  const now = new Date()
  const dateStr = now.toLocaleDateString(locale(), { day: '2-digit', month: '2-digit', year: 'numeric' })
  const timeStr = now.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit', second: '2-digit' })

  let orgStir = getCompanyTin()
  let orgName = getCompanyName()
  let orgAddress = getCompanyAddress()
  let orgPhone = getCompanyPhone()

  try {
    const info = await fetchAndStoreCompanyData()
    if (info) {
      if (info.stir) orgStir = info.stir
      if (info.name) orgName = info.name
      if (info.address) orgAddress = info.address
      if (info.phone) orgPhone = info.phone
    }
  } catch {}

  const servicePercent = params.servicePercent ?? loadServicePercent()
  const totals = calculateOrderTotals(orderItems, servicePercent)
  const subtotal = totals.subtotal
  const vat = totals.vat
  const roleLabel = userRole === 'waiter' ? tr('Официант', 'Ofitsiant', 'Waiter') : userRole === 'cashier' ? tr('Кассир', 'Kassir', 'Cashier') : tr('Администратор', 'Administrator', 'Administrator')

  const items = snapshotOrderItems(orderItems, totals.service)

  const html = buildAvansReceiptHtml({
    orgName: orgName || '—', orgAddress: orgAddress || '', orgPhone: orgPhone || '',
    orgStir: orgStir || '—', dateStr, timeStr, orderNum,
    tableLabel: table?.name || '—', guestCount, staffName, roleLabel, shiftNumber,
    items, total: totals.total, subtotal, serviceAmount: totals.service, servicePercent, vat, fmTerminalId: '',
  })

  try {
    await printReceiptHtml(printer, html, paperSize, destination)
  } catch (e) {
    console.error('Печать изображением не удалась, пробуем текстом:', e)
    try {
      const text = formatAvansReceipt({
        orgName: orgName || '—', orgAddress: orgAddress || '', orgPhone: orgPhone || '',
        orgStir: orgStir || '—', dateStr, timeStr, orderNum,
        tableLabel: table?.name || '—', guestCount, staffName, roleLabel, shiftNumber,
        items, total: totals.total, subtotal, serviceAmount: totals.service, servicePercent, vat, fmTerminalId: '',
      }, paperSize)
      await printText(printer, text, destination)
    } catch (e2) {
      throw e2
    }
  }
}
