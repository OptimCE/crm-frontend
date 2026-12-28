import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { TranslateModule, TranslatePipe } from '@ngx-translate/core';
import { DynamicDialogConfig, DynamicDialogRef } from 'primeng/dynamicdialog';
import { Button } from 'primeng/button';
import { Observable, of, shareReplay, Subject, throwError } from 'rxjs';
import { vi } from 'vitest';

import { ImportSharingOperationMeters } from './import-sharing-operation-meters';
import { AddressPipe } from '../../pipes/address/address-pipe';
import { SharingOperationService } from '../../services/sharing_operation.service';
import { ErrorMessageHandler } from '../../services-ui/error.message.handler';
import { PartialMeterDTO } from '../../dtos/meter.dtos';
import {
  SharingOperationMetersQuery,
  SharingOperationMetersQueryType,
  SharingOperationPartialDTO,
} from '../../dtos/sharing_operation.dtos';
import { ApiResponsePaginated, Pagination } from '../../../core/dtos/api.response';
import { InjectionStatus, MeterDataStatus } from '../../types/meter.types';

// ── Helpers ──────────────────────────────────────────────────────────

function buildMeter(
  ean: string,
  injection_status: InjectionStatus | null = null,
  status = MeterDataStatus.ACTIVE,
): PartialMeterDTO {
  return {
    EAN: ean,
    meter_number: `MTR-${ean}`,
    address: { id: 1, street: 'Rue Test', number: '1', postcode: '1000', city: 'Brussels' },
    status,
    injection_status,
  } as PartialMeterDTO;
}

/** Two consumers and one injection point — the pre-tick rule has to tell them apart. */
const CONSUMER_A = buildMeter('EAN-CONSUMER-A');
const CONSUMER_B = buildMeter('EAN-CONSUMER-B');
const INJECTION = buildMeter('EAN-INJECTION', InjectionStatus.INJECTION_OWNER);
const defaultMeters = [CONSUMER_A, CONSUMER_B, INJECTION];

const operations: SharingOperationPartialDTO[] = [
  { id: 7, name: 'Op Seven' } as SharingOperationPartialDTO,
  { id: 8, name: 'Op Eight' } as SharingOperationPartialDTO,
];

function paginated(meters: PartialMeterDTO[]): ApiResponsePaginated<PartialMeterDTO[] | string> {
  return new ApiResponsePaginated(meters, new Pagination(1, 10, meters.length, 1));
}

/** The query object handed to the service on the most recent meters call. */
function lastMetersQuery(
  spy: ReturnType<typeof vi.fn>,
): Partial<Omit<SharingOperationMetersQuery, 'type'>> {
  const call = spy.mock.calls.at(-1) as [
    number,
    SharingOperationMetersQueryType,
    Partial<Omit<SharingOperationMetersQuery, 'type'>>,
  ];
  return call[2];
}

interface ServiceSpy {
  getSharingOperationMetersList: ReturnType<typeof vi.fn>;
  getSharingOperationList: ReturnType<typeof vi.fn>;
}

// ── Test Suite ───────────────────────────────────────────────────────

describe('ImportSharingOperationMeters', () => {
  let component: ImportSharingOperationMeters;
  let fixture: ComponentFixture<ImportSharingOperationMeters>;
  let dialogRefSpy: { close: ReturnType<typeof vi.fn> };
  let serviceSpy: ServiceSpy;
  let errorHandlerSpy: { handleError: ReturnType<typeof vi.fn> };

  /** `metersAnswer` answers every meters call a test does not queue another answer for. */
  async function setup(
    data: unknown = { idSharing: 1 },
    metersAnswer: Observable<ApiResponsePaginated<PartialMeterDTO[] | string>> = of(
      paginated(defaultMeters),
    ),
  ): Promise<void> {
    // A test may call setup() again to swap the dialog payload; TestBed refuses to be
    // reconfigured once a component exists, so start from a clean module every time.
    TestBed.resetTestingModule();
    dialogRefSpy = { close: vi.fn() };
    serviceSpy = {
      getSharingOperationMetersList: vi.fn().mockReturnValue(metersAnswer),
      getSharingOperationList: vi
        .fn()
        .mockReturnValue(of(new ApiResponsePaginated(operations, new Pagination(1, 10, 2, 1)))),
    };
    errorHandlerSpy = { handleError: vi.fn() };

    await TestBed.configureTestingModule({
      imports: [ImportSharingOperationMeters, TranslateModule.forRoot()],
      providers: [
        { provide: DynamicDialogRef, useValue: dialogRefSpy },
        { provide: DynamicDialogConfig, useValue: { data } },
        { provide: SharingOperationService, useValue: serviceSpy },
      ],
      schemas: [NO_ERRORS_SCHEMA],
    })
      .overrideComponent(ImportSharingOperationMeters, {
        set: {
          // The real Button, so that a spec can read the state of the inner <button>.
          imports: [TranslatePipe, AddressPipe, Button],
          schemas: [NO_ERRORS_SCHEMA],
          providers: [{ provide: ErrorMessageHandler, useValue: errorHandlerSpy }],
        },
      })
      .compileComponents();

    fixture = TestBed.createComponent(ImportSharingOperationMeters);
    component = fixture.componentInstance;
    fixture.detectChanges();
  }

  afterEach(() => {
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });

  // ── 1. Creation ──────────────────────────────────────────────────

  it('should create', async () => {
    await setup();
    expect(component).toBeTruthy();
  });

  // ── 2. Operation fixed by the caller ─────────────────────────────

  describe('with a fixed sharing operation', () => {
    beforeEach(async () => {
      await setup({ idSharing: 1 });
    });

    it('does not ask which operation to import from', () => {
      expect(component.needsOperationChoice).toBe(false);
      expect(serviceSpy.getSharingOperationList).not.toHaveBeenCalled();
    });

    it('loads the meters straight away using an AT_DATE snapshot', () => {
      expect(serviceSpy.getSharingOperationMetersList).toHaveBeenCalledTimes(1);
      const [id, type] = serviceSpy.getSharingOperationMetersList.mock.calls[0] as [
        number,
        SharingOperationMetersQueryType,
      ];
      expect(id).toBe(1);
      expect(type).toBe(SharingOperationMetersQueryType.AT_DATE);
    });

    it("sends today's date as `at`, formatted as a local YYYY-MM-DD calendar date", () => {
      const now = new Date();
      const expected = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
        now.getDate(),
      ).padStart(2, '0')}`;
      expect(lastMetersQuery(serviceSpy.getSharingOperationMetersList).at).toBe(expected);
    });

    it("shows the server's message when the meters cannot be loaded", () => {
      // HttpClient fails with an HttpErrorResponse; the backend's message is in its body.
      const message = 'This sharing operation no longer exists';
      serviceSpy.getSharingOperationMetersList.mockReturnValue(
        throwError(
          () => new HttpErrorResponse({ status: 404, error: { data: message, error_code: 3001 } }),
        ),
      );

      component.loadMeters();

      expect(errorHandlerSpy.handleError).toHaveBeenCalledWith(message);
      expect(component.loading()).toBe(false);
    });
  });

  // ── 3. Operation chosen in the dialog ────────────────────────────

  describe('without a fixed sharing operation', () => {
    beforeEach(async () => {
      await setup({});
    });

    it('asks which operation to import from and loads the list', () => {
      expect(component.needsOperationChoice).toBe(true);
      expect(serviceSpy.getSharingOperationList).toHaveBeenCalledTimes(1);
      expect(component.operations()).toEqual(operations);
    });

    it('does not query meters until an operation is picked', () => {
      expect(serviceSpy.getSharingOperationMetersList).not.toHaveBeenCalled();
    });

    it("shows the server's message when the operations cannot be listed", () => {
      const message = 'You are not allowed to view the sharing operations of this community';
      serviceSpy.getSharingOperationList.mockReturnValue(
        throwError(
          () => new HttpErrorResponse({ status: 403, error: { data: message, error_code: 3004 } }),
        ),
      );

      component.ngOnInit();

      expect(errorHandlerSpy.handleError).toHaveBeenCalledWith(message);
      expect(component.loadingOperations()).toBe(false);
    });

    it('loads that operation’s meters once one is picked', () => {
      component.onOperationChange(8);

      expect(component.selectedOperationId()).toBe(8);
      const [id] = serviceSpy.getSharingOperationMetersList.mock.calls[0] as [number];
      expect(id).toBe(8);
    });

    it('treats a missing dialog payload as "no operation chosen"', async () => {
      await setup(null);
      expect(component.needsOperationChoice).toBe(true);
    });
  });

  // ── 4. Pre-ticking consumers ─────────────────────────────────────

  describe('pre-ticking', () => {
    beforeEach(async () => {
      await setup({ idSharing: 1 });
    });

    it('pre-ticks consumers and leaves injection points unticked', () => {
      expect(component.isSelected(CONSUMER_A.EAN)).toBe(true);
      expect(component.isSelected(CONSUMER_B.EAN)).toBe(true);
      expect(component.isSelected(INJECTION.EAN)).toBe(false);
    });

    it('treats the frontend-only NONE injection status as a consumer', () => {
      const none = buildMeter('EAN-NONE', InjectionStatus.NONE);
      serviceSpy.getSharingOperationMetersList.mockReturnValue(of(paginated([none])));
      component.loadMeters();

      expect(component.isSelected('EAN-NONE')).toBe(true);
    });

    it('does not re-tick a meter the user deliberately unticked when it is seen again', () => {
      component.toggleMeter(CONSUMER_A.EAN);
      expect(component.isSelected(CONSUMER_A.EAN)).toBe(false);

      // Same rows come back, e.g. after paginating away and back.
      component.loadMeters();

      expect(component.isSelected(CONSUMER_A.EAN)).toBe(false);
      expect(component.isSelected(CONSUMER_B.EAN)).toBe(true);
    });

    it('pre-ticks consumers appearing on a later page without touching earlier choices', () => {
      component.toggleMeter(CONSUMER_B.EAN); // untick one from page 1
      const pageTwo = [
        buildMeter('EAN-PAGE2-CONSUMER'),
        buildMeter('EAN-PAGE2-INJ', InjectionStatus.AUTOPROD_OWNER),
      ];
      serviceSpy.getSharingOperationMetersList.mockReturnValue(of(paginated(pageTwo)));

      component.lazyLoad({ first: 10, rows: 10 });

      expect(component.isSelected('EAN-PAGE2-CONSUMER')).toBe(true);
      expect(component.isSelected('EAN-PAGE2-INJ')).toBe(false);
      expect(component.isSelected(CONSUMER_B.EAN)).toBe(false);
    });
  });

  // ── 5. Changing the snapshot ─────────────────────────────────────

  describe('changing the snapshot', () => {
    beforeEach(async () => {
      await setup({ idSharing: 1 });
    });

    it('refetches with the new `at` when the date changes', () => {
      component.onDateChange(new Date(2025, 5, 30)); // 2025-06-30, local

      expect(lastMetersQuery(serviceSpy.getSharingOperationMetersList).at).toBe('2025-06-30');
    });

    it('ignores a cleared date', () => {
      serviceSpy.getSharingOperationMetersList.mockClear();
      component.onDateChange(null);

      expect(serviceSpy.getSharingOperationMetersList).not.toHaveBeenCalled();
    });

    it('drops a stale selection when the date changes, then pre-ticks the new rows', () => {
      component.toggleMeter(CONSUMER_A.EAN); // untick
      serviceSpy.getSharingOperationMetersList.mockReturnValue(of(paginated([CONSUMER_A])));

      component.onDateChange(new Date(2025, 0, 1));

      // The untick belonged to the previous snapshot, so A is pre-ticked afresh.
      expect(component.isSelected(CONSUMER_A.EAN)).toBe(true);
      expect(component.selectedEans().size).toBe(1);
    });

    it('resets to the first page when the snapshot changes', () => {
      component.lazyLoad({ first: 10, rows: 10 });
      expect(component.filter().page).toBe(2);

      component.onDateChange(new Date(2025, 0, 1));

      expect(component.filter().page).toBe(1);
    });
  });

  // ── 6. lazyLoad ──────────────────────────────────────────────────

  describe('lazyLoad', () => {
    beforeEach(async () => {
      await setup({ idSharing: 1 });
      serviceSpy.getSharingOperationMetersList.mockClear();
    });

    it('derives the page from first/rows and reloads', () => {
      component.lazyLoad({ first: 20, rows: 10 });

      expect(component.filter().page).toBe(3);
      expect(serviceSpy.getSharingOperationMetersList).toHaveBeenCalledTimes(1);
    });

    it('applies the EAN column filter', () => {
      component.lazyLoad({
        first: 0,
        rows: 10,
        filters: { EAN: { value: 'EAN-123', matchMode: 'contains' } },
      });

      expect(component.filter().EAN).toBe('EAN-123');
    });

    it('clears the EAN filter when it is emptied', () => {
      component.lazyLoad({
        first: 0,
        rows: 10,
        filters: { EAN: { value: 'EAN-123', matchMode: 'contains' } },
      });
      component.lazyLoad({
        first: 0,
        rows: 10,
        filters: { EAN: { value: '', matchMode: 'contains' } },
      });

      expect(component.filter().EAN).toBeUndefined();
    });
  });

  // ── 7. Bulk selection ────────────────────────────────────────────

  describe('bulk selection', () => {
    beforeEach(async () => {
      await setup({ idSharing: 1 });
    });

    it('reports the page as fully selected only when every row is ticked', () => {
      expect(component.isPageFullySelected()).toBe(false); // the injection row is unticked

      component.toggleMeter(INJECTION.EAN);

      expect(component.isPageFullySelected()).toBe(true);
    });

    it('ticks and unticks the whole page', () => {
      component.togglePage(true);
      expect(component.selectedEans().size).toBe(defaultMeters.length);

      component.togglePage(false);
      expect(component.selectedEans().size).toBe(0);
    });

    it('selects every matching meter, not just the visible page', () => {
      const all = [
        buildMeter('EAN-ALL-1'),
        buildMeter('EAN-ALL-2', InjectionStatus.INJECTION_OWNER),
      ];
      serviceSpy.getSharingOperationMetersList.mockReturnValue(of(paginated(all)));

      component.selectAll();

      expect(lastMetersQuery(serviceSpy.getSharingOperationMetersList).limit).toBe(9999);
      // Even the injection point is taken — this is an explicit "select all".
      all.forEach((m) => expect(component.isSelected(m.EAN)).toBe(true));
    });

    it("shows the server's message when select-all fails, and keeps the selection", () => {
      const message = 'An unexpected error occurred while retrieving the meters';
      serviceSpy.getSharingOperationMetersList.mockReturnValue(
        throwError(
          () => new HttpErrorResponse({ status: 500, error: { data: message, error_code: 3061 } }),
        ),
      );

      component.selectAll();

      expect(errorHandlerSpy.handleError).toHaveBeenCalledWith(message);
      expect(component.selectedEans()).toEqual(new Set([CONSUMER_A.EAN, CONSUMER_B.EAN]));
    });

    it('clears the whole selection', () => {
      component.clearAll();
      expect(component.selectedEans().size).toBe(0);
    });
  });

  // ── 8. Status severity ───────────────────────────────────────────

  describe('getStatusSeverity', () => {
    beforeEach(async () => {
      await setup();
    });

    it.each([
      [MeterDataStatus.ACTIVE, 'success'],
      [MeterDataStatus.INACTIVE, 'danger'],
      [MeterDataStatus.WAITING_GRD, 'warn'],
      [MeterDataStatus.WAITING_MANAGER, 'warn'],
    ])('maps status %s to %s', (status, expected) => {
      expect(component.getStatusSeverity(status)).toBe(expected);
    });

    it('falls back to "info" for an unknown status', () => {
      expect(component.getStatusSeverity(99 as MeterDataStatus)).toBe('info');
    });

    it('labels statuses with translation keys rather than the raw enum number', () => {
      expect(component.getStatusLabel(MeterDataStatus.ACTIVE)).toBe(
        'SHARING_OPERATION.VIEW.METER.STATUS.ACTIVATED_LABEL',
      );
      expect(component.getStatusLabel(MeterDataStatus.INACTIVE)).toBe(
        'SHARING_OPERATION.VIEW.METER.STATUS.DEACTIVATED_LABEL',
      );
      expect(component.getStatusLabel(99 as MeterDataStatus)).toBe('');
    });
  });

  // ── 9. Dialog actions ────────────────────────────────────────────

  describe('dialog actions', () => {
    beforeEach(async () => {
      await setup({ idSharing: 1 });
    });

    it('confirm closes with the selected EANs', () => {
      component.clearAll();
      component.toggleMeter(CONSUMER_A.EAN);
      component.toggleMeter(INJECTION.EAN);

      component.confirm();

      expect(dialogRefSpy.close).toHaveBeenCalledWith([CONSUMER_A.EAN, INJECTION.EAN]);
    });

    it('cancel closes with null', () => {
      component.cancel();
      expect(dialogRefSpy.close).toHaveBeenCalledWith(null);
    });
  });

  // ── 10. "Select all" waiting for the server ──────────────────────

  describe('while select-all waits for the server', () => {
    /** The select-all answer, sent when the test says so, as a slow server would. */
    let answer: Subject<ApiResponsePaginated<PartialMeterDTO[] | string>>;
    const ALL = [buildMeter('EAN-ALL-1'), buildMeter('EAN-ALL-2', InjectionStatus.INJECTION_OWNER)];

    /** The inner <button> of "Import", which the manager actually clicks. */
    function confirmButton(): HTMLButtonElement {
      const button = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(
        '[data-testid="import-so-meters__btn--confirm"] button',
      );
      if (!button) throw new Error('"Import" is not rendered');
      return button;
    }

    /** Queues a pending answer for the next meters call, which must be the select-all. */
    function holdNextAnswer(): void {
      answer = new Subject();
      serviceSpy.getSharingOperationMetersList.mockReturnValueOnce(answer);
    }

    beforeEach(async () => {
      await setup({ idSharing: 1 });
      holdNextAnswer();
    });

    it('keeps "Import" inactive until the answer, then returns every meter', () => {
      expect(confirmButton().disabled).toBe(false); // consumers are pre-ticked

      component.selectAll();
      fixture.detectChanges();

      expect(component.selectingAll()).toBe(true);
      expect(confirmButton().disabled).toBe(true);
      // PrimeNG's spinner tells the manager why the button waits.
      expect(confirmButton().querySelector('.p-button-loading-icon')).not.toBeNull();
      component.confirm();
      expect(dialogRefSpy.close).not.toHaveBeenCalled();

      answer.next(paginated(ALL));
      fixture.detectChanges();

      expect(component.selectingAll()).toBe(false);
      expect(confirmButton().disabled).toBe(false);
      component.confirm();
      expect(dialogRefSpy.close).toHaveBeenCalledWith([
        CONSUMER_A.EAN,
        CONSUMER_B.EAN,
        ...ALL.map((m) => m.EAN),
      ]);
    });

    it('ends the wait on an error, keeps the selection and lets "Import" work again', () => {
      const message = 'An unexpected error occurred while retrieving the meters';
      component.selectAll();

      answer.error(
        new HttpErrorResponse({ status: 500, error: { data: message, error_code: 3061 } }),
      );
      fixture.detectChanges();

      expect(component.selectingAll()).toBe(false);
      expect(errorHandlerSpy.handleError).toHaveBeenCalledWith(message);
      expect(component.selectedEans()).toEqual(new Set([CONSUMER_A.EAN, CONSUMER_B.EAN]));
      expect(confirmButton().disabled).toBe(false);
      component.confirm();
      expect(dialogRefSpy.close).toHaveBeenCalledWith([CONSUMER_A.EAN, CONSUMER_B.EAN]);
    });

    it('sends no second request for a click during the wait', () => {
      const before = serviceSpy.getSharingOperationMetersList.mock.calls.length;

      component.selectAll();
      component.selectAll();

      expect(serviceSpy.getSharingOperationMetersList).toHaveBeenCalledTimes(before + 1);

      // Once answered, the button works again.
      answer.next(paginated(ALL));
      component.selectAll();
      expect(serviceSpy.getSharingOperationMetersList).toHaveBeenCalledTimes(before + 2);
    });

    it('ends the wait when a cached answer arrives during the subscription itself', () => {
      // cachedGet answers a cache hit with of(cached): the flag must already be up by then,
      // or the answer's own teardown would run before it is raised and leave it up for good.
      serviceSpy.getSharingOperationMetersList.mockReset();
      serviceSpy.getSharingOperationMetersList.mockReturnValue(of(paginated(ALL)));

      component.selectAll();
      fixture.detectChanges();

      expect(component.selectingAll()).toBe(false);
      expect(confirmButton().disabled).toBe(false);
      component.confirm();
      expect(dialogRefSpy.close).toHaveBeenCalledWith([
        CONSUMER_A.EAN,
        CONSUMER_B.EAN,
        ...ALL.map((m) => m.EAN),
      ]);

      component.selectAll();
      expect(serviceSpy.getSharingOperationMetersList).toHaveBeenCalledTimes(2);
    });

    it('drops the pending answer when the date changes', () => {
      component.selectAll();
      const newDateMeter = buildMeter('EAN-NEW-DATE');
      serviceSpy.getSharingOperationMetersList.mockReturnValueOnce(of(paginated([newDateMeter])));

      component.onDateChange(new Date(2025, 0, 1));

      expect(component.selectingAll()).toBe(false);
      expect(answer.observed).toBe(false); // the request itself is dropped

      answer.next(paginated(ALL)); // too late: it describes the previous date
      ALL.forEach((m) => expect(component.isSelected(m.EAN)).toBe(false));
      expect(component.selectedEans()).toEqual(new Set([newDateMeter.EAN]));
    });

    it('drops the pending answer when another operation is picked', async () => {
      await setup({});
      component.onOperationChange(7);
      holdNextAnswer();
      component.selectAll();
      expect(component.selectingAll()).toBe(true);
      const opEightMeter = buildMeter('EAN-OP-EIGHT');
      serviceSpy.getSharingOperationMetersList.mockReturnValueOnce(of(paginated([opEightMeter])));

      component.onOperationChange(8);

      expect(component.selectingAll()).toBe(false);
      expect(answer.observed).toBe(false);

      answer.next(paginated(ALL)); // too late: it describes operation 7
      ALL.forEach((m) => expect(component.isSelected(m.EAN)).toBe(false));
      expect(component.selectedEans()).toEqual(new Set([opEightMeter.EAN]));
    });

    it('ends the wait when the dialog is destroyed', () => {
      component.selectAll();

      fixture.destroy();

      expect(component.selectingAll()).toBe(false);
      expect(answer.observed).toBe(false);
    });
  });

  // ── 11. List loads answering out of order ────────────────────────

  describe('when list loads answer out of order', () => {
    type Answer = Subject<ApiResponsePaginated<PartialMeterDTO[] | string>>;

    /** What an earlier load answers: three rows, two of them consumers. */
    const OLD_ROWS = [
      buildMeter('EAN-OLD-1'),
      buildMeter('EAN-OLD-2'),
      buildMeter('EAN-OLD-INJ', InjectionStatus.INJECTION_OWNER),
    ];
    /** What the latest load answers: one consumer. */
    const NEW_ROWS = [buildMeter('EAN-NEW-1')];

    /** Queues one held answer per coming meters call, in the order of the calls. */
    function holdAnswers(count: number): Answer[] {
      return Array.from({ length: count }, () => {
        const answer: Answer = new Subject();
        serviceSpy.getSharingOperationMetersList.mockReturnValueOnce(answer);
        return answer;
      });
    }

    /** After a new snapshot: only the latest load's rows, pagination and consumers. */
    function expectOnlyNewRows(): void {
      expect(component.meters()).toEqual(NEW_ROWS);
      expect(component.pagination().total).toBe(NEW_ROWS.length);
      expect(component.selectedEans()).toEqual(new Set(['EAN-NEW-1']));
      expect(component.loading()).toBe(false);
    }

    it('shows only the new date when the first load answers late', async () => {
      const opening: Answer = new Subject();
      await setup({ idSharing: 1 }, opening);
      const [newDate] = holdAnswers(1);

      component.onDateChange(new Date(2025, 0, 1));
      opening.next(paginated(OLD_ROWS)); // today's list, asked for at opening

      expect(component.meters()).toEqual([]);
      expect(component.selectedEans().size).toBe(0);
      expect(component.loading()).toBe(true);

      newDate.next(paginated(NEW_ROWS));
      expectOnlyNewRows();
    });

    it('keeps the new date when the first load answers after it', async () => {
      const opening: Answer = new Subject();
      await setup({ idSharing: 1 }, opening);
      const [newDate] = holdAnswers(1);

      component.onDateChange(new Date(2025, 0, 1));
      newDate.next(paginated(NEW_ROWS));
      opening.next(paginated(OLD_ROWS)); // today's list, after the new date's

      expectOnlyNewRows();
    });

    it('keeps the operation picked last when the previous one answers after it', async () => {
      await setup({});
      const [opSeven, opEight] = holdAnswers(2);

      component.onOperationChange(7);
      component.onOperationChange(8);
      opEight.next(paginated(NEW_ROWS));
      opSeven.next(paginated(OLD_ROWS));

      expectOnlyNewRows();
    });

    it('ignores a previous page answering late, and stays loading until the newest', async () => {
      await setup({ idSharing: 1 });
      const [pageTwo, pageThree] = holdAnswers(2);

      component.lazyLoad({ first: 10, rows: 10 });
      component.lazyLoad({ first: 20, rows: 10 });
      pageTwo.next(new ApiResponsePaginated(OLD_ROWS, new Pagination(2, 10, 30, 3)));

      expect(component.meters()).toEqual(defaultMeters);
      expect(component.loading()).toBe(true);

      pageThree.next(new ApiResponsePaginated(NEW_ROWS, new Pagination(3, 10, 30, 3)));

      expect(component.meters()).toEqual(NEW_ROWS);
      expect(component.pagination().page).toBe(3);
      expect(component.loading()).toBe(false);
      OLD_ROWS.forEach((m) => expect(component.isSelected(m.EAN)).toBe(false));
    });

    it('ignores an earlier EAN filter answering after a later one', async () => {
      await setup({ idSharing: 1 });
      const [earlier, later] = holdAnswers(2);

      component.lazyLoad({
        first: 0,
        rows: 10,
        filters: { EAN: { value: 'EAN-O', matchMode: 'contains' } },
      });
      component.lazyLoad({
        first: 0,
        rows: 10,
        filters: { EAN: { value: 'EAN-NEW', matchMode: 'contains' } },
      });
      later.next(paginated(NEW_ROWS));
      earlier.next(paginated(OLD_ROWS));

      expect(component.meters()).toEqual(NEW_ROWS);
      expect(component.loading()).toBe(false);
      OLD_ROWS.forEach((m) => expect(component.isSelected(m.EAN)).toBe(false));
    });

    it('shows no message for a late error of a dropped load, and leaves the list alone', async () => {
      await setup({ idSharing: 1 });
      const [first, second] = holdAnswers(2);

      component.onDateChange(new Date(2025, 0, 1));
      component.onDateChange(new Date(2025, 0, 2));
      first.error(
        new HttpErrorResponse({ status: 500, error: { data: 'Too late', error_code: 3061 } }),
      );

      expect(errorHandlerSpy.handleError).not.toHaveBeenCalled();
      expect(component.loading()).toBe(true);

      second.next(paginated(NEW_ROWS));
      expectOnlyNewRows();
    });

    it('ends with the second of two loads answered from cache', async () => {
      await setup({ idSharing: 1 });
      serviceSpy.getSharingOperationMetersList
        .mockReturnValueOnce(of(paginated(OLD_ROWS)))
        .mockReturnValueOnce(of(paginated(NEW_ROWS)));

      component.lazyLoad({ first: 10, rows: 10 });
      component.lazyLoad({ first: 20, rows: 10 });

      expect(component.meters()).toEqual(NEW_ROWS);
      expect(component.loading()).toBe(false);
    });

    it('shows the list at opening, when the table asks again for the request in flight', async () => {
      // The table's first lazy load repeats ngOnInit's query, and cachedGet hands both calls the
      // same request in flight (shareReplay): dropping the first subscription loses nothing.
      const inFlight: Answer = new Subject();
      await setup({ idSharing: 1 }, inFlight.pipe(shareReplay(1)));

      component.lazyLoad({ first: 0, rows: 10 });
      inFlight.next(paginated(defaultMeters));

      expect(serviceSpy.getSharingOperationMetersList).toHaveBeenCalledTimes(2);
      expect(component.meters()).toEqual(defaultMeters);
      expect(component.selectedEans()).toEqual(new Set([CONSUMER_A.EAN, CONSUMER_B.EAN]));
      expect(component.loading()).toBe(false);
    });
  });
});
