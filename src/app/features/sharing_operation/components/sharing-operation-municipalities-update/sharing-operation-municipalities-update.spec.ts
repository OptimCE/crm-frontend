import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { of, throwError } from 'rxjs';
import { vi } from 'vitest';
import { TranslateModule } from '@ngx-translate/core';
import { DynamicDialogConfig, DynamicDialogRef } from 'primeng/dynamicdialog';

import { SharingOperationMunicipalitiesUpdate } from './sharing-operation-municipalities-update';
import { SharingOperationService } from '../../../../shared/services/sharing_operation.service';
import { MunicipalityService } from '../../../../shared/services/municipality.service';
import { ErrorMessageHandler } from '../../../../shared/services-ui/error.message.handler';
import { MunicipalityPartialDTO } from '../../../../shared/dtos/municipality.dtos';
import { ApiResponsePaginated, Pagination } from '../../../../core/dtos/api.response';
import {
  ProximityBasis,
  SharingOperationType,
} from '../../../../shared/types/sharing_operation.types';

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

interface DialogData {
  type: SharingOperationType;
  proximity_basis?: ProximityBasis | null;
  municipalities?: (MunicipalityPartialDTO & { districts?: string[] })[];
}

describe('SharingOperationMunicipalitiesUpdate', () => {
  let component: SharingOperationMunicipalitiesUpdate;
  let fixture: ComponentFixture<SharingOperationMunicipalitiesUpdate>;

  let sharingOpServiceSpy: { updateMunicipalities: ReturnType<typeof vi.fn> };
  let municipalityServiceSpy: { searchMunicipalities: ReturnType<typeof vi.fn> };
  let dialogRefSpy: { close: ReturnType<typeof vi.fn> };
  let errorHandlerSpy: { handleError: ReturnType<typeof vi.fn> };

  async function setup(data: DialogData): Promise<void> {
    sharingOpServiceSpy = { updateMunicipalities: vi.fn() };
    municipalityServiceSpy = {
      searchMunicipalities: vi
        .fn()
        .mockReturnValue(of(buildPaginatedResponse<MunicipalityPartialDTO>([]))),
    };
    dialogRefSpy = { close: vi.fn() };
    errorHandlerSpy = { handleError: vi.fn() };

    const cfg = new DynamicDialogConfig();
    cfg.data = {
      id: 7,
      proximity_basis: null,
      municipalities: [{ ...buildMunicipality(11001), districts: [] }],
      ...data,
    };

    await TestBed.configureTestingModule({
      imports: [SharingOperationMunicipalitiesUpdate, TranslateModule.forRoot()],
      providers: [
        { provide: SharingOperationService, useValue: sharingOpServiceSpy },
        { provide: MunicipalityService, useValue: municipalityServiceSpy },
        { provide: DynamicDialogRef, useValue: dialogRefSpy },
        { provide: DynamicDialogConfig, useValue: cfg },
        { provide: ErrorMessageHandler, useValue: errorHandlerSpy },
      ],
      schemas: [NO_ERRORS_SCHEMA],
    })
      .overrideComponent(SharingOperationMunicipalitiesUpdate, {
        set: {
          imports: [TranslateModule],
          template: '',
          providers: [{ provide: ErrorMessageHandler, useValue: errorHandlerSpy }],
        },
      })
      .compileComponents();

    fixture = TestBed.createComponent(SharingOperationMunicipalitiesUpdate);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
  }

  // A CEC by default: any number of communes, so these cases are about the editor itself.
  beforeEach(async () => {
    await setup({ type: SharingOperationType.CEC });
  });

  it('creates and prefills with the provided municipalities', () => {
    expect(component).toBeTruthy();
    expect(component.form.get('municipalities')?.value).toEqual([
      { ...buildMunicipality(11001), districts: [] },
    ]);
    expect(component.selectedCount()).toBe(1);
    expect(component.isDirty()).toBe(false);
  });

  it('marks the form as dirty when a municipality is added', () => {
    component.form
      .get('municipalities')
      ?.setValue([buildMunicipality(11001), buildMunicipality(21001)]);
    expect(component.selectedCount()).toBe(2);
    expect(component.isDirty()).toBe(true);
  });

  it('marks the form as dirty when a municipality is removed', () => {
    component.form.get('municipalities')?.setValue([]);
    expect(component.selectedCount()).toBe(0);
    expect(component.isDirty()).toBe(true);
  });

  it('marks the form as dirty when only the neighbourhoods change', () => {
    component.form.get('districts')?.setValue({ 11001: ['Centre'] });
    expect(component.isDirty()).toBe(true);
  });

  it('submits the selected municipalities and closes the dialog on success', () => {
    sharingOpServiceSpy.updateMunicipalities.mockReturnValue(of({ data: 'ok' }));
    component.form
      .get('municipalities')
      ?.setValue([buildMunicipality(11001), buildMunicipality(21001)]);

    component.onSubmitForm();

    expect(sharingOpServiceSpy.updateMunicipalities).toHaveBeenCalledWith({
      id_sharing: 7,
      municipality_nis_codes: [11001, 21001],
      proximity_basis: null,
      municipality_districts: [],
    });
    expect(dialogRefSpy.close).toHaveBeenCalledWith(true);
  });

  it('submits an empty list when municipalities are cleared', () => {
    sharingOpServiceSpy.updateMunicipalities.mockReturnValue(of({ data: 'ok' }));
    component.form.get('municipalities')?.setValue([]);

    component.onSubmitForm();

    expect(sharingOpServiceSpy.updateMunicipalities).toHaveBeenCalledWith({
      id_sharing: 7,
      municipality_nis_codes: [],
      proximity_basis: null,
      municipality_districts: [],
    });
  });

  it("shows the server's message when the municipalities cannot be saved", () => {
    // HttpClient fails with an HttpErrorResponse; the backend's message is in its body.
    const message = 'One of the selected municipalities does not exist';
    sharingOpServiceSpy.updateMunicipalities.mockReturnValue(
      throwError(
        () => new HttpErrorResponse({ status: 422, error: { data: message, error_code: 3052 } }),
      ),
    );

    component.onSubmitForm();

    expect(errorHandlerSpy.handleError).toHaveBeenCalledWith(message);
    expect(component.submitting()).toBe(false);
    expect(dialogRefSpy.close).not.toHaveBeenCalled();
  });

  it('closes the dialog with false when cancel is clicked', () => {
    component.onCancel();
    expect(dialogRefSpy.close).toHaveBeenCalledWith(false);
  });

  it('sends the neighbourhoods of the communes kept', () => {
    sharingOpServiceSpy.updateMunicipalities.mockReturnValue(of({ data: 'ok' }));
    component.form
      .get('municipalities')
      ?.setValue([buildMunicipality(11001), buildMunicipality(21001)]);
    component.form.get('districts')?.setValue({ 21001: ['Gare', ' gare '] });

    component.onSubmitForm();

    expect(sharingOpServiceSpy.updateMunicipalities).toHaveBeenCalledWith(
      expect.objectContaining({
        municipality_districts: [{ nis_code: 21001, districts: ['Gare'] }],
      }),
    );
  });

  describe('for a building', () => {
    beforeEach(async () => {
      TestBed.resetTestingModule();
      await setup({ type: SharingOperationType.LOCAL });
    });

    it('refuses a second commune, without calling the API', () => {
      component.form
        .get('municipalities')
        ?.setValue([buildMunicipality(11001), buildMunicipality(21001)]);
      expect(component.form.errors).toEqual({ territory: 'building_single_municipality' });

      component.onSubmitForm();
      expect(sharingOpServiceSpy.updateMunicipalities).not.toHaveBeenCalled();
    });
  });

  describe('for a CER', () => {
    beforeEach(async () => {
      TestBed.resetTestingModule();
      await setup({ type: SharingOperationType.CER });
    });

    it('asks for the legal ground once a second commune is added, then sends it', () => {
      sharingOpServiceSpy.updateMunicipalities.mockReturnValue(of({ data: 'ok' }));
      component.form
        .get('municipalities')
        ?.setValue([buildMunicipality(11001), buildMunicipality(21001)]);
      expect(component.form.errors).toEqual({ territory: 'proximity_basis_required' });

      component.form
        .get('proximity_basis')
        ?.setValue(ProximityBasis.INSTALLATION_ACROSS_MUNICIPALITIES);
      component.onSubmitForm();

      expect(sharingOpServiceSpy.updateMunicipalities).toHaveBeenCalledWith(
        expect.objectContaining({
          municipality_nis_codes: [11001, 21001],
          proximity_basis: ProximityBasis.INSTALLATION_ACROSS_MUNICIPALITIES,
        }),
      );
    });
  });
});
