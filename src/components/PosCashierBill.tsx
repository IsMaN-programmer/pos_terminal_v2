import { useState } from 'react'
import type { KitchenTicket, OrderItem, Table } from '../data/types'
import { useT } from '../i18n'
import { calculateOrderTotals } from '../utils/orderTotals'
import { hasRequiredMarking } from '../utils/orderWorkflow'
import { tableLabel, zoneLabel } from './PosTableMap'
import type { FiscalCheckoutActions } from './CheckReceipt'
import PosIcon from './PosIcon'
import KitchenStatus, { kitchenItemStatus } from './KitchenStatus'
import OrderItemQuantity from './OrderItemQuantity'
import { findStockGoodForMenuItem, useStockGoods } from '../services/menuInventory'

interface Props {
  items: OrderItem[]; table: Table | null; tableName: string; waiterName?: string
  selfOrder?: boolean; directPayment?: boolean; kitchenTickets?: KitchenTicket[]
  servicePercent: number; totals: ReturnType<typeof calculateOrderTotals>
  selectedMethod: 'cash' | 'card' | 'uzqr' | null; split: boolean
  onBack: () => void; onItemsChange?: (items: OrderItem[]) => void; checkout: FiscalCheckoutActions
  onMethod: (method: 'cash' | 'card' | 'uzqr') => void; onSplit: () => void; onDiscount: () => void; onPromo: () => void
  onMarking: (id: number) => void
}

export function FiscalPaymentButtons({ checkout, ready, directPayment = false }: { checkout: FiscalCheckoutActions; ready: boolean; directPayment?: boolean }) {
  const t = useT()
  return <div className="pos-payment-buttons">
    <button className="pos-primary-btn green" disabled={!ready || checkout.busy || (checkout.issued && !checkout.canRetryPrint)} onClick={checkout.issue}>
      {directPayment ? t('Печать чека', 'Chekni chop etish', 'Print receipt') : t('Распечатать счёт', 'Hisobni chiqarish', 'Print bill')}
    </button>
    <button className="pos-primary-btn" disabled={!ready || checkout.busy || (directPayment && !checkout.issued)} onClick={checkout.complete}>{t('Оплата', 'To‘lov', 'Payment')}</button>
  </div>
}

export default function PosCashierBill({ items, table, tableName, waiterName, selfOrder = false, directPayment = false, kitchenTickets = [], servicePercent, totals,
  selectedMethod, split, onBack, onItemsChange, checkout, onMethod, onSplit, onDiscount, onPromo, onMarking }: Props) {
  const t = useT()
  const [removeId, setRemoveId] = useState<number | null>(null)
  const [reason, setReason] = useState('')
  const locked = checkout.busy || checkout.issued
  const showRemoval = !selfOrder && !directPayment
  const stock = useStockGoods()
  const money = (value: number) => `${value.toLocaleString()} ${t('сум', 'so‘m', 'sum')}`
  return <>
    <div className="pos-order-heading"><button className="pos-icon-btn" disabled={locked} onClick={onBack} aria-label={t('Назад', 'Orqaga', 'Back')}><PosIcon name="back" /></button>
      <strong>{zoneLabel(table?.zone || '', t)}: <span>{tableLabel(tableName, t)}</span></strong>
      {waiterName && <span className="pos-cashier-waiter"><strong>{waiterName}</strong><small>{t('Официант', 'Ofitsiant', 'Waiter')}</small></span>}
    </div>
    <h3 className="pos-panel-heading">{t('Детали счёта', 'Hisob tafsilotlari', 'Bill details')}</h3>
    <div className="pos-stage-list" inert={locked}><table className="pos-ledger"><thead><tr><th>{t('Название блюда', 'Taom nomi', 'Dish name')}</th><th>{t('Кол-во', 'Soni', 'Qty')}</th><th>{t('Цена', 'Narxi', 'Price')}</th><th>{t('Итого', 'Jami', 'Total')}</th>{showRemoval && <th />}</tr></thead>
      <tbody>{items.map(item => {
        const status = kitchenItemStatus(item.id, kitchenTickets)
        return <tr key={item.id}><td><span>{item.menuItem.name}</span>{item.menuItem.mxikMarking && <button className="pos-marking-check" disabled={item.menuItem.draft && item.draftMarkPaid} onClick={() => onMarking(item.id)} aria-label={t('Маркировка', 'Markirovka', 'Labeling')}><PosIcon name={hasRequiredMarking(item) ? 'delivered' : 'emptyCheck'} /></button>}
          {status && <div className="pos-bill-kitchen-status"><KitchenStatus status={status} /></div>}</td>
          <td>{directPayment && onItemsChange ? <OrderItemQuantity item={item} stock={findStockGoodForMenuItem(stock, item.menuItem)} deferMarking
            onChange={updated => onItemsChange(items.map(row => row.id === item.id ? updated : row))}
            onRemove={() => onItemsChange(items.filter(row => row.id !== item.id))} /> : item.quantity}</td>
          <td>{item.unitPrice.toLocaleString()}</td><td>{item.total.toLocaleString()}</td>{showRemoval && <td><button className="pos-remove-dish" aria-label={t(`Удалить: ${item.menuItem.name}`, `O‘chirish: ${item.menuItem.name}`, `Remove: ${item.menuItem.name}`)} onClick={() => { setReason(''); setRemoveId(item.id) }}><svg width="18" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7" /></svg></button></td>}
        </tr>
      })}</tbody></table></div>
    <div className="pos-stage-footer"><div className="pos-bill-subtotals">
      <div><span>{t('Сумма блюд', 'Taomlar summasi', 'Dishes subtotal')}</span><strong>{money(totals.subtotal)}</strong></div>
      <div><span>{t('Сервис', 'Xizmat haqi', 'Service charge')} ({servicePercent}%)</span><strong>{money(totals.service)}</strong></div>
      <div><span>{t('QQS (включён)', 'QQS (kiritilgan)', 'QQS (included)')}</span><strong>{money(totals.vat)}</strong></div>
      {totals.discount > 0 && <div><span>{t('Скидка', 'Chegirma', 'Discount')}</span><strong>−{money(totals.discount)}</strong></div>}
    </div><div className="pos-stage-total"><span>{t('Итоговая сумма:', 'Jami summa:', 'Total amount:')}</span><strong>{money(totals.total)}</strong></div>
    <details className="pos-payment-extras" inert={locked}><summary>{t('Скидка и промокод', 'Chegirma va promokod', 'Discount and promo code')}</summary><button onClick={onDiscount}>{t('Скидка', 'Chegirma', 'Discount')}</button><button onClick={onPromo}>{t('Промокод', 'Promokod', 'Promo code')}</button></details>
    <div className="pos-payment-methods" inert={locked}>
      <button className={selectedMethod === 'cash' ? 'active' : ''} onClick={() => onMethod('cash')}>{t('Наличные', 'Naqd', 'Cash')}</button>
      <button className={selectedMethod === 'card' ? 'active' : ''} onClick={() => onMethod('card')}>{t('Карта', 'Karta', 'Card')}</button>
      <button className={split ? 'active' : ''} onClick={onSplit}>{t('Смешанная', 'Aralash', 'Mixed')}</button>
      <button className={selectedMethod === 'uzqr' ? 'active' : ''} onClick={() => onMethod('uzqr')}>UzQR</button>
    </div>
    <FiscalPaymentButtons checkout={checkout} ready={items.length > 0 && (!!selectedMethod || split)} directPayment={directPayment} />
    </div>
    {removeId !== null && <div className="modal-overlay" onClick={() => setRemoveId(null)}><div className="modal-content" role="dialog" aria-modal="true" onClick={event => event.stopPropagation()}>
      <h3 className="modal-title">{t('Удалить блюдо?', 'Taomni o‘chirish?', 'Remove dish?')}</h3><p>{items.find(item => item.id === removeId)?.menuItem.name}</p>
      <label className="pos-modal-label">{t('Причина удаления', 'O‘chirish sababi', 'Reason for removal')}<select className="modal-input" value={reason} onChange={event => setReason(event.target.value)}><option value="">{t('Выберите причину', 'Sababni tanlang', 'Select reason')}</option>
        {[t('Ошибка в заказе', 'Buyurtmadagi xato', 'Order error'), t('Отказ гостя', 'Mehmon rad etdi', 'Guest declined'), t('Блюдо недоступно', 'Taom mavjud emas', 'Dish unavailable')].map(value => <option key={value}>{value}</option>)}</select></label>
      <div className="modal-actions"><button className="modal-btn cancel" onClick={() => setRemoveId(null)}>{t('Отмена', 'Bekor qilish', 'Cancel')}</button><button className="modal-btn save" disabled={!reason} onClick={() => { onItemsChange?.(items.filter(item => item.id !== removeId)); setRemoveId(null) }}>{t('Удалить', 'O‘chirish', 'Remove')}</button></div>
    </div></div>}
  </>
}
