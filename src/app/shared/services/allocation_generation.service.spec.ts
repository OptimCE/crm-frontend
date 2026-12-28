import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { environments } from '../../../environments/environments';
import { AllocationGenerationService } from './allocation_generation.service';

describe('AllocationGenerationService', () => {
  let service: AllocationGenerationService;
  let httpMock: HttpTestingController;
  const base = `${environments.apiUrl}/generation`;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [AllocationGenerationService, provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(AllocationGenerationService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  it('sends the mapping as JSON text, and no injection name beside it', () => {
    const file = new File(['csv'], 'mars.csv');
    const columnMapping = { consumers: { Anne: 'consumption:1' }, injection: ['injection:2'] };
    service
      .startGeneration({
        file,
        name: 'Mars',
        columnMapping,
        algorithmName: 'olagsa',
        inputs: { iterations: 3 },
      })
      .subscribe();

    const req = httpMock.expectOne(`${base}/`);
    const body = req.request.body as FormData;
    expect(JSON.parse(body.get('column_mapping') as string)).toEqual(columnMapping);
    expect(body.has('injection_name')).toBe(false);
    expect((body.get('file') as File).name).toBe('mars.csv');
    expect(body.get('algorithm_name')).toBe('olagsa');
    expect(body.get('inputs')).toBe('{"iterations":3}');
    req.flush({ data: { id: 1, status: 0 }, error_code: 0 });
  });

  // `GET /generation/{id}` is the list of the keys it produced.
  it('reads the run itself at its own route', () => {
    service.getGeneration(7).subscribe();
    httpMock.expectOne(`${base}/generation/7`).flush({ data: { id: 7 }, error_code: 0 });
  });
});
