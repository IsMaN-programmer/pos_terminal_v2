import { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import type { HistoryEntry } from '../data/types'
import { useT, tr } from '../i18n'
import PrintLoadingModal from './PrintLoadingModal'
import { getAvansPrinter } from '../utils/avansPrint'
import { resolveLogicalPrinter } from '../utils/printService'
import { historyReceiptWithItems, printAvansCopy, printFiscalCopy } from '../utils/historyPrint'
import { fetchCabinetReceiptItems, type CabinetReceiptItem } from '../services/receiptSync'
import { entryDiscount, entryItogo, entryQqs, entryService } from '../utils/historyTotals'
import { tableLabel, zoneLabel } from './PosTableMap'
import PosToast, { type ToastTone } from './PosToast'
import PosIcon from './PosIcon'
import QRCode from 'qrcode'
import { useCabinetHistory } from './useCabinetHistory'
import { AdminGlyph } from './AdminUi'

interface OrderHistoryProps {
  history?: HistoryEntry[]
  role?: string
}

const ZONES = ['Все зоны', 'ОСНОВНОЙ ЗАЛ', 'ТЕРРАСА', 'VIP ЗОНА']
const todayISO = () => { const day = new Date(); return `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}` }


export default function OrderHistory({ history = [], role = 'waiter' }: OrderHistoryProps) {
  const t = useT()
  const ROLE_LABELS: Record<string, string> = {
    waiter: tr('Официант', 'Ofitsiant', 'Waiter'),
    cashier: tr('Кассир', 'Kassir', 'Cashier'),
    admin: tr('Администратор', 'Administrator', 'Administrator'),
  }

  const CASHIER_STATUS_CONFIG: Record<string, { label: string; className: string }> = {
    sent: { label: t('Ожидает оплаты', 'To\'lov kutilmoqda', 'Awaiting payment'), className: 'hist-status-pending' },
    paid: { label: t('Оплачено', 'To\'langan', 'Paid'), className: 'hist-status-paid' },
    cancelled: { label: t('Отменено', 'Bekor qilingan', 'Cancelled'), className: 'hist-status-cancelled' },
  }
  const WAITER_STATUS_CONFIG: Record<string, { label: string; className: string }> = {
    sent: { label: t('Отправлено', 'Yuborilgan', 'Sent'), className: 'hist-status-sent' },
    paid: { label: t('Оплачено', 'To\'langan', 'Paid'), className: 'hist-status-paid' },
    cancelled: { label: t('Отменено', 'Bekor qilingan', 'Cancelled'), className: 'hist-status-cancelled' },
  }

  const statusConfig = role === 'cashier' ? CASHIER_STATUS_CONFIG : WAITER_STATUS_CONFIG
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [period, setPeriod] = useState('day')
  const [zoneFilter, setZoneFilter] = useState('Все зоны')
  const [showDatePicker, setShowDatePicker] = useState(false)
  const [dateFrom, setDateFrom] = useState(todayISO)
  const [dateTo, setDateTo] = useState(todayISO)
  const [currentPage, setCurrentPage] = useState(1)
  const [pageSize, setPageSize] = useState(9)
  const tableWrap = useRef<HTMLDivElement>(null)
  const [showPageMenu, setShowPageMenu] = useState(false)
  const [activeId, setActiveId] = useState<string | null>(null)
  const activeEntry = history.find(entry => entry.id === activeId)
  const [receiptDetails, setReceiptDetails] = useState<{ locId: string; items: CabinetReceiptItem[] } | null>(null)
  const [qrImage, setQrImage] = useState('')
  const [printingEntry, setPrintingEntry] = useState<HistoryEntry | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const [toastTone, setToastTone] = useState<ToastTone>('error')

  function showToastMsg(msg: string, tone: ToastTone = 'error') {
    setToast(msg)
    setToastTone(tone)
    setTimeout(() => setToast(null), 2500)
  }
  const { syncing, refresh } = useCabinetHistory(role === 'cashier', showToastMsg)
  const detailsFromCabinet = activeEntry && !activeEntry.items?.length ? activeEntry.cabinetLocId : ''
  const detailItems = receiptDetails && receiptDetails.locId === detailsFromCabinet ? receiptDetails.items : null
  useEffect(() => {
    const wrap = tableWrap.current
    if (!wrap) return
    const update = () => {
      if (!wrap.isConnected) return
      const unit = Math.min(1, Math.max(.65, Math.min(innerWidth / 1440, innerHeight / 1024)))
      const header = wrap.querySelector('thead')?.getBoundingClientRect().height || 44 * unit
      const row = wrap.querySelector('tbody tr')?.getBoundingClientRect().height || 62 * unit
      const next = Math.max(1, Math.min(9, Math.floor((wrap.clientHeight - header) / Math.max(62 * unit, row))))
      setPageSize(previous => previous === next ? previous : next)
    }
    const observer = new ResizeObserver(update)
    observer.observe(wrap); update(); void document.fonts.ready.then(update)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (!detailsFromCabinet) return
    let active = true
    fetchCabinetReceiptItems(detailsFromCabinet)
      .then(items => { if (active) setReceiptDetails({ locId: detailsFromCabinet, items }) })
      .catch(() => { if (active) setReceiptDetails(null) })
    return () => { active = false }
  }, [detailsFromCabinet])
  useEffect(() => {
    let active = true
    setQrImage('')
    if (activeEntry?.qrCodeUrl) void QRCode.toDataURL(activeEntry.qrCodeUrl, { width: 240, margin: 1 }).then(value => { if (active) setQrImage(value) }).catch(() => {})
    return () => { active = false }
  }, [activeEntry])

  const matching = history.filter(h => {
    if (zoneFilter !== 'Все зоны' && h.zone !== zoneFilter) return false
    if (search) {
      const q = search.toLowerCase()
      const matchesName = h.tableName.toLowerCase().includes(q)
      const matchesDate = h.timestamp.toLowerCase().includes(q)
      const matchesTotal = entryItogo(h).toString().includes(q)
      const matchesStaff = h.createdByName ? h.createdByName.toLowerCase().includes(q) : false
      const matchesWaiter = h.waiterName?.toLowerCase().includes(q)
      const matchesNumber = h.receiptSeq != null && String(h.receiptSeq).padStart(3, '0').includes(q)
      if (!matchesName && !matchesDate && !matchesTotal && !matchesStaff && !matchesWaiter && !matchesNumber && !h.id.includes(q)) return false
    }
    if (dateFrom || dateTo) {
      const parts = h.timestamp.split(' ')[0].split('.')
      if (parts.length === 3) {
        const d = new Date(+parts[2], +parts[1] - 1, +parts[0])
        if (dateFrom) {
          const fp = dateFrom.split('-')
          const f = new Date(+fp[0], +fp[1] - 1, +fp[2])
          if (d < f) return false
        }
        if (dateTo) {
          const tp = dateTo.split('-')
          const t = new Date(+tp[0], +tp[1] - 1, +tp[2])
          t.setHours(23, 59, 59)
          if (d > t) return false
        }
      }
    }
    return true
  })
  const filtered = matching.filter(entry => statusFilter === 'all' || entry.status === statusFilter)

  function clearDateFilter() {
    setDateFrom('')
    setDateTo('')
    setShowDatePicker(false)
  }

  const hasDateFilter = dateFrom || dateTo
  function choosePeriod(value: string) {
    setPeriod(value)
    const today = new Date()
    const from = new Date(today)
    if (value === 'week') from.setDate(from.getDate() - 6)
    if (value === 'month') from.setDate(1)
    const date = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    setDateFrom(value === 'all' ? '' : date(from)); setDateTo(value === 'all' ? '' : date(today)); setCurrentPage(1)
  }

  const stats = useMemo(() => {
    let sent = 0, paid = 0, cancelled = 0, paidSum = 0
    for (const h of matching) {
      if (h.status === 'sent') sent++
      else if (h.status === 'paid') { paid++; paidSum += entryItogo(h) }
      else if (h.status === 'cancelled') cancelled++
    }
    return { all: matching.length, sent, paid, cancelled, paidSum }
  }, [matching])

  const totalPages = Math.ceil(filtered.length / pageSize) || 1
  const start = (currentPage - 1) * pageSize
  const paginated = filtered.slice(start, start + pageSize)

  useEffect(() => {
    if (currentPage > totalPages) setCurrentPage(1)
  }, [filtered.length, currentPage, totalPages])

  useEffect(() => {
    if (!showPageMenu) return
    function handleClick() { setShowPageMenu(false) }
    const timer = setTimeout(() => document.addEventListener('click', handleClick), 0)
    return () => { clearTimeout(timer); document.removeEventListener('click', handleClick) }
  }, [showPageMenu])

  const hiddenPages = useMemo(() => Array.from({ length: Math.max(0, totalPages - 6) }, (_, index) => index + 6), [totalPages])
  function getPageNumbers(): (number | 'ellipsis')[] {
    return totalPages <= 6 ? Array.from({ length: totalPages }, (_, index) => index + 1) : [1, 2, 3, 4, 5, 'ellipsis', totalPages]
  }
  const exportExcel = useCallback(() => {
    const escape = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!)
    const headers = ['№', tr('Стол', 'Stol', 'Table'), tr('Имя', 'Ism', 'Name'), tr('Сумма', 'Summa', 'Amount'), tr('Статус', 'Holat', 'Status'), tr('Дата и время', 'Sana va vaqt', 'Date and time')]
    const body = filtered.map((entry, index) => `<tr>${[entry.receiptSeq || index + 1, entry.tableName, entry.createdByName, entryItogo(entry), statusConfig[entry.status].label, entry.timestamp].map(value => `<td>${escape(value)}</td>`).join('')}</tr>`).join('')
    const url = URL.createObjectURL(new Blob(['\uFEFF<html><meta charset="utf-8"><table><tr>' + headers.map(value => `<th>${escape(value)}</th>`).join('') + '</tr>' + body + '</table></html>'], { type: 'application/vnd.ms-excel' }))
    const link = document.createElement('a'); link.href = url; link.download = `History_${todayISO()}.xls`; link.click(); URL.revokeObjectURL(url)
  }, [filtered, statusConfig])
  const entryOrderNum = (entry: HistoryEntry) => entry.receiptSeq || Math.max(1, history.findIndex(row => row.id === entry.id) + 1)
  async function handlePrintEntry(entry: HistoryEntry) {
    try {
      const printer = entry.status === 'paid' ? await resolveLogicalPrinter('receipt') : await getAvansPrinter(entry.createdByRole)
      if (!printer) { showToastMsg(t('Подключите принтер в настройках', 'Sozlamalarda printerni ulang', 'Connect a printer in Settings')); return }
      setPrintingEntry(historyReceiptWithItems(entry, detailItems))
    } catch (error) { showToastMsg(error instanceof Error ? error.message : String(error)) }
  }
  async function printEntryTask(entry: HistoryEntry) {
    if (entry.status === 'paid') await printFiscalCopy(entry, entryOrderNum(entry))
    else await printAvansCopy(entry, entryOrderNum(entry))
  }
  const money = (value: number) => `${value.toLocaleString()} ${t('сум', 'so‘m', 'sum')}`
  const badge = (entry: HistoryEntry) => <span className={`pos-h-status ${entry.status}`}><PosIcon name={entry.status === 'paid' ? 'ready' : entry.status === 'cancelled' ? 'cancelled' : 'sent'} />{statusConfig[entry.status].label}</span>
  const dateLabel = !hasDateFilter ? t('Все даты', 'Barcha sanalar', 'All dates') : dateFrom && dateFrom === dateTo ? dateFrom.split('-').reverse().join('.') : `${dateFrom.split('-').reverse().join('.') || '…'} — ${dateTo.split('-').reverse().join('.') || '…'}`
  const detail = activeEntry ? historyReceiptWithItems(activeEntry, detailItems) : undefined
  const detailRows = detail?.items || []
  return <div className="history-screen pos-history-screen">
    <div className="pos-h-toolbar">
      <label className="pos-h-search"><PosIcon name="search" /><input type="search" aria-label={t('Поиск в истории', 'Tarixdan qidirish', 'Search history')} placeholder={t('Найти номер заказа или стол...', 'Buyurtma raqami yoki stolni qidirish...', 'Search order number or table...')} value={search} onChange={event => { setSearch(event.target.value); setCurrentPage(1) }} /></label>
      <div className="pos-h-periods">{[['day', t('День', 'Kunlik', 'Daily')], ['week', t('Неделя', 'Haftalik', 'Weekly')], ['month', t('Месяц', 'Oylik', 'Monthly')]].map(([key, label]) => <button key={key} className={period === key ? 'active' : ''} onClick={() => choosePeriod(key)}>{label}</button>)}</div>
      <div className="pos-h-date-wrap"><div className="pos-h-date-actions"><button className="pos-h-date" aria-expanded={showDatePicker} onClick={() => setShowDatePicker(!showDatePicker)}><PosIcon name="calendar" /><span>{dateLabel}</span><PosIcon name="down" /></button>
        {role === 'cashier' && <button className="pos-h-date pos-h-sync" aria-label={t('Синхронизировать чеки', 'Cheklarni sinxronlash', 'Sync receipts')} title={t('Синхронизировать чеки', 'Cheklarni sinxronlash', 'Sync receipts')} disabled={syncing} onClick={() => void refresh()}><AdminGlyph name="sync" /></button>}
      </div>
        {showDatePicker && <div className="pos-h-calendar">
          <label>{t('С', 'Dan', 'From')}<input type="date" value={dateFrom} onChange={event => { setDateFrom(event.target.value); setPeriod('custom'); setCurrentPage(1) }} /></label><label>{t('По', 'Gacha', 'To')}<input type="date" value={dateTo} onChange={event => { setDateTo(event.target.value); setPeriod('custom'); setCurrentPage(1) }} /></label>
          <label>{t('Зона', 'Zona', 'Zone')}<select value={zoneFilter} onChange={event => { setZoneFilter(event.target.value); setCurrentPage(1) }}>{ZONES.map(value => <option key={value} value={value}>{value === 'Все зоны' ? t('Все зоны', 'Barcha zonalar', 'All zones') : zoneLabel(value, t)}</option>)}</select></label>
          <button onClick={() => { clearDateFilter(); setPeriod('all'); setCurrentPage(1) }}>{t('Все даты', 'Barcha sanalar', 'All dates')}</button><button onClick={exportExcel}>{t('Скачать таблицу', 'Jadvalni yuklab olish', 'Export table')}</button>
        </div>}
      </div>
    </div>
    <div className="pos-h-stats">{[['all', stats.all, t('Всего заказов', 'Jami buyurtmalar', 'Total orders')], ['paid', stats.paid, t('Оплаченные заказы', 'To‘langan buyurtmalar', 'Paid orders')], ['cancelled', stats.cancelled, t('Отменённые заказы', 'Bekor qilingan buyurtmalar', 'Cancelled orders')]].map(([key, count, label]) => <div className="pos-h-stat" key={key}><img src={`/pos-design/history-${key}.png`} alt="" /><div><strong>{count}</strong><span>{label}</span></div></div>)}</div>
    <div className="pos-h-layout">
      <section className="pos-h-list">
        <div className="pos-h-heading"><div><h2>{t('История заказов', 'Buyurtmalar tarixi', 'Order history')}</h2><p>{filtered.length} {t('заказов', 'ta buyurtma', 'orders')}</p></div><div className="pos-h-tabs">{[['all', t('Все', 'Barchasi', 'All')], ['paid', t('Оплачено', 'To‘langan', 'Paid')], ['cancelled', t('Отменено', 'Bekor qilingan', 'Cancelled')]].map(([key, label]) => <button key={key} className={statusFilter === key ? 'active' : ''} onClick={() => { setStatusFilter(key); setCurrentPage(1) }}>{label}</button>)}</div></div>
        <div className="pos-h-table-wrap" ref={tableWrap}><table className="pos-h-table"><thead><tr><th>{t('Заказ / Время', 'Buyurtma / Vaqt', 'Order / Time')}</th><th>{t('Стол', 'Stol', 'Table')}</th><th>{t('Сумма', 'Summa', 'Amount')}</th><th>{t('Статус', 'Holati', 'Status')}</th><th /></tr></thead><tbody>
          {paginated.map(entry => <tr key={entry.id} className={entry.id === activeId ? 'selected' : ''} onClick={() => setActiveId(entry.id)}><td><strong>#{String(entry.receiptSeq || entry.id.match(/(\d+)$/)?.[1] || entryOrderNum(entry)).padStart(3, '0')}</strong><small>{entry.timestamp.replace(' ', ' | ')}</small></td><td>{tableLabel(entry.tableName, t)}</td><td><b>{money(entryItogo(entry))}</b></td><td>{badge(entry)}</td><td><button className="history-view-btn pos-h-view" aria-label={t('Открыть заказ', 'Buyurtmani ochish', 'Open order')} onClick={() => setActiveId(entry.id)}><PosIcon name="right" /></button></td></tr>)}
        </tbody></table>{!paginated.length && <p className="pos-h-nothing">{t('Ничего не найдено', 'Hech narsa topilmadi', 'Nothing found')}</p>}</div>
        <footer className="pos-h-pagination"><span>{filtered.length ? start + 1 : 0} {t('—', 'dan', '–')} {Math.min(start + pageSize, filtered.length)} {t('из', 'gacha ko‘rilmoqda. Jami', 'of')} {filtered.length}{t('', ' ta', '')}</span><nav aria-label={t('Страницы истории', 'Tarix sahifalari', 'History pages')}>
          <button disabled={currentPage === 1} onClick={() => setCurrentPage(currentPage - 1)} aria-label={t('Назад', 'Orqaga', 'Previous')}><PosIcon className="pos-h-prev" name="right" /></button>
          {getPageNumbers().map((page, index) => page === 'ellipsis' ? <div className="pos-h-page-menu" key={'e'+index}><button onClick={() => setShowPageMenu(!showPageMenu)}>…</button>{showPageMenu && <div>{hiddenPages.map(value => <button key={value} onClick={() => setCurrentPage(value)}>{value}</button>)}</div>}</div> : <button className={page === currentPage ? 'active' : ''} key={page} onClick={() => setCurrentPage(page)}>{page}</button>)}
          <button disabled={currentPage === totalPages} onClick={() => setCurrentPage(currentPage + 1)} aria-label={t('Вперёд', 'Keyingi', 'Next')}><PosIcon name="right" /></button>
        </nav></footer>
      </section>
      <aside className={`pos-h-detail${activeEntry ? ' history-panel' : ' pos-history-empty'}`}>
        <h2>{t('Детали заказа', 'Buyurtma tafsilotlari', 'Order details')}{activeEntry && <button className="pos-h-close" onClick={() => setActiveId(null)} aria-label={t('Закрыть', 'Yopish', 'Close')}><PosIcon name="remove" /></button>}</h2>
        {!activeEntry ? <div className="pos-h-empty"><img src="/pos-design/history-empty.png" alt="" /><strong>{t('Заказ не выбран', 'Buyurtma tanlanmagan', 'No order selected')}</strong><p>{t('Выберите заказ в списке слева, чтобы увидеть подробности.', 'Tafsilotlarni ko‘rish uchun chapdagi ro‘yxatdan buyurtmani tanlang.', 'Select an order from the list on the left to view details.')}</p></div> : <>
          <div className="pos-h-detail-body">
            <div className="pos-h-order-number"><strong>{t('Заказ', 'Buyurtma', 'Order')}: №{String(entryOrderNum(activeEntry)).padStart(3, '0')}</strong><span>{activeEntry.timestamp}</span></div><div className="pos-h-order-meta"><span>{tableLabel(activeEntry.tableName, t)} · {activeEntry.guestCount || 1} {t('гостей', 'mehmon', 'guests')}</span>{badge(activeEntry)}</div>
            <div className="pos-h-people"><span>{t('Кассир', 'Kassir', 'Cashier')}: <b>{activeEntry.createdByName || '—'}</b></span>{activeEntry.waiterName && <span>{t('Официант', 'Ofitsiant', 'Waiter')}: <b>{activeEntry.waiterName}</b></span>}</div>
            <table className="pos-h-dishes"><thead><tr><th>{t('Блюдо', 'Taom nomi', 'Dish')}</th><th>{t('Кол-во', 'Soni', 'Qty')}</th><th>{t('Цена', 'Narxi', 'Price')}</th><th>{t('Итого', 'Jami', 'Total')}</th></tr></thead><tbody>{detailRows.map(item => <tr key={item.id}><td>{item.name}</td><td>{item.quantity}</td><td>{item.unitPrice.toLocaleString()}</td><td>{item.total.toLocaleString()}</td></tr>)}</tbody></table>
            <div className="pos-h-totals"><div><span>{t('Сумма блюд', 'Taomlar summasi', 'Dishes subtotal')}</span><b>{money(activeEntry.total)}</b></div><div><span>{t('Сервис', 'Xizmat haqi', 'Service')} ({activeEntry.servicePercent || 0}%)</span><b>{money(entryService(activeEntry))}</b></div>{entryDiscount(activeEntry) > 0 && <div><span>{t('Скидка', 'Chegirma', 'Discount')}</span><b>{money(entryDiscount(activeEntry))}</b></div>}<div><span>QQS</span><b>{money(entryQqs(detail || activeEntry))}</b></div><div className="pos-h-total"><strong>{t('Итого', 'Jami', 'Total')}</strong><strong>{money(entryItogo(activeEntry))}</strong></div></div>
            <details className="pos-h-fiscal-details"><summary>{t('Данные платежа и смены', 'To‘lov va smena ma’lumotlari', 'Payment and shift details')}</summary><dl>
              <div><dt>{t('Смена', 'Smena', 'Shift')}</dt><dd>{activeEntry.shiftNumber || '—'}</dd></div><div><dt>{t('Роль', 'Rol', 'Role')}</dt><dd>{ROLE_LABELS[activeEntry.createdByRole || ''] || '—'}</dd></div><div><dt>{t('Оплата', 'To‘lov', 'Payment')}</dt><dd>{activeEntry.paymentMethod || '—'}</dd></div><div><dt>Terminal ID</dt><dd>{activeEntry.terminalId || '—'}</dd></div><div><dt>{t('Фискальный признак', 'Fiskal belgi', 'Fiscal sign')}</dt><dd>{activeEntry.fiscalSign || '—'}</dd></div><div><dt>OFD</dt><dd>{activeEntry.ofdStatus || '—'}</dd></div>{activeEntry.qrCodeUrl && <div><dt>QR</dt><dd><a href={activeEntry.qrCodeUrl} target="_blank" rel="noreferrer">{t('Проверить чек', 'Chekni tekshirish', 'Verify receipt')}</a></dd></div>}
            </dl>{qrImage && <img className="pos-h-qr" src={qrImage} alt="QR" />}{detailRows.some(item => item.markCodes?.length) && <div className="pos-h-mark-codes">{detailRows.filter(item => item.markCodes?.length).map(item => <div key={item.id}><strong>{item.name}</strong>{item.markCodes?.map((code, index) => <code key={index}>{code}</code>)}</div>)}</div>}</details>
          </div>
          <button className="pos-h-print pos-primary-btn" onClick={() => void handlePrintEntry(activeEntry)}><PosIcon name="printer" />{t('Распечатать чек снова', 'Chekni qayta chiqarish', 'Reprint receipt')}</button>
        </>}
      </aside>
    </div>
    {printingEntry && <PrintLoadingModal stayOnError onCancel={() => setPrintingEntry(null)} task={() => printEntryTask(printingEntry)} onComplete={() => { setPrintingEntry(null); showToastMsg(t('Чек распечатан', 'Chek chop etildi', 'Receipt printed'), 'success') }} />}
    {toast && <PosToast message={toast} tone={toastTone} />}
  </div>
}
