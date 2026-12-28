import { AbstractControl, ValidationErrors, ValidatorFn } from '@angular/forms';
import { ProximityBasis, SharingOperationType } from '../types/sharing_operation.types';
import { AddressDTO } from '../dtos/address.dtos';
import { MunicipalityPartialDTO } from '../dtos/municipality.dtos';
import { MunicipalityDistrictsDTO } from '../dtos/sharing_operation.dtos';

/**
 * The territory of a sharing operation, as the UI needs it. The rule itself lives
 * in the backend (`crm-backend/src/modules/sharing_operations/shared/territory.ts`);
 * this mirrors it so a form says what is wrong before the request is sent.
 *
 * | Type              | Communes                                   | Below the commune |
 * |-------------------|--------------------------------------------|-------------------|
 * | within a building | 0 or 1                                     | its address       |
 * | CER               | 0 or 1, or several with a ProximityBasis   | neighbourhoods    |
 * | CEC               | any number                                 | neighbourhoods    |
 *
 * Pure and TestBed-free on purpose, like `address-field-source.ts`.
 */

/** Neighbourhoods per commune, as a form holds them. */
export type DistrictsByMunicipality = Record<number, string[]>;

/** Mirrors the backend's territory violations that a form can foresee. */
export type TerritoryIssue = 'building_single_municipality' | 'proximity_basis_required';

/** Whether a CER covers enough communes to need the legal ground for it. */
export function needsProximityBasis(
  type: SharingOperationType | null,
  municipalityCount: number,
): boolean {
  return type === SharingOperationType.CER && municipalityCount > 1;
}

/** CER and CEC name neighbourhoods; a building is described by its address instead. */
export function allowsDistricts(type: SharingOperationType | null): boolean {
  return type === SharingOperationType.CER || type === SharingOperationType.CEC;
}

export function allowsBuildingAddress(type: SharingOperationType | null): boolean {
  return type === SharingOperationType.LOCAL;
}

export function territoryIssue(
  type: SharingOperationType | null,
  municipalityCount: number,
  proximityBasis: ProximityBasis | null,
): TerritoryIssue | null {
  if (type === SharingOperationType.LOCAL && municipalityCount > 1) {
    return 'building_single_municipality';
  }
  if (needsProximityBasis(type, municipalityCount) && proximityBasis == null) {
    return 'proximity_basis_required';
  }
  return null;
}

/**
 * A group validator for a form holding the territory. `readType` says where the
 * type comes from: a control of the same form, or a fixed value (the
 * municipalities editor cannot change it). Reports `{ territory: issue }`.
 */
export function territoryValidator(
  readType: (group: AbstractControl) => SharingOperationType | null,
  names: { municipalities: string; proximityBasis: string } = {
    municipalities: 'municipalities',
    proximityBasis: 'proximity_basis',
  },
): ValidatorFn {
  return (group: AbstractControl): ValidationErrors | null => {
    const municipalities = (group.get(names.municipalities)?.value ?? []) as unknown[];
    const basis = (group.get(names.proximityBasis)?.value ?? null) as ProximityBasis | null;
    const issue = territoryIssue(readType(group), municipalities.length, basis);
    return issue ? { territory: issue } : null;
  };
}

/** What the API expects: one entry per covered commune that has neighbourhoods. */
export function districtsPayload(
  municipalities: readonly Pick<MunicipalityPartialDTO, 'nis_code'>[],
  districts: DistrictsByMunicipality,
  type: SharingOperationType | null,
): MunicipalityDistrictsDTO[] {
  if (!allowsDistricts(type)) {
    return [];
  }
  return municipalities
    .map((m) => ({ nis_code: m.nis_code, districts: cleanDistricts(districts[m.nis_code] ?? []) }))
    .filter((entry) => entry.districts.length > 0);
}

/** Trimmed, inner spaces collapsed, blanks and case-insensitive repeats dropped. */
export function cleanDistricts(names: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of names) {
    const name = raw.trim().replace(/\s+/g, ' ');
    const key = name.toLocaleLowerCase('fr-BE');
    if (name === '' || seen.has(key)) continue;
    seen.add(key);
    out.push(name);
  }
  return out;
}

/** "Liège (Outremeuse, Sainte-Marguerite)", or the name alone. */
export function withDistricts(name: string, districts: readonly string[] | undefined): string {
  return districts && districts.length > 0 ? `${name} (${districts.join(', ')})` : name;
}

/** Why a meter's address may lie outside an operation's territory. */
export type MeterTerritoryIssue = 'outside_building' | 'outside_municipalities';

export interface TerritoryForMeters {
  type: SharingOperationType;
  municipalities: readonly Pick<MunicipalityPartialDTO, 'postal_codes'>[];
  building_address?: Pick<AddressDTO, 'street' | 'number' | 'postcode'> | null;
}

function comparable(value: string | number | null | undefined): string {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

/**
 * Whether a meter's address looks outside the operation's territory. Advisory
 * only: the manager is warned and may add the meter anyway.
 *
 * Lenient on purpose. A postcode can span several communes and a building can
 * have annexes on its parcel, so only a clear mismatch is reported: a postcode
 * none of the covered communes has, or a different street, number or postcode
 * than the building's. An operation without a territory reports nothing.
 */
export function meterTerritoryIssue(
  operation: TerritoryForMeters,
  address: Pick<AddressDTO, 'street' | 'number' | 'postcode'> | null | undefined,
): MeterTerritoryIssue | null {
  if (!address) {
    return null;
  }
  const building =
    operation.type === SharingOperationType.LOCAL ? operation.building_address : null;
  if (building) {
    const same =
      comparable(building.street) === comparable(address.street) &&
      comparable(building.number) === comparable(address.number) &&
      comparable(building.postcode) === comparable(address.postcode);
    return same ? null : 'outside_building';
  }
  const postcodes = new Set(
    operation.municipalities.flatMap((m) => m.postal_codes ?? []).map(comparable),
  );
  if (postcodes.size === 0) {
    return null;
  }
  return postcodes.has(comparable(address.postcode)) ? null : 'outside_municipalities';
}
