import {
  AbstractControl,
  FormControl,
  FormGroup,
  ValidationErrors,
  ValidatorFn,
  Validators,
} from '@angular/forms';
import { MemberType } from '../../../../shared/types/member.types';
import { CreateManagerDTO, MemberMissingField } from '../../../../shared/dtos/member.dtos';
import { ibanValidator } from '../../../../shared/validators/iban.validator';
import { normalizeNumRegistreBe, numRegistreBeValidator } from './num_registre_nat_be.validator';

/**
 * The forms of a member's record, shared by the manager's wizard and by the one an invited person
 * fills in themself: the same steps, the same controls, the same rules.
 *
 * Only the core is required: the type, the name and, for an individual, the first name. Everything
 * else can be completed later, with two rules on what is typed: a format is checked as soon as a
 * field holds something, and an address or a manager is given whole or not at all.
 *
 * Two naming traps, kept as they are: `name` is the FIRST name of an individual and `surname` the
 * last one, while `name` is also the name of a company.
 */

export type AddressPrefix = 'home_address' | 'billing_address';

/** A group of controls given whole or not at all. The optional ones start it, but never block it. */
interface Block {
  required: readonly string[];
  optional: readonly string[];
}

function addressBlock(prefix: AddressPrefix): Block {
  return {
    required: ['street', 'number', 'postcode', 'city'].map((part) => `${prefix}_${part}`),
    optional: [`${prefix}_supplement`],
  };
}

const HOME_ADDRESS = addressBlock('home_address');
const BILLING_ADDRESS = addressBlock('billing_address');
const MANAGER: Block = {
  required: ['NRN_manager', 'name_manager', 'surname_manager', 'email_manager'],
  optional: ['phone_manager'],
};

const ADDRESS_BLOCKS: Record<AddressPrefix, Block> = {
  home_address: HOME_ADDRESS,
  billing_address: BILLING_ADDRESS,
};

function isBlank(value: unknown): boolean {
  return value === null || value === undefined || (typeof value === 'string' && !value.trim());
}

function holds(form: FormGroup, name: string): boolean {
  return !isBlank(form.get(name)?.value);
}

/** Whether something was typed in a block, which then has to be complete. */
function isStarted(form: FormGroup, block: Block): boolean {
  return [...block.required, ...block.optional].some((name) => holds(form, name));
}

/**
 * `Validators.required` for a text: `"   "` is empty too, as the API reads it. One instance, so that
 * `hasValidator` finds it.
 */
export const requiredText: ValidatorFn = (control: AbstractControl): ValidationErrors | null =>
  isBlank(control.value) ? { required: true } : null;

/** A format, checked on what is typed: an input holding spaces is empty, not malformed. */
function ifFilled(format: ValidatorFn): ValidatorFn {
  return (control: AbstractControl) => (isBlank(control.value) ? null : format(control));
}

/** Required once its block is started. On the control itself, where the error messages are read. */
function requiredWithin(block: Block): ValidatorFn {
  return (control: AbstractControl): ValidationErrors | null => {
    const form = control.parent;
    if (!(form instanceof FormGroup) || !isBlank(control.value)) return null;
    return isStarted(form, block) ? { required: true } : null;
  };
}

/**
 * Checks the blocks' controls again whenever anything in the form changes: what one of them needs
 * depends on its neighbours, and Angular only validates the control that was edited.
 *
 * A group validator because Angular runs it at every change, a control added or removed included,
 * and before it derives the group's status from its controls. It reports nothing of its own.
 */
function recheckBlocks(...blocks: Block[]): ValidatorFn {
  return (form: AbstractControl): ValidationErrors | null => {
    for (const name of blocks.flatMap((block) => block.required)) {
      const control = form.get(name);
      if (!control) continue;
      const hadError = control.invalid;
      control.updateValueAndValidity({ onlySelf: true, emitEvent: false });
      // Silent when an error appears: "required" must not show under the fields the user has not
      // reached yet. Not when it goes away, or its message would stay on screen.
      if (hadError && control.valid) control.updateValueAndValidity({ onlySelf: true });
    }
    return null;
  };
}

function text(...validators: ValidatorFn[]): FormControl<string | null> {
  return new FormControl('', validators);
}

// --- Step 1: identity -------------------------------------------------------------------------

export function buildInformationsForm(type: MemberType): FormGroup {
  const controls =
    type === MemberType.INDIVIDUAL
      ? {
          id: text(ifFilled(numRegistreBeValidator())),
          name: text(requiredText),
          surname: text(requiredText),
          email: text(ifFilled(Validators.email)),
          phone: text(),
          socialRate: new FormControl<boolean | unknown[] | null>(false),
        }
      : { id: text(), name: text(requiredText), vatNumber: text() };
  return new FormGroup(controls, { validators: recheckBlocks(MANAGER) });
}

export function addManagerControls(form: FormGroup): void {
  const whole = requiredWithin(MANAGER);
  form.addControl('NRN_manager', text(whole, ifFilled(numRegistreBeValidator())));
  form.addControl('name_manager', text(whole));
  form.addControl('surname_manager', text(whole));
  form.addControl('email_manager', text(whole, ifFilled(Validators.email)));
  form.addControl('phone_manager', text());
}

export function removeManagerControls(form: FormGroup): void {
  for (const name of [...MANAGER.required, ...MANAGER.optional]) {
    if (form.contains(name)) form.removeControl(name);
  }
}

/** The manager typed in the form, or undefined when its block was left empty. */
export function readManager(form: FormGroup): CreateManagerDTO | undefined {
  if (!isStarted(form, MANAGER)) return undefined;
  const read = (name: string): string => (form.get(name)?.value as string | null) ?? '';
  return {
    NRN: normalizeNumRegistreBe(read('NRN_manager')),
    name: read('name_manager'),
    surname: read('surname_manager'),
    email: read('email_manager'),
    phone_number: read('phone_manager'),
  };
}

// --- Step 2: addresses ------------------------------------------------------------------------

export function buildAddressForm(): FormGroup {
  const form = new FormGroup(
    { same_address: new FormControl<boolean | unknown[] | null>(false) },
    { validators: recheckBlocks(HOME_ADDRESS, BILLING_ADDRESS) },
  );
  addAddressControls(form, 'home_address');
  addAddressControls(form, 'billing_address');
  return form;
}

export function addAddressControls(form: FormGroup, prefix: AddressPrefix): void {
  const block = ADDRESS_BLOCKS[prefix];
  for (const name of block.required) form.addControl(name, text(requiredWithin(block)));
  for (const name of block.optional) form.addControl(name, text());
}

export function removeAddressControls(form: FormGroup, prefix: AddressPrefix): void {
  const block = ADDRESS_BLOCKS[prefix];
  for (const name of [...block.required, ...block.optional]) form.removeControl(name);
}

/** Whether an address was typed. Its controls are gone when it is "the same as the other one". */
export function hasAddress(form: FormGroup, prefix: AddressPrefix): boolean {
  return isStarted(form, ADDRESS_BLOCKS[prefix]);
}

/** The "same address" box: a non-binary `p-checkbox` holds an array once the user touches it. */
export function isSameAddress(form: FormGroup): boolean {
  const value = form.get('same_address')?.value as boolean | unknown[] | null | undefined;
  return Array.isArray(value) ? value.length > 0 : Boolean(value);
}

// --- Step 3: bank account ---------------------------------------------------------------------

export function buildIbanForm(): FormGroup {
  return new FormGroup({ iban: text(ifFilled(ibanValidator())) });
}

// --- Editing ----------------------------------------------------------------------------------

/**
 * What an update sends for one field, given what was typed and what the record held when the form
 * opened. `PUT /members` leaves an absent field alone and clears one sent as `null`: so a blank only
 * travels when there was something to clear, and never for a field the record did not show.
 */
export function updatedValue<T>(
  typed: T | null | undefined,
  stored: unknown,
): T | null | undefined {
  if (!isBlank(typed)) return typed;
  return isBlank(stored) ? undefined : null;
}

/**
 * The one number the API stores for a company, out of the form's two fields: its VAT number or, when
 * that is empty, its company number, the same one behind "BE".
 *
 * When editing, both fields open on the stored number. A company number left as it opened says
 * nothing new then, and must not bring back the VAT number the user has just removed.
 */
export function companyNumber(form: FormGroup, stored?: string | null): string {
  const read = (name: string): string => ((form.get(name)?.value as string | null) ?? '').trim();
  const id = read('id');
  return read('vatNumber') || (id === (stored ?? '') ? '' : id);
}

// --- What is required, and what is missing ----------------------------------------------------

/** Whether a field must be filled in as the form stands: always, or because its block is started. */
export function isRequired(form: FormGroup, name: string): boolean {
  if (form.get(name)?.hasValidator(requiredText)) return true;
  return [HOME_ADDRESS, BILLING_ADDRESS, MANAGER].some(
    (block) => block.required.includes(name) && isStarted(form, block),
  );
}

interface MemberForms {
  type: MemberType;
  /** Whether the manager block is on screen: always for a company, on request for an individual. */
  withManager: boolean;
  informations: FormGroup;
  addresses: FormGroup;
  iban: FormGroup;
  /** The company's number on the record being edited, if any: see `companyNumber`. */
  storedVatNumber?: string | null;
}

/**
 * The expected fields still empty in the form, named as the API names them in `missing_fields`. Shown
 * as a reminder on the last step; none of them prevents saving.
 */
export function emptyExpectedFields(forms: MemberForms): MemberMissingField[] {
  const { type, withManager, informations, addresses, iban } = forms;
  const empty: MemberMissingField[] = [];
  if (type === MemberType.INDIVIDUAL) {
    if (!holds(informations, 'id')) empty.push('nrn');
    if (!holds(informations, 'email')) empty.push('email');
  } else if (!companyNumber(informations, forms.storedVatNumber)) {
    empty.push('vat_number');
  }
  if (withManager && !isStarted(informations, MANAGER)) empty.push('manager');
  if (!hasAddress(addresses, 'home_address')) empty.push('home_address');
  const billing: AddressPrefix = isSameAddress(addresses) ? 'home_address' : 'billing_address';
  if (!hasAddress(addresses, billing)) empty.push('billing_address');
  if (!holds(iban, 'iban')) empty.push('iban');
  return empty;
}

/** The wizard step that holds a field. `sub_type_row` is not a field, and has none. */
const STEP_OF_FIELD: Record<MemberMissingField, number | null> = {
  name: 1,
  nrn: 1,
  email: 1,
  vat_number: 1,
  manager: 1,
  home_address: 2,
  billing_address: 2,
  iban: 3,
  sub_type_row: null,
};

/** The first step that holds one of the missing fields; the first step of all when none does. */
export function firstStepWith(missing: readonly MemberMissingField[]): number {
  const steps = missing
    .map((field) => STEP_OF_FIELD[field])
    .filter((step): step is number => step !== null);
  return steps.length > 0 ? Math.min(...steps) : 0;
}

/** The controls to point at for the missing fields of a record of this type. */
export function controlsToComplete(
  missing: readonly MemberMissingField[],
  type: MemberType,
): string[] {
  const controls: Record<MemberMissingField, readonly string[]> = {
    name: [type === MemberType.INDIVIDUAL ? 'surname' : 'name'],
    nrn: ['id'],
    email: ['email'],
    vat_number: ['vatNumber'],
    manager: MANAGER.required,
    home_address: HOME_ADDRESS.required,
    billing_address: BILLING_ADDRESS.required,
    iban: ['iban'],
    sub_type_row: [],
  };
  return missing.flatMap((field) => controls[field]);
}

/** Whether a control was pointed at, and is still empty. */
export function isToComplete(form: FormGroup, names: readonly string[], name: string): boolean {
  return names.includes(name) && !holds(form, name);
}
