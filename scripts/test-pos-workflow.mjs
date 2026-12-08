import assert from 'node:assert/strict'
import vm from 'node:vm'
import { createRequire } from 'node:module'
import { build } from 'esbuild'
import React, { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

const require = createRequire(import.meta.url)
const { outputFiles } = await build({
  stdin: { contents: `
    export * from './src/utils/orderWorkflow'
    export * from './src/utils/orderTotals'
    export * from './src/utils/kitchenItems'
    export * from './src/utils/receiptHtml'
    export { orderOwnerForSave } from './src/utils/orderOwnership'
    export { formatAvansReceipt, formatZReport } from './src/utils/printService'
    export { runAvansPrint } from './src/utils/avansPrint'
    export { prepareKitchenPrints, runKitchenPrints } from './src/utils/kitchenPrint'
    export { printFiscalCopy } from './src/utils/historyPrint'
    export { matchesReceiptCashier } from './src/utils/adminData'
    export { syncCabinetReceiptHistory } from './src/services/receiptSync'
    export { SHIFT_LOG_KEY, loadCashierShiftLog, syncCabinetShifts } from './src/services/shiftSync'
    export { getMenuSyncState, syncCabinetMenu } from './src/services/menuCabinetSync'
    export { MOCK_TABLES } from './src/data/mockData'
    export { dataStore } from './src/services/dataStore'
    export { default as OrderStages } from './src/components/OrderStages'
    export { default as OrderWindow } from './src/components/OrderWindow'
    export { default as AdminDashboard } from './src/components/AdminDashboard'
    export { default as AdminHistory } from './src/components/AdminHistory'
    export { default as AdminShift } from './src/components/AdminShift'
    export { default as MenuSelection } from './src/components/MenuSelection'
  `, resolveDir: process.cwd(), loader: 'ts' },
  bundle: true, write: false, platform: 'node', format: 'cjs', packages: 'external', loader: { '.png': 'dataurl', '.svg': 'dataurl' },
})
const module = { exports: {} }
const storage = new Map()
const captured = []
function loadDependency(name) {
  if (name === 'html-to-image') return { toPng: async node => { captured.push(node.innerHTML); return 'data:image/png;base64,test' } }
  if (name === 'react') return { ...React, useSyncExternalStore: (subscribe, snapshot) => React.useSyncExternalStore(subscribe, snapshot, snapshot) }
  return require(name)
}
const context = vm.createContext({ module, exports: module.exports, require: loadDependency,
  console, setTimeout, clearTimeout, AbortController, AbortSignal, Response, URLSearchParams,
  localStorage: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) }, window: {}, navigator: {} })
vm.runInContext(outputFiles[0].text, context)
const api = module.exports
// A newer draft must reach the backend after an older request completes, and a
// failed save must remain available for retry before the desktop process exits.
const saved = []
let releaseOld
context.fetch = async (_url, options) => {
  const value = JSON.parse(options.body).value
  if (value === 'older') await new Promise(resolve => { releaseOld = resolve })
  saved.push(value)
  return new Response(JSON.stringify({ ok: true }))
}
api.dataStore.setItem('pos_v2_tableOrders', 'older')
await new Promise(resolve => setTimeout(resolve, 300))
assert.equal(typeof releaseOld, 'function')
api.dataStore.setItem('pos_v2_tableOrders', 'newer')
let flushed = false
const saving = api.dataStore.flushPendingWrites(['pos_v2_tableOrders']).then(() => { flushed = true })
await new Promise(resolve => setTimeout(resolve, 10))
assert.equal(flushed, false)
releaseOld()
await saving
assert.deepEqual(saved, ['older', 'newer'])
context.fetch = async () => new Response('Unavailable', { status: 503 })
api.dataStore.setItem('pos_v2_tableOrders', 'retry draft')
await assert.rejects(api.dataStore.flushPendingWrites(['pos_v2_tableOrders']))
assert.equal(api.dataStore.getItem('pos_v2_tableOrders'), 'retry draft')
context.fetch = async (_url, options) => { saved.push(JSON.parse(options.body).value); return new Response('{}') }
await api.dataStore.flushPendingWrites(['pos_v2_tableOrders'])
assert.equal(saved.at(-1), 'retry draft')
console.log('PASS desktop exit waits for older writes, persists the newest draft, and preserves data after a save failure for retry')
const dish = { id: 1, menuItem: { id: 10, name: '<Tea & rice>', price: 42000, category: 'Kitchen', vatPercent: 12 }, quantity: 2, unitPrice: 42000, total: 84000 }
const sent = [{ menuItemId: 10, quantity: 1, printerId: 'grill' }, { menuItemId: -10, quantity: 1 }]
assert.equal(api.sentQuantity(dish, sent), 2)
assert.equal(api.protectSentItems([dish], [], sent)[0].quantity, 2)
assert.equal(api.protectSentItems([dish], [{ ...dish, quantity: 1, total: 42000 }], sent)[0].quantity, 2)
const additional = { ...dish, quantity: 3, total: 126000 }
const protectedItems = api.protectSentItems([dish], [additional], sent)
assert.equal(protectedItems[0].quantity, 3)
const kitchen = api.buildKitchenItems(protectedItems, [{ menuItemId: 10, quantity: 2 }])
assert.equal(kitchen.routedPrintItems.length, 1)
assert.equal(kitchen.routedPrintItems[0].quantity, 1, 'Only the newly added quantity goes to the kitchen')
assert.equal(api.canIssueBill([dish], sent, {}), false)
assert.equal(api.canIssueBill([dish], sent, { 1: 2 }), true)
assert.equal(api.canIssueBill([additional], sent, { 1: 2 }), false)
assert.equal(api.canIssueBill([additional], [{ menuItemId: 10, quantity: 3 }], { 1: 2 }), false)
assert.equal(api.canIssueBill([additional], [{ menuItemId: 10, quantity: 3 }], { 1: 3 }), true)
const marked = { ...dish, menuItem: { ...dish.menuItem, mxikMarking: true }, markCodes: ['code1'] }
assert.equal(api.hasRequiredMarking(marked), false)
assert.equal(api.hasRequiredMarking({ ...marked, markCodes: ['code1', 'code1'] }), false)
assert.equal(api.hasRequiredMarking({ ...marked, markCodes: ['code1', 'code2'] }), true)
assert.equal(api.hasRequiredMarking({ ...marked, menuItem: { ...marked.menuItem, draft: true } }), true)
const renamed = api.protectSentItems([dish], [{ ...dish, menuItem: { ...dish.menuItem, id: 20, price: 1 }, unitPrice: 1 }], sent)
assert.equal(renamed.length, 2, 'Modifier row ID reuse cannot replace a sent dish')
assert.equal(renamed.find(item => item.menuItem.id === 10).unitPrice, 42000)
console.log('PASS: sent quantities, only-new kitchen printing, partial delivery, adding after bill, marking gates, stable row identity')

const drink = { ...dish, id: 2, menuItem: { ...dish.menuItem, id: 20, name: 'Bar drink' }, quantity: 1, printerId: 'bar' }
const grill = { ...dish, id: 3, menuItem: { ...dish.menuItem, id: 30, name: 'Grill' }, quantity: 1, printerId: 'grill' }
const mixedSend = api.buildKitchenItems([dish, drink, grill]).routedPrintItems
const destinations = api.kitchenDestinations(mixedSend, true)
assert.deepEqual(Array.from(destinations.screen, item => item.id), [1])
assert.deepEqual(Array.from(destinations.print, item => item.printerId), ['bar', 'grill'])
assert.equal(api.kitchenDestinations(mixedSend, false).print.length, 3)
const printedDrink = api.addKitchenSent([], [destinations.print[0]])
const readyBatch = { status: 'ready', items: [{ id: 1, menuItemId: 10, quantity: 1 }] }
const waitingBatch = { status: 'preparing', items: [{ id: -1, menuItemId: -10, quantity: 1 }] }
const readyCounts = api.kitchenQuantities(printedDrink, [readyBatch, waitingBatch])
assert.equal(api.sentQuantity(dish, readyCounts.sent), 2)
assert.equal(api.sentQuantity(dish, readyCounts.ready), 1)
assert.equal(api.sentQuantity(drink, readyCounts.ready), 1)
assert.equal(api.canIssueBill([dish, drink], readyCounts.ready, { 1: 2, 2: 1 }), false)
assert.equal(api.sentQuantity(dish, api.kitchenQuantities(printedDrink, [waitingBatch]).ready), 0)
const allReady = api.kitchenQuantities(printedDrink, [readyBatch, { ...waitingBatch, status: 'ready' }])
assert.equal(api.canIssueBill([dish, drink], allReady.ready, { 1: 2, 2: 1 }), true)

function deliveryMarkup(kitchenTickets, delivered = {}) {
  const counts = api.kitchenQuantities(printedDrink, kitchenTickets)
  return renderToStaticMarkup(createElement(api.OrderStages, {
    stage: 'orders', items: [dish, drink], sent: counts.sent, ready: counts.ready, delivered, kitchenTickets,
    table: { id: 1, status: 'ordered' }, guestCount: 1, staffName: 'Waiter', shiftNumber: '001',
  }))
}
const waitingMarkup = deliveryMarkup([waitingBatch])
const [kitchenCheck, barCheck] = [...waitingMarkup.matchAll(/<input[^>]+pos-delivery-check[^>]+>/g)].map(match => match[0])
assert.match(kitchenCheck, / disabled=/)
assert.doesNotMatch(barCheck, / disabled=/)
assert.match(deliveryMarkup([readyBatch, waitingBatch]), /К подаче/)
assert.match(deliveryMarkup([readyBatch, waitingBatch], { 1: 1 }), / disabled=/)
assert.match(waitingMarkup, /<button[^>]+disabled=""[^>]*>Подтвердить доставку<\/button>/)
console.log('PASS: only ready portions and printed dishes can be confirmed; extra printers remain separate in screen mode')

const zero = api.calculateOrderTotals([dish], 0)
assert.equal(zero.service, 0)
assert.equal(zero.total, 84000)
assert.equal(zero.vat, 9000, 'VAT is already included')
const withService = api.calculateOrderTotals([dish], 12)
assert.equal(withService.service, 10080)
assert.equal(withService.total, 94080)
assert.equal(withService.vat, 10080)
const discount = api.calculateOrderTotals([dish], 12, 8400)
assert.equal(discount.total, 85680)
assert.equal(api.calculateOrderTotals([dish], 0, 999999).total, 0)
const mixedVat = api.calculateOrderTotals([dish, { total: 10000, vatPercent: 0 }], 10)
assert.equal(mixedVat.total, 103400)
assert.equal(mixedVat.vat, 9900)
console.log('PASS: shared cashier/advance-check totals, service 0/12%, included and mixed VAT, rounding and discounts')

const receipt = { orgName: 'TEST', orgAddress: '', orgPhone: '', orgStir: '123456789', dateStr: '10.11.2026', timeStr: '12:00', orderNum: 42,
  tableLabel: 'Table 1', guestCount: 2, staffName: 'Waiter', roleLabel: 'Waiter', items: [{ name: dish.menuItem.name, quantity: 2, unitPrice: 42000, total: 84000, mxik: '', vatPercent: 12, vatSum: 9000 }],
  subtotal: zero.subtotal, total: zero.total, vat: zero.vat, serviceAmount: zero.service, servicePercent: 0, shiftNumber: '001', fmTerminalId: 'SHOULD_NOT_PRINT' }
const html = api.buildAvansReceiptHtml(receipt)
const text = api.formatAvansReceipt(receipt, '80')
assert.ok(html.includes('ПРЕДВАРИТЕЛЬНЫЙ СЧЁТ'))
assert.ok(text.includes('ПРЕДВАРИТЕЛЬНЫЙ СЧЁТ'))
assert.ok(html.includes('Сервис (0%)') && text.includes('Сервис (0%)'))
assert.ok(html.includes('QQS') && text.includes('QQS'))
assert.ok(html.includes('&lt;Tea &amp; rice&gt;'))
assert.ok(!html.includes('SHOULD_NOT_PRINT') && !text.includes('SHOULD_NOT_PRINT'))
assert.ok(!html.includes('qrCode') && !html.includes('09901001001000000'))
assert.equal(api.MOCK_TABLES.length, 24)
assert.equal(api.MOCK_TABLES.filter(table => table.seats === 4).length, 12)
assert.equal(api.MOCK_TABLES.filter(table => table.seats === 8).length, 6)
assert.equal(api.MOCK_TABLES.filter(table => table.seats === 10).length, 6)
console.log('PASS: non-fiscal advance check in HTML/text with service zero, QQS, escaped names, no fiscal identifiers/QR, default 24-table layout')

const cashier = { id: 4, name: 'Test Cashier', role: 'cashier' }
const cashierOrder = api.orderOwnerForSave(undefined, cashier)
assert.equal(cashierOrder.cashierId, cashier.id)
assert.equal(cashierOrder.waiterId, undefined)
assert.equal(cashierOrder.waiterName, undefined)
const waiterOrder = api.orderOwnerForSave({ items: [dish], waiterId: 3, waiterName: 'Test Waiter' }, cashier)
assert.equal(waiterOrder.waiterId, 3)
assert.equal(waiterOrder.waiterName, 'Test Waiter')
const cashierAdvance = api.formatAvansReceipt({ ...receipt, staffName: cashier.name, roleLabel: 'Кассир' }, '58')
assert.ok(cashierAdvance.includes('Кассир') && cashierAdvance.includes(cashier.name))
assert.ok(!cashierAdvance.includes('Waiter'))
const printedZ = api.formatZReport('Z-отчёт', [['Наличные продажи', '120 000,00 сум'], ['Безналичные возвраты', '100 000,00 сум']], '58')
assert.ok(printedZ.includes('Z-отчёт') && printedZ.includes('100 000,00 сум'))
assert.ok(printedZ.split('\r\n').every(line => line.length <= 32))
console.log('PASS: cashier-created orders and advance checks have cashier attribution; cashier settlement preserves the original waiter; Z reports fit 58 mm paper')

const cabinetPages = [
  [{ id: 'cabinet-existing', locId: 'loc-1', terminalId: 'TEST', receiptSeq: 5, paidSum: 250, cashSum: 250, receiptDate: '2026-11-25 10:00:00' }],
  [{ id: 'cabinet-imported', locId: 'loc-2', terminalId: 'TEST', receiptSeq: 6, fiscalSign: 'TEST-SIGN',
    paidSum: 42000, cashSum: 10000, receiptDate: '2026-11-26 10:00:00' }],
]
const localReceipt = { id: 'local-5', terminalId: 'TEST', receiptSeq: 5, tableId: 1, tableName: 'Table 1', zone: 'Hall',
  status: 'paid', timestamp: '25.11.2026 10:00', total: 250, itemCount: 1, createdByRole: 'cashier', createdById: 4,
  items: [{ id: 1, name: 'Local dish', quantity: 1, unitPrice: 250, total: 250 }] }
api.dataStore.setItem('pos_v2_cabinet_token', 'test-token')
api.dataStore.setItem('pos_v2_cabinet_company_id', '42')
api.dataStore.setItem('pos_v2_cabinet_cash_id', '23')
api.dataStore.setItem('pos_v2_history', JSON.stringify([localReceipt]))
const jobs = []
let detailReads = 0
let rejectImage = false
context.fetch = async (url, options = {}) => {
  if (url.startsWith('/api/fiscal-receipt-history?')) {
    const params = new URLSearchParams(url.split('?')[1])
    assert.equal(params.get('companyId'), '42')
    assert.equal(params.get('cashId'), '23')
    return Response.json({ data: { totalPages: 2, content: cabinetPages[Number(params.get('page'))] } })
  }
  if (url.includes('invoices-data-items-list')) {
    detailReads++
    assert.ok(url.includes('locId=loc-2'))
    return Response.json({ data: { content: [{ id: 1, productName: 'Cabinet tea', saleCount: 1, salePrice: 42000,
      totalPrice: 42000, vatSum: 4500, vatPercent: 12, label: 'TEST-MARK' }] } })
  }
  if (url === '/api/network/status') return Response.json({ printers: { receipt: { printer: 'Receipt' }, waiter: { printer: 'Waiter' }, kitchen: { printer: 'Kitchen' } } })
  if (url === '/api/print-image' || url === '/api/print') {
    jobs.push({ url, ...JSON.parse(options.body) })
    if (url.endsWith('-image') && rejectImage) return Response.json({ error: 'Image rejected' }, { status: 503 })
  }
  return Response.json({ ok: true })
}
assert.equal(await api.syncCabinetReceiptHistory(), 1)
assert.equal(await api.syncCabinetReceiptHistory(), 0)
const [imported, savedLocal] = JSON.parse(api.dataStore.getItem('pos_v2_history'))
assert.equal(imported.receiptSeq, 6)
assert.equal(savedLocal.id, 'local-5')
assert.equal(savedLocal.createdById, 4)
assert.equal(api.matchesReceiptCashier(imported), true)
assert.equal(api.matchesReceiptCashier(imported, cashier), false)
console.log('PASS: Cabinet history imports both pages without duplicates and displays receipts without a local cashier')

const node = () => ({
  style: {}, scrollWidth: 192, scrollHeight: 120,
  appendChild(child) { child.parentNode = this }, removeChild(child) { child.parentNode = null },
  querySelectorAll() { return [] },
})
context.document = { body: node(), createElement: node }
context.Image = class {
  set src(_value) { this.naturalWidth = 768; this.naturalHeight = 480; this.onload() }
}
await api.runAvansPrint({ orderItems: [dish], table: { name: 'Table 1' }, guestCount: 1, staffName: cashier.name, userRole: 'cashier', orderNum: 4, servicePercent: 0 })
await api.runAvansPrint({ orderItems: [dish], table: { name: 'Table 1' }, guestCount: 1, staffName: 'Test waiter', userRole: 'waiter', orderNum: 5, servicePercent: 0 })
const kitchenTasks = await api.prepareKitchenPrints(api.buildKitchenItems([dish], []).routedPrintItems, 'КУХНЯ')
await api.runKitchenPrints(kitchenTasks, { tableLabel: 'Table 1', orderComment: 'Serve together' }, () => {})
assert.ok(captured.some(html => html.includes('Serve together')))
assert.deepEqual(jobs.map(job => job.logical), ['receipt', 'waiter', 'kitchen'])
api.dataStore.setItem('pos_v2_extra_printers', JSON.stringify([
  { id: 'bar', name: 'Бар', terminal: '', printer: 'Bar printer', paperSize: '80' },
  { id: 'grill', name: 'Шашлычная', terminal: '', printer: 'Grill printer', paperSize: '58' },
]))
const routingMarkup = renderToStaticMarkup(createElement(api.OrderWindow, {
  items: [dish, drink], tableName: 'Table 1', guestCount: 1, embed: true, kitchenScreen: true,
  orderActionsLocked: true, minimumQuantities: { 1: 2 }, onSendToKitchen() {}, onItemsChange() {},
}))
assert.equal([...routingMarkup.matchAll(/class="order-product-name pos-dish-routing"/g)].length, 1)
assert.match(routingMarkup, /Выбрать принтер: Bar drink/)
const routedTasks = await api.prepareKitchenPrints(destinations.print, 'КУХНЯ')
await api.runKitchenPrints(routedTasks, { tableLabel: 'Table 1' }, () => {})
assert.deepEqual(jobs.slice(-2).map(job => [job.logical, job.printerName]), [
  ['extra:bar', 'Bar printer'], ['extra:grill', 'Grill printer'],
])
rejectImage = true
await api.printFiscalCopy(imported, 6)
assert.equal(detailReads, 1)
assert.ok(captured.at(-1).includes('Cabinet tea'))
assert.deepEqual(jobs.slice(-2).map(job => [job.url, job.logical]), [['/api/print-image', 'receipt'], ['/api/print', 'receipt']])
assert.match(jobs.at(-1).content, /Cabinet tea/)
assert.match(jobs.at(-1).content, /TEST-MARK/)
assert.match(jobs.at(-1).content, /10[\s,.]000.*сум/)
assert.match(jobs.at(-1).content, /32[\s,.]000.*сум/)
console.log('PASS: receipt, waiter and kitchen printer routes, Cabinet details and marking, split amounts and text fallback')

api.dataStore.setItem('pos_v2_cabinet_token', 'test-catalog-token')
api.dataStore.setItem('pos_v2_cabinet_company_id', '42')
api.dataStore.setItem('pos_v2_cabinet_cash_id', '1')
const catalogA = { id: 11, name: 'Kitchen', sortOrder: 1 }
const catalogB = { id: 22, name: 'Bar', sortOrder: 2 }
const emptyCatalog = { id: 33, name: 'Desserts', sortOrder: 3 }
const tea = { id: 101, classCode: '02100000000000000', catalogId: 11, name: 'Tea', salePrice: 12000, barcode: '123', packageCode: '1', packageName: 'pcs' }
const secondTea = { ...tea, id: 102, catalogId: 22 }
const juice = { id: 103, classCode: '02100000000000001', catalogId: 22, name: 'Juice', salePrice: 14000 }
const cabinetRequests = []
let catalogFailure = false
let duplicateProducts = false
const updates = []
context.fetch = async (url, options = {}) => {
  if (url.startsWith('/api/data/')) return Response.json({ ok: true })
  assert.equal(options.headers.Authorization, 'Bearer test-catalog-token')
  const { pathname, searchParams } = new URL(url, 'http://localhost')
  if (options.method === 'DELETE' && pathname.endsWith('/sp-products/delete')) {
    assert.deepEqual(JSON.parse(options.body), [juice.id])
    updates.push('delete')
    return Response.json({ success: true })
  }
  if (options.method === 'PUT' && pathname.endsWith('/sp-products/update')) {
    assert.equal(JSON.parse(options.body).price, 99000)
    updates.push('update')
    return Response.json({ success: true })
  }
  assert.equal(searchParams.get('companyId'), '42')
  assert.equal(searchParams.get('cashId'), '1')
  const page = Number(searchParams.get('page') || 0)
  cabinetRequests.push([pathname.split('/').at(-1), page, options.method || 'GET'])
  if (pathname.endsWith('/company-catalogs')) {
    if (catalogFailure) return Response.json({ success: false, reason: 'Cabinet offline' })
    if (page === 0) return Response.json({ data: [catalogA, catalogB], totalElements: 3, size: 2 })
    assert.equal(searchParams.get('size'), '2')
    return Response.json({ data: [emptyCatalog], totalElements: 3, size: 2 })
  }
  if (pathname.endsWith('/company-products')) {
    assert.equal(searchParams.get('size'), '1000')
    const content = page === 0 || duplicateProducts ? [tea, secondTea] : [juice]
    return Response.json({ data: { content, totalElements: 3 } })
  }
  throw new Error(`Unexpected Cabinet request ${pathname}`)
}
const storeValue = key => JSON.parse(api.dataStore.getItem(key) || '[]')
const download = api.syncCabinetMenu()
assert.equal(api.getMenuSyncState().syncing, true)
assert.equal(api.syncCabinetMenu(), download, 'Automatic refreshes share a single in-flight Cabinet request')
assert.equal((await download).dishes.added, 3)
assert.deepEqual(cabinetRequests.filter(([endpoint]) => endpoint === 'company-products').map(([, page]) => page), [0, 1])
assert(cabinetRequests.every(([, , method]) => method === 'GET'))
assert.deepEqual(storeValue('pos_v2_menu_categories'), ['Kitchen', 'Bar', 'Desserts'])
const importedMenu = storeValue('pos_v2_menu')
assert.deepEqual(importedMenu.filter(item => item.name === 'Tea').map(item => item.category).sort(), ['Bar', 'Kitchen'])
assert.equal(new Set(importedMenu.map(item => item.id)).size, 3)
const waiterMenu = renderToStaticMarkup(createElement(api.MenuSelection, { selectedTable: null, onContinue() {}, embed: true }))
assert.match(waiterMenu, /Juice/)
assert.match(waiterMenu, /Desserts/)
assert.equal((await api.syncCabinetMenu()).dishes.added, 0)
assert.deepEqual(storeValue('pos_v2_menu').map(item => item.id), importedMenu.map(item => item.id))

duplicateProducts = true
await assert.rejects(api.syncCabinetMenu(), /cabinet_incomplete_list/)
duplicateProducts = false
catalogFailure = true
await assert.rejects(api.syncCabinetMenu(), /Cabinet offline/)
assert.deepEqual(storeValue('pos_v2_menu'), importedMenu, 'A failed import leaves the menu available')
assert.deepEqual(storeValue('pos_v2_menu_categories'), ['Kitchen', 'Bar', 'Desserts'])
catalogFailure = false
await api.syncCabinetMenu()
assert.equal(api.getMenuSyncState().automaticError, null)
const importedGoods = storeValue('pos_v2_stock_goods')
const pendingEdit = importedGoods.find(good => good.cabinetId === tea.id)
const removedGood = importedGoods.find(good => good.cabinetId === juice.id)
api.dataStore.setItem('pos_v2_stock_goods', JSON.stringify(importedGoods
  .filter(good => good.id !== removedGood.id)
  .map(good => good.id === pendingEdit.id ? { ...good, sum: 99000, syncPending: true } : good)))
api.dataStore.setItem('pos_v2_stock_goods_pending_deletions', JSON.stringify([juice.id]))
api.dataStore.setItem('pos_v2_menu', JSON.stringify(importedMenu.filter(item => item.goodsId !== removedGood.id)))
await api.syncCabinetMenu()
const syncedGoods = storeValue('pos_v2_stock_goods')
assert.equal(syncedGoods.find(good => good.id === pendingEdit.id).sum, 99000)
assert.equal(storeValue('pos_v2_menu').some(item => item.goodsId === removedGood.id), false)
assert(cabinetRequests.every(([, , method]) => method === 'GET'))
assert.deepEqual(updates, [])
await api.syncCabinetMenu(true)
assert.deepEqual(updates, ['delete', 'update'])
assert.deepEqual(storeValue('pos_v2_stock_goods_pending_deletions'), [])
assert.equal(storeValue('pos_v2_stock_goods').find(good => good.id === pendingEdit.id).syncPending, false)
console.log('PASS: automatic Cabinet menu loads every page, empty categories and distinct products, with safe retries')

const dashboard = renderToStaticMarkup(createElement(api.AdminDashboard, {
  history: [], tables: [], tableOrders: {}, onNavigate() {},
}))
assert.match(dashboard, /admin-waiters-empty-icon"><img[^>]+dashboard-waiters\.svg/)
assert.match(dashboard, /admin-branches-empty"><img[^>]+branches-empty\.png/)
const bill = renderToStaticMarkup(createElement(api.OrderStages, {
  stage: 'bill', items: [dish], sent: [{ menuItemId: dish.menuItem.id, quantity: dish.quantity }],
  ready: [{ menuItemId: dish.menuItem.id, quantity: dish.quantity }], delivered: { [dish.id]: dish.quantity },
  table: { id: 1, status: 'occupied' }, guestCount: 1, staffName: 'Waiter', shiftNumber: '001', kitchenTickets: [],
}))
assert.doesNotMatch(bill, /Предварительный счёт \/ Аванс-чек|pos-precheck-label/)
assert.match(bill, /<button class="pos-primary-btn">Распечатать счёт<\/button>/)
console.log('PASS: waiter and branch empty-state icons are distinct, and the waiter can print the bill without a redundant label')

const shift = { receiptShiftNumber: '001', openTime: '27.11.2026 09:00', closeTime: '27.11.2026 17:00', sales: 0, served: 0 }
const employees = [
  { id: 12, name: 'Legacy cashier', role: 'cashier' },
  { id: 13, name: 'Legacy waiter', role: 'waiter' },
  { id: 14, name: 'Promoted waiter', role: 'cashier' },
  { id: 15, name: 'New employee', role: 'cashier' },
  { id: 16, name: 'Shared name', role: 'cashier' },
  { id: 17, name: 'Shared name', role: 'waiter' },
]
const shifts = [
  { id: 'previous-cashier', number: 1, userId: 10, cashierName: 'Retired cashier', staffRole: 'cashier' },
  { id: 'legacy-cashier', number: 2, userId: 12, cashierName: 'Legacy cashier', cabinetStatus: 'failed' },
  { id: 'sent-waiter', number: 3, userId: 13, cashierName: 'Legacy waiter', cabinetStatus: 'synced' },
  { id: 'failed-waiter', number: 4, userId: 13, cashierName: 'Legacy waiter', cabinetStatus: 'failed' },
  { id: 'promoted-waiter', number: 5, userId: 14, cashierName: 'Promoted waiter', staffRole: 'waiter' },
  { id: 'reused-staff-id', number: 6, userId: 15, cashierName: 'Former waiter' },
  { id: 'ambiguous-staff', number: 7, cashierName: 'Shared name' },
  { id: 'legacy-without-id', number: 8, receiptShiftNumber: '002', cashierName: 'Legacy cashier' },
].map(entry => ({ ...shift, ...entry }))
api.dataStore.applyExternal('pos_v2_staff', JSON.stringify(employees))
api.dataStore.applyExternal(api.SHIFT_LOG_KEY, JSON.stringify(shifts))
assert.deepEqual(Array.from(api.loadCashierShiftLog(), entry => entry.id), ['previous-cashier', 'legacy-cashier', 'legacy-without-id'])
const waiterOrderPaid = {
  id: 'paid-waiter-order', tableId: 22, tableName: 'Test table', zone: 'Hall',
  timestamp: '27.11.2026 11:00', itemCount: 1, total: 18000, status: 'paid', paymentMethod: 'cash',
  createdByRole: 'cashier', createdByName: 'Legacy cashier', createdById: 12,
  waiterName: 'Legacy waiter', waiterId: 13, shiftNumber: '001', receiptSeq: 512,
}
const shiftTable = renderToStaticMarkup(createElement(api.AdminShift, { history: [waiterOrderPaid] }))
assert.match(shiftTable, /Retired cashier/)
assert.match(shiftTable, /Legacy cashier/)
assert.doesNotMatch(shiftTable, /Legacy waiter|Promoted waiter|Former waiter|Shared name/)
const closedReceiptHistory = renderToStaticMarkup(createElement(api.AdminHistory, {
  history: [waiterOrderPaid], presetDateFrom: '2026-11-27', presetDateTo: '2026-11-27',
}))
assert.match(closedReceiptHistory, /#512/)

const sentShiftIds = []
let failCashier = true
context.fetch = async (url, options) => {
  if (url.startsWith('/api/data/')) return Response.json({ ok: true })
  assert.equal(url, '/api/cabinet-proxy/desktop/save')
  const payload = JSON.parse(options.body)
  if (payload.id === 'legacy-cashier') {
    assert.equal(payload.totalReceiptCount, 1)
    assert.equal(payload.cashReceiptSum, waiterOrderPaid.total * 100)
  }
  sentShiftIds.push(payload.id)
  return failCashier && payload.id === 'legacy-cashier'
    ? Response.json({ success: false, message: 'Temporary error' }, { status: 503 })
    : Response.json({ success: true })
}
for (const [key, value] of Object.entries({
  pos_v2_cabinet_token: 'test-token',
  pos_v2_cabinet_company_id: '1',
  pos_v2_cabinet_cash_id: '1',
})) api.dataStore.setItem(key, value)
const excludedShifts = await api.syncCabinetShifts([], { shiftIds: ['sent-waiter', 'failed-waiter', 'promoted-waiter'] })
assert.equal(excludedShifts.sent, 0)
assert.deepEqual(sentShiftIds, [])
const firstShiftSync = await api.syncCabinetShifts([waiterOrderPaid])
assert.deepEqual(sentShiftIds, ['previous-cashier', 'legacy-cashier', 'legacy-without-id'])
assert.equal(firstShiftSync.failed, 1)
assert.equal(firstShiftSync.remaining, 1)
failCashier = false
const retryShiftSync = await api.syncCabinetShifts([waiterOrderPaid])
assert.equal(retryShiftSync.sent, 1)
assert.equal(retryShiftSync.remaining, 0)
assert.deepEqual(sentShiftIds, ['previous-cashier', 'legacy-cashier', 'legacy-without-id', 'legacy-cashier'])
const currentShifts = storeValue(api.SHIFT_LOG_KEY)
assert.deepEqual(currentShifts.filter(entry => [3, 4, 5, 6, 7].includes(entry.number)),
  shifts.filter(entry => [3, 4, 5, 6, 7].includes(entry.number)))
assert.equal(currentShifts.find(entry => entry.id === 'legacy-cashier').staffRole, 'cashier')
await api.dataStore.flushPendingWrites([api.SHIFT_LOG_KEY])
console.log('PASS: only cashier shifts appear and sync, legacy waiter entries remain available for payroll, and failed cashier shifts can be retried')
