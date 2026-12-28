import { NO_ERRORS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, Router } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { DialogService, DynamicDialogRef } from 'primeng/dynamicdialog';
import { Observable, Subject, of, throwError } from 'rxjs';
import { vi } from 'vitest';

import { MeterView } from './meter-view';
import { MeterService } from '../../../../shared/services/meter.service';
import { SnackbarNotification } from '../../../../shared/services-ui/snackbar.notifcation.service';
import { ApiResponse } from '../../../../core/dtos/api.response';
import { MetersDataDTO, MetersDTO } from '../../../../shared/dtos/meter.dtos';
import { AddressDTO } from '../../../../shared/dtos/address.dtos';
import {
  ClientType,
  InjectionStatus,
  MeterDataStatus,
  MeterRate,
  PhaseCategory,
  ProductionChain,
  ReadingFrequency,
  TarifGroup,
} from '../../../../shared/types/meter.types';
import { MeterUpdate } from '../meter-update/meter-update';
import { MeterDataUpdate } from '../meter-data-update/meter-data-update';
import { COMPLETION_SKIPPED } from '../meter-form';
import { MeterDeactivation } from '../meter-deactivation/meter-deactivation';
import { RecordDateDialog } from '../../../../shared/components/record-date-dialog/record-date-dialog';
import { ERROR_TYPE, VALIDATION_TYPE } from '../../../../core/dtos/notification';
import { HttpErrorResponse } from '@angular/common/http';
import { Confirmation, ConfirmationService } from 'primeng/api';
import { BackArrow } from '../../../../layout/back-arrow/back-arrow';
import { MeterDataView } from './meter-data-view/meter-data-view';
import { Tab, TabList, TabPanel, TabPanels, Tabs } from 'primeng/tabs';
import { MeterConsumptionChart } from './meter-consumption-chart/meter-consumption-chart';
import { CommunityServicesStore } from '../../../../core/services/community-services.store';
import { RegulatoryStatusService } from '../../../../shared/services/regulatory-status.service';
import {
  RegulatoryStatus,
  RegulatorySubjectType,
} from '../../../../shared/dtos/regulatory-status.dtos';
import { provideRegulatoryTesting } from '../../../../shared/components/regulatory-badge/regulatory-testing';

// ── Helpers ────────────────────────────────────────────────────────

function buildAddress(overrides: Partial<AddressDTO> = {}): AddressDTO {
  return {
    id: 1,
    street: 'Main St',
    number: '42',
    postcode: '1000',
    city: 'Brussels',
    ...overrides,
  };
}

function buildMeterData(overrides: Partial<MetersDataDTO> = {}): MetersDataDTO {
  return {
    id: 1,
    description: 'Current config',
    sampling_power: 10,
    status: MeterDataStatus.ACTIVE,
    amperage: 25,
    rate: MeterRate.SIMPLE,
    client_type: ClientType.RESIDENTIAL,
    start_date: '2024-01-01',
    injection_status: InjectionStatus.NONE,
    production_chain: ProductionChain.PHOTOVOLTAIC,
    totalGenerating_capacity: 5,
    grd: 'ORES',
    ...overrides,
  };
}

function buildMeter(overrides: Partial<MetersDTO> = {}): MetersDTO {
  return {
    EAN: '541449000000000001',
    meter_number: 'M001',
    address: buildAddress(),
    tarif_group: TarifGroup.LOW_TENSION,
    phases_number: PhaseCategory.SINGLE,
    reading_frequency: ReadingFrequency.MONTHLY,
    meter_data: buildMeterData(),
    meter_data_history: [
      buildMeterData({
        id: 2,
        status: MeterDataStatus.INACTIVE,
        start_date: '2023-01-01',
        end_date: '2023-12-31',
      }),
    ],
    futur_meter_data: [
      buildMeterData({
        id: 3,
        start_date: '2025-01-01',
      }),
    ],
    ...overrides,
  };
}

// ── Test Suite ─────────────────────────────────────────────────────

describe('MeterView', () => {
  let component: MeterView;
  let fixture: ComponentFixture<MeterView>;

  let meterServiceSpy: {
    getMeter: ReturnType<typeof vi.fn>;
    deleteFutureMeterData: ReturnType<typeof vi.fn>;
  };
  let routerSpy: {
    navigate: ReturnType<typeof vi.fn>;
    events: Observable<unknown>;
    createUrlTree: ReturnType<typeof vi.fn>;
    serializeUrl: ReturnType<typeof vi.fn>;
  };
  let snackbarSpy: { openSnackBar: ReturnType<typeof vi.fn> };
  let dialogServiceSpy: { open: ReturnType<typeof vi.fn> };
  let activatedRouteMock: { snapshot: { paramMap: ReturnType<typeof convertToParamMap> } };

  async function createComponent(preInitFn?: () => void): Promise<void> {
    fixture = TestBed.createComponent(MeterView);
    component = fixture.componentInstance;
    if (preInitFn) {
      preInitFn();
    }
    component.ngOnInit();
    await fixture.whenStable();
  }

  beforeEach(async () => {
    activatedRouteMock = { snapshot: { paramMap: convertToParamMap({ id: '42' }) } };

    meterServiceSpy = {
      getMeter: vi.fn().mockReturnValue(of(new ApiResponse<MetersDTO>(buildMeter()))),
      deleteFutureMeterData: vi.fn().mockReturnValue(of(new ApiResponse('success'))),
    };

    routerSpy = {
      navigate: vi.fn().mockResolvedValue(true),
      // RouterLink subscribes to `events` and calls `createUrlTree`/`serializeUrl`
      // on init; the templates now carry real cross-module links.
      events: of(),
      createUrlTree: vi.fn().mockReturnValue({}),
      serializeUrl: vi.fn().mockReturnValue(''),
    };
    snackbarSpy = { openSnackBar: vi.fn() };
    dialogServiceSpy = { open: vi.fn() };

    await TestBed.configureTestingModule({
      imports: [MeterView, TranslateModule.forRoot()],
      providers: [
        ...provideRegulatoryTesting(),
        { provide: MeterService, useValue: meterServiceSpy },
        { provide: Router, useValue: routerSpy },
        { provide: SnackbarNotification, useValue: snackbarSpy },
        { provide: ActivatedRoute, useValue: activatedRouteMock },
      ],
    })
      .overrideComponent(MeterView, {
        remove: {
          imports: [
            BackArrow,
            MeterDataView,
            Tabs,
            TabList,
            Tab,
            TabPanels,
            TabPanel,
            MeterConsumptionChart,
          ],
          providers: [DialogService],
        },
        add: {
          providers: [{ provide: DialogService, useValue: dialogServiceSpy }],
          schemas: [NO_ERRORS_SCHEMA],
        },
      })
      .compileComponents();

    vi.spyOn(TestBed.inject(TranslateService), 'instant').mockImplementation(
      (key: string | string[]) =>
        Array.isArray(key)
          ? key.reduce<Record<string, string>>((acc, k) => ({ ...acc, [k]: k }), {})
          : key,
    );
  });

  // ── 1. Creation & Init ────────────────────────────────────────────

  describe('Creation & Init', () => {
    it('should create', async () => {
      await createComponent();
      expect(component).toBeTruthy();
    });

    it('should call getMeter on init with route id', async () => {
      await createComponent();
      expect(meterServiceSpy.getMeter).toHaveBeenCalledWith('42');
    });

    it('should navigate away when route has no id', async () => {
      activatedRouteMock.snapshot.paramMap = convertToParamMap({});
      await createComponent();
      // Was `/members/meter`, which resolved to MemberView with id = 'meter';
      // that becomes NaN and requests `/members/NaN`. The meters list is the
      // meaningful fallback for a meter route with no id.
      expect(routerSpy.navigate).toHaveBeenCalledWith(['/meters']);
    });

    it('should set isLoading then clear after getMeter response', async () => {
      await createComponent();
      expect(component.isLoading()).toBe(false);
      expect(component.meter()).toBeTruthy();
    });

    it('should set hasError on getMeter error', async () => {
      meterServiceSpy.getMeter.mockReturnValue(throwError(() => new Error('fail')));
      await createComponent();
      expect(component.hasError()).toBe(true);
      expect(component.isLoading()).toBe(false);
    });

    it('should set hasError when response is falsy', async () => {
      meterServiceSpy.getMeter.mockReturnValue(of(null));
      await createComponent();
      expect(component.hasError()).toBe(true);
    });
  });

  // ── 2. Computed Signals ───────────────────────────────────────────

  describe('Computed signals', () => {
    it('hasMeterData returns true when meter has meter_data', async () => {
      await createComponent();
      expect(component.hasMeterData()).toBe(true);
    });

    it('hasMeterData returns false when meter has no meter_data', async () => {
      meterServiceSpy.getMeter.mockReturnValue(
        of(new ApiResponse<MetersDTO>(buildMeter({ meter_data: undefined }))),
      );
      await createComponent();
      expect(component.hasMeterData()).toBe(false);
    });

    it('hasHistory returns true when meter has history', async () => {
      await createComponent();
      expect(component.hasHistory()).toBe(true);
    });

    it('hasHistory returns false when meter has no history', async () => {
      meterServiceSpy.getMeter.mockReturnValue(
        of(new ApiResponse<MetersDTO>(buildMeter({ meter_data_history: [] }))),
      );
      await createComponent();
      expect(component.hasHistory()).toBe(false);
    });

    it('hasFutureData returns true when meter has future data', async () => {
      await createComponent();
      expect(component.hasFutureData()).toBe(true);
    });

    it('hasFutureData returns false when meter has no future data', async () => {
      meterServiceSpy.getMeter.mockReturnValue(
        of(new ApiResponse<MetersDTO>(buildMeter({ futur_meter_data: [] }))),
      );
      await createComponent();
      expect(component.hasFutureData()).toBe(false);
    });

    it('currentStatus returns the status of meter_data', async () => {
      await createComponent();
      expect(component.currentStatus()).toBe(MeterDataStatus.ACTIVE);
    });

    it('currentStatus returns undefined when no meter_data', async () => {
      meterServiceSpy.getMeter.mockReturnValue(
        of(new ApiResponse<MetersDTO>(buildMeter({ meter_data: undefined }))),
      );
      await createComponent();
      expect(component.currentStatus()).toBeUndefined();
    });
  });

  // ── 3. Translation Categories ────────────────────────────────────

  describe('Translation categories', () => {
    it('should populate all translation map signals', async () => {
      await createComponent();
      expect(component.productionChainMap().length).toBeGreaterThan(0);
      expect(component.rateMap().length).toBeGreaterThan(0);
      expect(component.clientTypeMap().length).toBeGreaterThan(0);
      expect(component.injectionStatusMap().length).toBeGreaterThan(0);
      expect(component.readingFrequencyMap().length).toBeGreaterThan(0);
      expect(component.phasesNumberMap().length).toBeGreaterThan(0);
      expect(component.tarifGroupMap().length).toBeGreaterThan(0);
    });

    it('productionChainMap has correct length', async () => {
      await createComponent();
      // empty string + 8 production chain values
      expect(component.productionChainMap().length).toBe(9);
    });

    it('rateMap has correct length', async () => {
      await createComponent();
      // empty string + 3 rate values
      expect(component.rateMap().length).toBe(4);
    });

    it('clientTypeMap has correct length', async () => {
      await createComponent();
      // empty string + 3 client type values
      expect(component.clientTypeMap().length).toBe(4);
    });

    it('injectionStatusMap has correct length', async () => {
      await createComponent();
      // empty string + 5 injection status values
      expect(component.injectionStatusMap().length).toBe(6);
    });

    it('readingFrequencyMap has correct length', async () => {
      await createComponent();
      // empty string + 2 reading frequency values
      expect(component.readingFrequencyMap().length).toBe(3);
    });

    it('phasesNumberMap has correct length', async () => {
      await createComponent();
      // empty string + 2 phase values
      expect(component.phasesNumberMap().length).toBe(3);
    });

    it('tarifGroupMap has correct length', async () => {
      await createComponent();
      // empty string + 2 tarif group values
      expect(component.tarifGroupMap().length).toBe(3);
    });
  });

  // ── 4. Dialog Operations ─────────────────────────────────────────

  describe('Dialog operations', () => {
    let dialogCloseSubject: Subject<unknown>;

    beforeEach(async () => {
      dialogCloseSubject = new Subject();
      dialogServiceSpy.open.mockReturnValue({
        onClose: dialogCloseSubject.asObservable(),
        destroy: vi.fn(),
      } as unknown as DynamicDialogRef);

      await createComponent();
    });

    describe('toModify', () => {
      it('should open MeterUpdate dialog', () => {
        component.toModify();
        expect(dialogServiceSpy.open).toHaveBeenCalledWith(
          MeterUpdate,
          expect.objectContaining({
            modal: true,
            styleClass: 'responsive-dialog',
            data: { meter: component.meter(), complete: [] },
          }),
        );
      });

      it('should show snackbar and refresh on dialog close with response', () => {
        component.toModify();
        meterServiceSpy.getMeter.mockClear();
        dialogCloseSubject.next(true);
        expect(snackbarSpy.openSnackBar).toHaveBeenCalledWith(
          'METER.FULL.METER_MODIFIED_SUCCESS_LABEL',
          VALIDATION_TYPE,
        );
        expect(meterServiceSpy.getMeter).toHaveBeenCalled();
      });

      it('should not show snackbar when dialog is dismissed', () => {
        component.toModify();
        dialogCloseSubject.next(undefined);
        expect(snackbarSpy.openSnackBar).not.toHaveBeenCalled();
      });
    });

    describe('toUpdate', () => {
      it('should open MeterDataUpdate dialog', () => {
        component.meter.set(buildMeter({ futur_meter_data: [] }));
        component.toUpdate();
        expect(dialogServiceSpy.open).toHaveBeenCalledWith(
          MeterDataUpdate,
          expect.objectContaining({
            modal: true,
            styleClass: 'responsive-dialog',
            data: {
              id: buildMeter().EAN,
              meterData: component.meter()?.meter_data,
              meter: component.meter(),
              statusDrivenByProcedure: false,
              pointAt: [],
            },
          }),
        );
      });

      it('should start from the last planned record, which the new one follows', () => {
        const planned = [
          buildMeterData({ id: 4, start_date: '2099-06-01' }),
          buildMeterData({ id: 3, start_date: '2099-03-01', end_date: '2099-05-31' }),
        ];
        component.meter.set(buildMeter({ futur_meter_data: planned }));
        component.toUpdate();
        const { data } = dialogServiceSpy.open.mock.calls[0][1] as { data: { meterData: unknown } };
        expect(data.meterData).toBe(planned[0]);
      });

      it('should no-op if meter is undefined', () => {
        component['meter'].set(undefined);
        component.toUpdate();
        expect(dialogServiceSpy.open).not.toHaveBeenCalled();
      });

      it('should show snackbar and refresh on dialog close with response', () => {
        component.toUpdate();
        meterServiceSpy.getMeter.mockClear();
        dialogCloseSubject.next(true);
        expect(snackbarSpy.openSnackBar).toHaveBeenCalledWith(
          'METER.FULL.METER_DATA_UPDATE_SUCCESS_LABEL',
          VALIDATION_TYPE,
        );
        expect(meterServiceSpy.getMeter).toHaveBeenCalled();
      });

      it('should not show snackbar when dialog is dismissed', () => {
        component.toUpdate();
        dialogCloseSubject.next(undefined);
        expect(snackbarSpy.openSnackBar).not.toHaveBeenCalled();
      });
    });

    describe('toDeactivate', () => {
      it('should open MeterDeactivation dialog', () => {
        component.toDeactivate();
        expect(dialogServiceSpy.open).toHaveBeenCalledWith(
          MeterDeactivation,
          expect.objectContaining({
            modal: true,
            data: { ean: buildMeter().EAN, meter: component.meter() },
          }),
        );
      });

      it('should no-op if meter is undefined', () => {
        component['meter'].set(undefined);
        component.toDeactivate();
        expect(dialogServiceSpy.open).not.toHaveBeenCalled();
      });

      it('should show snackbar and refresh on dialog close with response', () => {
        component.toDeactivate();
        meterServiceSpy.getMeter.mockClear();
        dialogCloseSubject.next(true);
        expect(snackbarSpy.openSnackBar).toHaveBeenCalledWith(
          'METER.FULL.METER_DEACTIVATED_SUCCESS_LABEL',
          VALIDATION_TYPE,
        );
        expect(meterServiceSpy.getMeter).toHaveBeenCalled();
      });

      it('should not show snackbar when dialog is dismissed', () => {
        component.toDeactivate();
        dialogCloseSubject.next(undefined);
        expect(snackbarSpy.openSnackBar).not.toHaveBeenCalled();
      });
    });
  });

  // ── 4a. The start of a record that has started ────────────────────

  describe('correcting a start date', () => {
    const button = (which: string): HTMLElement | null =>
      (fixture.nativeElement as HTMLElement).querySelector(
        `[data-testid="meter-view__btn--correct-start-${which}"]`,
      );
    let dialogClose$: Subject<unknown>;

    beforeEach(async () => {
      await createComponent();
      dialogClose$ = new Subject();
      dialogServiceSpy.open.mockReturnValue({ onClose: dialogClose$ } as never);
    });

    it('is offered on the current record, and on the past one selected', () => {
      expect(button('current')).toBeTruthy();
      expect(button('history')).toBeNull();
      component.historySelected.set(component.meter()?.meter_data_history?.[0]);
      fixture.detectChanges();
      expect(button('history')).toBeTruthy();
    });

    it('opens on the record, within the whole timeline', () => {
      component.toCorrectStart(component.meter()?.meter_data);
      expect(dialogServiceSpy.open).toHaveBeenCalledWith(
        RecordDateDialog,
        expect.objectContaining({
          header: 'METER.FULL.CORRECT_START_LABEL',
          data: {
            ean: buildMeter().EAN,
            id_meter_data: 1,
            start_date: '2024-01-01',
            end_date: undefined,
            meter: component.meter(),
            notices: [],
          },
        }),
      );
    });

    it('warns of an entry already sent, though the meter has no record still to come', () => {
      const waiting = {
        ...buildMeterData({ status: MeterDataStatus.WAITING_GRD }),
        sharing_operation: { id: 2, name: 'Op', type: 1 },
      } as MetersDataDTO;
      component.meter.set(buildMeter({ meter_data: waiting, meter_data_history: [] }));
      TestBed.inject(CommunityServicesStore).canReach = () => true;
      const status = vi.spyOn(TestBed.inject(RegulatoryStatusService), 'status').mockReturnValue(
        of({
          data: [{ id_sharing_operation: 2, regulatory_status: RegulatoryStatus.PENDING_GRD }],
        }) as never,
      );

      component.toCorrectStart(waiting);

      expect(status).toHaveBeenCalledWith({
        subject_type: RegulatorySubjectType.METER,
        subject_ref: buildMeter().EAN,
        date: '2024-01-01',
      });
      const { data } = dialogServiceSpy.open.mock.calls[0][1] as { data: { notices: unknown } };
      expect(data.notices).toEqual([{ key: 'METER.UPDATE_DATA.NOTIFIED_ENTRY', date: null }]);
    });

    it('opens all the same when the statuses cannot be read', () => {
      TestBed.inject(CommunityServicesStore).canReach = () => true;
      vi.spyOn(TestBed.inject(RegulatoryStatusService), 'status').mockReturnValue(
        throwError(() => new Error('down')),
      );
      component.toCorrectStart(component.meter()?.meter_data);
      expect(dialogServiceSpy.open).toHaveBeenCalledOnce();
    });

    it('reloads the meter once saved, the past record still selected as it now is', () => {
      const past = component.meter()?.meter_data_history?.[0];
      component.historySelected.set(past);
      component.toCorrectStart(past);
      const moved = buildMeterData({ id: 2, start_date: '2022-06-01', end_date: '2023-12-31' });
      meterServiceSpy.getMeter.mockReturnValue(
        of(new ApiResponse<MetersDTO>(buildMeter({ meter_data_history: [moved] }))),
      );

      dialogClose$.next(true);

      expect(component.historySelected()).toEqual(moved);
      expect(snackbarSpy.openSnackBar).toHaveBeenCalledWith(
        'METER.FULL.CORRECT_START_SUCCESS_LABEL',
        VALIDATION_TYPE,
      );
    });

    it('does nothing when dismissed', () => {
      component.toCorrectStart(component.meter()?.meter_data);
      meterServiceSpy.getMeter.mockClear();
      dialogClose$.next(undefined);
      expect(meterServiceSpy.getMeter).not.toHaveBeenCalled();
      expect(snackbarSpy.openSnackBar).not.toHaveBeenCalled();
    });
  });

  // ── 4b. The records still to come ─────────────────────────────────

  describe('future records', () => {
    const march = buildMeterData({ id: 3, start_date: '2099-03-01', end_date: '2099-05-31' });
    const june = buildMeterData({ id: 4, start_date: '2099-06-01' });
    let confirm: ReturnType<typeof vi.fn>;
    let dialogClose$: Subject<unknown>;

    async function open(meter: MetersDTO): Promise<void> {
      meterServiceSpy.getMeter.mockReturnValue(of(new ApiResponse<MetersDTO>(meter)));
      await createComponent();
      const service = fixture.debugElement.injector.get(ConfirmationService);
      confirm = vi.spyOn(service, 'confirm').mockReturnValue(service) as never;
      dialogClose$ = new Subject();
      dialogServiceSpy.open.mockReturnValue({ onClose: dialogClose$ } as never);
    }
    const asked = (): Confirmation => confirm.mock.calls[0][0] as Confirmation;

    it('selects the only one, and leaves the choice between several', async () => {
      await open(buildMeter({ futur_meter_data: [june] }));
      expect(component.futureSelected()).toEqual(june);
    });

    it('asks to choose between several', async () => {
      await open(buildMeter({ futur_meter_data: [march, june] }));
      expect(component.futureSelected()).toBeUndefined();
    });

    it('edits the selected one in place, then shows it as it was saved', async () => {
      await open(buildMeter({ futur_meter_data: [march, june] }));
      component.futureSelected.set(march);

      component.toEditFuture();

      expect(dialogServiceSpy.open).toHaveBeenCalledWith(
        MeterDataUpdate,
        expect.objectContaining({
          header: 'METER.FULL.FUTURE.EDIT_HEADER',
          data: {
            id: buildMeter().EAN,
            meterData: march,
            meter: component.meter(),
            editFuture: true,
            statusDrivenByProcedure: false,
            notices: [],
            pointAt: [],
          },
        }),
      );
      const moved = { ...march, start_date: '2099-04-01' };
      meterServiceSpy.getMeter.mockReturnValue(
        of(new ApiResponse<MetersDTO>(buildMeter({ futur_meter_data: [moved, june] }))),
      );
      dialogClose$.next(true);
      expect(component.futureSelected()).toEqual(moved);
      expect(snackbarSpy.openSnackBar).toHaveBeenCalledWith(
        'METER.FULL.FUTURE.EDIT_SUCCESS_LABEL',
        VALIDATION_TYPE,
      );
    });

    it('warns when the procedure of the operation it enters is already sent', async () => {
      const entering = { ...june, sharing_operation: { id: 2, name: 'Op', type: 1 } };
      TestBed.inject(CommunityServicesStore).canReach = () => true;
      vi.spyOn(TestBed.inject(RegulatoryStatusService), 'status').mockReturnValue(
        of({
          data: [
            {
              id_sharing_operation: 2,
              subject_type: RegulatorySubjectType.METER,
              subject_ref: buildMeter().EAN,
              regulatory_status: RegulatoryStatus.AUTHORIZED,
              valid_from: '2099-05-01',
            },
          ],
        }) as never,
      );
      await open(buildMeter({ futur_meter_data: [entering as MetersDataDTO] }));

      component.toEditFuture();

      const { data } = dialogServiceSpy.open.mock.calls[0][1] as {
        data: { notices: unknown; statusDrivenByProcedure: boolean };
      };
      expect(data.notices).toEqual([
        { key: 'METER.UPDATE_DATA.NOTIFIED_ENTRY_DATED', date: '2099-05-01' },
      ]);
      expect(data.statusDrivenByProcedure).toBe(true);
    });

    it('warns of a comeback already sent, while the badge says the meter is there today', async () => {
      // In operation 2 today, out from March, back in June: two stays, the comeback sent.
      const ean = buildMeter().EAN;
      const row = (regulatory_status: RegulatoryStatus, valid_from: string, valid_to?: string) => ({
        id_sharing_operation: 2,
        subject_type: RegulatorySubjectType.METER,
        subject_ref: ean,
        regulatory_status,
        valid_from,
        valid_to: valid_to ?? null,
      });
      const now = row(RegulatoryStatus.LEAVING, '2024-01-01', '2099-02-28');
      const comeback = row(RegulatoryStatus.PENDING_GRD, '2099-06-01');
      const inOperation = { sharing_operation: { id: 2, name: 'Op', type: 1 } };
      TestBed.inject(CommunityServicesStore).canReach = () => true;
      // As crm-backend reads: the stay covering the day, today when none is given. Out in between,
      // it answers the comeback, live and to come: a wrong day would show.
      const status = vi
        .spyOn(TestBed.inject(RegulatoryStatusService), 'status')
        .mockImplementation(
          ({ date }) => of({ data: [date && date > '2099-02-28' ? comeback : now] }) as never,
        );
      await open(
        buildMeter({
          meter_data: buildMeterData({ ...inOperation, end_date: '2099-02-28' } as never),
          futur_meter_data: [march, { ...june, ...inOperation } as MetersDataDTO],
        }),
      );
      expect(component.regulatoryState()?.regulatory_status).toBe(RegulatoryStatus.LEAVING);

      const notices = (record: MetersDataDTO): unknown => {
        component.futureSelected.set(record);
        dialogServiceSpy.open.mockClear();
        component.toEditFuture();
        return (dialogServiceSpy.open.mock.calls[0][1] as { data: { notices: unknown } }).data
          .notices;
      };
      const [exit, entry] = component.meter()?.futur_meter_data ?? [];
      expect(notices(entry)).toEqual([
        { key: 'METER.UPDATE_DATA.NOTIFIED_ENTRY_DATED', date: '2099-06-01' },
      ]);
      // The exit is about the stay it ends: read on its last day, the eve of the record.
      expect(notices(exit)).toEqual([{ key: 'METER.UPDATE_DATA.PENDING_EXIT', date: null }]);
      expect(status).toHaveBeenLastCalledWith(expect.objectContaining({ date: '2099-02-28' }));
    });

    it('warns when it leaves an operation the meter is authorised in, its exit planned', async () => {
      const authorised = buildMeterData({
        sharing_operation: { id: 2, name: 'Op', type: 1 },
      } as Partial<MetersDataDTO>);
      TestBed.inject(CommunityServicesStore).canReach = () => true;
      vi.spyOn(TestBed.inject(RegulatoryStatusService), 'status').mockReturnValue(
        of({
          data: [
            {
              id_sharing_operation: 2,
              subject_type: RegulatorySubjectType.METER,
              subject_ref: buildMeter().EAN,
              regulatory_status: RegulatoryStatus.AUTHORIZED,
              valid_from: '2099-05-01',
              valid_to: '2099-05-31',
            },
          ],
        }) as never,
      );
      await open(buildMeter({ meter_data: authorised, futur_meter_data: [june] }));

      component.toEditFuture();

      const { data } = dialogServiceSpy.open.mock.calls[0][1] as { data: { notices: unknown } };
      expect(data.notices).toEqual([{ key: 'METER.UPDATE_DATA.PENDING_EXIT', date: null }]);
    });

    it('deletes the selected one once confirmed, reopening the previous record', async () => {
      await open(buildMeter({ futur_meter_data: [june] }));

      component.toDeleteFuture();
      expect(asked().message).toBe('METER.FULL.FUTURE.DELETE_MESSAGE');
      expect(meterServiceSpy.deleteFutureMeterData).not.toHaveBeenCalled();

      meterServiceSpy.getMeter.mockReturnValue(
        of(new ApiResponse<MetersDTO>(buildMeter({ futur_meter_data: [] }))),
      );
      asked().accept?.();
      expect(meterServiceSpy.deleteFutureMeterData).toHaveBeenCalledWith(buildMeter().EAN, {
        id_meter_data: june.id,
        active_previous_meter_data: true,
      });
      expect(component.futureSelected()).toBeUndefined();
      expect(component.hasFutureData()).toBe(false);
    });

    it('says the meter stays without configuration when nothing comes before', async () => {
      await open(
        buildMeter({
          meter_data: undefined,
          meter_data_history: [],
          futur_meter_data: [march, june],
        }),
      );
      component.futureSelected.set(march);
      component.toDeleteFuture();
      expect(asked().message).toBe('METER.FULL.FUTURE.DELETE_FIRST_MESSAGE');
    });

    it("does not offer to delete the meter's only record", async () => {
      await open(
        buildMeter({ meter_data: undefined, meter_data_history: [], futur_meter_data: [june] }),
      );
      expect(component.canDeleteFuture()).toBe(false);
      component.toDeleteFuture();
      expect(confirm).not.toHaveBeenCalled();
    });

    it("shows the server's message when the deletion is refused", async () => {
      const message = 'This record has already started';
      meterServiceSpy.deleteFutureMeterData.mockReturnValue(
        throwError(
          () => new HttpErrorResponse({ status: 400, error: { data: message, error_code: 60016 } }),
        ),
      );
      await open(buildMeter({ futur_meter_data: [june] }));
      component.toDeleteFuture();
      asked().accept?.();
      expect(snackbarSpy.openSnackBar).toHaveBeenCalledWith(message, ERROR_TYPE);
    });
  });

  // ── 5. getFullMeter ──────────────────────────────────────────────

  describe('getFullMeter', () => {
    it('should not set isLoading when showLoading is false', async () => {
      await createComponent();
      component['isLoading'].set(false);
      meterServiceSpy.getMeter.mockReturnValue(of(new ApiResponse<MetersDTO>(buildMeter())));
      component.getFullMeter(false);
      // isLoading should remain false throughout since showLoading=false
      expect(component.isLoading()).toBe(false);
    });

    it('should update meter signal on success', async () => {
      await createComponent();
      const newMeter = buildMeter({ meter_number: 'M999' });
      meterServiceSpy.getMeter.mockReturnValue(of(new ApiResponse<MetersDTO>(newMeter)));
      component.getFullMeter();
      expect(component.meter()?.meter_number).toBe('M999');
    });
  });

  // ── Period select labels ─────────────────────────────────────────

  // The history and future selects used to take the meter-data periods
  // themselves, so PrimeNG named them (aria-label) "[object Object]".
  describe('period select labels', () => {
    function periodSelect(kind: 'history' | 'future'): HTMLElement {
      return (fixture.nativeElement as HTMLElement).querySelector(
        `[data-testid="meter-view__select--${kind}-period"]`,
      ) as HTMLElement;
    }

    beforeEach(async () => {
      await createComponent();
    });

    it('should label each period with its dates, keeping the period as the value', () => {
      const meter = component.meter();
      expect(component.historyOptions()).toEqual([
        { label: '01/01/2023 - 31/12/2023', value: meter?.meter_data_history?.[0] },
      ]);
      expect(component.futureOptions()).toEqual([
        { label: '01/01/2025', value: meter?.futur_meter_data?.[0] },
      ]);
    });

    it('should name the selected periods by their dates, in the aria-label and the display', async () => {
      component.historySelected.set(component.meter()?.meter_data_history?.[0]);
      component.futureSelected.set(component.meter()?.futur_meter_data?.[0]);
      await fixture.whenStable();

      const history = periodSelect('history');
      expect(history.querySelector('[role="combobox"]')?.getAttribute('aria-label')).toBe(
        '01/01/2023 - 31/12/2023',
      );
      expect(history.querySelector('.text-sm')?.textContent?.trim()).toBe(
        '01/01/2023 - 31/12/2023',
      );

      const future = periodSelect('future');
      expect(future.querySelector('[role="combobox"]')?.getAttribute('aria-label')).toBe(
        '01/01/2025',
      );
      expect(future.querySelector('.text-sm')?.textContent?.trim()).toBe('01/01/2025');
    });
  });

  // ── Missing fields: the banner and the way to complete ──
  describe('a meter that lacks a field', () => {
    let dialogClose$: Subject<unknown>;

    async function open(meter: MetersDTO): Promise<void> {
      meterServiceSpy.getMeter.mockReturnValue(of(new ApiResponse<MetersDTO>(meter)));
      await createComponent();
      dialogClose$ = new Subject();
      dialogServiceSpy.open.mockReturnValue({ onClose: dialogClose$ } as never);
      fixture.detectChanges();
    }

    const banner = (): HTMLElement | null =>
      (fixture.nativeElement as HTMLElement).querySelector(
        '[data-testid="meter-view__banner--missing-fields"]',
      );
    const openedWith = (): { data: Record<string, unknown>; header: string } =>
      dialogServiceSpy.open.mock.calls[0][1] as { data: Record<string, unknown>; header: string };

    it('names what is missing, with the labels of the fields', async () => {
      await open(buildMeter({ missing_fields: ['address', 'grd'] }));

      expect(banner()).not.toBeNull();
      expect(component['missingFieldLabels']()).toEqual([
        'METER.FIELDS.ADDRESS',
        'METER.FIELDS.GRD',
      ]);
    });

    it('shows no banner on a complete meter', async () => {
      await open(buildMeter({ missing_fields: [] }));

      expect(component['missingFieldLabels']()).toEqual([]);
      expect(
        banner()?.querySelector('[data-testid="missing-fields-banner__message"]') ?? null,
      ).toBeNull();
    });

    it("opens the meter's own form first, on its missing fields", async () => {
      await open(
        buildMeter({
          address: null,
          meter_number: null,
          missing_fields: ['address', 'meter_number', 'grd'],
        }),
      );

      component['completeRecord']();

      expect(dialogServiceSpy.open.mock.calls[0][0]).toBe(MeterUpdate);
      expect(openedWith().data['complete']).toEqual(['address', 'meter_number']);
      expect(openedWith().header).toBe('METER.FULL.COMPLETE_HEADER');
    });

    it('then the form of the record in force, filled in place', async () => {
      const meter = buildMeter({ missing_fields: ['grd', 'holder'] });
      await open(meter);

      component['completeRecord']();

      expect(dialogServiceSpy.open.mock.calls[0][0]).toBe(MeterDataUpdate);
      expect(openedWith().data).toEqual(
        expect.objectContaining({ meterData: meter.meter_data, complete: ['grd'] }),
      );
    });

    it('leads a missing holder to the dated update, pointed at', async () => {
      await open(buildMeter({ futur_meter_data: [], missing_fields: ['holder'] }));

      component['completeRecord']();

      expect(dialogServiceSpy.open.mock.calls[0][0]).toBe(MeterDataUpdate);
      expect(openedWith().data['pointAt']).toEqual(['holder']);
      expect(openedWith().data['complete']).toBeUndefined();
      expect(openedWith().data['editFuture']).toBeUndefined();
    });

    it('edits the first record in place when the meter has not started yet', async () => {
      const first = buildMeterData({ id: 9, start_date: '2099-03-01', member: undefined });
      await open(
        buildMeter({
          meter_data: undefined,
          meter_data_history: [],
          futur_meter_data: [first],
          missing_fields: ['holder'],
        }),
      );

      component['completeRecord']();

      expect(openedWith().data).toEqual(
        expect.objectContaining({ meterData: first, editFuture: true, pointAt: ['holder'] }),
      );
    });

    it('says, rather than points at, a holder the update cannot set before a planned change', async () => {
      const planned = buildMeterData({ id: 5, start_date: '2099-06-01', member: undefined });
      await open(buildMeter({ futur_meter_data: [planned], missing_fields: ['holder'] }));

      component['completeRecord']();

      // The form starts from the planned record, and its own message says it can only follow it.
      expect(openedWith().data['meterData']).toEqual(planned);
      expect(openedWith().data['pointAt']).toEqual([]);
    });

    it('chains the forms: skipping one opens the next, until the holder', async () => {
      const closes: Subject<unknown>[] = [];
      dialogServiceSpy.open.mockImplementation(() => {
        const close = new Subject<unknown>();
        closes.push(close);
        return { onClose: close } as never;
      });
      await open(
        buildMeter({
          meter_number: null,
          futur_meter_data: [],
          missing_fields: ['meter_number', 'grd', 'holder'],
        }),
      );
      dialogServiceSpy.open.mockImplementation(() => {
        const close = new Subject<unknown>();
        closes.push(close);
        return { onClose: close } as never;
      });
      meterServiceSpy.getMeter.mockClear();

      component['completeRecord']();
      expect(dialogServiceSpy.open.mock.calls[0][0]).toBe(MeterUpdate);

      closes[0].next(COMPLETION_SKIPPED);
      expect(dialogServiceSpy.open.mock.calls[1][0]).toBe(MeterDataUpdate);
      expect(
        (dialogServiceSpy.open.mock.calls[1][1] as { data: { complete: unknown } }).data.complete,
      ).toEqual(['grd']);

      closes[1].next(true);
      expect(dialogServiceSpy.open.mock.calls[2][0]).toBe(MeterDataUpdate);
      expect(
        (dialogServiceSpy.open.mock.calls[2][1] as { data: { pointAt: unknown } }).data.pointAt,
      ).toEqual(['holder']);
      expect(meterServiceSpy.getMeter).not.toHaveBeenCalled();

      closes[2].next(undefined);
      // Closing the last form stops the chain; what was saved is announced, and the meter reloaded.
      expect(meterServiceSpy.getMeter).toHaveBeenCalledTimes(1);
      expect(snackbarSpy.openSnackBar).toHaveBeenCalledWith(
        'METER.FULL.COMPLETE_SUCCESS_LABEL',
        expect.anything(),
      );
    });

    it('reloads the meter when a completion dialog is closed after a refusal', async () => {
      await open(buildMeter({ missing_fields: ['grd'] }));
      component['completeRecord']();
      meterServiceSpy.getMeter.mockClear();

      dialogClose$.next(undefined);

      expect(meterServiceSpy.getMeter).toHaveBeenCalledTimes(1);
      expect(snackbarSpy.openSnackBar).not.toHaveBeenCalled();
    });

    it('reloads the meter once completed, so the banner follows', async () => {
      await open(buildMeter({ missing_fields: ['grd'] }));
      component['completeRecord']();
      meterServiceSpy.getMeter.mockClear();

      dialogClose$.next(true);

      expect(meterServiceSpy.getMeter).toHaveBeenCalled();
      expect(snackbarSpy.openSnackBar).toHaveBeenCalledWith(
        'METER.FULL.COMPLETE_SUCCESS_LABEL',
        expect.anything(),
      );
    });
  });
});
