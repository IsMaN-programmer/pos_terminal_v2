import { receiptVat, snapshotOrderItems } from './utils/vat'
import { useState, useEffect, useCallback, useMemo, useRef, useSyncExternalStore } from 'react'
import { flushSync } from 'react-dom'
import Login from './Login'
import PinScreen from './PinScreen'
import MobileConnect from './components/MobileConnect'
import Layout from './components/Layout'
import TouchKeyboard from './components/TouchKeyboard'
import TableMap from './components/PosTableMap'
import MenuSelection from './components/MenuSelection'
import OrderWindow from './components/OrderWindow'
import SendToKitchen from './components/SendToKitchen'
import KitchenDisplay from './components/KitchenDisplay'
import WaiterMenu from './components/WaiterMenu'
import WaiterOrders from './components/WaiterOrders'
import { addKitchenSent, buildKitchenItems, kitchenQuantities, type SentCount } from './utils/kitchenItems'
import { loadExtraPrinters } from './services/extraPrinters'
import { isOrderOwnedBy, migrateOrderOwners, orderOwnerForSave } from './utils/orderOwnership'

import OrderHistory from './components/OrderHistory'
import AdminDashboard from './components/AdminDashboard'
import AdminBranches from './components/AdminBranches'
import AdminTables from './components/AdminTables'
import AdminRoles from './components/AdminRoles'
import AdminHistory from './components/AdminHistory'
import AdminMenu from './components/AdminMenu'
import AdminIngredients from './components/AdminIngredients'
import { deductIngredientStock } from './services/ingredients'
import AdminSettings from './components/AdminSettings'
import AdminModifiers from './components/AdminModifiers'
import AdminShift from './components/AdminShift'
import AdminSupport from './components/AdminSupport'
import AdminUsage from './components/AdminUsage'
import AdminSalary from './components/AdminSalary'
import FiscalModule from './components/FiscalModule'
import ZReports from './components/ZReports'
import { cabinetShiftId } from './services/receiptSync'
import { SHIFT_LOG_KEY, loadShiftLog, syncCabinetShifts, type SyncableShiftLogEntry as ShiftLogEntry } from './services/shiftSync'

import PaymentPrecheck from './components/PaymentPrecheck'
import BookingModal from './components/BookingModal'
import CashierPayment from './components/CashierPayment'
import type { CashierPaymentData } from './components/CashierPayment'
import type { FiscalData } from './components/CheckReceipt'
import Profile from './components/Profile'
import PosToast, { type ToastTone } from './components/PosToast'
import { UpdaterProvider, UpdateModals } from './updater'
import { checkFmChanged, saveFmBinding, type FmChangeInfo } from './services/fmGuard'
import { initNetwork, reconnectNetwork, waitForNetworkConfig, waitForNetworkSocket, useNetworkStore } from './services/networkSocket'
import { isNativeMobile } from './services/capacitor'
import { mobileConnection, saveMobileConnection } from './services/mobileConnection'
import { flushMobileChanges, getMobileSyncState, resetMobileData, subscribeMobileSync } from './services/dataStore'
import { dataStore, DIRECT_CASHIER_PAYMENT_KEY } from './services/dataStore'
import { useT, tr, locale } from './i18n'
import type { Screen, Table, OrderItem, KitchenItem, HistoryEntry, TableOrderData, TableBookingData, TerminalStaff } from './data/types'
import { MOCK_ORDER, MOCK_TABLES } from './data/mockData'
import { useServicePercent } from './utils/orderTotals'
import { canIssueBill, hasRequiredMarking, sentQuantity } from './utils/orderWorkflow'
import { fiscalReceiptDateTime } from './utils/fiscalReceiptPrint'
import { finishCashierShift, sendKitchenTicket, useKitchenScreenMode, useKitchenTickets } from './services/kitchen'
import { syncCabinetMenu } from './services/menuCabinetSync'
import { applyDraftMarking, findStockGoodForMenuItem, loadGoods, useStockGoods, type StockGood } from './services/menuInventory'

function hasWaiter(order: TableOrderData | undefined, cashierId?: number) {
  if (!order?.items.length) return false
  return order.waiterId != null ? order.waiterId !== cashierId : !!order.waiterName
}

const LOCAL_STORES: { key: string; fallback: unknown }[] = [
  { key: 'pos_v2_tables', fallback: MOCK_TABLES },
  { key: 'pos_v2_history', fallback: [] },
  { key: 'pos_v2_tableOrders', fallback: {} },
  { key: 'pos_v2_kitchen_sent', fallback: {} },
  { key: 'pos_v2_tableBookings', fallback: {} },
  { key: 'pos_v2_shiftByStaff', fallback: {} },
  { key: 'pos_v2_roles', fallback: [] },
  { key: 'pos_v2_branches', fallback: [] },
]

const MENU_STORES: { key: string; fallback: unknown }[] = [
  { key: 'pos_v2_menu', fallback: [] },
  { key: 'pos_v2_stock_goods', fallback: [] },
  { key: 'pos_v2_menu_categories', fallback: [] },
  { key: 'pos_v2_modifier_groups', fallback: [] },
]

async function loadStores(stores: { key: string; fallback: unknown }[]): Promise<void> {
  for (const { key, fallback } of stores) {
    try {
      const raw = dataStore.getItem(key)
      if (!raw) continue
      JSON.parse(raw)
    } catch {
      dataStore.setItem(key, JSON.stringify(fallback))
    }
  }
}

async function waitForBackend(timeoutMs = 12000): Promise<void> {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch('/api/internet-check', { signal: AbortSignal.timeout(1500) })
      if (res.ok) return
    } catch {}
    await new Promise(r => setTimeout(r, 300))
  }
}

const SESSION_KEY = 'pos_v2_session'
const readDirectCashierPayment = () => dataStore.getItem(DIRECT_CASHIER_PAYMENT_KEY) === 'true'
const subscribeDirectCashierPayment = (listener: () => void) => dataStore.subscribe(DIRECT_CASHIER_PAYMENT_KEY, listener)
// How often the attached fiscal module is re-verified on any screen.
const FM_POLL_MS = 15000

function App() {
  const t = useT()
  const netState = useNetworkStore()
  const mobileSync = useSyncExternalStore(subscribeMobileSync, getMobileSyncState)
  const [phase, setPhase] = useState<'loading' | 'connect' | 'login' | 'pin' | 'app'>('loading')
  const cabinetSessionActive = phase === 'pin' || phase === 'app'
  const linkedTerminal = netState.role === 'slave'
  useEffect(() => {
    if (!cabinetSessionActive || linkedTerminal || isNativeMobile() || !dataStore.getItem('pos_v2_cabinet_token')) return
    const loadMenu = () => { void syncCabinetMenu().catch(() => { /* The menu displays the sync failure. */ }) }
    loadMenu()
    window.addEventListener('online', loadMenu)
    return () => window.removeEventListener('online', loadMenu)
  }, [cabinetSessionActive, linkedTerminal])
  const [staff, setStaff] = useState<TerminalStaff | null>(null)
  const [currentScreen, setCurrentScreen] = useState<Screen>('tables')
  const [profileOpen, setProfileOpen] = useState(false)
  useEffect(() => { if (phase !== 'app') setProfileOpen(false) }, [phase])
  const [reportsPreset, setReportsPreset] = useState<{ from: string; to: string; key: number } | null>(null)

  const openShiftChecks = (shift: { openTime: string; closeTime: string }) => {
    const src = (shift.openTime && shift.openTime !== '—' ? shift.openTime : shift.closeTime) || ''
    const parts = src.split(' ')[0].split('.')
    let from = ''
    if (parts.length === 3) from = `${parts[2]}-${parts[1]}-${parts[0]}`
    setReportsPreset({ from, to: from, key: Date.now() })
    setCurrentScreen('admin_history')
  }
  const [selectedTable, setSelectedTable] = useState<Table | null>(null)
  const [menuEntry, setMenuEntry] = useState(false)
  const [orderDraftItems, setOrderDraftItems] = useState<OrderItem[]>([])
  const stockGoods = useStockGoods()
  const setOrderItems = useCallback((items: OrderItem[]) => setOrderDraftItems(applyDraftMarking(items, loadGoods())), [])
  const orderItems = useMemo(() => applyDraftMarking(orderDraftItems, stockGoods), [orderDraftItems, stockGoods])
  const [changingTable, setChangingTable] = useState(false)
  const [tableOrders, setTableOrders] = useState<Record<number, TableOrderData>>(() => {
    try { return JSON.parse(dataStore.getItem('pos_v2_tableOrders') || '{}') } catch { return {} }
  })
  const [kitchenSent, setKitchenSent] = useState<Record<number, SentCount[]>>(() => {
    try { return JSON.parse(dataStore.getItem('pos_v2_kitchen_sent') || '{}') } catch { return {} }
  })
  const [tables, setTables] = useState<Table[]>(() => {
    try { return JSON.parse(dataStore.getItem('pos_v2_tables') || 'null') || MOCK_TABLES } catch { return MOCK_TABLES }
  })
  const [tableBookings, setTableBookings] = useState<Record<number, TableBookingData>>(() => {
    try { return JSON.parse(dataStore.getItem('pos_v2_tableBookings') || '{}') } catch { return {} }
  })
  const [reservingMode, setReservingMode] = useState(false)
  const [bookingModalTable, setBookingModalTable] = useState<Table | null>(null)
  const [orderComment, setOrderComment] = useState('')
  const [orderTags, setOrderTags] = useState<string[]>([])
  const [orderModifiers, setOrderModifiers] = useState<string[]>([])
  const [orderGuestCount, setOrderGuestCount] = useState(1)
  const [orderOpenTime, setOrderOpenTime] = useState('')
  const [toast, setToast] = useState<{ message: string; tone: ToastTone } | null>(null)
  const toastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const [fmChange, setFmChange] = useState<FmChangeInfo | null>(null)
  const kitchenScreenMode = useKitchenScreenMode()
  const directCashierPaymentEnabled = useSyncExternalStore(subscribeDirectCashierPayment, readDirectCashierPayment)
  const kitchenSending = useRef(false)
  const activeOrder = selectedTable ? tableOrders[selectedTable.id] : undefined
  const currentTable = tables.find(table => table.id === selectedTable?.id) || selectedTable
  const printedKitchenItems = selectedTable ? kitchenSent[selectedTable.id] || [] : []
  const kitchenFeed = useKitchenTickets(phase === 'app' && staff?.role !== 'kitchen' ? staff : null, activeOrder?.kitchenOrderId)
  const { sent: sentItems, ready: readyItems } = kitchenQuantities(printedKitchenItems, kitchenFeed.tickets)
  const kitchenLoadError = activeOrder?.kitchenOrderId
    ? kitchenFeed.error || (!kitchenFeed.loaded ? t('Загрузка статусов кухни…', 'Oshxona holatlari yuklanmoqda…', 'Loading kitchen statuses…') : '')
    : ''

  // FM-change guard (like posvk_mobile / pos_system): watches the attached
  // fiscal module on EVERY screen — desktop polls the local FiscalDrive
  // service, mobile polls the master kassa. On mismatch warns about unsent
  // receipts / open shift and drops to login.
  useEffect(() => {
    if (phase !== 'app' || fmChange || staff?.role === 'kitchen') return
    let cancelled = false
    const tick = () => {
      void checkFmChanged().then(info => { if (!cancelled && info) setFmChange(prev => prev ?? info) })
    }
    tick()
    const timer = setInterval(tick, FM_POLL_MS)
    return () => { cancelled = true; clearInterval(timer) }
  }, [phase, currentScreen, fmChange, staff?.role])


  const handleFmChangeConfirm = useCallback(() => {
    if (fmChange) saveFmBinding(fmChange.newFactoryId, fmChange.newTerminalId)
    setFmChange(null)
    dataStore.removeItem(SESSION_KEY)
    if (isNativeMobile()) {
      // A different FM means a different org context (menu, prices, staff),
      // so fully disconnect: clear the saved kassa (otherwise the auto
      // advance would bounce straight back to PIN), wipe local data and
      // land on the connect screen. Queues with unsent receipts are kept
      // (the dialog warned about them).
      saveMobileConnection('')
      resetMobileData()
      setSelectedTable(null)
      setOrderItems([])
      setOrderComment('')
      setOrderTags([])
      setOrderModifiers([])
      setOrderGuestCount(1)
      setOrderOpenTime('')
      setChangingTable(false)
      setMenuEntry(false)
      setBookingModalTable(null)
      setReservingMode(false)
      setCashierLocked(false)
      setTables([])
      setTableOrders({})
      setTableBookings({})
      setKitchenSent({})
      setHistory([])
      setShiftByStaff({})
      setAvansPrintedSet(new Set())
      setStaff(null)
      setCurrentScreen('tables')
      setPhase('connect')
      void reconnectNetwork()
      return
    }
    // Desktop returns to the username+password login.
    setStaff(null)
    setPhase('login')
  }, [fmChange])
  const [cashierLocked, setCashierLocked] = useState(false)
  const cpServicePercent = useServicePercent()
  const [cpDiscountType, setCpDiscountType] = useState<'percent' | 'amount'>('percent')
  const [cpDiscountPercent, setCpDiscountPercent] = useState(0)
  const [cpDiscountAmount, setCpDiscountAmount] = useState(0)
  const [cpSelectedMethod, setCpSelectedMethod] = useState<'cash' | 'card' | 'uzqr' | null>(null)
  const [cpSplitAmounts, setCpSplitAmounts] = useState<{ cash: number; card: number; uzqr: number } | null>(null)
  const [cpUzqrMeta, setCpUzqrMeta] = useState<{ payId?: string; invoiceId?: string } | null>(null)
  const prevTableId = useRef<number | null>(null)

  useEffect(() => {
    if (selectedTable && prevTableId.current !== null && prevTableId.current !== selectedTable.id) {
      setCpDiscountType('percent')
      setCpDiscountPercent(0)
      setCpDiscountAmount(0)
      setCpSelectedMethod(null)
      setCpSplitAmounts(null)
      setCpUzqrMeta(null)
    }
    if (selectedTable) prevTableId.current = selectedTable.id
  }, [selectedTable])

  const userRole = staff?.role || 'waiter'
  const shiftKey = staff ? String(staff.id) : userRole
  // Keep the payment screen available for a fiscal attempt already started on a free table.
  const directCashierPayment = userRole === 'cashier' && currentTable?.status === 'free' &&
    !hasWaiter(activeOrder, staff?.id) && !activeOrder?.kitchenOrderId && !activeOrder?.billPrintedAt &&
    !sentItems.some(item => item.quantity > 0) &&
    (directCashierPaymentEnabled || cashierLocked || !!activeOrder?.fiscalCheckout)

  interface ShiftState {
    active: boolean
    startTime: string
    endTime: string
    ending: boolean
    number: number
    sales: number
    served: number
  }
  const defaultShift: ShiftState = { active: false, startTime: '—', endTime: '—', ending: false, number: 0, sales: 0, served: 0 }
  const [shiftByStaff, setShiftByStaff] = useState<Record<string, ShiftState>>(() => {
    try { return JSON.parse(dataStore.getItem('pos_v2_shiftByStaff') || '{}') } catch { return {} }
  })

  function getShift(key: string): ShiftState {
    return shiftByStaff[key] || defaultShift
  }

  const currentShift = getShift(shiftKey)
  const shiftActive = currentShift.active
  const shiftStartTime = currentShift.startTime
  const shiftEndTime = currentShift.endTime
  const shiftEnding = currentShift.ending
  const shiftNumber = currentShift.number || 0
  const shiftNumberStr = String(Math.max(1, shiftNumber)).padStart(3, '0')

  function updateShift(key: string, update: Partial<ShiftState>) {
    setShiftByStaff(prev => ({ ...prev, [key]: { ...(prev[key] || defaultShift), ...update } }))
  }

  const bumpShiftStat = useCallback((key: string, stat: 'sales' | 'served', by: number) => {
    setShiftByStaff(prev => {
      const cur = prev[key] || defaultShift
      return { ...prev, [key]: { ...cur, [stat]: cur[stat] + by } }
    })
  }, [])

  const [shiftEndRedirectKey, setShiftEndRedirectKey] = useState<string | null>(null)
  const finishingShift = useRef(false)
  const returnToPin = useCallback(() => { setProfileOpen(false); setPhase('pin') }, [])

  const [shiftLog, setShiftLog] = useState(loadShiftLog)

  // Track avans check printed per table
  const [avansPrintedSet, setAvansPrintedSet] = useState<Set<number>>(new Set())
  const [history, setHistory] = useState<HistoryEntry[]>(() => {
    try { return JSON.parse(dataStore.getItem('pos_v2_history') || '[]') } catch { return [] }
  })


  const showToast = useCallback((msg: string, tone: ToastTone = 'error') => {
    clearTimeout(toastTimer.current)
    setToast({ message: msg, tone })
    toastTimer.current = setTimeout(() => setToast(null), 2500)
  }, [])

  const showCashierSent = useCallback(() => {
    if (!isNativeMobile()) { showToast(tr('Чек отправлен на кассу', 'Chek kassaga yuborildi', 'Order sent to cashier'), 'success'); return }
    if (!mobileConnection().host) { showToast(tr('Заказ сохранён локально', 'Buyurtma mahalliy saqlandi', 'Order saved locally'), 'success'); return }
    // React persists the order and table status in effects after this event.
    setTimeout(() => {
      const check = () => {
        const state = getMobileSyncState()
        if (state.error) { showToast(state.error); return }
        if (state.pending) { setTimeout(check, 500); return }
        showToast(tr('Чек отправлен на кассу', 'Chek kassaga yuborildi', 'Order sent to cashier'), 'success')
      }
      check()
    }, 350)
  }, [showToast])

  const currentOrderDraft = useCallback((saved: TableOrderData | undefined): TableOrderData => ({
    ...saved,
    items: orderItems, comment: orderComment, tags: orderTags, modifiers: orderModifiers,
    guestCount: orderGuestCount, openTime: orderOpenTime,
    ...(staff && orderItems.length > 0 ? orderOwnerForSave(saved, staff) : {}),
  }), [orderItems, orderComment, orderTags, orderModifiers, orderGuestCount, orderOpenTime, staff])

  const saveCurrentOrder = useCallback(() => {
    if (selectedTable && staff && !kitchenSending.current && staff.role !== 'kitchen') {
      setTableOrders(prev => {
        const saved = prev[selectedTable.id]
        if (staff.role === 'waiter' && saved && saved.items.length > 0
          && !isOrderOwnedBy(saved, staff.id)) return prev
        if (staff.role === 'cashier' && hasWaiter(saved, staff.id) && currentTable?.status !== 'payment_pending') return prev
        return { ...prev, [selectedTable.id]: currentOrderDraft(saved) }
      })
    }
  }, [selectedTable, staff, currentTable?.status, currentOrderDraft])

  const canAccessOrder = useCallback((tableId: number) => {
    if (userRole !== 'waiter' || isOrderOwnedBy(tableOrders[tableId], staff?.id)) return true
    showToast(tr('Доступны только ваши заказы', 'Faqat o\'zingizning buyurtmalaringiz mavjud', 'Only your own orders are available'))
    return false
  }, [userRole, tableOrders, staff?.id, showToast])

  function formatOpenTime(): string {
    return new Date().toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })
  }

  const loadTableOrder = useCallback((table: Table) => {
    const saved = tableOrders[table.id]
    if (saved) {
      // Add workflow metadata to legacy active orders without changing their items or amounts.
      if (saved.items.length && ['ordered', 'occupied', 'payment_pending'].includes(table.status)) {
        if (!saved.kitchenOrderId) {
          setKitchenSent(previous => previous[table.id]?.length ? previous : { ...previous, [table.id]: saved.items.map(item => ({ menuItemId: item.menuItem.id, quantity: item.quantity, printerId: item.printerId })) })
        }
        if (!saved.kitchenOrderId && !saved.deliveredQuantities && ['occupied', 'payment_pending'].includes(table.status)) {
          setTableOrders(previous => ({ ...previous, [table.id]: { ...previous[table.id], deliveredQuantities: Object.fromEntries(saved.items.map(item => [item.id, item.quantity])) } }))
        }
      }
      setOrderItems(saved.items)
      setOrderComment(saved.comment || '')
      setOrderTags(saved.tags || [])
      setOrderModifiers(saved.modifiers || [])
      setOrderGuestCount(saved.guestCount || 1)
      setOrderOpenTime(saved.openTime || formatOpenTime())
    } else {
      setOrderItems([])
      setOrderComment('')
      setOrderTags([])
      setOrderModifiers([])
      setOrderGuestCount(1)
      setOrderOpenTime(formatOpenTime())
    }
  }, [tableOrders])

  const watchedWaiterTable = useRef<number | null>(null)
  useEffect(() => {
    if (phase !== 'app' || userRole !== 'cashier' || currentScreen !== 'menu' ||
      !currentTable || !hasWaiter(activeOrder, staff?.id)) {
      watchedWaiterTable.current = null
      return
    }
    if (currentTable.status !== 'payment_pending') {
      watchedWaiterTable.current = currentTable.id
      return
    }
    if (watchedWaiterTable.current === currentTable.id) loadTableOrder(currentTable)
    watchedWaiterTable.current = null
  }, [phase, userRole, currentScreen, currentTable, activeOrder, staff?.id, loadTableOrder])

  const handleNavigate = useCallback((screen: Screen) => {
    if (userRole === 'kitchen' || kitchenSending.current || finishingShift.current) return
    if (cashierLocked) {
      showToast(tr('Сначала завершите оплату', 'Avval to‘lovni yakunlang', 'Complete payment first'))
      return
    }
    if (screen === 'profile') {
      setProfileOpen(open => !open)
      return
    }
    setReportsPreset(null)
    setProfileOpen(false)
    saveCurrentOrder()
    if (userRole === 'waiter' && screen === 'orders') screen = selectedTable ? 'menu' : 'tables'
    if (screen === 'menu' && !selectedTable) {
      setSelectedTable(null)
      setMenuEntry(true)
      setCurrentScreen('tables')
      showToast(tr('Сначала выберите стол', 'Avval stolni tanlang', 'Please select a table first'))
      return
    }
    if (screen === 'tables') setMenuEntry(false)
    setCurrentScreen(screen)
  }, [showToast, selectedTable, userRole, saveCurrentOrder, cashierLocked])

  const handleSelectTable = useCallback((table: Table) => {
    if (!shiftActive) {
      showToast(tr('Сначала начните смену в профиле', 'Avval profilingizda smenani boshlang', 'Please start your shift in Profile first'))
      return
    }
    const saved = tableOrders[table.id]
    if (userRole === 'waiter' && saved && saved.items.length > 0
      && !canAccessOrder(table.id)) return
    if (userRole === 'waiter' || userRole === 'cashier') {
      if (table.status === 'free' && !saved?.items.length) {
        setKitchenSent(prev => { const next = { ...prev }; delete next[table.id]; return next })
      }
      loadTableOrder(table)
      setSelectedTable(table)
      setCurrentScreen('menu')
      return
    }
    if (table.status === 'reserved') {
      loadTableOrder(table)
      setSelectedTable(table)
      setCurrentScreen('order')
      return
    }
    if (table.status === 'payment_pending') {
      return
    }
    if (table.status === 'ordered' || table.status === 'occupied') {
      loadTableOrder(table)
      setSelectedTable(table)
      setCurrentScreen('payment')
      return
    }
    if (changingTable) {
      if (prevTableId.current !== null && prevTableId.current !== table.id) {
        setKitchenSent(prev => { const next = { ...prev }; delete next[prevTableId.current!]; return next })
      }
      setTableOrders(prev => ({ ...prev, [table.id]: {
        items: orderItems, comment: orderComment, tags: orderTags, modifiers: orderModifiers,
        guestCount: orderGuestCount, openTime: orderOpenTime,
        ...(staff ? orderOwnerForSave(selectedTable ? prev[selectedTable.id] : undefined, staff) : {}),
      } }))
      setSelectedTable(table)
      setChangingTable(false)
      setCurrentScreen(userRole === 'waiter' ? 'menu' : 'order')
      return
    }
    setKitchenSent(prev => {
      if (!(table.id in prev)) return prev
      const next = { ...prev }
      delete next[table.id]
      return next
    })
    loadTableOrder(table)
    setSelectedTable(table)
    setCurrentScreen('menu')
  }, [changingTable, shiftActive, showToast, loadTableOrder, userRole, orderItems, orderComment, orderTags, orderModifiers, orderGuestCount, orderOpenTime, menuEntry, tableOrders, canAccessOrder, staff, selectedTable])

  const handleContinueToOrder = useCallback((items: OrderItem[]) => {
    setOrderItems(items)
    setCurrentScreen('order')
  }, [])

  function getStockFactor(unit: string): number {
    if (!unit) return 1
    const eqIdx = unit.indexOf('=')
    if (eqIdx === -1) return 1
    const after = unit.slice(eqIdx + 1).trim()
    const match = after.match(/^([\d.]+)/)
    return match ? parseFloat(match[1]) || 1 : 1
  }

  function decrementStock(orderItemsList: typeof orderItems, mods: string[], fiscalIssued: boolean) {
    try {
      const raw = dataStore.getItem('pos_v2_stock_goods')
      if (!raw) return
      const goods: StockGood[] = JSON.parse(raw)
      let changed = false

      for (const item of orderItemsList) {
        const good = findStockGoodForMenuItem(goods, item.menuItem)
        if (!good) continue
        const markedDraft = good.draft && item.menuItem.draft && item.menuItem.mxikMarking
        const version = good.draftContainerVersion ?? 0
        if (markedDraft && (item.draftContainerVersion ?? 0) !== version) continue
        const tracksStock = !good.unlimited && good.quantity != null
        if (tracksStock) {
          const amount = good.draft ? item.quantity : item.quantity * getStockFactor(good.unit)
          good.quantity = Math.max(0, Math.round((good.quantity - amount) * 1000) / 1000)
          changed = true
        }
        if (!markedDraft) continue
        if (tracksStock && good.quantity === 0) {
          good.activeDraftMarkCode = undefined
          good.draftContainerVersion = version + 1
        } else if (fiscalIssued && !good.activeDraftMarkCode && item.markCodes?.[0]) {
          good.activeDraftMarkCode = item.markCodes[0]
          changed = true
        }
      }

      let manualMods = mods
      try {
        const groupsRaw = dataStore.getItem('pos_v2_modifier_groups')
        const groups: { label: string; options: string[] }[] = groupsRaw ? JSON.parse(groupsRaw) : []
        const addonNames = new Set(groups.filter(g => g.label === 'Добавка').flatMap(g => g.options || []))
        manualMods = mods.filter(m => !addonNames.has(m))
      } catch {}

      for (const mod of manualMods) {
        const key = mod.toLowerCase()
        for (const g of goods) {
          if (g.name && g.name.toLowerCase() === key && g.type === 'additive') {
            if (!g.unlimited && g.quantity != null) {
              const factor = getStockFactor(g.unit)
              g.quantity = Math.max(0, g.quantity - factor)
              changed = true
            }
            break
          }
        }
      }

      if (changed) dataStore.setItem('pos_v2_stock_goods', JSON.stringify(goods))
    } catch {}
  }

  const handleKitchenProgress = useCallback((printed: KitchenItem[]) => {
    if (!selectedTable || !printed.length) return
    saveCurrentOrder()
    setKitchenSent(prev => ({ ...prev, [selectedTable.id]: addKitchenSent(prev[selectedTable.id] || [], printed) }))
    setTables(prev => prev.map(t => t.id === selectedTable.id ? { ...t, status: 'ordered' as const } : t))
  }, [selectedTable, saveCurrentOrder])

  const handlePrint = useCallback((printed?: KitchenItem[]) => {
    showToast(tr('Чек отправился на кухню', 'Chek oshxonaga yuborildi', 'Order sent to kitchen'), 'success')
    if (selectedTable) {
      saveCurrentOrder()
      if (printed && printed.length > 0) {
        handleKitchenProgress(printed)
      }
      setTables(prev => prev.map(t =>
        t.id === selectedTable.id ? { ...t, status: 'ordered' as const } : t
      ))
    }
    setCurrentScreen(userRole === 'waiter' || userRole === 'cashier' ? 'menu' : 'tables')
  }, [selectedTable, showToast, saveCurrentOrder, handleKitchenProgress, userRole])

  const handleCancelOrder = useCallback(() => {
    if (!selectedTable) return
    if (sentItems.some(item => item.quantity > 0) || activeOrder?.kitchenOrderId || currentTable?.status === 'occupied' || currentTable?.status === 'payment_pending') {
      showToast(tr('Доставленный заказ нельзя отменить', 'Yetkazilgan buyurtmani bekor qilib bo\'lmaydi', 'A delivered order cannot be cancelled'))
      return
    }

    const tableId = selectedTable.id
    const saved = tableOrders[tableId]
    const items = orderItems.length > 0 ? orderItems : (saved?.items || [])

    if (selectedTable.status === 'ordered' && items.length > 0) {
      const now = new Date()
      const dateStr = now.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' })
      const timeStr = now.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
      setHistory(prev => [{
        id: Date.now().toString(),
        tableId,
        tableName: selectedTable.name,
        zone: selectedTable.zone,
        timestamp: `${dateStr} ${timeStr}`,
        itemCount: items.reduce((sum, item) => sum + item.quantity, 0),
        total: items.reduce((sum, item) => sum + item.total, 0),
        status: 'cancelled',
        createdByRole: userRole,
        createdByName: staff?.name,
        createdById: staff?.id,
        guestCount: saved?.guestCount || orderGuestCount,
        shiftNumber: shiftNumberStr,
        items: snapshotOrderItems(items),
      }, ...prev])
    }

    setTables(prev => prev.map(table => table.id === tableId ? { ...table, status: 'free' as const } : table))
    setTableOrders(prev => ({ ...prev, [tableId]: { items: [], comment: '', tags: [], modifiers: [], guestCount: 1 } }))
    setTableBookings(prev => { const next = { ...prev }; delete next[tableId]; return next })
    setKitchenSent(prev => { const next = { ...prev }; delete next[tableId]; return next })
    setAvansPrintedSet(prev => { const next = new Set(prev); next.delete(tableId); return next })
    setOrderItems([])
    setOrderComment('')
    setOrderTags([])
    setOrderModifiers([])
    setOrderGuestCount(1)
    setOrderOpenTime('')
    setSelectedTable(null)
    setCurrentScreen('tables')
  }, [selectedTable, tableOrders, orderItems, userRole, staff, orderGuestCount, shiftNumberStr, showToast, sentItems, activeOrder?.kitchenOrderId, currentTable?.status])

  const handleDelivered = useCallback(() => {
    if (selectedTable) {
      if (tableOrders[selectedTable.id]?.kitchenOrderId) {
        setCurrentScreen('menu')
        return
      }
      saveCurrentOrder()
      setTables(prev => prev.map(t =>
        t.id === selectedTable.id ? { ...t, status: 'occupied' as const } : t
      ))
      if (orderItems.length > 0) deductIngredientStock(orderItems)
    }
    setCurrentScreen('tables')
  }, [selectedTable, tableOrders, saveCurrentOrder, orderItems])

  const handleCashierCancelOrder = useCallback((tableId: number) => {
    setTables(prev => prev.map(t => t.id === tableId ? { ...t, status: 'free' as const } : t))
    const saved = tableOrders[tableId]
    const items = saved?.items || []
    const table = tables.find(t => t.id === tableId)
    if (table && items.length > 0) {
      const now = new Date()
      const dateStr = now.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' })
      const timeStr = now.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
      setHistory(prev => [{
        id: Date.now().toString(),
        tableId: table.id,
        tableName: table.name,
        zone: table.zone,
        timestamp: `${dateStr} ${timeStr}`,
        itemCount: items.reduce((s, i) => s + i.quantity, 0),
        total: items.reduce((s, i) => s + i.total, 0),
        status: 'cancelled',
        createdByRole: userRole,
        createdByName: staff?.name,
        createdById: staff?.id,
        waiterId: saved?.waiterId,
        waiterName: saved?.waiterName,
        items: snapshotOrderItems(items),
      }, ...prev])
    }
    setTableOrders(prev => ({ ...prev, [tableId]: { items: [], comment: '', tags: [], modifiers: [], guestCount: 1 } }))
    setKitchenSent(prev => { const next = { ...prev }; delete next[tableId]; return next })
    setAvansPrintedSet(prev => { const next = new Set(prev); next.delete(tableId); return next })
  }, [tableOrders, tables, userRole, staff, shiftNumberStr])

  const handleAvansPrinted = useCallback(() => {
    showToast(tr('Счет выдан', 'Hisob berildi', 'Bill issued'), 'success')
    if (selectedTable) {
      setAvansPrintedSet(prev => new Set(prev).add(selectedTable.id))
    }
  }, [selectedTable, showToast])

  const handleOrdersEdit = useCallback((table: Table) => {
    if (!canAccessOrder(table.id)) return
    loadTableOrder(table)
    setSelectedTable(table)
    setCurrentScreen('menu')
  }, [canAccessOrder, loadTableOrder])

  const handleOrdersDelivered = useCallback((tableId: number) => {
    if (!canAccessOrder(tableId)) return
    const saved = tableOrders[tableId]
    if (saved?.kitchenOrderId) {
      const table = tables.find(row => row.id === tableId)
      if (table) handleOrdersEdit(table)
      return
    }
    setTables(prev => prev.map(t =>
      t.id === tableId ? { ...t, status: 'occupied' as const } : t
    ))
    const items = saved?.items || []
    if (items.length > 0) deductIngredientStock(items)
  }, [tableOrders, tables, canAccessOrder, handleOrdersEdit])

  const handleOrdersIssueBill = useCallback((tableId: number) => {
    if (!canAccessOrder(tableId)) return
    setAvansPrintedSet(prev => new Set(prev).add(tableId))
    showToast(tr('Счет выдан', 'Hisob berildi', 'Bill issued'), 'success')
  }, [showToast, canAccessOrder])

  const handleSaveBooking = useCallback((tableId: number, booking: TableBookingData) => {
    setTableBookings(prev => ({ ...prev, [tableId]: booking }))
    setTables(prev => prev.map(t => t.id === tableId ? { ...t, status: 'reserved' as const } : t))
    setOrderGuestCount(booking.guestCount)
    setTableOrders(prev => {
      const saved = prev[tableId]
      if (!saved) return prev
      return { ...prev, [tableId]: { ...saved, guestCount: booking.guestCount } }
    })
    setBookingModalTable(null)
    setReservingMode(false)
  }, [])

  const handleCancelBooking = useCallback(() => {
    if (!selectedTable) return
    const tableId = selectedTable.id
    setTableBookings(prev => { const next = { ...prev }; delete next[tableId]; return next })
    setTables(prev => prev.map(t => t.id === tableId ? { ...t, status: 'free' as const } : t))
  }, [selectedTable])

  const handleReserveFromOrder = useCallback(() => {
    saveCurrentOrder()
    setBookingModalTable(selectedTable)
  }, [saveCurrentOrder, selectedTable])

  const handleOrdersSendToCashier = useCallback((table: Table) => {
    if (!canAccessOrder(table.id)) return
    const saved = tableOrders[table.id]
    const items = saved?.items || []
    if (!items.length) {
      showToast(tr('В заказе нет блюд', 'Buyurtmada taom yo\'q', 'The order is empty'))
      return
    }
    if (table.status === 'payment_pending') return
    setTables(prev => prev.map(t =>
      t.id === table.id ? { ...t, status: 'payment_pending' as const } : t
    ))
    bumpShiftStat(shiftKey, 'served', 1)
    showCashierSent()
  }, [tableOrders, userRole, shiftKey, shiftNumberStr, staff, bumpShiftStat, showCashierSent, showToast, canAccessOrder])

  const handleSendToCashier = useCallback(() => {
    if (selectedTable) {
      saveCurrentOrder()
      setTables(prev => prev.map(t =>
        t.id === selectedTable.id ? { ...t, status: 'payment_pending' as const } : t
      ))
    }
    bumpShiftStat(shiftKey, 'served', 1)
    setCurrentScreen('tables')
    showCashierSent()
  }, [selectedTable, showCashierSent, orderItems, saveCurrentOrder, userRole, shiftKey, staff, cpServicePercent, bumpShiftStat, orderGuestCount, shiftNumberStr])

  useEffect(() => {
    let cancelled = false
    const runSteps = async () => {
      if (cancelled) return

      // Mobile APK has no local Node backend: data lives on-device
      // (localStorage) and syncs via the cabinet API, so skip the wait.
      if (!isNativeMobile()) await waitForBackend()
      if (cancelled) return

      await loadStores(LOCAL_STORES)
      if (cancelled) return

      await loadStores(MENU_STORES)
      if (cancelled) return

      await initNetwork()
      // Standalone mobile terminal: no master/slave socket to wait for.
      if (!isNativeMobile()) await waitForNetworkConfig()
      if (cancelled) return

      if (!isNativeMobile()) await waitForNetworkSocket()
      if (!isNativeMobile()) await dataStore.syncAll()
      if (cancelled) return

      setPhase(isNativeMobile() ? 'connect' : dataStore.getItem(SESSION_KEY) ? 'pin' : 'login')
    }
    runSteps()
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    if (!isNativeMobile()) return
    const resetDraft = () => { setSelectedTable(null); setOrderItems([]); setMenuEntry(false); setCurrentScreen('tables') }
    const changedCashier = () => { resetDraft(); setTables([]); setTableOrders({}); setHistory([]); setTableBookings({}); setKitchenSent({}); setShiftByStaff({}); setStaff(null); setPhase('connect') }
    window.addEventListener('pos:mobile-conflict', resetDraft)
    window.addEventListener('pos:mobile-connection-changed', changedCashier)
    return () => {
      window.removeEventListener('pos:mobile-conflict', resetDraft)
      window.removeEventListener('pos:mobile-connection-changed', changedCashier)
    }
  }, [])

  useEffect(() => {
    if (!isNativeMobile() || netState.connection !== 'kicked') return
    saveMobileConnection('')
    resetMobileData()
    setStaff(null)
    setSelectedTable(null)
    setOrderItems([])
    setPhase('connect')
    void reconnectNetwork()
  }, [netState.connection])

  useEffect(() => {
    if (!isNativeMobile()) return
    if (phase === 'connect' && mobileConnection().host && netState.connection === 'connected' && mobileSync.ready && mobileSync.pending === 0) {
      setPhase('pin')
    } else if (phase === 'pin' && netState.connection !== 'connected') {
      setPhase('connect')
    }
  }, [phase, netState.connection, mobileSync.ready, mobileSync.pending])

  const handleDataDeleted = useCallback(() => {
    dataStore.clearAll()
    dataStore.removeItem(SESSION_KEY)
    dataStore.removeItem('pos_v2_login_username')
    dataStore.removeItem('pos_v2_login_password')
    dataStore.removeItem('pos_v2_cabinet_token')
    dataStore.removeItem('pos_v2_fm_factory_id')
    dataStore.removeItem('pos_v2_fm_terminal_id')
    setTables(MOCK_TABLES)
    setHistory([])
    setTableOrders({})
    setKitchenSent({})
    setShiftByStaff({})
    setAvansPrintedSet(new Set())
    setOrderItems([])
    setOrderComment('')
    setOrderTags([])
    setOrderModifiers([])
    setCashierLocked(false)
    setCpSplitAmounts(null)
    setStaff(null)
    setMenuEntry(false)
    setCurrentScreen('tables')
    if (isNativeMobile()) {
      saveMobileConnection('')
      void reconnectNetwork()
    }
    setPhase(isNativeMobile() ? 'connect' : 'login')
  }, [])

  const canPersist = phase !== 'loading'
  useEffect(() => { if (canPersist) dataStore.setItem('pos_v2_history', JSON.stringify(history)) }, [history, canPersist])
  useEffect(() => { if (canPersist) dataStore.setItem('pos_v2_tables', JSON.stringify(tables)) }, [tables, canPersist])
  useEffect(() => { if (canPersist) dataStore.setItem('pos_v2_tableOrders', JSON.stringify(tableOrders)) }, [tableOrders, canPersist])
  useEffect(() => { if (canPersist) dataStore.setItem('pos_v2_tableBookings', JSON.stringify(tableBookings)) }, [tableBookings, canPersist])
  useEffect(() => { if (canPersist) dataStore.setItem('pos_v2_kitchen_sent', JSON.stringify(kitchenSent)) }, [kitchenSent, canPersist])
  useEffect(() => { if (canPersist) dataStore.setItem('pos_v2_shiftByStaff', JSON.stringify(shiftByStaff)) }, [shiftByStaff, canPersist])
  useEffect(() => { if (canPersist) dataStore.setItem(SHIFT_LOG_KEY, JSON.stringify(shiftLog)) }, [shiftLog, canPersist])

  // Live sync: when another terminal changes shared data, update local state.
  useEffect(() => {
    const parse = (raw: string | null, fallback: any) => {
      try { return raw ? JSON.parse(raw) : fallback } catch { return fallback }
    }
    const unsubTables = dataStore.subscribe('pos_v2_tables', () => {
      setTables(parse(dataStore.getItem('pos_v2_tables'), MOCK_TABLES))
    })
    const unsubTableOrders = dataStore.subscribe('pos_v2_tableOrders', () => {
      setTableOrders(parse(dataStore.getItem('pos_v2_tableOrders'), {}))
    })
    const unsubTableBookings = dataStore.subscribe('pos_v2_tableBookings', () => {
      setTableBookings(parse(dataStore.getItem('pos_v2_tableBookings'), {}))
    })
    const unsubHistory = dataStore.subscribe('pos_v2_history', () => {
      setHistory(parse(dataStore.getItem('pos_v2_history'), []))
    })
    const unsubShift = dataStore.subscribe('pos_v2_shiftByStaff', () => {
      setShiftByStaff(parse(dataStore.getItem('pos_v2_shiftByStaff'), {}))
    })
    const unsubShiftLog = dataStore.subscribe(SHIFT_LOG_KEY, () => {
      setShiftLog(loadShiftLog())
    })
    const unsubKitchenSent = dataStore.subscribe('pos_v2_kitchen_sent', () => {
      setKitchenSent(parse(dataStore.getItem('pos_v2_kitchen_sent'), {}))
    })
    return () => {
      unsubTables()
      unsubTableOrders()
      unsubTableBookings()
      unsubHistory()
      unsubShift()
      unsubShiftLog()
      unsubKitchenSent()
    }
  }, [])

  if (phase === 'loading') {
    return (
      <div className="loading-overlay" role="status">
        <div className="loading-container">
          <img className="login-brand-logo" src="/pos-design/logo.png" alt="Virtual Kassa" />
          <p className="loading-status">{t('Загрузка…', 'Yuklanmoqda…', 'Loading…')}</p>
        </div>
      </div>
    )
  }

  if (phase === 'connect') {
    return <MobileConnect />
  }

  if (phase === 'login') {
    return <>
      <Login onLogin={() => { dataStore.setItem(SESSION_KEY, '1'); setPhase('pin') }} />
      <TouchKeyboard />
    </>
  }

  if (phase === 'pin') {
    return <PinScreen onComplete={(s) => {
      if (isNativeMobile() && s.role !== 'waiter' && s.role !== 'kitchen') return
      if (s.role !== 'kitchen') {
        try {
          const directory: TerminalStaff[] = JSON.parse(dataStore.getItem('pos_v2_staff') || '[]')
          if (Array.isArray(directory)) setTableOrders(prev => migrateOrderOwners(prev, directory))
        } catch { /* Keep unassigned orders available to the cashier. */ }
      }
      setSelectedTable(null)
      setOrderItems([])
      setOrderComment('')
      setOrderTags([])
      setOrderModifiers([])
      setOrderGuestCount(1)
      setOrderOpenTime('')
      setChangingTable(false)
      setMenuEntry(false)
      setBookingModalTable(null)
      setReservingMode(false)
      setCashierLocked(false)
      setCpDiscountType('percent')
      setCpDiscountPercent(0)
      setCpDiscountAmount(0)
      setCpSelectedMethod(null)
      setCpSplitAmounts(null)
      setCpUzqrMeta(null)
      prevTableId.current = null
      if (shiftEndRedirectKey) {
        updateShift(shiftEndRedirectKey, { active: false, startTime: '—', endTime: '—', ending: false })
        setShiftEndRedirectKey(null)
      }
      setToast(null)
      setStaff(s); setPhase('app')
      setCurrentScreen(s.role === 'admin' ? 'admin_dashboard' : s.role === 'kitchen' ? 'kitchen_display' : 'tables')
    }} />
  }

  function legacyDelivered(tableId: number): Record<number, number> {
    const table = tables.find(value => value.id === tableId)
    const saved = tableOrders[tableId]
    if (saved?.deliveredQuantities) return saved.deliveredQuantities
    return !saved?.kitchenOrderId && table && ['occupied', 'payment_pending'].includes(table.status)
      ? Object.fromEntries((saved?.items || []).map(item => [item.id, item.quantity])) : {}
  }

  function updateOrderMetadata(patch: Partial<TableOrderData>) {
    if (!selectedTable || !staff || !canAccessOrder(selectedTable.id)) return
    setTableOrders(previous => ({ ...previous, [selectedTable.id]: {
      ...currentOrderDraft(previous[selectedTable.id]), ...patch,
    } }))
  }

  async function handleKitchenScreenSend(items: KitchenItem[]) {
    if (!selectedTable || !staff || kitchenSending.current) return
    kitchenSending.current = true
    try {
      if (isNativeMobile()) {
        await flushMobileChanges()
        if (getMobileSyncState().pending || !getMobileSyncState().ready) {
          throw new Error(t('Дождитесь сохранения заказа на кассе', 'Buyurtma kassada saqlanishini kuting', 'Wait for the cash register to save the order'))
        }
      } else {
        await dataStore.flushPendingWrites()
      }
      const { ticket, updates } = await sendKitchenTicket(staff, {
        tableId: selectedTable.id,
        previousOrder: activeOrder,
        order: currentOrderDraft(activeOrder),
        printed: printedKitchenItems,
        sequence: kitchenFeed.tickets.length,
        items: items.map(item => ({ ...item, comment: orderItems.find(row => row.id === Math.abs(item.id))?.comment })),
      })
      for (const { key, value } of updates) dataStore.applyExternal(key, value)
      kitchenFeed.acceptTicket(ticket)
      showToast(t('Заказ отправлен на экран кухни', 'Buyurtma oshxona ekraniga yuborildi', 'Order sent to the kitchen display'), 'success')
    } catch (error) {
      void dataStore.syncAll()
      kitchenFeed.refresh()
      throw error
    } finally { kitchenSending.current = false }
  }

  function confirmDelivery(ids: number[]) {
    if (!selectedTable || kitchenLoadError || currentTable?.status === 'payment_pending' || !canAccessOrder(selectedTable.id)) return
    const delivered = { ...legacyDelivered(selectedTable.id) }
    const kitchenDelivered = { ...activeOrder?.kitchenDeliveredQuantities }
    const kitchenReady = new Map<number, number>()
    for (const ticket of kitchenFeed.tickets) {
      if (ticket.status !== 'ready') continue
      for (const item of ticket.items) {
        const id = Math.abs(item.id)
        kitchenReady.set(id, (kitchenReady.get(id) || 0) + item.quantity)
      }
    }
    const changes: OrderItem[] = []
    for (const id of ids) {
      const item = orderItems.find(row => row.id === id)
      if (!item) continue
      const quantity = sentQuantity(item, readyItems)
      if (quantity <= (delivered[id] || 0)) continue
      if (!hasRequiredMarking(item, quantity)) return
      const difference = Math.max(0, quantity - (delivered[id] || 0))
      if (difference) changes.push({ ...item, quantity: difference })
      delivered[id] = Math.max(delivered[id] || 0, quantity)
      kitchenDelivered[id] = Math.min(item.quantity, kitchenReady.get(id) || 0)
    }
    if (!changes.length) return
    deductIngredientStock(changes)
    updateOrderMetadata({
      deliveredQuantities: delivered,
      ...(activeOrder?.kitchenOrderId ? { kitchenDeliveredQuantities: kitchenDelivered } : {}),
    })
    const complete = canIssueBill(orderItems, readyItems, delivered)
    setTables(previous => previous.map(table => table.id === selectedTable.id ? { ...table, status: complete ? 'occupied' as const : 'ordered' as const } : table))
  }

  function markBillPrinted() {
    if (!selectedTable || kitchenLoadError || !canIssueBill(orderItems, readyItems, legacyDelivered(selectedTable.id))) return
    const first = !tableOrders[selectedTable.id]?.billPrintedAt
    updateOrderMetadata({ billPrintedAt: new Date().toISOString() })
    setAvansPrintedSet(previous => new Set(previous).add(selectedTable.id))
    setTables(previous => previous.map(table => table.id === selectedTable.id ? { ...table, status: 'payment_pending' as const } : table))
    if (first) bumpShiftStat(shiftKey, 'served', 1)
    showToast(userRole === 'cashier' ? t('Аванс-чек распечатан', 'Avans chek chop etildi', 'Advance check printed')
      : t('Счёт отправлен на печать и доступен кассиру', 'Hisob chop etishga yuborildi va kassirga ko‘rinadi', 'Bill sent to printer and available to cashier'), 'success')
  }

  function handleCompleteCashierPayment(pd: CashierPaymentData, fiscalData: FiscalData) {
    const fiscalIssued = !!(fiscalData?.fiscalSign || fiscalData?.receiptSeq)
    decrementStock(pd.items, orderModifiers, fiscalIssued)
    if (selectedTable) {
      if (directCashierPayment) {
        deductIngredientStock(pd.items)
        bumpShiftStat(shiftKey, 'served', 1)
      }
      setTables(prev => prev.map(t =>
        t.id === selectedTable.id ? { ...t, status: 'free' as const } : t
      ))
      setAvansPrintedSet(prev => { const next = new Set(prev); next.delete(selectedTable.id); return next })
      setKitchenSent(prev => { const next = { ...prev }; delete next[selectedTable.id]; return next })
      setTableOrders(prev => ({ ...prev, [selectedTable.id]: { items: [], comment: '', tags: [], modifiers: [], guestCount: 1 } }))
      const { dateStr, timeStr } = fiscalReceiptDateTime(fiscalData?.dateTime, 'ru-RU')
      const baseTotal = pd.items.reduce((s, i) => s + i.total, 0)
      const serviceTotal = Math.round(baseTotal * pd.servicePercent / 100)
      const discountTotal = pd.discountType === 'percent'
        ? Math.round(baseTotal * pd.discountPercent / 100)
        : pd.discountAmount
      const paymentTotal = Math.max(0, baseTotal + serviceTotal - discountTotal)
      setHistory(prev => [{
        id: Date.now().toString(),
        tableId: selectedTable.id,
        tableName: selectedTable.name,
        zone: selectedTable.zone,
        timestamp: `${dateStr} ${timeStr}`,
        itemCount: pd.items.reduce((s, i) => s + i.quantity, 0),
        total: baseTotal,
        status: fiscalIssued ? 'paid' : 'sent',
        paymentMethod: pd.selectedMethod || (pd.splitAmounts ? 'split' as any : undefined),
        cashPaymentSum: pd.splitAmounts?.cash ?? (pd.selectedMethod === 'cash' ? paymentTotal : 0),
        cardPaymentSum: pd.splitAmounts?.card ?? (pd.selectedMethod === 'card' ? paymentTotal : 0),
        uzqrPaymentSum: pd.splitAmounts?.uzqr ?? (pd.selectedMethod === 'uzqr' ? paymentTotal : 0),
        uzqrPayId: pd.uzqr?.payId || '',
        createdByRole: userRole,
        createdByName: staff?.name,
        createdById: staff?.id,
        waiterId: hasWaiter(activeOrder, staff?.id) ? activeOrder?.waiterId : undefined,
        waiterName: hasWaiter(activeOrder, staff?.id) ? activeOrder?.waiterName : undefined,
        guestCount: pd.guestCount,
        shiftNumber: shiftNumberStr,
        items: snapshotOrderItems(pd.items, serviceTotal, discountTotal),
        vatSum: receiptVat(pd.items, serviceTotal, discountTotal),
        discountType: pd.discountType,
        discountPercent: pd.discountPercent,
        discountAmount: pd.discountAmount,
        servicePercent: pd.servicePercent,
        fiscalSign: fiscalIssued ? (fiscalData?.fiscalSign || '') : '',
        qrCodeUrl: fiscalIssued ? (fiscalData?.qrCodeUrl || '') : '',
        terminalId: fiscalIssued ? (fiscalData?.terminalId || '') : '',
        receiptSeq: fiscalIssued ? (fiscalData?.receiptSeq || 0) : 0,
        cabinetReceiptId: fiscalIssued ? (fiscalData?.receiptId || '') : '',
        cabinetLocId: fiscalIssued ? (fiscalData?.locId || '') : '',
        ofdStatus: fiscalIssued ? (fiscalData.ofdStatus || (fiscalData.factoryId ? 'synced' : undefined)) : undefined,
        factoryId: fiscalIssued ? (fiscalData?.factoryId || '') : '',
      }, ...prev])
      bumpShiftStat(shiftKey, 'sales', paymentTotal)
      // UzQR secondary sync like posvk_mobile: link the fiscal
      // receipt to the paid invoice. Never blocks completion.
      if (pd.uzqr?.payId && fiscalData?.qrCodeUrl) {
        const payId = pd.uzqr.payId
        const fiscalUrl = fiscalData.qrCodeUrl
        void (async () => {
          try {
            const { uzqrApi } = await import('./services/uzqrApi')
            const { getCompanyPointKey } = await import('./utils/companyInfo')
            await uzqrApi.sendReceipt({
              payId,
              terminalId: (dataStore.getItem('pos_v2_fm_terminal_id') || '').trim(),
              licenseKey: getCompanyPointKey().trim(),
              fiscalReceiptUrl: fiscalUrl,
            })
          } catch { /* secondary sync must not fail the sale */ }
        })()
      }
      setOrderItems([])
      setOrderComment('')
      setOrderTags([])
      setOrderModifiers([])
      setSelectedTable(null)
    }
    setCashierLocked(false)
    setCpDiscountType('percent')
    setCpDiscountPercent(0)
    setCpDiscountAmount(0)
    setCpSelectedMethod(null)
    setCpSplitAmounts(null)
    setCpUzqrMeta(null)
    setMenuEntry(false)
    setCurrentScreen('tables')
    showToast(tr('Заказ завершен', 'Buyurtma yakunlandi', 'Order completed'), 'success')
  }

  function renderCashierPayment(embed = false, selfOrder = false) {
    return <CashierPayment key={selectedTable?.id ?? 'cashier'} embed={embed} totalSum={orderItems.reduce((sum, item) => sum + item.total, 0)}
      tableName={selectedTable?.name || ''} guestCount={orderGuestCount} onBack={() => { saveCurrentOrder(); setCurrentScreen(selfOrder || !embed ? 'menu' : 'tables') }}
      items={orderItems} onItemsChange={setOrderItems} selfOrder={selfOrder} directPayment={directCashierPayment}
      waiterName={hasWaiter(activeOrder, staff?.id) ? activeOrder?.waiterName : undefined}
      kitchenTickets={kitchenFeed.tickets}
      fiscalCheckout={activeOrder?.fiscalCheckout}
      onSaveFiscalCheckout={async fiscalCheckout => {
        flushSync(() => { updateOrderMetadata({ fiscalCheckout }) })
        await dataStore.flushPendingWrites(['pos_v2_tableOrders'])
      }}
      onComplete={handleCompleteCashierPayment}
      onLockChange={locked => {
        if (locked) saveCurrentOrder()
        setCashierLocked(locked)
      }}
      staffId={staff?.id} userRole={userRole}
      servicePercent={cpServicePercent} discountType={cpDiscountType} discountPercent={cpDiscountPercent} discountAmount={cpDiscountAmount}
      selectedMethod={cpSelectedMethod} onDiscountTypeChange={setCpDiscountType} onDiscountPercentChange={setCpDiscountPercent}
      onDiscountAmountChange={setCpDiscountAmount} onSelectedMethodChange={setCpSelectedMethod}
      splitAmounts={cpSplitAmounts} onSplitAmountsChange={setCpSplitAmounts} uzqrMeta={cpUzqrMeta} onUzqrMetaChange={setCpUzqrMeta}
      table={selectedTable} staffName={staff?.name || ''} shiftNumber={shiftNumberStr} />
  }

  function moveCurrentOrder(target: Table) {
    if (!selectedTable || !staff || !canAccessOrder(selectedTable.id) || target.status !== 'free' || tableOrders[target.id]?.items.length) return
    const source = tables.find(table => table.id === selectedTable.id) || selectedTable
    if (source.status === 'reserved') return
    const order = { ...tableOrders[source.id], items: orderItems, comment: orderComment, tags: orderTags, modifiers: orderModifiers,
      guestCount: orderGuestCount, openTime: orderOpenTime, ...orderOwnerForSave(tableOrders[source.id], staff) }
    setTableOrders(previous => { const next = { ...previous, [target.id]: order }; delete next[source.id]; return next })
    setKitchenSent(previous => { const next = { ...previous, [target.id]: previous[source.id] || [] }; delete next[source.id]; return next })
    setTables(previous => previous.map(table => table.id === source.id ? { ...table, status: 'free' as const } : table.id === target.id ? { ...table, status: source.status } : table))
    setSelectedTable({ ...target, status: source.status })
    showToast(tr('Заказ перенесён', 'Buyurtma ko‘chirildi', 'Order moved'), 'success')
  }

  function transferCurrentOrder(waiter: { id: number; name: string }) {
    if (!selectedTable || !canAccessOrder(selectedTable.id) || !orderItems.length) return
    updateOrderMetadata({ waiterId: waiter.id, waiterName: waiter.name })
    setSelectedTable(null); setOrderItems([]); setCurrentScreen('tables')
    showToast(tr('Заказ передан официанту', 'Buyurtma ofitsiantga topshirildi', 'Order assigned to waiter'), 'success')
  }

  async function handleExitApp() {
    const desktop = window.electronAPI
    if (!desktop?.isDesktop || typeof desktop.exitFullscreen !== 'function') return
    flushSync(() => saveCurrentOrder())
    await dataStore.flushPendingWrites(['pos_v2_tableOrders', 'pos_v2_tables', 'pos_v2_kitchen_sent', 'pos_v2_tableBookings'])
    if (!await desktop.exitFullscreen()) throw new Error('Application did not close')
  }

  async function handleEndShift(time: string) {
    if (!staff || finishingShift.current) return
    finishingShift.current = true
    try {
      if (!isNativeMobile()) {
        const log = loadShiftLog()
        const entry: ShiftLogEntry = {
          number: log.reduce((latest, shift) => Math.max(latest, shift.number), 0) + 1,
          receiptShiftNumber: shiftNumberStr,
          cashierName: staff.name,
          userId: staff.id,
          staffRole: staff.role,
          openTime: currentShift.startTime,
          closeTime: time,
          sales: currentShift.sales || 0,
          served: currentShift.served || 0,
        }
        if (staff.role === 'cashier') {
          const shiftId = cabinetShiftId(`SHIFT-${shiftNumberStr}-${staff.id}`)
          await dataStore.flushPendingWrites()
          await finishCashierShift(staff, { ...entry, id: shiftId, cabinetStatus: 'pending' })
          void syncCabinetShifts(history, { shiftIds: [shiftId] })
        } else {
          dataStore.setItem(SHIFT_LOG_KEY, JSON.stringify([...log, entry]))
        }
      }
      updateShift(shiftKey, { active: false, endTime: time, ending: true })
      setShiftEndRedirectKey(shiftKey)
    } finally {
      finishingShift.current = false
    }
  }

  function renderProfile(updateAction?: React.ReactNode) {
    const activeTableCount = tables.filter(t => t.status === 'ordered' || t.status === 'occupied' || t.status === 'payment_pending').length
    const networkBlocked = isNativeMobile()
      ? !!mobileConnection().host && netState.connection !== 'connected'
      : netState.role === 'neutral'
    return (
      <Profile
        onClose={() => setProfileOpen(false)}
        onChangeRole={returnToPin}
        onExit={handleExitApp}
        updateAction={updateAction}
        shiftActive={shiftActive}
        shiftStartTime={shiftStartTime}
        shiftEndTime={shiftEndTime}
        shiftEnding={shiftEnding}
        onShiftStart={(time) => { updateShift(shiftKey, { active: true, startTime: time, number: shiftNumber + 1, sales: 0, served: 0 }) }}
        onShiftEnd={handleEndShift}
        activeTableCount={activeTableCount}
        userRole={userRole}
        staffName={staff?.name || tr('Пользователь', 'Foydalanuvchi', 'User')}
        staffId={staff ? `${userRole === 'cashier' ? 'CSH' : userRole === 'admin' ? 'ADM' : 'WTR'}-${String(staff.id).padStart(3, '0')}` : '—'}
        staffPhone={staff?.phone || '—'}
        shiftNumber={shiftNumber > 0 ? shiftNumberStr : '—'}
        shiftSales={currentShift.sales || 0}
        shiftServed={currentShift.served || 0}
        networkBlocked={networkBlocked}
      />
    )
  }

  function renderScreen() {
    if (isNativeMobile() && currentScreen === 'fiscal_module') return null
    switch (currentScreen) {
      case 'kitchen_display':
        return staff?.role === 'kitchen' ? <KitchenDisplay staff={staff} /> : null
      case 'tables':
        return <TableMap tables={tables} tableOrders={tableOrders} tableBookings={tableBookings} staffName={staff?.name || ''} role={userRole} reservingMode={reservingMode} onSelectTable={handleSelectTable} onSaveBooking={handleSaveBooking} onCancelReservingMode={() => { setReservingMode(false) }} onUpdateStatus={(id, status) => setTables(prev => prev.map(t => t.id === id ? { ...t, status } : t))} />
      case 'cashier_payment':
      case 'menu':
        if (userRole === 'waiter' || userRole === 'cashier') {
          const isCashier = userRole === 'cashier'
          const waiterOrder = isCashier && hasWaiter(activeOrder, staff?.id)
          const readOnly = waiterOrder && currentTable?.status !== 'payment_pending'
          const cashierHandoff = isCashier && currentTable?.status === 'payment_pending' && (waiterOrder || !activeOrder?.cashierId)
          const settling = isCashier && currentScreen === 'cashier_payment'
          return (
            <WaiterMenu
              key={selectedTable?.id}
              selectedTable={currentTable}
              items={readOnly ? activeOrder?.items || [] : orderItems}
              onItemsChange={next => {
                setOrderItems(next)
                if (currentTable?.status === 'payment_pending' && !cashierHandoff && JSON.stringify(next) !== JSON.stringify(orderItems)) {
                  setTables(previous => previous.map(table => table.id === currentTable.id ? { ...table, status: 'ordered' as const } : table))
                }
              }}
              deliveredQuantities={selectedTable ? legacyDelivered(selectedTable.id) : {}}
              billOrderNum={activeOrder?.billOrderNum}
              billPrintedAt={activeOrder?.billPrintedAt}
              shiftNumber={shiftNumberStr}
              onConfirmDelivery={confirmDelivery}
              onBillNumber={number => updateOrderMetadata({ billOrderNum: number })}
              onBillPrinted={markBillPrinted}
              cashierPanel={cashierHandoff || settling || directCashierPayment ? renderCashierPayment(true, settling && !cashierHandoff) : undefined}
              cashierLocked={cashierLocked || settling}
              availableTables={tables.filter(table => table.status === 'free' && table.id !== selectedTable?.id && !tableOrders[table.id]?.items.length)}
              staffId={staff?.id}
              onMoveTable={userRole === 'waiter' && selectedTable?.status !== 'reserved' ? moveCurrentOrder : undefined}
              onTransferWaiter={userRole === 'waiter' && orderItems.length > 0 ? transferCurrentOrder : undefined}
              guestCount={orderGuestCount}
              onGuestCountChange={setOrderGuestCount}
              onBack={() => { saveCurrentOrder(); setCurrentScreen('tables') }}
              onKitchenPrinted={handlePrint}
              onKitchenProgress={handleKitchenProgress}
              onKitchenScreenSend={kitchenScreenMode ? handleKitchenScreenSend : undefined}
              kitchenTickets={kitchenFeed.tickets}
              kitchenLoadError={kitchenLoadError}
              readOnly={readOnly}
              onCancelOrder={handleCancelOrder}
              onReserveTable={handleReserveFromOrder}
              isReserved={currentTable?.status === 'reserved'}
              onCancelBooking={handleCancelBooking}
              orderActionsLocked={currentTable?.status === 'occupied' || currentTable?.status === 'payment_pending'}
              onPayBill={isCashier && !readOnly ? () => {
                if (!selectedTable || currentTable?.status !== 'payment_pending' || !activeOrder?.billPrintedAt ||
                  !canIssueBill(orderItems, readyItems, legacyDelivered(selectedTable.id))) return
                saveCurrentOrder()
                setCurrentScreen('cashier_payment')
              } : undefined}
              userRole={userRole}
              staffName={staff?.name || tr('Пользователь', 'Foydalanuvchi', 'User')}
              orderOpenTime={orderOpenTime}
              kitchenSent={sentItems}
              kitchenReady={readyItems}
              orderComment={orderComment}
              onOrderCommentChange={setOrderComment}
              orderTags={orderTags}
              onOrderTagsChange={setOrderTags}
              orderModifiers={orderModifiers}
              onOrderModifiersChange={setOrderModifiers}
              onShowToast={showToast}
            />
          )
        }
        if (currentScreen === 'cashier_payment') return renderCashierPayment()
        return (
          <MenuSelection
            selectedTable={selectedTable}
            onContinue={handleContinueToOrder}
            onBack={() => { saveCurrentOrder(); setCurrentScreen('tables') }}
            initialSelected={orderItems.length > 0 ? new Set(orderItems.map(i => i.menuItem.id)) : undefined}
            existingItems={orderItems.length > 0 ? orderItems : undefined}
          />
        )
      case 'order':
        return (
          <OrderWindow
            items={orderItems}
            onItemsChange={setOrderItems}
            tableName={selectedTable?.name || MOCK_ORDER.tableName}
            guestCount={orderGuestCount}
            onGuestCountChange={setOrderGuestCount}
            onBack={() => { saveCurrentOrder(); setCurrentScreen(userRole === 'cashier' ? 'menu' : 'menu') }}
            onSendToKitchen={userRole === 'cashier' ? undefined : () => { saveCurrentOrder(); setCurrentScreen('kitchen') }}
            onPayment={userRole === 'cashier' ? () => { saveCurrentOrder(); setCurrentScreen('cashier_payment') } : undefined}
            onChangeTable={() => { saveCurrentOrder(); setChangingTable(true); setCurrentScreen('tables') }}
            orderComment={orderComment}
            onOrderCommentChange={setOrderComment}
            orderTags={orderTags}
            onOrderTagsChange={setOrderTags}
            orderModifiers={orderModifiers}
            onOrderModifiersChange={setOrderModifiers}
          />
        )
      case 'kitchen':
        const { kitchenItems, routedPrintItems } = buildKitchenItems(
          orderItems,
          selectedTable ? (kitchenSent[selectedTable.id] || []) : [],
          loadExtraPrinters()
        )
        return (
          <SendToKitchen
            items={kitchenItems}
            printItems={routedPrintItems}
            orderItems={orderItems}
            tableLabel={selectedTable?.name || MOCK_ORDER.tableName}
            guestCount={orderGuestCount}
            onBack={() => { saveCurrentOrder(); setCurrentScreen('order') }}
            onContinue={() => { saveCurrentOrder(); setCurrentScreen('payment') }}
            onCancelOrder={handleCancelOrder}
            onPrint={handlePrint}
            onPrinted={handleKitchenProgress}
            onShowToast={showToast}
            orderComment={orderComment}
            orderTags={orderTags}
            orderModifiers={orderModifiers}
          />
        )
      case 'history':
        return <OrderHistory history={history.filter(entry => entry.createdByRole !== 'waiter' && (userRole !== 'waiter' || (entry.waiterId ? entry.waiterId === staff?.id : entry.waiterName === staff?.name)))} role={userRole} />
      case 'orders':
        return (
          <WaiterOrders
            key={`${userRole}:${staff?.id}`}
            tables={tables}
            tableOrders={tableOrders}
            avansPrinted={avansPrintedSet}
            staffName={staff?.name || ''}
            staffId={staff?.id}
            userRole={userRole}
            shiftNumber={shiftNumberStr}
            onEditOrder={handleOrdersEdit}
            onDelivered={handleOrdersDelivered}
            onIssueBill={handleOrdersIssueBill}
            onSendToCashier={handleOrdersSendToCashier}
            onCancelOrder={handleCashierCancelOrder}
          />
        )
      case 'payment':
        return (
          <PaymentPrecheck
            orderItems={orderItems}
            table={selectedTable}
            guestCount={orderGuestCount}
            staffName={staff?.name || tr('Пользователь', 'Foydalanuvchi', 'User')}
            userRole={userRole}
            shiftNumber={shiftNumberStr}
            onBack={() => setCurrentScreen('tables')}
            onAddOrder={() => { saveCurrentOrder(); setCurrentScreen('menu') }}
            onDelivered={handleDelivered}
            onAvansPrinted={handleAvansPrinted}
            onSendToCashier={handleSendToCashier}
            avansPrinted={selectedTable ? avansPrintedSet.has(selectedTable.id) : false}
          />
        )
      case 'admin_dashboard':
        return <AdminDashboard history={history} tables={tables} tableOrders={tableOrders} onNavigate={handleNavigate} />
      case 'admin_branches':
        return <AdminBranches />
      case 'admin_tables':
        return <AdminTables tables={tables} tableOrders={tableOrders} tableBookings={tableBookings} onTablesChange={setTables} />
      case 'admin_roles':
        return <AdminRoles />
      case 'admin_history':
        return <AdminHistory key={reportsPreset?.key || 'history'} history={history} presetDateFrom={reportsPreset?.from} presetDateTo={reportsPreset?.to} />
      case 'admin_menu':
        return <AdminMenu />
      case 'admin_ingredients':
        return <AdminIngredients />
      case 'admin_settings':
        return <AdminSettings staff={staff || undefined} directCashierPayment={directCashierPaymentEnabled}
          onLogout={() => { dataStore.removeItem(SESSION_KEY); setPhase('login'); setStaff(null) }} onDataDeleted={handleDataDeleted} />
      case 'admin_modifiers':
        return <AdminModifiers />
      case 'admin_shift':
        return <AdminShift history={history} onShowShiftChecks={openShiftChecks} />
      case 'admin_support':
        return <AdminSupport />
      case 'admin_usage':
        return <AdminUsage history={history} />
      case 'admin_salary':
        return <AdminSalary shiftLog={shiftLog} />
      case 'fiscal_module':
        return <FiscalModule onFmModuleChanged={(info) => setFmChange(info)} />
      case 'z_reports':
        return staff?.role === 'cashier' ? <ZReports staff={staff} /> : null
      case 'profile':
        return renderProfile()
      default:
        return <TableMap tables={tables} tableOrders={tableOrders} staffName={staff?.name || ''} role={userRole} onSelectTable={handleSelectTable} onUpdateStatus={(id, status) => setTables(prev => prev.map(t => t.id === id ? { ...t, status } : t))} />
    }
  }

  return (
    <UpdaterProvider>
      <Layout
        currentScreen={currentScreen}
        onNavigate={handleNavigate}
        onProfile={() => handleNavigate('profile')}
        renderAdminProfile={renderProfile}
        profileOpen={profileOpen}
        staffName={staff?.name || tr('Пользователь', 'Foydalanuvchi', 'User')}
        onLogout={() => {
          if (kitchenSending.current || finishingShift.current) return
          if (cashierLocked) { showToast(tr('Сначала завершите оплату', 'Avval to‘lovni yakunlang', 'Complete payment first')); return }
          saveCurrentOrder()
          setPhase('pin')
        }}
        role={userRole}
      >
        {renderScreen()}
        {profileOpen && userRole !== 'admin' && renderProfile()}
        {bookingModalTable && (
          <BookingModal
            table={bookingModalTable}
            onSave={handleSaveBooking}
            onClose={() => setBookingModalTable(null)}
          />
        )}
        {toast && (userRole === 'admin' ? <div className="toast-overlay"><div className="toast-msg">{toast.message}</div></div> : <PosToast message={toast.message} tone={toast.tone} />)}
        {fmChange && (
          <div className="modal-overlay">
            <div className="modal-content" onClick={e => e.stopPropagation()}>
              <div className="modal-title">{t('Подключён другой ФМ', 'Boshqa FM ulangan', 'Different FM connected')}</div>
              {fmChange.unsent > 0 && (
                <div className="modal-text">{t(`Неотправленных чеков: ${fmChange.unsent}`, `Yuborilmagan cheklar: ${fmChange.unsent}`, `Unsent receipts: ${fmChange.unsent}`)}</div>
              )}
              {fmChange.hasOpenShift && (
                <div className="modal-text" style={{ marginTop: 8 }}>{t('Есть открытая смена на старом модуле', 'Eski modulda ochiq smena bor', 'There is an open shift on the old module')}</div>
              )}
              <div className="modal-text" style={{ marginTop: 8 }}>
                {isNativeMobile()
                  ? t('Подключитесь к кассе заново', 'Kassaga qayta ulaning', 'Reconnect to the cash register')
                  : t('Войдите заново с новым модулем', 'Yangi modul bilan qayta kiring', 'Log in again with the new module')}
              </div>
              <div className="modal-actions">
                <button className="modal-btn save" onClick={handleFmChangeConfirm}>{t('Понятно', 'Tushunarli', 'OK')}</button>
              </div>
            </div>
          </div>
        )}
      </Layout>
      <UpdateModals />
    </UpdaterProvider>
  )
}

export default App
