import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import pool from './db.js';
import { broadcastToTerminals } from './network.js';
import { findStaffByPin, readPosData, requestStaff, writePosData } from './posData.js';

export const kitchenScreenKey = 'pos_v2_kitchen_screen';
export const tableOrdersKey = 'pos_v2_tableOrders';
const tablesKey = 'pos_v2_tables';
const sentKey = 'pos_v2_kitchen_sent';
const shiftLogKey = 'pos_v2_shift_log';
const openTableStatuses = new Set(['ordered', 'occupied', 'payment_pending']);
const operators = ['waiter', 'cashier'];

function fail(res, status, error) {
  return res.status(status).json({ ok: false, error });
}

function ticketView(row, currentTable) {
  const details = JSON.parse(row.details);
  return {
    ...details,
    tableName: currentTable?.name || details.tableName,
    zone: currentTable?.zone || details.zone,
    id: row.id,
    orderId: row.order_id,
    status: row.status,
    createdAt: row.created_at,
  };
}

function draft(value) {
  return value?.items?.length ? value : null;
}

function allKitchenItemsDelivered(order, tickets, printed) {
  if (!tickets.some(ticket => !ticket.archived) || tickets.some(ticket => ticket.status !== 'ready')) return false;

  // Include earlier tickets on the same order when a later batch is sent.
  const quantities = new Map();
  for (const ticket of tickets) {
    for (const item of JSON.parse(ticket.details).items) {
      const id = Math.abs(item.id);
      const line = quantities.get(id) || { menuItemId: Math.abs(item.menuItemId), quantity: 0 };
      line.quantity += item.quantity;
      quantities.set(id, line);
    }
  }
  return quantities.size > 0 && [...quantities].every(([id, line]) => {
    const item = order.items.find(item => item.id === id && item.menuItem?.id === line.menuItemId);
    if (!item || !Number.isFinite(item.quantity) || item.quantity <= 0) return false;
    const delivered = order.deliveredQuantities[id];
    if (!Number.isFinite(delivered)) return false;
    const screenDelivered = order.kitchenDeliveredQuantities?.[id];
    if (Number.isFinite(screenDelivered)) {
      return Math.min(delivered, screenDelivered) + 1e-9 >= Math.min(item.quantity, line.quantity);
    }

    // Older orders only recorded the combined delivery total.
    const printedQuantity = printed.reduce((sum, row) => (
      Math.abs(row.menuItemId) === line.menuItemId ? sum + row.quantity : sum
    ), 0);
    return delivered + 1e-9 >= Math.min(item.quantity, line.quantity + printedQuantity);
  });
}

function archiveDeliveredKitchenTickets(orders) {
  const printed = readPosData(sentKey, {}) || {};
  let archived = false;
  for (const [tableId, order] of Object.entries(orders || {})) {
    if (!order?.kitchenOrderId || !Array.isArray(order.items) || !order.deliveredQuantities) continue;
    const tickets = pool.query('SELECT status, archived, details FROM kitchen_tickets WHERE order_id = $1', [order.kitchenOrderId]).rows;
    if (!allKitchenItemsDelivered(order, tickets, Array.isArray(printed[tableId]) ? printed[tableId] : [])) continue;
    pool.query('UPDATE kitchen_tickets SET archived = 1 WHERE order_id = $1 AND archived = 0', [order.kitchenOrderId]);
    archived = true;
  }
  return archived;
}

export function saveKitchenTableOrders(orders) {
  const { update, archived } = pool.transaction(() => ({
    update: writePosData(tableOrdersKey, orders),
    archived: archiveDeliveredKitchenTickets(orders),
  }));
  if (archived) {
    pool.persist();
    broadcastToTerminals('kitchen:updated');
  }
  return update;
}

export function reconcileKitchenDeliveries() {
  if (pool.transaction(() => archiveDeliveredKitchenTickets(readPosData(tableOrdersKey, {})))) pool.persist();
}

export function registerKitchenRoutes(app) {
  app.put('/api/kitchen/mode', (req, res) => {
    if (!requestStaff(req, ['admin'])) return fail(res, 403, 'forbidden');
    if (typeof req.body?.enabled !== 'boolean') return fail(res, 400, 'invalid');
    const update = writePosData(kitchenScreenKey, req.body.enabled);
    pool.persist();
    broadcastToTerminals('data:update', update);
    res.json({ ok: true });
  });

  app.post('/api/kitchen/sign-in', (req, res) => {
    const staff = findStaffByPin(req.body?.pin, ['kitchen']);
    if (!staff) return fail(res, 401, 'invalid-pin');
    res.json({ ok: true, staff: { id: staff.id, name: staff.name, role: staff.role } });
  });

  app.get('/api/kitchen/tickets', (req, res) => {
    const staff = requestStaff(req, ['kitchen', ...operators]);
    if (!staff) return fail(res, 403, 'forbidden');
    const orderId = typeof req.query.orderId === 'string' ? req.query.orderId : '';
    const orders = readPosData(tableOrdersKey, {});
    const tables = readPosData(tablesKey, []);
    const tableByOrder = new Map(tables
      .filter(table => orders[table.id]?.kitchenOrderId)
      .map(table => [orders[table.id].kitchenOrderId, table]));
    if (staff.role !== 'kitchen') {
      const table = tableByOrder.get(orderId);
      if (!table || (staff.role === 'waiter' && orders[table.id]?.waiterId !== staff.id)) {
        return fail(res, 404, 'order-changed');
      }
    }
    const rows = orderId
      ? pool.query('SELECT * FROM kitchen_tickets WHERE order_id = $1 ORDER BY sequence', [orderId]).rows
      : [
        ...pool.query("SELECT * FROM kitchen_tickets WHERE archived = 0 AND status != 'ready' ORDER BY created_at").rows,
        ...pool.query("SELECT * FROM kitchen_tickets WHERE archived = 0 AND status = 'ready' ORDER BY created_at DESC").rows,
      ];
    res.set('Cache-Control', 'no-store').json({ ok: true, tickets: rows.map(row => ticketView(row, tableByOrder.get(row.order_id))) });
  });

  app.post('/api/kitchen/tickets', (req, res) => {
    const staff = requestStaff(req, operators);
    if (!staff) return fail(res, 403, 'forbidden');
    if (!readPosData(kitchenScreenKey, false)) return fail(res, 409, 'mode-changed');
    const { tableId, previousOrder, printed, order, sequence, items } = req.body || {};
    if (!Number.isSafeInteger(tableId) || !Number.isSafeInteger(sequence) ||
      !Array.isArray(order?.items) || !order.items.length || !Array.isArray(printed) ||
      !Array.isArray(items) || !items.length || items.some(item => !item ||
        !Number.isSafeInteger(item.id) || !Number.isSafeInteger(item.menuItemId) ||
        !Number.isFinite(item.quantity) || item.quantity <= 0 || typeof item.name !== 'string')) {
      return fail(res, 400, 'invalid');
    }

    const orders = readPosData(tableOrdersKey, {});
    const tables = readPosData(tablesKey, []);
    const table = tables.find(entry => entry.id === tableId);
    const current = draft(orders[tableId]);
    const currentPrinted = readPosData(sentKey, {})[tableId] || [];
    if (!table || table.status === 'reserved' || !isDeepStrictEqual(current, draft(previousOrder)) ||
      !isDeepStrictEqual(currentPrinted, printed)) {
      return fail(res, 409, 'order-changed');
    }
    if ((staff.role === 'waiter' && current && current.waiterId !== staff.id) ||
      (staff.role === 'cashier' && current?.waiterId != null && current.waiterId !== staff.id)) {
      return fail(res, 403, 'forbidden');
    }
    const orderId = current?.kitchenOrderId || randomUUID();
    const version = pool.query('SELECT COUNT(*) AS count FROM kitchen_tickets WHERE order_id = $1', [orderId]).rows[0].count;
    if (version !== sequence) return fail(res, 409, 'order-changed');

    const id = randomUUID();
    const createdAt = new Date().toISOString();
    const details = {
      tableName: table.name,
      zone: table.zone,
      orderNumber: order.billOrderNum,
      sender: { id: staff.id, name: staff.name, role: staff.role },
      comment: typeof order.comment === 'string' ? order.comment : '',
      tags: Array.isArray(order.tags) ? order.tags : [],
      modifiers: Array.isArray(order.modifiers) ? order.modifiers : [],
      items: items.map(({ id, menuItemId, printerId, name, quantity, comment, sub }) =>
        ({ id, menuItemId, printerId, name, quantity, comment, sub })),
    };
    orders[tableId] = { ...order, kitchenOrderId: orderId };
    const updates = pool.transaction(() => {
      pool.query('INSERT INTO kitchen_tickets (id, order_id, sequence, created_at, details) VALUES ($1, $2, $3, $4, $5)',
        [id, orderId, sequence + 1, createdAt, JSON.stringify(details)]);
      const changed = [writePosData(tableOrdersKey, orders)];
      if (table.status !== 'ordered') {
        table.status = 'ordered';
        changed.push(writePosData(tablesKey, tables));
      }
      return changed;
    });
    pool.persist();
    updates.forEach(update => broadcastToTerminals('data:update', update));
    res.json({ ok: true, updates, ticket: { ...details, id, orderId, status: 'sent', createdAt } });
  });

  app.patch('/api/kitchen/tickets/:id', (req, res) => {
    if (!requestStaff(req, ['kitchen'])) return fail(res, 403, 'forbidden');
    const status = req.body?.status;
    const row = pool.query('SELECT status FROM kitchen_tickets WHERE id = $1 AND archived = 0', [req.params.id]).rows[0];
    if (!row) return fail(res, 404, 'order-changed');
    if (status !== 'preparing' && status !== 'ready') return fail(res, 400, 'invalid');
    if (row.status === status) return res.json({ ok: true });
    if (row.status !== (status === 'preparing' ? 'sent' : 'preparing')) return fail(res, 409, 'order-changed');
    pool.query('UPDATE kitchen_tickets SET status = $1 WHERE id = $2', [status, req.params.id]);
    pool.persist();
    res.json({ ok: true });
  });

  app.post('/api/kitchen/end-cashier-shift', (req, res) => {
    const staff = requestStaff(req, ['cashier']);
    if (!staff) return fail(res, 403, 'forbidden');
    const { id, receiptShiftNumber, openTime, closeTime, sales, served } = req.body || {};
    if (typeof id !== 'string' || !id || typeof receiptShiftNumber !== 'string' || !receiptShiftNumber
      || typeof openTime !== 'string' || !openTime || typeof closeTime !== 'string' || !closeTime
      || !Number.isFinite(sales) || !Number.isSafeInteger(served)) return fail(res, 400, 'invalid');

    const shiftLog = readPosData(shiftLogKey, []);
    // The same request can be retried if the register missed the response.
    const shiftKey = [id, staff.id, openTime];
    if (pool.query('SELECT shift_id FROM kitchen_shift_closures WHERE shift_id = $1 AND staff_id = $2 AND opened_at = $3', shiftKey).rows.length) {
      return res.json({ ok: true, update: { key: shiftLogKey, value: JSON.stringify(shiftLog) } });
    }
    if (readPosData(tablesKey, []).some(table => openTableStatuses.has(table.status))
      || Object.values(readPosData(tableOrdersKey, {})).some(order => order?.kitchenOrderId && order.items?.length)) {
      return fail(res, 409, 'open-orders');
    }
    const entry = {
      id, receiptShiftNumber, openTime, closeTime, sales, served,
      number: shiftLog.reduce((latest, shift) => Math.max(latest, Number(shift.number) || 0), 0) + 1,
      userId: staff.id, cashierName: staff.name, staffRole: staff.role, cabinetStatus: 'pending',
    };
    const update = pool.transaction(() => {
      pool.query('UPDATE kitchen_tickets SET archived = 1 WHERE archived = 0');
      pool.query('INSERT INTO kitchen_shift_closures (shift_id, staff_id, opened_at) VALUES ($1, $2, $3)', shiftKey);
      return writePosData(shiftLogKey, [...shiftLog, entry]);
    });
    pool.persist();
    broadcastToTerminals('data:update', update);
    res.json({ ok: true, update });
  });
}
