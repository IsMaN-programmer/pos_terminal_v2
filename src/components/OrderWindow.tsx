import { useState } from 'react'
import { createPortal } from 'react-dom'
import type { OrderItem } from '../data/types'
import { OrderIcon } from './Icons'
import CommentModal from './CommentModal'
import ModifierModal, { type AddonSelection } from './ModifierModal'
import OrderItemQuantity from './OrderItemQuantity'
import { findStockGoodForMenuItem, useStockGoods } from '../services/menuInventory'
import { useT, locale } from '../i18n'
import { useExtraPrinters } from './useExtraPrinters'
import PosIcon from './PosIcon'

interface OrderWindowProps {
  items: OrderItem[]
  onItemsChange: (items: OrderItem[]) => void
  tableName: string
  guestCount: number
  onGuestCountChange?: (v: number) => void
  onBack?: () => void
  onSendToKitchen?: () => void
  kitchenScreen?: boolean
  inert?: boolean
  onPayment?: () => void
  onChangeTable?: () => void
  onCancelOrder?: () => void
  onReserveTable?: () => void
  isReserved?: boolean
  onCancelBooking?: () => void
  orderActionsLocked?: boolean
  embed?: boolean
  orderComment?: string
  onOrderCommentChange?: (v: string) => void
  orderTags?: string[]
  onOrderTagsChange?: (v: string[]) => void
  orderModifiers?: string[]
  onOrderModifiersChange?: (v: string[]) => void
  onShowToast?: (msg: string) => void
  deferMarking?: boolean
  minimumQuantities?: Record<number, number>
}

export default function OrderWindow({
  items, onItemsChange, tableName, guestCount, onGuestCountChange, onBack, onSendToKitchen, kitchenScreen = false, inert, onPayment, onChangeTable, onCancelOrder,
  onReserveTable, isReserved = false, onCancelBooking, orderActionsLocked = false, embed,
  orderComment = '', onOrderCommentChange, orderTags = [], onOrderTagsChange,
  orderModifiers = [], onOrderModifiersChange, onShowToast, deferMarking = false, minimumQuantities = {},
}: OrderWindowProps) {
  const t = useT()
  const extraPrinters = useExtraPrinters()
  const printerNames = new Map(extraPrinters.map(printer => [printer.id, printer.name]))
  const [routingItemId, setRoutingItemId] = useState<number | null>(null)
  const canRoute = (id: number) => !!onSendToKitchen && !!extraPrinters.length && !minimumQuantities[id] && !inert
  const routingItem = items.find(item => item.id === routingItemId && canRoute(item.id))
  const routedPrinter = extraPrinters.find(printer => printer.id === routingItem?.printerId)
  const defaultDestination = kitchenScreen ? t('Экран кухни', 'Oshxona ekrani', 'Kitchen display') : t('Принтер кухни', 'Oshxona printeri', 'Kitchen printer')
  const destinations = [{ id: undefined, name: defaultDestination }, ...extraPrinters]
  const now = new Date()
  const dateStr = now.toLocaleDateString(locale())
  const timeStr = now.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })
  const [showCommentModal, setShowCommentModal] = useState(false)
  const [showModifierModal, setShowModifierModal] = useState(false)
  const stock = useStockGoods()

  function removeItem(id: number) {
    if (minimumQuantities[id]) return
    onItemsChange(items.filter(item => item.id !== id))
  }

  function handleSaveComment(comment: string, tags: string[]) {
    onOrderCommentChange?.(comment)
    onOrderTagsChange?.(tags)
    setShowCommentModal(false)
  }

  function handleSendToKitchenClick() {
    if (isReserved) {
      onShowToast?.(t('Сначала отмените бронь!', 'Avval bronni bekor qiling!', 'Please cancel the reservation first!'))
      return
    }
    onSendToKitchen?.()
  }

  const hasComment = orderComment || orderTags.length > 0
  const grandTotal = items.reduce((sum, item) => sum + item.total, 0)
  const addonItems = items.filter(item => item.menuItem.category === 'Добавка')
  const hasAddons = addonItems.length > 0
  const dishes = items
    .filter(item => item.menuItem.category !== 'Добавка')
    .map(d => ({ id: d.menuItem.id, name: d.menuItem.name, quantity: d.quantity }))
  const initialAddons: AddonSelection[] = addonItems.map(i => ({
    id: i.menuItem.id,
    name: i.menuItem.name,
    photo: i.menuItem.photo,
    price: i.menuItem.price,
    mxik: i.menuItem.mxik,
    mxikName: i.menuItem.mxikName,
    unit: i.menuItem.unit,
    unitCode: i.menuItem.unitCode,
    marking: i.menuItem.mxikMarking,
    quantity: i.quantity,
    printerId: i.printerId,
    mode: i.modifierMode ?? (i.dishBindings?.length ? 'dish' : 'general'),
    bindings: i.dishBindings ?? i.savedDishBindings ?? [],
  }))

  function handleSaveModifiers(addons: AddonSelection[], mods: string[]) {
    onOrderModifiersChange?.(mods)
    const withoutAddons = items.filter(item => item.menuItem.category !== 'Добавка')
    let nextId = Math.max(0, ...items.map(item => item.id)) + 1
    const newItems: OrderItem[] = addons.map(a => {
      const previous = addonItems.find(item => item.menuItem.id === a.id)
      return {
      ...previous,
      id: previous?.id ?? nextId++,
      menuItem: {
        id: a.id,
        name: a.name,
        price: a.price,
        category: 'Добавка',
        unit: a.unit,
        unitCode: a.unitCode,
        photo: a.photo,
        mxik: a.mxik,
        mxikName: a.mxikName,
        mxikMarking: a.marking,
      },
      quantity: a.quantity,
      printerId: a.printerId,
      markCodes: previous?.markCodes,
      unitPrice: a.price,
      total: a.price * a.quantity,
      dishBindings: a.mode === 'dish' ? a.bindings?.filter(b => b.count > 0) : undefined,
      modifierMode: a.mode,
      savedDishBindings: a.bindings,
    } })
    onItemsChange([...withoutAddons, ...newItems])
    setShowModifierModal(false)
  }

  return (
    <div className="screen order-screen" inert={inert}>
      {showCommentModal && (
        <CommentModal
          initialComment={orderComment}
          initialTags={orderTags}
          onSave={handleSaveComment}
          onCancel={() => setShowCommentModal(false)}
        />
      )}
      {showModifierModal && (
        <ModifierModal
          initialSelected={orderModifiers}
          initialAddons={initialAddons}
          dishes={dishes}
          onSave={handleSaveModifiers}
          onCancel={() => setShowModifierModal(false)}
        />
      )}
      {!embed && (
        <div className="screen-header">
          <h1 className="screen-title">
            <OrderIcon />
            {t('Окно заказа', 'Buyurtma oynasi', 'Order window')}
          </h1>
          <div className="menu-header-btns">
            {onBack && (
              <button className="menu-header-btn back" onClick={onBack}>{t('Назад', 'Orqaga', 'Back')}</button>
            )}
            {onSendToKitchen && (
              <button
              className={`menu-header-btn continue`}
              onClick={handleSendToKitchenClick}
            >
              {t('Отправить на кухню', 'Oshxonaga yuborish', 'Send to kitchen')}
            </button>
            )}
            {onPayment && (
              <button className="menu-header-btn continue" onClick={onPayment}>{t('Продолжить', 'Davom etish', 'Continue')}</button>
            )}
          </div>
        </div>
      )}

      <div className="order-info-bar">
        {embed ? (
          <>
            <div className="order-info-item order-title-embed-item">
              <span className="order-info-value">{tableName}</span>
              <span className="order-title-embed-sep">|</span>
              <span>{t('Окно заказа', 'Buyurtma oynasi', 'Order window')}</span>
            </div>
            <div className="order-info-item order-guests-embed">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                <circle cx="9" cy="7" r="4" /><path d="M23 21v-2a4 4 0 0 0-3-3.87" />
                <path d="M16 3.13a4 4 0 0 1 0 7.75" />
              </svg>
              <div className="qty-controls">
                <button className="qty-btn" onClick={() => onGuestCountChange?.(Math.max(1, guestCount - 1))}><PosIcon name="minus" /></button>
                <span className="qty-value">{guestCount}</span>
                <button className="qty-btn" onClick={() => onGuestCountChange?.(guestCount + 1)}><PosIcon name="plus" /></button>
              </div>
            </div>
          </>
        ) : (
          <>
            <div className="order-info-item">
              <span className="order-info-label">{t('Стол:', 'Stol:', 'Table:')}</span>
              <span className="order-info-value">{tableName}</span>
            </div>
            <div className="order-info-item">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                <circle cx="9" cy="7" r="4" /><path d="M23 21v-2a4 4 0 0 0-3-3.87" />
                <path d="M16 3.13a4 4 0 0 1 0 7.75" />
              </svg>
              <div className="qty-controls" style={{ display: 'inline-flex', marginLeft: 4 }}>
                <button className="qty-btn" onClick={() => onGuestCountChange?.(Math.max(1, guestCount - 1))}><PosIcon name="minus" /></button>
                <span className="qty-value">{guestCount}</span>
                <button className="qty-btn" onClick={() => onGuestCountChange?.(guestCount + 1)}><PosIcon name="plus" /></button>
              </div>
              <span style={{ marginLeft: 4 }}>{t('чел.', 'kishi', 'persons')}</span>
            </div>
            <div className="order-info-item">
              <span>{dateStr}</span>
              <span className="order-info-time">{timeStr}</span>
            </div>
          </>
        )}
      </div>


      {routingItem && createPortal(<div className="modal-overlay printer-modal-overlay" onClick={() => setRoutingItemId(null)}>
        <div className="confirm-modal dish-printer-modal" role="dialog" aria-modal="true" aria-labelledby="dish-printer-title" onClick={e => e.stopPropagation()}>
          <div className="extra-printer-heading"><h3 id="dish-printer-title">{routingItem.menuItem.name}</h3><button type="button" className="dish-printer-close" aria-label={t('Закрыть', 'Yopish', 'Close')} onClick={() => setRoutingItemId(null)}>✕</button></div>
          <div className="dish-printer-choices">
            {destinations.map(destination => {
              const selected = routedPrinter?.id === destination.id
              return <button key={destination.id ?? 'kitchen'} type="button" aria-pressed={selected} className={`dish-printer-choice${selected ? ' selected' : ''}`} onClick={() => {
                onItemsChange(items.map(item => item.id === routingItem.id ? { ...item, printerId: destination.id } : item))
                setRoutingItemId(null)
              }}>
                <span>{destination.name}</span>
                {selected && <span aria-hidden="true">✓</span>}
              </button>
            })}
          </div>
        </div>
      </div>, document.body)}

      {embed && <h3 className="pos-panel-heading">{t('Выбранные блюда', 'Tanlangan taomlar', 'Selected dishes')}</h3>}
      <div className="order-table-wrap">
        <table className="order-table">
          <thead>
            <tr>
              <th>{t('Название блюда', 'Taom nomi', 'Dish name')}</th>
              <th>{t('Кол-во', 'Soni', 'Qty')}</th>
              <th>{t('Цена', 'Narx', 'Price')}</th>
              <th>{t('Итого', 'Jami', 'Total')}</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {items.map(item => {
              const printerName = item.printerId ? printerNames.get(item.printerId) : undefined
              return <tr key={item.id}>
                <td className="order-product-cell">
                  {canRoute(item.id) ? <button type="button" className="order-product-name pos-dish-routing" onClick={() => setRoutingItemId(item.id)} aria-label={t(`Выбрать принтер: ${item.menuItem.name}`, `Printer tanlash: ${item.menuItem.name}`, `Choose printer: ${item.menuItem.name}`)} title={printerName || defaultDestination}>{item.menuItem.name}</button> : <span className="order-product-name">{item.menuItem.name}</span>}
                  {printerName && <small className="pos-dish-print-route">{printerName}</small>}
                </td>
                <td>
                  <OrderItemQuantity item={item} stock={findStockGoodForMenuItem(stock, item.menuItem)}
                    minimum={minimumQuantities[item.id]} deferMarking={deferMarking}
                    onChange={updated => onItemsChange(items.map(row => row.id === item.id ? updated : row))} />
                </td>
                <td className="order-price-cell">{item.unitPrice.toLocaleString()}</td>
                <td className="order-total-cell">{item.total.toLocaleString()}</td>
                <td>
                  <button className="order-remove-btn" disabled={!!minimumQuantities[item.id]} aria-label={t('Удалить блюдо', 'Taomni o‘chirish', 'Remove dish')} onClick={() => removeItem(item.id)}><PosIcon name="remove" /></button>
                </td>
              </tr>
            })}
          </tbody>
        </table>
      </div>

      <div className="order-bottom">
        <div className="order-footer-actions">
          {embed && (
            <div className="order-grand-total">
              <span className="grand-total-label">{t('Итого:', 'Jami:', 'Total:')}</span>
              <span className="grand-total-value">{grandTotal.toLocaleString()} {t('сум', 'so\'m', 'sum')}</span>
            </div>
          )}
          {onSendToKitchen && (
            <button
              className="order-action-btn send"
              onClick={handleSendToKitchenClick}
            >
              {t('Отправить на кухню', 'Oshxonaga yuborish', 'Send to kitchen')}
            </button>
          )}
          {onPayment && (
            <button
              className="order-action-btn send"
              onClick={onPayment}
            >
              {t('Продолжить', 'Davom etish', 'Continue')}
            </button>
          )}
          <div className="order-footer-row">
            <button className={`order-action-btn${hasComment ? ' modified' : ' primary'}`} onClick={() => setShowCommentModal(true)}>
              {hasComment ? t('✎ Изменить комментарий', '✎ Izohni o\'zgartirish', '✎ Edit comment') : t('Добавить комментарий', 'Izoh qo\'shish', 'Add comment')}
            </button>
            <button className={`order-action-btn${hasAddons || orderModifiers.length > 0 ? ' modified' : ' primary'}`} onClick={() => setShowModifierModal(true)}>
              {hasAddons || orderModifiers.length > 0 ? t('✎ Изменить модификаторы', '✎ Modifikatorlarni o\'zgartirish', '✎ Edit modifiers') : t('Модификатор', 'Modifikator', 'Modifier')}
            </button>
          </div>

          <div className="order-footer-split-row">
            {isReserved && onCancelBooking ? (
              <button
                className={`order-action-btn cancel-booking-btn${orderActionsLocked ? ' disabled' : ''}`}
                disabled={orderActionsLocked}
                onClick={orderActionsLocked ? undefined : onCancelBooking}
              >
                {t('Отменить бронь', 'Bronni bekor qilish', 'Cancel reservation')}
              </button>
            ) : onReserveTable ? (
              <button
                className={`order-action-btn reserve-table-btn${orderActionsLocked ? ' disabled' : ''}`}
                disabled={orderActionsLocked}
                onClick={orderActionsLocked ? undefined : onReserveTable}
              >
                {t('Бронь', 'Bron qilish', 'Reservation')}
              </button>
            ) : null}

            {onCancelOrder ? (
              <button
                className={`order-action-btn cancel-order${orderActionsLocked ? ' disabled' : ''}`}
                disabled={orderActionsLocked}
                onClick={orderActionsLocked ? undefined : onCancelOrder}
              >
                {t('Отменить заказ', 'Buyurtmani bekor qilish', 'Cancel order')}
              </button>
            ) : onChangeTable ? (
              <button className="order-action-btn table-change" onClick={onChangeTable}>
                {t('Сменить стол', 'Stolni almashtirish', 'Change table')}
              </button>
            ) : null}
          </div>
        </div>

        {!embed && (
          <div className="order-grand-total">
            <span className="grand-total-label">{t('Итого:', 'Jami:', 'Total:')}</span>
            <span className="grand-total-value">{grandTotal.toLocaleString()} {t('сум', 'so\'m', 'sum')}</span>
          </div>
        )}
      </div>
    </div>
  )
}
