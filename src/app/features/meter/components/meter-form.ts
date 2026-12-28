import { AbstractControl, FormGroup, ValidationErrors, ValidatorFn } from '@angular/forms';
import { MeterMissingField, MetersDataDTO, MetersDTO } from '../../../shared/dtos/meter.dtos';
import { InjectionStatus, ProductionChain } from '../../../shared/types/meter.types';

/**
 * The rules the meter forms share (creation, edition of the meter, its records).
 *
 * Only the core is required: EAN, entry date, tariff group, reading frequency, rate and client type.
 * Everything else can be completed later, with two rules on what is typed: a format is checked as
 * soon as a field holds something, and the address is given whole or not at all. What is left empty
 * is a warning on the meter (`missing_fields`), never a refusal.
 */

/** The address controls an address needs; the box starts the block too, but never blocks it. */
export const ADDRESS_REQUIRED = [
  'address_street',
  'address_number',
  'address_postcode',
  'address_city',
] as const;
const ADDRESS_CONTROLS: readonly string[] = [...ADDRESS_REQUIRED, 'address_supplement'];

export function isBlank(value: unknown): boolean {
  return value === null || value === undefined || (typeof value === 'string' && !value.trim());
}

function holds(form: FormGroup, name: string): boolean {
  return !isBlank(form.get(name)?.value);
}

/** Whether something was typed in the address, which then has to be whole. */
export function hasAddress(form: FormGroup): boolean {
  return ADDRESS_CONTROLS.some((name) => holds(form, name));
}

/** Required once the address is started. On the control itself, where the error messages are read. */
export const addressPart: ValidatorFn = (control: AbstractControl): ValidationErrors | null => {
  const form = control.parent;
  if (!(form instanceof FormGroup) || !isBlank(control.value)) return null;
  return hasAddress(form) ? { required: true } : null;
};

/**
 * Checks the address controls again whenever anything in the form changes: what one of them needs
 * depends on its neighbours, and Angular only validates the control that was edited. A group
 * validator because Angular runs it at every change; it reports nothing of its own.
 */
export const recheckAddress: ValidatorFn = (form: AbstractControl): ValidationErrors | null => {
  for (const name of ADDRESS_REQUIRED) {
    const control = form.get(name);
    if (!control || control.disabled) continue;
    const hadError = control.invalid;
    control.updateValueAndValidity({ onlySelf: true, emitEvent: false });
    // Silent when an error appears: "required" must not show under fields the user has not
    // reached yet. Not when it goes away, or its message would stay on screen.
    if (hadError && control.valid) control.updateValueAndValidity({ onlySelf: true });
  }
  return null;
};

/** Whether a field must be filled in as the form stands: always, or because the address is started. */
export function isRequired(form: FormGroup, name: string, required: readonly string[]): boolean {
  if (required.includes(name)) return true;
  return (ADDRESS_REQUIRED as readonly string[]).includes(name) && hasAddress(form);
}

/** A text to send: trimmed, or undefined when blank. */
export function textOrUndefined(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

/** A number to send: undefined when the input is empty (`''` or null), never the 0 of an empty box. */
export function numberOrUndefined(value: unknown): number | undefined {
  if (value === null || value === undefined || value === '') return undefined;
  const number = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(number) ? number : undefined;
}

/**
 * What an edit of the meter sends for one field, given what was typed and what the meter held when
 * the form opened. `PUT /meters/` leaves an absent field alone and clears one sent as `null`: so a
 * blank only travels when there was something to clear.
 */
export function updatedValue<T>(
  typed: T | null | undefined,
  stored: unknown,
): T | null | undefined {
  if (!isBlank(typed)) return typed;
  return isBlank(stored) ? undefined : null;
}

/** A producing record: any of its production fields says so. "Aucun" is no production. */
export function isProducing(fields: {
  productionChain?: ProductionChain | null;
  injectionStatus?: InjectionStatus | null;
  capacity?: number | null;
}): boolean {
  const chain = fields.productionChain;
  const status = fields.injectionStatus;
  return (
    (chain !== null && chain !== undefined && chain !== ProductionChain.NONE) ||
    (status !== null && status !== undefined && status !== InjectionStatus.NONE) ||
    (fields.capacity ?? 0) > 0
  );
}

/** Where a missing field is completed: on the meter itself, or on its record. */
export const METER_LEVEL_FIELDS: readonly MeterMissingField[] = ['address', 'meter_number'];
export const RECORD_LEVEL_FIELDS: readonly MeterMissingField[] = [
  'grd',
  'injection_status',
  'total_generating_capacity',
  'production_chain',
];

/** The controls of the meter forms a missing field points at. */
const CONTROLS_OF_FIELD: Record<MeterMissingField, readonly string[]> = {
  address: ADDRESS_REQUIRED,
  meter_number: ['meterNumber'],
  grd: ['grd'],
  holder: ['member'],
  injection_status: ['injectionStatus'],
  total_generating_capacity: ['totalGeneratingCapacity'],
  production_chain: ['productionChain'],
};

/** The controls to point at for these missing fields. */
export function controlsToComplete(missing: readonly MeterMissingField[]): string[] {
  return missing.flatMap((field) => CONTROLS_OF_FIELD[field]);
}

/** The power controls: 0 is what an empty power used to be stored as, so it reads as empty. */
export const POWER_CONTROLS: readonly string[] = [
  'samplingPower',
  'totalGeneratingCapacity',
  'amperage',
];

/** Whether a control holds nothing: blank, or a power of 0 or less. */
export function isControlEmpty(form: FormGroup, name: string): boolean {
  if (!holds(form, name)) return true;
  return POWER_CONTROLS.includes(name) && Number(form.get(name)?.value) <= 0;
}

/** Whether a control was pointed at, and is still empty. */
export function isToComplete(form: FormGroup, names: readonly string[], name: string): boolean {
  return names.includes(name) && isControlEmpty(form, name);
}

/**
 * What a completion dialog closes with when nothing was filled in it: the next form of the chain
 * opens. Closing the dialog itself (no value) stops the chain; a save closes it with `true`.
 */
export const COMPLETION_SKIPPED = 'skipped';

/** The translation key of a missing field's label. */
export function missingFieldLabelKey(field: MeterMissingField): string {
  return `METER.FIELDS.${field.toUpperCase()}`;
}

/**
 * The record a meter is judged on, as crm-backend's `referenceRecord`: the one in force, or before
 * the meter starts, the first one to come.
 */
export function referenceRecord(meter: MetersDTO): MetersDataDTO | undefined {
  if (meter.meter_data) return meter.meter_data;
  return [...(meter.futur_meter_data ?? [])].sort((a, b) =>
    a.start_date.localeCompare(b.start_date),
  )[0];
}
