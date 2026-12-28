import { FormGroup } from '@angular/forms';
import { vi } from 'vitest';

import { MemberType } from '../../../../shared/types/member.types';
import { MemberMissingField } from '../../../../shared/dtos/member.dtos';
import {
  addManagerControls,
  buildAddressForm,
  buildIbanForm,
  buildInformationsForm,
  companyNumber,
  controlsToComplete,
  emptyExpectedFields,
  firstStepWith,
  isRequired,
  isToComplete,
  readManager,
  removeAddressControls,
  updatedValue,
} from './member-form';

const MANAGER = {
  NRN_manager: '85073003328',
  name_manager: 'Marie',
  surname_manager: 'Dubois',
  email_manager: 'marie@example.com',
};

function errorsOf(form: FormGroup): string[] {
  return Object.keys(form.controls).filter((name) => form.get(name)?.invalid);
}

describe('member-form', () => {
  describe('the core', () => {
    it.each([
      [MemberType.INDIVIDUAL, ['name', 'surname'], { name: 'Jean', surname: 'Dupont' }],
      [MemberType.COMPANY, ['name'], { name: 'ACME' }],
    ])('is all a member of type %s needs', (type, required, core) => {
      const form = buildInformationsForm(type);
      expect(errorsOf(form)).toEqual(required);
      expect(required.every((name) => isRequired(form, name))).toBe(true);

      form.patchValue(core);
      expect(form.valid).toBe(true);
    });

    it('does not take spaces for a name', () => {
      const form = buildInformationsForm(MemberType.COMPANY);
      form.patchValue({ name: '   ' });
      expect(form.valid).toBe(false);
    });
  });

  it('checks a format only once the field holds something', () => {
    const form = buildInformationsForm(MemberType.INDIVIDUAL);
    const iban = buildIbanForm();
    form.patchValue({ name: 'Jean', surname: 'Dupont', id: '123', email: 'nope' });
    iban.patchValue({ iban: 'BE00' });
    expect(errorsOf(form)).toEqual(['id', 'email']);
    expect(iban.valid).toBe(false);

    form.patchValue({ id: '', email: '' });
    iban.patchValue({ iban: '' });
    expect(form.valid).toBe(true);
    expect(iban.valid).toBe(true);
  });

  describe('an address is whole or absent', () => {
    it('asks for the rest as soon as one part is typed, the box number included', () => {
      const form = buildAddressForm();
      expect(form.valid).toBe(true);
      expect(isRequired(form, 'home_address_city')).toBe(false);

      form.get('home_address_supplement')?.setValue('Bte 3');

      expect(errorsOf(form)).toEqual([
        'home_address_street',
        'home_address_number',
        'home_address_postcode',
        'home_address_city',
      ]);
      expect(isRequired(form, 'home_address_city')).toBe(true);
      expect(isRequired(form, 'home_address_supplement')).toBe(false);
      // The other address is none of its business.
      expect(isRequired(form, 'billing_address_city')).toBe(false);
    });

    it('asks for nothing again once the part typed is erased', () => {
      const form = buildAddressForm();
      form.get('home_address_street')?.setValue('Rue Haute');
      expect(form.valid).toBe(false);

      form.get('home_address_street')?.setValue('');
      expect(form.valid).toBe(true);
    });

    it('is valid when whole', () => {
      const form = buildAddressForm();
      form.patchValue({
        home_address_street: 'Rue Haute',
        home_address_number: '12A',
        home_address_postcode: '1000',
        home_address_city: 'Bruxelles',
      });
      expect(form.valid).toBe(true);
    });

    // An error handler shows a control's errors when that control emits: an emission here would
    // write "required" under fields the user has not reached yet.
    it('tells a neighbour when its error goes away, not when it appears', () => {
      const form = buildAddressForm();
      const emitted = vi.fn();
      form.get('home_address_city')?.valueChanges.subscribe(emitted);

      form.get('home_address_street')?.setValue('Rue Haute');
      expect(form.get('home_address_city')?.invalid).toBe(true);
      expect(emitted).not.toHaveBeenCalled();

      form.get('home_address_street')?.setValue('');
      expect(emitted).toHaveBeenCalledTimes(1);
    });
  });

  describe('a manager is whole or absent', () => {
    it('can be left out of a company', () => {
      const form = buildInformationsForm(MemberType.COMPANY);
      addManagerControls(form);
      form.patchValue({ name: 'ACME' });

      expect(form.valid).toBe(true);
      expect(readManager(form)).toBeUndefined();
    });

    it('needs everything but the phone number once started', () => {
      const form = buildInformationsForm(MemberType.COMPANY);
      addManagerControls(form);
      form.patchValue({ name: 'ACME', phone_manager: '0470' });
      expect(errorsOf(form)).toEqual([
        'NRN_manager',
        'name_manager',
        'surname_manager',
        'email_manager',
      ]);

      form.patchValue({ ...MANAGER, phone_manager: '' });
      expect(form.valid).toBe(true);
      expect(readManager(form)).toEqual({
        NRN: '85.07.30-033.28',
        name: 'Marie',
        surname: 'Dubois',
        email: 'marie@example.com',
        phone_number: '',
      });
    });
  });

  describe('updatedValue', () => {
    it.each([
      ['typed', 'a@b.be', 'old@b.be', 'a@b.be'],
      ['typed for the first time', 'a@b.be', null, 'a@b.be'],
      ['emptied', '  ', 'old@b.be', null],
      ['left empty', '', null, undefined],
      ['not answered by the API', '', undefined, undefined],
      ['a blank the record already held', '', ' ', undefined],
    ])('%s', (_case, typed, stored, sent) => {
      expect(updatedValue(typed, stored)).toBe(sent);
    });

    it('detaches an object the record held', () => {
      expect(updatedValue(undefined, { id: 1 })).toBeNull();
      expect(updatedValue(undefined, undefined)).toBeUndefined();
    });
  });

  describe('companyNumber', () => {
    const company = (id: string, vatNumber: string): FormGroup => {
      const form = buildInformationsForm(MemberType.COMPANY);
      form.patchValue({ id, vatNumber });
      return form;
    };

    it('is the VAT number, or else the company number', () => {
      expect(companyNumber(company('0762031208', 'BE0762031208'))).toBe('BE0762031208');
      expect(companyNumber(company('0762031208', ''))).toBe('0762031208');
      expect(companyNumber(company('', ''))).toBe('');
    });

    it('does not bring back a VAT number the user removed', () => {
      expect(companyNumber(company('BE0762031208', ''), 'BE0762031208')).toBe('');
      expect(companyNumber(company('0403170701', ''), 'BE0762031208')).toBe('0403170701');
    });
  });

  describe('expected fields left empty', () => {
    const forms = (type: MemberType, withManager = type === MemberType.COMPANY) => {
      const informations = buildInformationsForm(type);
      if (withManager) addManagerControls(informations);
      return {
        type,
        withManager,
        informations,
        addresses: buildAddressForm(),
        iban: buildIbanForm(),
      };
    };

    it('names them as the API does', () => {
      expect(emptyExpectedFields(forms(MemberType.INDIVIDUAL))).toEqual([
        'nrn',
        'email',
        'home_address',
        'billing_address',
        'iban',
      ]);
      expect(emptyExpectedFields(forms(MemberType.COMPANY))).toEqual([
        'vat_number',
        'manager',
        'home_address',
        'billing_address',
        'iban',
      ]);
    });

    it('counts a guardian asked for and left empty', () => {
      expect(emptyExpectedFields(forms(MemberType.INDIVIDUAL, true))).toContain('manager');
    });

    it('takes the home address for the billing one when they are the same', () => {
      const f = forms(MemberType.COMPANY);
      f.addresses.patchValue({ same_address: [true], home_address_street: 'Rue Haute' });
      removeAddressControls(f.addresses, 'billing_address');
      f.informations.patchValue({ id: '0123456789' });
      expect(emptyExpectedFields(f)).toEqual(['manager', 'iban']);
    });
  });

  describe('completing a record', () => {
    it.each<[MemberMissingField[], number]>([
      [[], 0],
      [['iban'], 3],
      [['iban', 'billing_address'], 2],
      [['home_address', 'manager'], 1],
      [['sub_type_row'], 0],
    ])('opens %j at step %i', (missing, step) => {
      expect(firstStepWith(missing)).toBe(step);
    });

    it('points at the controls of a field, while they are empty', () => {
      const form = buildAddressForm();
      const names = controlsToComplete(['billing_address'], MemberType.COMPANY);
      expect(isToComplete(form, names, 'billing_address_city')).toBe(true);
      expect(isToComplete(form, names, 'home_address_city')).toBe(false);

      form.get('billing_address_city')?.setValue('Namur');
      expect(isToComplete(form, names, 'billing_address_city')).toBe(false);
    });
  });
});
