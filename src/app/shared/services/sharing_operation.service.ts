import { Injectable } from '@angular/core';
import { environments } from '../../../environments/environments';
import {
  AddKeyToSharingOperationDTO,
  AddMeterToSharingOperationDTO,
  CreateSharingOperationDTO,
  PatchKeyToSharingOperationDTO,
  PatchMeterToSharingOperationDTO,
  PatchSharingOperationVisibilityDTO,
  RemoveMeterFromSharingOperationDTO,
  SharingOpConsumptionCoverageDTO,
  SharingOpConsumptionDTO,
  SharingOperationConsumptionQuery,
  SharingOperationDTO,
  SharingOperationKeyDTO,
  SharingOperationMetersQuery,
  SharingOperationMetersQueryType,
  SharingOperationPartialDTO,
  SharingOperationPartialQuery,
  UpdateSharingOperationDTO,
  UpdateSharingOperationMunicipalitiesDTO,
} from '../dtos/sharing_operation.dtos';
import { catchError, map, Observable, tap } from 'rxjs';
import { ApiResponse, ApiResponsePaginated } from '../../core/dtos/api.response';
import { PartialMeterDTO } from '../dtos/meter.dtos';
import { KeyPartialQuery } from '../dtos/key.dtos';
import { ServiceBase } from './service.base';
import { HttpErrorResponse } from '@angular/common/http';

@Injectable({
  providedIn: 'root',
})
export class SharingOperationService extends ServiceBase {
  private readonly apiAddress: string;

  constructor() {
    super();
    this.apiAddress = environments.apiUrl + '/sharing_operations';
  }

  getSharingOperationList(
    query: SharingOperationPartialQuery,
  ): Observable<ApiResponsePaginated<SharingOperationPartialDTO[] | string>> {
    return this.cachedGet<ApiResponsePaginated<SharingOperationPartialDTO[] | string>>(
      `sharing-operation-list:${JSON.stringify(query)}`,
      this.apiAddress + '/',
      query,
    );
  }

  getSharingOperation(id: number): Observable<ApiResponse<SharingOperationDTO | string>> {
    return this.cachedGet<ApiResponse<SharingOperationDTO | string>>(
      `sharing-operation:${id}`,
      this.apiAddress + `/${id}`,
    );
  }

  getSharingOperationMetersList(
    id: number,
    type: SharingOperationMetersQueryType,
    query: Partial<Omit<SharingOperationMetersQuery, 'type'>> = {},
  ): Observable<ApiResponsePaginated<PartialMeterDTO[] | string>> {
    const fullQuery: SharingOperationMetersQuery = {
      page: 1,
      limit: 10,
      ...query,
      type,
    };
    return this.cachedGet<ApiResponsePaginated<PartialMeterDTO[] | string>>(
      `sharing-operation-meters-list:${id}/${JSON.stringify(fullQuery)}`,
      this.apiAddress + `/${id}/meters`,
      fullQuery,
    );
  }

  getSharingOperationKeysList(
    id: number,
    query: KeyPartialQuery,
  ): Observable<ApiResponsePaginated<SharingOperationKeyDTO[] | string>> {
    return this.cachedGet<ApiResponsePaginated<SharingOperationKeyDTO[] | string>>(
      `sharing-operation-keys:${id}/${JSON.stringify(query)}`,
      this.apiAddress + `/${id}/keys`,
      query,
    );
  }

  getSharingOperationConsumptions(
    id: number,
    query: SharingOperationConsumptionQuery,
  ): Observable<ApiResponse<SharingOpConsumptionDTO | string>> {
    return this.cachedGet<ApiResponse<SharingOpConsumptionDTO | string>>(
      `sharing-operation-consumption:${id}/${JSON.stringify(query)}`,
      this.apiAddress + `/${id}/consumptions`,
      query,
    );
  }

  /**
   * Which months already have consumption data for an operation (aggregated
   * server-side). Cache key sits under the `sharing-operation-consumption:${id}`
   * prefix that `addConsumptionDataToSharing` invalidates, so a new upload clears it.
   */
  getSharingOperationConsumptionCoverage(
    id: number,
  ): Observable<ApiResponse<SharingOpConsumptionCoverageDTO[]>> {
    return this.cachedGet<ApiResponse<SharingOpConsumptionCoverageDTO[]>>(
      `sharing-operation-consumption:${id}/coverage`,
      this.apiAddress + `/${id}/consumptions/coverage`,
    );
  }

  downloadSharingOperationConsumptions(
    id: number,
    query: SharingOperationConsumptionQuery,
  ): Observable<ApiResponse<string> | { blob: Blob; filename: string }> {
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

  createSharingOperation(
    new_sharing_operations: CreateSharingOperationDTO,
  ): Observable<ApiResponse<string>> {
    return this.http.post<ApiResponse<string>>(this.apiAddress + '/', new_sharing_operations).pipe(
      tap(() => {
        this.cache.invalidate('sharing-operation-list');
        this.cache.invalidate('community-public-sharing-ops');
        this.cache.invalidate('communities-public-map');
      }),
    );
  }

  addKeyToSharing(
    new_key_to_operation: AddKeyToSharingOperationDTO,
  ): Observable<ApiResponse<string>> {
    return this.http.post<ApiResponse<string>>(this.apiAddress + '/key', new_key_to_operation).pipe(
      tap(() => {
        this.cache.invalidate(`sharing-operation-keys:${new_key_to_operation.id_sharing}`);
        this.cache.invalidate(`sharing-operation:${new_key_to_operation.id_sharing}`);
      }),
    );
  }

  addMeterToSharing(
    new_meters_to_operation: AddMeterToSharingOperationDTO,
  ): Observable<ApiResponse<string>> {
    return this.http
      .post<ApiResponse<string>>(this.apiAddress + '/meter', new_meters_to_operation)
      .pipe(
        tap(() => {
          this.cache.invalidate('sharing-operation-meters-list');
          this.cache.invalidate(`sharing-operation:${new_meters_to_operation.id_sharing}`);
          // Their own page and the meters list show the operation each meter is in.
          new_meters_to_operation.ean_list.forEach((ean) => this.cache.invalidate(`meters:${ean}`));
          this.cache.invalidate('meters-list');
          this.cache.invalidate('meters-map');
        }),
      );
  }

  addConsumptionDataToSharing(
    formData: FormData,
    idSharingOperation: number,
  ): Observable<ApiResponse<string>> {
    return this.http.post<ApiResponse<string>>(this.apiAddress + '/consumptions', formData).pipe(
      tap(() => {
        this.cache.invalidate(`sharing-operation:${idSharingOperation}`);
        this.cache.invalidate(`sharing-operation-consumption:${idSharingOperation}`);
      }),
    );
  }

  patchKeyStatus(
    patched_key_status: PatchKeyToSharingOperationDTO,
  ): Observable<ApiResponse<string>> {
    return this.http.patch<ApiResponse<string>>(this.apiAddress + '/key', patched_key_status).pipe(
      tap(() => {
        this.cache.invalidate(`sharing-operation-keys:${patched_key_status.id_sharing}`);
      }),
    );
  }

  patchMeterStatus(
    patched_meter_status: PatchMeterToSharingOperationDTO,
  ): Observable<ApiResponse<string>> {
    return this.http
      .patch<ApiResponse<string>>(this.apiAddress + '/meter', patched_meter_status)
      .pipe(
        tap(() => {
          this.cache.invalidate(`sharing-operation:${patched_meter_status.id_sharing}`);
          this.cache.invalidate(`sharing-operation-meters-list:${patched_meter_status.id_sharing}`);
          this.cache.invalidate(`meters:${patched_meter_status.id_meter}`);
          this.cache.invalidate('meters-list');
          this.cache.invalidate('meters-map');
        }),
      );
  }

  updateMunicipalities(
    dto: UpdateSharingOperationMunicipalitiesDTO,
  ): Observable<ApiResponse<string>> {
    // The whole territory (communes, legal ground, neighbourhoods); the id is the URL's.
    const { id_sharing, ...territory } = dto;
    return this.http
      .put<ApiResponse<string>>(this.apiAddress + `/${id_sharing}/municipalities`, territory)
      .pipe(
        tap(() => {
          this.cache.invalidate(`sharing-operation-list`);
          this.cache.invalidate(`sharing-operation:${dto.id_sharing}`);
          this.cache.invalidate('community-public-sharing-ops');
          this.cache.invalidate('communities-public-map');
        }),
      );
  }

  updateSharingOperation(
    id: number,
    dto: UpdateSharingOperationDTO,
  ): Observable<ApiResponse<string>> {
    return this.http.put<ApiResponse<string>>(this.apiAddress + `/${id}`, dto).pipe(
      tap(() => {
        this.cache.invalidate('sharing-operation-list');
        this.cache.invalidate(`sharing-operation:${id}`);
        this.cache.invalidate('community-public-sharing-ops');
        this.cache.invalidate('communities-public-map');
      }),
    );
  }

  patchVisibility(
    patched_sharing: PatchSharingOperationVisibilityDTO,
  ): Observable<ApiResponse<string>> {
    return this.http
      .patch<ApiResponse<string>>(this.apiAddress + '/visibility', patched_sharing)
      .pipe(
        tap(() => {
          this.cache.invalidate(`sharing-operation:${patched_sharing.id_sharing}`);
          this.cache.invalidate('sharing-operation-list');
          this.cache.invalidate('community-public-sharing-ops');
          this.cache.invalidate('communities-public-map');
        }),
      );
  }

  deleteSharingOperation(id: number): Observable<ApiResponse<string>> {
    return this.http.delete<ApiResponse<string>>(this.apiAddress + '/' + id).pipe(
      tap(() => {
        this.cache.invalidate(`sharing-operation:${id}`);
        this.cache.invalidate(`sharing-operation-meters-list:${id}`);
        this.cache.invalidate(`sharing-operation-consumption:${id}`);
        this.cache.invalidate(`sharing-operation-list`);
        this.cache.invalidate('community-public-sharing-ops');
        this.cache.invalidate('communities-public-map');
        // Its meters leave it: every meter page may show it.
        this.cache.invalidate('meters:');
        this.cache.invalidate('meters-list');
        this.cache.invalidate('meters-map');
      }),
    );
  }

  deleteMeterFromSharingOperation(
    id: number,
    removed_meter_status: RemoveMeterFromSharingOperationDTO,
  ): Observable<ApiResponse<string>> {
    return this.http
      .delete<ApiResponse<string>>(this.apiAddress + '/' + id + '/meter', {
        body: removed_meter_status,
      })
      .pipe(
        tap(() => {
          this.cache.invalidate(`sharing-operation-meters-list:${id}`);
          this.cache.invalidate(`meters:${removed_meter_status.id_meter}`);
          this.cache.invalidate('meters-list');
          this.cache.invalidate('meters-map');
        }),
      );
  }
}
