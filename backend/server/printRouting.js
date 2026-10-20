/** Resolve destinations independently of the physical Windows print spooler. */
export function resolvePrintTarget(body, printers, extraPrinters = [], installed = []) {
  const requested = String(body?.printerName || '').trim();
  if (body?.logical === 'direct') return { terminal: '', printer: requested };
  if (typeof body?.logical === 'string' && body.logical.startsWith('extra:')) {
    const id = body.logical.slice('extra:'.length);
    const target = extraPrinters.find(p => p.id === id);
    if (!target?.printer) throw new Error('Дополнительный принтер не настроен или удалён');
    return { terminal: String(target.terminal || ''), printer: String(target.printer) };
  }
  const logical = printers[body?.logical === 'kitchen' ? 'kitchen' : body?.logical === 'waiter' ? 'waiter' : 'receipt'];
  if (logical?.printer && (logical.terminal || !installed.length || installed.includes(logical.printer))) {
    return { terminal: String(logical.terminal || ''), printer: String(logical.printer) };
  }
  return { terminal: '', printer: requested };
}
