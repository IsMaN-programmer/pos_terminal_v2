import pool from './db.js';
import { readPosData, requestStaff, writePosData } from './posData.js';
import { parseFiscalTime } from './fiscalClock.js';

export const zReportArchiveKey = 'pos_v2_z_report_archive';
const closing = new Set();
let recovery;

function fields(value) {
  return value && typeof value === 'object'
    ? Object.fromEntries(Object.entries(value).map(([key, entry]) => [key.toLowerCase(), entry]))
    : {};
}

function shiftTime(value) {
  const time = parseFiscalTime(value);
  return time === undefined ? null : new Date(time).toISOString();
}

function number(value) {
  if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function normalizeReport(payload) {
  const raw = fields(payload);
  const report = fields(raw.data ?? raw);
  const cash = fields(report.totalcash);
  const card = fields(report.totalcard);
  const vat = fields(report.totalvat);
  return {
    openedAt: shiftTime(report.opentime),
    closedAt: shiftTime(report.closetime),
    terminalId: String(report.terminalid ?? ''),
    firstReceiptSeq: number(report.firstreceiptseq),
    lastReceiptSeq: number(report.lastreceiptseq),
    salesCount: number(report.totalsalecount),
    refundsCount: number(report.totalrefundcount),
    cashSales: number(cash.sale),
    cardSales: number(card.sale),
    cashRefunds: number(cash.refund),
    cardRefunds: number(card.refund),
    vatSales: number(vat.sale),
    vatRefunds: number(vat.refund),
  };
}

async function readResponse(response) {
  return response.clone().json().catch(() => null);
}

async function getReport(factoryId, index) {
  try {
    const response = await fetch(`http://127.0.0.1:3449/FiscalDrive/ZReport/Info/${encodeURIComponent(factoryId)}`, {
      method: 'POST',
      body: new URLSearchParams({ Index: String(index) }),
      signal: AbortSignal.timeout(2000),
    });
    if (response.ok) return normalizeReport(await readResponse(response));
  } catch { /* The fiscal module can be read again after it reconnects. */ }
}

function saveReport(record, finalizedData) {
  const archive = readPosData(zReportArchiveKey, {});
  const existing = archive[record.id];
  if (existing?.data || (finalizedData && !existing)) return;
  archive[record.id] = finalizedData ? { ...existing, data: finalizedData } : record;
  writePosData(zReportArchiveKey, archive);
  pool.persist();
}

function matches(record, report) {
  if (!report?.openedAt || !report.closedAt || report.closedAt < report.openedAt ||
    (report.salesCount === null && report.refundsCount === null)) return false;
  if (record.openedAt) return record.openedAt === report.openedAt;
  return Math.abs(Date.parse(record.requestedCloseAt) - Date.parse(report.closedAt)) < 120000;
}

async function completeReports(factoryId, records, directReport) {
  function collect(report) {
    return records.filter(record => {
      if (!matches(record, report)) return true;
      saveReport(record, report);
      return false;
    });
  }
  records = collect(directReport);
  const depth = records.length + 1;
  for (let index = 0; records.length && index < depth; index += 1) {
    records = collect(await getReport(factoryId, index));
  }
}

export async function closeAndArchiveZReport(factoryId, requestedTime, close) {
  if (closing.has(factoryId)) return new Response('Fiscal shift is already closing', { status: 409 });
  closing.add(factoryId);
  try {
    const before = await getReport(factoryId, 0);
    const response = await close();
    if (!response.ok) return response;
    const payload = await readResponse(response);
    const result = fields(payload);
    if (result.ok === false || result.success === false) {
      return new Response(JSON.stringify(payload), { status: 502 });
    }

    const requestedCloseAt = shiftTime(requestedTime) || new Date().toISOString();
    const openedAt = before?.closedAt ? null : before?.openedAt ?? null;
    const record = { id: `${factoryId}:${openedAt || requestedCloseAt}`, factoryId, openedAt, requestedCloseAt };
    try {
      saveReport(record);
      await completeReports(factoryId, [record], normalizeReport(payload));
    } catch (error) {
      console.error('[Z report] Archive error:', error.message);
    }
    return response;
  } finally {
    closing.delete(factoryId);
  }
}

function recoverPendingReports() {
  if (recovery) return recovery;
  const pending = new Map();
  for (const record of Object.values(readPosData(zReportArchiveKey, {}))) {
    if (record.data || closing.has(record.factoryId)) continue;
    const records = pending.get(record.factoryId) || [];
    records.push(record);
    pending.set(record.factoryId, records);
  }
  recovery = Promise.all([...pending].map(([factoryId, records]) => completeReports(factoryId, records)))
    .finally(() => { recovery = undefined; });
  return recovery;
}

export function registerZReportRoutes(app) {
  app.get('/api/z-reports', async (req, res) => {
    if (!requestStaff(req, ['cashier'])) return res.status(403).json({ ok: false });
    try {
      await recoverPendingReports();
      const reports = Object.values(readPosData(zReportArchiveKey, {}))
        .sort((a, b) => (b.data?.closedAt || b.requestedCloseAt).localeCompare(a.data?.closedAt || a.requestedCloseAt));
      res.set('Cache-Control', 'no-store').json({ ok: true, reports });
    } catch (error) {
      console.error('[Z report] Read error:', error.message);
      res.status(500).json({ ok: false });
    }
  });
}
