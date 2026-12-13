import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { environments } from '../../../environments/environments';
import { CacheService } from '../../core/services/cache/cache.service';
import { ProximityBasis } from '../types/sharing_operation.types';
import { SharingOperationService } from './sharing_operation.service';

describe('SharingOperationService', () => {
  let service: SharingOperationService;
  let httpMock: HttpTestingController;
  const base = `${environments.apiUrl}/sharing_operations`;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [SharingOperationService, provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(SharingOperationService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
    TestBed.resetTestingModule();
  });

  // The body used to be rebuilt with the communes alone: the municipalities
  // editor then saved neither the neighbourhoods nor a changed legal ground.
  it('sends the whole territory to the municipalities route, the id in the URL only', () => {
    service
      .updateMunicipalities({
        id_sharing: 16,
        municipality_nis_codes: [25084, 25112],
        proximity_basis: ProximityBasis.HV_SUBSTATION,
        municipality_districts: [{ nis_code: 25084, districts: ['Grand-Place'] }],
      })
      .subscribe();

    const req = httpMock.expectOne(`${base}/16/municipalities`);
    expect(req.request.method).toBe('PUT');
    expect(req.request.body).toEqual({
      municipality_nis_codes: [25084, 25112],
      proximity_basis: ProximityBasis.HV_SUBSTATION,
      municipality_districts: [{ nis_code: 25084, districts: ['Grand-Place'] }],
    });
    req.flush({ data: 'ok', error_code: 0 });
  });

  // The public map draws each community from its public operations' communes.
  it('drops the cached public map once a territory changes', () => {
    const cache = TestBed.inject(CacheService);
    cache.set('communities-public-map:{}', { data: [] }, 60_000);

    service.updateMunicipalities({ id_sharing: 16, municipality_nis_codes: [25084] }).subscribe();
    httpMock.expectOne(`${base}/16/municipalities`).flush({ data: 'ok', error_code: 0 });

    expect(cache.get('communities-public-map:{}')).toBeNull();
  });
});
