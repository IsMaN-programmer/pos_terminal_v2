import assert from 'node:assert/strict'
import { mkdtemp } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import vm from 'node:vm'
import { build } from 'esbuild'

// Run the actual SQLite and route handlers with a temporary database and no hardware.
const workspace = await mkdtemp(path.join(tmpdir(), 'pos-operations-'))
const bundle = await build({
  stdin: {
    contents: `
      export { initDb } from './backend/server/db.js'
      export { readPosData, writePosData } from './backend/server/posData.js'
      export { reconcileKitchenDeliveries, registerKitchenRoutes, saveKitchenTableOrders } from './backend/server/kitchen.js'
      export { closeAndArchiveZReport, registerZReportRoutes } from './backend/server/zReports.js'
    `,
    resolveDir: process.cwd(),
  },
  bundle: true, write: false, platform: 'node', format: 'cjs', packages: 'external',
  define: { 'import.meta.url': JSON.stringify(pathToFileURL(path.join(workspace, 'db.js')).href) },
})
const module = { exports: {} }
const sandbox = { module, require: createRequire(import.meta.url), console, process, Buffer, Response, URLSearchParams, AbortSignal, setTimeout, clearTimeout }
vm.runInNewContext(bundle.outputFiles[0].text, sandbox)
const parseBody = vm.runInNewContext('JSON.parse', sandbox)
const { initDb, readPosData, writePosData, reconcileKitchenDeliveries, registerKitchenRoutes,
  saveKitchenTableOrders, closeAndArchiveZReport, registerZReportRoutes } = module.exports
await initDb()

const routes = new Map()
const app = Object.fromEntries(['get', 'post', 'put', 'patch'].map(method => [
  method, (pathname, handler) => routes.set(`${method.toUpperCase()} ${pathname}`, handler),
]))
registerKitchenRoutes(app)
registerZReportRoutes(app)

const response = (body, status = 200) => Response.json(body, { status })
async function request(route, { body, query = {}, params = {}, staff } = {}) {
  let status = 200
  let content
  const req = { body: body === undefined ? body : parseBody(JSON.stringify(body)), query, params,
    get: name => name === 'X-POS-Staff-Id' ? staff?.id : staff?.pin }
  const res = {
    status(code) { status = code; return this },
    set() { return this },
    json(data) { content = data; return this },
  }
  await routes.get(route)(req, res)
  return { status, content }
}

const admin = { id: 1, pin: '0101', role: 'admin', name: 'Test admin' }
const waiter = { id: 2, pin: '0202', role: 'waiter', name: 'Test waiter' }
const cashier = { id: 3, pin: '0303', role: 'cashier', name: 'Test cashier' }
const kitchen = { id: 4, pin: '0404', role: 'kitchen', name: 'Test kitchen' }
const otherWaiter = { id: 5, pin: '0505', role: 'waiter', name: 'Another waiter' }
writePosData('pos_v2_staff', [admin, waiter, cashier, kitchen, otherWaiter])
writePosData('pos_v2_tables', [
  { id: 11, name: 'Table 11', zone: 'Hall', status: 'free' },
  { id: 12, name: 'Table 12', zone: 'Terrace', status: 'free' },
])
const dish = { id: 1, menuItemId: 11, name: 'Soup', quantity: 2, comment: 'No onions' }
const order = { items: [dish], waiterId: waiter.id, waiterName: waiter.name, comment: 'Serve together', tags: [], modifiers: ['Extra bread'] }
const send = { tableId: 11, order, items: [dish], printed: [], sequence: 0, sender: { id: 99, name: 'Ignored', role: 'cashier' } }
assert.equal((await request('POST /api/kitchen/sign-in', { body: { pin: kitchen.pin } })).content.staff.role, 'kitchen')
assert.equal((await request('POST /api/kitchen/sign-in', { body: { pin: waiter.pin } })).status, 401)
assert.equal((await request('POST /api/kitchen/tickets', { staff: waiter, body: send })).content.error, 'mode-changed')
assert.equal((await request('PUT /api/kitchen/mode', { staff: cashier, body: { enabled: true } })).status, 403)
assert.equal((await request('PUT /api/kitchen/mode', { staff: admin, body: { enabled: true } })).status, 200)
assert.equal((await request('POST /api/kitchen/tickets', { staff: kitchen, body: send })).status, 403)

const placed = await request('POST /api/kitchen/tickets', { staff: waiter, body: send })
assert.equal(placed.status, 200)
const { id, orderId } = placed.content.ticket
assert.equal(placed.content.ticket.items[0].comment, 'No onions')
assert.equal(placed.content.ticket.comment, 'Serve together')
assert.equal(placed.content.ticket.sender.name, waiter.name)
assert.equal(placed.content.ticket.sender.role, 'waiter')
assert.equal(readPosData('pos_v2_tables', [])[0].status, 'ordered')
assert.equal((await request('POST /api/kitchen/tickets', { staff: waiter, body: send })).status, 409)
const feed = staff => request('GET /api/kitchen/tickets', { staff, query: { orderId } })
const setStatus = (staff, status) => request('PATCH /api/kitchen/tickets/:id', { staff, params: { id }, body: { status } })
assert.equal((await feed(waiter)).content.tickets.length, 1)
assert.equal((await feed(otherWaiter)).status, 404)
assert.equal((await setStatus(cashier, 'preparing')).status, 403)
assert.equal((await setStatus(kitchen, 'ready')).status, 409)
assert.equal((await setStatus(kitchen, 'preparing')).status, 200)
assert.equal((await feed(cashier)).content.tickets[0].status, 'preparing')
assert.equal((await setStatus(kitchen, 'preparing')).status, 200)

const previousOrder = readPosData('pos_v2_tableOrders', {})[11]
const add = { ...send, previousOrder, sequence: 1, items: [{ ...dish, quantity: 1 }] }
assert.equal((await request('POST /api/kitchen/tickets', { staff: waiter, body: add })).status, 200)
assert.equal((await request('POST /api/kitchen/tickets', { staff: waiter, body: add })).status, 409)
assert.deepEqual(Array.from((await feed(waiter)).content.tickets, ticket => ticket.items[0].quantity), [2, 1])

writePosData('pos_v2_tableOrders', { 12: previousOrder })
assert.equal((await feed(cashier)).content.tickets[0].tableName, 'Table 12')
writePosData('pos_v2_tableOrders', {})
await request('PUT /api/kitchen/mode', { staff: admin, body: { enabled: false } })
assert.equal((await setStatus(kitchen, 'ready')).status, 200)
assert.equal((await request('GET /api/kitchen/tickets', { staff: kitchen })).content.tickets.length, 2)
console.log('PASS kitchen roles, comments, immutable quantities, retries, additional dishes, table moves, and status after payment/mode changes')

const endShift = 'POST /api/kitchen/end-cashier-shift'
const kitchenQueue = () => request('GET /api/kitchen/tickets', { staff: kitchen })
const shift = { id: 'test-shift-1', receiptShiftNumber: '001', staffRole: 'waiter', openTime: '26.11.2026 09:00',
  closeTime: '26.11.2026 21:00', sales: 42000, served: 1 }
const receiptHistory = [{ id: 'paid-order', status: 'paid', total: 42000 }]
writePosData('pos_v2_history', receiptHistory)
assert.equal((await request(endShift, { staff: waiter, body: shift })).status, 403)
assert.equal((await request(endShift, { staff: cashier, body: shift })).content.error, 'open-orders')
assert.equal((await kitchenQueue()).content.tickets.length, 2)
writePosData('pos_v2_tables', readPosData('pos_v2_tables', []).map(table => ({ ...table, status: 'free' })))
const finished = await request(endShift, { staff: cashier, body: shift })
assert.equal(finished.status, 200)
const storedShift = JSON.parse(finished.content.update.value)[0]
assert.equal(storedShift.cashierName, cashier.name)
assert.equal(storedShift.staffRole, 'cashier')
assert.equal((await kitchenQueue()).content.tickets.length, 0)
assert.equal((await setStatus(kitchen, 'ready')).status, 404)
assert.equal(readPosData('pos_v2_history', [])[0].id, receiptHistory[0].id)

await request('PUT /api/kitchen/mode', { staff: admin, body: { enabled: true } })
const cashierOrder = { items: [dish], cashierId: cashier.id, comment: '', tags: [], modifiers: [] }
const nextShiftTicket = await request('POST /api/kitchen/tickets', { staff: cashier, body: { ...send, order: cashierOrder } })
assert.equal(nextShiftTicket.status, 200)
assert.equal(nextShiftTicket.content.ticket.sender.name, cashier.name)
assert.equal(nextShiftTicket.content.ticket.sender.role, 'cashier')
assert.equal((await request(endShift, { staff: cashier, body: shift })).status, 200)
assert.equal((await kitchenQueue()).content.tickets.length, 1, 'A delayed retry leaves the next shift queue intact')
assert.equal(readPosData('pos_v2_shift_log', []).length, 1)
console.log('PASS kitchen sender attribution, shift-end archive, active-order checks, saved receipts, and retried shift closure')

const dessert = { id: 2, menuItemId: 22, name: 'Dessert', quantity: 1 }
const draftDrink = { id: 3, menuItemId: 33, name: 'Draft drink', quantity: 0.3 }
const barDrink = { id: 4, menuItemId: 44, name: 'Bar drink', quantity: 1 }
const servingOrder = {
  ...order,
  items: [{ ...dish, quantity: 3 }, dessert, draftDrink, barDrink].map(item => ({
    id: item.id, quantity: item.quantity, menuItem: { id: item.menuItemId, name: item.name },
  })),
  deliveredQuantities: { 1: 1 },
}
const printed = [{ menuItemId: dish.menuItemId, quantity: 1 }, { menuItemId: barDrink.menuItemId, quantity: 1, printerId: 'bar' }]
const ordersByTable = () => readPosData('pos_v2_tableOrders', {})
writePosData('pos_v2_tableOrders', { ...ordersByTable(), 12: servingOrder })
writePosData('pos_v2_kitchen_sent', { 12: printed })
const sendBatch = async (sequence, items) => {
  const previousOrder = ordersByTable()[12]
  const result = await request('POST /api/kitchen/tickets', { staff: waiter, body: {
    tableId: 12, previousOrder, order: previousOrder, sequence, items, printed,
  } })
  assert.equal(result.status, 200)
  return result.content.ticket
}
const firstBatch = await sendBatch(0, [{ ...dish, quantity: 1 }])
const secondBatch = await sendBatch(1, [{ ...dish, id: -dish.id, menuItemId: -dish.menuItemId, quantity: 1 }, dessert])
const ready = async ticket => {
  for (const status of ['preparing', 'ready']) {
    assert.equal((await request('PATCH /api/kitchen/tickets/:id', {
      staff: kitchen, params: { id: ticket.id }, body: { status },
    })).status, 200)
  }
}
const readyForOrder = async () => (await kitchenQueue()).content.tickets
  .filter(ticket => ticket.orderId === firstBatch.orderId && ticket.status === 'ready')
const confirm = (deliveredQuantities, kitchenDeliveredQuantities) => {
  const orders = ordersByTable()
  saveKitchenTableOrders({ ...orders, 12: { ...orders[12], deliveredQuantities, kitchenDeliveredQuantities } })
}

await ready(firstBatch)
confirm({ 1: 2 }, { 1: 1 })
assert.equal((await readyForOrder()).length, 1, 'A ready batch remains while another batch is still cooking')
await ready(secondBatch)
confirm({ 1: 2, 2: 1 }, { 1: 1, 2: 1 })
assert.equal((await readyForOrder()).length, 2, 'A printed portion cannot count as an unconfirmed screen portion')
confirm({ 1: 3, 2: 1 }, { 1: 2, 2: 1 })
assert.equal((await readyForOrder()).length, 0, 'Only confirmed screen quantities are required to clear the order')
assert.equal((await kitchenQueue()).content.tickets.length, 1, 'Delivery leaves other tables visible')
const servingFeed = () => request('GET /api/kitchen/tickets', { staff: waiter, query: { orderId: firstBatch.orderId } })
assert.deepEqual(Array.from((await servingFeed()).content.tickets, ticket => ticket.status), ['ready', 'ready'])

const edited = ordersByTable()
edited[12].items[0].quantity = 4
saveKitchenTableOrders(edited)
const extraBatch = await sendBatch(2, [
  { ...dish, quantity: 1 }, { ...draftDrink, quantity: 0.1 }, { ...draftDrink, id: -draftDrink.id, quantity: 0.2 },
])
await ready(extraBatch)
confirm({ 1: 3, 2: 1, 3: 0.3 }, { 1: 2, 2: 1, 3: 0.3 })
assert.deepEqual(Array.from(await readyForOrder(), ticket => ticket.id), [extraBatch.id])
const orders = ordersByTable()
writePosData('pos_v2_tableOrders', { ...orders, 12: {
  ...orders[12], deliveredQuantities: { 1: 4, 2: 1, 3: 0.3 }, kitchenDeliveredQuantities: undefined,
} })
reconcileKitchenDeliveries()
assert.equal((await readyForOrder()).length, 0, 'Already delivered orders from older clients are reconciled')
const paidOrders = ordersByTable()
delete paidOrders[12]
saveKitchenTableOrders(paidOrders)
assert.equal((await readyForOrder()).length, 0, 'Clearing the paid table does not bring back its tickets')
assert.equal(readPosData('pos_v2_history', [])[0].id, receiptHistory[0].id)
console.log('PASS kitchen delivery is cumulative per order, leaves other tables visible, and keeps scoped order data')

const zPath = 'GET /api/z-reports'
const factoryId = 'TEST-FISCAL-MODULE'
const closedAt = '2026-11-26 11:05:05'
const correctReport = {
  OpenTime: '2026-11-26 08:00:00', CloseTime: closedAt, TerminalID: 'TEST-POS',
  FirstReceiptSeq: 15, LastReceiptSeq: 18, TotalSaleCount: 3, TotalRefundCount: 1,
  TotalCash: { Sale: 12000000, Refund: 230000 }, TotalCard: { sale: 3400000, refund: 0 },
  TotalVAT: { Sale: 1500000, Refund: 21000 },
}
const previousShift = { ...correctReport, OpenTime: '2026-11-25 08:00:00', CloseTime: '2026-11-25 20:00:00' }
let closed = false
let available = false
sandbox.fetch = async (_url, { body }) => {
  if (!closed) return response({ data: { ...correctReport, CloseTime: '0001-01-01 00:00:00' } })
  if (available && body.get('Index') === '1') return response({ data: correctReport })
  return response({ data: previousShift })
}
assert.equal((await request(zPath, { staff: waiter })).status, 403)
assert.equal((await closeAndArchiveZReport(factoryId, closedAt, async () => response({}, 500))).status, 500)
assert.equal((await closeAndArchiveZReport(factoryId, closedAt, async () => response({ Success: false }))).status, 502)
assert.equal((await request(zPath, { staff: cashier })).content.reports.length, 0)

await closeAndArchiveZReport(factoryId, closedAt, async () => { closed = true; return response('OK') })
const pending = (await request(zPath, { staff: cashier })).content.reports[0]
assert.ok(pending && !pending.data, 'An older report is not substituted for the new shift')
available = true
const archived = (await request(zPath, { staff: cashier })).content.reports[0]
assert.equal(archived.data.terminalId, 'TEST-POS')
assert.equal(archived.data.salesCount, 3)
assert.equal(archived.data.refundsCount, 1)
assert.equal(archived.data.cashRefunds, 230000)
assert.equal(archived.data.cardSales, 3400000)
await initDb()
sandbox.fetch = async () => { throw new Error('Fiscal module disconnected') }
const afterRestart = (await request(zPath, { staff: cashier })).content.reports[0]
assert.equal(afterRestart.id, archived.id)
assert.equal(afterRestart.data.closedAt, archived.data.closedAt)
const queueAfterRestart = (await kitchenQueue()).content.tickets
assert.equal(queueAfterRestart.length, 1)
assert.equal(queueAfterRestart[0].id, nextShiftTicket.content.ticket.id)
console.log('PASS Z report archives only successful closures, recovers delayed data for the right shift, and remains readable after restart without the fiscal module')
