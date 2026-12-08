import { useState } from 'react'
import type { KitchenTicketStatus, TerminalStaff } from '../data/types'
import { locale, useT } from '../i18n'
import { changeKitchenStatus, useKitchenTickets } from '../services/kitchen'
import { tableLabel, zoneLabel } from './PosTableMap'
import PosToast from './PosToast'

export default function KitchenDisplay({ staff }: { staff: TerminalStaff }) {
  const t = useT()
  const { tickets, error, loaded, refresh } = useKitchenTickets(staff)
  const [pending, setPending] = useState<string | null>(null)
  const [actionError, setActionError] = useState('')
  const columns: { status: KitchenTicketStatus; label: string }[] = [
    { status: 'sent', label: t('Новые', 'Yangi', 'New') },
    { status: 'preparing', label: t('Готовится', 'Tayyorlanmoqda', 'Preparing') },
    { status: 'ready', label: t('Готово', 'Tayyor', 'Ready') },
  ]

  async function advance(id: string, status: 'preparing' | 'ready') {
    if (pending) return
    setPending(id)
    setActionError('')
    try { await changeKitchenStatus(staff, id, status) }
    catch (error) { setActionError(error instanceof Error ? error.message : String(error)) }
    finally { setPending(null); refresh() }
  }

  return <div className="pos-kitchen-screen">
    {error && <p className="pos-operation-message error" role="alert">{error}</p>}
    {!loaded && <p className="pos-operation-message" role="status">{t('Загрузка заказов…', 'Buyurtmalar yuklanmoqda…', 'Loading orders…')}</p>}
    {loaded && !error && tickets.length === 0 && <p className="pos-operation-message" role="status">{t('Заказов на экране кухни пока нет', 'Oshxona ekranida hozircha buyurtmalar yo‘q', 'There are no orders on the kitchen display yet')}</p>}
    <div className="pos-kitchen-board">
      {columns.map(column => <section key={column.status} className={`pos-kitchen-column ${column.status}`}>
        <h2>{column.label}</h2>
        {tickets.filter(ticket => ticket.status === column.status).map(ticket => <article className="pos-kitchen-ticket" key={ticket.id}>
          <header>
            <div>
              <h3>{ticket.tableName ? tableLabel(ticket.tableName, t) : `№ ${ticket.orderNumber || '—'}`}</h3>
              {ticket.zone && <span>{zoneLabel(ticket.zone, t)}</span>}
            </div>
            <time dateTime={ticket.createdAt}>{new Date(ticket.createdAt).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })}</time>
          </header>
          {ticket.sender && <p className="pos-kitchen-sender">
            {ticket.sender.role === 'cashier' ? t('Кассир', 'Kassir', 'Cashier') : t('Официант', 'Ofitsiant', 'Waiter')}
            {' · '}<strong>{ticket.sender.name}</strong>
          </p>}
          <ul>{ticket.items.map((item, index) => <li key={`${item.id}:${index}`} className={item.sub ? 'sub' : undefined}>
            <div><strong>{item.name}</strong>{item.comment && <p>{item.comment}</p>}</div>
            <span>{item.quantity.toLocaleString(locale())}</span>
          </li>)}</ul>
          {[ticket.comment, ...ticket.tags, ...ticket.modifiers].filter(Boolean).map((comment, index) => <p className="pos-kitchen-note" key={index}>{comment}</p>)}
          {ticket.status !== 'ready' && <button className={`pos-primary-btn${ticket.status === 'preparing' ? ' green' : ''}`} disabled={!!pending || !!error} onClick={() => void advance(ticket.id, ticket.status === 'sent' ? 'preparing' : 'ready')}>
            {ticket.status === 'sent' ? t('Готовится', 'Tayyorlanmoqda', 'Start preparing') : t('Готово', 'Tayyor', 'Mark ready')}
          </button>}
        </article>)}
      </section>)}
    </div>
    {actionError && <PosToast message={actionError} tone="error" />}
  </div>
}
