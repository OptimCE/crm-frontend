import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { vi } from 'vitest';

import { environments } from '../../../environments/environments';
import { EvaluatedKeyDTO, KeyConformityDTO, KeyRulesDTO } from '../dtos/key.dtos';
import {
  EVALUATION_DELAY_MS,
  KeyConformityService,
  LiveConformity,
} from './key-conformity.service';

const URL = environments.apiUrl + '/keys/conformity';
const STANDARD: KeyConformityDTO = {
  status: 'STANDARD',
  regulator: 'BE-WAL-CWAPE',
  reasons: [],
  iterations: [],
};

function draft(share: number): EvaluatedKeyDTO {
  return {
    iterations: [
      {
        id: 4,
        number: 1,
        energy_allocated_percentage: 1,
        consumers: [{ id: 9, name: 'A', energy_allocated_percentage: share }],
      },
    ],
  } as unknown as EvaluatedKeyDTO;
}

function iterationOf(participants: number): EvaluatedKeyDTO['iterations'][number] {
  return {
    number: 1,
    energy_allocated_percentage: 1,
    consumers: Array.from({ length: participants }, (_, i) => ({
      name: `C${i}`,
      energy_allocated_percentage: -1,
    })),
  };
}

describe('KeyConformityService', () => {
  let service: KeyConformityService;
  let http: HttpTestingController;

  beforeEach(() => {
    vi.useFakeTimers();
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(KeyConformityService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    vi.useRealTimers();
  });

  it('sends what a rule reads, and nothing else', () => {
    let answer: KeyConformityDTO[] = [];
    service.evaluate([draft(1)]).subscribe((conformities) => (answer = conformities));
    const request = http.expectOne({ method: 'POST', url: URL });
    expect(request.request.body).toEqual({
      keys: [
        {
          iterations: [
            {
              number: 1,
              energy_allocated_percentage: 1,
              consumers: [{ name: 'A', energy_allocated_percentage: 1 }],
            },
          ],
        },
      ],
    });
    request.flush({ data: [STANDARD] });
    expect(answer).toEqual([STANDARD]);
  });

  it('evaluates many keys in requests the backend accepts, one after the other', () => {
    const big = { iterations: Array.from({ length: 3 }, () => iterationOf(800)) };
    let known: KeyConformityDTO[] = [];
    let done = false;
    service
      .evaluateAll([...Array.from({ length: 51 }, () => draft(1)), big, big, big])
      .subscribe({ next: (all) => (known = all), complete: () => (done = true) });
    // 50 keys at most, then 5,000 participants at most: 1 + 2 x 2,400.
    for (const size of [50, 3, 1]) {
      const request = http.expectOne({ method: 'POST', url: URL });
      const { keys } = request.request.body as { keys: unknown[] };
      expect(keys).toHaveLength(size);
      expect(done).toBe(false);
      request.flush({ data: keys.map(() => STANDARD) });
    }
    expect(known).toHaveLength(54);
    expect(done).toBe(true);
  });

  it('asks nothing for no key', () => {
    let done = false;
    service.evaluateAll([]).subscribe({ complete: () => (done = true) });
    expect(done).toBe(true);
  });

  it('gives the rules, or null when the service does not answer', () => {
    let rules: KeyRulesDTO | null | undefined;
    service.rules().subscribe((answer) => (rules = answer));
    http.expectOne(URL + '/rules').flush({}, { status: 403, statusText: 'Forbidden' });
    expect(rules).toBeNull();
  });

  describe('live', () => {
    let drafts: Subject<EvaluatedKeyDTO | null>;
    let last: LiveConformity | undefined;

    beforeEach(() => {
      drafts = new Subject();
      last = undefined;
      service.live(drafts).subscribe((state) => (last = state));
    });

    it('asks once the typing stops', () => {
      drafts.next(draft(0.5));
      vi.advanceTimersByTime(EVALUATION_DELAY_MS - 1);
      drafts.next(draft(1));
      vi.advanceTimersByTime(EVALUATION_DELAY_MS - 1);
      http.expectNone(URL);
      expect(last).toEqual({ conformity: null, pending: true, unavailable: false });

      vi.advanceTimersByTime(1);
      http.expectOne(URL).flush({ data: [STANDARD] });
      expect(last).toEqual({ conformity: STANDARD, pending: false, unavailable: false });
    });

    it('keeps the last status while the next one is on its way, and drops a late answer', () => {
      drafts.next(draft(1));
      vi.advanceTimersByTime(EVALUATION_DELAY_MS);
      http.expectOne(URL).flush({ data: [STANDARD] });

      drafts.next(draft(0.9));
      expect(last).toEqual({ conformity: STANDARD, pending: true, unavailable: false });
      vi.advanceTimersByTime(EVALUATION_DELAY_MS);
      const late = http.expectOne(URL);
      drafts.next(null);
      expect(late.cancelled).toBe(true);
      expect(last).toEqual({ conformity: null, pending: false, unavailable: false });
    });

    it('says the status is unavailable, and tries again at the next change', () => {
      drafts.next(draft(1));
      vi.advanceTimersByTime(EVALUATION_DELAY_MS);
      http.expectOne(URL).flush({}, { status: 502, statusText: 'Bad gateway' });
      expect(last).toEqual({ conformity: null, pending: false, unavailable: true });

      drafts.next(draft(1));
      expect(last?.unavailable).toBe(false);
      vi.advanceTimersByTime(EVALUATION_DELAY_MS);
      http.expectOne(URL).flush({ data: [STANDARD] });
      expect(last?.conformity).toEqual(STANDARD);
    });
  });
});
