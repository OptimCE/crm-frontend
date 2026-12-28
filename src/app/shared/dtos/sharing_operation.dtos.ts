import { PaginationQuery, Sort } from './query.dtos';
import {
  ProximityBasis,
  SharingKeyStatus,
  SharingOperationType,
} from '../types/sharing_operation.types';
import { KeyPartialDTO } from './key.dtos';
import { MeterDataStatus } from '../types/meter.types';
import { MunicipalityPartialDTO } from './municipality.dtos';
import { AddressDTO, CreateAddressDTO } from './address.dtos';
/**
 * Query parameters for filtering and paginating a list of sharing operations.
 */
export interface SharingOperationPartialQuery extends PaginationQuery {
  name?: string;
  type?: string;
  /** Filter operations to those covering at least one of these municipality NIS codes. */
  municipality_nis_codes?: number[];
  sort_name?: Sort;
  sort_type?: Sort;
}

export enum SharingOperationMetersQueryType {
  PAST = 1,
  NOW = 2,
  FUTURE = 3,
  /**
   * Point-in-time snapshot: the meters registered in the operation on an arbitrary date,
   * past or future. Driven by `at`.
   */
  AT_DATE = 4,
}

export interface SharingOperationMetersQuery extends PaginationQuery {
  street?: string;
  postcode?: number;
  address_number?: number;
  city?: string;
  supplement?: string;
  EAN?: string;
  meter_number?: string;
  status?: MeterDataStatus;
  holder_id?: number;
  /** PAST tab range-overlap filter: lower bound (`YYYY-MM-DD`). */
  start_date_from?: string;
  /** PAST tab range-overlap filter: upper bound (`YYYY-MM-DD`). */
  end_date_to?: string;
  /** FUTURE tab snapshot date (`YYYY-MM-DD`). Defaults to tomorrow on the backend. */
  future_at?: string;
  /**
   * AT_DATE snapshot date (`YYYY-MM-DD`). Defaults to today on the backend.
   * Both window bounds are inclusive, so a meter leaving the operation on this date is still returned.
   */
  at?: string;
  type: SharingOperationMetersQueryType;
}

/**
 * Query parameters for retrieving sharing operation consumption data.
 */
export interface SharingOperationConsumptionQuery {
  date_start?: string;
  date_end?: string;
}

/**
 * A commune covered by a sharing operation, with the neighbourhoods named in it
 * (CER and CEC; always empty for a sharing within a building).
 */
export interface SharingOperationMunicipalityDTO extends MunicipalityPartialDTO {
  /** Absent from a backend that predates the territory rule: read it as `[]`. */
  districts?: string[];
}

/** The neighbourhoods named in one covered commune, as sent to the API. */
export interface MunicipalityDistrictsDTO {
  nis_code: number;
  districts: string[];
}

/**
 * Simplified DTO for a sharing operation (partial view), typically used in lists.
 */
export interface SharingOperationPartialDTO {
  id: number;
  name: string;
  type: SharingOperationType;
  municipalities: SharingOperationMunicipalityDTO[];
  /** Why a CER covers several communes; null otherwise (absent from an older backend). */
  proximity_basis?: ProximityBasis | null;
}
/**
 * DTO representing a key associated with a sharing operation.
 */
export interface SharingOperationKeyDTO {
  id: number;
  key: KeyPartialDTO;
  start_date: Date;
  end_date: Date;
  status: SharingKeyStatus;
}
/**
 * Full DTO including keys and history for a sharing operation.
 */
export interface SharingOperationDTO extends SharingOperationPartialDTO {
  is_public: boolean;
  /** Regulator inherited (read-only) from the parent community. */
  community_regulator?: string;
  /** The building of a sharing within a building, when recorded. Managers only. */
  building_address?: AddressDTO | null;
  key: SharingOperationKeyDTO;
  key_waiting_approval?: SharingOperationKeyDTO;
}

/**
 * DTO containing time-series consumption/injection data for a sharing operation.
 */
export interface SharingOpConsumptionDTO {
  id: number;
  timestamps: string[];
  gross: number[];
  net: number[];
  shared: number[];
  inj_gross: number[];
  inj_net: number[];
  inj_shared: number[];
}

/**
 * Monthly consumption-data coverage for a sharing operation. One entry per month
 * (Brussels calendar) that has any data; `month` is `'YYYY-MM'`, `count` is the
 * number of 15-minute rows present that month (a completeness signal).
 */
export interface SharingOpConsumptionCoverageDTO {
  month: string;
  count: number;
}

/**
 * DTO for creating a new sharing operation. Municipalities are optional at
 * creation; the operation defaults to private and can only be made public
 * once at least one municipality is attached.
 */
export interface CreateSharingOperationDTO {
  name: string;
  type: SharingOperationType;
  municipality_nis_codes?: number[];
  /** Required by the API for a CER over several communes. */
  proximity_basis?: ProximityBasis | null;
  /** The whole set: a commune it does not name has no neighbourhood. */
  municipality_districts?: MunicipalityDistrictsDTO[];
  /** Sharing within a building only; `null` clears it, omitted keeps it. */
  building_address?: CreateAddressDTO | null;
}

/**
 * DTO for replacing the full set of municipalities linked to a sharing operation.
 * Empty arrays are allowed only on private operations — the backend rejects
 * clearing municipalities on a public operation.
 */
export interface UpdateSharingOperationMunicipalitiesDTO {
  id_sharing: number;
  municipality_nis_codes: number[];
  proximity_basis?: ProximityBasis | null;
  municipality_districts?: MunicipalityDistrictsDTO[];
}

/**
 * DTO for updating an existing sharing operation. All fields are optional;
 * at least one must be provided. When `municipality_nis_codes` is included,
 * it replaces the existing set.
 */
export interface UpdateSharingOperationDTO {
  name?: string;
  type?: SharingOperationType;
  municipality_nis_codes?: number[];
  proximity_basis?: ProximityBasis | null;
  municipality_districts?: MunicipalityDistrictsDTO[];
  building_address?: CreateAddressDTO | null;
}

/**
 * DTO for associating a key with a sharing operation.
 */
export interface AddKeyToSharingOperationDTO {
  id_key: number;
  id_sharing: number;
}

/**
 * DTO for adding meters to a sharing operation.
 */
export interface AddMeterToSharingOperationDTO {
  id_sharing: number;
  /** Calendar date `YYYY-MM-DD` — no time/zone. */
  date: string;
  ean_list: string[];
  /** The GRD already authorises them since `date` (not after today): active, nothing to notify. */
  already_authorised?: boolean;
}

/**
 * DTO for updating the status of a key in a sharing operation.
 */
export interface PatchKeyToSharingOperationDTO {
  id_key: number;
  id_sharing: number;
  status: SharingKeyStatus;
  date: Date;
}

/**
 * DTO for updating the status of a meter within a sharing operation.
 */
export interface PatchMeterToSharingOperationDTO {
  id_meter: string;
  id_sharing: number;
  status: MeterDataStatus;
  /** Calendar date `YYYY-MM-DD` — no time/zone. */
  date: string;
}

/**
 * DTO for removing a meter from a sharing operation.
 *
 * Two modes:
 *  - default (`hard_delete` falsy): close the meter's participation by appending an
 *    INACTIVE record starting at `date` (required).
 *  - `hard_delete = true`: physically delete a not-yet-started future record. `date`
 *    is ignored and the backend rejects the call if the meter has already started.
 */
export interface RemoveMeterFromSharingOperationDTO {
  id_meter: string;
  id_sharing: number;
  /** Calendar date `YYYY-MM-DD` — required unless `hard_delete` is true. */
  date?: string;
  hard_delete?: boolean;
}

/**
 * DTO for updating the visibility of a sharing operation.
 */
export interface PatchSharingOperationVisibilityDTO {
  id_sharing: number;
  is_public: boolean;
}
