import { PaginationQuery, Sort } from './query.dtos';

/**
 * DTO for querying keys with pagination and filtering.
 */
export interface KeyPartialQuery extends PaginationQuery {
  description?: string;
  name?: string;
  sort_name?: Sort;
  sort_description?: Sort;
}

/** What the regulator's rules say of a key. Always computed by the backend, never chosen. */
export type ConformityStatus = 'INVALID' | 'STANDARD' | 'NON_STANDARD' | 'NOT_EVALUATED';

/** How an iteration shares its volume. MIXED: fixed shares and prorata side by side. */
export type KeyType = 'EGALITARIAN' | 'SPECIFIC' | 'PRORATA' | 'MIXED';

/** One reason behind a status. The sentence of each code is in the translations. */
export interface KeyConformityReasonDTO {
  code: string;
  severity: 'INVALID' | 'NON_STANDARD';
  /** Number of the iteration concerned; absent when it is the whole key. */
  iteration?: number;
  /** Name of the participant concerned. */
  participant?: string;
  /** What the sentence quotes. Shares are fractions of 1. */
  params?: Record<string, number | string | string[]>;
}

export interface KeyConformityIterationDTO {
  number: number;
  type: KeyType;
  /** Share of the injection still in reserve that the iteration hands out (1 = all of it). */
  injection_share: number;
}

export interface KeyConformityDTO {
  status: ConformityStatus;
  regulator: string | null;
  /** Every reason, never only the first one. */
  reasons: KeyConformityReasonDTO[];
  iterations: KeyConformityIterationDTO[];
}

/** What the community's regulator allows in a key. */
export interface KeyRulesDTO {
  regulator: string | null;
  /** False when the regulator has no rules: keys are then not evaluated. */
  evaluated: boolean;
  /** null: no limit. */
  max_iterations: number | null;
  key_types: KeyType[];
  reference: { document: string; date: string; url: string } | null;
}

/**
 * Partial DTO representing a key (summary view).
 */
export interface KeyPartialDTO {
  id: number;
  name: string;
  description: string;
  /** Absent where a key is only named (a sharing operation's keys). */
  conformity?: KeyConformityDTO;
}
/**
 * DTO representing a consumer within an iteration.
 */
export interface ConsumerDTO {
  id: number;
  name: string;
  energy_allocated_percentage: number;
}
/**
 * DTO representing an iteration of the key distribution.
 */
export interface IterationDTO {
  id: number;
  number: number;
  energy_allocated_percentage: number;
  consumers: ConsumerDTO[];
}
/**
 * Full DTO representing a key, including its iterations.
 */
export interface KeyDTO extends KeyPartialDTO {
  iterations: IterationDTO[];
}

/**
 * DTO for creating a new consumer.
 */
export interface CreateConsumerDTO {
  name: string;
  energy_allocated_percentage: number;
}

/**
 * DTO for creating a new iteration.
 */
export interface CreateIterationDTO {
  number: number;
  energy_allocated_percentage: number;
  consumers: CreateConsumerDTO[];
}

/** A key to evaluate, saved or not. */
export interface EvaluatedKeyDTO {
  iterations: CreateIterationDTO[];
}

/**
 * DTO for creating a new key.
 */
export interface CreateKeyDTO {
  name: string;
  description: string;
  iterations: CreateIterationDTO[];
}

/**
 * DTO for updating an existing key.
 */
export interface UpdateKeyDTO {
  id: number;
  name: string;
  description: string;
  iterations: CreateIterationDTO[];
}
