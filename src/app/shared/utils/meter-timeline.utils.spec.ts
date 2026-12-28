import { vi } from 'vitest';

import de from '../../../assets/i18n/de.json';
import en from '../../../assets/i18n/en.json';
import fr from '../../../assets/i18n/fr.json';
import nl from '../../../assets/i18n/nl.json';
import { MetersDataDTO, MetersDTO } from '../dtos/meter.dtos';
import { RegulatoryStatus, RegulatoryStatusDTO } from '../dtos/regulatory-status.dtos';
import { MeterDataStatus } from '../types/meter.types';
import { toLocalDateString } from './date.utils';
import {
  belgianToday,
  entryDateNotice,
  exitDateNotice,
  correctionNotices,
  newRecordStartRange,
  procedureDateNotices,
  recordStartRange,
  startRangeKey,
  StartDateRange,
} from './meter-timeline.utils';

/** `YYYY-MM-DD`, some days from the Belgian today. */
function inDays(days: number): string {
  const day = new Date(`${belgianToday()}T00:00:00`);
  day.setDate(day.getDate() + days);
  return toLocalDateString(day);
}
const record = (id: number, start: number, end?: number): MetersDataDTO =>
  ({
    id,
    start_date: inDays(start),
    end_date: end === undefined ? undefined : inDays(end),
  }) as MetersDataDTO;
const meter = (
  current: MetersDataDTO | undefined,
  future: MetersDataDTO[] = [],
  history: MetersDataDTO[] = [],
): MetersDTO =>
  ({
    meter_data: current,
    futur_meter_data: future,
    meter_data_history: history,
  }) as Partial<MetersDTO> as MetersDTO;
const days = ({ min, max }: StartDateRange): (string | null)[] =>
  [min, max].map((day) => day && toLocalDateString(day));

describe('meter-timeline', () => {
  describe('a new record', () => {
    it('starts at the earliest with the last record, to correct it in place', () => {
      expect(days(newRecordStartRange(meter(record(1, -100))))).toEqual([inDays(-100), null]);
      expect(
        days(newRecordStartRange(meter(undefined, [], [record(2, -50, -10), record(1, -90, -51)]))),
      ).toEqual([inDays(-50), null]);
    });

    it('starts after a record still to come, which has its own edition', () => {
      const future = [record(3, 60), record(2, 30, 59)];
      expect(days(newRecordStartRange(meter(record(1, -100, 29), future)))).toEqual([
        inDays(61),
        null,
      ]);
    });

    it('is free on a meter with no record', () => {
      expect(days(newRecordStartRange(meter(undefined)))).toEqual([null, null]);
      expect(days(newRecordStartRange(undefined))).toEqual([null, null]);
    });
  });

  describe('the start of an existing record', () => {
    it('may move to the past, after the start of the record before it', () => {
      const edited = record(2, 30);
      expect(days(recordStartRange(meter(record(1, -100, 29), [edited]), edited))).toEqual([
        inDays(-99),
        null,
      ]);
    });

    it('stays strictly between its neighbours', () => {
      const edited = record(3, 30, 59);
      const timeline = meter(record(1, -100, 9), [record(4, 60), edited, record(2, 10, 29)]);
      expect(days(recordStartRange(timeline, edited))).toEqual([inDays(11), inDays(59)]);
    });

    it('never passes its own end', () => {
      const edited = record(2, 30, 40);
      const timeline = meter(record(1, -100, 29), [edited, record(3, 60)]);
      expect(days(recordStartRange(timeline, edited))).toEqual([inDays(-99), inDays(40)]);
    });

    it('is not put off to a day to come once it has started', () => {
      expect(days(recordStartRange(meter(record(1, -100)), record(1, -100)))).toEqual([
        null,
        inDays(0),
      ]);
      expect(days(recordStartRange(undefined, record(1, 0)))).toEqual([null, inDays(0)]);
      const past = record(1, -100, -51);
      expect(days(recordStartRange(meter(record(2, -50), [], [past]), past))).toEqual([
        null,
        inDays(-51),
      ]);
    });

    it('names its bounds', () => {
      const day = new Date();
      expect(startRangeKey({ min: day, max: day })).toBe('METER.UPDATE_DATA.START_DATE_BETWEEN');
      expect(startRangeKey({ min: day, max: null })).toBe('METER.UPDATE_DATA.START_DATE_FROM');
      expect(startRangeKey({ min: null, max: day })).toBe('METER.UPDATE_DATA.START_DATE_UNTIL');
      expect(startRangeKey({ min: null, max: null })).toBeNull();
    });
  });

  describe("the backend's today", () => {
    afterEach(() => vi.useRealTimers());

    it('is the Belgian day, whatever the instant is elsewhere', () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-12-17T23:30:00Z')); // 00:30 on the 18th in Brussels
      expect(belgianToday()).toBe('2026-12-18');
      vi.setSystemTime(new Date('2026-07-17T21:30:00Z')); // 23:30 on the 17th in Brussels
      expect(belgianToday()).toBe('2026-07-17');
    });
  });

  describe('a move of a step a procedure already holds', () => {
    const row = (
      regulatory_status: RegulatoryStatus,
      valid_from: string | null = null,
      valid_to: string | null = null,
    ): RegulatoryStatusDTO => ({ regulatory_status, valid_from, valid_to }) as RegulatoryStatusDTO;

    it.each([
      RegulatoryStatus.PENDING_GRD,
      RegulatoryStatus.PENDING_REGULATOR,
      RegulatoryStatus.AUTHORIZED,
      RegulatoryStatus.ACTIVE,
    ])('warns of an entry already sent (status %s)', (status) => {
      expect(entryDateNotice(row(status))).toEqual({
        key: 'METER.UPDATE_DATA.NOTIFIED_ENTRY',
        date: null,
      });
    });

    it('names the date the procedure holds when there is one', () => {
      expect(entryDateNotice(row(RegulatoryStatus.AUTHORIZED, '2027-01-15'))).toEqual({
        key: 'METER.UPDATE_DATA.NOTIFIED_ENTRY_DATED',
        date: '2027-01-15',
      });
    });

    it('names the day a pending entry asks for, when the annexe wrote it', () => {
      // A pending episode carries dates when the meter has another tracked one: its valid_from is
      // the entry's own day, the one sent.
      expect(entryDateNotice(row(RegulatoryStatus.PENDING_GRD, '2027-01-15'))).toEqual({
        key: 'METER.UPDATE_DATA.NOTIFIED_ENTRY_DATED',
        date: '2027-01-15',
      });
    });

    it.each([
      undefined,
      row(RegulatoryStatus.TO_NOTIFY),
      row(RegulatoryStatus.REFUSED),
      row(RegulatoryStatus.ENDED),
      row(RegulatoryStatus.WITHDRAWN),
    ])('says nothing of an entry not sent, which follows the date', (status) => {
      expect(entryDateNotice(status)).toBeUndefined();
    });

    it('warns of an entry sent that never took effect: leaving, with no first day', () => {
      // Its exit is filed too, or it was taken back; the annexe gives a first day once it was active.
      expect(entryDateNotice(row(RegulatoryStatus.LEAVING))?.key).toBe(
        'METER.UPDATE_DATA.NOTIFIED_ENTRY',
      );
      expect(
        entryDateNotice(row(RegulatoryStatus.LEAVING, '2026-01-01', '2026-11-30')),
      ).toBeUndefined();
    });

    it('says, in every language, that a corrective draft is prepared, never that the date stays', () => {
      type Warnings = Record<'NOTIFIED_ENTRY' | 'NOTIFIED_ENTRY_DATED' | 'PENDING_EXIT', string>;
      const texts = (locale: { METER: { UPDATE_DATA: Warnings } }): string[] => {
        const warnings = locale.METER.UPDATE_DATA;
        return [warnings.NOTIFIED_ENTRY, warnings.NOTIFIED_ENTRY_DATED, warnings.PENDING_EXIT];
      };
      expect(texts(fr).every((text) => text.includes('brouillon rectificatif'))).toBe(true);
      expect(texts(en).every((text) => text.includes('corrective draft'))).toBe(true);
      expect(texts(nl).every((text) => text.includes('correctieconcept'))).toBe(true);
      expect(texts(de).every((text) => text.includes('Korrekturentwurf'))).toBe(true);
      for (const locale of [fr, en, nl, de]) {
        expect(locale.METER.UPDATE_DATA.NOTIFIED_ENTRY_DATED).toContain('{{date}}');
      }
    });

    it('warns of an exit with a procedure under way', () => {
      expect(exitDateNotice(row(RegulatoryStatus.LEAVING))?.key).toBe(
        'METER.UPDATE_DATA.PENDING_EXIT',
      );
      expect(exitDateNotice(row(RegulatoryStatus.LEAVING, '2026-01-01', '2026-11-30'))?.key).toBe(
        'METER.UPDATE_DATA.PENDING_EXIT',
      );
      expect(exitDateNotice(undefined)).toBeUndefined();
    });

    it.each([
      RegulatoryStatus.PENDING_GRD,
      RegulatoryStatus.PENDING_REGULATOR,
      RegulatoryStatus.AUTHORIZED,
      RegulatoryStatus.ACTIVE,
    ])(
      'warns of the exit planned for an entry the GRD has, once it has a last day (%s)',
      (status) => {
        expect(exitDateNotice(row(status, '2027-01-15', '2027-06-30'))?.key).toBe(
          'METER.UPDATE_DATA.PENDING_EXIT',
        );
        expect(exitDateNotice(row(status, '2027-01-15'))).toBeUndefined();
      },
    );

    it.each([
      RegulatoryStatus.TO_NOTIFY,
      RegulatoryStatus.ENDED,
      RegulatoryStatus.REFUSED,
      RegulatoryStatus.WITHDRAWN,
    ])('says nothing of an exit when none is under way (%s)', (status) => {
      expect(exitDateNotice(row(status, '2026-01-01', '2026-11-30'))).toBeUndefined();
    });

    describe('an entry the GRD has, and its planned exit', () => {
      const inOperation = (data: MetersDataDTO, id: number): MetersDataDTO =>
        ({ ...data, sharing_operation: { id } }) as MetersDataDTO;
      const entry = inOperation(record(2, 30, 59), 1);
      const exit = record(3, 60);
      const keys = (
        notices: typeof procedureDateNotices,
        timeline: MetersDTO,
        moved: MetersDataDTO,
        statuses: Record<number, RegulatoryStatusDTO>,
      ): string[] =>
        notices(timeline, moved, (id) => statuses[id]).map((n) =>
          n.key.replace('METER.UPDATE_DATA.', ''),
        );

      it.each([
        ['authorised for a later day', row(RegulatoryStatus.AUTHORIZED, inDays(30), inDays(59)), 1],
        ['pending with its days', row(RegulatoryStatus.PENDING_GRD, inDays(30), inDays(59)), 1],
        ['leaving, never active', row(RegulatoryStatus.LEAVING), 0],
      ])('%s: each move gets its own warning, not the other', (_label, status, dated) => {
        const timeline = meter(record(1, -100, 29), [entry, exit]);
        expect(keys(procedureDateNotices, timeline, exit, { 1: status })).toEqual(['PENDING_EXIT']);
        expect(keys(procedureDateNotices, timeline, entry, { 1: status })).toEqual([
          dated ? 'NOTIFIED_ENTRY_DATED' : 'NOTIFIED_ENTRY',
        ]);
      });

      it('gets both when one record leaves it for another operation the GRD has', () => {
        const onwards = inOperation(record(3, 60), 2);
        const statuses = {
          1: row(RegulatoryStatus.AUTHORIZED, inDays(30), inDays(59)),
          2: row(RegulatoryStatus.PENDING_GRD, inDays(60)),
        };
        const timeline = meter(record(1, -100, 29), [entry, onwards]);
        expect(keys(procedureDateNotices, timeline, onwards, statuses)).toEqual([
          'PENDING_EXIT',
          'NOTIFIED_ENTRY_DATED',
        ]);
      });

      it('is told apart too when the record corrected has started', () => {
        // The CRM's days have come, the authorised first day has not.
        const started = inOperation(record(2, -20, -5), 1);
        const left = record(3, -4);
        const statuses = { 1: row(RegulatoryStatus.AUTHORIZED, inDays(10), inDays(40)) };
        const timeline = meter(left, [], [started]);
        expect(keys(correctionNotices, timeline, left, statuses)).toEqual(['PENDING_EXIT']);
        expect(keys(correctionNotices, timeline, started, statuses)).toEqual([
          'NOTIFIED_ENTRY_DATED',
        ]);
      });
    });

    describe('correcting a record that has started', () => {
      const entry = (status: MeterDataStatus, id = 1): MetersDataDTO =>
        ({ ...record(id, -50), status, sharing_operation: { id: 1 } }) as MetersDataDTO;
      const keys = (
        edited: MetersDataDTO,
        status: RegulatoryStatus | undefined,
        history: MetersDataDTO[] = [],
      ): string[] =>
        correctionNotices(meter(edited, [], history), edited, (id) =>
          id === 1 && status !== undefined ? row(status) : undefined,
        ).map((n) => n.key.replace('METER.UPDATE_DATA.', ''));

      it('says nothing when an active entry is only put right', () => {
        expect(keys(entry(MeterDataStatus.ACTIVE), RegulatoryStatus.ACTIVE)).toEqual([]);
        expect(keys(entry(MeterDataStatus.ACTIVE), undefined)).toEqual([]);
      });

      it.each([
        RegulatoryStatus.PENDING_GRD,
        RegulatoryStatus.AUTHORIZED,
        RegulatoryStatus.LEAVING,
        RegulatoryStatus.ENDED,
      ])('warns of a corrective draft while a procedure holds the entry (status %s)', (status) => {
        expect(keys(entry(MeterDataStatus.ACTIVE), status)).toEqual(['NOTIFIED_ENTRY']);
      });

      it('warns when it takes days from another operation', () => {
        const elsewhere = {
          ...record(9, -90, -51),
          sharing_operation: { id: 2 },
        } as MetersDataDTO;
        expect(keys(entry(MeterDataStatus.ACTIVE), RegulatoryStatus.ACTIVE, [elsewhere])).toEqual([
          'NOTIFIED_ENTRY',
        ]);
      });
    });

    it('concerns only a record that changes the operation', () => {
      const inOperation = (data: MetersDataDTO, id: number): MetersDataDTO =>
        ({ ...data, sharing_operation: { id } }) as MetersDataDTO;
      const statuses: Record<number, RegulatoryStatusDTO> = {
        1: row(RegulatoryStatus.LEAVING),
        2: row(RegulatoryStatus.PENDING_GRD),
      };
      const notices = (current: MetersDataDTO, edited: MetersDataDTO): string[] =>
        procedureDateNotices(meter(current, [edited]), edited, (id) => statuses[id]).map((n) =>
          n.key.replace('METER.UPDATE_DATA.', ''),
        );
      const now = record(1, -100, 29);
      const planned = record(2, 30);
      expect(notices(inOperation(now, 1), inOperation(planned, 2))).toEqual([
        'PENDING_EXIT',
        'NOTIFIED_ENTRY',
      ]);
      expect(notices(now, inOperation(planned, 2))).toEqual(['NOTIFIED_ENTRY']);
      expect(notices(inOperation(now, 1), planned)).toEqual(['PENDING_EXIT']);
      expect(notices(inOperation(now, 2), inOperation(planned, 2))).toEqual([]);
    });
  });
});
