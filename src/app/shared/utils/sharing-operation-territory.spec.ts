import { FormControl, FormGroup } from '@angular/forms';
import { ProximityBasis, SharingOperationType } from '../types/sharing_operation.types';
import {
  cleanDistricts,
  districtsPayload,
  meterTerritoryIssue,
  needsProximityBasis,
  territoryIssue,
  territoryValidator,
  withDistricts,
} from './sharing-operation-territory';

const address = (street: string, number: string, postcode: string) => ({
  street,
  number,
  postcode,
});

describe('sharing operation territory', () => {
  describe('territoryIssue', () => {
    it('allows a building on one commune at most', () => {
      expect(territoryIssue(SharingOperationType.LOCAL, 0, null)).toBeNull();
      expect(territoryIssue(SharingOperationType.LOCAL, 1, null)).toBeNull();
      expect(territoryIssue(SharingOperationType.LOCAL, 2, ProximityBasis.HV_SUBSTATION)).toBe(
        'building_single_municipality',
      );
    });

    it('asks a CER over several communes for its legal ground', () => {
      expect(territoryIssue(SharingOperationType.CER, 1, null)).toBeNull();
      expect(territoryIssue(SharingOperationType.CER, 2, null)).toBe('proximity_basis_required');
      expect(
        territoryIssue(SharingOperationType.CER, 3, ProximityBasis.WIND_TURBINE_NEARBY),
      ).toBeNull();
    });

    it('lets a CEC cover any number of communes', () => {
      expect(territoryIssue(SharingOperationType.CEC, 12, null)).toBeNull();
    });

    it('says nothing before a type is chosen', () => {
      expect(territoryIssue(null, 5, null)).toBeNull();
      expect(needsProximityBasis(null, 5)).toBe(false);
    });
  });

  it('validates a form group, reading the type where the caller says', () => {
    const group = new FormGroup({
      type: new FormControl<SharingOperationType | null>(SharingOperationType.CER),
      municipalities: new FormControl<unknown[]>([{}, {}]),
      proximity_basis: new FormControl<ProximityBasis | null>(null),
    });
    const validator = territoryValidator((g) => g.get('type')?.value as SharingOperationType);

    expect(validator(group)).toEqual({ territory: 'proximity_basis_required' });
    group.controls.proximity_basis.setValue(ProximityBasis.HV_SUBSTATION);
    expect(validator(group)).toBeNull();
  });

  describe('districts', () => {
    it('cleans names: trimmed, spaces collapsed, blanks and repeats dropped', () => {
      expect(cleanDistricts(['  Saint  Léonard ', '', 'saint léonard', 'Amercœur'])).toEqual([
        'Saint Léonard',
        'Amercœur',
      ]);
    });

    it('sends only the communes still covered that have neighbourhoods', () => {
      const municipalities = [{ nis_code: 1 }, { nis_code: 2 }];
      expect(
        districtsPayload(
          municipalities,
          { 1: ['A'], 2: [' '], 3: ['Gone'] },
          SharingOperationType.CEC,
        ),
      ).toEqual([{ nis_code: 1, districts: ['A'] }]);
    });

    it('sends none for a building', () => {
      expect(districtsPayload([{ nis_code: 1 }], { 1: ['A'] }, SharingOperationType.LOCAL)).toEqual(
        [],
      );
    });

    it('formats a commune with its neighbourhoods', () => {
      expect(withDistricts('Liège', ['Outremeuse', 'Sainte-Marguerite'])).toBe(
        'Liège (Outremeuse, Sainte-Marguerite)',
      );
      expect(withDistricts('Liège', [])).toBe('Liège');
      expect(withDistricts('Liège', undefined)).toBe('Liège');
    });
  });

  describe('meterTerritoryIssue', () => {
    const liege = { postal_codes: ['4000', '4020'] };

    it('reports a meter whose postcode no covered commune has', () => {
      const operation = { type: SharingOperationType.CEC, municipalities: [liege] };
      expect(meterTerritoryIssue(operation, address('Rue Haute', '1', '4020'))).toBeNull();
      expect(meterTerritoryIssue(operation, address('Rue Haute', '1', '5000'))).toBe(
        'outside_municipalities',
      );
    });

    it('reports a meter at another address than the building, whatever the spelling', () => {
      const operation = {
        type: SharingOperationType.LOCAL,
        municipalities: [liege],
        building_address: address('Rue Saint-Léonard', '12A', '4000'),
      };
      expect(
        meterTerritoryIssue(operation, address('rue saint leonard', '12 a', '4000')),
      ).toBeNull();
      expect(meterTerritoryIssue(operation, address('Rue Saint-Léonard', '14', '4000'))).toBe(
        'outside_building',
      );
    });

    it('falls back on the commune for a building without a recorded address', () => {
      const operation = { type: SharingOperationType.LOCAL, municipalities: [liege] };
      expect(meterTerritoryIssue(operation, address('Rue', '1', '1000'))).toBe(
        'outside_municipalities',
      );
    });

    it('reports nothing for an operation without a territory, or a meter without an address', () => {
      expect(
        meterTerritoryIssue(
          { type: SharingOperationType.CER, municipalities: [] },
          address('R', '1', '1000'),
        ),
      ).toBeNull();
      expect(
        meterTerritoryIssue({ type: SharingOperationType.CER, municipalities: [liege] }, undefined),
      ).toBeNull();
    });
  });
});
