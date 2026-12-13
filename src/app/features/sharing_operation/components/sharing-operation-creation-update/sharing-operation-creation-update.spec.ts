import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { of, throwError } from 'rxjs';
import { vi } from 'vitest';
import { TranslateModule } from '@ngx-translate/core';
import { DynamicDialogConfig, DynamicDialogRef } from 'primeng/dynamicdialog';

import { SharingOperationCreationUpdate } from './sharing-operation-creation-update';
import { SharingOperationService } from '../../../../shared/services/sharing_operation.service';
import { MunicipalityService } from '../../../../shared/services/municipality.service';
import { ErrorMessageHandler } from '../../../../shared/services-ui/error.message.handler';
import {
  ProximityBasis,
  SharingOperationType,
} from '../../../../shared/types/sharing_operation.types';
import { MunicipalityPartialDTO } from '../../../../shared/dtos/municipality.dtos';
import { SharingOperationDTO } from '../../../../shared/dtos/sharing_operation.dtos';
import { ApiResponsePaginated, Pagination } from '../../../../core/dtos/api.response';

function buildMunicipality(
  nis_code: number,
  overrides: Partial<MunicipalityPartialDTO> = {},
): MunicipalityPartialDTO {
  return {
    nis_code,
    fr_name: `Ville-${nis_code}`,
    nl_name: null,
    de_name: null,
    region_fr: null,
    postal_codes: [],
    ...overrides,
  };
}

function buildPaginatedResponse<T>(data: T[] = []): ApiResponsePaginated<T[] | string> {
  return new ApiResponsePaginated<T[] | string>(data, new Pagination(1, 20, data.length, 1));
}

describe('SharingOperationCreationUpdate', () => {
  let component: SharingOperationCreationUpdate;
  let fixture: ComponentFixture<SharingOperationCreationUpdate>;

  let sharingOpServiceSpy: {
    createSharingOperation: ReturnType<typeof vi.fn>;
    updateSharingOperation: ReturnType<typeof vi.fn>;
  };
  let municipalityServiceSpy: { searchMunicipalities: ReturnType<typeof vi.fn> };
  let dialogRefSpy: { close: ReturnType<typeof vi.fn> };
  let errorHandlerSpy: { handleError: ReturnType<typeof vi.fn> };
  let dialogConfig: DynamicDialogConfig;

  async function setup(config: DynamicDialogConfig = new DynamicDialogConfig()): Promise<void> {
    sharingOpServiceSpy = {
      createSharingOperation: vi.fn(),
      updateSharingOperation: vi.fn(),
    };
    municipalityServiceSpy = {
      searchMunicipalities: vi
        .fn()
        .mockReturnValue(of(buildPaginatedResponse<MunicipalityPartialDTO>([]))),
    };
    dialogRefSpy = { close: vi.fn() };
    errorHandlerSpy = { handleError: vi.fn() };
    dialogConfig = config;

    await TestBed.configureTestingModule({
      imports: [SharingOperationCreationUpdate, TranslateModule.forRoot()],
      providers: [
        { provide: SharingOperationService, useValue: sharingOpServiceSpy },
        { provide: MunicipalityService, useValue: municipalityServiceSpy },
        { provide: DynamicDialogRef, useValue: dialogRefSpy },
        { provide: DynamicDialogConfig, useValue: dialogConfig },
        { provide: ErrorMessageHandler, useValue: errorHandlerSpy },
      ],
      schemas: [NO_ERRORS_SCHEMA],
    })
      .overrideComponent(SharingOperationCreationUpdate, {
        set: {
          imports: [TranslateModule],
          template: '',
          providers: [{ provide: ErrorMessageHandler, useValue: errorHandlerSpy }],
        },
      })
      .compileComponents();

    fixture = TestBed.createComponent(SharingOperationCreationUpdate);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
  }

  describe('create mode', () => {
    beforeEach(async () => {
      await setup();
    });

    it('should create the component', () => {
      expect(component).toBeTruthy();
    });

    it('should initialize formAddSharingOp with name, type, and municipalities controls on ngOnInit', () => {
      expect(component.formAddSharingOp).toBeDefined();
      expect(component.formAddSharingOp.get('name')).toBeTruthy();
      expect(component.formAddSharingOp.get('type')).toBeTruthy();
      expect(component.formAddSharingOp.get('municipalities')).toBeTruthy();
    });

    it('should set name and type controls as required', () => {
      const nameControl = component.formAddSharingOp.get('name');
      const typeControl = component.formAddSharingOp.get('type');

      nameControl?.setValue(null);
      typeControl?.setValue(null);

      expect(nameControl?.hasError('required')).toBe(true);
      expect(typeControl?.hasError('required')).toBe(true);
    });

    it('should treat an empty municipalities array as valid (optional at creation)', () => {
      const ctl = component.formAddSharingOp.get('municipalities');
      expect(ctl?.valid).toBe(true);
    });

    it('should mark form as valid when only name and type are provided (no municipalities)', () => {
      component.formAddSharingOp.patchValue({
        name: 'Test',
        type: SharingOperationType.LOCAL,
        municipalities: [],
      });
      expect(component.formAddSharingOp.valid).toBe(true);
    });

    it('should populate categories signal with 3 items', () => {
      expect(component.categories().length).toBe(3);
    });

    it('should run in create mode (isUpdateMode is false)', () => {
      expect(component.isUpdateMode()).toBe(false);
    });

    it('follows the type chosen in the form', () => {
      component.formAddSharingOp.patchValue({ type: SharingOperationType.LOCAL });
      expect(component.selectedType()).toBe(SharingOperationType.LOCAL);
      expect(component.showBuildingAddress()).toBe(true);

      component.formAddSharingOp.patchValue({ type: SharingOperationType.CEC });
      expect(component.showBuildingAddress()).toBe(false);
    });

    it('refuses a building over two communes, without calling the API', () => {
      component.formAddSharingOp.patchValue({
        name: 'Building',
        type: SharingOperationType.LOCAL,
        municipalities: [buildMunicipality(11001), buildMunicipality(21001)],
      });

      expect(component.formAddSharingOp.errors).toEqual({
        territory: 'building_single_municipality',
      });
      component.onSubmitForm();
      expect(sharingOpServiceSpy.createSharingOperation).not.toHaveBeenCalled();
    });

    it('asks a CER over two communes for its legal ground, then sends it', () => {
      component.formAddSharingOp.patchValue({
        name: 'CER',
        type: SharingOperationType.CER,
        municipalities: [buildMunicipality(11001), buildMunicipality(21001)],
      });
      expect(component.formAddSharingOp.errors).toEqual({ territory: 'proximity_basis_required' });

      component.formAddSharingOp.patchValue({ proximity_basis: ProximityBasis.HV_SUBSTATION });
      sharingOpServiceSpy.createSharingOperation.mockReturnValue(of({ data: 'ok' }));
      component.onSubmitForm();

      expect(sharingOpServiceSpy.createSharingOperation).toHaveBeenCalledWith({
        name: 'CER',
        type: SharingOperationType.CER,
        municipality_nis_codes: [11001, 21001],
        proximity_basis: ProximityBasis.HV_SUBSTATION,
        municipality_districts: [],
      });
    });

    it('drops the legal ground once a CER is back to one commune', () => {
      component.formAddSharingOp.patchValue({
        name: 'CER',
        type: SharingOperationType.CER,
        municipalities: [buildMunicipality(11001)],
        proximity_basis: ProximityBasis.WIND_TURBINE_NEARBY,
      });
      sharingOpServiceSpy.createSharingOperation.mockReturnValue(of({ data: 'ok' }));
      component.onSubmitForm();

      expect(sharingOpServiceSpy.createSharingOperation).toHaveBeenCalledWith(
        expect.objectContaining({ proximity_basis: null }),
      );
    });

    it('sends the neighbourhoods of a CEC, cleaned, for the communes still selected', () => {
      component.formAddSharingOp.patchValue({
        name: 'CEC',
        type: SharingOperationType.CEC,
        municipalities: [buildMunicipality(11001), buildMunicipality(21001)],
        districts: { 11001: [' Centre ', 'centre', 'Nord'], 21001: [], 99999: ['Gone'] },
      });
      sharingOpServiceSpy.createSharingOperation.mockReturnValue(of({ data: 'ok' }));
      component.onSubmitForm();

      expect(sharingOpServiceSpy.createSharingOperation).toHaveBeenCalledWith(
        expect.objectContaining({
          municipality_districts: [{ nis_code: 11001, districts: ['Centre', 'Nord'] }],
        }),
      );
    });

    it("sends a building's complete address, and none for another type", () => {
      const address = {
        street: 'Rue Neuve',
        number: '12A',
        supplement: '',
        postcode: '1000',
        city: 'Bruxelles',
      };
      component.formAddSharingOp.patchValue({
        name: 'Building',
        type: SharingOperationType.LOCAL,
        municipalities: [buildMunicipality(21004)],
        building_address: address,
      });
      sharingOpServiceSpy.createSharingOperation.mockReturnValue(of({ data: 'ok' }));
      component.onSubmitForm();

      expect(sharingOpServiceSpy.createSharingOperation).toHaveBeenLastCalledWith(
        expect.objectContaining({
          building_address: {
            street: 'Rue Neuve',
            number: '12A',
            postcode: '1000',
            city: 'Bruxelles',
          },
        }),
      );

      component.formAddSharingOp.patchValue({ type: SharingOperationType.CEC });
      component.onSubmitForm();
      expect(sharingOpServiceSpy.createSharingOperation.mock.lastCall?.[0]).not.toHaveProperty(
        'building_address',
      );
    });

    it('refuses a partly filled building address', () => {
      component.formAddSharingOp.patchValue({
        name: 'Building',
        type: SharingOperationType.LOCAL,
        building_address: {
          street: 'Rue Neuve',
          number: '',
          supplement: '',
          postcode: '',
          city: '',
        },
      });
      expect(component.formAddSharingOp.get('building_address')?.errors).toEqual({
        partialAddress: true,
      });
      component.onSubmitForm();
      expect(sharingOpServiceSpy.createSharingOperation).not.toHaveBeenCalled();
    });

    it('sets the commune of a building picked in the register', () => {
      const anderlecht = buildMunicipality(21001, { postal_codes: ['1070'] });
      municipalityServiceSpy.searchMunicipalities.mockReturnValue(
        of(buildPaginatedResponse([anderlecht, buildMunicipality(21002)])),
      );
      component.formAddSharingOp.patchValue({ type: SharingOperationType.LOCAL });

      component.onAddressPicked({
        suggestion: { nis_code: 21001 },
        fields: {
          street: 'Rue Wayez',
          number: '1',
          supplement: '',
          postcode: '1070',
          city: 'Anderlecht',
        },
        fingerprint: 'x',
      } as never);

      expect(municipalityServiceSpy.searchMunicipalities).toHaveBeenCalledWith({
        page: 1,
        limit: 20,
        postal_code: '1070',
      });
      expect(component.formAddSharingOp.get('municipalities')?.value).toEqual([anderlecht]);
      expect(component.formAddSharingOp.get('building_address')?.value).toEqual(
        expect.objectContaining({ street: 'Rue Wayez', postcode: '1070' }),
      );
    });

    it('should not call any service when form is invalid (empty)', () => {
      component.onSubmitForm();
      expect(sharingOpServiceSpy.createSharingOperation).not.toHaveBeenCalled();
      expect(sharingOpServiceSpy.updateSharingOperation).not.toHaveBeenCalled();
    });

    it('should call createSharingOperation with the DTO and close dialog on success', () => {
      component.formAddSharingOp.patchValue({
        name: 'My Operation',
        type: SharingOperationType.CEC,
        municipalities: [buildMunicipality(11001), buildMunicipality(21001)],
      });
      sharingOpServiceSpy.createSharingOperation.mockReturnValue(of({ data: 'ok' }));

      component.onSubmitForm();

      expect(sharingOpServiceSpy.createSharingOperation).toHaveBeenCalledWith({
        name: 'My Operation',
        type: SharingOperationType.CEC,
        municipality_nis_codes: [11001, 21001],
        proximity_basis: null,
        municipality_districts: [],
      });
      expect(dialogRefSpy.close).toHaveBeenCalledWith(true);
    });

    it('should create with an empty municipalities array', () => {
      component.formAddSharingOp.patchValue({
        name: 'My Operation',
        type: SharingOperationType.LOCAL,
        municipalities: [],
      });
      sharingOpServiceSpy.createSharingOperation.mockReturnValue(of({ data: 'ok' }));

      component.onSubmitForm();

      expect(sharingOpServiceSpy.createSharingOperation).toHaveBeenCalledWith({
        name: 'My Operation',
        type: SharingOperationType.LOCAL,
        municipality_nis_codes: [],
        proximity_basis: null,
        municipality_districts: [],
      });
    });

    it("shows the server's message when the sharing operation cannot be created", () => {
      component.formAddSharingOp.patchValue({
        name: 'My Operation',
        type: SharingOperationType.CEC,
        municipalities: [buildMunicipality(31001)],
      });
      // HttpClient fails with an HttpErrorResponse; the backend's message is in its body.
      const message = 'A sharing operation with this name already exists';
      sharingOpServiceSpy.createSharingOperation.mockReturnValue(
        throwError(
          () => new HttpErrorResponse({ status: 409, error: { data: message, error_code: 3010 } }),
        ),
      );

      component.onSubmitForm();

      expect(errorHandlerSpy.handleError).toHaveBeenCalledWith(message);
      expect(dialogRefSpy.close).not.toHaveBeenCalled();
    });
  });

  describe('update mode', () => {
    const existingOp: SharingOperationDTO = {
      id: 42,
      name: 'Existing',
      type: SharingOperationType.CER,
      is_public: false,
      municipalities: [buildMunicipality(11001)],
    } as SharingOperationDTO;

    beforeEach(async () => {
      const cfg = new DynamicDialogConfig();
      cfg.data = { operation: existingOp };
      await setup(cfg);
    });

    it('should run in update mode', () => {
      expect(component.isUpdateMode()).toBe(true);
    });

    it('should prefill the form with the existing operation', () => {
      const value = component.formAddSharingOp.getRawValue() as {
        name: string;
        type: SharingOperationType;
        municipalities: MunicipalityPartialDTO[];
      };
      expect(value.name).toBe('Existing');
      expect(value.type).toBe(SharingOperationType.CER);
      expect(value.municipalities).toEqual([buildMunicipality(11001)]);
    });

    it('should call updateSharingOperation with the operation id and close on success', () => {
      sharingOpServiceSpy.updateSharingOperation.mockReturnValue(of({ data: 'ok' }));

      component.formAddSharingOp.patchValue({
        name: 'Renamed',
        type: SharingOperationType.CEC,
        municipalities: [buildMunicipality(11001), buildMunicipality(21001)],
      });
      component.onSubmitForm();

      expect(sharingOpServiceSpy.updateSharingOperation).toHaveBeenCalledWith(42, {
        name: 'Renamed',
        type: SharingOperationType.CEC,
        municipality_nis_codes: [11001, 21001],
        proximity_basis: null,
        municipality_districts: [],
      });
      expect(dialogRefSpy.close).toHaveBeenCalledWith(true);
    });

    it('prefills the neighbourhoods and the legal ground', () => {
      expect(component.formAddSharingOp.get('districts')?.value).toEqual({ 11001: [] });
      expect(component.formAddSharingOp.get('proximity_basis')?.value).toBeNull();
    });

    it('should not call createSharingOperation in update mode', () => {
      sharingOpServiceSpy.updateSharingOperation.mockReturnValue(of({ data: 'ok' }));

      component.formAddSharingOp.patchValue({
        name: 'Renamed',
        type: SharingOperationType.CEC,
        municipalities: [buildMunicipality(11001)],
      });
      component.onSubmitForm();

      expect(sharingOpServiceSpy.createSharingOperation).not.toHaveBeenCalled();
    });

    it("shows the server's message when the sharing operation cannot be updated", () => {
      const message = 'You are not allowed to modify this sharing operation';
      sharingOpServiceSpy.updateSharingOperation.mockReturnValue(
        throwError(
          () => new HttpErrorResponse({ status: 403, error: { data: message, error_code: 3003 } }),
        ),
      );
      component.formAddSharingOp.patchValue({
        name: 'Renamed',
        type: SharingOperationType.CER,
        municipalities: [],
      });

      component.onSubmitForm();

      expect(errorHandlerSpy.handleError).toHaveBeenCalledWith(message);
      expect(dialogRefSpy.close).not.toHaveBeenCalled();
    });
  });
});

describe('SharingOperationCreationUpdate, a building with a stored address', () => {
  it('clears the stored address when the manager empties it', async () => {
    const sharingOpServiceSpy = {
      createSharingOperation: vi.fn(),
      updateSharingOperation: vi.fn().mockReturnValue(of({ data: 'ok' })),
    };
    const cfg = new DynamicDialogConfig();
    cfg.data = {
      operation: {
        id: 7,
        name: 'Building',
        type: SharingOperationType.LOCAL,
        is_public: false,
        municipalities: [],
        building_address: {
          id: 3,
          street: 'Rue Neuve',
          number: '1',
          postcode: '1000',
          city: 'Bruxelles',
        },
      } as unknown as SharingOperationDTO,
    };
    await TestBed.configureTestingModule({
      imports: [SharingOperationCreationUpdate, TranslateModule.forRoot()],
      providers: [
        { provide: SharingOperationService, useValue: sharingOpServiceSpy },
        { provide: MunicipalityService, useValue: { searchMunicipalities: vi.fn() } },
        { provide: DynamicDialogRef, useValue: { close: vi.fn() } },
        { provide: DynamicDialogConfig, useValue: cfg },
      ],
      schemas: [NO_ERRORS_SCHEMA],
    })
      .overrideComponent(SharingOperationCreationUpdate, {
        set: {
          imports: [TranslateModule],
          template: '',
          providers: [{ provide: ErrorMessageHandler, useValue: { handleError: vi.fn() } }],
        },
      })
      .compileComponents();
    const fixture = TestBed.createComponent(SharingOperationCreationUpdate);
    const component = fixture.componentInstance;
    fixture.detectChanges();

    expect(component.formAddSharingOp.get('building_address')?.value).toEqual(
      expect.objectContaining({ street: 'Rue Neuve', postcode: '1000' }),
    );
    component.formAddSharingOp.patchValue({
      building_address: { street: '', number: '', supplement: '', postcode: '', city: '' },
    });
    component.onSubmitForm();

    expect(sharingOpServiceSpy.updateSharingOperation).toHaveBeenCalledWith(
      7,
      expect.objectContaining({ building_address: null }),
    );
  });
});
