import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { of, throwError } from 'rxjs';
import { vi } from 'vitest';
import { TranslateModule } from '@ngx-translate/core';
import { DynamicDialogConfig, DynamicDialogRef } from 'primeng/dynamicdialog';

import { MemberCreationUpdate, MemberCreationUpdateData } from './member-creation-update';
import { MemberService } from '../../../../shared/services/member.service';
import { ErrorMessageHandler } from '../../../../shared/services-ui/error.message.handler';
import { SnackbarNotification } from '../../../../shared/services-ui/snackbar.notifcation.service';
import { ERROR_TYPE } from '../../../../core/dtos/notification';
import { ApiResponse } from '../../../../core/dtos/api.response';
import { MemberType } from '../../../../shared/types/member.types';
import {
  IndividualDTO,
  CompanyDTO,
  CreateMemberDTO,
  ManagerDTO,
  UpdateMemberDTO,
} from '../../../../shared/dtos/member.dtos';
import { AddressDTO } from '../../../../shared/dtos/address.dtos';
import { CheckboxChangeEvent } from 'primeng/checkbox';
import { AddressGeoPrecision, AddressSuggestionDTO } from '../../../../shared/dtos/geocoding.dtos';
import { AddressPicked } from '../../../../shared/components/address-autocomplete/address-autocomplete';
import { addressFingerprint } from '../../../../shared/components/address-autocomplete/address-field-source';

// --- Helper builders ---

function buildAddress(overrides: Partial<AddressDTO> = {}): AddressDTO {
  return {
    id: 1,
    street: 'Rue Test',
    number: '10',
    postcode: '1000',
    supplement: '',
    city: 'Brussels',
    ...overrides,
  };
}

function buildManager(overrides: Partial<ManagerDTO> = {}): ManagerDTO {
  return {
    id: 1,
    NRN: '90.01.15-123.45',
    name: 'Doe',
    surname: 'Jane',
    email: 'jane@example.com',
    phone_number: '0412345678',
    ...overrides,
  };
}

function buildIndividualDTO(overrides: Partial<IndividualDTO> = {}): IndividualDTO {
  return {
    id: 1,
    name: 'Dupont',
    member_type: MemberType.INDIVIDUAL,
    status: 1,
    iban: 'BE68539007547034',
    home_address: buildAddress(),
    billing_address: buildAddress({ id: 2, street: 'Rue Billing', number: '20' }),
    NRN: '90.01.15-001.23',
    first_name: 'Jean',
    email: 'jean@example.com',
    phone_number: '0498765432',
    social_rate: false,
    ...overrides,
  };
}

function buildCompanyDTO(overrides: Partial<CompanyDTO> = {}): CompanyDTO {
  return {
    id: 2,
    name: 'ACME Corp',
    member_type: MemberType.COMPANY,
    status: 1,
    iban: 'BE68539007547034',
    home_address: buildAddress(),
    billing_address: buildAddress({ id: 2, street: 'Rue Billing', number: '20' }),
    vat_number: 'BE0123456789',
    manager: buildManager(),
    ...overrides,
  };
}

// --- Helpers to fill forms for onSubmitEnd ---

function fillIndividualForms(component: MemberCreationUpdate): void {
  component.onTypeClientChange(MemberType.INDIVIDUAL);
  component.formData.patchValue({
    id: '90.01.15-001.23',
    name: 'Jean',
    surname: 'Dupont',
    email: 'jean@example.com',
    phone: '0498765432',
    socialRate: false,
  });
  component.addressForm.patchValue({
    home_address_street: 'Rue Test',
    home_address_number: '10',
    home_address_postcode: '1000',
    home_address_supplement: '',
    home_address_city: 'Brussels',
    billing_address_street: 'Rue Billing',
    billing_address_number: '20',
    billing_address_postcode: '2000',
    billing_address_supplement: '',
    billing_address_city: 'Liege',
  });
  component.ibanForm.patchValue({ iban: 'BE68539007547034' });
}

function fillCompanyForms(component: MemberCreationUpdate): void {
  component.onTypeClientChange(MemberType.COMPANY);
  component.formData.patchValue({
    id: 'BE0123456789',
    name: 'ACME Corp',
    vatNumber: 'BE0123456789',
    NRN_manager: '90.01.15-123.45',
    name_manager: 'Doe',
    surname_manager: 'Jane',
    email_manager: 'jane@example.com',
    phone_manager: '0412345678',
  });
  component.addressForm.patchValue({
    home_address_street: 'Rue Test',
    home_address_number: '10',
    home_address_postcode: '1000',
    home_address_supplement: '',
    home_address_city: 'Brussels',
    billing_address_street: 'Rue Billing',
    billing_address_number: '20',
    billing_address_postcode: '2000',
    billing_address_supplement: '',
    billing_address_city: 'Liege',
  });
  component.ibanForm.patchValue({ iban: 'BE68539007547034' });
}

/**
 * Drive the picker's output the way the template does.
 *
 * `onAddressPicked` and the pick store are `protected` because only the
 * template touches them in production — but "the six forms are wired
 * identically" is an assumption, and a @ViewChild that never resolved has
 * already proved that assumption can be wrong.
 */
function pickAddress(
  component: object,
  handler: string,
  fields: { street: string; number: string; postcode: string; city: string },
): void {
  const suggestion: AddressSuggestionDTO = {
    id: 'best:42',
    kind: 'address',
    label: `${fields.street} ${fields.number}, ${fields.postcode} ${fields.city}`,
    street: fields.street,
    number: fields.number,
    postcode: fields.postcode,
    city: fields.city,
    country: 'BE',
    latitude: 50.846169,
    longitude: 4.366538,
    precision: AddressGeoPrecision.ROOFTOP,
    best_address_id: 'best:42',
  };
  const full = { ...fields, supplement: '' };
  (component as Record<string, (e: AddressPicked) => void>)[handler]({
    suggestion,
    fields: full,
    fingerprint: addressFingerprint(full),
  });
}

describe('MemberCreationUpdate', () => {
  let component: MemberCreationUpdate;
  let fixture: ComponentFixture<MemberCreationUpdate>;

  let memberServiceSpy: {
    addMember: ReturnType<typeof vi.fn>;
    updateMember: ReturnType<typeof vi.fn>;
  };
  let dialogRefSpy: { close: ReturnType<typeof vi.fn> };
  let dialogConfigSpy: { data: MemberCreationUpdateData | null };
  let errorHandlerSpy: { handleError: ReturnType<typeof vi.fn> };
  let snackbarSpy: { openSnackBar: ReturnType<typeof vi.fn> };

  // --- Default creation-mode setup ---

  // The template is replaced by '' unless `rendered` is set, which keeps the
  // real one and its real step components. `realErrorHandler` keeps the real
  // ErrorMessageHandler, which is what turns an error into the snackbar's text.
  function createTestBed(
    configData: MemberCreationUpdateData | null = null,
    { rendered = false, realErrorHandler = false } = {},
  ) {
    memberServiceSpy = { addMember: vi.fn(), updateMember: vi.fn() };
    dialogRefSpy = { close: vi.fn() };
    dialogConfigSpy = { data: configData };
    errorHandlerSpy = { handleError: vi.fn() };
    snackbarSpy = { openSnackBar: vi.fn() };
    const providers = realErrorHandler
      ? [ErrorMessageHandler]
      : [{ provide: ErrorMessageHandler, useValue: errorHandlerSpy }];

    return TestBed.configureTestingModule({
      imports: [MemberCreationUpdate, TranslateModule.forRoot()],
      providers: [
        { provide: MemberService, useValue: memberServiceSpy },
        { provide: DynamicDialogRef, useValue: dialogRefSpy },
        { provide: DynamicDialogConfig, useValue: dialogConfigSpy },
        { provide: ErrorMessageHandler, useValue: errorHandlerSpy },
        { provide: SnackbarNotification, useValue: snackbarSpy },
      ],
      schemas: [NO_ERRORS_SCHEMA],
    })
      .overrideComponent(MemberCreationUpdate, {
        set: rendered ? { providers } : { imports: [TranslateModule], template: '', providers },
      })
      .compileComponents();
  }

  // =============================================
  // 1. Setup & Initialization — creation mode
  // =============================================

  describe('creation mode (no existing member)', () => {
    beforeEach(async () => {
      await createTestBed(null);
      fixture = TestBed.createComponent(MemberCreationUpdate);
      component = fixture.componentInstance;
      component.ngOnInit();
      await fixture.whenStable();
    });

    it('should create', () => {
      expect(component).toBeTruthy();
    });

    it('should initialize addressForm with all address controls', () => {
      expect(component.addressForm).toBeDefined();
      expect(component.addressForm.get('home_address_street')).toBeDefined();
      expect(component.addressForm.get('home_address_number')).toBeDefined();
      expect(component.addressForm.get('home_address_postcode')).toBeDefined();
      expect(component.addressForm.get('home_address_supplement')).toBeDefined();
      expect(component.addressForm.get('home_address_city')).toBeDefined();
      expect(component.addressForm.get('billing_address_street')).toBeDefined();
      expect(component.addressForm.get('billing_address_number')).toBeDefined();
      expect(component.addressForm.get('billing_address_postcode')).toBeDefined();
      expect(component.addressForm.get('billing_address_supplement')).toBeDefined();
      expect(component.addressForm.get('billing_address_city')).toBeDefined();
      expect(component.addressForm.get('same_address')).toBeDefined();
    });

    it('should initialize ibanForm with iban control', () => {
      expect(component.ibanForm).toBeDefined();
      expect(component.ibanForm.get('iban')).toBeDefined();
    });

    it('should default typeClient to -1', () => {
      expect(component.typeClient()).toBe(-1);
    });

    it('should default gestionnaire to false', () => {
      expect(component.gestionnaire()).toBe(false);
    });

    it('should not set existingMember when no config data', () => {
      expect(component.existingMember()).toBeUndefined();
    });
  });

  // =============================================
  // 1b. IBAN validator wiring
  // =============================================

  describe('IBAN validation wiring', () => {
    beforeEach(async () => {
      await createTestBed(null);
      fixture = TestBed.createComponent(MemberCreationUpdate);
      component = fixture.componentInstance;
      component.ngOnInit();
      await fixture.whenStable();
    });

    function ibanControl() {
      return component.ibanForm.get('iban');
    }

    it('should accept a valid Belgian IBAN', () => {
      ibanControl()?.setValue('BE68539007547034');
      expect(ibanControl()?.hasError('invalidIban')).toBe(false);
      expect(ibanControl()?.valid).toBe(true);
    });

    it('should reject an IBAN that fails the mod-97 checksum', () => {
      ibanControl()?.setValue('BE68539007547035');
      expect(ibanControl()?.hasError('invalidIban')).toBe(true);
    });

    it('should reject a structurally malformed IBAN', () => {
      ibanControl()?.setValue('NOT-AN-IBAN');
      expect(ibanControl()?.hasError('invalidIban')).toBe(true);
    });
  });

  // =============================================
  // 1c. The rendered wizard (real template)
  // =============================================

  describe('rendered wizard', () => {
    // PrimeNG creates the content of every step panel up front, so step 1
    // exists before a member type is chosen. The other blocks replace the
    // template with '', so none of them could see that it was bound to a form
    // that did not exist yet.

    function byTestId(testId: string): HTMLElement {
      const el = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(
        `[data-testid="${testId}"]`,
      );
      if (!el) {
        throw new Error(`[data-testid="${testId}"] is not rendered`);
      }
      return el;
    }

    async function settle(): Promise<void> {
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    }

    // A p-button reacts to clicks on the <button> it renders.
    async function press(testId: string): Promise<void> {
      byTestId(testId).querySelector('button')?.click();
      await settle();
    }

    async function type(testId: string, value: string): Promise<void> {
      const input = byTestId(testId) as HTMLInputElement;
      input.value = value;
      input.dispatchEvent(new Event('input'));
      await settle();
    }

    function summaryItems(): number {
      return (fixture.nativeElement as HTMLElement).querySelectorAll(
        '[data-testid^="summary-error__item--"]',
      ).length;
    }

    // A p-checkbox reacts to the change event of the <input> it renders.
    async function tick(testId: string): Promise<void> {
      byTestId(testId).querySelector('input')?.click();
      await settle();
    }

    // The message under a field: its error handler sits beside the input.
    function fieldError(testId: string): string {
      const message = byTestId(testId).parentElement?.querySelector(
        '[data-testid="error-handler__message--error"]',
      );
      return message?.textContent?.trim() ?? '';
    }

    // No translations are loaded, so a message reads as its key.
    const REQUIRED = 'FORM_ERROR.REQUIRED_FIELD';
    const INVALID_NRN = 'MEMBER.ADD.INFORMATIONS.ERROR.SOCIAL_SECURITY_NUMBER';
    const NRN = 'new-member-informations__input--nrn';
    const MANAGER_NRN = 'new-member-informations__input--manager-nrn';

    describe('in creation mode', () => {
      beforeEach(async () => {
        await createTestBed(null, { rendered: true });
        fixture = TestBed.createComponent(MemberCreationUpdate);
        component = fixture.componentInstance;
      });

      it('opens before a member type is chosen without a form error', () => {
        // Threw NG01052 here. Production builds skip that check and logged
        // "Cannot read properties of undefined (reading '_rawValidators')".
        expect(() => fixture.detectChanges()).not.toThrow();
      });

      it('keeps the error summary of the informations step in sync with the form', async () => {
        await settle();
        byTestId('new-member-type__card--individual').click();
        await settle();
        await press('new-member-type__btn--next');

        await press('new-member-informations__btn--next');
        // Only the surname and the first name are required.
        expect(summaryItems()).toBe(2);

        await type('new-member-informations__input--surname', 'Dupont');
        expect(summaryItems()).toBe(1);
      });

      it('keeps the error summary in sync after the member type is switched', async () => {
        await settle();
        byTestId('new-member-type__card--individual').click();
        await settle();
        await press('new-member-type__btn--next');
        await press('new-member-informations__btn--next');
        expect(summaryItems()).toBe(2);

        // A switch rebuilds formData, while step 1 and its summary stay.
        await press('new-member-informations__btn--back');
        byTestId('new-member-type__card--company').click();
        await settle();
        await press('new-member-type__btn--next');
        // The name alone.
        expect(summaryItems()).toBe(1);

        await type('new-member-informations__input--company-name', 'ACME');
        expect(summaryItems()).toBe(0);
      });

      // The real validator, as the wizard wires it on the member and the guardian.
      describe('the national register number fields', () => {
        beforeEach(async () => {
          await settle();
          byTestId('new-member-type__card--individual').click();
          await settle();
          await press('new-member-type__btn--next');
          await tick('new-member-informations__checkbox--guardian');
        });

        // The placeholder is the format hint. It used to be "123456789", which
        // the validator refuses, so following it led straight to this error.
        it.each([NRN, MANAGER_NRN])(
          'accept the number shown as the placeholder (%s)',
          async (testId) => {
            await type(testId, '123456789');
            expect(fieldError(testId)).toBe(INVALID_NRN);

            const placeholder = (byTestId(testId) as HTMLInputElement).placeholder;
            await type(testId, placeholder);
            expect(fieldError(testId)).toBe('');
          },
        );

        it.each([NRN, MANAGER_NRN])('accept the 11 digits without dots (%s)', async (testId) => {
          await type(testId, '85073003328');
          await press('new-member-informations__btn--next');

          expect(fieldError(testId)).toBe('');
        });
      });

      // The manager's fields stay on screen when an individual with a guardian
      // becomes a company, but every one of them gets a new form control.
      describe("the manager's fields after an individual with a guardian becomes a company", () => {
        async function individualWithGuardian(): Promise<void> {
          await settle();
          byTestId('new-member-type__card--individual').click();
          await settle();
          await press('new-member-type__btn--next');
          await tick('new-member-informations__checkbox--guardian');
        }

        async function becomeCompany(): Promise<void> {
          await press('new-member-informations__btn--back');
          byTestId('new-member-type__card--company').click();
          await settle();
          await press('new-member-type__btn--next');
        }

        const MANAGER_SURNAME = 'new-member-informations__input--manager-surname';
        const MANAGER_EMAIL = 'new-member-informations__input--manager-email';

        it('clear their message once filled in', async () => {
          await individualWithGuardian();
          // A started block has to be whole.
          await type(MANAGER_SURNAME, 'Dubois');
          await press('new-member-informations__btn--next');
          expect(fieldError(MANAGER_NRN)).toBe(REQUIRED);

          await becomeCompany();
          // The new controls are all empty, which is allowed.
          expect(fieldError(MANAGER_NRN)).toBe('');

          await type(MANAGER_EMAIL, 'marie@example.com');
          await press('new-member-informations__btn--next');
          expect(fieldError(MANAGER_NRN)).toBe(REQUIRED);

          await type(MANAGER_NRN, '85.07.30-033.28');
          expect(fieldError(MANAGER_NRN)).toBe('');

          await press('new-member-informations__btn--next');
          expect(fieldError(MANAGER_NRN)).toBe('');
          expect(fieldError(MANAGER_SURNAME)).toBe(REQUIRED);
        });

        it('check the new controls when the form is submitted', async () => {
          await individualWithGuardian();
          await becomeCompany();
          await type(MANAGER_NRN, '85.07.30-033.28');

          await press('new-member-informations__btn--next');

          expect(fieldError(MANAGER_NRN)).toBe('');
          expect(fieldError(MANAGER_SURNAME)).toBe(REQUIRED);
        });
      });
    });

    describe('in update mode', () => {
      beforeEach(async () => {
        await createTestBed({ member: buildIndividualDTO() }, { rendered: true });
        fixture = TestBed.createComponent(MemberCreationUpdate);
        component = fixture.componentInstance;
        await settle();
      });

      it("shows the member's details on the informations step", async () => {
        await press('new-member-type__btn--next');

        const nrn = byTestId('new-member-informations__input--nrn') as HTMLInputElement;
        expect(nrn.value).toBe('90.01.15-001.23');
      });

      it('keeps the error summary in sync after the member type is switched', async () => {
        await press('new-member-type__btn--next');
        await type('new-member-informations__input--surname', '');
        await press('new-member-informations__btn--next');
        expect(summaryItems()).toBe(1);

        await press('new-member-informations__btn--back');
        byTestId('new-member-type__card--company').click();
        await settle();
        await press('new-member-type__btn--next');
        // The name carries over from the individual, and nothing else is required.
        expect(summaryItems()).toBe(0);

        await type('new-member-informations__input--company-name', '');
        expect(summaryItems()).toBe(1);
      });
    });
  });

  // =============================================
  // 1d. Completing a record ("Compléter" on the member's page)
  // =============================================

  describe('completing a record', () => {
    const bare = (overrides: Partial<IndividualDTO> = {}): IndividualDTO =>
      buildIndividualDTO({
        iban: null,
        NRN: null,
        email: null,
        phone_number: null,
        home_address: null,
        billing_address: null,
        ...overrides,
      });

    async function open(data: MemberCreationUpdateData): Promise<void> {
      await createTestBed(data, { rendered: true });
      fixture = TestBed.createComponent(MemberCreationUpdate);
      component = fixture.componentInstance;
      // Focusing needs an element in the document.
      document.body.appendChild(fixture.nativeElement as HTMLElement);
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    }

    afterEach(() => (fixture.nativeElement as HTMLElement).remove());

    const highlighted = (): (string | undefined)[] =>
      Array.from(
        (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('.missing-field'),
      ).map((el) => el.dataset['testid']);
    const activeStep = (): string | undefined =>
      (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('p-step.p-step-active')
        ?.dataset['testid'];

    it('opens a record without an address, an IBAN nor an NRN, and leaves them empty', async () => {
      await open({ member: bare() });

      expect(component.formData.valid).toBe(true);
      expect(component.addressForm.valid).toBe(true);
      expect(component.ibanForm.valid).toBe(true);
      // An ordinary edit points at nothing.
      expect(highlighted()).toEqual([]);
      expect(activeStep()).toBe('member-creation-update__step--status');
    });

    it('opens at the first step that holds a missing field, and focuses that field', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      try {
        await open({
          member: buildIndividualDTO({
            iban: null,
            billing_address: null,
          }),
          missing_fields: ['iban', 'billing_address'],
        });
        vi.runAllTimers();
      } finally {
        vi.useRealTimers();
      }

      expect(activeStep()).toBe('member-creation-update__step--address');
      // The IBAN waits on its own step: PrimeNG only puts a panel in the page once it is reached.
      expect(component.toComplete()).toContain('iban');
      expect(highlighted()).toEqual([
        'new-member-address__input--billing-street',
        'new-member-address__input--billing-number',
        'new-member-address__input--billing-postcode',
        'new-member-address__input--billing-city',
      ]);
      expect((document.activeElement as HTMLElement).dataset['testid']).toBe(
        'new-member-address__input--billing-street',
      );
    });

    it('stops pointing at a field once it is filled in', async () => {
      await open({ member: bare(), missing_fields: ['nrn', 'email'] });
      expect(highlighted()).toEqual([
        'new-member-informations__input--nrn',
        'new-member-informations__input--email',
      ]);

      component.formData.patchValue({ id: '85.07.30-033.28' });
      fixture.componentRef.changeDetectorRef.markForCheck();
      fixture.detectChanges();

      expect(highlighted()).toEqual(['new-member-informations__input--email']);
    });

    it('reminds of what stays empty on the last step, without blocking', async () => {
      await open({ member: bare({ email: 'jean@example.com' }), missing_fields: ['iban'] });
      const callback = vi.fn();
      component.submitForm3(callback);
      expect(callback).toHaveBeenCalledWith(3);
      expect(component.emptyFields()).toEqual(['nrn', 'home_address', 'billing_address', 'iban']);
      fixture.detectChanges();
      expect(
        (fixture.nativeElement as HTMLElement).querySelector(
          '[data-testid="new-member-banking-info__message--empty-fields"]',
        )?.textContent,
      ).toContain('MEMBER.FIELDS.IBAN');

      component.ibanForm.patchValue({ iban: 'BE68539007547034' });
      expect(component.emptyFields()).toEqual(['nrn', 'home_address', 'billing_address']);

      memberServiceSpy.updateMember.mockReturnValue(of(new ApiResponse('ok')));
      component.onSubmitEnd();
      const dto = memberServiceSpy.updateMember.mock.calls[0][0] as UpdateMemberDTO;
      expect(dto.iban).toBe('BE68539007547034');
      expect(dto.home_address).toBeUndefined();
    });

    it('completes an address the record never had', async () => {
      await open({ member: bare(), missing_fields: ['home_address'] });
      component.addressForm.patchValue({
        home_address_street: 'Rue Haute',
        home_address_number: '12A',
        home_address_postcode: '1000',
        home_address_city: 'Bruxelles',
      });
      memberServiceSpy.updateMember.mockReturnValue(of(new ApiResponse('ok')));

      component.onSubmitEnd();

      const dto = memberServiceSpy.updateMember.mock.calls[0][0] as UpdateMemberDTO;
      expect(dto.home_address).toMatchObject({ id: -1, street: 'Rue Haute', number: '12A' });
      expect(dto.billing_address).toBeUndefined();
    });

    it('brings the stored billing address back when "same address" is unticked', async () => {
      await open({ member: buildIndividualDTO() });
      component.addressForm.patchValue({ same_address: [true] });
      component.toggleSameAddress({} as CheckboxChangeEvent);
      component.addressForm.patchValue({ same_address: [] });
      component.toggleSameAddress({} as CheckboxChangeEvent);

      expect(component.addressForm.get('billing_address_street')?.value).toBe('Rue Billing');
    });
  });

  // =============================================
  // 1e. Emptying a field of an existing record
  // =============================================

  // `PUT /members`: an absent field is unchanged, `null` clears it.
  describe('emptying a field of an existing record', () => {
    async function edit(member: IndividualDTO | CompanyDTO, rendered = false): Promise<void> {
      await createTestBed({ member }, { rendered });
      fixture = TestBed.createComponent(MemberCreationUpdate);
      component = fixture.componentInstance;
      fixture.detectChanges();
      await fixture.whenStable();
      memberServiceSpy.updateMember.mockReturnValue(of(new ApiResponse('ok')));
    }

    function submitted(): UpdateMemberDTO {
      component.onSubmitEnd();
      // As it travels: JSON drops what is `undefined`.
      return JSON.parse(
        JSON.stringify(memberServiceSpy.updateMember.mock.calls[0][0]),
      ) as UpdateMemberDTO;
    }

    const emptyAddress = (prefix: string): Record<string, string> =>
      Object.fromEntries(
        ['street', 'number', 'postcode', 'city', 'supplement'].map((part) => [
          `${prefix}_${part}`,
          '',
        ]),
      );
    const emptyManager = {
      NRN_manager: '',
      name_manager: '',
      surname_manager: '',
      email_manager: '',
      phone_manager: '',
    };

    it.each<[string, (c: MemberCreationUpdate) => void]>([
      ['NRN', (c) => c.formData.patchValue({ id: '' })],
      ['email', (c) => c.formData.patchValue({ email: '  ' })],
      ['phone_number', (c) => c.formData.patchValue({ phone: '' })],
      ['iban', (c) => c.ibanForm.patchValue({ iban: '' })],
      ['home_address', (c) => c.addressForm.patchValue(emptyAddress('home_address'))],
      ['billing_address', (c) => c.addressForm.patchValue(emptyAddress('billing_address'))],
      ['manager', (c) => c.formData.patchValue(emptyManager)],
    ])("clears an individual's %s, and nothing else", async (field, empty) => {
      await edit(buildIndividualDTO({ manager: buildManager() }));

      empty(component);

      expect(component.formData.valid).toBe(true);
      expect(component.addressForm.valid).toBe(true);
      expect(component.ibanForm.valid).toBe(true);
      const dto = submitted() as unknown as Record<string, unknown>;
      expect(Object.keys(dto).filter((key) => dto[key] === null)).toEqual([field]);
    });

    it.each<[string, (c: MemberCreationUpdate) => void]>([
      // The company number opens on the same stored number: it must not bring it back.
      ['vat_number', (c) => c.formData.patchValue({ vatNumber: '' })],
      ['manager', (c) => c.formData.patchValue(emptyManager)],
    ])("clears a company's %s, and nothing else", async (field, empty) => {
      await edit(buildCompanyDTO());

      empty(component);

      expect(component.formData.valid).toBe(true);
      const dto = submitted() as unknown as Record<string, unknown>;
      expect(Object.keys(dto).filter((key) => dto[key] === null)).toEqual([field]);
    });

    it("clears a manager's phone number", async () => {
      await edit(buildCompanyDTO());

      component.formData.patchValue({ phone_manager: '' });

      expect(submitted().manager).toEqual(expect.objectContaining({ phone_number: '' }));
    });

    it('does not empty the core', async () => {
      await edit(buildIndividualDTO());

      component.formData.patchValue({ name: '', surname: ' ' });

      expect(component.formData.get('name')?.hasError('required')).toBe(true);
      expect(component.formData.get('surname')?.hasError('required')).toBe(true);
    });

    it('never sends a blank for a field the record did not hold', async () => {
      await edit(
        buildIndividualDTO({
          iban: null,
          NRN: null,
          email: null,
          phone_number: null,
          home_address: null,
          billing_address: null,
        }),
      );

      // Typed, then thought better of: there is nothing to clear.
      component.formData.patchValue({ email: 'jean@example.com' });
      component.formData.patchValue({ email: '' });

      expect(submitted()).toEqual({
        id: 1,
        status: 1,
        name: 'Dupont',
        first_name: 'Jean',
        social_rate: false,
      });
    });

    describe('the guardian', () => {
      const checkbox = (): HTMLInputElement | null =>
        (fixture.nativeElement as HTMLElement).querySelector(
          '[data-testid="new-member-informations__checkbox--guardian"] input',
        );

      async function openInformations(): Promise<void> {
        (fixture.nativeElement as HTMLElement)
          .querySelector<HTMLElement>('[data-testid="new-member-type__btn--next"] button')
          ?.click();
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
      }

      // Hidden, an untouched edit could not tell "no guardian" from "not shown".
      it('shows from the start, and an untouched edit keeps them', async () => {
        await edit(buildIndividualDTO({ manager: buildManager() }), true);
        await openInformations();

        expect(checkbox()?.checked).toBe(true);
        expect(component.formData.get('name_manager')?.value).toBe('Doe');
        expect(submitted().manager).toEqual(expect.objectContaining({ name: 'Doe' }));
      });

      it('is removed when the box is unticked', async () => {
        await edit(buildIndividualDTO({ manager: buildManager() }), true);
        await openInformations();

        checkbox()?.click();
        fixture.detectChanges();

        expect(component.gestionnaire()).toBe(false);
        expect(submitted().manager).toBeNull();
      });

      it('is not mentioned when there is none', async () => {
        await edit(buildIndividualDTO(), true);
        await openInformations();

        expect(checkbox()?.checked).toBe(false);
        expect(submitted()).not.toHaveProperty('manager');
      });
    });

    // A non-binary checkbox on a boolean showed it unticked, and threw when clicked.
    it('shows the social rate of the record, and lets it be removed', async () => {
      await edit(buildIndividualDTO({ social_rate: true }), true);
      (fixture.nativeElement as HTMLElement)
        .querySelector<HTMLElement>('[data-testid="new-member-type__btn--next"] button')
        ?.click();
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
      const box = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>(
        '[data-testid="new-member-informations__checkbox--social-rate"] input',
      );
      expect(box?.checked).toBe(true);

      box?.click();
      fixture.detectChanges();

      expect(submitted().social_rate).toBe(false);
    });

    // The API never changes a type: the other type's fields are not this record's.
    it('sends no field of the other type after a switch', async () => {
      await edit(buildIndividualDTO({ manager: buildManager() }));

      component.onTypeClientChange(MemberType.COMPANY);
      component.formData.patchValue({ name: 'ACME', id: '0123456789' });

      const dto = submitted();
      expect(dto.name).toBe('ACME');
      for (const field of ['NRN', 'email', 'phone_number', 'first_name', 'vat_number']) {
        expect(dto).not.toHaveProperty(field);
      }
      expect(dto.manager).toEqual(expect.objectContaining({ name: 'Doe' }));
    });
  });

  // =============================================
  // 2. Initialization — update mode (Individual)
  // =============================================

  describe('update mode with existing Individual', () => {
    const individual = buildIndividualDTO();

    beforeEach(async () => {
      await createTestBed({ member: individual });
      fixture = TestBed.createComponent(MemberCreationUpdate);
      component = fixture.componentInstance;
      component.ngOnInit();
      await fixture.whenStable();
    });

    it('should set existingMember signal from config data', () => {
      expect(component.existingMember()).toEqual(individual);
    });

    it('should set typeClient to INDIVIDUAL', () => {
      expect(component.typeClient()).toBe(MemberType.INDIVIDUAL);
    });

    it('should build formData with individual fields', () => {
      expect(component.formData).toBeDefined();
      expect(component.formData.get('id')).toBeDefined();
      expect(component.formData.get('name')).toBeDefined();
      expect(component.formData.get('surname')).toBeDefined();
      expect(component.formData.get('email')).toBeDefined();
      expect(component.formData.get('phone')).toBeDefined();
      expect(component.formData.get('socialRate')).toBeDefined();
    });

    it('should patch formData with existing individual values', () => {
      expect(component.formData.get('id')?.value).toBe(individual.NRN);
      expect(component.formData.get('name')?.value).toBe(individual.first_name);
      expect(component.formData.get('surname')?.value).toBe(individual.name);
      expect(component.formData.get('email')?.value).toBe(individual.email);
      expect(component.formData.get('phone')?.value).toBe(individual.phone_number);
      expect(component.formData.get('socialRate')?.value).toBe(individual.social_rate);
    });

    it('should patch addressForm with existing addresses', () => {
      expect(component.addressForm.get('home_address_street')?.value).toBe(
        individual.home_address?.street,
      );
      expect(component.addressForm.get('home_address_number')?.value).toBe(
        individual.home_address?.number,
      );
      expect(component.addressForm.get('home_address_city')?.value).toBe(
        individual.home_address?.city,
      );
      expect(component.addressForm.get('billing_address_street')?.value).toBe(
        individual.billing_address?.street,
      );
    });

    it('should patch ibanForm with existing IBAN', () => {
      expect(component.ibanForm.get('iban')?.value).toBe(individual.iban);
    });

    it('should not enable gestionnaire for individual without manager', () => {
      expect(component.gestionnaire()).toBe(false);
    });
  });

  // =============================================
  // 3. Initialization — update mode (Company)
  // =============================================

  describe('update mode with existing Company', () => {
    const company = buildCompanyDTO();

    beforeEach(async () => {
      await createTestBed({ member: company });
      fixture = TestBed.createComponent(MemberCreationUpdate);
      component = fixture.componentInstance;
      component.ngOnInit();
      await fixture.whenStable();
    });

    it('should set typeClient to COMPANY', () => {
      expect(component.typeClient()).toBe(MemberType.COMPANY);
    });

    it('should build formData with company fields', () => {
      expect(component.formData.get('vatNumber')).toBeDefined();
      expect(component.formData.get('vatNumber')?.value).toBe(company.vat_number);
    });

    it('should enable gestionnaire for companies', () => {
      expect(component.gestionnaire()).toBe(true);
    });

    it('should patch manager fields from existing company', () => {
      expect(component.formData.get('NRN_manager')?.value).toBe(company.manager?.NRN);
      expect(component.formData.get('name_manager')?.value).toBe(company.manager?.name);
      expect(component.formData.get('surname_manager')?.value).toBe(company.manager?.surname);
      expect(component.formData.get('email_manager')?.value).toBe(company.manager?.email);
      expect(component.formData.get('phone_manager')?.value).toBe(company.manager?.phone_number);
    });
  });

  // =============================================
  // 4-9. Method tests (creation mode)
  // =============================================

  describe('methods', () => {
    beforeEach(async () => {
      await createTestBed(null);
      fixture = TestBed.createComponent(MemberCreationUpdate);
      component = fixture.componentInstance;
      component.ngOnInit();
      await fixture.whenStable();
    });

    // --- onTypeClientChange ---

    describe('onTypeClientChange', () => {
      it('should update typeClient signal', () => {
        component.onTypeClientChange(MemberType.INDIVIDUAL);
        expect(component.typeClient()).toBe(MemberType.INDIVIDUAL);
      });

      it('should build formData when type is not -1', () => {
        component.onTypeClientChange(MemberType.INDIVIDUAL);
        expect(component.formData).toBeDefined();
        expect(component.formData.get('id')).toBeDefined();
      });

      it('should not build formData when type is -1', () => {
        component.onTypeClientChange(-1);
        expect(component.formData).toBeUndefined();
      });
    });

    // --- buildFormGroup — Individual ---

    describe('buildFormGroup — Individual', () => {
      beforeEach(() => {
        component.onTypeClientChange(MemberType.INDIVIDUAL);
      });

      it('should create formData with individual controls', () => {
        expect(component.formData.get('id')).toBeDefined();
        expect(component.formData.get('name')).toBeDefined();
        expect(component.formData.get('surname')).toBeDefined();
        expect(component.formData.get('email')).toBeDefined();
        expect(component.formData.get('phone')).toBeDefined();
        expect(component.formData.get('socialRate')).toBeDefined();
      });

      it('should not have company-specific fields', () => {
        expect(component.formData.get('vatNumber')).toBeNull();
      });

      it('should set gestionnaire to false for individuals', () => {
        expect(component.gestionnaire()).toBe(false);
      });
    });

    // --- buildFormGroup — Company ---

    describe('buildFormGroup — Company', () => {
      beforeEach(() => {
        component.onTypeClientChange(MemberType.COMPANY);
      });

      it('should create formData with company controls', () => {
        expect(component.formData.get('id')).toBeDefined();
        expect(component.formData.get('name')).toBeDefined();
        expect(component.formData.get('vatNumber')).toBeDefined();
      });

      it('should not have individual-specific fields', () => {
        expect(component.formData.get('surname')).toBeNull();
        expect(component.formData.get('email')).toBeNull();
        expect(component.formData.get('phone')).toBeNull();
      });

      it('should set gestionnaire to true and add manager fields', () => {
        expect(component.gestionnaire()).toBe(true);
        expect(component.formData.get('NRN_manager')).toBeDefined();
        expect(component.formData.get('name_manager')).toBeDefined();
        expect(component.formData.get('surname_manager')).toBeDefined();
        expect(component.formData.get('email_manager')).toBeDefined();
        expect(component.formData.get('phone_manager')).toBeDefined();
      });
    });

    // --- Step navigation ---

    describe('step navigation', () => {
      it('submitForm1 should call activateCallback(1) when typeClient is set', () => {
        component.onTypeClientChange(MemberType.INDIVIDUAL);
        const callback = vi.fn();
        component.submitForm1(callback);
        expect(callback).toHaveBeenCalledWith(1);
      });

      it('submitForm1 should NOT call activateCallback when typeClient is -1', () => {
        const callback = vi.fn();
        component.submitForm1(callback);
        expect(callback).not.toHaveBeenCalled();
      });

      it('submitForm2 should call activateCallback(2) when formData is valid', () => {
        component.onTypeClientChange(MemberType.INDIVIDUAL);
        component.formData.patchValue({
          id: '90.01.15-001.23',
          name: 'Jean',
          surname: 'Dupont',
          email: 'jean@example.com',
          phone: '0498765432',
          socialRate: false,
        });
        const callback = vi.fn();
        component.submitForm2(callback);
        expect(callback).toHaveBeenCalledWith(2);
      });

      it('submitForm2 should NOT call activateCallback when formData is invalid', () => {
        component.onTypeClientChange(MemberType.INDIVIDUAL);
        // formData has required fields that are empty
        const callback = vi.fn();
        component.submitForm2(callback);
        expect(callback).not.toHaveBeenCalled();
      });

      it('submitForm3 should call activateCallback(3) when addressForm is valid', () => {
        component.addressForm.patchValue({
          home_address_street: 'Rue Test',
          home_address_number: '10',
          home_address_postcode: '1000',
          home_address_city: 'Brussels',
          billing_address_street: 'Rue Billing',
          billing_address_number: '20',
          billing_address_postcode: '2000',
          billing_address_city: 'Liege',
        });
        const callback = vi.fn();
        component.submitForm3(callback);
        expect(callback).toHaveBeenCalledWith(3);
      });

      it('submitForm3 should call activateCallback(3) without any address', () => {
        const callback = vi.fn();
        component.submitForm3(callback);
        expect(callback).toHaveBeenCalledWith(3);
      });

      it('submitForm3 should NOT call activateCallback when an address is half filled', () => {
        component.addressForm.patchValue({ home_address_street: 'Rue Test' });
        const callback = vi.fn();
        component.submitForm3(callback);
        expect(callback).not.toHaveBeenCalled();
      });
    });

    // --- toggleSameAddress ---

    describe('toggleSameAddress', () => {
      it('should remove billing address controls when same_address is checked', () => {
        component.addressForm.patchValue({ same_address: true });
        component.toggleSameAddress({} as CheckboxChangeEvent);

        expect(component.addressForm.get('billing_address_street')).toBeNull();
        expect(component.addressForm.get('billing_address_number')).toBeNull();
        expect(component.addressForm.get('billing_address_postcode')).toBeNull();
        expect(component.addressForm.get('billing_address_city')).toBeNull();
      });

      it('should re-add billing address controls when same_address is unchecked', () => {
        // First remove them
        component.addressForm.patchValue({ same_address: true });
        component.toggleSameAddress({} as CheckboxChangeEvent);
        expect(component.addressForm.get('billing_address_street')).toBeNull();

        // Then re-add
        component.addressForm.patchValue({ same_address: false });
        component.toggleSameAddress({} as CheckboxChangeEvent);
        expect(component.addressForm.get('billing_address_street')).toBeDefined();
        expect(component.addressForm.get('billing_address_number')).toBeDefined();
      });

      // Regression: the controls came back WITHOUT their validators, so
      // tick-then-untick let half a billing address through.
      it('should re-add billing address controls with their rules', () => {
        component.addressForm.patchValue({ same_address: true });
        component.toggleSameAddress({} as CheckboxChangeEvent);
        component.addressForm.patchValue({ same_address: false });
        component.toggleSameAddress({} as CheckboxChangeEvent);
        expect(component.addressForm.valid).toBe(true);

        component.addressForm.patchValue({ billing_address_street: 'Rue Billing' });

        for (const name of [
          'billing_address_number',
          'billing_address_postcode',
          'billing_address_city',
        ]) {
          expect(component.addressForm.get(name)?.hasError('required')).toBe(true);
        }
        // The box number stays optional, as it is on the home address.
        expect(component.addressForm.get('billing_address_supplement')?.valid).toBe(true);
        expect(component.addressForm.get('home_address_street')?.valid).toBe(true);
      });

      it('should handle same_address as array (primeng checkbox behavior)', () => {
        component.addressForm.patchValue({ same_address: [true] });
        component.toggleSameAddress({} as CheckboxChangeEvent);
        expect(component.addressForm.get('billing_address_street')).toBeNull();
      });
    });

    // --- gestionnaireChange ---

    describe('gestionnaireChange', () => {
      beforeEach(() => {
        component.onTypeClientChange(MemberType.INDIVIDUAL);
      });

      it('should set gestionnaire to true and add manager controls', () => {
        component.gestionnaireChange({ checked: true } as unknown as CheckboxChangeEvent);

        expect(component.gestionnaire()).toBe(true);
        expect(component.formData.get('NRN_manager')).toBeDefined();
        expect(component.formData.get('name_manager')).toBeDefined();
        expect(component.formData.get('surname_manager')).toBeDefined();
        expect(component.formData.get('email_manager')).toBeDefined();
        expect(component.formData.get('phone_manager')).toBeDefined();
      });

      it('should set gestionnaire to false and remove manager controls', () => {
        // First add them
        component.gestionnaireChange({ checked: true } as unknown as CheckboxChangeEvent);
        expect(component.formData.get('NRN_manager')).toBeDefined();

        // Then remove
        component.gestionnaireChange({ checked: false } as unknown as CheckboxChangeEvent);
        expect(component.gestionnaire()).toBe(false);
        expect(component.formData.get('NRN_manager')).toBeNull();
      });

      it('should handle checked as array (primeng checkbox behavior)', () => {
        component.gestionnaireChange({ checked: [true] } as unknown as CheckboxChangeEvent);
        expect(component.gestionnaire()).toBe(true);

        component.gestionnaireChange({ checked: [] } as unknown as CheckboxChangeEvent);
        expect(component.gestionnaire()).toBe(false);
      });
    });
  });

  // =============================================
  // 10. onSubmitEnd — Creation
  // =============================================

  describe('onSubmitEnd — creation', () => {
    beforeEach(async () => {
      await createTestBed(null);
      fixture = TestBed.createComponent(MemberCreationUpdate);
      component = fixture.componentInstance;
      component.ngOnInit();
      await fixture.whenStable();
    });

    it('should not submit when ibanForm is invalid', () => {
      fillIndividualForms(component);
      component.ibanForm.patchValue({ iban: 'NOT-AN-IBAN' });
      component.onSubmitEnd();
      expect(memberServiceSpy.addMember).not.toHaveBeenCalled();
    });

    it('should not submit when typeClient is -1', () => {
      // formData is undefined when no type is selected, so onSubmitEnd
      // will throw before reaching the typeClient guard.
      component.ibanForm.patchValue({ iban: 'BE68539007547034' });
      expect(() => component.onSubmitEnd()).toThrow();
      expect(memberServiceSpy.addMember).not.toHaveBeenCalled();
    });

    it('should call addMember with correct DTO for individual', () => {
      fillIndividualForms(component);
      memberServiceSpy.addMember.mockReturnValue(of(new ApiResponse('ok')));

      component.onSubmitEnd();

      expect(memberServiceSpy.addMember).toHaveBeenCalledTimes(1);
      const dto = memberServiceSpy.addMember.mock.calls[0][0] as CreateMemberDTO;
      expect(dto.NRN).toBe('90.01.15-001.23');
      expect(dto.first_name).toBe('Jean');
      expect(dto.name).toBe('Dupont');
      expect(dto.email).toBe('jean@example.com');
      expect(dto.member_type).toBe(MemberType.INDIVIDUAL);
      expect(dto.iban).toBe('BE68539007547034');
      expect(dto.social_rate).toBe(false);
      expect(dto.home_address?.street).toBe('Rue Test');
      expect(dto.billing_address?.street).toBe('Rue Billing');
    });

    it('should call addMember with correct DTO for company with manager', () => {
      fillCompanyForms(component);
      memberServiceSpy.addMember.mockReturnValue(of(new ApiResponse('ok')));

      component.onSubmitEnd();

      expect(memberServiceSpy.addMember).toHaveBeenCalledTimes(1);
      const dto = memberServiceSpy.addMember.mock.calls[0][0] as CreateMemberDTO;
      expect(dto.member_type).toBe(MemberType.COMPANY);
      expect(dto.name).toBe('ACME Corp');
      expect(dto.first_name).toBe('');
      expect(dto.vat_number).toBe('BE0123456789');
      expect(dto.manager).toBeDefined();
      expect(dto.manager?.NRN).toBe('90.01.15-123.45');
      expect(dto.manager?.name).toBe('Doe');
      expect(dto.manager?.surname).toBe('Jane');
      expect(dto.manager?.email).toBe('jane@example.com');
    });

    it('should send a national register number typed without dots in the dotted form', () => {
      fillIndividualForms(component);
      component.formData.patchValue({ id: '90011500123' });
      memberServiceSpy.addMember.mockReturnValue(of(new ApiResponse('ok')));

      component.onSubmitEnd();

      const dto = memberServiceSpy.addMember.mock.calls[0][0] as CreateMemberDTO;
      expect(dto.NRN).toBe('90.01.15-001.23');
    });

    it("should send the manager's national register number in the dotted form", () => {
      fillCompanyForms(component);
      component.formData.patchValue({ NRN_manager: '90 01 15 123 45' });
      memberServiceSpy.addMember.mockReturnValue(of(new ApiResponse('ok')));

      component.onSubmitEnd();

      const dto = memberServiceSpy.addMember.mock.calls[0][0] as CreateMemberDTO;
      expect(dto.manager?.NRN).toBe('90.01.15-123.45');
    });

    it('sends a member that holds nothing but the core', () => {
      component.onTypeClientChange(MemberType.INDIVIDUAL);
      component.formData.patchValue({ name: 'Jean', surname: 'Dupont' });
      expect(component.formData.valid).toBe(true);
      expect(component.addressForm.valid).toBe(true);
      memberServiceSpy.addMember.mockReturnValue(of(new ApiResponse('ok')));

      component.onSubmitEnd();

      expect(memberServiceSpy.addMember).toHaveBeenCalledExactlyOnceWith({
        member_type: MemberType.INDIVIDUAL,
        status: 1,
        name: 'Dupont',
        first_name: 'Jean',
        NRN: '',
        email: '',
        phone_number: '',
        iban: '',
        vat_number: '',
        social_rate: false,
        home_address: undefined,
        billing_address: undefined,
        manager: undefined,
      });
    });

    it('sends a company without a manager when its block is left empty', () => {
      component.onTypeClientChange(MemberType.COMPANY);
      component.formData.patchValue({ name: 'ACME Corp' });
      expect(component.formData.valid).toBe(true);
      memberServiceSpy.addMember.mockReturnValue(of(new ApiResponse('ok')));

      component.onSubmitEnd();

      const dto = memberServiceSpy.addMember.mock.calls[0][0] as CreateMemberDTO;
      expect(dto.name).toBe('ACME Corp');
      expect(dto.manager).toBeUndefined();
    });

    it('does not lose a company number typed without a VAT number', () => {
      component.onTypeClientChange(MemberType.COMPANY);
      component.formData.patchValue({ name: 'ACME Corp', id: '0123456789' });
      memberServiceSpy.addMember.mockReturnValue(of(new ApiResponse('ok')));

      component.onSubmitEnd();

      const dto = memberServiceSpy.addMember.mock.calls[0][0] as CreateMemberDTO;
      expect(dto.vat_number).toBe('0123456789');
    });

    it('should close dialog with 1 on successful creation', () => {
      fillIndividualForms(component);
      memberServiceSpy.addMember.mockReturnValue(of(new ApiResponse('ok')));

      component.onSubmitEnd();

      expect(dialogRefSpy.close).toHaveBeenCalledWith(1);
    });

    it('should call errorHandler when response is falsy', () => {
      fillIndividualForms(component);
      memberServiceSpy.addMember.mockReturnValue(of(null));

      component.onSubmitEnd();

      expect(errorHandlerSpy.handleError).toHaveBeenCalled();
    });

    it('should call errorHandler with data on ApiResponse error', () => {
      fillIndividualForms(component);
      memberServiceSpy.addMember.mockReturnValue(
        throwError(() => new ApiResponse('Creation failed')),
      );

      component.onSubmitEnd();

      expect(errorHandlerSpy.handleError).toHaveBeenCalledWith('Creation failed');
    });

    it('should call errorHandler with null on non-ApiResponse error', () => {
      fillIndividualForms(component);
      memberServiceSpy.addMember.mockReturnValue(throwError(() => new Error('network error')));

      component.onSubmitEnd();

      expect(errorHandlerSpy.handleError).toHaveBeenCalledWith(null);
    });
  });

  // =============================================
  // 11. onSubmitEnd — Update
  // =============================================

  describe('onSubmitEnd — update', () => {
    const individual = buildIndividualDTO();

    beforeEach(async () => {
      await createTestBed({ member: individual });
      fixture = TestBed.createComponent(MemberCreationUpdate);
      component = fixture.componentInstance;
      component.ngOnInit();
      await fixture.whenStable();
    });

    it('should call updateMember with correct DTO including existing id', () => {
      memberServiceSpy.updateMember.mockReturnValue(of(new ApiResponse('ok')));

      component.onSubmitEnd();

      expect(memberServiceSpy.updateMember).toHaveBeenCalledTimes(1);
      expect(memberServiceSpy.addMember).not.toHaveBeenCalled();
      const dto = memberServiceSpy.updateMember.mock.calls[0][0] as UpdateMemberDTO;
      expect(dto.id).toBe(individual.id);
    });

    it('should preserve address id when address has not changed', () => {
      memberServiceSpy.updateMember.mockReturnValue(of(new ApiResponse('ok')));

      component.onSubmitEnd();

      const dto = memberServiceSpy.updateMember.mock.calls[0][0] as UpdateMemberDTO;
      expect((dto.home_address as AddressDTO).id).toBe(individual.home_address?.id);
      expect((dto.billing_address as AddressDTO).id).toBe(individual.billing_address?.id);
    });

    it('should reset address id when address has changed', () => {
      component.addressForm.patchValue({
        home_address_street: 'Changed Street',
      });
      memberServiceSpy.updateMember.mockReturnValue(of(new ApiResponse('ok')));

      component.onSubmitEnd();

      const dto = memberServiceSpy.updateMember.mock.calls[0][0] as UpdateMemberDTO;
      expect((dto.home_address as AddressDTO).id).toBe(-1);
    });

    it('should close dialog with 2 on successful update', () => {
      memberServiceSpy.updateMember.mockReturnValue(of(new ApiResponse('ok')));

      component.onSubmitEnd();

      expect(dialogRefSpy.close).toHaveBeenCalledWith(2);
    });

    it('should call errorHandler when update response is falsy', () => {
      memberServiceSpy.updateMember.mockReturnValue(of(null));

      component.onSubmitEnd();

      expect(errorHandlerSpy.handleError).toHaveBeenCalled();
    });

    it('should call errorHandler with data on ApiResponse update error', () => {
      memberServiceSpy.updateMember.mockReturnValue(
        throwError(() => new ApiResponse('Update failed')),
      );

      component.onSubmitEnd();

      expect(errorHandlerSpy.handleError).toHaveBeenCalledWith('Update failed');
    });

    it('should call errorHandler with null on non-ApiResponse update error', () => {
      memberServiceSpy.updateMember.mockReturnValue(throwError(() => new Error('network error')));

      component.onSubmitEnd();

      expect(errorHandlerSpy.handleError).toHaveBeenCalledWith(null);
    });
  });

  // =============================================
  // 11a. onSubmitEnd — the server rejects the member
  // =============================================

  // HttpClient fails with an HttpErrorResponse whose body sits in `error.error`.
  // Testing the error for `instanceof ApiResponse` showed the generic text for
  // every refusal, in both modes.
  describe.each([
    ['creation', null, 'addMember'],
    ['update', buildIndividualDTO(), 'updateMember'],
  ] as const)('onSubmitEnd — %s rejected by the server', (_mode, member, call) => {
    beforeEach(async () => {
      await createTestBed(member ? { member } : null, { realErrorHandler: true });
      fixture = TestBed.createComponent(MemberCreationUpdate);
      component = fixture.componentInstance;
      component.ngOnInit();
      await fixture.whenStable();
      if (!member) {
        fillIndividualForms(component);
      }
    });

    function rejectWith(status: number, body: unknown): void {
      memberServiceSpy[call].mockReturnValue(
        throwError(() => new HttpErrorResponse({ status, error: body })),
      );
    }

    it("shows the server's message", () => {
      rejectWith(422, { data: "The field 'name' is empty", error_code: 5008 });

      component.onSubmitEnd();

      expect(memberServiceSpy[call]).toHaveBeenCalledTimes(1);
      expect(snackbarSpy.openSnackBar).toHaveBeenCalledExactlyOnceWith(
        "The field 'name' is empty",
        ERROR_TYPE,
      );
      expect(dialogRefSpy.close).not.toHaveBeenCalled();
    });

    it.each([
      ['an envelope whose data is not a string', 422, { data: ['name'], error_code: 5008 }],
      ['an envelope without data', 500, { error_code: 1 }],
      ['an HTML error page', 502, '<html><body>Bad Gateway</body></html>'],
      ['empty', 504, null],
    ])('shows the generic message when the body is %s', (_label, status, body) => {
      rejectWith(status, body);

      component.onSubmitEnd();

      expect(snackbarSpy.openSnackBar).toHaveBeenCalledExactlyOnceWith(
        'COMMON.ERRORS.EXCEPTION',
        ERROR_TYPE,
      );
    });
  });

  // =============================================
  // 11b. onSubmitEnd — company update (rename)
  // =============================================

  describe('onSubmitEnd — company update', () => {
    const company = buildCompanyDTO();

    beforeEach(async () => {
      await createTestBed({ member: company });
      fixture = TestBed.createComponent(MemberCreationUpdate);
      component = fixture.componentInstance;
      component.ngOnInit();
      await fixture.whenStable();
    });

    it('should send the company name in the DTO name field so renames persist', () => {
      // The company name is edited in the shared `name` control (not `surname`,
      // which does not exist for companies). Regression guard for the bug where
      // `name` was built from `surname` and shipped as '' — silently dropping renames.
      component.formData.patchValue({ name: 'ACME Corp Renamed' });
      memberServiceSpy.updateMember.mockReturnValue(of(new ApiResponse('ok')));

      component.onSubmitEnd();

      expect(memberServiceSpy.updateMember).toHaveBeenCalledTimes(1);
      expect(memberServiceSpy.addMember).not.toHaveBeenCalled();
      const dto = memberServiceSpy.updateMember.mock.calls[0][0] as UpdateMemberDTO;
      expect(dto.id).toBe(company.id);
      expect(dto.name).toBe('ACME Corp Renamed');
      // A company has no first name: nothing to say about it.
      expect(dto.first_name).toBeUndefined();
    });
  });

  // =============================================
  // 11c. onSubmitEnd — update of a number stored without dots
  // =============================================

  describe('onSubmitEnd — update of a national register number stored without dots', () => {
    // Members created before the format check, or from a profile, may hold it so.
    beforeEach(async () => {
      await createTestBed({ member: buildIndividualDTO({ NRN: '90011500123' }) });
      fixture = TestBed.createComponent(MemberCreationUpdate);
      component = fixture.componentInstance;
      component.ngOnInit();
      await fixture.whenStable();
    });

    it('should accept it as it is and save it in the dotted form', () => {
      expect(component.formData.get('id')?.errors).toBeNull();
      memberServiceSpy.updateMember.mockReturnValue(of(new ApiResponse('ok')));

      component.onSubmitEnd();

      const dto = memberServiceSpy.updateMember.mock.calls[0][0] as UpdateMemberDTO;
      expect(dto.NRN).toBe('90.01.15-001.23');
    });
  });

  // =============================================
  // 12. onSubmitEnd — same_address behavior
  // =============================================

  describe('onSubmitEnd — same_address', () => {
    beforeEach(async () => {
      await createTestBed(null);
      fixture = TestBed.createComponent(MemberCreationUpdate);
      component = fixture.componentInstance;
      component.ngOnInit();
      await fixture.whenStable();
    });

    it('should use home address as billing address when same_address is checked', () => {
      fillIndividualForms(component);
      // Toggle same address on (removes billing controls)
      component.addressForm.patchValue({ same_address: true });
      component.toggleSameAddress({} as CheckboxChangeEvent);

      memberServiceSpy.addMember.mockReturnValue(of(new ApiResponse('ok')));

      component.onSubmitEnd();

      const dto = memberServiceSpy.addMember.mock.calls[0][0] as CreateMemberDTO;
      expect(dto.home_address?.street).toBe('Rue Test');
      expect(dto.billing_address?.street).toBe('Rue Test');
      expect(dto.billing_address?.city).toBe('Brussels');
    });
  });

  describe('address picker', () => {
    // The beforeEach hooks in this spec live inside the nested describes, so a
    // block at this level would otherwise reuse whatever component the previous
    // test left behind — including a form whose billing controls it removed.
    beforeEach(async () => {
      await createTestBed(null);
      fixture = TestBed.createComponent(MemberCreationUpdate);
      component = fixture.componentInstance;
      component.ngOnInit();
      await fixture.whenStable();
    });

    it('fills the HOME controls from a picked suggestion', () => {
      pickAddress(component, 'onHomeAddressPicked', {
        street: 'Place de la Station',
        number: '20A',
        postcode: '5000',
        city: 'Namur',
      });

      const value = component.addressForm.getRawValue() as Record<string, unknown>;
      expect(value['home_address_street']).toBe('Place de la Station');
      expect(value['home_address_number']).toBe('20A');
      expect(value['home_address_postcode']).toBe('5000');
      expect(value['home_address_city']).toBe('Namur');
    });

    it('fills the BILLING controls independently', () => {
      pickAddress(component, 'onBillingAddressPicked', {
        street: 'Rue Neuve',
        number: '40',
        postcode: '1000',
        city: 'Bruxelles',
      });

      const value = component.addressForm.getRawValue() as Record<string, unknown>;
      expect(value['billing_address_street']).toBe('Rue Neuve');
      expect(value['home_address_street']).not.toBe('Rue Neuve');
    });

    it('keeps the home and billing coordinates apart', () => {
      // One store per block. A shared one would put the billing address on the
      // home address's roof.
      pickAddress(component, 'onHomeAddressPicked', {
        street: 'Rue A',
        number: '1',
        postcode: '1000',
        city: 'Bruxelles',
      });
      pickAddress(component, 'onBillingAddressPicked', {
        street: 'Rue B',
        number: '2',
        postcode: '1000',
        city: 'Bruxelles',
      });

      const c = component as unknown as {
        homePick: { geoFor: (f: unknown) => unknown };
        billingPick: { geoFor: (f: unknown) => unknown };
      };
      const home = {
        street: 'Rue A',
        number: '1',
        supplement: '',
        postcode: '1000',
        city: 'Bruxelles',
      };
      const billing = {
        street: 'Rue B',
        number: '2',
        supplement: '',
        postcode: '1000',
        city: 'Bruxelles',
      };
      expect(c.homePick.geoFor(home)).toMatchObject({ latitude: 50.846169 });
      expect(c.homePick.geoFor(billing)).toBeNull();
      expect(c.billingPick.geoFor(billing)).toMatchObject({ latitude: 50.846169 });
    });

    it('DROPS the coordinate once the address is edited afterwards', () => {
      pickAddress(component, 'onHomeAddressPicked', {
        street: 'Rue A',
        number: '1',
        postcode: '1000',
        city: 'Bruxelles',
      });

      const c = component as unknown as { homePick: { geoFor: (f: unknown) => unknown } };
      expect(
        c.homePick.geoFor({
          street: 'Rue A',
          number: '3',
          supplement: '',
          postcode: '1000',
          city: 'Bruxelles',
        }),
      ).toBeNull();
    });

    it('tolerates a pick while the billing controls are REMOVED', () => {
      // toggleSameAddress removes them outright; patchValue must not throw.
      component.addressForm.patchValue({ same_address: true });
      component.toggleSameAddress({} as CheckboxChangeEvent);

      expect(() =>
        pickAddress(component, 'onBillingAddressPicked', {
          street: 'Rue B',
          number: '2',
          postcode: '1000',
          city: 'Bruxelles',
        }),
      ).not.toThrow();
    });
  });
});
