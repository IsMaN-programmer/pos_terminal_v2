import { useState, type Dispatch, type SetStateAction } from 'react'
import { dataStore } from '../services/dataStore'
import type { Table, TableStatus, TableOrderData, TableBookingData } from '../data/types'
import { locale, useT } from '../i18n'
import { readAdminData } from '../utils/adminData'
import { AdminDialog, AdminGlyph, AdminHeading, AdminIcon } from './AdminUi'
import { TableDrawing, tableLabel, zoneLabel } from './PosTableMap'

const ZONES_KEY = 'pos_v2_zones'
const BUILDINGS_KEY = 'pos_v2_zone_categories'
const ASSIGNMENTS_KEY = 'pos_v2_zone_category_map'
const DEFAULT_BUILDING = '1 здание'
const SEATS = [4, 6, 8, 10, 12]

interface AdminTablesProps {
  tables: Table[]
  tableOrders?: Record<number, TableOrderData>
  tableBookings?: Record<number, TableBookingData>
  onTablesChange: Dispatch<SetStateAction<Table[]>>
}

type Target = { kind: 'table'; id: number } | { kind: 'zone' | 'building'; name: string }
type Dialog = { action: 'add' | 'edit'; kind: Target['kind'] } | { action: 'delete' | 'details'; kind: Target['kind'] }

function nextTableName(tables: Table[], zone: string) {
  let max = 0
  let prefix = 'Стол'
  for (const table of tables) {
    if (table.zone !== zone) continue
    const match = table.name.match(/^(.*?)\s*(\d+)\s*$/)
    if (match && Number(match[2]) > max) {
      max = Number(match[2])
      prefix = match[1].trim() || 'Стол'
    }
  }
  return `${prefix} ${max + 1}`
}

export default function AdminTables({ tables, tableOrders = {}, tableBookings = {}, onTablesChange }: AdminTablesProps) {
  const t = useT()
  const [savedZones, setSavedZones] = useState(() => readAdminData<string[]>(ZONES_KEY, ['ОСНОВНОЙ ЗАЛ', 'ТЕРРАСА', 'VIP ЗОНА']))
  const [buildings, setBuildings] = useState(() => {
    const saved = readAdminData<string[]>(BUILDINGS_KEY, [])
    return saved.length ? saved : [DEFAULT_BUILDING]
  })
  const [assignments, setAssignments] = useState(() => readAdminData<Record<string, string>>(ASSIGNMENTS_KEY, {}))
  const zones = [...new Set([...savedZones, ...tables.map(table => table.zone)])]
  const buildingOf = (zone: string) => buildings.includes(assignments[zone]) ? assignments[zone] : buildings[0]
  const [buildingChoice, setBuilding] = useState(buildings[0])
  const building = buildings.includes(buildingChoice) ? buildingChoice : buildings[0]
  const [zoneFilter, setZoneFilter] = useState('')
  const [status, setStatus] = useState<TableStatus | 'all'>('all')
  const [mode, setMode] = useState<'edit' | 'delete' | null>(null)
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [target, setTarget] = useState<Target | null>(null)
  const [form, setForm] = useState({ name: '', seats: 4, zone: '', building })
  const [error, setError] = useState('')
  const buildingZones = zones.filter(zone => buildingOf(zone) === building)
  const shownZones = zoneFilter && buildingZones.includes(zoneFilter) ? [zoneFilter] : buildingZones
  const chosenTable = target?.kind === 'table' ? tables.find(table => table.id === target.id) : undefined

  const shortStatus = {
    free: t('Свободен', 'Bo‘sh', 'Free'), occupied: t('Занят', 'Band', 'Occupied'), ordered: t('Есть заказ', 'Buyurtma bor', 'Ordered'),
    payment_pending: t('Оплата', 'Tulov', 'Payment'), reserved: t('Бронь', 'Bron', 'Reserved'),
  }
  const stats: { key: TableStatus | 'all'; label: string }[] = [
    { key: 'all', label: t('Все столы', 'Barcha stollar', 'All tables') },
    { key: 'free', label: t('Свободные', 'Bo‘sh stollar', 'Free tables') },
    { key: 'occupied', label: t('Занятые', 'Band stollar', 'Occupied tables') },
    { key: 'ordered', label: shortStatus.ordered },
    { key: 'payment_pending', label: t('Ожидают оплаты', 'To‘lov kutilmoqda', 'Awaiting payment') },
    { key: 'reserved', label: t('Забронировано', 'Bron qilinganlar', 'Reserved') },
  ]
  const totals = tables.filter(table => buildingZones.includes(table.zone))
  const formZones = zones.filter(zone => buildingOf(zone) === form.building)
  const buildingLabel = (name: string) => name === DEFAULT_BUILDING ? t('1 здание', '1-bino', 'Building 1') : name
  const locked = t('Изменить или удалить можно только свободные столы', 'Faqat bo‘sh stollarni o‘zgartirish yoki o‘chirish mumkin', 'Only free tables can be edited or deleted')

  function storeZones(list: string[], map: Record<string, string>) {
    setSavedZones(list)
    setAssignments(map)
    dataStore.setItem(ZONES_KEY, JSON.stringify(list))
    dataStore.setItem(ASSIGNMENTS_KEY, JSON.stringify(map))
  }

  function storeBuildings(list: string[]) {
    setBuildings(list)
    dataStore.setItem(BUILDINGS_KEY, JSON.stringify(list))
  }

  function closeDialog() {
    setDialog(null)
    setError('')
  }

  function openAdd(kind: Target['kind']) {
    setMode(null)
    setTarget(null)
    setError('')
    const first = shownZones[0] || ''
    setForm({ name: kind === 'table' && first ? nextTableName(tables, first) : '', seats: 4, zone: first, building })
    setDialog({ action: 'add', kind })
  }

  function selectTarget(value: Target) {
    const table = value.kind === 'table' ? tables.find(item => item.id === value.id) : undefined
    if (value.kind === 'table' && !table) return
    if (!mode && (!table || table.status === 'free')) return
    setTarget(value)
    setError('')
    setDialog({ action: mode || 'details', kind: value.kind })
    if (mode === 'edit') {
      setForm({
        name: value.kind === 'table' ? table!.name : value.name,
        zone: table?.zone || '', building,
        seats: table && SEATS.includes(table.seats) ? table.seats : 4,
      })
    }
    setMode(null)
  }

  function commit() {
    if (!dialog) return
    if (dialog.action === 'delete' && target) {
      const removedZones = target.kind === 'building' ? zones.filter(zone => buildingOf(zone) === target.name)
        : target.kind === 'zone' ? [target.name] : []
      const remove = (table: Table) => target.kind === 'table' ? table.id === target.id : removedZones.includes(table.zone)
      if (tables.some(table => remove(table) && table.status !== 'free')) { setError(locked); return }
      onTablesChange(current => current.some(table => remove(table) && table.status !== 'free') ? current : current.filter(table => !remove(table)))
      if (target.kind !== 'table') {
        storeZones(zones.filter(zone => !removedZones.includes(zone)), Object.fromEntries(Object.entries(assignments).filter(([zone]) => !removedZones.includes(zone))))
        setZoneFilter('')
      }
      if (target.kind === 'building') {
        const rest = buildings.filter(name => name !== target.name)
        storeBuildings(rest.length ? rest : [DEFAULT_BUILDING])
        setBuilding(rest[0] || DEFAULT_BUILDING)
      }
      closeDialog()
      return
    }

    if (dialog.action !== 'edit' && dialog.action !== 'add') return
    const name = form.name.trim()
    if (!name) return
    if (dialog.kind === 'table') {
      if (!formZones.includes(form.zone) || !SEATS.includes(form.seats)) return
      if (dialog.action === 'edit' && chosenTable?.status !== 'free') { setError(locked); return }
      if (tables.some(table => table.id !== chosenTable?.id && table.zone === form.zone && table.name.trim().toLocaleLowerCase() === name.toLocaleLowerCase())) {
        setError(t('В этой зоне уже есть стол с таким названием', 'Bu zonada shu nomli stol mavjud', 'This area already has a table with that name'))
        return
      }
      const changes = { name, zone: form.zone, seats: form.seats }
      if (dialog.action === 'add') onTablesChange(current => [...current, { ...changes, id: Math.max(0, ...current.map(table => table.id)) + 1, status: 'free' }])
      else onTablesChange(current => current.map(table => table.id === chosenTable?.id && table.status === 'free' ? { ...table, ...changes } : table))
      setBuilding(form.building)
      setZoneFilter(form.zone)
      if (status !== 'all' && status !== 'free') setStatus('all')
    } else {
      const oldName = target && target.kind !== 'table' ? target.name : ''
      const updated = dialog.kind === 'zone' ? name.toUpperCase() : name
      const collection = dialog.kind === 'zone' ? zones : buildings
      if (collection.some(item => item !== oldName && item.toLocaleLowerCase() === updated.toLocaleLowerCase())) {
        setError(t('Это название уже используется', 'Bu nom allaqachon ishlatilgan', 'This name is already in use'))
        return
      }
      const list = oldName ? collection.map(item => item === oldName ? updated : item) : [...collection, updated]
      if (dialog.kind === 'zone') {
        const map = { ...assignments }
        if (oldName) delete map[oldName]
        storeZones(list, { ...map, [updated]: oldName ? buildingOf(oldName) : form.building })
        if (oldName && oldName !== updated) onTablesChange(current => current.map(table => table.zone === oldName ? { ...table, zone: updated } : table))
        setZoneFilter(updated)
      } else {
        if (oldName) storeZones(zones, Object.fromEntries(zones.map(zone => [zone, buildingOf(zone) === oldName ? updated : buildingOf(zone)])))
        storeBuildings(list)
        setBuilding(updated)
        setZoneFilter('')
      }
    }
    closeDialog()
  }

  const edit = t('Редактировать', 'Tahrirlash', 'Edit')
  const remove = t('Удалить', 'O‘chirish', 'Delete')
  const add = {
    table: t('Добавить стол', 'Stol qo‘shish', 'Add table'),
    zone: t('Добавить зону', 'Zona qo‘shish', 'Add area'),
    building: t('Добавить здание', 'Bino qo‘shish', 'Add building'),
  }
  const nameLabel = t('Название', 'Nomi', 'Name')
  const buildingLabelText = t('Здание', 'Bino', 'Building')
  const zoneText = t('Зона', 'Zona', 'Area')
  const guestLabel = t('Гости', 'Mehmonlar', 'Guests')
  const order = chosenTable ? tableOrders[chosenTable.id] : undefined
  const booking = chosenTable ? tableBookings[chosenTable.id] : undefined
  const orderItems = order?.items || []
  const details = chosenTable?.status === 'reserved' ? [
    [t('Дата', 'Sana', 'Date'), booking?.date], [t('Время', 'Vaqt', 'Time'), booking?.time],
    [t('Имя', 'Ism', 'Name'), booking?.name], [t('Телефон', 'Telefon', 'Phone'), booking?.phone], [guestLabel, booking?.guestCount],
  ] : [
    [guestLabel, order?.guestCount], [t('Официант', 'Ofitsiant', 'Waiter'), order?.waiterName],
    [t('Открыт', 'Ochildi', 'Opened'), order?.openTime],
    [t('Позиций', 'Pozitsiyalar', 'Items'), orderItems.reduce((sum, item) => sum + item.quantity, 0)],
    [t('Сумма', 'Summa', 'Amount'), `${orderItems.reduce((sum, item) => sum + item.total, 0).toLocaleString(locale())} ${t('сум', 'so‘m', 'sum')}`],
  ]
  const targetName = target?.kind === 'table' ? (chosenTable ? tableLabel(chosenTable.name, t) : '')
    : target?.kind === 'zone' ? zoneLabel(target.name, t) : target?.kind === 'building' ? buildingLabel(target.name) : ''
  const dialogTitle = dialog?.action === 'add' ? add[dialog.kind] : dialog?.action === 'details' ? targetName
    : `${dialog?.action === 'delete' ? remove : edit} · ${targetName}`

  return <div className="admin-page admin-tables-page">
    <AdminHeading title={t('Управление столами', 'Stollarni boshqarish', 'Table management')}>
      <button className={`admin-button${mode === 'edit' ? ' admin-subtle' : ''}`} aria-pressed={mode === 'edit'} onClick={() => setMode(mode === 'edit' ? null : 'edit')}>{edit}<AdminGlyph name="edit" /></button>
      <button className="admin-button admin-danger-solid" aria-pressed={mode === 'delete'} onClick={() => setMode(mode === 'delete' ? null : 'delete')}>{t('Удалить стол', 'Stolni o‘chirish', 'Delete table')}<AdminGlyph name="delete" /></button>
      <button className="admin-button admin-primary at-add-btn" onClick={() => openAdd('table')} disabled={!zones.length}>{add.table}<AdminGlyph name="add" /></button>
    </AdminHeading>
    <div className="pos-table-stats">{stats.map(stat => <button key={stat.key} className={`pos-stat stat-${stat.key}${status === stat.key ? ' active' : ''}`} aria-pressed={status === stat.key} onClick={() => setStatus(status === stat.key ? 'all' : stat.key)}>
      <span className="pos-stat-icon"><img src={`/pos-design/stat-${stat.key === 'payment_pending' ? 'payment' : stat.key}.png`} alt="" /></span>
      <span><strong>{stat.key === 'all' ? totals.length : totals.filter(table => table.status === stat.key).length}</strong><small>{stat.label}</small></span>
    </button>)}</div>
    <div className="admin-table-toolbar">
      <div className="admin-chips">
        <button className={`admin-button${!zoneFilter ? ' admin-primary' : ''}`} onClick={() => setZoneFilter('')}>{t('Все', 'Barchasi', 'All')}</button>
        {buildingZones.map(zone => <button key={zone} className={`admin-button${zoneFilter === zone ? ' admin-primary' : ''}`} onClick={() => mode ? selectTarget({ kind: 'zone', name: zone }) : setZoneFilter(zone)}>{zoneLabel(zone, t)}</button>)}
        <button className="admin-button admin-primary admin-square" onClick={() => openAdd('zone')} aria-label={add.zone} title={add.zone}><AdminGlyph name="add" /></button>
      </div>
      <div className="admin-tools">
        <select className="admin-select" aria-label={buildingLabelText} value={building} onChange={e => { setBuilding(e.target.value); setZoneFilter('') }}>
          {buildings.map(name => <option key={name} value={name}>{buildingLabel(name)}</option>)}
        </select>
        {mode && <button className={`admin-button admin-square${mode === 'delete' ? ' admin-danger' : ''}`} aria-label={`${mode === 'edit' ? edit : remove} ${buildingLabelText}`} onClick={() => selectTarget({ kind: 'building', name: building })}><AdminGlyph name={mode} /></button>}
        <button className="admin-button admin-primary admin-square" onClick={() => openAdd('building')} title={add.building} aria-label={add.building}><AdminGlyph name="add" /></button>
      </div>
    </div>
    {mode && <div className="admin-hint" role="status">{mode === 'edit' ? t('Выберите стол, зону или здание для редактирования', 'Tahrirlash uchun stol, zona yoki binoni tanlang', 'Choose a table, area, or building to edit') : t('Выберите стол, зону или здание для удаления', 'O‘chirish uchun stol, zona yoki binoni tanlang', 'Choose a table, area, or building to delete')}</div>}
    {shownZones.map(zone => {
      const zoneTables = totals.filter(table => table.zone === zone)
      const visible = status === 'all' ? zoneTables : zoneTables.filter(table => table.status === status)
      if (status !== 'all' && !visible.length) return null
      return <section className="admin-table-zone" key={zone}>
        <div className="pos-zone-heading"><h3>{zoneLabel(zone, t)}</h3><span>{zoneTables.length} {t('столов', 'ta stol', 'tables')} · {zoneTables.reduce((sum, table) => sum + table.seats, 0)} {t('мест', 'joy', 'seats')}</span></div>
        {visible.length ? <div className="pos-table-grid">{visible.map(table => {
          const props = { className: `pos-table-card status-${table.status}`, title: `${tableLabel(table.name, t)} · ${table.seats} ${t('мест', 'joy', 'seats')}` }
          const contents = <><span className="pos-table-card-heading"><strong>{tableLabel(table.name, t)}</strong><span className="pos-status-pill">{shortStatus[table.status]}</span></span><TableDrawing table={table} /></>
          return !mode && table.status === 'free' ? <div key={table.id} {...props}>{contents}</div>
            : <button type="button" key={table.id} {...props} onClick={() => selectTarget({ kind: 'table', id: table.id })}>{contents}</button>
        })}</div> : <div className="admin-empty-inline">{t('В этой зоне нет столов', 'Bu zonada stollar yo‘q', 'No tables in this area')}</div>}
      </section>
    })}
    {(!shownZones.length || (status !== 'all' && !totals.some(table => shownZones.includes(table.zone) && table.status === status))) && <div className="admin-panel admin-empty"><AdminIcon name="tables-empty.png" /><strong>{t('Столы не найдены', 'Stollar topilmadi', 'No tables found')}</strong></div>}
    {dialog && <AdminDialog title={dialogTitle} onClose={closeDialog}>
      {dialog.action === 'details' && <dl className="admin-receipt-meta">{details.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value ?? '—'}</dd></div>)}</dl>}
      {dialog.action === 'delete' && <p>{dialog.kind === 'table' ? t('Подтвердите удаление стола.', 'Stolni o‘chirishni tasdiqlang.', 'Confirm table deletion.')
        : t('Вместе с этим разделом будут удалены входящие в него свободные столы.', 'Bu bo‘limdagi bo‘sh stollar ham o‘chiriladi.', 'This also removes the free tables in this section.')}</p>}
      {(dialog.action === 'add' || dialog.action === 'edit') && <div className="admin-form at-form">
        {dialog.kind === 'table' && <label>{zoneText}<select name="zone" value={form.zone} onChange={e => setForm({ ...form, zone: e.target.value, name: dialog.action === 'add' ? nextTableName(tables, e.target.value) : form.name })}><option value="" disabled>{t('Выберите зону', 'Zonani tanlang', 'Choose an area')}</option>{formZones.map(zone => <option key={zone} value={zone}>{zoneLabel(zone, t)}</option>)}</select></label>}
        <label>{nameLabel}<input value={form.name} onChange={e => { setForm({ ...form, name: e.target.value }); setError('') }} /></label>
        {dialog.kind === 'table' && <>
          <label>{buildingLabelText}<select value={form.building} onChange={e => {
            const nextZone = zones.find(zone => buildingOf(zone) === e.target.value) || ''
            setForm({ ...form, building: e.target.value, zone: nextZone, name: dialog.action === 'add' && nextZone ? nextTableName(tables, nextZone) : form.name })
          }}>{buildings.map(name => <option key={name} value={name}>{buildingLabel(name)}</option>)}</select></label>
          <label>{t('Посадочных мест', 'O‘rindiqlar soni', 'Seats')}<select name="seats" value={form.seats} onChange={e => setForm({ ...form, seats: Number(e.target.value) })}>{SEATS.map(seats => <option key={seats}>{seats}</option>)}</select></label>
        </>}
      </div>}
      {error && <div className="admin-error" role="alert">{error}</div>}
      <div className="admin-dialog-actions modal-actions">
        <button className="admin-button admin-subtle" onClick={closeDialog}>{dialog.action === 'details' ? t('Закрыть', 'Yopish', 'Close') : t('Отмена', 'Bekor qilish', 'Cancel')}</button>
        {dialog.action !== 'details' && <button className={`admin-button ${dialog.action === 'delete' ? 'admin-danger-solid' : 'admin-primary save'}`} onClick={commit}
          disabled={dialog.action !== 'delete' && (!form.name.trim() || (dialog.kind === 'table' && !form.zone))}>{dialog.action === 'delete' ? remove : t('Сохранить', 'Saqlash', 'Save')}</button>}
      </div>
    </AdminDialog>}
  </div>
}
