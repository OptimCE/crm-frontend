import { Injectable } from '@angular/core';
import { environments } from '../../../environments/environments';
import { ApiResponse, ApiResponsePaginated } from '../../core/dtos/api.response';
import {
  CommunityDetailDTO,
  CommunityQueryDTO,
  CommunityUsersQueryDTO,
  CreateCommunityDTO,
  MyCommunityDTO,
  PatchRoleUserDTO,
  PublicCommunityDTO,
  PublicCommunityDetailDTO,
  PublicCommunityMapDTO,
  PublicCommunityMapQuery,
  RegulatorDTO,
  UpdateCommunityDTO,
  UploadLogoResponse,
  UsersCommunityDTO,
} from '../dtos/community.dtos';
import { Observable, tap } from 'rxjs';
import { ServiceBase } from './service.base';
import {
  SharingOperationPartialDTO,
  SharingOperationPartialQuery,
} from '../dtos/sharing_operation.dtos';

@Injectable({
  providedIn: 'root',
})
export class CommunityService extends ServiceBase {
  private readonly apiAddress: string;

  constructor() {
    super();
    this.apiAddress = environments.apiUrl + '/communities';
  }

  getMyCommunities(
    query: CommunityQueryDTO,
  ): Observable<ApiResponsePaginated<MyCommunityDTO[] | string>> {
    return this.cachedGet<ApiResponsePaginated<MyCommunityDTO[] | string>>(
      `communities-own:${JSON.stringify(query)}`,
      this.apiAddress + '/my-communities',
      query,
    );
  }

  getPublicCommunities(
    query: CommunityQueryDTO,
  ): Observable<ApiResponsePaginated<PublicCommunityDTO[] | string>> {
    return this.cachedGet<ApiResponsePaginated<PublicCommunityDTO[] | string>>(
      `communities-public:${JSON.stringify(query)}`,
      this.apiAddress,
      query,
    );
  }

  /**
   * Every public community as a map zone, with the NIS codes it covers.
   *
   * Unpaginated, unlike getPublicCommunities — the map draws the whole set, and
   * this endpoint deliberately skips the per-row logo presign that makes the
   * list version expensive.
   */
  getPublicCommunityMap(
    query: PublicCommunityMapQuery,
  ): Observable<ApiResponse<PublicCommunityMapDTO[] | string>> {
    return this.cachedGet<ApiResponse<PublicCommunityMapDTO[] | string>>(
      `communities-public-map:${JSON.stringify(query)}`,
      this.apiAddress + '/map',
      query,
    );
  }

  getCommunityDetail(id: number): Observable<ApiResponse<CommunityDetailDTO>> {
    return this.cachedGet<ApiResponse<CommunityDetailDTO>>(
      `community-detail:${id}`,
      this.apiAddress + `/${id}`,
    );
  }

  /**
   * The public face of a public community — presentation and public contact —
   * readable by any signed-in user, member or not. 404 once the community has no
   * public sharing operation any more.
   *
   * The key starts with `communities` on purpose: `updateCommunity` invalidates
   * that prefix, so an admin who edits the public contact sees it right away.
   */
  getPublicCommunityDetail(id: number): Observable<ApiResponse<PublicCommunityDetailDTO>> {
    return this.cachedGet<ApiResponse<PublicCommunityDetailDTO>>(
      `communities-public-detail:${id}`,
      this.apiAddress + `/${id}/public`,
    );
  }

  /** Static reference list of valid regulators (tenant-agnostic, cached). */
  getRegulators(): Observable<ApiResponse<RegulatorDTO[]>> {
    return this.cachedGet<ApiResponse<RegulatorDTO[]>>(
      'regulators',
      this.apiAddress + '/regulators',
    );
  }

  getCommunityPublicSharingOperations(
    id: number,
    query: SharingOperationPartialQuery,
  ): Observable<ApiResponsePaginated<SharingOperationPartialDTO[] | string>> {
    return this.cachedGet<ApiResponsePaginated<SharingOperationPartialDTO[] | string>>(
      `community-public-sharing-ops:${id}:${JSON.stringify(query)}`,
      this.apiAddress + `/${id}/sharing_operations/public`,
      query,
    );
  }

  getUsers(
    query: CommunityUsersQueryDTO,
  ): Observable<ApiResponsePaginated<UsersCommunityDTO[] | string>> {
    return this.cachedGet<ApiResponsePaginated<UsersCommunityDTO[] | string>>(
      `communities-user:${JSON.stringify(query)}`,
      this.apiAddress + '/users',
      query,
    );
  }
  getAdmins(
    query: CommunityUsersQueryDTO,
  ): Observable<ApiResponsePaginated<UsersCommunityDTO[] | string>> {
    return this.cachedGet<ApiResponsePaginated<UsersCommunityDTO[] | string>>(
      `communities-admin:${JSON.stringify(query)}`,
      this.apiAddress + '/admins',
      query,
    );
  }

  createCommunity(created_community: CreateCommunityDTO): Observable<ApiResponse<string>> {
    return this.http.post<ApiResponse<string>>(this.apiAddress + '/', created_community).pipe(
      tap(() => {
        this.cache.invalidate('communities');
      }),
    );
  }

  updateCommunity(updated_community: UpdateCommunityDTO): Observable<ApiResponse<string>> {
    return this.http.put<ApiResponse<string>>(this.apiAddress + '/', updated_community).pipe(
      tap(() => {
        this.cache.invalidate('communities');
        // Not covered by the prefix above: without it the page that just saved
        // re-reads the old detail for the whole cache lifetime.
        this.cache.invalidate('community-detail');
        // The regulator may have changed, and the keys' status follows from it.
        this.cache.invalidate('keys');
      }),
    );
  }

  uploadLogo(file: File): Observable<ApiResponse<UploadLogoResponse>> {
    const formData = new FormData();
    formData.append('file', file);
    return this.http
      .post<ApiResponse<UploadLogoResponse>>(this.apiAddress + '/logo', formData)
      .pipe(
        tap(() => {
          this.cache.invalidate('communities');
          this.cache.invalidate('community-detail');
        }),
      );
  }

  deleteLogo(): Observable<ApiResponse<string>> {
    return this.http.delete<ApiResponse<string>>(this.apiAddress + '/logo').pipe(
      tap(() => {
        this.cache.invalidate('communities');
        this.cache.invalidate('community-detail');
      }),
    );
  }

  patchRoleUser(patched_role_user: PatchRoleUserDTO): Observable<ApiResponse<string>> {
    return this.http.patch<ApiResponse<string>>(this.apiAddress + '/', patched_role_user).pipe(
      tap(() => {
        this.cache.invalidate('communities');
      }),
    );
  }

  leave(id_community: number): Observable<ApiResponse<string>> {
    return this.http.delete<ApiResponse<string>>(this.apiAddress + `/leave/${id_community}`).pipe(
      tap(() => {
        this.cache.invalidate('communities');
      }),
    );
  }

  kick(id_user: number): Observable<ApiResponse<string>> {
    return this.http.delete<ApiResponse<string>>(this.apiAddress + `/kick/${id_user}`).pipe(
      tap(() => {
        this.cache.invalidate('communities');
      }),
    );
  }

  deleteCommunity(id_community: number): Observable<ApiResponse<string>> {
    return this.http.delete<ApiResponse<string>>(this.apiAddress + `/delete/${id_community}`).pipe(
      tap(() => {
        this.cache.invalidate('communities');
      }),
    );
  }
}
