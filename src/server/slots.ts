export interface GdlNow {
  date: string; // YYYY-MM-DD
  time: string; // HH:MM
  minutesSinceMidnight: number;
  dayOfWeek: number; // 0=Dom .. 6=Sab
}

export function getGdlNow(baseDate = new Date()): GdlNow {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Mexico_City',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).formatToParts(baseDate);

  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  const hour = map.hour === '24' ? '00' : map.hour;
  const date = `${map.year}-${map.month}-${map.day}`;
  const time = `${hour}:${map.minute}`;
  const [y, m, d] = date.split('-').map(Number);
  const dayOfWeek = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return {
    date,
    time,
    minutesSinceMidnight: parseTimeToMinutes(time),
    dayOfWeek
  };
}

export function getDayOfWeekFromDateStr(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function addDaysToDateStr(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function parseTimeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

export function minutesToTime(totalMin: number): string {
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function formatTime12h(hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number);
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${suffix}`;
}

export interface ScheduleRow {
  day_of_week: number;
  open_time: string;
  close_time: string;
  break_start: string | null;
  break_end: string | null;
  is_closed: boolean;
}

export interface RawScheduleRow extends Omit<ScheduleRow, 'is_closed'> {
  is_closed: number | boolean;
}

export function normalizeScheduleRow(row: RawScheduleRow | undefined): ScheduleRow | undefined {
  if (!row) return undefined;
  return {
    ...row,
    is_closed: Boolean(row.is_closed)
  };
}

export interface BusyApptRow {
  staff_id?: string | null;
  appointment_date: string;
  start_time: string;
  end_time: string;
  status: string;
  proposed_date: string | null;
  proposed_start_time: string | null;
  proposed_end_time: string | null;
  created_at: Date | string;
}

export interface SlotResult {
  slots: { startTime: string; endTime: string; label: string }[];
  closedReason: 'NONE' | 'SCHEDULE_CLOSED' | 'CLOSED_TODAY_OVERRIDE' | 'PAST_DATE';
}

export function calculateAvailableSlots(params: {
  targetDate: string;
  durationMin: number;
  intervalMin: number;
  closedTodayOverride: string | null;
  schedule: ScheduleRow | undefined;
  appointments: BusyApptRow[];
  staffId?: string | null;
  staffIds?: string[];
  nowGdl?: GdlNow;
}): SlotResult {
  const now = params.nowGdl ?? getGdlNow();

  if (params.targetDate < now.date) {
    return { slots: [], closedReason: 'PAST_DATE' };
  }

  if (params.targetDate === now.date && params.closedTodayOverride === now.date) {
    return { slots: [], closedReason: 'CLOSED_TODAY_OVERRIDE' };
  }

  if (!params.schedule || params.schedule.is_closed) {
    return { slots: [], closedReason: 'SCHEDULE_CLOSED' };
  }

  const openMin = parseTimeToMinutes(params.schedule.open_time);
  const closeMin = parseTimeToMinutes(params.schedule.close_time);
  const breakStartMin = params.schedule.break_start
    ? parseTimeToMinutes(params.schedule.break_start)
    : null;
  const breakEndMin = params.schedule.break_end
    ? parseTimeToMinutes(params.schedule.break_end)
    : null;

  const threeHoursAgoMs = Date.now() - 3 * 60 * 60 * 1000;
  const busyRanges: Array<{ staffId: string | null; start: number; end: number }> = [];

  for (const appt of params.appointments) {
    const apptStaffId = appt.staff_id ?? null;
    if (appt.status === 'CONFIRMED' || appt.status === 'COMPLETED') {
      if (appt.appointment_date === params.targetDate) {
        busyRanges.push({
          staffId: apptStaffId,
          start: parseTimeToMinutes(appt.start_time),
          end: parseTimeToMinutes(appt.end_time)
        });
      }
    } else if (appt.status === 'COUNTER_PROPOSED') {
      const effectiveDate = appt.proposed_date || appt.appointment_date;
      const effectiveStart = appt.proposed_start_time || appt.start_time;
      const effectiveEnd = appt.proposed_end_time || appt.end_time;
      if (effectiveDate === params.targetDate) {
        busyRanges.push({
          staffId: apptStaffId,
          start: parseTimeToMinutes(effectiveStart),
          end: parseTimeToMinutes(effectiveEnd)
        });
      }
    } else if (appt.status === 'PENDING') {
      const createdMs = new Date(appt.created_at).getTime();
      if (
        appt.appointment_date === params.targetDate &&
        !Number.isNaN(createdMs) &&
        createdMs >= threeHoursAgoMs
      ) {
        busyRanges.push({
          staffId: apptStaffId,
          start: parseTimeToMinutes(appt.start_time),
          end: parseTimeToMinutes(appt.end_time)
        });
      }
    }
  }

  const chairs = params.staffId
    ? [params.staffId]
    : params.staffIds && params.staffIds.length > 0
      ? Array.from(new Set(params.staffIds))
      : null;

  const step = Math.max(15, params.intervalMin || 30);
  const duration = Math.max(15, params.durationMin || 30);
  const minAllowedToday = now.minutesSinceMidnight + 15;
  const slots: { startTime: string; endTime: string; label: string }[] = [];

  for (let start = openMin; start + duration <= closeMin; start += step) {
    const end = start + duration;

    if (params.targetDate === now.date && start < minAllowedToday) {
      continue;
    }

    if (breakStartMin !== null && breakEndMin !== null && breakEndMin > breakStartMin) {
      if (start < breakEndMin && end > breakStartMin) {
        continue;
      }
    }

    const isAvailable =
      chairs === null
        ? !busyRanges.some((b) => start < b.end && end > b.start)
        : chairs.some(
            (chairId) =>
              !busyRanges.some(
                (b) => (b.staffId === null || b.staffId === chairId) && start < b.end && end > b.start
              )
          );

    if (isAvailable) {
      const startTime = minutesToTime(start);
      const endTime = minutesToTime(end);
      slots.push({
        startTime,
        endTime,
        label: formatTime12h(startTime)
      });
    }
  }

  return { slots, closedReason: 'NONE' };
}
