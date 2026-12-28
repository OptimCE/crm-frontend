import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { environments } from '../../../environments/environments';
import { extractApiErrorMessage } from '../utils/api-error.utils';
import { ConsumptionFileService } from './consumption-file.service';

const URL = `${environments.apiUrl}/sharing_operations/consumptions/normalize`;

describe('ConsumptionFileService', () => {
  let service: ConsumptionFileService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [ConsumptionFileService, provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(ConsumptionFileService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  it('posts every file under the same field and returns the CSV as it came', () => {
    const files = [new File(['a'], 'consumption.csv'), new File(['b'], 'production.csv')];
    const csv = '#optimce-consumption-v1;format=ores;restored_cells=0\ntimestamp,series:a\n';
    let received = '';
    service.normalize(files).subscribe((text) => (received = text));

    const req = httpMock.expectOne(URL);
    expect(req.request.method).toBe('POST');
    expect(req.request.responseType).toBe('text');
    const sent = (req.request.body as FormData).getAll('files') as File[];
    expect(sent.map((file) => file.name)).toEqual(['consumption.csv', 'production.csv']);
    req.flush(csv);

    expect(received).toBe(csv);
  });

  it("keeps the backend's translated message readable on an error", () => {
    let failure: unknown;
    service
      .normalize([new File(['a'], 'a.csv')])
      .subscribe({ error: (error: unknown) => (failure = error) });

    httpMock
      .expectOne(URL)
      .flush(JSON.stringify({ data: 'Le fichier ne contient aucun EAN', error_code: 70041 }), {
        status: 422,
        statusText: 'Unprocessable Entity',
      });

    expect(extractApiErrorMessage(failure)).toBe('Le fichier ne contient aucun EAN');
    expect((failure as HttpErrorResponse).status).toBe(422);
  });

  it('passes on an error that is not from the backend', () => {
    let failure: unknown;
    service
      .normalize([new File(['a'], 'a.csv')])
      .subscribe({ error: (error: unknown) => (failure = error) });

    httpMock
      .expectOne(URL)
      .flush('<html>413 Request Entity Too Large</html>', { status: 413, statusText: 'Too Large' });

    expect(extractApiErrorMessage(failure)).toBeNull();
    expect((failure as HttpErrorResponse).status).toBe(413);
  });
});
