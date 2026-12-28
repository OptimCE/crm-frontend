import { Injectable } from '@angular/core';
import {
  catchError,
  concat,
  concatMap,
  defer,
  from,
  map,
  Observable,
  of,
  scan,
  switchMap,
  tap,
  timeout,
  timer,
} from 'rxjs';

import { environments } from '../../../environments/environments';
import { ApiResponse } from '../../core/dtos/api.response';
import { EvaluatedKeyDTO, KeyConformityDTO, KeyRulesDTO } from '../dtos/key.dtos';
import { ServiceBase } from './service.base';

/** The status of a key while it is being typed. */
export interface LiveConformity {
  /** The last answer. While `pending`, it is the one before the latest change. */
  conformity: KeyConformityDTO | null;
  pending: boolean;
  /** The service did not answer. Saving stays possible: the backend evaluates again. */
  unavailable: boolean;
}

export const NO_CONFORMITY: LiveConformity = {
  conformity: null,
  pending: false,
  unavailable: false,
};

/** How long after the last change the key is evaluated. */
export const EVALUATION_DELAY_MS = 300;
const EVALUATION_TIMEOUT_MS = 10_000;

/** What one request may carry: the backend's limit, and well under its 2 MB of body. */
const MAX_KEYS = 50;
const MAX_CONSUMERS = 5_000;

/**
 * Asks the backend whether keys respect the rules of the community's regulator. The rules live
 * there alone: creating, viewing, simulating and generating a key all get the same answer.
 */
@Injectable({ providedIn: 'root' })
export class KeyConformityService extends ServiceBase {
  private readonly apiAddress = environments.apiUrl + '/keys/conformity';

  /** One conformity per key, in the same order. Saves nothing. At most 50 keys. */
  evaluate(keys: EvaluatedKeyDTO[]): Observable<KeyConformityDTO[]> {
    return this.http
      .post<ApiResponse<KeyConformityDTO[]>>(this.apiAddress, {
        keys: keys.map(({ iterations }) => ({
          iterations: iterations.map((iteration) => ({
            number: iteration.number,
            energy_allocated_percentage: iteration.energy_allocated_percentage,
            consumers: iteration.consumers.map(({ name, energy_allocated_percentage }) => ({
              name,
              energy_allocated_percentage,
            })),
          })),
        })),
      })
      .pipe(
        timeout(EVALUATION_TIMEOUT_MS),
        map((response) => response.data),
      );
  }

  /**
   * Any number of keys, one request after the other. Emits after each request the conformities
   * known so far, by position in `keys`.
   */
  evaluateAll(keys: EvaluatedKeyDTO[]): Observable<KeyConformityDTO[]> {
    return from(inBatches(keys)).pipe(
      concatMap((batch) => this.evaluate(batch)),
      scan((known, more) => [...known, ...more], [] as KeyConformityDTO[]),
    );
  }

  /** What the community's regulator allows; null when the service does not answer. */
  rules(): Observable<KeyRulesDTO | null> {
    return this.cachedGet<ApiResponse<KeyRulesDTO>>('keys-rules', this.apiAddress + '/rules').pipe(
      map((response) => response.data),
      catchError(() => of(null)),
    );
  }

  /** Follows a key being typed. `null`: there is nothing to evaluate yet. */
  live(drafts: Observable<EvaluatedKeyDTO | null>): Observable<LiveConformity> {
    return defer(() => {
      let last: KeyConformityDTO | null = null;
      return drafts.pipe(
        switchMap((draft) => {
          if (draft === null) {
            last = null;
            return of(NO_CONFORMITY);
          }
          return concat(
            of({ conformity: last, pending: true, unavailable: false }),
            timer(EVALUATION_DELAY_MS).pipe(
              switchMap(() => this.evaluate([draft])),
              tap(([conformity]) => (last = conformity)),
              map(([conformity]) => ({ conformity, pending: false, unavailable: false })),
              catchError(() => {
                last = null;
                return of({ conformity: null, pending: false, unavailable: true });
              }),
            ),
          );
        }),
      );
    });
  }
}

function inBatches(keys: EvaluatedKeyDTO[]): EvaluatedKeyDTO[][] {
  const batches: EvaluatedKeyDTO[][] = [];
  let consumers = Infinity;
  for (const key of keys) {
    const size = key.iterations.reduce((sum, iteration) => sum + iteration.consumers.length, 0);
    if (consumers + size > MAX_CONSUMERS || batches[batches.length - 1].length === MAX_KEYS) {
      batches.push([]);
      consumers = 0;
    }
    batches[batches.length - 1].push(key);
    consumers += size;
  }
  return batches;
}
