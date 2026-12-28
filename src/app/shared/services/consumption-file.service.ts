import { HttpErrorResponse } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { catchError, Observable, throwError } from 'rxjs';

import { environments } from '../../../environments/environments';
import { ServiceBase } from './service.base';

/**
 * Turns the files a manager has (RESA, ORES, a table of their own) into the
 * canonical CSV that the simulation and generation services read. See
 * `shared/utils/canonical-consumption` for its layout.
 */
@Injectable({
  providedIn: 'root',
})
export class ConsumptionFileService extends ServiceBase {
  private readonly apiAddress = environments.apiUrl + '/sharing_operations';

  /** Reads 1 to 3 files as one set of series. Nothing is stored server-side. */
  normalize(files: readonly File[]): Observable<string> {
    const formData = new FormData();
    for (const file of files) formData.append('files', file);

    return this.http
      .post(`${this.apiAddress}/consumptions/normalize`, formData, { responseType: 'text' })
      .pipe(catchError((error: HttpErrorResponse) => throwError(() => withJsonBody(error))));
  }
}

/**
 * Asking for text makes HttpClient hand over an error's body as text too, while
 * `extractApiErrorMessage` looks for the backend's message in a parsed one.
 */
function withJsonBody(error: HttpErrorResponse): HttpErrorResponse {
  if (typeof error.error !== 'string') return error;
  try {
    return new HttpErrorResponse({
      error: JSON.parse(error.error) as unknown,
      headers: error.headers,
      status: error.status,
      statusText: error.statusText,
      url: error.url ?? undefined,
    });
  } catch {
    // Not from the backend: nginx's own 413 page, for instance.
    return error;
  }
}
