import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { environments } from '../../../environments/environments';
import { CacheService } from '../../core/services/cache/cache.service';
import { MeterService } from './meter.service';

describe('MeterService: the records still to come', () => {
  let service: MeterService;
  let httpMock: HttpTestingController;
  let cache: CacheService;
  const base = `${environments.apiUrl}/meters`;
  const EAN = '541448200000000001';

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [MeterService, provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(MeterService);
    httpMock = TestBed.inject(HttpTestingController);
    cache = TestBed.inject(CacheService);
  });

  afterEach(() => {
    httpMock.verify();
    TestBed.resetTestingModule();
  });

  /** What shows a future record, and one entry that does not. */
  const STALE = [
    'meters-list:{}',
    'meters-map:{}',
    `meters:${EAN}`,
    'sharing-operation-meters-list:1/{}',
    'sharing-operation:1',
  ];
  function fillCache(): void {
    [...STALE, 'meters:another', 'sharing-operation-keys:1/{}'].forEach((key) =>
      cache.set(key, 'stale', 60_000),
    );
  }
  function expectOnlyTheirCacheCleared(): void {
    expect(STALE.filter((key) => cache.get(key) !== null)).toEqual([]);
    expect(cache.get('meters:another')).toBe('stale');
    expect(cache.get('sharing-operation-keys:1/{}')).toBe('stale');
  }

  it('edits one with only the fields given, nulls included', () => {
    fillCache();
    const update = { id_meter_data: 42, start_date: '2099-04-01', member_id: null };
    service.updateFutureMeterData(EAN, update).subscribe();

    const req = httpMock.expectOne(`${base}/data/future`);
    expect(req.request.method).toBe('PATCH');
    expect(req.request.body).toEqual(update);
    req.flush({ data: 'success', error_code: 0 });
    expectOnlyTheirCacheCleared();
  });

  it('deletes one, reopening the previous record', () => {
    fillCache();
    const deletion = { id_meter_data: 42, active_previous_meter_data: true };
    service.deleteFutureMeterData(EAN, deletion).subscribe();

    const req = httpMock.expectOne(`${base}/data/delete`);
    expect(req.request.method).toBe('PATCH');
    expect(req.request.body).toEqual(deletion);
    req.flush({ data: 'success', error_code: 0 });
    expectOnlyTheirCacheCleared();
  });

  it('keeps the cache when the change is refused', () => {
    fillCache();
    service.updateFutureMeterData(EAN, { id_meter_data: 42 }).subscribe({ error: () => undefined });
    httpMock
      .expectOne(`${base}/data/future`)
      .flush({ data: 'refused', error_code: 60016 }, { status: 400, statusText: 'Bad Request' });
    expect(cache.get(`meters:${EAN}`)).toBe('stale');
  });
});
