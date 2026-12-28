import { HttpErrorResponse } from '@angular/common/http';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { DynamicDialogConfig, DynamicDialogRef } from 'primeng/dynamicdialog';
import { of, throwError } from 'rxjs';
import { vi } from 'vitest';

import { SharingOperationAddMeter } from './sharing-operation-add-meter';
import { SharingOperationService } from '../../../../shared/services/sharing_operation.service';
import { MeterService } from '../../../../shared/services/meter.service';
import { ErrorMessageHandler } from '../../../../shared/services-ui/error.message.handler';
import { ApiResponse, ApiResponsePaginated, Pagination } from '../../../../core/dtos/api.response';
import { PartialMeterDTO } from '../../../../shared/dtos/meter.dtos';
import { MeterDataStatus } from '../../../../shared/types/meter.types';
import { AddressDTO } from '../../../../shared/dtos/address.dtos';
import {
  AddMeterToSharingOperationDTO,
  SharingOperationDTO,
} from '../../../../shared/dtos/sharing_operation.dtos';
import { belgianToday } from '../../../../shared/utils/meter-timeline.utils';
import { SharingOperationType } from '../../../../shared/types/sharing_operation.types';

// ── Helpers ────────────────────────────────────────────────────

function buildAddress(overrides: Partial<AddressDTO> = {}): AddressDTO {
  return {
    id: 1,
    street: 'Rue de la Loi',
    number: '16',
    postcode: '1000',
    city: 'Brussels',
    ...overrides,
  };
}

function buildPartialMeter(overrides: Partial<PartialMeterDTO> = {}): PartialMeterDTO {
  return {
    EAN: '541449000000000001',
    meter_number: 'M001',
    address: buildAddress(),
    status: MeterDataStatus.ACTIVE,
    ...overrides,
  };
}

function buildPaginatedResponse(
  data: PartialMeterDTO[] = [],
  pagination: Pagination = new Pagination(1, 10, 0, 1),
): ApiResponsePaginated<PartialMeterDTO[] | string> {
  return new ApiResponsePaginated<PartialMeterDTO[] | string>(data, pagination);
}

// ── Test Suite ─────────────────────────────────────────────────

describe('SharingOperationAddMeter', () => {
  let component: SharingOperationAddMeter;
  let fixture: ComponentFixture<SharingOperationAddMeter>;

  let dialogConfigMock: { data: { id: number; operation?: SharingOperationDTO } };
  let dialogRefSpy: { close: ReturnType<typeof vi.fn> };
  let sharingOperationServiceSpy: { addMeterToSharing: ReturnType<typeof vi.fn> };
  let meterServiceSpy: { getMetersList: ReturnType<typeof vi.fn> };
  const errorHandlerSpy = { handleError: vi.fn() };

  async function createComponent(): Promise<void> {
    fixture = TestBed.createComponent(SharingOperationAddMeter);
    component = fixture.componentInstance;
    component.ngOnInit();
    await fixture.whenStable();
  }

  beforeEach(async () => {
    dialogConfigMock = { data: { id: 42 } };
    dialogRefSpy = { close: vi.fn() };
    sharingOperationServiceSpy = {
      addMeterToSharing: vi.fn().mockReturnValue(of(new ApiResponse('OK'))),
    };
    meterServiceSpy = {
      getMetersList: vi.fn().mockReturnValue(of(buildPaginatedResponse())),
    };

    await TestBed.configureTestingModule({
      imports: [SharingOperationAddMeter, TranslateModule.forRoot()],
      providers: [
        { provide: DynamicDialogConfig, useValue: dialogConfigMock },
        { provide: DynamicDialogRef, useValue: dialogRefSpy },
        { provide: SharingOperationService, useValue: sharingOperationServiceSpy },
        { provide: MeterService, useValue: meterServiceSpy },
      ],
      schemas: [NO_ERRORS_SCHEMA],
    })
      .overrideComponent(SharingOperationAddMeter, {
        remove: { providers: [ErrorMessageHandler] },
        add: { providers: [{ provide: ErrorMessageHandler, useValue: errorHandlerSpy }] },
      })
      .compileComponents();

    vi.spyOn(TestBed.inject(TranslateService), 'get').mockImplementation(
      (key: string | string[]) => {
        if (Array.isArray(key)) {
          const result = key.reduce<Record<string, string>>((acc, k) => ({ ...acc, [k]: k }), {});
          return of(result);
        }
        return of(key);
      },
    );
  });

  // ── 1. Creation & Init ──────────────────────────────────────────

  describe('creation & init', () => {
    it('should create the component', async () => {
      await createComponent();
      expect(component).toBeTruthy();
    });

    it('should read id from dialog config data', async () => {
      await createComponent();
      expect(component.id).toBe(42);
    });

    it('should set statutCategory on init via setupStatusCategory', async () => {
      await createComponent();
      const categories = component.statutCategory();
      expect(categories).toHaveLength(4);
      expect(categories[0].value).toBe(MeterDataStatus.ACTIVE);
      expect(categories[1].value).toBe(MeterDataStatus.INACTIVE);
      expect(categories[2].value).toBe(MeterDataStatus.WAITING_GRD);
      expect(categories[3].value).toBe(MeterDataStatus.WAITING_MANAGER);
    });

    it('should initialize selectedMeters as empty', async () => {
      await createComponent();
      expect(component.selectedMeters()).toEqual([]);
    });

    it('should initialize dateSelected as null', async () => {
      await createComponent();
      expect(component.dateSelected()).toBeNull();
    });
  });

  // ── 2. updateAddressFilter ──────────────────────────────────────

  describe('updateAddressFilter', () => {
    beforeEach(async () => {
      await createComponent();
    });

    it('should update streetName field', () => {
      component.updateAddressFilter('streetName', 'Rue Neuve');
      expect(component.addressFilter().streetName).toBe('Rue Neuve');
      expect(component.addressFilter().postcode).toBe('');
      expect(component.addressFilter().cityName).toBe('');
    });

    it('should update postcode field', () => {
      component.updateAddressFilter('postcode', '1050');
      expect(component.addressFilter().postcode).toBe('1050');
      expect(component.addressFilter().streetName).toBe('');
    });

    it('should update cityName field', () => {
      component.updateAddressFilter('cityName', 'Liège');
      expect(component.addressFilter().cityName).toBe('Liège');
      expect(component.addressFilter().streetName).toBe('');
    });
  });

  // ── 3. loadMeters ──────────────────────────────────────────────

  describe('loadMeters', () => {
    beforeEach(async () => {
      await createComponent();
    });

    it('should call getMetersList with default params', () => {
      component.loadMeters();
      expect(meterServiceSpy.getMetersList).toHaveBeenCalledWith(
        expect.objectContaining({
          page: 1,
          limit: 10,
          not_sharing_operation_id: 42,
        }),
      );
    });

    it('should include street filter when streetName is set', () => {
      component.updateAddressFilter('streetName', 'Rue Neuve');
      component.loadMeters();
      expect(meterServiceSpy.getMetersList).toHaveBeenCalledWith(
        expect.objectContaining({ street: 'Rue Neuve' }),
      );
    });

    it('should include postcode filter when postcode is set', () => {
      component.updateAddressFilter('postcode', '1050');
      component.loadMeters();
      expect(meterServiceSpy.getMetersList).toHaveBeenCalledWith(
        expect.objectContaining({ postcode: 1050 }),
      );
    });

    it('should include city filter when cityName is set', () => {
      component.updateAddressFilter('cityName', 'Liège');
      component.loadMeters();
      expect(meterServiceSpy.getMetersList).toHaveBeenCalledWith(
        expect.objectContaining({ city: 'Liège' }),
      );
    });

    it('should include status filter from table filters', () => {
      component.loadMeters({
        statut: { value: MeterDataStatus.ACTIVE, matchMode: 'equals' },
      });
      expect(meterServiceSpy.getMetersList).toHaveBeenCalledWith(
        expect.objectContaining({ status: MeterDataStatus.ACTIVE }),
      );
    });

    it('should include EAN filter from table filters', () => {
      component.loadMeters({
        EAN: { value: '541449000000000001', matchMode: 'contains' },
      });
      expect(meterServiceSpy.getMetersList).toHaveBeenCalledWith(
        expect.objectContaining({ EAN: '541449000000000001' }),
      );
    });

    it('should include meter_number filter from table filters', () => {
      component.loadMeters({
        meter_number: { value: 'M001', matchMode: 'contains' },
      });
      expect(meterServiceSpy.getMetersList).toHaveBeenCalledWith(
        expect.objectContaining({ meter_number: 'M001' }),
      );
    });

    it('should ignore filters with null or empty values', () => {
      component.loadMeters({
        EAN: { value: null, matchMode: 'contains' },
        meter_number: { value: '', matchMode: 'contains' },
      });
      const callArgs = meterServiceSpy.getMetersList.mock.calls[0][0] as Record<string, unknown>;
      expect(callArgs['EAN']).toBeUndefined();
      expect(callArgs['meter_number']).toBeUndefined();
    });

    it('should handle array filter metadata', () => {
      component.loadMeters({
        EAN: [{ value: '541449000000000001', matchMode: 'contains' }],
      });
      expect(meterServiceSpy.getMetersList).toHaveBeenCalledWith(
        expect.objectContaining({ EAN: '541449000000000001' }),
      );
    });

    it('should set metersPartialList and paginationMetersInfo on success', () => {
      const meters = [buildPartialMeter(), buildPartialMeter({ EAN: '541449000000000002' })];
      const pagination = new Pagination(1, 10, 2, 1);
      meterServiceSpy.getMetersList.mockReturnValue(of(buildPaginatedResponse(meters, pagination)));
      component.loadMeters();
      expect(component.metersPartialList()).toEqual(meters);
      expect(component.paginationMetersInfo()).toEqual(pagination);
    });

    it('should log error on null response', () => {
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(vi.fn());
      meterServiceSpy.getMetersList.mockReturnValue(of(null));
      component.loadMeters();
      expect(consoleSpy).toHaveBeenCalledWith('Error fetching meters partial list');
      consoleSpy.mockRestore();
    });

    it('should log error on HTTP error', () => {
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(vi.fn());
      meterServiceSpy.getMetersList.mockReturnValue(throwError(() => new Error('Network error')));
      component.loadMeters();
      expect(consoleSpy).toHaveBeenCalledWith('Error fetching meters partial list');
      consoleSpy.mockRestore();
    });
  });

  // ── 4. lazyLoadMeters ──────────────────────────────────────────

  describe('lazyLoadMeters', () => {
    beforeEach(async () => {
      await createComponent();
    });

    it('should compute page from event.first and event.rows and call loadMeters', () => {
      const loadMetersSpy = vi.spyOn(component, 'loadMeters');
      component.lazyLoadMeters({ first: 20, rows: 10, filters: {} });
      expect(loadMetersSpy).toHaveBeenCalledWith({}, 3);
    });

    it('should default to page 1 when first and rows are missing', () => {
      const loadMetersSpy = vi.spyOn(component, 'loadMeters');
      component.lazyLoadMeters({
        first: 0,
        rows: 0,
        filters: { EAN: { value: 'test', matchMode: 'contains' } },
      });
      expect(loadMetersSpy).toHaveBeenCalledWith(
        { EAN: { value: 'test', matchMode: 'contains' } },
        1,
      );
    });
  });

  // ── 5. clear ───────────────────────────────────────────────────

  describe('clear', () => {
    beforeEach(async () => {
      await createComponent();
    });

    it('should call table.clear() and reset address filter', () => {
      component.updateAddressFilter('streetName', 'Rue Neuve');
      component.updateAddressFilter('postcode', '1050');
      component.updateAddressFilter('cityName', 'Brussels');

      const tableMock = { clear: vi.fn() } as never;
      component.clear(tableMock);

      expect((tableMock as { clear: ReturnType<typeof vi.fn> }).clear).toHaveBeenCalled();
      expect(component.addressFilter()).toEqual({
        streetName: '',
        postcode: '',
        cityName: '',
      });
    });
  });

  // ── 6. pageChange ──────────────────────────────────────────────

  describe('pageChange', () => {
    beforeEach(async () => {
      await createComponent();
    });

    it('should compute page and call loadMeters', () => {
      const loadMetersSpy = vi.spyOn(component, 'loadMeters');
      component.pageChange({ first: 10, rows: 10 });
      expect(loadMetersSpy).toHaveBeenCalledWith(undefined, 2);
    });

    it('should compute page 1 for first page', () => {
      const loadMetersSpy = vi.spyOn(component, 'loadMeters');
      component.pageChange({ first: 0, rows: 10 });
      expect(loadMetersSpy).toHaveBeenCalledWith(undefined, 1);
    });
  });

  // ── 7. onValidate ─────────────────────────────────────────────

  describe('onValidate', () => {
    beforeEach(async () => {
      await createComponent();
    });

    it('should return early when dateSelected is null', () => {
      component.selectedMeters.set([buildPartialMeter()]);
      component.dateSelected.set(null);
      component.onValidate();
      expect(sharingOperationServiceSpy.addMeterToSharing).not.toHaveBeenCalled();
    });

    it('should return early when selectedMeters is empty', () => {
      component.dateSelected.set(new Date(2026, 5, 1));
      component.selectedMeters.set([]);
      component.onValidate();
      expect(sharingOperationServiceSpy.addMeterToSharing).not.toHaveBeenCalled();
    });

    it('should call addMeterToSharing with correct DTO when valid', () => {
      const date = new Date(2026, 5, 1);
      const meter1 = buildPartialMeter({ EAN: 'EAN001' });
      const meter2 = buildPartialMeter({ EAN: 'EAN002' });
      component.dateSelected.set(date);
      component.selectedMeters.set([meter1, meter2]);

      component.onValidate();

      expect(sharingOperationServiceSpy.addMeterToSharing).toHaveBeenCalledWith({
        date: '2026-06-01',
        ean_list: ['EAN001', 'EAN002'],
        id_sharing: 42,
      });
    });

    it('should close dialog with true on success', () => {
      component.dateSelected.set(new Date(2026, 5, 1));
      component.selectedMeters.set([buildPartialMeter()]);
      sharingOperationServiceSpy.addMeterToSharing.mockReturnValue(of(new ApiResponse('OK')));

      component.onValidate();

      expect(dialogRefSpy.close).toHaveBeenCalledWith(true);
    });

    it('should close dialog with false on null response', () => {
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(vi.fn());
      component.dateSelected.set(new Date(2026, 5, 1));
      component.selectedMeters.set([buildPartialMeter()]);
      sharingOperationServiceSpy.addMeterToSharing.mockReturnValue(of(null));

      component.onValidate();

      expect(dialogRefSpy.close).toHaveBeenCalledWith(false);
      consoleSpy.mockRestore();
    });
  });

  // ── 7b. A date in the past ────────────────────────────────────

  describe('meters the GRD already authorises', () => {
    const daysAgo = (days: number): Date => {
      const date = new Date(`${belgianToday()}T00:00:00`);
      date.setDate(date.getDate() - days);
      return date;
    };
    const checkbox = (): HTMLElement | null =>
      (fixture.nativeElement as HTMLElement).querySelector(
        '[data-testid="op-add-meter__checkbox--already-authorised"]',
      );
    const sent = (): AddMeterToSharingOperationDTO =>
      sharingOperationServiceSpy.addMeterToSharing.mock
        .calls[0][0] as AddMeterToSharingOperationDTO;

    beforeEach(async () => {
      await createComponent();
      component.selectedMeters.set([buildPartialMeter()]);
    });

    it('takes any day, and offers the box for one that has come', () => {
      expect(checkbox()).toBeNull();
      for (const [days, offered] of [
        [400, true],
        [0, true],
        [-1, false],
      ] as const) {
        component.onDateChange(daysAgo(days));
        fixture.detectChanges();
        expect(checkbox() !== null).toBe(offered);
      }
    });

    it('says so only when the box is ticked', () => {
      component.onDateChange(daysAgo(400));
      component.onValidate();
      expect(sent()).not.toHaveProperty('already_authorised');

      sharingOperationServiceSpy.addMeterToSharing.mockClear();
      component.alreadyAuthorised.set(true);
      component.onValidate();
      expect(sent().already_authorised).toBe(true);
    });

    it('forgets the box when the day is changed for one to come', () => {
      component.onDateChange(daysAgo(400));
      component.alreadyAuthorised.set(true);
      component.onDateChange(daysAgo(-1));
      component.onDateChange(daysAgo(400));
      expect(component.alreadyAuthorised()).toBe(false);
    });

    it("shows the server's message and stays open when the date is refused", () => {
      const message = 'A configuration already exists after this date';
      sharingOperationServiceSpy.addMeterToSharing.mockReturnValue(
        throwError(
          () => new HttpErrorResponse({ status: 400, error: { data: message, error_code: 60006 } }),
        ),
      );
      component.onDateChange(daysAgo(400));
      component.onValidate();
      expect(errorHandlerSpy.handleError).toHaveBeenCalledWith(message);
      expect(dialogRefSpy.close).not.toHaveBeenCalled();
    });
  });

  // ── 8. Computed signals ────────────────────────────────────────

  describe('computed signals', () => {
    beforeEach(async () => {
      await createComponent();
    });

    it('firstRow should compute (page - 1) * limit', () => {
      component.paginationMetersInfo.set(new Pagination(3, 10, 50, 5));
      expect(component.firstRow()).toBe(20);
    });

    it('firstRow should be 0 for page 1', () => {
      component.paginationMetersInfo.set(new Pagination(1, 10, 50, 5));
      expect(component.firstRow()).toBe(0);
    });

    it('showPaginator should be true when total_pages > 1', () => {
      component.paginationMetersInfo.set(new Pagination(1, 10, 25, 3));
      expect(component.showPaginator()).toBe(true);
    });

    it('showPaginator should be false when total_pages is 1', () => {
      component.paginationMetersInfo.set(new Pagination(1, 10, 5, 1));
      expect(component.showPaginator()).toBe(false);
    });
  });

  describe('meters outside the territory', () => {
    async function withOperation(operation: Partial<SharingOperationDTO>): Promise<void> {
      // The provider holds this very object: the component reads `data` when it is built.
      dialogConfigMock.data = { id: 42, operation: operation as SharingOperationDTO };
      await createComponent();
    }

    it('lists the selected meters whose postcode no covered commune has, without blocking', async () => {
      await withOperation({
        type: SharingOperationType.CEC,
        municipalities: [
          {
            nis_code: 21004,
            fr_name: 'Bruxelles',
            nl_name: null,
            de_name: null,
            region_fr: null,
            postal_codes: ['1000'],
          },
        ],
      });
      const inside = buildPartialMeter({ EAN: '541449000000000001' });
      const outside = buildPartialMeter({
        EAN: '541449000000000002',
        address: buildAddress({ postcode: '4000', city: 'Liège' }),
      });

      component.selectedMeters.set([inside, outside]);

      expect(component.metersOutsideTerritory()).toEqual([
        { meter: outside, issue: 'outside_municipalities' },
      ]);

      component.dateSelected.set(new Date(2030, 0, 1));
      component.onValidate();
      expect(sharingOperationServiceSpy.addMeterToSharing).toHaveBeenCalledWith(
        expect.objectContaining({ ean_list: ['541449000000000001', '541449000000000002'] }),
      );
    });

    it('compares with the building of a sharing within a building', async () => {
      await withOperation({
        type: SharingOperationType.LOCAL,
        municipalities: [],
        building_address: buildAddress({ number: '18' }),
      });
      component.selectedMeters.set([buildPartialMeter()]);

      expect(component.metersOutsideTerritory().map((row) => row.issue)).toEqual([
        'outside_building',
      ]);
    });

    it('reports nothing without the operation', async () => {
      await createComponent();
      component.selectedMeters.set([
        buildPartialMeter({ address: buildAddress({ postcode: '9999' }) }),
      ]);
      expect(component.metersOutsideTerritory()).toEqual([]);
    });
  });
});
