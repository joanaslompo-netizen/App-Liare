const DAY_MS = 86_400_000;
const saoPauloFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit',
});

export function saoPauloCalendarDate(now = new Date()): string {
  const parts = Object.fromEntries(saoPauloFormatter.formatToParts(now).map(part => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function isAgreedDeliveryDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^(?:19\d{2}|[2-9]\d{3})-\d{2}-\d{2}$/.test(value)) return false;
  const ms = Date.parse(value);
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === value;
}

export function changeAgreedDeliveryDate(
  current: Record<string, string> | undefined, orderId: string, date: string,
): Record<string, string> | undefined {
  if (!orderId || (date !== '' && !isAgreedDeliveryDate(date))) return current;
  const oldDate = current && Object.hasOwn(current, orderId) ? current[orderId] : '';
  if (oldDate === date) return current;
  const next = { ...current, [orderId]: date };
  if (!date) delete next[orderId];
  return next;
}

export function deliveryCountdown(date: string, today: string) {
  const days = (Date.parse(date) - Date.parse(today)) / DAY_MS;
  if (days === 0) return { overdue: false, label: 'Entrega hoje' };
  const count = Math.abs(days);
  const unit = count === 1 ? 'dia' : 'dias';
  return days < 0
    ? { overdue: true, label: `${count} ${unit} em atraso` }
    : { overdue: false, label: count === 1 ? 'Falta 1 dia' : `Faltam ${count} dias` };
}
