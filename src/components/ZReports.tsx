import { useEffect, useState } from 'react'
import type { TerminalStaff } from '../data/types'
import { locale, useT } from '../i18n'
import { dataStore } from '../services/dataStore'
import { staffHeaders } from '../services/terminalStaff'
import { formatZReport, printText, resolveLogicalPrinter } from '../utils/printService'
import PosIcon from './PosIcon'
import PosToast, { type ToastTone } from './PosToast'

interface ClosedShift {
  openedAt: string
  closedAt: string
  terminalId: string
  firstReceiptSeq: number | null
  lastReceiptSeq: number | null
  salesCount: number | null
  refundsCount: number | null
  cashSales: number | null
  cardSales: number | null
  cashRefunds: number | null
  cardRefunds: number | null
  vatSales: number | null
  vatRefunds: number | null
}

interface ZReport {
  id: string
  factoryId: string
  openedAt: string | null
  requestedCloseAt: string
  data?: ClosedShift
}

export default function ZReports({ staff }: { staff: TerminalStaff }) {
  const t = useT()
  const [reports, setReports] = useState<ZReport[]>([])
  const [selectedId, setSelectedId] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [printing, setPrinting] = useState(false)
  const [toast, setToast] = useState<{ message: string; tone: ToastTone } | null>(null)
  const [version, setVersion] = useState(0)
  const title = t('Z-отчёт', 'Z-hisobot', 'Z report')

  useEffect(() => {
    let alive = true
    let fetching = false
    async function refresh() {
      if (fetching) return
      fetching = true
      try {
        const response = await fetch('/api/z-reports', { headers: staffHeaders(staff), signal: AbortSignal.timeout(10000) })
        const result = await response.json()
        if (!response.ok || !Array.isArray(result?.reports)) throw new Error('Report archive unavailable')
        if (alive) { setReports(result.reports); setError(false) }
      } catch { if (alive) setError(true) }
      finally { if (alive) setLoading(false); fetching = false }
    }
    void refresh()
    const interval = setInterval(refresh, 8000)
    return () => { alive = false; clearInterval(interval) }
  }, [staff, version])

  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(null), 3000)
    return () => clearTimeout(timer)
  }, [toast])

  const selected = reports.find(report => report.id === selectedId) || reports[0]
  const shift = selected?.data
  const date = (value?: string | null) => value ? new Date(value).toLocaleString(locale(), { timeZone: 'Asia/Tashkent' }) : '—'
  const count = (value: number | null) => value?.toLocaleString(locale()) ?? '—'
  const money = (value: number | null) => value === null ? '—' :
    `${(value / 100).toLocaleString(locale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${t('сум', 'so‘m', 'sum')}`
  const rows: [string, string][] = shift ? [
    [t('Фискальный модуль', 'Fiskal modul', 'Fiscal module'), selected.factoryId],
    ['Terminal ID', shift.terminalId || '—'],
    [t('Открытие смены', 'Smena ochilgan', 'Shift opened'), date(shift.openedAt)],
    [t('Закрытие смены', 'Smena yopilgan', 'Shift closed'), date(shift.closedAt)],
    [t('Всего чеков', 'Jami cheklar', 'Total receipts'), count(shift.salesCount === null || shift.refundsCount === null ? null : shift.salesCount + shift.refundsCount)],
    [t('Чеки продажи', 'Savdo cheklari', 'Sales receipts'), count(shift.salesCount)],
    [t('Первый чек', 'Birinchi chek', 'First receipt'), count(shift.firstReceiptSeq)],
    [t('Последний чек', 'Oxirgi chek', 'Last receipt'), count(shift.lastReceiptSeq)],
    [t('Наличные продажи', 'Naqd savdo', 'Cash sales'), money(shift.cashSales)],
    [t('Безналичные продажи', 'Naqdsiz savdo', 'Non-cash sales'), money(shift.cardSales)],
    [t('Чеки возврата', 'Qaytarish cheklari', 'Refund receipts'), count(shift.refundsCount)],
    [t('Возвраты наличными', 'Naqd qaytarish', 'Cash refunds'), money(shift.cashRefunds)],
    [t('Безналичные возвраты', 'Naqdsiz qaytarish', 'Non-cash refunds'), money(shift.cardRefunds)],
    [t('QQS с продаж', 'Savdo QQS', 'Sales VAT'), money(shift.vatSales)],
    [t('QQS с возвратов', 'Qaytarish QQS', 'Refund VAT'), money(shift.vatRefunds)],
  ] : []

  async function print() {
    if (!shift || printing) return
    setPrinting(true)
    try {
      const printer = await resolveLogicalPrinter('receipt')
      if (!printer) throw new Error(t('Выберите кассовый принтер в настройках', 'Sozlamalarda kassa printerini tanlang', 'Select a receipt printer in Settings'))
      await printText(printer, formatZReport(title, rows, dataStore.getItem('pos_v2_paper_size') || '58'), 'receipt')
      setToast({ message: t('Z-отчёт отправлен на печать', 'Z-hisobot chop etishga yuborildi', 'Z report sent to the printer'), tone: 'success' })
    } catch (failure) { setToast({ message: failure instanceof Error ? failure.message : String(failure), tone: 'error' }) }
    finally { setPrinting(false) }
  }

  return <div className="pos-z-screen">
    {error && <p className="pos-operation-message error" role="alert">{t('Не удалось загрузить Z-отчёты', 'Z-hisobotlarni yuklab bo‘lmadi', 'Could not load Z reports')}
      <button type="button" onClick={() => setVersion(value => value + 1)}>{t('Повторить', 'Qayta urinish', 'Retry')}</button></p>}
    {loading && <p className="pos-operation-message" role="status">{t('Загрузка Z-отчётов…', 'Z-hisobotlar yuklanmoqda…', 'Loading Z reports…')}</p>}
    {!loading && !error && !reports.length && <p className="pos-operation-message">{t('Здесь появятся отчёты после закрытия фискальных смен', 'Fiskal smenalar yopilgach hisobotlar shu yerda ko‘rinadi', 'Reports appear here after fiscal shifts are closed')}</p>}
    {selected && <div className="pos-z-panels">
      <section className="pos-z-list" aria-label={t('Закрытые смены', 'Yopilgan smenalar', 'Closed shifts')}>
        <h2>{t('Закрытые смены', 'Yopilgan smenalar', 'Closed shifts')}</h2>
        {reports.map(report => <button type="button" key={report.id} aria-pressed={report.id === selected.id} onClick={() => setSelectedId(report.id)}>
          <strong>{date(report.data?.closedAt || report.requestedCloseAt)}</strong>
          <span>{report.data?.terminalId || report.factoryId}</span>
        </button>)}
      </section>
      <section className="pos-z-details" aria-label={title}>
        <div className="pos-z-heading">
          <h2>{title} <span>{date(selected.data?.closedAt || selected.requestedCloseAt)}</span></h2>
          <button type="button" className="pos-primary-btn" disabled={!shift || printing} onClick={() => void print()}>
            <PosIcon name="printer" />{t('Распечатать', 'Chop etish', 'Print')}
          </button>
        </div>
        {shift ? <dl>{rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
          : <p className="pos-operation-message" role="status">{t('Отчёт загружается из фискального модуля', 'Hisobot fiskal moduldan yuklanmoqda', 'Waiting for the report from the fiscal module')}</p>}
      </section>
    </div>}
    {toast && <PosToast message={toast.message} tone={toast.tone} />}
  </div>
}
