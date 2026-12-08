import { useState, useEffect, useMemo, useRef } from 'react'
import type { HistoryEntry } from '../data/types'
import { getCompanyName, getCompanyAddress, getCompanyTin } from '../utils/companyInfo'
import { tr, useT } from '../i18n'
import QRCode from 'qrcode'
import { fetchCabinetReceiptItems } from '../services/receiptSync'
import { historyReceiptWithItems, NoPrinterError, printFiscalCopy } from '../utils/historyPrint'
import { entryDiscount, entryItogo, entryQqs, entryReceiptItems, entryService } from '../utils/historyTotals'
import { cashierStatus, isCashierHistory, isFiscalReceipt, matchesReceiptCashier, receiptBranch, receiptDateKey, receiptInRange, receiptNumber, useAdminBranches, useRoleStaff } from '../utils/adminData'
import { AdminDateRange, AdminDialog, AdminGlyph, AdminHeading, AdminIcon } from './AdminUi'
import { tableLabel, zoneLabel } from './PosTableMap'
import PosToast from './PosToast'
import { useCabinetHistory } from './useCabinetHistory'

const PAGE_SIZE = 10
const STATUS_ICONS = { all: 'history-grid.svg', paid: 'history-paid.svg', cancelled: 'history-cancelled.svg', refunded: 'history-refunded.svg' }
type StatusFilter = keyof typeof STATUS_ICONS

interface AdminHistoryProps {
  history: HistoryEntry[]
  presetDateFrom?: string
  presetDateTo?: string
}

type ReceiptItems = Awaited<ReturnType<typeof fetchCabinetReceiptItems>>

function receiptSortKey(entry: HistoryEntry) {
  const time = entry.timestamp.match(/\d{1,2}:\d{2}(?::\d{2})?/)?.[0] || ''
  return `${receiptDateKey(entry.timestamp)} ${time.replace(/^\d:/, digit => '0' + digit)}`
}

export default function AdminHistory({ history, presetDateFrom = '', presetDateTo = '' }: AdminHistoryProps) {
  const t = useT()
  const branches = useAdminBranches()
  const [staff] = useRoleStaff()
  const [search, setSearch] = useState('')
  const [typeFilter, setTypeFilter] = useState('')
  const [cashier, setCashier] = useState('')
  const [branchId, setBranchId] = useState('')
  const [status, setStatus] = useState<StatusFilter>('all')
  const [dateFrom, setDateFrom] = useState(presetDateFrom)
  const [dateTo, setDateTo] = useState(presetDateTo)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [receiptDetails, setReceiptDetails] = useState<{ locId: string; items: ReceiptItems } | null>(null)
  const [qrImage, setQrImage] = useState('')
  const [toast, setToast] = useState<{ message: string; tone: 'success' | 'error' } | null>(null)
  const [loading, setLoading] = useState(false)
  const [page, setPage] = useState(1)
  const [printingCopy, setPrintingCopy] = useState(false)
  const printingNow = useRef(false)
  const canExportPdf = window.electronAPI?.isDesktop === true && typeof window.electronAPI.generatePdf === 'function'
  const detailEntry = history.find(entry => entry.id === selectedId)
  const cashierHistory = useMemo(() => history.filter(isCashierHistory).sort((a, b) => receiptSortKey(b).localeCompare(receiptSortKey(a))), [history])
  const cashiers = staff.filter(person => person.role === 'cashier').sort((a, b) => a.name.localeCompare(b.name))
  const cashierFilter = cashiers.find(person => String(person.id) === cashier)

  function showToast(message: string, tone: 'success' | 'error' = 'success') { setToast({ message, tone }) }
  const { syncing, refresh } = useCabinetHistory(true, showToast)
  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(null), 3500)
    return () => clearTimeout(timer)
  }, [toast])

  const locId = detailEntry && !detailEntry.items?.length ? detailEntry.cabinetLocId : undefined
  const detailItems = receiptDetails && receiptDetails.locId === locId ? receiptDetails.items : null
  const detailedReceipt = detailEntry ? historyReceiptWithItems(detailEntry, detailItems) : undefined
  const qrUrl = detailEntry?.qrCodeUrl
  useEffect(() => {
    setLoading(!!locId)
    if (!locId) return
    let active = true
    fetchCabinetReceiptItems(locId).then(items => {
      if (active) setReceiptDetails({ locId, items })
    }).catch(error => {
      if (active) showToast(error instanceof Error ? error.message : t('Не удалось загрузить позиции чека', 'Chek tarkibini yuklab bo‘lmadi', 'Could not load receipt items'), 'error')
    }).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [selectedId, locId])

  useEffect(() => {
    setQrImage('')
    if (!qrUrl) return
    let active = true
    QRCode.toDataURL(qrUrl, { width: 180, margin: 1 }).then(image => { if (active) setQrImage(image) }).catch(() => {})
    return () => { active = false }
  }, [qrUrl])

  const money = (value: number) => `${value.toLocaleString(t('ru-RU', 'uz-UZ', 'en-GB'))} ${t('сум', 'so‘m', 'sum')}`
  const STATUS_LABELS = {
    all: t('Все', 'Barchasi', 'All'),
    paid: t('Оплачено', 'Yakunlangan', 'Paid'),
    cancelled: t('Отменено', 'Bekor qilingan', 'Cancelled'),
    refunded: t('Возврат', 'Qaytarilgan', 'Refunded'),
  }
  const PAYMENT_LABELS: Record<string, string> = {
    cash: t('Наличные', 'Naqd', 'Cash'),
    card: t('Терминал', 'Karta', 'Card'),
    uzqr: 'UzQR',
    split: t('Смешанная', 'Aralash', 'Split'),
  }
  const paymentLabel = (entry: HistoryEntry) => PAYMENT_LABELS[entry.paymentMethod === 'click' ? 'uzqr' : entry.paymentMethod || ''] || '—'
  const receiptType = (entry: HistoryEntry) => isFiscalReceipt(entry) ? t('Фискальный чек', 'Fiskal chek', 'Fiscal receipt') : STATUS_LABELS[cashierStatus(entry)]
  const lower = dateFrom && dateTo && dateFrom > dateTo ? dateTo : dateFrom
  const upper = dateFrom && dateTo && dateFrom > dateTo ? dateFrom : dateTo
  const query = search.trim().toLocaleLowerCase()
  const matchesSearch = (entry: HistoryEntry) => {
    if (!query) return true
    if (query.startsWith('#')) return receiptNumber(entry).toLocaleLowerCase().includes(query.slice(1))
    return [receiptNumber(entry), entry.tableName, tableLabel(entry.tableName, t), entry.createdByName, entry.timestamp, entryItogo(entry), money(entryItogo(entry)), entry.fiscalSign]
      .some(value => String(value ?? '').toLocaleLowerCase().includes(query))
  }
  const matching = cashierHistory.filter(entry => receiptInRange(entry, lower, upper)
    && (!branchId || String(receiptBranch(entry, branches)?.id) === branchId)
    && matchesReceiptCashier(entry, cashierFilter)
    && (!typeFilter || (entry.paymentMethod === 'click' ? 'uzqr' : entry.paymentMethod) === typeFilter)
    && matchesSearch(entry))
  const counts = { all: matching.length, paid: 0, cancelled: 0, refunded: 0 }
  for (const entry of matching) counts[cashierStatus(entry)]++
  const filtered = status === 'all' ? matching : matching.filter(entry => cashierStatus(entry) === status)
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const currentPage = Math.min(page, totalPages)
  const offset = (currentPage - 1) * PAGE_SIZE
  const paginated = filtered.slice(offset, offset + PAGE_SIZE)
  const pageNumbers = [...new Set([1, currentPage - 1, currentPage, currentPage + 1, 2, totalPages])].filter(value => value > 0 && value <= totalPages).sort((a, b) => a - b)

  function escapeHtml(str: string): string {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
  }

  function detailHtml(): string {
    const e = detailedReceipt
    if (!e) return ''
    const items = entryReceiptItems(e)
    const vat = entryQqs(e)
    const discount = e.discountAmount
      ? `${e.discountAmount.toLocaleString()} ${tr('сум', 'so\'m', 'sum')}`
      : e.discountPercent ? `${e.discountPercent}%` : tr('0 сум', '0 so\'m', '0 sum')
    const service = e.servicePercent ? Math.round(e.total * e.servicePercent / 100).toLocaleString() : tr('0 сум', '0 so\'m', '0 sum')
    const orderNo = receiptNumber(e)
    const company = getCompanyName()
    const address = getCompanyAddress()
    const tin = getCompanyTin()
    const fiscalRows = e.terminalId || e.fiscalSign ? `
      <h2 class="sec">${tr('Фискальные данные', 'Fiskal ma\'lumotlar', 'Fiscal data')}</h2>
      <div class="line"><span>Terminal ID:</span><span>${escapeHtml(e.terminalId || '—')}</span></div>
      <div class="line"><span>${tr('Фискальный признак:', 'Fiskal belgi:', 'Fiscal code:')}</span><span>${escapeHtml(e.fiscalSign || '—')}</span></div>
      ${qrImage ? `<div class="qr"><img src="${qrImage}" alt="QR" /></div>` : ''}
    ` : ''
    return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<title>${tr('Детали заказа', 'Buyurtma tafsilotlari', 'Order details')} №${orderNo}</title>
<style>
  * { box-sizing: border-box; }
  body { font-family: 'Segoe UI', Arial, sans-serif; color: #1e293b; margin: 0; padding: 40px; }
  .doc { max-width: 720px; margin: 0 auto; }
  .head { text-align: center; border-bottom: 2px solid #1e293b; padding-bottom: 12px; margin-bottom: 20px; }
  .head h1 { margin: 0 0 4px; font-size: 20px; }
  .head div { font-size: 12px; color: #475569; }
  .title { font-size: 16px; font-weight: 700; margin: 0 0 12px; }
  .meta { margin-bottom: 16px; font-size: 13px; }
  .meta div { display: flex; justify-content: space-between; max-width: 360px; padding: 2px 0; }
  .sec { font-size: 14px; margin: 16px 0 8px; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; }
  th { background: #f1f5f9; font-weight: 700; }
  .num { text-align: right; white-space: nowrap; }
  .totals { margin-top: 12px; font-size: 13px; max-width: 360px; margin-left: auto; }
  .totals div { display: flex; justify-content: space-between; padding: 3px 0; }
  .totals .grand { border-top: 2px solid #1e293b; margin-top: 4px; padding-top: 6px; font-weight: 700; font-size: 15px; }
  .line { display: flex; justify-content: space-between; max-width: 360px; font-size: 13px; padding: 2px 0; }
  .qr { text-align: center; margin-top: 8px; }
  .foot { margin-top: 32px; border-top: 1px solid #cbd5e1; padding-top: 10px; font-size: 11px; color: #64748b; }
</style>
</head>
<body>
<div class="doc">
  <div class="head">
    <h1>${escapeHtml(company)}</h1>
    <div>${escapeHtml(address)}${tin ? ` &middot; STIR/ИНН: ${escapeHtml(tin)}` : ''}</div>
  </div>
  <h2 class="title">${tr('Детали заказа', 'Buyurtma tafsilotlari', 'Order details')} №${orderNo}</h2>
  <div class="meta">
    <div><span>${tr('Кассир:', 'Kassir:', 'Cashier:')}</span><span>${escapeHtml(e.createdByName || e.createdByRole || '—')}</span></div>
    <div><span>${tr('Дата:', 'Sana:', 'Date:')}</span><span>${escapeHtml(e.timestamp)}</span></div>
    <div><span>${tr('Тип заказа:', 'Buyurtma turi:', 'Order type:')}</span><span>${escapeHtml(receiptType(e))}</span></div>
    <div><span>${tr('Тип оплаты:', 'To\'lov turi:', 'Payment type:')}</span><span>${escapeHtml(PAYMENT_LABELS[e.paymentMethod || ''] || '—')}</span></div>
  </div>
  <table>
    <thead>
      <tr><th>#</th><th>${tr('Название', 'Nomi', 'Name')}</th><th>${tr('Цена', 'Narx', 'Price')}</th><th>${tr('Кол-во', 'Soni', 'Qty')}</th><th class="num">${tr('Итого', 'Jami', 'Total')}</th></tr>
    </thead>
    <tbody>
      ${items.map((it, i) => `<tr><td>${i + 1}</td><td>${escapeHtml(it.name)}${it.mxik ? `<br><small style="color:#94a3b8">${escapeHtml(it.mxik)}</small>` : ''}</td><td>${it.unitPrice.toLocaleString()}</td><td>${it.quantity}</td><td class="num">${it.total.toLocaleString()}</td></tr>`).join('')}
      ${items.length === 0 ? `<tr><td colspan="5">${tr('Нет позиций', 'Tovarlar yo\'q', 'No items')}</td></tr>` : ''}
    </tbody>
  </table>
  <div class="totals">
    <div><span>QQS:</span><span>${vat.toLocaleString()} ${tr('сум', 'so\'m', 'sum')}</span></div>
    <div><span>${tr('Скидка:', 'Chegirma:', 'Discount:')}</span><span>${escapeHtml(discount)}</span></div>
    <div><span>${tr('Сервис:', 'Xizmat:', 'Service charge:')}</span><span>${escapeHtml(service)}</span></div>
    <div class="grand"><span>${tr('Сумма оплаты', 'To\'lov summasi', 'Payment amount')}</span><span>${entryItogo(e).toLocaleString()} ${tr('сум', 'so\'m', 'sum')}</span></div>
  </div>
  ${fiscalRows}
<div class="foot">POS Terminal Kassa &middot; ${new Date().toLocaleString()}</div>
</div>
</body>
</html>`
  }

  async function printDetail() {
    const e = detailEntry
    if (!e || !isFiscalReceipt(e) || printingNow.current) return
    printingNow.current = true
    setPrintingCopy(true)
    try {
      const orderNum = e.receiptSeq || Math.max(1, history.findIndex(entry => entry.id === e.id) + 1)
      await printFiscalCopy(e, orderNum, detailItems)
      showToast(t('Чек распечатан', 'Chek chop etildi', 'Receipt printed'))
    } catch (error) {
      showToast(error instanceof Error && error.message === NoPrinterError
        ? t('Выберите принтер для чеков в настройках', 'Sozlamalarda chek printerni tanlang', 'Select receipt printer in Settings')
        : error instanceof Error ? error.message : t('Ошибка печати', 'Chop etish xatosi', 'Print error'), 'error')
    } finally {
      printingNow.current = false
      setPrintingCopy(false)
    }
  }

  async function downloadPdf() {
    if (!canExportPdf || !detailEntry) return
    const gen = window.electronAPI?.generatePdf
    if (!gen) return
    const number = receiptNumber(detailEntry).replace(/[^a-z0-9_-]/gi, '_')
    const html = detailHtml()
    if (!html) return
    try {
      const base64 = await gen(html)
      const bin = Uint8Array.from(atob(base64), c => c.charCodeAt(0))
      const blob = new Blob([bin], { type: 'application/pdf' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `Detali_zakaz_${number}_${new Date().toISOString().slice(0, 10)}.pdf`
      a.click()
      URL.revokeObjectURL(url)
    } catch {
      showToast(t('Ошибка создания PDF', 'PDF yaratishda xato', 'PDF creation error'), 'error')
    }
  }


  const columns = [
    t('Заказ', 'Buyurtma', 'Order'), t('Дата и время', 'Sana va vaqt', 'Date and time'),
    t('Филиал', 'Filial', 'Branch'), t('Стол / Зона', 'Stol / Zona', 'Table / Area'),
    t('Кассир', 'Kassir', 'Cashier'), t('Оплата', 'To‘lov', 'Payment'),
    t('Сумма', 'Summa', 'Amount'), t('Статус', 'Holat', 'Status'),
  ]
  const statLabels = { ...STATUS_LABELS, all: t('Все заказы', 'Jami buyurtmalar', 'All orders'), paid: t('Оплаченные заказы', 'To‘langan buyurtmalar', 'Paid orders') }
  const filterKeys = Object.keys(STATUS_ICONS) as StatusFilter[]

  function exportExcel() {
    const headers = [...columns, t('Фискальный признак', 'Fiskal belgi', 'Fiscal sign'), 'Terminal ID']
    const rows = filtered.map(entry => [
      '#' + receiptNumber(entry), entry.timestamp, receiptBranch(entry, branches)?.name || '',
      [entry.tableName, entry.zone].filter(Boolean).join(' / '), entry.createdByName || '', paymentLabel(entry),
      entryItogo(entry), STATUS_LABELS[cashierStatus(entry)], entry.fiscalSign || '', entry.terminalId || '',
    ])
    const html = `<html><meta charset="utf-8"><table><thead><tr>${headers.map(value => '<th>' + escapeHtml(value) + '</th>').join('')}</tr></thead><tbody>${rows.map(row => '<tr>' + row.map(value => '<td>' + escapeHtml(String(value)) + '</td>').join('') + '</tr>').join('')}</tbody></table></html>`
    const url = URL.createObjectURL(new Blob(['\uFEFF', html], { type: 'application/vnd.ms-excel' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `Chek_tarixi_${new Date().toISOString().slice(0, 10)}.xls`
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  const closeDetail = () => setSelectedId(null)
  const fiscal = detailEntry && isFiscalReceipt(detailEntry)
  const meta = detailEntry ? [
    [columns[1], detailEntry.timestamp], [columns[2], receiptBranch(detailEntry, branches)?.name || '—'],
    [columns[3], [detailEntry.tableName && tableLabel(detailEntry.tableName, t), detailEntry.zone && zoneLabel(detailEntry.zone, t)].filter(Boolean).join(' · ') || '—'],
    [columns[4], detailEntry.createdByName || '—'], [columns[5], paymentLabel(detailEntry)],
    [t('Официант', 'Ofitsiant', 'Waiter'), detailEntry.waiterName || '—'],
  ] : []
  const items = detailedReceipt ? entryReceiptItems(detailedReceipt) : []

  return <div className="admin-page admin-history-page">
    <AdminHeading title={t('История заказов', 'Buyurtmalar tarixi', 'Order history')} description={t('Заказы кассиров и фискальные чеки', 'Kassir buyurtmalari va fiskal cheklar', 'Cashier orders and fiscal receipts')}>
      <AdminDateRange from={dateFrom} to={dateTo} onChange={(from, to) => { setDateFrom(from); setDateTo(to); setPage(1) }} />
      <select className="admin-select" aria-label={columns[2]} value={branchId} onChange={e => { setBranchId(e.target.value); setPage(1) }}>
        <option value="">{t('Все филиалы', 'Barcha filiallar', 'All branches')}</option>
        {branches.map(branch => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
      </select>
      <button className="admin-button admin-square" onClick={() => void refresh()} disabled={syncing} title={t('Синхронизация', 'Sinxronlash', 'Sync')} aria-label={t('Синхронизация', 'Sinxronlash', 'Sync')}><AdminGlyph name="sync" /></button>
      <button className="admin-button admin-primary" onClick={exportExcel} disabled={!filtered.length}><AdminIcon name="download.svg" />{t('Экспорт', 'Eksport', 'Export')}</button>
    </AdminHeading>
    <div className="admin-stats admin-history-stats">
      {filterKeys.map(key => <div className={`admin-stat admin-stat-${key}`} key={key}>
        <span className="admin-stat-icon"><AdminIcon name={STATUS_ICONS[key]} /></span>
        <span><strong>{counts[key]}</strong><small>{statLabels[key]}</small></span>
      </div>)}
    </div>
    <div className="admin-history-filters">
      <label className="admin-search"><AdminIcon name="search.svg" /><input type="search" aria-label={t('Поиск заказов', 'Buyurtmalarni qidirish', 'Search orders')} placeholder={t('Поиск по заказу, столу, кассиру…', 'Buyurtma, stol, kassir bo‘yicha…', 'Search by order, table or cashier…')} value={search} onChange={e => { setSearch(e.target.value); setPage(1) }} /></label>
      <select className="admin-select" aria-label={columns[4]} value={cashierFilter?.id ?? ''} onChange={e => { setCashier(e.target.value); setPage(1) }}>
        <option value="">{t('Все кассиры', 'Barcha kassirlar', 'All cashiers')}</option>
        {cashiers.map(person => <option key={person.id} value={person.id}>{person.name}</option>)}
      </select>
      <select className="admin-select" aria-label={columns[5]} value={typeFilter} onChange={e => { setTypeFilter(e.target.value); setPage(1) }}>
        <option value="">{t('Все способы оплаты', 'Barcha to‘lovlar', 'All payments')}</option>
        {Object.entries(PAYMENT_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
    </div>
    <div className="admin-chips admin-history-tabs">{filterKeys.map(key => <button className={`admin-button${status === key ? ' admin-primary' : ''}`} key={key} aria-pressed={status === key} onClick={() => { setStatus(key); setPage(1) }}>{STATUS_LABELS[key]} <span>{counts[key]}</span></button>)}</div>
    <div className="admin-panel">
      {paginated.length ? <div className="admin-table-scroll"><table className="admin-table admin-history-table">
        <colgroup>{[12, 12, 11, 12, 14, 9, 13, 13, 4].map((width, index) => <col key={index} style={{ width: width + '%' }} />)}</colgroup>
        <thead><tr>{columns.map(label => <th key={label}>{label}</th>)}<th aria-label={t('Детали', 'Tafsilotlar', 'Details')} /></tr></thead>
        <tbody>{paginated.map(entry => <tr key={entry.id} onClick={() => setSelectedId(entry.id)}>
          <td><strong className="admin-accent">#{receiptNumber(entry)}</strong>{isFiscalReceipt(entry) && <small>{t('Фискальный чек', 'Fiskal chek', 'Fiscal receipt')}</small>}</td>
          <td title={entry.timestamp}>{entry.timestamp.split(/[ T]/)[0]}<small>{entry.timestamp.match(/\d{1,2}:\d{2}(?::\d{2})?/)?.[0]}</small></td><td>{receiptBranch(entry, branches)?.name || '—'}</td>
          <td><strong>{entry.tableName ? tableLabel(entry.tableName, t) : '—'}</strong>{entry.zone && <small>{zoneLabel(entry.zone, t)}</small>}</td>
          <td title={entry.createdByName}><span className="admin-history-cashier">{entry.createdByName || '—'}</span></td><td>{paymentLabel(entry)}</td><td><strong>{money(entryItogo(entry))}</strong></td>
          <td><span className={`admin-badge ${cashierStatus(entry)}`}>{STATUS_LABELS[cashierStatus(entry)]}</span></td>
          <td><button className="admin-row-open" aria-label={`${t('Детали заказа', 'Buyurtma tafsilotlari', 'Order details')} #${receiptNumber(entry)}`} onClick={e => { e.stopPropagation(); setSelectedId(entry.id) }}><AdminIcon name="chevron-right.svg" /></button></td>
        </tr>)}</tbody>
      </table></div> : <div className="admin-empty"><AdminIcon name="history-empty.png" /><strong>{t('Заказы не найдены', 'Buyurtmalar topilmadi', 'No orders found')}</strong></div>}
      {paginated.length > 0 && <div className="admin-pagination"><span>{offset + 1}–{offset + paginated.length} {t('из', 'dan', 'of')} {filtered.length}</span>
        <div className="admin-tools">
          <button className="admin-button admin-square" aria-label={t('Предыдущая страница', 'Oldingi sahifa', 'Previous page')} disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}><AdminIcon name="chevron-left.svg" /></button>
          {pageNumbers.map((number, index) => <span className="admin-page-item" key={number}>{index > 0 && number - pageNumbers[index - 1] > 1 && <span>…</span>}<button className={`admin-button admin-square${number === currentPage ? ' admin-primary' : ''}`} aria-current={number === currentPage ? 'page' : undefined} onClick={() => setPage(number)}>{number}</button></span>)}
          <button className="admin-button admin-square" aria-label={t('Следующая страница', 'Keyingi sahifa', 'Next page')} disabled={currentPage === totalPages} onClick={() => setPage(currentPage + 1)}><AdminIcon name="chevron-right.svg" /></button>
        </div>
      </div>}
    </div>
    {detailEntry && <AdminDialog className="admin-receipt-dialog" onClose={closeDetail} title={`${t('Заказ', 'Buyurtma', 'Order')} #${receiptNumber(detailEntry)}`}>
      <div className="admin-receipt-status"><span className={`admin-badge ${cashierStatus(detailEntry)}`}>{STATUS_LABELS[cashierStatus(detailEntry)]}</span>{fiscal && <strong>{receiptType(detailEntry)}</strong>}</div>
      <dl className="admin-receipt-meta">{meta.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      <h3>{t('Позиции заказа', 'Buyurtma tarkibi', 'Order items')}</h3>
      {loading && <p role="status">{t('Загрузка позиций чека…', 'Chek tarkibi yuklanmoqda…', 'Loading receipt items…')}</p>}
      <div className="admin-table-scroll"><table className="admin-table">
        <thead><tr>{[t('Название', 'Nomi', 'Name'), t('Кол-во', 'Soni', 'Qty'), t('Цена', 'Narxi', 'Price'), t('Сумма', 'Summa', 'Total')].map(label => <th key={label}>{label}</th>)}</tr></thead>
        <tbody>{items.map((item, index) => <tr key={index}><td><strong>{item.name}</strong>{item.mxik && <small>{item.mxik}</small>}</td><td>{item.quantity}</td><td>{money(item.unitPrice)}</td><td>{money(item.total)}</td></tr>)}
          {!loading && !items.length && <tr><td colSpan={4}>{t('Нет данных о позициях', 'Pozitsiyalar ma’lumoti yo‘q', 'No item data')}</td></tr>}
        </tbody>
      </table></div>
      <div className="admin-receipt-summary">
        {fiscal && <div className="admin-fiscal-data">
          <div><h3>{t('Фискальный чек', 'Fiskal chek', 'Fiscal receipt')}</h3>
          <dl className="admin-fiscal-meta">
            <div><dt>Terminal ID</dt><dd>{detailEntry.terminalId || '—'}</dd></div>
            <div><dt>{t('Фискальный признак', 'Fiskal belgi', 'Fiscal sign')}</dt><dd>{detailEntry.fiscalSign || '—'}</dd></div>
            <div><dt>{t('ОФД', 'OFD', 'OFD')}</dt><dd>{detailEntry.ofdStatus === 'synced' ? t('Отправлен', 'Yuborilgan', 'Sent') : detailEntry.ofdStatus === 'pending' ? t('Ожидает отправки', 'Kutilmoqda', 'Pending') : '—'}</dd></div>
          </dl></div>
          {qrImage && <img className="admin-receipt-qr" src={qrImage} alt={t('QR-код чека', 'Chek QR-kodi', 'Receipt QR code')} />}
        </div>}
        <dl className="admin-receipt-totals">
          <div><dt>{t('Смена', 'Smena', 'Shift')}</dt><dd>{detailEntry.shiftNumber || '—'}</dd></div>
          <div><dt>{t('Гости', 'Mehmonlar', 'Guests')}</dt><dd>{detailEntry.guestCount ?? '—'}</dd></div>
          <div><dt>{t('НДС', 'QQS', 'VAT')}</dt><dd>{money(entryQqs(detailedReceipt || detailEntry))}</dd></div>
          <div><dt>{t('Сервис', 'Xizmat', 'Service')}</dt><dd>{money(entryService(detailEntry))}</dd></div>
          <div><dt>{t('Скидка', 'Chegirma', 'Discount')}</dt><dd>{money(entryDiscount(detailEntry))}</dd></div>
          <div><dt>{t('Итого', 'Jami', 'Total')}</dt><dd>{money(entryItogo(detailEntry))}</dd></div>
        </dl>
      </div>
      <div className="admin-dialog-actions">
        <button className="admin-button" onClick={closeDetail}>{t('Закрыть', 'Yopish', 'Close')}</button>
        {canExportPdf && <button className="admin-button" onClick={downloadPdf} disabled={loading}>PDF</button>}
        {fiscal && <button className="admin-button admin-primary" onClick={printDetail} disabled={loading || printingCopy}><AdminIcon name="print.svg" />{printingCopy ? t('Печать…', 'Chop etilmoqda…', 'Printing…') : t('Печать чека', 'Chekni chop etish', 'Print receipt')}</button>}
      </div>
      {toast && <PosToast message={toast.message} tone={toast.tone} />}
    </AdminDialog>}
    {toast && !detailEntry && <PosToast message={toast.message} tone={toast.tone} />}
  </div>
}
