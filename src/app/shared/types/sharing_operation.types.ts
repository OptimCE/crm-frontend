export enum SharingOperationType {
  LOCAL = 1,
  CER = 2,
  CEC = 3,
}

export enum SharingKeyStatus {
  APPROVED = 1,
  PENDING = 2,
  REJECTED = 3,
}

/**
 * Why a CER covers more than one commune (AGW of 17 March 2023, art. 24).
 * Mirrors the backend's `ProximityBasis`; declarative, the CRM does not check it.
 */
export enum ProximityBasis {
  /** Every connection point is downstream of the same high-voltage substation. */
  HV_SUBSTATION = 1,
  /** A production installation lies on several communes. */
  INSTALLATION_ACROSS_MUNICIPALITIES = 2,
  /** A wind turbine within nine kilometres of an adjacent commune. */
  WIND_TURBINE_NEARBY = 3,
}
