import { PaginationQuery } from './query.dtos';
import { AddressDTO, CreateAddressDTO } from './address.dtos';
import { MembersPartialDTO } from './member.dtos';
import {
  ClientType,
  InjectionStatus,
  MeterDataStatus,
  MeterGeoPrecision,
  MeterRate,
  PhaseCategory,
  ProductionChain,
  ReadingFrequency,
  TarifGroup,
} from '../types/meter.types';
import { SharingOperationPartialDTO } from './sharing_operation.dtos';

/** Provenance of `meter_data.grd`. */
export type GrdSource = 'auto' | 'manual';

/**
 * A field a meter still lacks, as the API names it in `missing_fields` (crm-backend,
 * src/shared/meter/completeness.ts). None of them is required to create a meter; each is a warning.
 * `address` and `meter_number` are on the meter; the others on its record in force (or, before the
 * meter starts, its first one); the last three only for a producing meter.
 */
export type MeterMissingField =
  | 'address'
  | 'meter_number'
  | 'grd'
  | 'holder'
  | 'injection_status'
  | 'total_generating_capacity'
  | 'production_chain';

/**
 * Query parameters for filtering and paginating a list of meters.
 */
export interface MeterPartialQuery extends PaginationQuery {
  street?: string;
  postcode?: number;
  address_number?: string;
  /**
   * Restrict to meters that ARE (true) or are NOT (false) usably on the map.
   *
   * `false` is the repair queue, and it means more than "no coordinate": an
   * address pinned to its commune centroid has one, but every meter in that
   * commune sits stacked on the same point.
   */
  located?: boolean;
  city?: string;
  supplement?: string;
  EAN?: string;
  meter_number?: string;
  status?: MeterDataStatus;
  sharing_operation_id?: number;
  not_sharing_operation_id?: number;
  holder_id?: number;
  /** Only the meters that lack a field (true), or only the complete ones (false). */
  incomplete?: boolean;
}

/**
 * Query parameters for retrieving meter consumption data.
 */
export interface MeterConsumptionQuery {
  date_start?: string;
  date_end?: string;
}

/**
 * Simplified DTO for a meter (partial view), typically used in lists.
 */
export interface PartialMeterDTO {
  EAN: string;
  /** Null until somebody fills it in, like `address`. */
  meter_number: string | null;
  address: AddressDTO | null;
  holder?: MembersPartialDTO;
  status: MeterDataStatus;
  /** The meter data record selected for this view, only while it has not started: what edits it. */
  id_meter_data?: number;
  /**
   * Start date (`YYYY-MM-DD`) of the meter data record selected for this view.
   * In sharing-operation tabs, lets the UI tell whether the row is a future-only
   * scheduled record (eligible for hard delete) or already-active.
   */
  start_date?: string;
  /** End date (`YYYY-MM-DD`) of the meter data record selected for this view, if closed. */
  end_date?: string;
  sharing_operation?: SharingOperationPartialDTO;
  /**
   * Injection status of the meter data record selected for this view.
   * `null`/absent means the meter is a pure offtake point — a consumer.
   * Use {@link isConsumerMeter} rather than testing this directly: the frontend enum carries an
   * extra `NONE` member that the backend expresses as `null`.
   */
  injection_status?: InjectionStatus | null;
  /**
   * The fields the meter lacks; empty when it is complete. Only on the manager's meters list:
   * absent means "not evaluated", never "complete".
   */
  missing_fields?: MeterMissingField[];
}

/**
 * Whether a meter is a pure offtake point (a consumer) rather than an injection/production point.
 *
 * The backend leaves `injection_status` null for consumers, while the frontend enum also has a
 * `NONE` member — both must count as "consumer".
 */
export function isConsumerMeter(meter: Pick<PartialMeterDTO, 'injection_status'>): boolean {
  return meter.injection_status == null || meter.injection_status === InjectionStatus.NONE;
}

/**
 * The `injection_status` to send: `NONE` travels as absent.
 *
 * The backend enum has no `NONE` member (its DTO answers 422 "doit être de type 'InjectionStatus'"
 * and the column's CHECK only allows 1-4); "no injection" is a null column there.
 */
export function injectionStatusForApi(status?: InjectionStatus): InjectionStatus | undefined {
  return status === InjectionStatus.NONE ? undefined : status;
}

/**
 * The `production_chain` to send: `NONE` travels as absent, like {@link injectionStatusForApi}
 * (the backend enum and the column's CHECK stop at `OTHER`).
 */
export function productionChainForApi(chain?: ProductionChain): ProductionChain | undefined {
  return chain === ProductionChain.NONE ? undefined : chain;
}

/**
 * The `injection_status` to send in a PATCH: `NONE` travels as an explicit `null`, which clears it.
 *
 * Absent is not enough here: the backend carries an omitted field over from the meter's previous
 * configuration, so switching a producer to "Aucun" would silently keep its old status.
 */
export function injectionStatusForPatch(status: InjectionStatus): InjectionStatus | null {
  return status === InjectionStatus.NONE ? null : status;
}

/**
 * The `production_chain` to send in a PATCH: `NONE` travels as `null`, like
 * {@link injectionStatusForPatch}.
 */
export function productionChainForPatch(chain: ProductionChain): ProductionChain | null {
  return chain === ProductionChain.NONE ? null : chain;
}

/** The option a stored `injection_status` stands for: the backend stores "Aucun" as `null`. */
export function injectionStatusFromApi(
  status: InjectionStatus | null | undefined,
): InjectionStatus {
  return status ?? InjectionStatus.NONE;
}

/** The option a stored `production_chain` stands for: the backend stores "Aucun" as `null`. */
export function productionChainFromApi(chain: ProductionChain | null | undefined): ProductionChain {
  return chain ?? ProductionChain.NONE;
}

/**
 * DTO representing detailed meter configuration and status for a specific period (history/current/future).
 */
export interface MetersDataDTO {
  id: number;
  /** A field nobody filled in is `null`, never `""` or `0`. */
  description: string | null;
  sampling_power: number | null;
  status: MeterDataStatus;
  amperage: number | null;
  rate: MeterRate;
  client_type: ClientType;
  start_date: string;
  end_date?: string;
  /** `null` = no injection ("Aucun"); read it through {@link injectionStatusFromApi}. */
  injection_status: InjectionStatus | null;
  /** `null` = no production ("Aucun"); read it through {@link productionChainFromApi}. */
  production_chain: ProductionChain | null;
  totalGenerating_capacity: number | null;
  member?: MembersPartialDTO;
  /** Stable operator id ("ores", "fluvius-imewo", "elia"); a legacy name on older records; null = unknown. */
  grd: string | null;
  /** How `grd` was set: prefilled from the address, or chosen by hand. `null` = unknown. */
  grd_source?: GrdSource | null;
  /** belgian-dso-map version that prefilled `grd`, when `grd_source` is `auto`. */
  grd_data_version?: string | null;
  sharing_operation?: SharingOperationPartialDTO;
}

/**
 * Full DTO including physical properties and timeline of data configurations.
 */
export interface MetersDTO {
  EAN: string;
  /** Null until somebody fills it in, like `address` and `phases_number`. */
  meter_number: string | null;
  address: AddressDTO | null;
  holder?: MembersPartialDTO;
  tarif_group: TarifGroup;
  phases_number: PhaseCategory | null;
  reading_frequency: ReadingFrequency;
  meter_data?: MetersDataDTO;
  meter_data_history?: MetersDataDTO[];
  futur_meter_data?: MetersDataDTO[];
  /** The fields the meter lacks (manager's detail only); empty when it is complete. */
  missing_fields?: MeterMissingField[];
}

/**
 * DTO containing time-series consumption/injection data.
 */
export interface MeterConsumptionDTO {
  /**
   * EAN code.
   */

  EAN: string;
  /**
   * Array of timestamps.
   */

  timestamps: string[];
  /**
   * Gross consumption values.
   */

  gross: number[];
  /**
   * Net consumption values.
   */

  net: number[];
  /**
   * Shared consumption values.
   */

  shared: number[];
  /**
   * Gross injection values.
   */

  inj_gross: number[];
  /**
   * Net injection values.
   */

  inj_net: number[];
  /**
   * Shared injection values.
   */

  inj_shared: number[];
}

/**
 * DTO for creating or updating a MeterData configuration period. An optional field left out is
 * inherited from the previous record; sent `null`, it is empty in the new one.
 */
export interface CreateMeterDataDTO {
  start_date: string;

  end_date?: string;

  status: MeterDataStatus;

  rate: MeterRate;

  client_type: ClientType;

  description?: string | null;

  sampling_power?: number | null;

  amperage?: number | null;

  /** Stable operator id. Omitted on a PATCH = keep the previous one with its provenance; null = none. */
  grd?: string | null;

  /** Sent with `grd`: `auto` when the address lookup chose it and the user kept it. */
  grd_source?: GrdSource;

  /** Sent with `grd_source: 'auto'` only (`2026.10.0`, `-draft` on unreleased data). */
  grd_data_version?: string;

  injection_status?: InjectionStatus;

  production_chain?: ProductionChain;

  total_generating_capacity?: number | null;

  member_id?: number;

  sharing_operation_id?: number;
}

/**
 * DTO for creating a new physical meter and its initial configuration.
 */
export interface CreateMeterDTO {
  EAN: string;
  /** Optional: absent or null is stored as NULL. */
  meter_number?: string | null;
  /** Optional, and whole (street, number, postcode, city) or absent. */
  address?: CreateAddressDTO | null;
  tarif_group: TarifGroup;
  phases_number?: PhaseCategory | null;
  reading_frequency: ReadingFrequency;
  initial_data: CreateMeterDataDTO;
}

/**
 * DTO for patching meter data configuration.
 * Requires EAN to identify the meter to update.
 */
export interface PatchMeterDataDTO extends Omit<
  CreateMeterDataDTO,
  'injection_status' | 'production_chain'
> {
  EAN: string;
  /** Omitted = unchanged; `null` = cleared ("Aucun"). See {@link injectionStatusForPatch}. */
  injection_status?: InjectionStatus | null;
  /** Omitted = unchanged; `null` = cleared ("Aucun"). See {@link productionChainForPatch}. */
  production_chain?: ProductionChain | null;
}
/**
 * Body of `PUT /meters/`. Omitted = unchanged; `null` clears an optional field (meter number,
 * address, phases). An address equal to the stored one keeps it.
 */
export interface UpdateMeterDTO {
  EAN: string;
  meter_number?: string | null;
  address?: CreateAddressDTO | null;
  tarif_group?: TarifGroup;
  phases_number?: PhaseCategory | null;
  reading_frequency?: ReadingFrequency;
}

/**
 * Body of `PATCH /meters/data/complete`: fills fields that are EMPTY on the meter and on its record in
 * force, without creating a period. A field that already holds another value is refused, and so are
 * the holder and the sharing operation (dated changes): send only what was empty.
 */
export interface CompleteMeterDataDTO {
  EAN: string;
  meter_number?: string;
  address?: CreateAddressDTO;
  phases_number?: PhaseCategory;
  grd?: string;
  grd_source?: GrdSource;
  grd_data_version?: string;
  injection_status?: InjectionStatus;
  production_chain?: ProductionChain;
  total_generating_capacity?: number;
  sampling_power?: number;
  amperage?: number;
  description?: string;
}

/**
 * Body of `PATCH /meters/data/future`: edits a record that has not started yet, in place, or
 * corrects the start date of one that has (`start_date` alone, not after today).
 * Omitted = unchanged; `null` = cleared, for the fields that may be empty.
 */
export interface UpdateFutureMeterDataDTO {
  id_meter_data: number;
  /** After the previous record's start and before the next one's; it may be in the past. */
  start_date?: string;
  end_date?: string | null;
  status?: MeterDataStatus;
  rate?: MeterRate;
  client_type?: ClientType;
  description?: string | null;
  sampling_power?: number | null;
  amperage?: number | null;
  grd?: string | null;
  grd_source?: GrdSource;
  grd_data_version?: string;
  injection_status?: InjectionStatus | null;
  production_chain?: ProductionChain | null;
  total_generating_capacity?: number | null;
  member_id?: number | null;
  sharing_operation_id?: number | null;
}

/** Every configuration record of a meter, oldest first. */
export function meterRecords(
  meter: Pick<MetersDTO, 'meter_data' | 'meter_data_history' | 'futur_meter_data'>,
): MetersDataDTO[] {
  return [
    ...(meter.meter_data_history ?? []),
    ...(meter.meter_data ? [meter.meter_data] : []),
    ...(meter.futur_meter_data ?? []),
  ].sort((a, b) => a.start_date.localeCompare(b.start_date));
}

export interface DeleteFutureMeterDataDTO {
  id_meter_data: number;
  active_previous_meter_data?: boolean;
}

/**
 * Query for the meters map. Same filters as the list; the map is not paginated,
 * so `page`/`limit` are deliberately excluded rather than sent and ignored.
 */
export type MeterMapQuery = Omit<MeterPartialQuery, 'page' | 'limit'>;

/** One plottable meter. */
export interface MeterMapPointDTO {
  EAN: string;
  latitude: number;
  longitude: number;
  geo_precision: MeterGeoPrecision | null;
  status: MeterDataStatus;
  /** Null/absent means a pure offtake point — a consumer. See {@link isConsumerMeter}. */
  injection_status?: InjectionStatus | null;
  holder_name?: string;
  sharing_operation_id?: number;
  sharing_operation_name?: string;
  /** Only set by the member-scoped endpoint, whose meters can span communities. */
  community_name?: string;
}

/**
 * The meters map payload.
 *
 * The counters are load-bearing, not diagnostics: at launch most addresses have
 * no coordinates, and without them the map would show a fraction of the
 * community as though it were the whole of it.
 */
export interface MeterMapDTO {
  points: MeterMapPointDTO[];
  /** Meters passing the filters, geocoded or not. */
  total_matching: number;
  /** Of those, the ones that have coordinates. */
  total_plottable: number;
  missing_coordinates: number;
  /** Plotted, but on a commune centroid rather than a building. */
  approximate: number;
  /** True when `cap` cut the result short. */
  truncated: boolean;
  cap: number;
}

/** Whether a point's coordinate is precise enough to be treated as an address. */
export function isExactMeterPoint(point: Pick<MeterMapPointDTO, 'geo_precision'>): boolean {
  return point.geo_precision !== null && point.geo_precision <= MeterGeoPrecision.STREET;
}

/**
 * Body of `PATCH /meters/address`.
 *
 * Narrower than {@link UpdateMeterDTO} on purpose: that one is a full replace
 * and also carries meter_number, tarif_group, phases_number and
 * reading_frequency, none of which the meters LIST provides. Repairing through
 * it would mean refetching every meter just to echo its configuration back.
 */
export interface UpdateMeterAddressDTO {
  EAN: string;
  address: CreateAddressDTO;
}
