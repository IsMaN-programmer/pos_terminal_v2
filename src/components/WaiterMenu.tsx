import { useState, useEffect, useMemo, useRef, type ReactNode } from 'react'
import type { KitchenItem, KitchenTicket, OrderItem, Table } from '../data/types'
import MenuSelection, { useMenu } from './MenuSelection'
import OrderWindow from './OrderWindow'
import PrintLoadingModal from './PrintLoadingModal'
import { buildKitchenItems, kitchenDestinations, type SentCount } from '../utils/kitchenItems'
import { prepareKitchenPrints, runKitchenPrints, type KitchenPrintTask } from '../utils/kitchenPrint'
import { useExtraPrinters } from './useExtraPrinters'
import { useT } from '../i18n'
import OrderStages from './OrderStages'
import { canIssueBill, sentQuantity, protectSentItems } from '../utils/orderWorkflow'
import { zoneLabel, tableLabel } from './PosTableMap'
import PosOrderActions from './PosOrderActions'
import PosIcon from './PosIcon'

interface WaiterMenuProps {
  selectedTable: Table | null
  items: OrderItem[]
  onItemsChange: (items: OrderItem[]) => void
  guestCount: number
  onGuestCountChange: (v: number) => void
  onBack: () => void
  onKitchenPrinted: (printed?: KitchenItem[]) => void
  onKitchenProgress: (printed: KitchenItem[]) => void
  onKitchenScreenSend?: (items: KitchenItem[]) => Promise<void>
  kitchenTickets?: KitchenTicket[]
  kitchenLoadError?: string
  readOnly?: boolean
  onCancelOrder?: () => void
  onReserveTable?: () => void
  isReserved?: boolean
  onCancelBooking?: () => void
  orderActionsLocked?: boolean
  onPayment?: () => void
  onPayBill?: () => void
  userRole?: string
  staffName: string
  orderOpenTime: string
  kitchenSent: SentCount[]
  kitchenReady?: SentCount[]
  orderComment: string
  onOrderCommentChange: (v: string) => void
  orderTags: string[]
  onOrderTagsChange: (v: string[]) => void
  orderModifiers: string[]
  onOrderModifiersChange: (v: string[]) => void
  onShowToast?: (msg: string) => void
  deliveredQuantities?: Record<number, number>
  billOrderNum?: number
  billPrintedAt?: string
  shiftNumber?: string
  onConfirmDelivery?: (ids: number[]) => void
  onBillNumber?: (number: number) => void
  onBillPrinted?: () => void
  cashierPanel?: ReactNode
  cashierLocked?: boolean
  availableTables?: Table[]
  staffId?: number
  onMoveTable?: (table: Table) => void
  onTransferWaiter?: (staff: { id: number; name: string }) => void
}

export default function WaiterMenu({
  selectedTable, items, onItemsChange, guestCount, onGuestCountChange, onBack,
  onKitchenPrinted, onKitchenProgress, onKitchenScreenSend, kitchenTickets = [], kitchenLoadError, readOnly = false,
  onCancelOrder, onReserveTable, isReserved, onCancelBooking, orderActionsLocked, onPayment, onPayBill, userRole, staffName, orderOpenTime, kitchenSent, kitchenReady = kitchenSent,
  orderComment, onOrderCommentChange, orderTags, onOrderTagsChange,
  orderModifiers, onOrderModifiersChange, onShowToast, deliveredQuantities = {}, billOrderNum, billPrintedAt,
  shiftNumber = '001', onConfirmDelivery, onBillNumber, onBillPrinted, cashierPanel, cashierLocked = false, availableTables = [], staffId, onMoveTable, onTransferWaiter,
}: WaiterMenuProps) {
  const t = useT()
  const [markCodes, setMarkCodes] = useState<Record<number, string[]>>({})
  const [pouredLiters, setPouredLiters] = useState<Record<number, number>>({})
  const pendingMark = useRef<{ itemId: number; code: string } | null>(null)
  const pendingPour = useRef<{ itemId: number; liters: number } | null>(null)
  const [printing, setPrinting] = useState<KitchenPrintTask[] | null>(null)
  const extraPrinters = useExtraPrinters()
  const preparingPrint = useRef(false)
  const [dispatching, setDispatching] = useState(false)
  const [mobileOrderOpen, setMobileOrderOpen] = useState(false)
  const menuItems = useMenu()
  const [stage, setStage] = useState<'menu' | 'orders' | 'bill'>('menu')
  const hasSent = kitchenSent.some(item => item.quantity > 0)
  const billAvailable = canIssueBill(items, kitchenReady, deliveredQuantities)
  const minimumQuantities = Object.fromEntries(items.map(item => [item.id, sentQuantity(item, kitchenSent)]))

  const totalCount = useMemo(() => items.reduce((s, i) => s + i.quantity, 0), [items])
  const grandTotal = useMemo(() => items.reduce((s, i) => s + i.total, 0), [items])

  useEffect(() => {
    setMobileOrderOpen(false)
    setStage(billPrintedAt && selectedTable?.status === 'payment_pending' ? 'bill' : hasSent || selectedTable?.status === 'ordered' ? 'orders' : 'menu')
  }, [selectedTable?.id])
  useEffect(() => { if (stage === 'bill' && !billAvailable && !kitchenLoadError) setStage(hasSent ? 'orders' : 'menu') }, [billAvailable, hasSent, stage, kitchenLoadError])

  function updateItems(next: OrderItem[]) {
    if (readOnly || dispatching) return
    onItemsChange(onPayment ? next : protectSentItems(items, next, kitchenSent))
  }

  const markedCodes = useMemo(() => {
    const map: Record<number, string[]> = {}
    for (const i of items) {
      const codes = [...new Set([...(i.markCodes || []), ...(markCodes[i.menuItem.id] || [])])]
      if (codes.length) map[i.menuItem.id] = codes
    }
    return map
  }, [items, markCodes])

  const [selected, setSelected] = useState<Set<number>>(() =>
    new Set(items.filter(i => i.menuItem.category !== 'Добавка').map(i => i.menuItem.id))
  )

  useEffect(() => {
    setSelected(new Set(items.filter(i => i.menuItem.category !== 'Добавка').map(i => i.menuItem.id)))
  }, [items])

  function buildOrderItems(sel: Set<number>, pm?: { itemId: number; code: string } | null, pour?: { itemId: number; liters: number } | null): OrderItem[] {
    const dishes = items.filter(i => i.menuItem.category !== 'Добавка')
    const existingMap = new Map(dishes.map(e => [e.menuItem.id, e]))
    const baseId = items.reduce((m, i) => Math.max(m, i.id), 0)
    const dishItems: OrderItem[] = menuItems
      .filter(item => sel.has(item.id))
      .map((item, idx) => {
        const prev = existingMap.get(item.id)
        const savedMenu = prev?.menuItem || item
        const price = prev?.unitPrice ?? item.price
        const qty = prev
          ? prev.quantity
          : (item.draft ? ((pour && pour.itemId === item.id ? pour.liters : (pouredLiters[item.id] || 0))) : 1)
        const newCode = pm?.itemId === item.id ? pm.code : undefined
        const codes = savedMenu.draft
          ? newCode ? [newCode] : prev?.markCodes
          : [...new Set([...(prev?.markCodes || []), ...(markCodes[item.id] || []), ...(newCode ? [newCode] : [])])]
        return {
          ...prev,
          id: prev ? prev.id : baseId + 1 + idx,
          printerId: prev?.printerId,
          comment: prev?.comment,
          menuItem: savedMenu,
          quantity: qty,
          unitPrice: price,
          total: savedMenu.draft ? Math.round(price * qty / (savedMenu.draftLiters || 1)) : price * qty,
          markCodes: savedMenu.mxikMarking ? codes : undefined,
        }
      })
    const addonItems = items.filter(e => e.menuItem.category === 'Добавка')
    const archivedDishes = dishes.filter(dish => sel.has(dish.menuItem.id) && !menuItems.some(item => item.id === dish.menuItem.id))
    return [...dishItems, ...archivedDishes, ...addonItems]
  }

  function handleSelectionChange(next: Set<number>) {
    const pm = pendingMark.current
    const pour = pendingPour.current
    pendingMark.current = null
    pendingPour.current = null
    setSelected(next)
    updateItems(buildOrderItems(next, pm, pour))
  }

  function handleItemsChange(nextItems: OrderItem[]) {
    updateItems(nextItems)
    setSelected(new Set(nextItems.filter(i => i.menuItem.category !== 'Добавка').map(i => i.menuItem.id)))
  }

  const { routedPrintItems } = useMemo(
    () => buildKitchenItems(items, kitchenSent, extraPrinters),
    [items, kitchenSent, extraPrinters]
  )

  async function handleSendToKitchen() {
    if (printing || preparingPrint.current) return
    if (kitchenLoadError) { onShowToast?.(kitchenLoadError); return }
    if (isReserved) {
      alert(t('Нельзя отправить на кухню, пока не отменена бронь', 'Bron bekor qilinmaguncha oshxonaga yuborib bo\'lmaydi', 'Cannot send to kitchen while reservation is active'))
      return
    }
    if (routedPrintItems.length === 0) return
    const destinations = kitchenDestinations(routedPrintItems, !!onKitchenScreenSend)
    preparingPrint.current = true
    setDispatching(true)
    try {
      const tasks = destinations.print.length
        ? await prepareKitchenPrints(destinations.print, t('КУХНЯ', 'OSHXONA', 'KITCHEN'))
        : []
      if (onKitchenScreenSend && destinations.screen.length) {
        await onKitchenScreenSend(destinations.screen)
        setStage('orders')
      }
      if (tasks.length) setPrinting(tasks)
    } catch (error) { onShowToast?.(error instanceof Error ? error.message : String(error)) }
    finally { preparingPrint.current = false; setDispatching(false) }
  }

  return (
    <div className={`menu-split${mobileOrderOpen ? ' mobile-sheet-open' : ''}`}>
      {mobileOrderOpen && (
        <div className="mobile-sheet-backdrop" onClick={() => setMobileOrderOpen(false)} />
      )}
      <button
        type="button"
        className="mobile-order-bar"
        onClick={() => setMobileOrderOpen(true)}
      >
        <span className="mobile-order-bar-count">{totalCount}</span>
        <span className="mobile-order-bar-text">
          {grandTotal > 0
            ? `${grandTotal.toLocaleString()} ${t('сум', 'so‘m', 'sum')}`
            : t('Заказ пуст', 'Buyurtma bo‘sh', 'Order is empty')}
        </span>
        <span className="mobile-order-bar-chevron">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="18 15 12 9 6 15" />
          </svg>
        </span>
      </button>
      <div className="menu-split-left" inert={cashierLocked || readOnly || dispatching || (!!kitchenLoadError && !cashierPanel)}>
        <MenuSelection
          selectedTable={selectedTable}
          onContinue={() => {}}
          onBack={onBack}
          embed
          deferMarking
          minimumSelected={!onPayment ? new Set(items.filter(item => minimumQuantities[item.id] > 0).map(item => item.menuItem.id)) : undefined}
          selected={selected}
          onSelectedChange={handleSelectionChange}
          onMarked={(itemId, code) => {
            pendingMark.current = { itemId, code }
            setMarkCodes(prev => ({ ...prev, [itemId]: [...(prev[itemId] || []), code] }))
          }}
          onPoured={(itemId, liters) => {
            pendingPour.current = { itemId, liters }
            setPouredLiters(prev => ({ ...prev, [itemId]: liters }))
          }}
          markedCodes={markedCodes}
        />
      </div>
      <div className="menu-split-right mobile-order-sheet-wrap">
        <div className="mobile-sheet-header">
          <button type="button" className="mobile-sheet-handle" onClick={() => setMobileOrderOpen(false)} aria-label="close">
            <span />
          </button>
          <div className="mobile-sheet-title-row">
            <div className="mobile-sheet-title">
              {t('Окно заказа', 'Buyurtma oynasi', 'Order window')}
              {selectedTable?.name ? ` · ${selectedTable.name}` : ''}
            </div>
            <button type="button" className="mobile-sheet-close" onClick={() => setMobileOrderOpen(false)}>✕</button>
          </div>
        </div>
        {dispatching && <p className="pos-order-load-message" role="status">{t('Отправка на кухню…', 'Oshxonaga yuborilmoqda…', 'Sending to the kitchen…')}</p>}
        <div className="mobile-sheet-body" inert={dispatching}>
        {cashierPanel || <>
        <div className="pos-order-heading"><button className="pos-icon-btn" onClick={onBack} aria-label={t('Назад к столам', 'Stollarga qaytish', 'Back to tables')}><PosIcon name="back" /></button>
          <strong title={orderOpenTime}>{zoneLabel(selectedTable?.zone || '', t)}: <span>{tableLabel(selectedTable?.name || '', t)}</span></strong>
          {!readOnly && <div className="pos-guest-control"><img src="/pos-design/guests.png" alt="" /><div className="qty-controls"><button className="qty-btn" aria-label={t('Меньше гостей', 'Mehmonlarni kamaytirish', 'Fewer guests')} onClick={() => onGuestCountChange(Math.max(1, guestCount - 1))}><PosIcon name="minus" /></button><span className="qty-value">{guestCount}</span><button className="qty-btn" aria-label={t('Больше гостей', 'Mehmonlarni ko‘paytirish', 'More guests')} onClick={() => onGuestCountChange(guestCount + 1)}><PosIcon name="plus" /></button></div></div>}
          {!readOnly && !onPayment && <PosOrderActions tables={availableTables} currentStaffId={staffId} onMoveTable={onMoveTable} onTransferWaiter={onTransferWaiter} />}
        </div>
        {!onPayment && !readOnly && <div className="pos-order-tabs" role="tablist">
          <button role="tab" aria-selected={stage === 'menu'} className={stage === 'menu' ? 'active' : ''} onClick={() => setStage('menu')}>{t('Меню', 'Menyu', 'Menu')}</button>
          <button role="tab" aria-selected={stage === 'orders'} disabled={!hasSent} className={stage === 'orders' ? 'active' : ''} onClick={() => setStage('orders')}>{t('Заказы', 'Buyurtmalar', 'Orders')}</button>
          <button role="tab" aria-selected={stage === 'bill'} disabled={!billAvailable} className={stage === 'bill' ? 'active' : ''} onClick={() => setStage('bill')}>{t('Счёт', 'Hisob', 'Bill')}</button>
        </div>}
        {kitchenLoadError && <p className="pos-order-load-message" role="status">{kitchenLoadError}</p>}
        {readOnly || (stage !== 'menu' && !onPayment) ? <OrderStages stage={stage === 'bill' && !readOnly ? 'bill' : 'orders'} items={items} sent={kitchenSent} ready={kitchenReady} delivered={deliveredQuantities} table={selectedTable}
          guestCount={guestCount} staffName={staffName} shiftNumber={shiftNumber} billOrderNum={billOrderNum} billPrintedAt={billPrintedAt}
          kitchenTickets={kitchenTickets} userRole={userRole} readOnly={readOnly || !!kitchenLoadError} onPayBill={onPayBill}
          onItemsChange={handleItemsChange} onDelivered={ids => {
            onConfirmDelivery?.(ids)
            const next = { ...deliveredQuantities }
            for (const id of ids) { const item = items.find(row => row.id === id); if (item) next[id] = sentQuantity(item, kitchenReady) }
            if (canIssueBill(items, kitchenReady, next)) setStage('bill')
          }} onBillNumber={number => onBillNumber?.(number)}
          onBillPrinted={() => onBillPrinted?.()} onToast={onShowToast} /> :
        <OrderWindow
          items={items}
          onItemsChange={handleItemsChange}
          tableName={selectedTable?.name || ''}
          guestCount={guestCount}
          onGuestCountChange={onGuestCountChange}
          onSendToKitchen={onPayment ? undefined : handleSendToKitchen}
          onPayment={onPayment}
          onCancelOrder={onCancelOrder}
          onReserveTable={onReserveTable}
          isReserved={isReserved}
          onCancelBooking={onCancelBooking}
          orderActionsLocked={orderActionsLocked || hasSent}
          orderComment={orderComment}
          onOrderCommentChange={onOrderCommentChange}
          orderTags={orderTags}
          onOrderTagsChange={onOrderTagsChange}
          orderModifiers={orderModifiers}
          onOrderModifiersChange={onOrderModifiersChange}
          onShowToast={onShowToast}
          embed
          deferMarking
          inert={!!kitchenLoadError}
          kitchenScreen={!!onKitchenScreenSend}
          minimumQuantities={!onPayment ? minimumQuantities : undefined}
        />}
        </>}
        </div>
      </div>
      {printing && (
        <PrintLoadingModal
          stayOnError
          onError={error => { setPrinting(null); onShowToast?.(error instanceof Error ? error.message : String(error)) }}
          onCancel={() => setPrinting(null)}
          loadingLabel={t('Печать...', 'Chop etilmoqda...', 'Printing...')}
          doneLabel={t('Отправлено на кухню', 'Oshxonaga yuborildi', 'Sent to kitchen')}
          task={() => runKitchenPrints(printing, {
            tableLabel: selectedTable?.name || '',
            guestCount,
            orderComment,
            orderTags,
            orderModifiers,
            orderItems: items,
          }, onKitchenProgress)}
          onComplete={() => {
            setPrinting(null)
            onKitchenPrinted()
            setStage('orders')
          }}
        />
      )}
    </div>
  )
}
