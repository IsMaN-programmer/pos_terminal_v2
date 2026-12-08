const fiscalClock = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Tashkent', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});

export function formatFiscalTime(date = new Date()) {
  return fiscalClock.format(date);
}

export function parseFiscalTime(value) {
  if (typeof value !== 'string') return undefined;
  const time = value.trim().replace(' ', 'T');
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(time) || Number(time.slice(0, 4)) < 2000) return undefined;
  const zoned = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(time) ? time : `${time}+05:00`;
  const milliseconds = Date.parse(zoned);
  return Number.isFinite(milliseconds) ? milliseconds : undefined;
}

export function nextFiscalTime(now, ...references) {
  const last = Math.max(0, ...references.map(value => parseFiscalTime(value) ?? 0));
  return formatFiscalTime(new Date(Math.max(Math.floor(now / 1000) * 1000, last) + 1000));
}
