import { useEffect, useRef, useState } from 'react'
import type { KitchenTicket, OrderItem, Table } from '../data/types'
import type { SentCount } from '../utils/kitchenItems'
import { canIssueBill, hasRequiredMarking, sentQuantity } from '../utils/orderWorkflow'
import { calculateOrderTotals, useServicePercent } from '../utils/orderTotals'
import { getAvansPrinter, getNextOrderNumber, runAvansPrint } from '../utils/avansPrint'
import { useT } from '../i18n'
import MarkingModal from './MarkingModal'
import PrintLoadingModal from './PrintLoadingModal'
import KitchenStatus, { kitchenItemStatus } from './KitchenStatus'

interface Props {
  stage: 'orders' | 'bill'; items: OrderItem[]; sent: SentCount[]; ready: SentCount[]; delivered: Record<number, number>
  table: Table | null; guestCount: number; staffName: string; shiftNumber: string
  kitchenTickets: KitchenTicket[]; userRole?: string; readOnly?: boolean
  billOrderNum?: number; billPrintedAt?: string
  onItemsChange: (items: OrderItem[]) => void
  onDelivered: (ids: number[]) => void
  onBillNumber: (number: number) => void; onBillPrinted: () => void
  onPayBill?: () => void
  onToast?: (message: string) => void
}

export default function OrderStages({ stage, items, sent, ready, delivered, table, guestCount, staffName, shiftNumber,
  kitchenTickets, userRole = 'waiter', readOnly = false, billOrderNum, billPrintedAt, onItemsChange, onDelivered, onBillNumber, onBillPrinted, onPayBill, onToast }: Props) {
  const t = useT()
  const servicePercent = useServicePercent()
  const totals = calculateOrderTotals(items, servicePercent)
  const [checked, setChecked] = useState<Set<number>>(new Set())
  const [markingId, setMarkingId] = useState<number | null>(null)
  const [printing, setPrinting] = useState(false)
  const printNumber = useRef(billOrderNum || 0)
  const printBusy = useRef(false)
  useEffect(() => { if (billOrderNum) printNumber.current = billOrderNum }, [billOrderNum])
  const markingItem = items.find(item => item.id === markingId)
  const sentItems = items.filter(item => sentQuantity(item, sent) > 0)
  const billAvailable = canIssueBill(items, ready, delivered)
  const money = (value: number) => `${value.toLocaleString()} ${t('сум', 'so‘m', 'sum')}`

  const readyQuantity = (item: OrderItem) => sentQuantity(item, ready)
  const canDeliver = (item: OrderItem) => !readOnly && table?.status !== 'payment_pending'
    && readyQuantity(item) > (delivered[item.id] || 0)
  const selectedIds = sentItems.filter(item => checked.has(item.id) && canDeliver(item)
    && hasRequiredMarking(item, readyQuantity(item))).map(item => item.id)

  function toggle(item: OrderItem) {
    if (!canDeliver(item)) return
    if (!hasRequiredMarking(item, readyQuantity(item))) { setMarkingId(item.id); return }
    setChecked(previous => { const next = new Set(previous); if (next.has(item.id)) next.delete(item.id); else next.add(item.id); return next })
  }

  async function issueBill() {
    if (readOnly || printBusy.current || !billAvailable) return
    printBusy.current = true
    try {
      if (!await getAvansPrinter(userRole)) throw new Error(t('Подключите принтер в настройках', 'Sozlamalarda printerni ulang', 'Connect a printer in Settings'))
      if (!printNumber.current) { printNumber.current = getNextOrderNumber(); onBillNumber(printNumber.current) }
      setPrinting(true)
    } catch (error) { onToast?.(error instanceof Error ? error.message : String(error)); printBusy.current = false }
  }

  return <div className={`pos-order-stage pos-order-stage-${stage}`}>
    <h3 className="pos-panel-heading">{stage === 'orders' ? t('Выбранные блюда', 'Tanlangan taomlar', 'Selected dishes') : t('Детали счёта', 'Hisob tafsilotlari', 'Bill details')}
      {billOrderNum && <span>#{billOrderNum.toString().padStart(3, '0')}</span>}
    </h3>
    <div className="pos-stage-list"><table className="pos-ledger"><thead><tr>
      <th>{t('Название блюда', 'Taom nomi', 'Dish name')}</th><th>{t('Кол-во', 'Soni', 'Qty')}</th>
      {stage === 'orders' ? <th>{t('Статус', 'Holati', 'Status')}</th> : <><th>{t('Цена', 'Narxi', 'Price')}</th><th>{t('Итого', 'Jami', 'Total')}</th></>}
    </tr></thead><tbody>{(stage === 'orders' ? sentItems : items).map(item => {
      const quantity = sentQuantity(item, sent)
      const readyForItem = readyQuantity(item)
      const canSelect = canDeliver(item)
      const done = (delivered[item.id] || 0) >= quantity && readyForItem >= quantity
      return <tr key={item.id}><td><div className="pos-delivery-name">{stage === 'orders' && !readOnly && <input className="pos-delivery-check" type="checkbox" checked={done || (canSelect && checked.has(item.id))} disabled={!canSelect} onChange={() => toggle(item)} aria-label={`${t('Подтвердить доставку', 'Yetkazilganini tasdiqlash', 'Confirm delivery')}: ${item.menuItem.name}`} />}
        <span>{item.menuItem.name}{item.comment && <small>{item.comment}</small>}
          {stage === 'orders' && canSelect && readyForItem < quantity && <small>
            {t('К подаче', 'Yetkazish uchun', 'Ready to serve')} · {(readyForItem - (delivered[item.id] || 0)).toLocaleString()}
          </small>}
        </span></div></td>
        <td>{stage === 'orders' ? quantity : item.quantity}</td>
        {stage === 'orders' ? <td><KitchenStatus status={done ? 'delivered' : kitchenItemStatus(item.id, kitchenTickets) || 'sent'} /></td>
          : <><td>{item.unitPrice.toLocaleString()}</td><td>{item.total.toLocaleString()}</td></>}
      </tr>
    })}</tbody></table></div>
    <div className="pos-stage-footer">
      {stage === 'bill' && <div className="pos-bill-subtotals"><div><span>{t('Сумма блюд', 'Taomlar summasi', 'Dishes subtotal')}</span><strong>{money(totals.subtotal)}</strong></div>
        <div><span>{t('Сервис', 'Xizmat haqi', 'Service charge')} ({servicePercent}%)</span><strong>{money(totals.service)}</strong></div>
        <div><span>{t('QQS (включён)', 'QQS (kiritilgan)', 'QQS (included)')}</span><strong>{money(totals.vat)}</strong></div>
      </div>}
      <div className={`pos-stage-total${stage === 'bill' ? ' highlighted' : ''}`}><span>{t('Итоговая сумма:', 'Jami summa:', 'Total amount:')}</span><strong>{money(stage === 'orders' ? totals.subtotal : totals.total)}</strong></div>
      {stage === 'orders' ? !readOnly && <button className="pos-primary-btn" disabled={!selectedIds.length} onClick={() => {
        if (!selectedIds.length) return
        onDelivered(selectedIds); setChecked(new Set())
      }}>{t('Подтвердить доставку', 'Yetkazilganini tasdiqlash', 'Confirm delivery')}</button>
        : <>
          <div className={onPayBill ? 'pos-payment-buttons' : 'pos-precheck-actions'}>
            <button className="pos-primary-btn" disabled={readOnly || !billAvailable || printing} onClick={() => void issueBill()}>{billPrintedAt
              ? t('Распечатать снова', 'Qayta chiqarish', 'Print again')
              : userRole === 'cashier' ? t('Распечатать аванс-чек', 'Avans chekni chiqarish', 'Print advance check')
                : t('Распечатать счёт', 'Hisobni chiqarish', 'Print bill')}</button>
            {onPayBill && <button className="pos-primary-btn green" disabled={readOnly || !billAvailable || table?.status !== 'payment_pending' || !billPrintedAt || printing} onClick={onPayBill}>{t('Перейти к оплате', 'To‘lovga o‘tish', 'Go to payment')}</button>}
          </div></>}
    </div>
    {markingItem && <MarkingModal key={`${markingItem.id}:${markingItem.markCodes?.length || 0}`} itemName={markingItem.menuItem.name} existingCodes={items.flatMap(item => item.markCodes || [])} allowDuplicates={!!markingItem.menuItem.draft} onCancel={() => setMarkingId(null)} onConfirm={code => {
      const updated = { ...markingItem, markCodes: [...(markingItem.markCodes || []), code] }
      onItemsChange(items.map(item => item.id === updated.id ? updated : item))
      if (hasRequiredMarking(updated, readyQuantity(updated))) { setMarkingId(null); setChecked(previous => new Set(previous).add(updated.id)) }
    }} />}
    {printing && <PrintLoadingModal stayOnError onCancel={() => { setPrinting(false); printBusy.current = false }}
      task={() => runAvansPrint({ orderItems: items, table, guestCount, staffName, userRole, shiftNumber, orderNum: printNumber.current, servicePercent })}
      onComplete={() => { setPrinting(false); printBusy.current = false; onBillPrinted() }} />}
  </div>
}
