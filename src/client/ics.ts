export interface CalendarAppointmentInput {
  id: string;
  shopName: string;
  serviceName: string;
  staffName?: string;
  addressLine?: string;
  date: string; // YYYY-MM-DD
  startTime: string; // HH:MM
  endTime: string; // HH:MM
  quotedTotalMxn?: number;
  notes?: string | null;
}

function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

function formatLocalIcsDateTime(dateStr: string, timeStr: string): string {
  const cleanDate = dateStr.replace(/-/g, '');
  const [hh = '00', mm = '00'] = timeStr.split(':');
  return `${cleanDate}T${hh.padStart(2, '0')}${mm.padStart(2, '0')}00`;
}

function formatUtcStamp(date: Date): string {
  const yyyy = date.getUTCFullYear();
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(date.getUTCDate()).padStart(2, '0');
  const hh = String(date.getUTCHours()).padStart(2, '0');
  const mi = String(date.getUTCMinutes()).padStart(2, '0');
  const ss = String(date.getUTCSeconds()).padStart(2, '0');
  return `${yyyy}${mm}${dd}T${hh}${mi}${ss}Z`;
}

export function buildAppointmentIcs(input: CalendarAppointmentInput): string {
  const dtStart = formatLocalIcsDateTime(input.date, input.startTime);
  const dtEnd = formatLocalIcsDateTime(input.date, input.endTime);
  const dtStamp = formatUtcStamp(new Date());

  const summary = `${input.serviceName} — ${input.shopName}`;
  const descParts = [
    `Cita confirmada en ${input.shopName} vía Kortea.`,
    `Servicio: ${input.serviceName}`
  ];
  if (input.staffName) descParts.push(`Atiende: ${input.staffName}`);
  if (typeof input.quotedTotalMxn === 'number') {
    descParts.push(`Total estimado a pagar en local: $${input.quotedTotalMxn} MXN`);
  }
  if (input.notes) descParts.push(`Nota: ${input.notes}`);
  descParts.push('Recuerda llegar 5 minutos antes.');

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Kortea//Citas Guadalajara//ES',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VTIMEZONE',
    'TZID:America/Mexico_City',
    'BEGIN:STANDARD',
    'DTSTART:19700101T000000',
    'TZOFFSETFROM:-0600',
    'TZOFFSETTO:-0600',
    'TZNAME:CST',
    'END:STANDARD',
    'END:VTIMEZONE',
    'BEGIN:VEVENT',
    `UID:kortea-${input.id}@kortea.adgg.uk`,
    `DTSTAMP:${dtStamp}`,
    `DTSTART;TZID=America/Mexico_City:${dtStart}`,
    `DTEND;TZID=America/Mexico_City:${dtEnd}`,
    `SUMMARY:${escapeIcsText(summary)}`,
    `LOCATION:${escapeIcsText(input.addressLine || input.shopName)}`,
    `DESCRIPTION:${escapeIcsText(descParts.join('\n'))}`,
    'STATUS:CONFIRMED',
    'END:VEVENT',
    'END:VCALENDAR'
  ];

  return `${lines.join('\r\n')}\r\n`;
}

export function downloadAppointmentIcs(input: CalendarAppointmentInput): void {
  const content = buildAppointmentIcs(input);
  const blob = new Blob([content], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `cita-kortea-${input.date}.ics`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
