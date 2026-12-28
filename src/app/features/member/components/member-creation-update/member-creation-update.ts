import {
  afterNextRender,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  OnInit,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MemberStatus, MemberType } from '../../../../shared/types/member.types';
import { FormGroup } from '@angular/forms';
import { CheckboxChangeEvent } from 'primeng/checkbox';
import {
  CompanyDTO,
  CreateManagerDTO,
  CreateMemberDTO,
  IndividualDTO,
  MemberMissingField,
  UpdateMemberDTO,
} from '../../../../shared/dtos/member.dtos';
import { MemberService } from '../../../../shared/services/member.service';
import { ErrorMessageHandler } from '../../../../shared/services-ui/error.message.handler';
import { TranslatePipe } from '@ngx-translate/core';
import { DynamicDialogConfig, DynamicDialogRef } from 'primeng/dynamicdialog';
import { normalizeNumRegistreBe } from './num_registre_nat_be.validator';
import { AddressDTO } from '../../../../shared/dtos/address.dtos';
import { Step, StepList, StepPanel, StepPanels, Stepper } from 'primeng/stepper';
import { NewMemberType } from './steps/new-member-type/new-member-type';
import { NewMemberInformations } from './steps/new-member-informations/new-member-informations';
import { NewMemberAddress } from './steps/new-member-address/new-member-address';
import { NewMemberBankingInfo } from './steps/new-member-banking-info/new-member-banking-info';
import { extractApiErrorMessage } from '../../../../shared/utils/api-error.utils';
import { AddressPicked } from '../../../../shared/components/address-autocomplete/address-autocomplete';
import {
  prefixedAddressNames,
  readAddressFields,
} from '../../../../shared/components/address-autocomplete/address-field-source';
import {
  AddressPickStore,
  withPickedGeo,
} from '../../../../shared/components/address-autocomplete/address-pick-store';

import {
  addAddressControls,
  addManagerControls,
  AddressPrefix,
  buildAddressForm,
  buildIbanForm,
  buildInformationsForm,
  companyNumber,
  controlsToComplete,
  emptyExpectedFields,
  firstStepWith,
  hasAddress,
  isSameAddress,
  readManager,
  removeAddressControls,
  removeManagerControls,
  updatedValue,
} from './member-form';

/** How often, and how many times, the first field to complete is offered the focus. */
const FOCUS_RETRY_MS = 50;
const FOCUS_TRIES = 20;

export interface MemberCreationUpdateData {
  member: IndividualDTO | CompanyDTO;
  /**
   * The fields to complete: the wizard opens at the first step that holds one, points at them and
   * puts the focus on the first. Absent for an ordinary edit, which opens at the first step.
   */
  missing_fields?: readonly MemberMissingField[];
}

interface IbanFormValue {
  iban: string | null;
}

interface MemberFormValue {
  id: string | null;
  name: string;
  surname?: string;
  email?: string | null;
  phone?: string | null;
  socialRate?: boolean | unknown[];
  vatNumber?: string | null;
}

/** A checkbox's value: a boolean, or the array of a non-binary `p-checkbox`. */
function isTicked(value: boolean | unknown[] | undefined): boolean {
  return Array.isArray(value) ? value.length > 0 : Boolean(value);
}

@Component({
  selector: 'app-member-creation-update',
  imports: [
    Stepper,
    StepList,
    Step,
    TranslatePipe,
    StepPanels,
    StepPanel,
    NewMemberType,
    NewMemberInformations,
    NewMemberAddress,
    NewMemberBankingInfo,
  ],
  templateUrl: './member-creation-update.html',
  styleUrl: './member-creation-update.css',
  providers: [ErrorMessageHandler],
})
export class MemberCreationUpdate implements OnInit {
  protected readonly homeAddressSource = computed(() => ({
    group: this.addressForm,
    names: prefixedAddressNames('home_address'),
  }));
  protected readonly billingAddressSource = computed(() => ({
    group: this.addressForm,
    names: prefixedAddressNames('billing_address'),
  }));
  protected readonly homePick = new AddressPickStore();
  protected readonly billingPick = new AddressPickStore();

  protected onHomeAddressPicked(event: AddressPicked): void {
    this.patchPickedAddress('home_address', event);
    this.homePick.remember(event);
  }

  protected onBillingAddressPicked(event: AddressPicked): void {
    this.patchPickedAddress('billing_address', event);
    this.billingPick.remember(event);
  }

  private patchPickedAddress(prefix: string, event: AddressPicked): void {
    // patchValue, not setValue: the billing controls are REMOVED from this form
    // when "same address" is ticked, and patchValue tolerates that.
    this.addressForm.patchValue({
      [`${prefix}_street`]: event.fields.street,
      [`${prefix}_number`]: event.fields.number,
      [`${prefix}_postcode`]: event.fields.postcode,
      [`${prefix}_city`]: event.fields.city,
    });
  }
  private membersService = inject(MemberService);
  private config =
    inject<DynamicDialogConfig<MemberCreationUpdateData | undefined>>(DynamicDialogConfig);
  private ref = inject(DynamicDialogRef);
  private errorHandler = inject(ErrorMessageHandler);
  private destroyRef = inject(DestroyRef);
  private host = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly typeClient = signal<MemberType | -1>(-1);
  // Built once a member type is chosen. Until then the template keeps step 1 empty.
  formData!: FormGroup;
  addressForm!: FormGroup;
  ibanForm!: FormGroup;
  readonly gestionnaire = signal<boolean>(false);
  readonly existingMember = signal<IndividualDTO | CompanyDTO | undefined>(undefined);
  /** Where the wizard opens: the first step, or the first one with a field to complete. */
  readonly initialStep = signal<number>(0);
  /** The controls to point at while they are empty. */
  readonly toComplete = signal<readonly string[]>([]);
  /** The expected fields left empty, for the reminder of the last step. */
  readonly emptyFields = signal<readonly MemberMissingField[]>([]);

  private focusTimer?: ReturnType<typeof setTimeout>;

  constructor() {
    afterNextRender(() => {
      if (this.toComplete().length > 0) this.focusFirstToComplete(FOCUS_TRIES);
    });
    this.destroyRef.onDestroy(() => clearTimeout(this.focusTimer));
  }

  /**
   * Puts the focus on the first field to complete. The dialog and the step show up some frames after
   * they render, how many depends on the step, and a hidden field cannot take the focus: so it is
   * offered again until the field has it.
   */
  private focusFirstToComplete(tries: number): void {
    // Only the steps already reached are in the page, so the first one is on the opening step.
    const field = this.host.nativeElement.querySelector<HTMLElement>('.missing-field');
    field?.focus();
    if (tries === 0 || (field && field === field.ownerDocument.activeElement)) return;
    this.focusTimer = setTimeout(() => this.focusFirstToComplete(tries - 1), FOCUS_RETRY_MS);
  }

  ngOnInit(): void {
    this.addressForm = buildAddressForm();
    this.ibanForm = buildIbanForm();
    // The bank account is the one field that changes while the reminder is on screen: it is on the
    // same step. The other steps refresh the reminder when they hand over.
    this.ibanForm.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.refreshEmptyFields());
    const member = this.config.data?.member;
    if (member) {
      this.existingMember.set(member);
      this.typeClient.set(member.member_type);
      this.buildFormGroup();
      this.patchStoredAddress('home_address');
      this.patchStoredAddress('billing_address');
      this.ibanForm.patchValue({ iban: member.iban });

      const missing = this.config.data?.missing_fields ?? [];
      this.initialStep.set(firstStepWith(missing));
      this.toComplete.set(controlsToComplete(missing, member.member_type));
    }
  }

  private patchStoredAddress(prefix: AddressPrefix): void {
    const address = this.existingMember()?.[prefix];
    if (!address) return;
    this.addressForm.patchValue({
      [`${prefix}_street`]: address.street,
      [`${prefix}_number`]: address.number,
      [`${prefix}_postcode`]: address.postcode,
      [`${prefix}_supplement`]: address.supplement,
      [`${prefix}_city`]: address.city,
    });
  }

  private storedVatNumber(): string | null | undefined {
    const member = this.existingMember();
    return member?.member_type === MemberType.COMPANY
      ? (member as CompanyDTO).vat_number
      : undefined;
  }

  private refreshEmptyFields(): void {
    const type = this.typeClient();
    if (type === -1) return;
    this.emptyFields.set(
      emptyExpectedFields({
        type,
        withManager: this.gestionnaire(),
        informations: this.formData,
        addresses: this.addressForm,
        iban: this.ibanForm,
        storedVatNumber: this.storedVatNumber(),
      }),
    );
  }

  buildFormGroup(): void {
    const type = this.typeClient();
    if (type === -1) return;
    this.formData = buildInformationsForm(type);
    const member = this.existingMember();
    if (member && type === MemberType.INDIVIDUAL) {
      const individual = member as IndividualDTO;
      this.formData.patchValue({
        id: individual.NRN,
        name: individual.first_name,
        surname: individual.name,
        email: individual.email,
        phone: individual.phone_number,
        socialRate: individual.social_rate,
      });
    } else if (member) {
      const company = member as CompanyDTO;
      this.formData.patchValue({
        id: company.vat_number,
        name: company.name,
        vatNumber: company.vat_number,
      });
    }
    // The guardian an individual already has is shown from the start. Hidden, it could be neither
    // seen nor removed, and an update could not tell "no guardian" from "not shown".
    this.updateGestionnaire(type === MemberType.COMPANY || !!member?.manager);
  }
  onTypeClientChange(type: MemberType | -1): void {
    this.typeClient.set(type);
    if (type !== -1) {
      this.buildFormGroup();
    }
  }
  submitForm1(activateCallback: (step: number) => void): void {
    if (this.typeClient() !== -1) {
      activateCallback(1);
    }
  }
  submitForm2(activateCallback: (step: number) => void): void {
    if (this.formData.valid) {
      // nextCallback.emit();
      activateCallback(2);
    }
  }

  submitForm3(activateCallback: (step: number) => void): void {
    if (this.addressForm.valid) {
      // nextCallback.emit();
      this.refreshEmptyFields();
      activateCallback(3);
    }
  }

  /**
   * The address typed in the form, or undefined when it was left empty: an address is whole or
   * absent, so there is no such thing as a blank one to send.
   */
  private readAddress(prefix: AddressPrefix): AddressDTO | undefined {
    if (!hasAddress(this.addressForm, prefix)) return undefined;
    const [source, pick] =
      prefix === 'home_address'
        ? [this.homeAddressSource(), this.homePick]
        : [this.billingAddressSource(), this.billingPick];
    const fields = readAddressFields(source);
    // `geoFor` yields null the moment the form no longer matches what was
    // picked, so a stale rooftop coordinate cannot reach the payload.
    return withPickedGeo(
      {
        id: -1,
        street: fields.street,
        number: fields.number,
        postcode: fields.postcode,
        supplement: fields.supplement,
        city: fields.city,
      },
      pick.geoFor(fields),
    );
  }

  /** Keeps the id of the stored address when the form still holds it as it is. */
  private withStoredId(address: AddressDTO, stored: AddressDTO | null | undefined): AddressDTO {
    const unchanged =
      stored &&
      stored.street === address.street &&
      stored.number === address.number &&
      stored.postcode === address.postcode &&
      (stored.supplement ?? '') === (address.supplement ?? '') &&
      stored.city === address.city;
    return unchanged ? { ...address, id: stored.id } : address;
  }

  onSubmitEnd(): void {
    if (this.ibanForm.invalid) {
      return;
    }
    const type = this.typeClient();
    const informations = this.formData.getRawValue() as MemberFormValue;
    if (type === -1) {
      return;
    }
    const existing = this.existingMember();
    if (existing) {
      this.membersService.updateMember(this.toUpdate(existing, type, informations)).subscribe({
        next: (response) => {
          // this.ref.close(response)
          if (response) {
            this.ref.close(2);
          } else {
            this.errorHandler.handleError();
          }
        },
        error: (error: unknown) => {
          this.errorHandler.handleError(extractApiErrorMessage(error));
        },
      });
    } else {
      this.membersService.addMember(this.toCreate(type, informations)).subscribe({
        next: (response) => {
          if (response) {
            this.ref.close(1);
          } else {
            this.errorHandler.handleError();
          }
        },
        error: (error: unknown) => {
          this.errorHandler.handleError(extractApiErrorMessage(error));
        },
      });
    }
  }

  private typedIban(): string {
    return (this.ibanForm.getRawValue() as IbanFormValue).iban ?? '';
  }

  private typedManager(): CreateManagerDTO | undefined {
    return this.gestionnaire() ? readManager(this.formData) : undefined;
  }

  private typedBillingAddress(home: AddressDTO | undefined): AddressDTO | undefined {
    return isSameAddress(this.addressForm) ? home : this.readAddress('billing_address');
  }

  /** A field left empty is sent empty: there is nothing it could erase. */
  private toCreate(type: MemberType, informations: MemberFormValue): CreateMemberDTO {
    const isCompany = type === MemberType.COMPANY;
    const id = informations.id ?? '';
    const home = this.readAddress('home_address');
    return {
      // A company's `id` is its company number, not a national register number.
      NRN: isCompany ? id : normalizeNumRegistreBe(id),
      billing_address: this.typedBillingAddress(home),
      email: informations.email ?? '',
      first_name: isCompany ? '' : informations.name,
      home_address: home,
      iban: this.typedIban(),
      member_type: type,
      phone_number: informations.phone ?? '',
      social_rate: isTicked(informations.socialRate),
      status: MemberStatus.ACTIVE,
      vat_number: isCompany ? companyNumber(this.formData) : '',
      name: isCompany ? informations.name : (informations.surname ?? ''),
      manager: this.typedManager(),
    };
  }

  /**
   * What the form changes on the record: a field emptied by the user goes as `null`, which clears
   * it, and a field the record did not hold and nobody filled in does not go at all.
   */
  private toUpdate(
    existing: IndividualDTO | CompanyDTO,
    type: MemberType,
    informations: MemberFormValue,
  ): UpdateMemberDTO {
    const home = this.readAddress('home_address');
    const billing = this.typedBillingAddress(home);
    const common: UpdateMemberDTO = {
      id: existing.id,
      status: existing.status,
      name: type === MemberType.COMPANY ? informations.name : (informations.surname ?? ''),
      iban: updatedValue(this.typedIban(), existing.iban),
      home_address: updatedValue(
        home && this.withStoredId(home, existing.home_address),
        existing.home_address,
      ),
      billing_address: updatedValue(
        billing && this.withStoredId(billing, existing.billing_address),
        existing.billing_address,
      ),
      manager: updatedValue(this.typedManager(), existing.manager),
    };
    // The API keeps the record's type. After a switch, the fields on screen are not the record's:
    // an absent one would pass for an emptied one, and a company number for an NRN.
    if (type !== existing.member_type) {
      return common;
    }
    if (type === MemberType.COMPANY) {
      const stored = (existing as CompanyDTO).vat_number;
      return {
        ...common,
        vat_number: updatedValue(companyNumber(this.formData, stored), stored),
      };
    }
    const individual = existing as IndividualDTO;
    return {
      ...common,
      first_name: informations.name,
      NRN: updatedValue(normalizeNumRegistreBe(informations.id ?? ''), individual.NRN),
      email: updatedValue(informations.email, individual.email),
      phone_number: updatedValue(informations.phone, individual.phone_number),
      social_rate: isTicked(informations.socialRate),
    };
  }

  updateGestionnaire(value: boolean): void {
    this.gestionnaire.set(value);
    if (!value) {
      removeManagerControls(this.formData);
      return;
    }
    addManagerControls(this.formData);
    const manager = this.existingMember()?.manager;
    if (manager) {
      this.formData.patchValue({
        NRN_manager: manager.NRN,
        name_manager: manager.name,
        surname_manager: manager.surname,
        email_manager: manager.email,
        phone_manager: manager.phone_number,
      });
    }
  }

  gestionnaireChange($event: CheckboxChangeEvent): void {
    const c = ($event as { checked: unknown }).checked;
    const value = Array.isArray(c) ? c.length > 0 : Boolean(c);
    this.updateGestionnaire(value);
  }

  toggleSameAddress(_event: CheckboxChangeEvent): void {
    if (isSameAddress(this.addressForm)) {
      // Remove billing address from form
      removeAddressControls(this.addressForm, 'billing_address');
      return;
    }
    // Back WITH the rules the initial form gives them: without them, tick-then-untick let half an
    // address through. And with the stored address, if there is one.
    addAddressControls(this.addressForm, 'billing_address');
    this.patchStoredAddress('billing_address');
  }

  protected readonly MemberType = MemberType;
}
