import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { FormControl } from '@angular/forms';
import { of } from 'rxjs';
import { vi } from 'vitest';
import { TranslateModule } from '@ngx-translate/core';

import { SharingOperationTerritoryFields } from './sharing-operation-territory-fields';
import { MunicipalityService } from '../../../../shared/services/municipality.service';
import { MunicipalityPartialDTO } from '../../../../shared/dtos/municipality.dtos';
import { ApiResponsePaginated, Pagination } from '../../../../core/dtos/api.response';
import {
  ProximityBasis,
  SharingOperationType,
} from '../../../../shared/types/sharing_operation.types';
import { DistrictsByMunicipality } from '../../../../shared/utils/sharing-operation-territory';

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

describe('SharingOperationTerritoryFields', () => {
  let fixture: ComponentFixture<SharingOperationTerritoryFields>;
  let component: SharingOperationTerritoryFields;
  let searchMunicipalities: ReturnType<typeof vi.fn>;
  let municipalities: FormControl<MunicipalityPartialDTO[] | null>;
  let proximityBasis: FormControl<ProximityBasis | null>;
  let districts: FormControl<DistrictsByMunicipality | null>;

  beforeEach(async () => {
    searchMunicipalities = vi
      .fn()
      .mockReturnValue(
        of(
          new ApiResponsePaginated<MunicipalityPartialDTO[] | string>(
            [],
            new Pagination(1, 20, 0, 1),
          ),
        ),
      );
    await TestBed.configureTestingModule({
      imports: [SharingOperationTerritoryFields, TranslateModule.forRoot()],
      providers: [{ provide: MunicipalityService, useValue: { searchMunicipalities } }],
      schemas: [NO_ERRORS_SCHEMA],
    })
      .overrideComponent(SharingOperationTerritoryFields, {
        set: { imports: [TranslateModule], template: '' },
      })
      .compileComponents();

    municipalities = new FormControl<MunicipalityPartialDTO[] | null>([buildMunicipality(1)]);
    proximityBasis = new FormControl<ProximityBasis | null>(null);
    districts = new FormControl<DistrictsByMunicipality | null>({});
    fixture = TestBed.createComponent(SharingOperationTerritoryFields);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('municipalitiesControl', municipalities);
    fixture.componentRef.setInput('proximityBasisControl', proximityBasis);
    fixture.componentRef.setInput('districtsControl', districts);
    fixture.componentRef.setInput('testIdPrefix', 'op-creation');
    fixture.componentRef.setInput('type', SharingOperationType.CER);
    fixture.detectChanges();
  });

  it('follows the controls it is given', () => {
    expect(component.selected()).toEqual([buildMunicipality(1)]);
    municipalities.setValue([buildMunicipality(1), buildMunicipality(2)]);
    expect(component.selected().map((m) => m.nis_code)).toEqual([1, 2]);
  });

  it('asks a CER for its legal ground only once it covers two communes', () => {
    expect(component.showProximityBasis()).toBe(false);
    municipalities.setValue([buildMunicipality(1), buildMunicipality(2)]);
    expect(component.showProximityBasis()).toBe(true);
    expect(component.issue()).toBe('proximity_basis_required');

    proximityBasis.setValue(ProximityBasis.HV_SUBSTATION);
    expect(component.issue()).toBeNull();
  });

  it('says a building covers one commune', () => {
    fixture.componentRef.setInput('type', SharingOperationType.LOCAL);
    municipalities.setValue([buildMunicipality(1), buildMunicipality(2)]);
    expect(component.issue()).toBe('building_single_municipality');
    expect(component.showDistricts()).toBe(false);
    expect(component.labelKey()).toBe('SHARING_OPERATION.TERRITORY.MUNICIPALITY_LABEL_LOCAL');
  });

  it('offers neighbourhoods for a CER or a CEC, and writes them in the control', () => {
    expect(component.showDistricts()).toBe(true);
    component.setDistricts(1, ['Centre']);
    expect(districts.value).toEqual({ 1: ['Centre'] });
    expect(component.districtsFor(1)).toEqual(['Centre']);
    expect(districts.dirty).toBe(true);
  });

  it('gives the hint of the type', () => {
    expect(component.hintKey()).toBe('SHARING_OPERATION.TERRITORY.HINT_CER');
    fixture.componentRef.setInput('type', SharingOperationType.CEC);
    expect(component.hintKey()).toBe('SHARING_OPERATION.TERRITORY.HINT_CEC');
    fixture.componentRef.setInput('type', null);
    expect(component.hintKey()).toBeNull();
  });

  it('searches communes with the trimmed query and hides those already selected', () => {
    searchMunicipalities.mockReturnValue(
      of(
        new ApiResponsePaginated<MunicipalityPartialDTO[] | string>(
          [buildMunicipality(1), buildMunicipality(2)],
          new Pagination(1, 20, 2, 1),
        ),
      ),
    );

    component.searchMunicipalities({ query: '  Brux  ' } as never);

    expect(searchMunicipalities).toHaveBeenCalledWith({ page: 1, limit: 20, name: 'Brux' });
    expect(component.municipalitySuggestions().map((m) => m.nis_code)).toEqual([2]);
  });

  it('labels a commune with its postal codes', () => {
    const m = buildMunicipality(1, { fr_name: 'Bruxelles', postal_codes: ['1000', '1020'] });
    expect(component.municipalityLabel(m)).toBe('Bruxelles (1000, 1020)');
  });
});

describe('SharingOperationTerritoryFields, real template', () => {
  // The block above blanks the template, so it cannot see what the real inputs do.
  let fixture: ComponentFixture<SharingOperationTerritoryFields>;
  let districts: FormControl<DistrictsByMunicipality | null>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [SharingOperationTerritoryFields, TranslateModule.forRoot()],
      providers: [{ provide: MunicipalityService, useValue: { searchMunicipalities: vi.fn() } }],
    }).compileComponents();
    districts = new FormControl<DistrictsByMunicipality | null>({});
    fixture = TestBed.createComponent(SharingOperationTerritoryFields);
    fixture.componentRef.setInput(
      'municipalitiesControl',
      new FormControl<MunicipalityPartialDTO[] | null>([buildMunicipality(1)]),
    );
    fixture.componentRef.setInput(
      'proximityBasisControl',
      new FormControl<ProximityBasis | null>(null),
    );
    fixture.componentRef.setInput('districtsControl', districts);
    fixture.componentRef.setInput('testIdPrefix', 'op-creation');
    fixture.componentRef.setInput('type', SharingOperationType.CER);
  });

  async function settles(): Promise<boolean> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const settled = await Promise.race([
      fixture.whenStable().then(() => true),
      new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(false), 2000);
      }),
    ]);
    clearTimeout(timer);
    return settled;
  }

  // A fresh `[]` handed to each neighbourhood input's ngModel on every change
  // detection made ngModel write it back and ask for another pass (NG0103): the
  // browser hung as soon as a CER or a CEC had a commune.
  it('settles once a CER has a commune and shows its neighbourhood input', async () => {
    expect(await settles()).toBe(true);
    expect(
      (fixture.nativeElement as HTMLElement).querySelector(
        '[data-testid="op-creation__autocomplete--districts--1"]',
      ),
    ).not.toBeNull();
    expect(fixture.componentInstance.districtsFor(1)).toBe(
      fixture.componentInstance.districtsFor(1),
    );
  });

  // PrimeNG adds the typed name on Enter but cancels the key only when its
  // suggestion list is open, which never happens here: the Enter then submitted
  // the dialog's form with the first neighbourhood only.
  it('adds a neighbourhood on Enter without letting the key submit the form', async () => {
    expect(await settles()).toBe(true);
    const input = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>(
      '#op-creation-districts-1',
    );
    if (!input) {
      throw new Error('no neighbourhood input for commune 1');
    }
    input.value = 'Centre';
    const enter = new KeyboardEvent('keydown', {
      key: 'Enter',
      code: 'Enter',
      bubbles: true,
      cancelable: true,
    });
    input.dispatchEvent(enter);

    expect(districts.value).toEqual({ 1: ['Centre'] });
    expect(enter.defaultPrevented).toBe(true);
  });
});
