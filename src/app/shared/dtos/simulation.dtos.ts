import { Sort } from './query.dtos';
import { IncompleteMeterDTO, PreviewBlockerDTO } from './crm_data_source.dtos';
import { ColumnMappingDTO } from '../utils/canonical-consumption';

/** Mirrors the simulation-key microservice's SimulationStatus (IntEnum). */
export enum SimulationStatus {
  PENDING = 0,
  SUCCESS = 1,
  FAILED = 2,
}

/** List-row view of a simulation run. */
export interface SimulationPartialDTO {
  id: number;
  name: string;
  status: SimulationStatus;
  id_key: number;
  key_name: string;
}

export interface SimulationConsumerResultDTO {
  name: string;
  energy_allocated_percentage: number;
  consumption_total: number;
  energy_allocated_total: number;
  energy_allocated_consumed_total: number;
  residual_volume_total: number;
  surplus_total: number;
}

export interface SimulationIterationResultDTO {
  number: number;
  energy_allocated_percentage: number;
  consumption_total: number;
  energy_allocated_total: number;
  energy_allocated_consumed_total: number;
  residual_volume_total: number;
  surplus_total: number;
  sharing_rate_total: number;
  self_sufficiency_rate_total: number;
  consumers: SimulationConsumerResultDTO[];
}

export interface SimulationKeyResultDTO {
  name: string;
  description: string;
  consumption_total: number;
  energy_allocated_total: number;
  energy_allocated_consumed_total: number;
  residual_volume_total: number;
  surplus_total: number;
  self_sufficiency_rate_total: number;
  sharing_rate_total: number;
  iterations: SimulationIterationResultDTO[];
}

/**
 * What a run says of the file it was given, for both services.
 *
 * The last three are absent from a service older than the column mapping, and
 * null for a run on the CRM's data.
 */
export interface FileRunOutcomeDTO {
  /** The technical detail of a failure, in English. */
  error_message: string | null;
  /** Why the file could not be used (`FILE_*`); null for any other failure. */
  error_code?: string | null;
  error_params?: Record<string, unknown> | null;
  column_mapping?: ColumnMappingDTO | null;
}

/** Full view of a simulation: scalar result tree + time-series availability. */
export interface SimulationDetailDTO extends SimulationPartialDTO, FileRunOutcomeDTO {
  has_timeseries: boolean;
  /**
   * The result comes from the former calculation method, and a new run would give other
   * figures. Absent from a service older than the correction.
   */
  outdated_calculation?: boolean;
  key_result: SimulationKeyResultDTO | null;
}

/**
 * One value per timestep. null where the run's input had no number: an empty
 * cell of an uploaded file, in a run made before the service refused those.
 */
export type SimulationSeries = (number | null)[];

export interface SimulationConsumerTimeseriesDTO {
  name: string;
  consumption: SimulationSeries;
  energy_allocated: SimulationSeries;
  energy_allocated_consumed: SimulationSeries;
  residual_volume: SimulationSeries;
  surplus: SimulationSeries;
}

export interface SimulationIterationTimeseriesDTO {
  number: number;
  consumption: SimulationSeries;
  energy_allocated: SimulationSeries;
  energy_allocated_consumed: SimulationSeries;
  residual_volume: SimulationSeries;
  surplus: SimulationSeries;
  sharing_rate: SimulationSeries;
  self_sufficiency_rate: SimulationSeries;
  /** Empty when the series were asked with `max_points`. */
  consumers: SimulationConsumerTimeseriesDTO[];
}

/** Per-timestep series for charting (one object per run in object storage). */
export interface SimulationTimeseriesDTO {
  iterations: SimulationIterationTimeseriesDTO[];
  /**
   * Value i of every series is timestep i * stride (from 0). Above 1 when the
   * service sampled the series (`max_points`); absent from an older service.
   */
  stride?: number;
}

export interface SimulationQuery {
  page: number;
  page_size: number;
  name?: string;
  status?: SimulationStatus;
  sort_id?: Sort;
  sort_name?: Sort;
  sort_status?: Sort;
}

/** Start a simulation from an uploaded file, read and matched beforehand. */
export interface CreateSimulationPayload {
  /** The canonical CSV (see `ConsumptionFileService.normalize`). */
  file: File;
  name: string;
  idKey: number;
  /** One column per participant of the key, and the production ones. */
  columnMapping: ColumnMappingDTO;
}

export interface CreateSimulationResponse {
  id: number;
  status: SimulationStatus;
}

/**
 * Start a simulation from the meter readings already in OptimCE.
 *
 * No `file` and no `columnMapping`. The key's participant names must be the
 * EANs of meters that have readings in the period — the preview is where the
 * manager finds out whether they are.
 */
export interface CreateSimulationFromCrmPayload {
  name: string;
  idKey: number;
  idSharingOperation: number;
  /** `YYYY-MM-DD`, inclusive. */
  periodStart: string;
  periodEnd: string;
}

/** Response of `GET /simulation/crm-data-preview`. */
export interface CrmSimulationPreviewDTO {
  /** The single flag the submit button binds to. */
  can_simulate: boolean;
  /** Key participants that matched a meter EAN in the period. */
  matched_participants: string[];
  /** Key participants that matched nothing — the run is blocked while non-empty. */
  unmatched_participants: string[];
  meter_count: number;
  reading_count: number;
  first_timestamp: string | null;
  last_timestamp: string | null;
  total_consumption_kwh: number;
  total_injection_kwh: number;
  incomplete_meters: IncompleteMeterDTO[];
  blockers: PreviewBlockerDTO[];
}
