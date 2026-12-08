import { entryDiscount, entryItogo, entryQqs, entryReceiptItems, entryService } from './historyTotals'
import { dataStore } from '../services/dataStore'
import type { HistoryEntry } from '../data/types'
import { getCompanyTin, getCompanyName, getCompanyAddress, getCompanyPhone, fetchAndStoreCompanyData } from './companyInfo'
import { buildAvansReceiptHtml, printReceiptHtml, type PaperSize } from './receiptHtml'
import { formatAvansReceipt, printText, resolveLogicalPrinter } from './printService'
import { printFiscalReceipt } from './fiscalReceiptPrint'
import { fetchCabinetReceiptItems, type CabinetReceiptItem } from '../services/receiptSync'
import { getAvansPrinter } from './avansPrint'
import { tr } from '../i18n'

const PAPER_KEY = 'pos_v2_paper_size'

const ROLE_LABELS: Record<string, string> = {
  waiter: tr('Официант', 'Ofitsiant', 'Waiter'),
  cashier: tr('Кассир', 'Kassir', 'Cashier'),
  admin: tr('Администратор', 'Administrator', 'Administrator'),
}

const METHOD_LABELS: Record<string, string> = {
  cash: tr('Наличной', 'Naqd', 'Cash'),
  card: tr('Карта', 'Karta', 'Card'),
  click: 'UzQR',
  uzqr: 'UzQR',
  split: tr('Разделение', 'Bo\'lish', 'Split'),
}

async function fetchOrg() {
  const info = { stir: getCompanyTin(), name: getCompanyName(), address: getCompanyAddress(), phone: getCompanyPhone() }
  try {
    const fresh = await fetchAndStoreCompanyData()
    if (fresh) {
      if (fresh.stir) info.stir = fresh.stir
      if (fresh.name) info.name = fresh.name
      if (fresh.address) info.address = fresh.address
      if (fresh.phone) info.phone = fresh.phone
    }
  } catch {}
  return info
}

function entryDateTime(entry: HistoryEntry): { dateStr: string; timeStr: string } {
  const [dateStr, timeStr = ''] = (entry.timestamp || '').split(' ')
  return { dateStr: dateStr || '', timeStr }
}

export const NoPrinterError = 'NO_PRINTER'

export async function printAvansCopy(entry: HistoryEntry, orderNum: number): Promise<void> {
  const destination = entry.createdByRole === 'cashier' ? 'receipt' : 'waiter'
  const printer = await getAvansPrinter(entry.createdByRole)
  if (!printer) throw new Error(NoPrinterError)
  const paperSize: PaperSize = ((dataStore.getItem(PAPER_KEY) as PaperSize) || '58')
  const org = await fetchOrg()
  const { dateStr, timeStr } = entryDateTime(entry)
  const subtotal = entry.total
  const vat = entryQqs(entry)
  const roleLabel = ROLE_LABELS[entry.createdByRole || ''] || entry.createdByRole || ''

  const data = {
    orgName: org.name || '—', orgAddress: org.address || '', orgPhone: org.phone || '',
    orgStir: org.stir || '—', dateStr, timeStr, orderNum,
    tableLabel: entry.tableName, guestCount: entry.guestCount || 1,
    staffName: entry.createdByName || '—', roleLabel,
    shiftNumber: entry.shiftNumber || '001',
    items: entryReceiptItems(entry), subtotal, total: entryItogo(entry), vat,
    serviceAmount: entryService(entry), servicePercent: entry.servicePercent,
    fmTerminalId: entry.terminalId || '',
  }

  try {
    await printReceiptHtml(printer, buildAvansReceiptHtml(data), paperSize, destination)
  } catch (e) {
    console.error('Печать изображением не удалась, пробуем текстом:', e)
    await printText(printer, formatAvansReceipt(data, paperSize), destination)
  }
}

export function historyReceiptWithItems(entry: HistoryEntry, cabinetItems?: CabinetReceiptItem[] | null): HistoryEntry {
  if (entry.items?.length || !cabinetItems?.length) return entry
  return { ...entry, items: cabinetItems.map(item => ({
    id: item.id, name: item.productName, quantity: item.saleCount, unitPrice: item.salePrice,
    total: item.totalPrice, vatPercent: item.vatPercent, vatSum: item.vatSum, mxik: item.mxikCode, markCodes: item.markCodes,
  })) }
}

export async function printFiscalCopy(entry: HistoryEntry, orderNum: number, cabinetItems?: CabinetReceiptItem[] | null): Promise<void> {
  const printer = await resolveLogicalPrinter('receipt')
  if (!printer) throw new Error(NoPrinterError)
  const paperSize: PaperSize = ((dataStore.getItem(PAPER_KEY) as PaperSize) || '58')
  if (!entry.items?.length && entry.cabinetLocId) {
    entry = historyReceiptWithItems(entry, cabinetItems?.length ? cabinetItems : await fetchCabinetReceiptItems(entry.cabinetLocId))
    if (!entry.items?.length) throw new Error(tr('Кабинет не вернул позиции чека', 'Kabinet chek tarkibini yubormadi', 'Cabinet returned no receipt items'))
  }
  const org = await fetchOrg()
  const { dateStr, timeStr } = entryDateTime(entry)
  const roleLabel = ROLE_LABELS[entry.createdByRole || ''] || entry.createdByRole || ''

  const totalSum = entry.total
  const servicePercent = entry.servicePercent || 0
  const serviceAmount = entryService(entry)
  const discountValue = entryDiscount(entry)
  const qqsAmount = entryQqs(entry)
  const итого = entryItogo(entry)

  const data = {
    orgName: org.name || '—', orgAddress: org.address || '', orgPhone: org.phone || '',
    orgStir: org.stir || '—', dateStr, timeStr, orderNum,
    tableLabel: entry.tableName, guestCount: entry.guestCount || 1,
    staffName: entry.createdByName || '—', roleLabel,
    shiftNumber: entry.shiftNumber || '001',
    items: entryReceiptItems(entry), totalSum, serviceAmount, servicePercent,
    discountValue, qqsAmount, итого,
    selectedMethod: entry.paymentMethod ? (METHOD_LABELS[entry.paymentMethod] || entry.paymentMethod) : tr('Не выбран', 'Tanlanmagan', 'Not selected'),
    splitAmounts: entry.paymentMethod === 'split' ? { cash: entry.cashPaymentSum || 0, card: entry.cardPaymentSum || 0, uzqr: entry.uzqrPaymentSum || 0 } : null,
    fmTerminalId: entry.terminalId || '',
    fiscalSign: entry.fiscalSign || '', qrCodeUrl: entry.qrCodeUrl || '',
  }

  if (entry.localOnlyReceipt) {
    const localData = {
      orgName: data.orgName, orgAddress: data.orgAddress, orgPhone: data.orgPhone,
      orgStir: data.orgStir, dateStr, timeStr, orderNum,
      tableLabel: data.tableLabel, guestCount: data.guestCount,
      staffName: data.staffName, roleLabel, shiftNumber: data.shiftNumber,
      items: data.items, subtotal: totalSum, total: итого, vat: qqsAmount, fmTerminalId: '', serviceAmount, servicePercent,
    }
    try {
      await printReceiptHtml(printer, buildAvansReceiptHtml(localData), paperSize, 'receipt')
    } catch (e) {
      console.error('Печать изображения счета не удалась, пробуем текстом:', e)
      await printText(printer, formatAvansReceipt(localData, paperSize), 'receipt')
    }
    return
  }

  await printFiscalReceipt(printer, data, paperSize)
}
