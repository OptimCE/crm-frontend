import { Injectable } from '@angular/core';
import { environments } from '../../../environments/environments';
import {
  CompleteMeterDataDTO,
  CreateMeterDTO,
  DeleteFutureMeterDataDTO,
  MeterConsumptionDTO,
  MeterConsumptionQuery,
  MeterMapDTO,
  MeterMapQuery,
  MeterPartialQuery,
  MetersDTO,
  PartialMeterDTO,
  PatchMeterDataDTO,
  UpdateFutureMeterDataDTO,
  UpdateMeterAddressDTO,
  UpdateMeterDTO,
} from '../dtos/meter.dtos';
import { ApiResponse, ApiResponsePaginated } from '../../core/dtos/api.response';
import { catchError, map, Observable, tap } from 'rxjs';
import { ServiceBase } from './service.base';
import { HttpErrorResponse } from '@angular/common/http';

@Injectable({
  providedIn: 'root',
})
export class MeterService extends ServiceBase {
  private readonly apiAddress: string;

  constructor() {
    super();
    this.apiAddress = environments.apiUrl + '/meters';
  }

  getMetersList(
    query: MeterPartialQuery,
  ): Observable<ApiResponsePaginated<PartialMeterDTO[] | string>> {
    return this.cachedGet<ApiResponsePaginated<PartialMeterDTO[] | string>>(
      `meters-list:${JSON.stringify(query)}`,
      this.apiAddress + '/',
      query,
    );
  }

  /**
   * Every plottable meter of the active community, for the map view.
   *
   * Not paginated — the backend caps it and reports `truncated` in the body.
   * The `meters-map` prefix is already covered by COMMUNITY_SCOPED_CACHE_PREFIXES
   * via its `meters` entry, so switching community clears it.
   */
  getMetersMap(query: MeterMapQuery): Observable<ApiResponse<MeterMapDTO | string>> {
    return this.cachedGet<ApiResponse<MeterMapDTO | string>>(
      `meters-map:${JSON.stringify(query)}`,
      this.apiAddress + '/map',
      query,
    );
  }

  getMeter(id: string): Observable<ApiResponse<MetersDTO | string>> {
    return this.cachedGet<ApiResponse<MetersDTO | string>>(
      `meters:${id}`,
      this.apiAddress + `/${id}`,
    );
  }

  getMeterConsumptions(
    id: string,
    query: MeterConsumptionQuery,
  ): Observable<ApiResponse<MeterConsumptionDTO | string>> {
    return this.cachedGet<ApiResponse<MeterConsumptionDTO | string>>(
      `meters-consumptions:${id}/${JSON.stringify(query)}`,
      this.apiAddress + `/${id}/consumptions`,
      query,
    );
  }

  downloadMeterConsumptions(
    id: string,
    query: MeterConsumptionQuery,
  ): Observable<{ blob: Blob; filename: string }> {
    return this.http
      .get(this.apiAddress + '/' + id + '/consumptions/download', {
        observe: 'response',
        responseType: 'blob',
        params: { ...query },
      })
      .pipe(
        map((response) => {
          const blob = response.body as Blob;

          const contentDisposition = response.headers.get('content-disposition');
          let filename = 'consumptions.xlsx';
          if (contentDisposition) {
            const match = contentDisposition.match(/filename="(.+)"/);
            if (match?.[1]) {
              filename = match[1];
            }
          }

          return { blob, filename };
        }),
        catchError((error: HttpErrorResponse) => this.blobErrorHandler(error)),
      );
  }

  addMeter(create_meter: CreateMeterDTO): Observable<ApiResponse<string>> {
    return this.http.post<ApiResponse<string>>(this.apiAddress + '/', create_meter).pipe(
      tap(() => {
        this.cache.invalidate('meters-list');
        this.cache.invalidate('meters-map');
      }),
    );
  }

  updateMeter(updated_meter: UpdateMeterDTO): Observable<ApiResponse<string>> {
    return this.http.put<ApiResponse<string>>(this.apiAddress + '/', updated_meter).pipe(
      tap(() => {
        this.cache.invalidate('meters-list');
        this.cache.invalidate('meters-map');
        this.cache.invalidate(`meters:${updated_meter.EAN}`);
      }),
    );
  }

  /**
   * Repair a meter's address, touching nothing else.
   *
   * Invalidates the same three caches a full update does — the address is on the
   * list row, the map point and the detail view.
   */
  updateMeterAddress(update: UpdateMeterAddressDTO): Observable<ApiResponse<string>> {
    return this.http.patch<ApiResponse<string>>(this.apiAddress + '/address', update).pipe(
      tap(() => {
        this.cache.invalidate('meters-list');
        this.cache.invalidate('meters-map');
        this.cache.invalidate(`meters:${update.EAN}`);
      }),
    );
  }

  patchMeterData(patch_meter_data: PatchMeterDataDTO): Observable<ApiResponse<string>> {
    return this.http.patch<ApiResponse<string>>(this.apiAddress + '/data', patch_meter_data).pipe(
      tap(() => {
        this.cache.invalidate('meters-list');
        this.cache.invalidate('meters-map');
        this.cache.invalidate(`meters:${patch_meter_data.EAN}`);
      }),
    );
  }

  /**
   * Edit a record that has not started yet, its start date included, or correct the start date
   * alone of one that has. Omitted fields are unchanged.
   */
  updateFutureMeterData(
    ean: string,
    update: UpdateFutureMeterDataDTO,
  ): Observable<ApiResponse<string>> {
    return this.http
      .patch<ApiResponse<string>>(this.apiAddress + '/data/future', update)
      .pipe(tap(() => this.invalidateFutureRecord(ean)));
  }

  /**
   * Delete a record that has not started yet. With `active_previous_meter_data`, the previous
   * record takes over its period.
   */
  deleteFutureMeterData(
    ean: string,
    deletion: DeleteFutureMeterDataDTO,
  ): Observable<ApiResponse<string>> {
    return this.http
      .patch<ApiResponse<string>>(this.apiAddress + '/data/delete', deletion)
      .pipe(tap(() => this.invalidateFutureRecord(ean)));
  }

  /**
   * Fill fields that are empty on the meter and on its record in force, without creating a period.
   * The meter's row also shows in the meters tab of its sharing operation.
   */
  completeMeterData(complete: CompleteMeterDataDTO): Observable<ApiResponse<string>> {
    return this.http.patch<ApiResponse<string>>(this.apiAddress + '/data/complete', complete).pipe(
      tap(() => {
        this.cache.invalidate('meters-list');
        this.cache.invalidate('meters-map');
        this.cache.invalidate(`meters:${complete.EAN}`);
        this.cache.invalidate('sharing-operation-meters-list');
      }),
    );
  }

  /** A future record is on the meter's page and in the tabs of the operation it enters or leaves. */
  private invalidateFutureRecord(ean: string): void {
    this.cache.invalidate('meters-list');
    this.cache.invalidate('meters-map');
    this.cache.invalidate(`meters:${ean}`);
    this.cache.invalidate('sharing-operation-meters-list');
    this.cache.invalidate('sharing-operation:');
  }

  deactivateMeter(ean: string, date: string): Observable<ApiResponse<string>> {
    return this.http
      .patch<ApiResponse<string>>(this.apiAddress + '/data/deactivate', { EAN: ean, date })
      .pipe(
        tap(() => {
          this.cache.invalidate('meters-list');
          this.cache.invalidate('meters-map');
          this.cache.invalidate(`meters:${ean}`);
        }),
      );
  }

  deleteMeter(id: string): Observable<ApiResponse<string>> {
    return this.http.delete<ApiResponse<string>>(this.apiAddress + '/' + id).pipe(
      tap(() => {
        this.cache.invalidate('meters-list');
        this.cache.invalidate('meters-map');
        this.cache.invalidate(`meters:${id}`);
      }),
    );
  }
}
