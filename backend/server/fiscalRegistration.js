import { createHash, randomUUID } from 'node:crypto';
import { nextFiscalTime, parseFiscalTime } from './fiscalClock.js';

const operations = new Map();

export function withFiscalModule(factoryId, operation) {
  const previous = operations.get(factoryId) || Promise.resolve();
  const current = previous.catch(() => {}).then(operation);
  operations.set(factoryId, current);
  return current.finally(() => {
    if (operations.get(factoryId) === current) operations.delete(factoryId);
  });
}

export class FiscalRegistrationError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

function fields(value) {
  const data = value?.data ?? value?.Data ?? value;
  return data && typeof data === 'object'
    ? Object.fromEntries(Object.entries(data).map(([key, entry]) => [key.toLowerCase(), entry]))
    : {};
}

function errorReason(payload) {
  const data = fields(payload);
  return String(payload?.Reason ?? payload?.reason ?? data.reason ?? data.message ?? data.error
    ?? (typeof payload === 'string' ? payload : ''));
}

function sequenceUnchanged(before, after) {
  if (before == null || after == null || before === '' || after === '') return false;
  const sequence = Number(before);
  return Number.isSafeInteger(sequence) && sequence >= 0 && sequence === Number(after);
}

async function post(fetchDrive, url, body, timeout = 8000) {
  const request = { method: 'POST', body, signal: AbortSignal.timeout(timeout) };
  if (typeof body === 'string') request.headers = { 'Content-Type': 'application/json' };
  let response;
  let raw;
  try {
    response = await fetchDrive(url, request);
    raw = await response.text();
  }
  catch { throw new FiscalRegistrationError('FISCAL_CONNECTION', 'FiscalDriveService connection failed'); }
  let payload;
  try { payload = JSON.parse(raw); } catch { payload = raw; }
  const reason = errorReason(payload);
  if (!response.ok || payload === false || payload?.ok === false
    || payload?.success === false || payload?.Success === false || fields(payload).success === false) {
    const code = /DATETIME_SYNC_WITH_SERVER|\b(?:0x)?9091\b/i.test(reason) ? 'FISCAL_TIME_SYNC_REQUIRED'
      : /DATETIME_IS_IN_THE_FUTURE/i.test(reason) ? 'FISCAL_TIME_FUTURE'
      : /DATETIME_IS_IN_THE_PAST/i.test(reason) ? 'FISCAL_TIME_PAST'
      : /SCARD_E_|SCARD_W_|transmission failed|no card found/i.test(reason) ? 'FISCAL_CONNECTION'
      : 'FISCAL_REJECTED';
    throw new FiscalRegistrationError(code, reason || `FiscalDriveService HTTP ${response.status}`);
  }
  return payload;
}

export async function registerFiscalReceipt(factoryId, receipt, attempts, fetchDrive = fetch) {
  const id = String(receipt._receiptId || randomUUID());
  const fiscal = Object.fromEntries(Object.entries(receipt).filter(([key]) => !key.startsWith('_')));
  if (!fiscal.PaymentType) {
    fiscal.PaymentType = Number(fiscal.ReceivedCash) > 0 && Number(fiscal.ReceivedCard) > 0 ? 4 : Number(fiscal.ReceivedCash) > 0 ? 1 : 2;
  }
  const signature = createHash('sha256').update(JSON.stringify({
    Items: fiscal.Items, ReceivedCash: fiscal.ReceivedCash, ReceivedCard: fiscal.ReceivedCard,
    PaymentType: fiscal.PaymentType, Type: fiscal.Type, Operation: fiscal.Operation, TIN: fiscal.ExtraInfo?.TIN,
  })).digest('hex');
  const url = (operation) => `http://127.0.0.1:3449/FiscalDrive/${operation}/${encodeURIComponent(factoryId)}`;
  const getMemory = async () => fields(await post(fetchDrive, url('FiscalMemory/Info'), '{}'));
  const register = (txId) => post(fetchDrive, url('Receipt/RegisterTXID'), new URLSearchParams({ TXID: String(txId) }));

  async function registerWithConnectionRetry(txId) {
    try { return await register(txId); }
    catch (error) {
      if (error.code !== 'FISCAL_CONNECTION') throw error;
      return register(txId);
    }
  }

  async function syncClockWithOfd() {
    try {
      await post(fetchDrive, url('State/Sync'), new URLSearchParams(), 20000);
      const memory = await getMemory();
      if (parseFiscalTime(memory.lastoperationtime) === undefined) {
        throw new Error('Fiscal memory did not return synchronized time');
      }
      return memory;
    } catch (error) {
      throw new FiscalRegistrationError('FISCAL_TIME_SYNC_FAILED', `OFD clock synchronization failed: ${error.message}`);
    }
  }

  let attempt = attempts.get(id);
  if (attempt && attempt.signature !== signature) throw new FiscalRegistrationError('FISCAL_RECEIPT_CHANGED', 'The receipt already sent to the fiscal module has different payment details');
  if (attempt?.result) return attempt.result;

  async function buildAttempt({ previousTime, synchronizedMemory } = {}) {
    const shift = fields(await post(fetchDrive, url('ZReport/Info'), new URLSearchParams({ Index: '0' })));
    const openTime = shift.opentime || shift.lastopentime;
    if (!parseFiscalTime(openTime) || parseFiscalTime(shift.closetime)) {
      throw new FiscalRegistrationError('FISCAL_SHIFT_CLOSED', 'No fiscal shift is open');
    }
    const memory = synchronizedMemory ?? await getMemory();
    const now = synchronizedMemory ? parseFiscalTime(memory.lastoperationtime) : Date.now();
    fiscal.Time = nextFiscalTime(now, memory.lastoperationtime, openTime, previousTime);
    const payload = await post(fetchDrive, url('Receipt/GetTXID'), JSON.stringify(fiscal));
    const txId = Number(fields(payload).txid ?? payload?.data ?? payload);
    if (!Number.isSafeInteger(txId) || txId <= 0) throw new FiscalRegistrationError('FISCAL_REJECTED', 'FiscalDriveService did not return TXID');
    const next = { signature, txId, time: fiscal.Time, locId: randomUUID(), receiptSeqBefore: memory.receiptseq };
    attempts.save(id, next);
    return next;
  }

  const recovering = !!attempt;
  attempt ||= await buildAttempt();
  let registration;
  let synchronized = false;
  let rebuilt = false;
  for (;;) {
    try {
      registration = await registerWithConnectionRetry(attempt.txId);
      break;
    } catch (error) {
      if (error.code === 'FISCAL_TIME_SYNC_REQUIRED' && !synchronized) {
        const memory = await syncClockWithOfd();
        synchronized = true;
        // Keep the original TXID if the module might already have registered it.
        if (sequenceUnchanged(attempt.receiptSeqBefore, memory.receiptseq)) {
          attempts.remove(id);
          attempt = await buildAttempt({ synchronizedMemory: memory });
          rebuilt = true;
        }
        continue;
      }
      if (recovering || (error.code !== 'FISCAL_TIME_PAST' && error.code !== 'FISCAL_TIME_FUTURE')) throw error;
      // A known rejection is safe to rebuild only if the module has issued no receipt.
      const before = attempt.receiptSeqBefore;
      const after = (await getMemory()).receiptseq;
      if (!sequenceUnchanged(before, after)) throw error;
      attempts.remove(id);
      if (rebuilt || error.code === 'FISCAL_TIME_FUTURE') throw error;
      attempt = await buildAttempt({ previousTime: attempt.time });
      rebuilt = true;
    }
  }

  const data = fields(registration);
  const terminalId = String(data.terminalid ?? '');
  const receiptSeq = Number(data.receiptseq) || 0;
  const fiscalSign = String(data.fiscalsign ?? '');
  const dateTime = String(data.datetime || attempt.time);
  if (!receiptSeq && !fiscalSign) throw new FiscalRegistrationError('FISCAL_UNCONFIRMED', 'FiscalDriveService did not confirm the receipt');
  const qrCodeUrl = String(data.qrcodeurl || (terminalId && receiptSeq && fiscalSign
    ? `https://ofd.soliq.uz/check?${new URLSearchParams({ t: terminalId, r: String(receiptSeq), c: dateTime.replace(/[^0-9]/g, '').slice(0, 14), s: fiscalSign })}`
    : ''));
  const result = {
    fiscalSign, qrCodeUrl, receiptNumber: receiptSeq, receiptSeq,
    receiptId: id, locId: attempt.locId, txId: attempt.txId, terminalId, dateTime,
  };
  attempts.save(id, { ...attempt, result });
  return result;
}
