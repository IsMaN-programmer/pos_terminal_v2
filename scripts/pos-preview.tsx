// Local verification only. Fixtures and mocked I/O never reach the real backend.
import React, { useState } from 'react'
import { createRoot } from 'react-dom/client'
import '../src/App.css'
import '../src/mobileWaiter.css'
import '../src/posDesign.css'
import '../src/adminDesign.css'
import '../src/posHistory.css'
import '../src/posKeyboard.css'
import '../src/posOperations.css'
import { MOCK_TABLES, MOCK_MENU, MOCK_HISTORY } from '../src/data/mockData'
import type { OrderItem, Screen, TableOrderData } from '../src/data/types'

const requestLog: unknown[] = []
globalThis.__posRequestLog = requestLog
const savedValues: Record<string, string> = {}
globalThis.__posSavedValues = savedValues
const fetchOriginal = window.fetch.bind(window)
window.fetch = async (input, options) => {
  const url = String(input)
  if (!url.includes('/api/')) return fetchOriginal(input, options)
  requestLog.push({ url, options })
  if (options?.method === 'PUT' && url.includes('/api/data/')) {
    if (globalThis.__posSaveDelay) await new Promise(resolve => setTimeout(resolve, globalThis.__posSaveDelay))
    if (globalThis.__posSaveFailure) return Response.json({ error: 'TEST save unavailable' }, { status: 503 })
    const key = decodeURIComponent(new URL(url, location.origin).pathname.slice('/api/data/'.length))
    savedValues[key] = JSON.parse(String(options.body)).value
    return Response.json({ ok: true })
  }
  if (globalThis.__posFailPrint && /\/api\/print(?:-image)?$/.test(url)) return Response.json({ error: 'TEST printer unavailable' }, { status: 503 })
  if (url.includes('/check/is-vat/')) return Response.json({ success: true, data: true, percent: 12 })
  if (url.includes('/api/marking-proxy/validation-onkm')) return Response.json({ success: true })
  if (url.includes('/cls-api/elasticsearch/search?')) {
    const search = new URL(url).searchParams.get('search')
    const fastFood = { mxikCode: '10202001002000000', name: 'Умумий овқатланиш шохобчаларида тайёрланган фаст-фудлар', subPositionName: 'Шохобчаларида тайёрланган фаст-фудлар' }
    const retail = { mxikCode: '02106999032000000', name: 'Фаст-фудлар (савдо шохобчаларида реализация қилинган)', subPositionName: 'Фаст-фудлар' }
    if (search === 'фаст') return Response.json({ success: true, data: [{ mxikCode: '03004932001001001', name: 'Фастрим', subPositionName: 'Дори воситалари' }, fastFood, retail, retail] })
    if (search === 'fast') return Response.json({ success: true, data: [{ mxikCode: '02202002001652001', name: 'Напиток Fast Beat', subPositionName: 'Алкоголсиз ичимликлар' }] })
    if (search === 'ожидание') {
      await new Promise(resolve => { globalThis.__posFinishMxikSearch = resolve })
      return Response.json({ success: true, data: [{ mxikCode: '00000000000000007', name: 'Устаревший результат' }] })
    }
    return Response.json({ success: true, data: [] })
  }
  if (url.includes('/integration-mxik/get/information') && url.includes('mxikCode=02106999032000000')) {
    return Response.json({ success: true, permitted: true, data: [{
      mxik: '02106999032000000', name: 'Фаст-фудлар Tasnif', internalCode: '1234500000012', label: '1', cashSale: 1,
      packages: [{ code: 101, nameLat: 'dona' }],
    }] })
  }
  if (url.includes('/integration-mxik/get/history/02106999032000000')) {
    return Response.json({ success: true, data: { packageNames: [{ code: 102, nameLat: 'porsiya' }] } })
  }
  if (url.includes('/integration-mxik/get/information') && url.includes('mxikCode=99000000000000001')) {
    return Response.json({ success: true, data: [{
      mxik: '99000000000000001', name: 'TEST EXTRA', internalCode: '1234500000011', packages: [{ name: 'шт', code: '101' }],
    }] })
  }
  if (url.includes('/integration-mxik/get/information') && url.includes('mxikCode=99000000000000003')) {
    return Response.json({ success: true, permitted: false, data: [{
      mxik: '99000000000000003', name: 'Тестовое разливное пиво', packages: [{ name: 'л', code: '107' }],
    }] })
  }
  if (url.includes('/api/cabinet-proxy/desktop/company-catalogs')) {
    const categories = JSON.parse(localStorage.getItem('pos_v2_menu_categories') || '[]')
    return Response.json({ data: categories.map((name, index) => ({ id: index + 1, name })) })
  }
  if (url.includes('/api/cabinet-proxy/desktop/company-products')) {
    return Response.json({ data: { content: [{
      id: 101, shortName: 'TEST CABINET DISH', classCode: '99000000000000002', catalogId: 1,
      packageCode: '101', packageName: 'шт', salePrice: 1000,
    }], totalElements: 1 } })
  }
  if (url.endsWith('/api/cabinet-proxy/api/sp-products/create')) {
    const { classCode } = JSON.parse(String(options?.body))
    return Response.json({ success: true, data: 200 + Number(classCode) })
  }
  if (url.endsWith('/api/fiscal-drive-proxy/FiscalDrive/List')) return Response.json([{ FactoryID: 'TEST-FM' }])
  if (url.includes('/FiscalDrive/FiscalMemory/Info/')) return Response.json({ TerminalID: 'TEST-TERMINAL' })
  if (url.includes('/api/fiscal-register-receipt/')) {
    return globalThis.__posFailRegister
      ? Response.json({ error: 'TEST fiscal module unavailable' }, { status: 503 })
      : Response.json({ fiscalSign: 'TEST-FISCAL', receiptSeq: 123, receiptId: 'TEST-RECEIPT', terminalId: 'TEST-TERMINAL' })
  }
  if (url.includes('/api/network/status')) return Response.json({ ok: true, role: 'master', hostname: 'TEST', terminals: [], printers: { receipt: { printer: 'TEST' }, kitchen: { printer: 'TEST' }, waiter: { printer: 'TEST' } } })
  if (url.endsWith('/api/data')) return Response.json({ ok: true, data: Object.fromEntries(Object.keys(localStorage).filter(key => key.startsWith('pos_v2_')).map(key => [key, localStorage.getItem(key)])) })
  if (url.includes('printers')) return Response.json({ ok: true, printers: ['TEST'] })
  return Response.json({ ok: true, data: [] })
}
const parameters = new URLSearchParams(location.search)
if (parameters.has('desktop')) {
  const updateState = { status: 'idle', currentVersion: '2.0.2', version: '', isRequired: false, releaseNotes: '', percent: 0, error: '', available: false }
  window.electronAPI = {
    isDesktop: true, getUpdateState: async () => updateState, checkForUpdates: async () => updateState,
    downloadUpdate: async () => updateState, onUpdateStatus: () => () => {}, quitAndInstall: async () => false,
    generatePdf: async () => '', getNetworkConfig: async () => ({ role: 'master', masterIp: '', terminalName: 'TEST' }),
    setSlaveMode: async () => ({ ok: true }), resetNetworkMode: async () => ({ ok: true }), restartApp: async () => true,
    exitFullscreen: async () => {
      globalThis.__posExitCalls = (globalThis.__posExitCalls || 0) + 1
      globalThis.__posExitSnapshot = { orders: savedValues.pos_v2_tableOrders, shifts: localStorage.getItem('pos_v2_shiftByStaff'), pinVisible: !!document.querySelector('.pin-overlay') }
      return true
    },
  }
}
if (!parameters.has('keeplang')) localStorage.setItem('pos_v2_language', parameters.get('lang') || 'uz')
localStorage.setItem('pos_v2_printer_name', 'TEST')
localStorage.setItem('pos_v2_kitchen_printer_name', 'TEST')
localStorage.setItem('pos_v2_waiter_printer_name', 'TEST')
localStorage.setItem('pos_v2_service_percent', parameters.get('service') || '0')
if (parameters.has('fiscalqa')) {
  localStorage.setItem('pos_v2_company_tin', '111111111')
  localStorage.setItem('pos_v2_shift_open', 'true')
  localStorage.setItem('pos_v2_location', JSON.stringify({ latitude: '41', longitude: '69' }))
}
if (parameters.has('legacybuilding')) {
  localStorage.setItem('pos_v2_zone_categories', JSON.stringify(['Основная зона', '2 здание']))
  localStorage.setItem('pos_v2_zone_category_map', JSON.stringify({ 'ОСНОВНОЙ ЗАЛ': 'Основная зона', 'ТЕРРАСА': 'Основная зона', 'VIP ЗОНА': 'Основная зона', 'CUSTOM': '2 здание' }))
}
if (!parameters.has('keepmenu')) {
  localStorage.setItem('pos_v2_stock_goods', JSON.stringify([{ id: 99, name: 'Test sauce', type: 'additive', sum: 2000, quantity: 100, unlimited: true }]))
  const menu = parameters.has('longnames') ? MOCK_MENU.map((item, index) => ({ ...item, photo: index % 2 === 0 ? '' : item.photo, name: index % 2 === 0 ? 'Вальзартан в комбинации с амлодипином — очень длинное наименование блюда с дополнительным описанием (Novugen Pharma)' : item.name })) : MOCK_MENU
  localStorage.setItem('pos_v2_menu', JSON.stringify(parameters.has('marked') ? menu.map((item, index) => index === 0 ? { ...item, mxikMarking: true } : item) : menu))
}
const { default: Layout } = await import('../src/components/Layout')
const { default: TableMap } = await import('../src/components/PosTableMap')
const { default: WaiterMenu } = await import('../src/components/WaiterMenu')
const { default: CashierPayment } = await import('../src/components/CashierPayment')
const { default: OrderHistory } = await import('../src/components/OrderHistory')
const { default: Profile } = await import('../src/components/Profile')
const { default: PosToast } = await import('../src/components/PosToast')
const { UpdaterProvider } = await import('../src/updater')
const { sentQuantity } = await import('../src/utils/orderWorkflow')
const today = new Date().toLocaleDateString('ru-RU')
const historyFixture = Array.from({ length: 24 }, (_, index) => { const entry = MOCK_HISTORY[index % MOCK_HISTORY.length]; return { ...entry, id: `qa-${24 - index}`, receiptSeq: 24 - index, timestamp: `${today} ${String(16 - Math.floor(index / 4)).padStart(2, '0')}:${String(48 - index % 4 * 7).padStart(2, '0')}`, createdByRole: 'cashier', createdByName: 'TEST CASHIER', waiterName: 'Shirzod S.', status: index === 3 || index === 12 ? 'cancelled' as const : 'paid' as const, items: [{ id: 1, name: MOCK_MENU[0].name, quantity: 1, unitPrice: entry.total, total: entry.total, vatPercent: 12 }] } })
const reportedItems: OrderItem[] = ['COCA-COLA, ширин, ПЭТ бутылка 1,5 л.', 'BIO milk kefir, 2,5% пэт бутылка 1000 г', 'Урсодезоксихолевая кислота - A05AA02 УРСОСАН (Pro. Med. CS Praha) Капсулы 250 мг блистеры №100(10x10)'].map((name, index) => ({ id: 1001 + index, menuItem: { ...MOCK_MENU[index], id: 1001 + index, name, price: [16000,19000,505000][index] }, quantity: 1, unitPrice: [16000,19000,505000][index], total: [16000,19000,505000][index] }))

function Preview() {
  const [screen, setScreen] = useState<Screen>(parameters.get('screen') === 'profile' ? 'tables' : (parameters.get('screen') as Screen) || 'tables')
  const [profileOpen, setProfileOpen] = useState(parameters.get('screen') === 'profile')
  const role = parameters.get('role') || 'waiter'
  const [items, setItems] = useState<OrderItem[]>(parameters.has('empty') ? [] : parameters.has('reportedorder') ? reportedItems : MOCK_MENU.slice(0, 5).map((menuItem, index) => ({ id: index + 1, menuItem, quantity: 2, unitPrice: menuItem.price, total: menuItem.price * 2 })))
  const sampleStates = ['free', 'ordered', 'free', 'reserved', 'occupied', 'payment_pending'] as const
  const [tables, setTables] = useState(MOCK_TABLES.map((table, index) => ({ ...table, status: parameters.has('states') ? sampleStates[index % sampleStates.length] : ['ordered', 'occupied', 'payment_pending', 'reserved'].includes(parameters.get('status') || '') && index === 0 ? parameters.get('status') as typeof table.status : table.status })))
  const [tableId, setTableId] = useState(1)
  const table = tables.find(value => value.id === tableId)!
  const [sent, setSent] = useState(parameters.has('sent') ? items.map(item => ({ menuItemId: item.menuItem.id, quantity: item.quantity })) : [])
  const [metadata, setMetadata] = useState<Partial<TableOrderData>>(parameters.has('delivered') ? { deliveredQuantities: Object.fromEntries(items.map(item => [item.id, item.quantity])) } : {})
  const [guests, setGuests] = useState(3)
  const [comment, setComment] = useState('')
  const [tags, setTags] = useState<string[]>([])
  const [mods, setMods] = useState<string[]>([])
  const [method, setMethod] = useState<'cash' | 'card' | 'uzqr' | null>(null)
  const [discount, setDiscount] = useState(0)
  const [discountAmount, setDiscountAmount] = useState(0)
  const [discountType, setDiscountType] = useState<'percent' | 'amount'>('percent')
  const [split, setSplit] = useState<{ cash: number; card: number; uzqr: number } | null>(null)
  const [qr, setQr] = useState<{ payId?: string; invoiceId?: string } | null>(null)
  const cashier = <CashierPayment embed items={items} onItemsChange={setItems} table={table} waiterName="Shirzod S." staffName="AZIZBEK T." shiftNumber="001" totalSum={items.reduce((sum, item) => sum + item.total, 0)} tableName={table.name} guestCount={guests} onBack={() => setScreen('tables')} onComplete={(data, receipt) => { globalThis.__posPayment = { ...data, receipt } }} servicePercent={Number(parameters.get('service') || 0)} discountType={discountType} discountPercent={discount} discountAmount={discountAmount} selectedMethod={method} onDiscountTypeChange={setDiscountType} onDiscountPercentChange={setDiscount} onDiscountAmountChange={setDiscountAmount} onSelectedMethodChange={setMethod} splitAmounts={split} onSplitAmountsChange={setSplit} uzqrMeta={qr} onUzqrMetaChange={setQr} />
  globalThis.__posPreview = { items, sent, metadata, screen, role, requestLog, profileOpen }
  return <UpdaterProvider><Layout currentScreen={screen} onNavigate={value => { setProfileOpen(false); setScreen(value) }} onProfile={() => setProfileOpen(open => !open)} profileOpen={profileOpen} staffName="AZIZBEK T." role={role} onLogout={() => {}}>
    {screen === 'tables' && <TableMap tables={tables} onSelectTable={value => { setTableId(value.id); setScreen('menu') }} onUpdateStatus={() => {}} />}
    {screen === 'menu' && <WaiterMenu selectedTable={table} items={items} onItemsChange={setItems} guestCount={guests} onGuestCountChange={setGuests} onBack={() => setScreen('tables')}
      onCancelOrder={() => {}} onReserveTable={() => {}}
      availableTables={tables.filter(value => value.status === 'free' && value.id !== table.id)} onMoveTable={value => setTableId(value.id)} onTransferWaiter={() => {}}
      onKitchenPrinted={() => {}} onKitchenProgress={printed => setSent(previous => [...previous, ...printed.map(item => ({ menuItemId: item.menuItemId!, quantity: item.quantity }))])} staffName="AZIZBEK T." orderOpenTime="16:54" kitchenSent={sent} orderComment={comment} onOrderCommentChange={setComment} orderTags={tags} onOrderTagsChange={setTags} orderModifiers={mods} onOrderModifiersChange={setMods}
      deliveredQuantities={metadata.deliveredQuantities} billOrderNum={metadata.billOrderNum} billPrintedAt={metadata.billPrintedAt}
      onConfirmDelivery={ids => setMetadata(previous => ({ ...previous, deliveredQuantities: { ...previous.deliveredQuantities, ...Object.fromEntries(items.filter(item => ids.includes(item.id)).map(item => [item.id, sentQuantity(item, sent)])) } }))}
      onBillNumber={number => setMetadata(previous => ({ ...previous, billOrderNum: number }))} onBillPrinted={() => setMetadata(previous => ({ ...previous, billPrintedAt: new Date().toISOString() }))}
      onPayment={role === 'cashier' ? () => {} : undefined} cashierPanel={role === 'cashier' ? cashier : undefined} onShowToast={message => { globalThis.__posToast = message }} />}
    {screen === 'history' && <OrderHistory history={historyFixture} role={role} />}
    {parameters.has('toast') && <PosToast message={parameters.get('toast') === 'success' ? 'To‘lov tasdiqlangan' : 'Ushbu kassa uchun UzQR to‘lov sozlamalari mavjud emas'} tone={parameters.get('toast') === 'success' ? 'success' : 'error'} />}
    {profileOpen && <Profile staffName="AZIZBEK TO‘LQINOV" userRole={role} shiftActive onClose={() => setProfileOpen(false)} onShiftEnd={() => {}} onChangeRole={() => {}} />}
  </Layout></UpdaterProvider>
}
if (parameters.has('app')) {
  localStorage.setItem('pos_v2_session', '1')
  localStorage.setItem('pos_v2_staff', JSON.stringify([{ id: 1, name: 'TEST WAITER', pin: '1234', role: 'waiter' }, { id: 2, name: 'TEST CASHIER', pin: '5678', role: 'cashier' }, { id: 3, name: 'TEST ADMIN', pin: '9012', role: 'admin' }, { id: 4, name: 'SECOND WAITER', pin: '3456', role: 'waiter' }]))
  const shift = { active: !parameters.has('noshift'), startTime: '10.11.2026 12:00', endTime: '', ending: false, number: 1, sales: 0, served: 0 }
  localStorage.setItem('pos_v2_shiftByStaff', JSON.stringify({ 1: shift, 2: shift, 3: shift, 4: shift }))
  if (!parameters.has('keep')) { localStorage.setItem('pos_v2_tables', JSON.stringify(MOCK_TABLES)); localStorage.setItem('pos_v2_tableOrders', '{}'); localStorage.setItem('pos_v2_kitchen_sent', '{}'); localStorage.setItem('pos_v2_history', '[]') }
  if (parameters.has('adminqa')) {
    const dishes = MOCK_MENU.slice(0, 8).map(item => ({ ...item, goodsId: item.id, mxik: String(item.id).padStart(17, '0'), unit: 'шт', unitCode: '101' }))
    localStorage.setItem('pos_v2_menu', JSON.stringify(dishes))
    localStorage.setItem('pos_v2_stock_goods', JSON.stringify(dishes.map(dish => ({ ...dish, mxikName: dish.name, sum: dish.price, qqs: 12, type: 'dish', quantity: 50, unlimited: true }))))
    localStorage.setItem('pos_v2_ingredients', JSON.stringify([
      { id: 21, name: 'TEST INGREDIENT', category: 'TEST', unit: 'кг', stock: 9, price: 7000, active: true },
    ]))
    localStorage.setItem('pos_v2_menu_categories', JSON.stringify([...new Set(dishes.map(dish => dish.category))]))
    localStorage.setItem('pos_v2_company_tin', '111111111')
    localStorage.setItem('pos_v2_history', JSON.stringify([
      ...historyFixture.map((entry, index) => ({
        ...entry, terminalId: 'TEST-FM', shiftNumber: '001',
        paymentMethod: (['cash', 'card', 'uzqr'] as const)[index % 3],
        fiscalSign: entry.status === 'paid' ? `QA-FISCAL-${entry.receiptSeq}` : undefined,
        qrCodeUrl: entry.status === 'paid' ? `https://example.com/receipt/${entry.receiptSeq}` : undefined,
        total: index === 4 ? -entry.total : entry.total,
      })),
      { ...historyFixture[0], id: 'waiter-avans', createdByRole: 'waiter', createdByName: 'WAITER ADVANCE', receiptSeq: 1000, status: 'sent' },
      { ...historyFixture[1], id: 'waiter-legacy-paid', createdByRole: 'waiter', createdByName: 'WAITER LEGACY', receiptSeq: 1001 },
      { ...historyFixture[0], id: 'cabinet:external', createdByName: 'EXTERNAL CASHIER', receiptSeq: 1002 },
      { ...historyFixture[0], id: 'cabinet:same-name', receiptSeq: 1003 },
    ]))
    localStorage.setItem('pos_v2_branches', JSON.stringify([{ id: 1, name: 'Chilonzor', address: 'TEST', phone: '+998 90 100 20 30', terminalId: 'TEST-FM', licenseNumber: 'QA-LICENSE' }]))
    const { SHIFT_LOG_KEY } = await import('../src/services/shiftSync')
    localStorage.setItem(SHIFT_LOG_KEY, JSON.stringify([{ id: 'admin-qa', number: 1, receiptShiftNumber: '001', cashierName: 'TEST CASHIER', openTime: `${today} 09:00`, closeTime: `${today} 17:00`, sales: 100000, served: 10, cabinetStatus: 'synced' }]))
  }
  if (parameters.has('cashierorder')) {
    const dish = MOCK_MENU[0]
    localStorage.setItem('pos_v2_tables', JSON.stringify(MOCK_TABLES.map((table, index) => index === 0 ? { ...table, status: 'payment_pending' } : table)))
    localStorage.setItem('pos_v2_tableOrders', JSON.stringify({ 1: { items: [{ id: 1, menuItem: dish, quantity: 1, unitPrice: dish.price, total: dish.price }], comment: '', tags: [], modifiers: [], guestCount: 2, openTime: '12:00', waiterId: 1, waiterName: 'TEST WAITER', deliveredQuantities: { 1: 1 }, billOrderNum: 7, billPrintedAt: new Date().toISOString() } }))
    localStorage.setItem('pos_v2_kitchen_sent', JSON.stringify({ 1: [{ menuItemId: dish.id, quantity: 1 }] }))
  }
  const { default: App } = await import('../src/App')
  createRoot(document.getElementById('root')!).render(<App />)
} else createRoot(document.getElementById('root')!).render(<Preview />)
