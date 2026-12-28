import { FormControl, FormGroup } from '@angular/forms';

import {
  addressPart,
  controlsToComplete,
  hasAddress,
  isProducing,
  isRequired,
  numberOrUndefined,
  recheckAddress,
  referenceRecord,
  updatedValue,
} from './meter-form';
import { MetersDataDTO, MetersDTO } from '../../../shared/dtos/meter.dtos';
import {
  InjectionStatus,
  ProductionChain,
  ReadingFrequency,
  TarifGroup,
} from '../../../shared/types/meter.types';

function addressForm(): FormGroup {
  return new FormGroup(
    {
      address_street: new FormControl('', [addressPart]),
      address_number: new FormControl('', [addressPart]),
      address_postcode: new FormControl('', [addressPart]),
      address_city: new FormControl('', [addressPart]),
      address_supplement: new FormControl(''),
    },
    { validators: recheckAddress },
  );
}

describe('meter-form', () => {
  describe('the address, whole or absent', () => {
    it('is valid empty', () => {
      const form = addressForm();
      expect(form.valid).toBe(true);
      expect(hasAddress(form)).toBe(false);
      expect(isRequired(form, 'address_city', [])).toBe(false);
    });

    it('requires every part once one of them is typed, the box included', () => {
      const form = addressForm();
      form.patchValue({ address_supplement: 'B2' });

      expect(form.get('address_street')?.hasError('required')).toBe(true);
      expect(form.get('address_city')?.hasError('required')).toBe(true);
      expect(isRequired(form, 'address_city', [])).toBe(true);
      expect(form.valid).toBe(false);
    });

    it('is valid whole, and empty again when everything is erased', () => {
      const form = addressForm();
      form.patchValue({
        address_street: 'Rue Haute',
        address_number: '1',
        address_postcode: '1000',
        address_city: 'Bruxelles',
      });
      expect(form.valid).toBe(true);

      form.patchValue({
        address_street: ' ',
        address_number: '',
        address_postcode: '',
        address_city: '',
      });
      expect(form.valid).toBe(true);
    });
  });

  it('sends a blank only when the meter held something to clear', () => {
    expect(updatedValue('', 'M-1')).toBeNull();
    expect(updatedValue('  ', null)).toBeUndefined();
    expect(updatedValue('M-2', 'M-1')).toBe('M-2');
  });

  it('never turns an empty number input into 0', () => {
    expect(numberOrUndefined('')).toBeUndefined();
    expect(numberOrUndefined(null)).toBeUndefined();
    expect(numberOrUndefined(0)).toBe(0);
    expect(numberOrUndefined('3.5')).toBe(3.5);
  });

  it('calls producing a record that has any production field, "Aucun" being none', () => {
    expect(
      isProducing({ productionChain: ProductionChain.NONE, injectionStatus: InjectionStatus.NONE }),
    ).toBe(false);
    expect(isProducing({ capacity: 0 })).toBe(false);
    expect(isProducing({ productionChain: ProductionChain.WIND })).toBe(true);
    expect(isProducing({ capacity: 3 })).toBe(true);
  });

  it('points at the controls of each missing field', () => {
    expect(controlsToComplete(['address', 'grd', 'holder'])).toEqual([
      'address_street',
      'address_number',
      'address_postcode',
      'address_city',
      'grd',
      'member',
    ]);
  });

  describe('the record a meter is judged on', () => {
    const record = (id: number, start_date: string): MetersDataDTO =>
      ({ id, start_date }) as MetersDataDTO;
    const meter = (overrides: Partial<MetersDTO>): MetersDTO => ({
      EAN: '541448000000000001',
      meter_number: null,
      address: null,
      tarif_group: TarifGroup.LOW_TENSION,
      phases_number: null,
      reading_frequency: ReadingFrequency.MONTHLY,
      ...overrides,
    });

    it('is the one in force', () => {
      expect(referenceRecord(meter({ meter_data: record(1, '2024-01-01') }))?.id).toBe(1);
    });

    it('is the first to come before the meter starts', () => {
      const future = [record(3, '2099-06-01'), record(2, '2099-03-01')];
      expect(referenceRecord(meter({ futur_meter_data: future }))?.id).toBe(2);
    });

    it('is none once every record has ended', () => {
      expect(
        referenceRecord(meter({ meter_data_history: [record(1, '2020-01-01')] })),
      ).toBeUndefined();
    });
  });
});
