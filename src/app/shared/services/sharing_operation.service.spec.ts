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

  // A meter's page shows the operation it is in: it went stale for the cache's lifetime.
  describe("drops the meter's page once its operation changes", () => {
    let cache: CacheService;
    const ean = '541448000000000001';

    beforeEach(() => {
      cache = TestBed.inject(CacheService);
      cache.set(`meters:${ean}`, { data: {} }, 60_000);
      cache.set('meters-list:{}', { data: [] }, 60_000);
      cache.set('meters-map:{}', { data: {} }, 60_000);
    });

    const dropped = (): boolean =>
      cache.get(`meters:${ean}`) === null &&
      cache.get('meters-list:{}') === null &&
      cache.get('meters-map:{}') === null;

    it('when it is added to an operation', () => {
      service.addMeterToSharing({ id_sharing: 1, date: '2026-01-01', ean_list: [ean] }).subscribe();
      httpMock.expectOne(`${base}/meter`).flush({ data: 'ok', error_code: 0 });
      expect(dropped()).toBe(true);
    });

    it('when it is removed from one', () => {
      service
        .deleteMeterFromSharingOperation(1, { id_meter: ean, id_sharing: 1, hard_delete: true })
        .subscribe();
      httpMock.expectOne(`${base}/1/meter`).flush({ data: 'ok', error_code: 0 });
      expect(dropped()).toBe(true);
    });

    it('when the operation is deleted', () => {
      service.deleteSharingOperation(1).subscribe();
      httpMock.expectOne(`${base}/1`).flush({ data: 'ok', error_code: 0 });
      expect(dropped()).toBe(true);
    });
  });
});
