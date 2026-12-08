import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import type { Table, TableStatus, TableOrderData, TableBookingData } from '../data/types'
import { dataStore } from '../services/dataStore'
import { useT } from '../i18n'
import BookingModal from './BookingModal'

export function zoneLabel(zone: string, t: (ru: string, uz: string, en?: string) => string): string {
  const key = zone.trim().toUpperCase()
  if (key === 'ОСНОВНОЙ ЗАЛ') return t('Основной зал', 'Asosiy zal', 'Main hall')
  if (key === 'ТЕРРАСА') return t('Терраса', 'Terrasa', 'Terrace')
  if (key === 'VIP ЗОНА') return t('VIP-зона', 'VIP zona', 'VIP area')
  return zone
}

export function tableLabel(name: string, t: (ru: string, uz: string, en?: string) => string): string {
  return name.replace(/^Стол\s+(\d+)$/i, (_, number) => `${t('Стол', 'Stol', 'Table')} ${number}`)
}

function stored<T,>(key: string, fallback: T): T {
  try { return JSON.parse(dataStore.getItem(key) || 'null') ?? fallback } catch { return fallback }
}

export function TableDrawing({ table }: { table: Table }) {
  const color = { free: '#25b77a', occupied: '#7951ff', ordered: '#d7a500', payment_pending: '#087cff', reserved: '#eb2a30' }[table.status]
  const exact = (table.seats === 4 && table.status !== 'ordered')
    || (table.seats === 8 && ['free', 'ordered', 'payment_pending'].includes(table.status))
    || (table.seats === 10 && ['free', 'occupied'].includes(table.status))
  if (exact) return <img className={`pos-table-drawing seats-${table.seats}`} src={`/pos-design/table-${table.seats}-${table.status}.png`} alt="" />
  if ([4, 8, 10].includes(table.seats)) return <span className={`pos-table-mask seats-${table.seats}`} style={{ backgroundColor: color, maskImage: `url('/pos-design/table-${table.seats}-free.png')` }} />
  const side = Math.max(1, (Math.min(12, table.seats) - 2) / 2)
  return <span className="pos-custom-table" style={{ '--table-color': color, '--seat-count': side } as CSSProperties} aria-hidden="true">
    <span className="pos-table-chairs top">{Array.from({ length: side }, (_, i) => <i key={i} />)}</span>
    <span className="pos-table-surface" /><i className="pos-end-chair left" /><i className="pos-end-chair right" />
    <span className="pos-table-chairs bottom">{Array.from({ length: side }, (_, i) => <i key={i} />)}</span>
  </span>
}

interface Props {
  tables: Table[]; tableOrders?: Record<number, TableOrderData>; tableBookings?: Record<number, TableBookingData>
  staffName?: string; role?: string; reservingMode?: boolean; onCancelReservingMode?: () => void
  onSaveBooking?: (tableId: number, booking: TableBookingData) => void
  onSelectTable: (table: Table) => void; onUpdateStatus: (id: number, status: TableStatus) => void
}

export default function PosTableMap({ tables, tableOrders = {}, tableBookings = {}, reservingMode, onCancelReservingMode, onSaveBooking, onSelectTable }: Props) {
  const t = useT()
  const [status, setStatus] = useState('all')
  const [zone, setZone] = useState('all')
  const [search, setSearch] = useState('')
  const [booking, setBooking] = useState<Table | null>(null)
  const [, refreshBuildings] = useState(0)
  useEffect(() => {
    const update = () => refreshBuildings(value => value + 1)
    const unsubscribers = ['pos_v2_zone_categories', 'pos_v2_zone_category_map'].map(key => dataStore.subscribe(key, update))
    return () => unsubscribers.forEach(unsubscribe => unsubscribe())
  }, [])
  const categories = stored<string[]>('pos_v2_zone_categories', ['1 здание'])
  const categoryMap = stored<Record<string, string>>('pos_v2_zone_category_map', {})
  const [buildingChoice, setBuilding] = useState(categories[0] || '1 здание')
  const building = categories.includes(buildingChoice) ? buildingChoice : categories[0] || '1 здание'
  const zones = useMemo(() => [...new Set(tables.map(table => table.zone))], [tables])
  const labels = {
    free: t('Свободен', 'Bo‘sh', 'Free'), occupied: t('Занят', 'Band', 'Occupied'),
    ordered: t('Есть заказ', 'Buyurtma bor', 'Ordered'), payment_pending: t('Оплата', 'Tulov', 'Payment'), reserved: t('Бронь', 'Bron', 'Reserved'),
  }
  const stats = [
    { key: 'all', label: t('Все столы', 'Barcha stollar', 'All tables') },
    { key: 'free', label: t('Свободные столы', 'Bo‘sh stollar', 'Free tables') },
    { key: 'occupied', label: t('Занятые столы', 'Band stollar', 'Occupied tables') },
    { key: 'ordered', label: labels.ordered }, { key: 'payment_pending', label: t('Ожидают оплаты', 'To‘lov kutilmoqda', 'Awaiting payment') },
    { key: 'reserved', label: t('Забронировано', 'Bron qilinganlar', 'Reserved') },
  ]
  const buildingZones = zones.filter(value => (categoryMap[value] || categories[0] || '1 здание') === building)
  const visible = tables.filter(table => buildingZones.includes(table.zone)
    && (zone === 'all' || table.zone === zone) && (status === 'all' || table.status === status)
    && (!search || `${table.name} ${zoneLabel(table.zone, t)} ${tableOrders[table.id]?.waiterName || ''}`.toLowerCase().includes(search.toLowerCase())))
  return <div className="pos-tables-screen">
    {reservingMode && <div className="reserving-mode-banner"><span>{t('Выберите свободный стол для бронирования', 'Bron uchun bo‘sh stolni tanlang', 'Choose a free table to reserve')}</span><button onClick={onCancelReservingMode}>×</button></div>}
    <div className="pos-table-stats">{stats.map(stat => <button key={stat.key} className={`pos-stat stat-${stat.key}${status === stat.key ? ' active' : ''}`} onClick={() => setStatus(status === stat.key ? 'all' : stat.key)} aria-pressed={status === stat.key}>
      <span className="pos-stat-icon"><img src={`/pos-design/stat-${stat.key === 'payment_pending' ? 'payment' : stat.key}.png`} alt="" /></span>
      <span><strong>{stat.key === 'all' ? tables.length : tables.filter(table => table.status === stat.key).length}</strong><small>{stat.label}</small></span>
    </button>)}</div>
    <div className="pos-zone-toolbar"><div className="pos-zone-tabs">
      <button className={zone === 'all' ? 'active' : ''} onClick={() => setZone('all')}>{t('Все', 'Barchasi', 'All')}</button>
      {buildingZones.map(value => <button key={value} className={zone === value ? 'active' : ''} onClick={() => setZone(value)}>{zoneLabel(value, t)}</button>)}
    </div><div className="pos-table-tools">
      <input className="pos-table-search" type="search" aria-label={t('Поиск столов', 'Stollarni qidirish', 'Search tables')} placeholder={t('Поиск…', 'Qidirish…', 'Search…')} value={search} onChange={e => setSearch(e.target.value)} />
      <select value={building} aria-label={t('Здание', 'Bino', 'Building')} onChange={e => { setBuilding(e.target.value); setZone('all') }}>
        {categories.map(value => <option key={value} value={value}>{value === '1 здание' ? t('1 здание', '1-bino', 'Building 1') : value}</option>)}
      </select>
    </div></div>
    <div className="pos-table-zones">{buildingZones.map(value => {
      const zoneTables = visible.filter(table => table.zone === value)
      if (!zoneTables.length) return null
      const allZoneTables = tables.filter(table => table.zone === value)
      return <section className="pos-table-zone" key={value}><div className="pos-zone-heading"><h2>{zoneLabel(value, t)}</h2><span>{allZoneTables.length} {t('столов', 'ta stol', 'tables')} · {allZoneTables.reduce((sum, table) => sum + table.seats, 0)} {t('мест', 'joy', 'seats')}</span></div>
        <div className="pos-table-grid">{zoneTables.map(table => <button key={table.id} className={`pos-table-card status-${table.status}`} title={`${tableLabel(table.name, t)} · ${table.seats} ${t('мест', 'joy', 'seats')}${tableOrders[table.id]?.waiterName ? ` · ${tableOrders[table.id].waiterName}` : ''}`} onClick={() => {
          if (reservingMode) { if (table.status === 'free') setBooking(table); return }
          onSelectTable(table)
        }}>
          <span className="pos-table-card-heading"><strong>{tableLabel(table.name, t)}</strong><span className="pos-status-pill">{labels[table.status]}</span></span>
          <TableDrawing table={table} />
          <span className="pos-table-accessible">{table.seats} {t('мест', 'joy', 'seats')}{tableBookings[table.id]?.name ? ` · ${tableBookings[table.id].name}` : ''}</span>
        </button>)}</div>
      </section>
    })}{!visible.length && <div className="pos-empty">{t('Столы не найдены', 'Stollar topilmadi', 'No tables found')}</div>}</div>
    {booking && <BookingModal table={booking} onSave={(id, value) => { onSaveBooking?.(id, value); setBooking(null) }} onClose={() => setBooking(null)} />}
  </div>
}
