import { useState, useSyncExternalStore } from 'react'
import type { Table } from '../data/types'
import { dataStore } from '../services/dataStore'
import { useT } from '../i18n'
import { tableLabel, zoneLabel } from './PosTableMap'
import PosIcon from './PosIcon'

const subscribeStaff = (listener: () => void) => dataStore.subscribe('pos_v2_staff', listener)
const staffSnapshot = () => dataStore.getItem('pos_v2_staff') || '[]'

export default function PosOrderActions({ tables, currentStaffId, onMoveTable, onTransferWaiter }: {
  tables: Table[]; currentStaffId?: number
  onMoveTable?: (table: Table) => void; onTransferWaiter?: (staff: { id: number; name: string }) => void
}) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const [dialog, setDialog] = useState<'table' | 'waiter' | null>(null)
  const [selected, setSelected] = useState<number | null>(null)
  const raw = useSyncExternalStore(subscribeStaff, staffSnapshot)
  let waiters: { id: number; name: string; role: string }[] = []
  try { waiters = JSON.parse(raw) } catch {}
  waiters = waiters.filter(staff => staff.role === 'waiter' && staff.id !== currentStaffId)
  function choose(value: 'table' | 'waiter') { setDialog(value); setSelected(null); setOpen(false) }
  return <div className="pos-more-actions">
    <button className="pos-icon-btn pos-more-trigger" aria-label={t('Действия с заказом', 'Buyurtma amallari', 'Order actions')} aria-expanded={open} onClick={() => setOpen(!open)}><PosIcon name="more" /></button>
    {open && <><button className="pos-menu-dismiss" aria-label={t('Закрыть', 'Yopish', 'Close')} onClick={() => setOpen(false)} /><div className="pos-actions-menu">
      <button disabled={!onMoveTable} onClick={() => choose('table')}><PosIcon name="move" /><span>{t('Перенести на другой стол', 'Boshqa stolga ko‘chirish', 'Move to another table')}</span></button>
      <button disabled={!onTransferWaiter} onClick={() => choose('waiter')}><PosIcon name="transfer" /><span>{t('Передать другому официанту', 'Boshqa ofitsiantga topshirish', 'Assign another waiter')}</span></button>
    </div></>}
    {dialog && <div className="modal-overlay" onClick={() => setDialog(null)}><div className="modal-content" role="dialog" aria-modal="true" onClick={event => event.stopPropagation()}>
      <h3 className="modal-title">{dialog === 'table' ? t('Перенести на другой стол', 'Boshqa stolga ko‘chirish', 'Move to another table') : t('Передать другому официанту', 'Boshqa ofitsiantga topshirish', 'Assign another waiter')}</h3>
      <div className="pos-transfer-options">{dialog === 'table' ? tables.map(table => <button className={selected === table.id ? 'selected' : ''} key={table.id} onClick={() => setSelected(table.id)}><strong>{tableLabel(table.name, t)}</strong><small>{zoneLabel(table.zone, t)} · {table.seats} {t('мест', 'joy', 'seats')}</small></button>)
        : waiters.map(staff => <button className={selected === staff.id ? 'selected' : ''} key={staff.id} onClick={() => setSelected(staff.id)}>{staff.name}</button>)}
      </div>
      {!(dialog === 'table' ? tables.length : waiters.length) && <p>{t('Нет доступных вариантов', 'Mavjud variantlar yo‘q', 'No available options')}</p>}
      <div className="modal-actions"><button className="modal-btn cancel" onClick={() => setDialog(null)}>{t('Отмена', 'Bekor qilish', 'Cancel')}</button><button className="modal-btn save" disabled={selected === null} onClick={() => {
        if (dialog === 'table') { const table = tables.find(value => value.id === selected); if (table) onMoveTable?.(table) }
        else { const staff = waiters.find(value => value.id === selected); if (staff) onTransferWaiter?.(staff) }
        setDialog(null)
      }}>{t('Подтвердить', 'Tasdiqlash', 'Confirm')}</button></div>
    </div></div>}
  </div>
}
