import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Observable, Subject, of, throwError } from 'rxjs';
import { vi } from 'vitest';

import { CommunityServicesStore } from '../../../core/services/community-services.store';
import { RealtimeService } from '../../../core/services/realtime/realtime.service';
import { REALTIME_TOPICS, RealtimeEvent } from '../../../core/services/realtime/realtime.types';
import { MetersDataDTO, MetersDTO } from '../../dtos/meter.dtos';
import {
  RegulatoryStatus,
  RegulatoryStatusDTO,
  RegulatoryStatusQuery,
  RegulatorySubjectType,
} from '../../dtos/regulatory-status.dtos';
import { AdministrativeProcedureService } from '../../services/administrative-procedure.service';
import { RegulatoryStatusService } from '../../services/regulatory-status.service';
import {
  meterRegulatoryStatusOn,
  operationRegulatoryStatus,
  operationUnnotified,
  recordRegulatoryStatus,
  regulatoryKey,
  StatusIn,
} from './operation-regulatory-status';

const ROW: RegulatoryStatusDTO = {
  id: '1',
  id_sharing_operation: 3,
  subject_type: RegulatorySubjectType.METER,
  subject_ref: '541448000000000001',
  regulatory_status: RegulatoryStatus.ACTIVE,
  valid_from: '2026-11-02',
  valid_to: null,
  regulatory_ref: '17',
  updated_at: '2026-11-02T05:00:00Z',
};

@Component({ selector: 'app-host', standalone: true, template: '' })
class Host {
  readonly operation = signal<number | null>(3);
  readonly rows = operationRegulatoryStatus(() => this.operation());
  readonly unnotified = operationUnnotified(() => this.operation());
}

describe('operationRegulatoryStatus', () => {
  let status: ReturnType<typeof vi.fn>;
  let inbox: ReturnType<typeof vi.fn>;
  let events: Subject<RealtimeEvent>;

  async function host(reachable: boolean): Promise<Host> {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    events = new Subject<RealtimeEvent>();
    status = vi.fn().mockReturnValue(of({ data: [ROW] }));
    inbox = vi.fn().mockReturnValue(
      of({
        data: {
          groups: {
            todo: [
              { id: 21, status: 1, changes_count: 2 },
              { id: 22, status: 2, changes_count: 5 },
            ],
          },
        },
      }),
    );
    await TestBed.configureTestingModule({
      imports: [Host],
      providers: [
        { provide: CommunityServicesStore, useValue: { canReach: () => reachable } },
        { provide: RegulatoryStatusService, useValue: { status } },
        {
          provide: AdministrativeProcedureService,
          useValue: { getInbox: inbox, invalidate: vi.fn() },
        },
        { provide: RealtimeService, useValue: { on: () => events } },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    await fixture.whenStable();
    return fixture.componentInstance;
  }

  afterEach(() => {
    vi.useRealTimers();
    TestBed.resetTestingModule();
  });

  it('indexes the operation’s subjects', async () => {
    const h = await host(true);

    expect(status).toHaveBeenCalledWith({ id_sharing_operation: 3 });
    expect(h.rows().get(regulatoryKey(RegulatorySubjectType.METER, ROW.subject_ref))).toEqual(ROW);
  });

  it('counts the changes its open drafts hold, not a sent procedure’s', async () => {
    const h = await host(true);

    expect(inbox).toHaveBeenCalledWith({ operation_id: 3, bucket: 'todo' });
    expect(h.unnotified()).toEqual({ count: 2, procedureId: 21 });
  });

  it('asks nothing while the module is not reachable', async () => {
    const h = await host(false);

    expect(status).not.toHaveBeenCalled();
    expect(inbox).not.toHaveBeenCalled();
    expect(h.rows().size).toBe(0);
    expect(h.unnotified()).toBeNull();
  });

  it('refetches on the annexe’s hint', async () => {
    await host(true);
    status.mockClear();

    events.next({
      v: 1,
      id: 'e1',
      topic: REALTIME_TOPICS.ADMIN_DOSSIER_UPDATED,
      at: '',
      scope: { community_id: 1 },
      ref: { kind: 'dossier', id: '17' },
      hint: {},
    });
    await vi.advanceTimersByTimeAsync(500);

    expect(status).toHaveBeenCalledTimes(1);
  });
});

describe('the status a dialog about one record reads', () => {
  const EAN = '541448000000000001';
  let status: ReturnType<typeof vi.fn<(query: RegulatoryStatusQuery) => Observable<unknown>>>;

  /** The core answers one row per operation, named after the day and the operation asked for. */
  function setUp(reachable = true): void {
    status = vi.fn(({ date }: RegulatoryStatusQuery) =>
      of({ data: [1, 2].map((id) => ({ id: `${date} in ${id}`, id_sharing_operation: id })) }),
    );
    TestBed.configureTestingModule({
      providers: [
        { provide: CommunityServicesStore, useValue: { canReach: () => reachable } },
        { provide: RegulatoryStatusService, useValue: { status } },
      ],
    });
  }
  function read(source: Observable<StatusIn>): (string | undefined)[] {
    let ids: (string | undefined)[] | null = null;
    source.subscribe((statusIn) => (ids = [1, 2].map((id) => statusIn(id)?.id)));
    if (ids === null) throw new Error('no answer');
    return ids;
  }
  const days = (): (string | undefined)[] => status.mock.calls.map(([{ date }]) => date);

  describe('meterRegulatoryStatusOn', () => {
    const on = (): Observable<StatusIn> =>
      TestBed.runInInjectionContext(meterRegulatoryStatusOn)(EAN, '2099-03-01');

    it('asks for the meter on that day, and sorts the answer per operation', () => {
      setUp();
      expect(read(on())).toEqual(['2099-03-01 in 1', '2099-03-01 in 2']);
      expect(status).toHaveBeenCalledWith({
        subject_type: RegulatorySubjectType.METER,
        subject_ref: EAN,
        date: '2099-03-01',
      });
    });

    it('answers nothing, without an error, when the module or the core does not', () => {
      setUp(false);
      expect(read(on())).toEqual([undefined, undefined]);
      expect(status).not.toHaveBeenCalled();
      TestBed.resetTestingModule();
      setUp();
      status.mockReturnValue(throwError(() => new Error('down')));
      expect(read(on())).toEqual([undefined, undefined]);
    });
  });

  describe('recordRegulatoryStatus', () => {
    const record = (id: number, start_date: string, operation?: number): MetersDataDTO =>
      ({
        id,
        start_date,
        ...(operation === undefined ? {} : { sharing_operation: { id: operation } }),
      }) as MetersDataDTO;
    const statusesOf = (before: MetersDataDTO, moved: MetersDataDTO): (string | undefined)[] =>
      read(
        TestBed.runInInjectionContext(recordRegulatoryStatus)(
          { EAN, meter_data: before, futur_meter_data: [moved] } as MetersDTO,
          moved,
        ),
      );
    beforeEach(() => setUp());

    it('reads the operation entered on the first day, the one left on the day before', () => {
      expect(statusesOf(record(1, '2024-01-01', 1), record(2, '2099-03-01', 2))).toEqual([
        '2099-02-28 in 1',
        '2099-03-01 in 2',
      ]);
    });

    it('asks only for the day it needs', () => {
      expect(statusesOf(record(1, '2024-01-01'), record(2, '2099-03-01', 2))[1]).toBe(
        '2099-03-01 in 2',
      );
      expect(days()).toEqual(['2099-03-01']);
      status.mockClear();
      // An exit: in no operation, there is no first day to ask for.
      expect(statusesOf(record(1, '2024-01-01', 1), record(2, '2099-03-01'))[0]).toBe(
        '2099-02-28 in 1',
      );
      expect(days()).toEqual(['2099-02-28']);
      status.mockClear();
      // Another change inside the same operation: its status that day.
      expect(statusesOf(record(1, '2024-01-01', 1), record(2, '2099-03-01', 1))[0]).toBe(
        '2099-03-01 in 1',
      );
      expect(days()).toEqual(['2099-03-01']);
      status.mockClear();
      expect(statusesOf(record(1, '2024-01-01'), record(2, '2099-03-01'))).toEqual([
        undefined,
        undefined,
      ]);
      expect(days()).toEqual([]);
    });
  });
});
