import pool from './db.js';

export function readPosData(key, fallback) {
  const result = pool.query('SELECT value FROM data_store WHERE key = $1', [key]);
  return result.rows.length ? JSON.parse(result.rows[0].value) : fallback;
}

export function writePosData(key, data) {
  const value = JSON.stringify(data);
  pool.query(
    `INSERT INTO data_store (key, value, updated_at) VALUES ($1, $2, datetime('now'))
     ON CONFLICT(key) DO UPDATE SET value = EXCLUDED.value, updated_at = datetime('now')`,
    [key, value],
  );
  return { key, value };
}

export function findStaffByPin(pin, roles, id) {
  if (typeof pin !== 'string' || !/^\d{4}$/.test(pin)) return undefined;
  return readPosData('pos_v2_staff', []).find(person =>
    person.pin === pin && roles.includes(person.role) && (id === undefined || person.id === id));
}

export function requestStaff(req, roles) {
  return findStaffByPin(req.get('X-POS-Staff-Pin'), roles, Number(req.get('X-POS-Staff-Id')));
}
