// Datas: o banco guarda tudo em UTC (ISO 8601). Períodos por dia usam o fuso configurado.

function offsetMinutes(ts, tz) {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  });
  const p = Object.fromEntries(dtf.formatToParts(new Date(ts)).map((x) => [x.type, x.value]));
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return Math.round((asUtc - ts) / 60000);
}

// 'YYYY-MM-DD' (dia local) -> instante UTC do início do dia.
export function dayStartUtc(dateStr, tz) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || ''));
  if (!m) return null;
  const guess = Date.UTC(+m[1], +m[2] - 1, +m[3]);
  const off = offsetMinutes(guess, tz);
  let ts = guess - off * 60000;
  const off2 = offsetMinutes(ts, tz);
  if (off2 !== off) ts = guess - off2 * 60000;
  return new Date(ts).toISOString();
}

export function addDays(dateStr, n) {
  const [y, mo, d] = dateStr.split('-').map(Number);
  const t = new Date(Date.UTC(y, mo - 1, d + n));
  return t.toISOString().slice(0, 10);
}

export function localDate(ts, tz) {
  const dtf = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' });
  return dtf.format(new Date(ts));
}

export function localWeekday(dateStr) {
  const [y, mo, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, mo - 1, d)).getUTCDay();
}

// Intervalo [de, ate] em dias locais -> {from, to} em UTC (to exclusivo).
export function periodUtc(de, ate, tz) {
  const from = dayStartUtc(de, tz);
  const to = dayStartUtc(addDays(ate, 1), tz);
  if (!from || !to) return null;
  return { from, to };
}

export function monthStartLocal(ts, tz) {
  return localDate(ts, tz).slice(0, 8) + '01';
}

export function subtractMonths(dateStr, n) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1 - n, 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
}
