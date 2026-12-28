import { MetersDataDTO, meterRecords, MetersDTO } from '../dtos/meter.dtos';
import { RegulatoryStatus, RegulatoryStatusDTO } from '../dtos/regulatory-status.dtos';
import { MeterDataStatus } from '../types/meter.types';
import { fromLocalDateString, toLocalDateString } from './date.utils';

/** The days a record may start on, both included; null = no bound on that side. */
export interface StartDateRange {
  min: Date | null;
  max: Date | null;
}

/**
 * Today on the Belgian calendar, `YYYY-MM-DD`: the day the backend decides by, which is not the
 * browser's for someone in another time zone.
 */
export function belgianToday(): string {
  // Swedish writes dates the ISO way.
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Brussels' }).format(new Date());
}

/** A record's place on the timeline. */
type DatedRecord = Pick<MetersDataDTO, 'start_date' | 'end_date'> & { id?: number };

/** The records just before and just after one on the meter's timeline. */
export function neighbourRecords(
  meter: MetersDTO | undefined,
  record: DatedRecord,
): { previous?: MetersDataDTO; next?: MetersDataDTO } {
  const others = (meter ? meterRecords(meter) : []).filter((other) => other.id !== record.id);
  return {
    previous: others.filter((other) => other.start_date < record.start_date).at(-1),
    next: others.find((other) => other.start_date > record.start_date),
  };
}

/**
 * Where a NEW record may start: the backend only adds one at the end of the timeline. On the last
 * record's own start date it corrects that record, which is how the current configuration is fixed
 * in place; a record still to come has its own edition, so a new one starts after it.
 */
export function newRecordStartRange(meter: MetersDTO | undefined): StartDateRange {
  const last = meter ? meterRecords(meter).at(-1) : undefined;
  if (!last) return { min: null, max: null };
  const planned = (meter?.futur_meter_data ?? []).length > 0;
  return { min: shift(last.start_date, planned ? 1 : 0), max: null };
}

/**
 * Where the start of an existing record may move, to the past or not: after the start of the record
 * before it, before the start of the one after it, and not past its own end. A record that has
 * started cannot be put off to a day to come.
 */
export function recordStartRange(
  meter: MetersDTO | undefined,
  record: DatedRecord,
): StartDateRange {
  const { previous, next } = neighbourRecords(meter, record);
  const today = belgianToday();
  const bounds = [
    ...(next ? [shift(next.start_date, -1)] : []),
    ...(record.end_date ? [shift(record.end_date, 0)] : []),
    ...(record.start_date <= today ? [shift(today, 0)] : []),
  ].filter((day): day is Date => day !== null);
  return {
    min: previous ? shift(previous.start_date, 1) : null,
    max: bounds.length ? new Date(Math.min(...bounds.map((day) => day.getTime()))) : null,
  };
}

/** The message naming the days of a range, to translate with `{ min, max }`; none if it is open. */
export function startRangeKey({ min, max }: StartDateRange): string | null {
  if (min) return `METER.UPDATE_DATA.START_DATE_${max ? 'BETWEEN' : 'FROM'}`;
  return max ? 'METER.UPDATE_DATA.START_DATE_UNTIL' : null;
}

/** The day before a `YYYY-MM-DD` day. */
export function dayBefore(day: string): string {
  const date = shift(day, -1);
  return date ? toLocalDateString(date) : day;
}

/** A `YYYY-MM-DD` day moved by some days, at local midnight like the date picker's values. */
function shift(day: string, days: number): Date | null {
  const date = fromLocalDateString(day);
  date?.setDate(date.getDate() + days);
  return date;
}

/**
 * A warning that moving a date in the CRM changes a step the meter's administrative procedure has
 * already sent (or may have): crm-backend corrects what it announced, and the administrative space
 * prepares a corrective draft for the manager to check and send. Never a refusal.
 */
export interface ProcedureDateNotice {
  /** Translate with `{ date }`, written with `| localeDate`. */
  key: string;
  date: string | null;
}

/** The GRD or the regulator has the entry: moving its date prepares a corrective draft. */
const NOTIFIED = [
  RegulatoryStatus.PENDING_GRD,
  RegulatoryStatus.PENDING_REGULATOR,
  RegulatoryStatus.AUTHORIZED,
  RegulatoryStatus.ACTIVE,
];

/**
 * For a record by which the meter enters an operation, given its regulatory status there. Leaving
 * with no first day is an entry sent that never took effect (its exit is filed, or it was taken
 * back): the annexe writes a first day only once the meter was active.
 */
export function entryDateNotice(
  row: RegulatoryStatusDTO | undefined,
): ProcedureDateNotice | undefined {
  if (!row) return undefined;
  const neverActive = row.regulatory_status === RegulatoryStatus.LEAVING && !row.valid_from;
  if (!neverActive && !NOTIFIED.includes(row.regulatory_status)) return undefined;
  return row.valid_from
    ? { key: 'METER.UPDATE_DATA.NOTIFIED_ENTRY_DATED', date: row.valid_from }
    : { key: 'METER.UPDATE_DATA.NOTIFIED_ENTRY', date: null };
}

/**
 * For a record by which the meter leaves an operation, given its regulatory status there. An exit is
 * filed when that status is leaving, with a first day or not, or when one the GRD knows has a last
 * day: an entry authorised for a later day reads authorised until that day comes. The core does not
 * say whether the exit is still in a draft, which follows the new date, or already sent, which gets
 * a corrective draft: the message covers both.
 */
export function exitDateNotice(
  row: RegulatoryStatusDTO | undefined,
): ProcedureDateNotice | undefined {
  if (!row) return undefined;
  const planned = NOTIFIED.includes(row.regulatory_status) && !!row.valid_to;
  return planned || row.regulatory_status === RegulatoryStatus.LEAVING
    ? { key: 'METER.UPDATE_DATA.PENDING_EXIT', date: null }
    : undefined;
}

/** What to warn about before moving a record still to come, given the meter's status per operation. */
export function procedureDateNotices(
  meter: MetersDTO,
  record: MetersDataDTO,
  statusIn: (operation: number) => RegulatoryStatusDTO | undefined,
): ProcedureDateNotice[] {
  const left = neighbourRecords(meter, record).previous?.sharing_operation?.id;
  const entered = record.sharing_operation?.id;
  if (left === entered) return [];
  return [
    left === undefined ? undefined : exitDateNotice(statusIn(left)),
    entered === undefined ? undefined : entryDateNotice(statusIn(entered)),
  ].filter((notice) => notice !== undefined);
}

/**
 * What to warn about before correcting the start of a record that has started. The day a meter
 * already active in an operation entered it is only put right, with nothing to notify, unless it
 * takes days from another operation: the same rule as crm-backend's `isKnownEntry`. Any other entry
 * the GRD knows, one that is over or whose exit is under way included, gets a corrective draft.
 */
export function correctionNotices(
  meter: MetersDTO,
  record: MetersDataDTO,
  statusIn: (operation: number) => RegulatoryStatusDTO | undefined,
): ProcedureDateNotice[] {
  const left = neighbourRecords(meter, record).previous?.sharing_operation?.id;
  const entered = record.sharing_operation?.id;
  const row = entered === undefined ? undefined : statusIn(entered);
  const active = !row || row.regulatory_status === RegulatoryStatus.ACTIVE;
  if (left === undefined && record.status === MeterDataStatus.ACTIVE && active) return [];
  return procedureDateNotices(meter, record, (operation) => {
    const status = statusIn(operation);
    const known = status && operation === entered && OVER.includes(status.regulatory_status);
    return known ? { ...status, regulatory_status: RegulatoryStatus.ACTIVE } : status;
  });
}

/** The meter was active in the operation, and has left it or is leaving it. */
const OVER = [RegulatoryStatus.LEAVING, RegulatoryStatus.ENDED];
