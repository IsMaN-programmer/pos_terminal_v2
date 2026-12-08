import assert from 'node:assert/strict'
import { formatFiscalTime, nextFiscalTime, parseFiscalTime } from '../backend/server/fiscalClock.js'
import { registerFiscalReceipt, withFiscalModule } from '../backend/server/fiscalRegistration.js'

assert.equal(formatFiscalTime(new Date('2026-11-26T18:59:58Z')), '2026-11-26 23:59:58')
assert.equal(nextFiscalTime(Date.parse('2026-11-26T18:59:58Z'), '2026-11-27 00:00:01'), '2026-11-27 00:00:02')
assert.equal(parseFiscalTime('0001-01-01 00:00:00'), undefined)

const memory = new Map()
const attempts = { get: id => memory.get(id), save: (id, attempt) => memory.set(id, attempt), remove: id => memory.delete(id) }
const encoded = new Map()
const registered = []
const requests = []
const receipt = { _receiptId: 'test-1', Time: '2099-01-01 10:00:00', ReceivedCash: 50000, ReceivedCard: 25000, Type: 0, Operation: 0, Items: [{ Name: 'Test dish', Price: 75000 }] }
const openTime = formatFiscalTime(new Date(Date.now() - 60000))
let lastOperation = formatFiscalTime(new Date(Date.now() + 5000))
let seq = 4
let timeRejected = false
let failConnection = false
let closed = false
const send = async (url, { body }) => {
  const method = new URL(url).pathname.split('/').slice(2, -1).join('/')
  requests.push(method)
  if (method === 'ZReport/Info') return Response.json({ data: { OpenTime: openTime, CloseTime: closed ? lastOperation : '0001-01-01 00:00:00' } })
  if (method === 'FiscalMemory/Info') return Response.json({ Data: { lastOperationTime: lastOperation, ReceiptSeq: seq } })
  if (method === 'Receipt/GetTXID') {
    const payload = JSON.parse(body)
    assert.equal(payload._receiptId, undefined)
    assert.equal(payload.PaymentType, 4)
    assert.equal(payload.Time, nextFiscalTime(Date.now(), lastOperation, openTime))
    const txId = encoded.size + 1
    encoded.set(txId, payload)
    return Response.json({ TXID: txId })
  }
  const txId = Number(body.get('TXID'))
  registered.push(txId)
  if (failConnection) return Response.json({ Reason: 'transmission failed: SCARD_E_NOT_TRANSACTED' }, { status: 500 })
  if (!timeRejected) {
    timeRejected = true
    lastOperation = formatFiscalTime(new Date(parseFiscalTime(lastOperation) + 30000))
    return Response.json({ Reason: 'DATETIME_IS_IN_THE_PAST' }, { status: 500 })
  }
  seq++
  return Response.json({ data: { TerminalID: 'TEST', ReceiptSeq: seq, FiscalSign: '10001', DateTime: encoded.get(txId).Time } })
}
const first = await registerFiscalReceipt('TEST-FM', receipt, attempts, send)
assert.deepEqual(registered, [1, 2], 'A confirmed date rejection rebuilds the stale payload once')
assert.equal(first.txId, 2)
assert.equal(first.receiptSeq, 5)
assert.ok(first.qrCodeUrl.includes('s=10001'))
assert.ok(!requests.includes('ZReport/Open'))
assert.deepEqual(await registerFiscalReceipt('TEST-FM', receipt, attempts, send), first)
assert.deepEqual(registered, [1, 2], 'Replaying the same paid transaction returns the original result')
await assert.rejects(registerFiscalReceipt('TEST-FM', { ...receipt, ReceivedCash: 1 }, attempts, send), { code: 'FISCAL_RECEIPT_CHANGED' })

const second = { ...receipt, _receiptId: 'test-2' }
failConnection = true
await assert.rejects(registerFiscalReceipt('TEST-FM', second, attempts, send), { code: 'FISCAL_CONNECTION' })
assert.deepEqual(registered.slice(-2), [3, 3], 'A transport failure retries the same TXID')
failConnection = false
assert.equal((await registerFiscalReceipt('TEST-FM', second, attempts, send)).txId, 3)
assert.equal(encoded.size, 3, 'Recovered requests do not encode the receipt again')

closed = true
await assert.rejects(registerFiscalReceipt('TEST-FM', { ...receipt, _receiptId: 'test-3' }, attempts, send), { code: 'FISCAL_SHIFT_CLOSED' })

let finish
const pending = new Promise(resolve => { finish = resolve })
const tasks = []
const sale = withFiscalModule('TEST-FM', async () => { tasks.push('sale'); await pending })
const close = withFiscalModule('TEST-FM', () => tasks.push('close'))
await new Promise(resolve => setImmediate(resolve))
assert.deepEqual(tasks, ['sale'])
finish()
await Promise.all([sale, close])
assert.deepEqual(tasks, ['sale', 'close'])
console.log('PASS fiscal time across midnight, recovery after a past timestamp, one TXID after connection loss, and serialized shift closure')

function ofdClockFixture({ syncFails = false, sequenceAdvances = false, failsAfterSync = false } = {}) {
  const stored = new Map()
  const ledger = { get: id => stored.get(id), save: (id, attempt) => stored.set(id, attempt), remove: id => stored.delete(id) }
  const registerCalls = []
  const times = []
  const calls = []
  let synced = false
  let syncUnavailable = syncFails
  const beforeTime = '2026-11-23 09:00:00'
  const syncedTime = '2026-11-26 17:22:55'
  const moduleError = () => Response.json({
    Reason: '9091 - DATETIME_SYNC_WITH_SERVER',
    Type: '*applet0400.SWError',
    CallLog: [{ Message: 'failed to register receipt' }],
  }, { status: 500 })

  const fetchDrive = async (url, { body }) => {
    const method = new URL(url).pathname.split('/').slice(2, -1).join('/')
    calls.push(method)
    switch (method) {
      case 'ZReport/Info':
        return Response.json({ OpenTime: '2026-11-23 08:00:00', CloseTime: '0001-01-01 00:00:00' })
      case 'FiscalMemory/Info':
        return Response.json({ LastOperationTime: synced ? syncedTime : beforeTime, ReceiptSeq: synced && sequenceAdvances ? 8 : 7 })
      case 'State/Sync':
        if (syncUnavailable) return Response.json({ Reason: 'OFD connection unavailable' }, { status: 503 })
        synced = true
        return new Response('OK')
      case 'Receipt/GetTXID':
        times.push(JSON.parse(body).Time)
        return Response.json({ TXID: times.length })
      case 'Receipt/RegisterTXID': {
        const txId = Number(body.get('TXID'))
        registerCalls.push(txId)
        if (!synced || failsAfterSync) return moduleError()
        return Response.json({ TerminalID: 'TEST', ReceiptSeq: 8, FiscalSign: 'CLOCK-TEST', DateTime: times[txId - 1] })
      }
      default:
        throw new Error('Unexpected endpoint: ' + method)
    }
  }
  return { stored, ledger, fetchDrive, registerCalls, times, calls, restoreOfd: () => { syncUnavailable = false } }
}

const clock = ofdClockFixture()
const clockReceipt = { ...receipt, _receiptId: 'clock-receipt' }
const syncedSale = await registerFiscalReceipt('TEST-FM', clockReceipt, clock.ledger, clock.fetchDrive)
assert.deepEqual(clock.calls, [
  'ZReport/Info', 'FiscalMemory/Info', 'Receipt/GetTXID', 'Receipt/RegisterTXID',
  'State/Sync', 'FiscalMemory/Info', 'ZReport/Info', 'Receipt/GetTXID', 'Receipt/RegisterTXID',
])
assert.deepEqual(clock.registerCalls, [1, 2])
assert.equal(clock.times[1], '2026-11-26 17:22:56', 'The retry uses OFD time, not the workstation clock')
assert.equal(syncedSale.receiptSeq, 8)
assert.equal((await registerFiscalReceipt('TEST-FM', clockReceipt, clock.ledger, clock.fetchDrive)).txId, 2)
assert.deepEqual(clock.registerCalls, [1, 2], 'The confirmed receipt is reused')

const outage = ofdClockFixture({ syncFails: true })
await assert.rejects(registerFiscalReceipt('TEST-FM', clockReceipt, outage.ledger, outage.fetchDrive), { code: 'FISCAL_TIME_SYNC_FAILED' })
assert.equal(outage.stored.get(clockReceipt._receiptId)?.txId, 1, 'An OFD failure leaves the pending receipt intact')
assert.deepEqual(outage.registerCalls, [1])
outage.restoreOfd()
assert.equal((await registerFiscalReceipt('TEST-FM', clockReceipt, outage.ledger, outage.fetchDrive)).txId, 2)
assert.deepEqual(outage.registerCalls, [1, 1, 2])

const possibleSale = ofdClockFixture({ sequenceAdvances: true })
assert.equal((await registerFiscalReceipt('TEST-FM', clockReceipt, possibleSale.ledger, possibleSale.fetchDrive)).txId, 1)
assert.deepEqual(possibleSale.registerCalls, [1, 1], 'If fiscal memory advanced, recovery keeps the original TXID')

const persistentError = ofdClockFixture({ failsAfterSync: true })
await assert.rejects(registerFiscalReceipt('TEST-FM', clockReceipt, persistentError.ledger, persistentError.fetchDrive),
  { code: 'FISCAL_TIME_SYNC_REQUIRED' })
assert.equal(persistentError.calls.filter(call => call === 'State/Sync').length, 1)
assert.deepEqual(persistentError.registerCalls, [1, 2])
console.log('PASS 9091 DATETIME_SYNC_WITH_SERVER, server time after sync, OFD outage, and recovery without duplicate registration')
