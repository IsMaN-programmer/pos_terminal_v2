import type { KitchenTicket, KitchenTicketStatus } from '../data/types'
import { useT } from '../i18n'
import PosIcon from './PosIcon'

export function kitchenItemStatus(id: number, tickets: KitchenTicket[]): KitchenTicketStatus | undefined {
  const matching = tickets.filter(ticket => ticket.items.some(item => Math.abs(item.id) === id))
  if (matching.some(ticket => ticket.status === 'preparing')) return 'preparing'
  if (matching.some(ticket => ticket.status === 'sent')) return 'sent'
  if (matching.length) return 'ready'
}

export default function KitchenStatus({ status }: { status: KitchenTicketStatus | 'delivered' }) {
  const t = useT()
  const labels = {
    sent: t('Отправлено', 'Yuborilgan', 'Sent'),
    preparing: t('Готовится', 'Tayyorlanmoqda', 'Preparing'),
    ready: t('Готово', 'Tayyor', 'Ready'),
    delivered: t('Доставлено', 'Yetkazilgan', 'Delivered'),
  }
  return <span className={`pos-delivery-status ${status}`}><PosIcon name={status === 'preparing' ? 'sent' : status} />{labels[status]}</span>
}
