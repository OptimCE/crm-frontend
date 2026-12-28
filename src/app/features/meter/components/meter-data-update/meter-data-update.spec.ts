import { NO_ERRORS_SCHEMA } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { Confirmation, ConfirmationService } from 'primeng/api';
import { ConfirmDialog } from 'primeng/confirmdialog';
import { DynamicDialogConfig, DynamicDialogRef } from 'primeng/dynamicdialog';
import { of, Subject, throwError } from 'rxjs';
import { vi } from 'vitest';

import { MeterDataUpdate } from './meter-data-update';
import { MemberService } from '../../../../shared/services/member.service';
import { MeterService } from '../../../../shared/services/meter.service';
import { ErrorMessageHandler } from '../../../../shared/services-ui/error.message.handler';
import {
  MeterMissingField,
  MetersDataDTO,
  MetersDTO,
  PatchMeterDataDTO,
} from '../../../../shared/dtos/meter.dtos';
import { belgianToday, ProcedureDateNotice } from '../../../../shared/utils/meter-timeline.utils';
import { fromLocalDateString, toLocalDateString } from '../../../../shared/utils/date.utils';
import { COMPLETION_SKIPPED } from '../meter-form';
import { MembersPartialDTO } from '../../../../shared/dtos/member.dtos';
import {
  MeterDataStatus,
  ClientType,
  InjectionStatus,
  MeterRate,
  ProductionChain,
} from '../../../../shared/types/meter.types';
import { MemberStatus, MemberType } from '../../../../shared/types/member.types';

// ── Helpers ────────────────────────────────────────────────────────

// eslint-disable-next-line @typescript-eslint/no-empty-function
const noop = () => {};

function buildMember(overrides: Partial<MembersPartialDTO> = {}): MembersPartialDTO {
  return {
    id: 1,
    name: 'John Doe',
    member_type: MemberType.INDIVIDUAL,
    status: MemberStatus.ACTIVE,
    ...overrides,
  };
}

function buildMeterData(overrides: Partial<MetersDataDTO> = {}): MetersDataDTO {
  return {
    id: 100,
    description: 'Test meter',
    sampling_power: 10,
    status: MeterDataStatus.ACTIVE,
    amperage: 25,
    rate: MeterRate.SIMPLE,
    client_type: ClientType.RESIDENTIAL,
    start_date: '2024-01-01',
    injection_status: InjectionStatus.NONE,
    production_chain: ProductionChain.PHOTOVOLTAIC,
    totalGenerating_capacity: 5,
    member: buildMember(),
    grd: 'RESA',
    ...overrides,
  };
}

function buildMembersResponse(members: MembersPartialDTO[] = [buildMember()]) {
  return { data: members, meta: { total: members.length, page: 1, limit: 10 } };
}

// ── Tests ──────────────────────────────────────────────────────────

describe('MeterDataUpdate', () => {
  let component: MeterDataUpdate;
  let fixture: ComponentFixture<MeterDataUpdate>;
  let memberServiceSpy: { getMembersList: ReturnType<typeof vi.fn> };
  let meterServiceSpy: {
    patchMeterData: ReturnType<typeof vi.fn>;
    updateFutureMeterData: ReturnType<typeof vi.fn>;
    completeMeterData: ReturnType<typeof vi.fn>;
  };
  let dialogRefSpy: { close: ReturnType<typeof vi.fn> };
  let errorHandlerSpy: { handleError: ReturnType<typeof vi.fn> };
  let confirmationSpy: { confirm: ReturnType<typeof vi.fn> };
  let membersSubject$: Subject<unknown>;

  const janeDoe = buildMember({ id: 2, name: 'Jane Doe' });

  async function configureTestBed(
    meterData: MetersDataDTO | undefined,
    statusDrivenByProcedure = false,
    dialog: {
      meter?: Partial<MetersDTO>;
      editFuture?: boolean;
      notices?: ProcedureDateNotice[];
      complete?: MeterMissingField[];
      pointAt?: MeterMissingField[];
    } = {},
  ) {
    membersSubject$ = new Subject();
    memberServiceSpy = {
      getMembersList: vi.fn().mockReturnValue(membersSubject$.asObservable()),
    };
    meterServiceSpy = {
      patchMeterData: vi.fn().mockReturnValue(of({ data: 'ok' })),
      updateFutureMeterData: vi.fn().mockReturnValue(of({ data: 'ok' })),
      completeMeterData: vi.fn().mockReturnValue(of({ data: 'ok' })),
    };
    dialogRefSpy = { close: vi.fn() };
    errorHandlerSpy = { handleError: vi.fn() };
    confirmationSpy = { confirm: vi.fn() };

    await TestBed.configureTestingModule({
      imports: [MeterDataUpdate, TranslateModule.forRoot()],
      providers: [
        { provide: MemberService, useValue: memberServiceSpy },
        { provide: MeterService, useValue: meterServiceSpy },
        {
          provide: DynamicDialogConfig,
          useValue: { data: { meterData, id: 'EAN123', statusDrivenByProcedure, ...dialog } },
        },
        { provide: DynamicDialogRef, useValue: dialogRefSpy },
        { provide: ErrorMessageHandler, useValue: errorHandlerSpy },
      ],
      schemas: [NO_ERRORS_SCHEMA],
    })
      // The real ConfirmDialog would subscribe to the spy's (absent) requireConfirmation$.
      .overrideComponent(MeterDataUpdate, {
        remove: { imports: [ConfirmDialog], providers: [ConfirmationService] },
        add: {
          providers: [{ provide: ConfirmationService, useValue: confirmationSpy }],
          schemas: [NO_ERRORS_SCHEMA],
        },
      })
      .compileComponents();

    fixture = TestBed.createComponent(MeterDataUpdate);
    component = fixture.componentInstance;
  }

  /** Call ngOnInit then emit the members response so the form exists first. */
  function initAndEmitMembers(members: MembersPartialDTO[] = [buildMember()]) {
    component.ngOnInit();
    membersSubject$.next(buildMembersResponse(members));
    membersSubject$.complete();
  }

  function lastConfirmation(): Confirmation {
    return confirmationSpy.confirm.mock.calls.at(-1)?.[0] as Confirmation;
  }

  // ── With meterData (default scenario) ────────────────────────────

  describe('with meterData provided', () => {
    beforeEach(async () => {
      await configureTestBed(buildMeterData());
    });

    it('should create the component', () => {
      initAndEmitMembers();
      expect(component).toBeTruthy();
    });

    it('should initialize the form with all required controls', () => {
      initAndEmitMembers();

      const controlNames = [
        'description',
        'samplingPower',
        'totalGeneratingCapacity',
        'amperage',
        'rate',
        'productionChain',
        'clientType',
        'member',
        'dateStart',
        'status',
        'injectionStatus',
        'grd',
      ];
      for (const name of controlNames) {
        expect(component.metersForm.get(name)).toBeTruthy();
      }
    });

    it('should patch form values from meterData when provided', () => {
      initAndEmitMembers();
      const meterData = buildMeterData();

      expect(component.metersForm.get('description')?.value).toBe(meterData.description);
      expect(component.metersForm.get('samplingPower')?.value).toBe(meterData.sampling_power);
      expect(component.metersForm.get('totalGeneratingCapacity')?.value).toBe(
        meterData.totalGenerating_capacity,
      );
      expect(component.metersForm.get('amperage')?.value).toBe(meterData.amperage);
      expect(component.metersForm.get('status')?.value).toBe(meterData.status);
    });

    it('should fetch members list on init and set membersList signal', () => {
      const members = [buildMember(), buildMember({ id: 2, name: 'Jane Doe' })];
      initAndEmitMembers(members);

      expect(component.membersList().length).toBe(2);
    });

    it('should patch member control when meterData has a member', () => {
      initAndEmitMembers();

      const memberValue = component.metersForm.get('member')?.value as MembersPartialDTO;
      expect(memberValue).toBeTruthy();
      expect(memberValue.id).toBe(1);
    });

    it('should log error when getMembersList returns no data', () => {
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(noop);
      component.ngOnInit();
      membersSubject$.next({ data: null });
      membersSubject$.complete();

      expect(consoleSpy).toHaveBeenCalled();
      consoleSpy.mockRestore();
    });

    it('should log error when getMembersList fails', () => {
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(noop);
      component.ngOnInit();
      membersSubject$.error(new Error('Network error'));

      expect(consoleSpy).toHaveBeenCalled();
      consoleSpy.mockRestore();
    });

    it('should mark form as valid when all required fields are filled', () => {
      initAndEmitMembers();

      component.metersForm.patchValue({
        dateStart: new Date('2024-01-01'),
      });

      expect(component.metersForm.valid).toBe(true);
    });

    it('should invalidate member control with invalidMember error for non-listed member', () => {
      initAndEmitMembers();

      const unlisted = buildMember({ id: 999, name: 'Unknown' });
      component.metersForm.get('member')?.setValue(unlisted);

      expect(component.metersForm.get('member')?.hasError('invalidMember')).toBe(true);
    });

    it('should accept a member that exists in membersList', () => {
      initAndEmitMembers();

      const listed = component.membersList()[0];
      component.metersForm.get('member')?.setValue(listed);

      expect(component.metersForm.get('member')?.hasError('invalidMember')).toBe(false);
    });

    it('should populate productionChainCategory with 8 entries', () => {
      initAndEmitMembers();

      const categories = component.productionChainCategory();
      expect(categories.length).toBe(8);
      for (const cat of categories) {
        expect(cat.id).toBeDefined();
      }
    });

    it('should populate rateCategory with 3 entries', () => {
      initAndEmitMembers();
      expect(component.rateCategory().length).toBe(3);
    });

    it('should populate clientCategory with 3 entries', () => {
      initAndEmitMembers();
      expect(component.clientCategory().length).toBe(3);
    });

    it('should populate injectionStatusCategory with 5 entries', () => {
      initAndEmitMembers();
      expect(component.injectionStatusCategory().length).toBe(5);
    });

    it('should have 4 status options', () => {
      expect(component.statusOptions().length).toBe(4);
    });

    it('should include ACTIVE, INACTIVE, WAITING_GRD, and WAITING_MANAGER statuses', () => {
      const values = component.statusOptions().map((o) => o.value);
      expect(values).toContain(MeterDataStatus.ACTIVE);
      expect(values).toContain(MeterDataStatus.INACTIVE);
      expect(values).toContain(MeterDataStatus.WAITING_GRD);
      expect(values).toContain(MeterDataStatus.WAITING_MANAGER);
    });

    it('should call patchMeterData and close dialog on success', () => {
      initAndEmitMembers();
      component.metersForm.patchValue({ dateStart: new Date(2024, 0, 1) });

      component.onSubmit();

      expect(meterServiceSpy.patchMeterData).toHaveBeenCalled();
      // Calendar date is sent as YYYY-MM-DD built from local Date components,
      // so it survives any timezone — guards the off-by-one bug.
      expect(meterServiceSpy.patchMeterData).toHaveBeenCalledWith(
        expect.objectContaining({ start_date: '2024-01-01' }),
      );
      expect(dialogRefSpy.close).toHaveBeenCalledWith(true);
    });

    it('should call errorHandler.handleError when patchMeterData returns falsy', () => {
      meterServiceSpy.patchMeterData.mockReturnValue(of(null));
      initAndEmitMembers();
      component.metersForm.patchValue({ dateStart: new Date('2024-01-01') });

      component.onSubmit();

      expect(errorHandlerSpy.handleError).toHaveBeenCalled();
    });

    it('should call errorHandler.handleError on patchMeterData error', () => {
      // HttpClient fails with an HttpErrorResponse; the backend's message is in its body.
      const message = 'The start date overlaps an existing period of this meter';
      meterServiceSpy.patchMeterData.mockReturnValue(
        throwError(
          () => new HttpErrorResponse({ status: 422, error: { data: message, error_code: 2017 } }),
        ),
      );
      initAndEmitMembers();
      component.metersForm.patchValue({ dateStart: new Date('2024-01-01') });

      component.onSubmit();

      expect(errorHandlerSpy.handleError).toHaveBeenCalledWith(message);
    });

    it('should load enough members for the whole community to be selectable', () => {
      initAndEmitMembers();

      expect(memberServiceSpy.getMembersList).toHaveBeenCalledWith({ page: 1, limit: 500 });
    });

    // ── Holder change confirmation ─────────────────────────────────

    it('should save without confirmation when the holder is unchanged', () => {
      initAndEmitMembers([buildMember(), janeDoe]);
      component.metersForm.patchValue({ dateStart: new Date(2024, 0, 1) });

      component.onSubmit();

      expect(confirmationSpy.confirm).not.toHaveBeenCalled();
      expect(meterServiceSpy.patchMeterData).toHaveBeenCalledWith(
        expect.objectContaining({ member_id: 1 }),
      );
    });

    it('should ask for confirmation before transferring the meter to another member', () => {
      const instantSpy = vi.spyOn(TestBed.inject(TranslateService), 'instant');
      initAndEmitMembers([buildMember(), janeDoe]);
      component.metersForm.patchValue({ member: janeDoe, dateStart: new Date(2024, 0, 1) });

      component.onSubmit();

      expect(meterServiceSpy.patchMeterData).not.toHaveBeenCalled();
      expect(confirmationSpy.confirm).toHaveBeenCalledTimes(1);
      const confirmation = lastConfirmation();
      expect(confirmation.header).toBe('METER.UPDATE_DATA.HOLDER_CHANGE.HEADER');
      expect(confirmation.message).toBe('METER.UPDATE_DATA.HOLDER_CHANGE.TRANSFER_MESSAGE');
      expect(instantSpy).toHaveBeenCalledWith('METER.UPDATE_DATA.HOLDER_CHANGE.TRANSFER_MESSAGE', {
        ean: 'EAN123',
        from: 'John Doe',
        to: 'Jane Doe',
        date: '01/01/2024',
      });
    });

    it('should save the new holder once the transfer is confirmed', () => {
      initAndEmitMembers([buildMember(), janeDoe]);
      component.metersForm.patchValue({ member: janeDoe, dateStart: new Date(2024, 0, 1) });
      component.onSubmit();

      (lastConfirmation().accept as () => void)();

      expect(meterServiceSpy.patchMeterData).toHaveBeenCalledWith(
        expect.objectContaining({ member_id: 2, start_date: '2024-01-01' }),
      );
      expect(dialogRefSpy.close).toHaveBeenCalledWith(true);
    });

    it('should neither save nor close when the transfer is not confirmed', () => {
      initAndEmitMembers([buildMember(), janeDoe]);
      component.metersForm.patchValue({ member: janeDoe, dateStart: new Date(2024, 0, 1) });

      component.onSubmit();

      expect(confirmationSpy.confirm).toHaveBeenCalledTimes(1);
      expect(meterServiceSpy.patchMeterData).not.toHaveBeenCalled();
      expect(dialogRefSpy.close).not.toHaveBeenCalled();
    });

    it('should ask for confirmation before removing the holder', () => {
      initAndEmitMembers();
      component.metersForm.patchValue({ member: null, dateStart: new Date(2024, 0, 1) });

      component.onSubmit();

      expect(meterServiceSpy.patchMeterData).not.toHaveBeenCalled();
      expect(lastConfirmation().message).toBe('METER.UPDATE_DATA.HOLDER_CHANGE.REMOVE_MESSAGE');

      (lastConfirmation().accept as () => void)();

      const payload = meterServiceSpy.patchMeterData.mock.calls[0][0] as { member_id?: number };
      expect(payload.member_id).toBeUndefined();
    });
  });

  // ── Stored GRD ───────────────────────────────────────────────────

  describe('with a stored GRD', () => {
    function lastPayload(): Record<string, unknown> {
      return meterServiceSpy.patchMeterData.mock.calls.at(-1)?.[0] as Record<string, unknown>;
    }

    it('offers the 14 GRDs, then Elia last under its own label', async () => {
      await configureTestBed(buildMeterData());

      const options = component.grdAvailable();
      expect(options).toHaveLength(15);
      expect(options[0].id).toBe('ores');
      // No translations are loaded, so the label reads as its key.
      expect(options.at(-1)).toEqual({
        id: 'elia',
        name: 'METER.INFORMATIONS.GRD_ELIA_OPTION',
        kind: 'grtl',
      });
    });

    it('selects the stored id', async () => {
      await configureTestBed(buildMeterData({ grd: 'fluvius-limburg' }));
      initAndEmitMembers();

      expect(component.metersForm.get('grd')?.value).toBe('fluvius-limburg');
    });

    it('selects the id of a legacy name, ignoring case', async () => {
      await configureTestBed(buildMeterData({ grd: 'resa' }));
      initAndEmitMembers();

      expect(component.metersForm.get('grd')?.value).toBe('resa');
    });

    it('selects Elia for a legacy ELIA, now that it is an option', async () => {
      await configureTestBed(buildMeterData({ grd: 'ELIA' }));
      initAndEmitMembers();

      expect(component.metersForm.get('grd')?.value).toBe('elia');
    });

    it('leaves a value that names no operator empty, without requiring a pick', async () => {
      // The operator is optional since the core-only meter: an empty one is reported on the
      // meter's page, it does not block a save (a future record without one stays editable).
      await configureTestBed(buildMeterData({ grd: 'Fluvius' }));
      initAndEmitMembers();

      const grdControl = component.metersForm.get('grd');
      expect(grdControl?.value).toBe('');
      expect(grdControl?.hasError('required')).toBe(false);
      // The start date is the only empty field the core requires here.
      component.metersForm.patchValue({ dateStart: new Date(2099, 0, 1) });
      expect(component.metersForm.valid).toBe(true);
    });

    it('leaves the GRD out of the PATCH when the select is untouched', async () => {
      // The backend then keeps the stored operator WITH its provenance: a prefilled
      // `auto` and its data version survive an edit of another field.
      await configureTestBed(
        buildMeterData({ grd: 'resa', grd_source: 'auto', grd_data_version: '2026.10.0' }),
      );
      initAndEmitMembers();
      component.metersForm.patchValue({ dateStart: new Date(2024, 0, 1), amperage: 32 });

      component.onSubmit();

      expect(meterServiceSpy.patchMeterData).toHaveBeenCalledTimes(1);
      expect(lastPayload()).toMatchObject({ amperage: 32 });
      expect(lastPayload()).not.toHaveProperty('grd');
      expect(lastPayload()).not.toHaveProperty('grd_source');
      expect(lastPayload()).not.toHaveProperty('grd_data_version');
    });

    it('sends a changed GRD as a manual choice, without a data version', async () => {
      await configureTestBed(buildMeterData({ grd: 'resa', grd_source: 'auto' }));
      initAndEmitMembers();
      component.metersForm.patchValue({ dateStart: new Date(2024, 0, 1), grd: 'aieg' });

      component.onSubmit();

      expect(lastPayload()).toMatchObject({ grd: 'aieg', grd_source: 'manual' });
      expect(lastPayload()).not.toHaveProperty('grd_data_version');
    });

    it('sends a GRD picked over a legacy value that named no operator', async () => {
      await configureTestBed(buildMeterData({ grd: 'Fluvius' }));
      initAndEmitMembers();
      component.metersForm.patchValue({
        dateStart: new Date(2024, 0, 1),
        grd: 'fluvius-west',
      });

      component.onSubmit();

      expect(lastPayload()).toMatchObject({ grd: 'fluvius-west', grd_source: 'manual' });
    });

    it('sends nothing when a GRD is changed and then put back', async () => {
      await configureTestBed(buildMeterData({ grd: 'ores' }));
      initAndEmitMembers();
      component.metersForm.patchValue({ dateStart: new Date(2024, 0, 1), grd: 'resa' });
      component.metersForm.patchValue({ grd: 'ores' });

      component.onSubmit();

      expect(lastPayload()).not.toHaveProperty('grd');
    });
  });

  // ── Holder outside the loaded page of members ────────────────────

  describe('with a holder outside the loaded page of members', () => {
    const farHolder = buildMember({ id: 42, name: 'Far Holder' });

    beforeEach(async () => {
      await configureTestBed(buildMeterData({ member: farHolder }));
    });

    it('should keep the current holder selectable and pre-filled', () => {
      initAndEmitMembers([buildMember(), janeDoe]);

      expect(component.membersList().map((m) => m.id)).toEqual([42, 1, 2]);
      const memberControl = component.metersForm.get('member');
      expect((memberControl?.value as MembersPartialDTO).id).toBe(42);
      expect(memberControl?.valid).toBe(true);
    });

    it('should save without confirmation when the holder is left untouched', () => {
      initAndEmitMembers([buildMember(), janeDoe]);
      component.metersForm.patchValue({ dateStart: new Date(2024, 0, 1) });

      component.onSubmit();

      expect(confirmationSpy.confirm).not.toHaveBeenCalled();
      expect(meterServiceSpy.patchMeterData).toHaveBeenCalledWith(
        expect.objectContaining({ member_id: 42 }),
      );
    });
  });

  // ── Members list served from cache ───────────────────────────────

  // Within the cache TTL, getMembersList emits synchronously, i.e. during ngOnInit itself
  // (every opening of the dialog after the first one).
  describe('when the members list is served from cache (synchronous emission)', () => {
    function initWithCachedMembers(members: MembersPartialDTO[]) {
      memberServiceSpy.getMembersList.mockReturnValue(of(buildMembersResponse(members)));
      component.ngOnInit();
    }

    it('should pre-fill the current holder', async () => {
      await configureTestBed(buildMeterData());
      initWithCachedMembers([buildMember(), janeDoe]);

      const memberControl = component.metersForm.get('member');
      expect((memberControl?.value as MembersPartialDTO).id).toBe(1);
      expect(memberControl?.valid).toBe(true);
    });

    it('should save the untouched holder without asking to remove it', async () => {
      await configureTestBed(buildMeterData());
      initWithCachedMembers([buildMember(), janeDoe]);
      component.metersForm.patchValue({ dateStart: new Date(2024, 0, 1) });

      component.onSubmit();

      expect(confirmationSpy.confirm).not.toHaveBeenCalled();
      expect(meterServiceSpy.patchMeterData).toHaveBeenCalledWith(
        expect.objectContaining({ member_id: 1 }),
      );
    });

    it('should pre-fill a holder outside the loaded page of members', async () => {
      await configureTestBed(buildMeterData({ member: buildMember({ id: 42, name: 'Far' }) }));
      initWithCachedMembers([buildMember(), janeDoe]);

      expect((component.metersForm.get('member')?.value as MembersPartialDTO).id).toBe(42);
    });
  });

  // ── Without meterData ────────────────────────────────────────────

  describe('without meterData', () => {
    beforeEach(async () => {
      await configureTestBed(undefined);
    });

    /** Fill every required control so the form is valid; the holder is left to the test. */
    function fillRequiredFields() {
      component.metersForm.patchValue({
        samplingPower: 10,
        totalGeneratingCapacity: 5,
        amperage: 25,
        rate: component.rateCategory()[0],
        productionChain: component.productionChainCategory()[0],
        clientType: component.clientCategory()[0],
        status: MeterDataStatus.ACTIVE,
        injectionStatus: component.injectionStatusCategory()[0],
        grd: component.grdAvailable()[0].id,
        dateStart: new Date(2024, 0, 1),
      });
    }

    it('should leave form with default values when no meterData is provided', () => {
      initAndEmitMembers();

      expect(component.metersForm.get('description')?.value).toBe('');
      expect(component.metersForm.get('samplingPower')?.value).toBe('');
      expect(component.metersForm.get('amperage')?.value).toBe('');
    });

    it('should mark form as invalid when required fields are empty', () => {
      initAndEmitMembers();
      expect(component.metersForm.valid).toBe(false);
    });

    it('should not call meterService when form is invalid', () => {
      initAndEmitMembers();

      component.onSubmit();

      expect(meterServiceSpy.patchMeterData).not.toHaveBeenCalled();
    });

    it('should save without confirmation when no holder is set', () => {
      initAndEmitMembers();
      fillRequiredFields();

      component.onSubmit();

      expect(confirmationSpy.confirm).not.toHaveBeenCalled();
      expect(meterServiceSpy.patchMeterData).toHaveBeenCalled();
    });

    it('should ask for confirmation before assigning a first holder', () => {
      const instantSpy = vi.spyOn(TestBed.inject(TranslateService), 'instant');
      initAndEmitMembers([buildMember(), janeDoe]);
      fillRequiredFields();
      component.metersForm.patchValue({ member: janeDoe });

      component.onSubmit();

      expect(meterServiceSpy.patchMeterData).not.toHaveBeenCalled();
      expect(lastConfirmation().message).toBe('METER.UPDATE_DATA.HOLDER_CHANGE.ASSIGN_MESSAGE');
      expect(instantSpy).toHaveBeenCalledWith('METER.UPDATE_DATA.HOLDER_CHANGE.ASSIGN_MESSAGE', {
        ean: 'EAN123',
        from: '',
        to: 'Jane Doe',
        date: '01/01/2024',
      });

      (lastConfirmation().accept as () => void)();

      expect(meterServiceSpy.patchMeterData).toHaveBeenCalledWith(
        expect.objectContaining({ member_id: 2 }),
      );
    });
  });

  // ── "Aucun" (no production) ──────────────────────────────────────

  // The backend has no NONE member: "Aucun" is a null column. A PATCH must send it as null, because
  // the backend carries an omitted field over from the previous record (5 / 8 answered 422).
  describe('production fields set to "Aucun"', () => {
    function productionChainId(): ProductionChain | undefined {
      return (component.metersForm.get('productionChain')?.value as { id: ProductionChain })?.id;
    }

    function injectionStatusId(): InjectionStatus | undefined {
      return (component.metersForm.get('injectionStatus')?.value as { id: InjectionStatus })?.id;
    }

    function chainOption(id: ProductionChain) {
      return component.productionChainCategory().find((p) => p.id === id);
    }

    function sentPayload(): Record<string, unknown> {
      return meterServiceSpy.patchMeterData.mock.calls.at(-1)?.[0] as Record<string, unknown>;
    }

    describe('on a meter saved without production (null fields)', () => {
      beforeEach(async () => {
        await configureTestBed(buildMeterData({ injection_status: null, production_chain: null }));
        initAndEmitMembers();
      });

      it('should prefill both selects with the "Aucun" option', () => {
        expect(productionChainId()).toBe(ProductionChain.NONE);
        expect(injectionStatusId()).toBe(InjectionStatus.NONE);
      });

      it('should lock the injection status, as choosing "Aucun" does', () => {
        expect(component.metersForm.get('injectionStatus')?.disabled).toBe(true);
        component.metersForm.patchValue({ dateStart: new Date(2024, 0, 1) });
        expect(component.metersForm.valid).toBe(true);
      });

      it('should save it again as null, not as the frontend-only 5 / 8', () => {
        component.metersForm.patchValue({ dateStart: new Date(2024, 0, 1) });

        component.onSubmit();

        expect(sentPayload()).toEqual(
          expect.objectContaining({ injection_status: null, production_chain: null }),
        );
      });

      it('should unlock the injection status when a production chain is picked', () => {
        component.metersForm.get('productionChain')?.setValue(chainOption(ProductionChain.WIND));
        component.onChangeProductionChain();

        expect(component.metersForm.get('injectionStatus')?.enabled).toBe(true);
      });
    });

    describe('on a producing meter', () => {
      beforeEach(async () => {
        await configureTestBed(
          buildMeterData({
            injection_status: InjectionStatus.AUTOPROD_OWNER,
            production_chain: ProductionChain.PHOTOVOLTAIC,
          }),
        );
      });

      it('should send its values as they are when they are kept', () => {
        initAndEmitMembers();
        component.metersForm.patchValue({ dateStart: new Date(2024, 0, 1) });

        component.onSubmit();

        expect(component.metersForm.get('injectionStatus')?.enabled).toBe(true);
        expect(sentPayload()).toEqual(
          expect.objectContaining({
            injection_status: InjectionStatus.AUTOPROD_OWNER,
            production_chain: ProductionChain.PHOTOVOLTAIC,
          }),
        );
      });

      it('should set and lock the injection status when the chain is switched to "Aucun"', () => {
        initAndEmitMembers();

        component.metersForm.get('productionChain')?.setValue(chainOption(ProductionChain.NONE));
        component.onChangeProductionChain();

        expect(injectionStatusId()).toBe(InjectionStatus.NONE);
        expect(component.metersForm.get('injectionStatus')?.disabled).toBe(true);
      });

      it('should clear both fields with an explicit null once switched to "Aucun"', () => {
        initAndEmitMembers();
        component.metersForm.get('productionChain')?.setValue(chainOption(ProductionChain.NONE));
        component.onChangeProductionChain();
        component.metersForm.patchValue({ dateStart: new Date(2024, 0, 1) });

        component.onSubmit();

        // Present and null: an absent key would keep the photovoltaic values server-side.
        expect(sentPayload()).toHaveProperty('injection_status', null);
        expect(sentPayload()).toHaveProperty('production_chain', null);
      });

      it('should leave the injection status alone when another chain is picked', () => {
        initAndEmitMembers();

        component.metersForm.get('productionChain')?.setValue(chainOption(ProductionChain.WIND));
        component.onChangeProductionChain();

        expect(injectionStatusId()).toBe(InjectionStatus.AUTOPROD_OWNER);
        expect(component.metersForm.get('injectionStatus')?.enabled).toBe(true);
      });

      it('should apply the coupling when "Aucun" is picked in the rendered select', () => {
        // Rendering runs ngOnInit, so the members arrive afterwards.
        fixture.detectChanges();
        membersSubject$.next(buildMembersResponse());
        component.metersForm.get('productionChain')?.setValue(chainOption(ProductionChain.NONE));

        fixture.debugElement
          .query(By.css('[data-testid="meter-data-update__select--production-chain"]'))
          .triggerEventHandler('onChange', { value: chainOption(ProductionChain.NONE) });

        expect(injectionStatusId()).toBe(InjectionStatus.NONE);
        expect(component.metersForm.get('injectionStatus')?.disabled).toBe(true);
      });
    });

    describe('on a legacy record with an injection status but no chain', () => {
      beforeEach(async () => {
        await configureTestBed(
          buildMeterData({
            injection_status: InjectionStatus.INJECTION_OWNER,
            production_chain: null,
          }),
        );
        initAndEmitMembers();
      });

      it('should show the chain as "Aucun" but keep the injection status editable', () => {
        expect(productionChainId()).toBe(ProductionChain.NONE);
        expect(injectionStatusId()).toBe(InjectionStatus.INJECTION_OWNER);
        expect(component.metersForm.get('injectionStatus')?.enabled).toBe(true);
      });

      it('should not rewrite the injection status on an unrelated save', () => {
        component.metersForm.patchValue({
          description: 'New text',
          dateStart: new Date(2024, 0, 1),
        });

        component.onSubmit();

        expect(sentPayload()).toEqual(
          expect.objectContaining({
            injection_status: InjectionStatus.INJECTION_OWNER,
            production_chain: null,
          }),
        );
      });
    });
  });

  // ── Translated select labels ─────────────────────────────────────

  // PrimeNG copies an option's label into the select's aria-label, so a key
  // there is what a screen reader announces.
  describe('while the procedure of the meter drives its status (one status per meter)', () => {
    beforeEach(async () => {
      await configureTestBed(buildMeterData({ status: MeterDataStatus.WAITING_GRD }), true);
    });

    it('locks the status on its current value and says why', () => {
      initAndEmitMembers();
      fixture.detectChanges();

      expect(component.metersForm.get('status')?.disabled).toBe(true);
      expect(
        fixture.debugElement.query(
          By.css('[data-testid="meter-data-update__hint--status-follows"]'),
        ),
      ).not.toBeNull();
    });

    it('still sends the current status, unchanged, with any other edit', () => {
      initAndEmitMembers();
      fixture.detectChanges();

      const raw = component.metersForm.getRawValue() as { status: MeterDataStatus };
      expect(raw.status).toBe(MeterDataStatus.WAITING_GRD);
    });
  });

  describe('status select labels', () => {
    let translate: TranslateService;

    function statusAriaLabel(): string | null {
      return (
        (fixture.nativeElement as HTMLElement)
          .querySelector('[data-testid="meter-data-update__select--status"] [role="combobox"]')
          ?.getAttribute('aria-label') ?? null
      );
    }

    beforeEach(async () => {
      await configureTestBed(buildMeterData({ status: MeterDataStatus.WAITING_GRD }));
      translate = TestBed.inject(TranslateService);
      translate.setTranslation('fr', {
        METER: {
          STATUS: {
            ACTIVE_LABEL: 'Actif',
            INACTIVE_LABEL: 'Inactif',
            WAITING_GRD_LABEL: 'En attente du GRD',
            WAITING_MANAGER_LABEL: 'En attente du gestionnaire',
          },
        },
      });
      translate.setTranslation('en', {
        METER: {
          STATUS: {
            ACTIVE_LABEL: 'Active',
            INACTIVE_LABEL: 'Inactive',
            WAITING_GRD_LABEL: 'Waiting for the DSO',
            WAITING_MANAGER_LABEL: 'Waiting for the manager',
          },
        },
      });
      translate.use('fr');
      initAndEmitMembers();
      fixture.detectChanges();
      await fixture.whenStable();
    });

    it('should label the options with their translation, keeping the values', () => {
      expect(component.statusOptions()).toEqual([
        { value: MeterDataStatus.ACTIVE, label: 'Actif' },
        { value: MeterDataStatus.INACTIVE, label: 'Inactif' },
        { value: MeterDataStatus.WAITING_GRD, label: 'En attente du GRD' },
        { value: MeterDataStatus.WAITING_MANAGER, label: 'En attente du gestionnaire' },
      ]);
    });

    it('should give the current status a translated aria-label that follows the language', async () => {
      expect(statusAriaLabel()).toBe('En attente du GRD');

      translate.use('en');
      await fixture.whenStable();
      expect(statusAriaLabel()).toBe('Waiting for the DSO');
    });
  });

  // ── Records still to come ─────────────────────────────────────────

  /** `YYYY-MM-DD`, some days from the Belgian today. */
  function inDays(days: number): string {
    const day = new Date(`${belgianToday()}T00:00:00`);
    day.setDate(day.getDate() + days);
    return toLocalDateString(day);
  }
  const byTestId = (id: string): HTMLElement | null =>
    (fixture.nativeElement as HTMLElement).querySelector(`[data-testid="${id}"]`);

  describe('adding a record', () => {
    const current = buildMeterData({ start_date: '2024-01-01' });

    it("cannot start before the meter's last record, which it may correct in place", async () => {
      await configureTestBed(current, false, { meter: { meter_data: current } });
      initAndEmitMembers();
      fixture.detectChanges();

      expect(component.startRange).toEqual({ min: fromLocalDateString('2024-01-01'), max: null });
      expect(component.planned).toBeNull();
      expect(byTestId('meter-data-update__message--planned')).toBeNull();
      expect(component.metersForm.get('dateStart')?.value).toBe('');
    });

    it('says when one is planned, and can only start after it', async () => {
      const planned = buildMeterData({ id: 101, start_date: inDays(30) });
      await configureTestBed(planned, false, {
        meter: { meter_data: current, futur_meter_data: [planned] },
      });
      const translate = vi.spyOn(TestBed.inject(TranslateService), 'instant');
      initAndEmitMembers();
      fixture.detectChanges();

      expect(component.startRange.min).toEqual(fromLocalDateString(inDays(31)));
      expect(component.planned).toEqual({ count: 1, date: fromLocalDateString(inDays(30)) });
      const message = byTestId('meter-data-update__message--planned');
      expect(message?.textContent).toContain('METER.UPDATE_DATA.PLANNED_RECORD');
      translate.mockRestore();
    });

    it('names the last one when several are planned', async () => {
      const planned = [
        buildMeterData({ id: 102, start_date: inDays(60) }),
        buildMeterData({ id: 101, start_date: inDays(30), end_date: inDays(59) }),
      ];
      await configureTestBed(planned[0], false, {
        meter: { meter_data: current, futur_meter_data: planned },
      });
      expect(component.planned).toEqual({ count: 2, date: fromLocalDateString(inDays(60)) });
      expect(component.startRange.min).toEqual(fromLocalDateString(inDays(61)));
    });

    it("shows the server's message when the date is refused all the same", async () => {
      await configureTestBed(current, false, { meter: { meter_data: current } });
      initAndEmitMembers();
      const message = 'A configuration of this meter already starts on March 1, 2027.';
      meterServiceSpy.patchMeterData.mockReturnValue(
        throwError(
          () => new HttpErrorResponse({ status: 400, error: { data: message, error_code: 60006 } }),
        ),
      );
      component.metersForm.patchValue({ dateStart: fromLocalDateString('2025-01-01') });
      component.onSubmit();
      expect(errorHandlerSpy.handleError).toHaveBeenCalledWith(message);
    });
  });

  describe('editing a record still to come', () => {
    const current = buildMeterData({ start_date: '2024-01-01', end_date: inDays(29) });
    const record = buildMeterData({
      id: 101,
      start_date: inDays(30),
      end_date: inDays(59),
      // What the API answers for an empty power and a legacy operator.
      sampling_power: 0,
      grd: 'RESA',
      injection_status: null,
      production_chain: null,
    });
    const next = buildMeterData({ id: 102, start_date: inDays(60) });

    async function openEdition(
      drivenByProcedure = false,
      notices?: ProcedureDateNotice[],
    ): Promise<void> {
      await configureTestBed(record, drivenByProcedure, {
        meter: { meter_data: current, futur_meter_data: [record, next] },
        editFuture: true,
        notices,
      });
      // Not initAndEmitMembers: rendering runs ngOnInit, and a second one would drop the holder.
      fixture.detectChanges();
      membersSubject$.next(buildMembersResponse([buildMember(), janeDoe]));
      fixture.detectChanges();
    }

    it('opens on the record, its date included, between its neighbours', async () => {
      await openEdition();
      expect(component.metersForm.get('dateStart')?.value).toEqual(fromLocalDateString(inDays(30)));
      expect(component.startRange).toEqual({
        min: fromLocalDateString('2024-01-02'),
        max: fromLocalDateString(inDays(59)),
      });
      expect(component.planned).toBeNull();
      expect(byTestId('meter-data-update__hint--start-range')?.textContent).toContain(
        'METER.UPDATE_DATA.START_DATE_BETWEEN',
      );
    });

    it('warns that a step already sent gets a corrective draft, without blocking the save', async () => {
      await openEdition(false, [
        { key: 'METER.UPDATE_DATA.NOTIFIED_ENTRY_DATED', date: '2027-01-15' },
      ]);
      expect(byTestId('meter-data-update__message--notice')?.textContent).toContain(
        'METER.UPDATE_DATA.NOTIFIED_ENTRY_DATED',
      );
      component.metersForm.patchValue({ dateStart: fromLocalDateString(inDays(45)) });
      component.onSubmit();
      expect(meterServiceSpy.updateFutureMeterData).toHaveBeenCalled();
    });

    it('warns of nothing otherwise', async () => {
      await openEdition();
      expect(byTestId('meter-data-update__message--notice')).toBeNull();
    });

    it('sends only the new date when only the date changed', async () => {
      await openEdition();
      component.metersForm.patchValue({ dateStart: fromLocalDateString(inDays(45)) });
      component.onSubmit();
      expect(meterServiceSpy.updateFutureMeterData).toHaveBeenCalledWith('EAN123', {
        id_meter_data: 101,
        start_date: inDays(45),
      });
      expect(meterServiceSpy.patchMeterData).not.toHaveBeenCalled();
      expect(dialogRefSpy.close).toHaveBeenCalledWith(true);
    });

    it('sends every field that changed, and no other', async () => {
      await openEdition();
      component.metersForm.patchValue({
        description: 'New',
        samplingPower: 12,
        rate: component.rateCategory().find((r) => r.id === MeterRate.BI_HOURLY),
        status: MeterDataStatus.WAITING_GRD,
        grd: 'ores',
      });
      component.onSubmit();
      expect(meterServiceSpy.updateFutureMeterData).toHaveBeenCalledWith('EAN123', {
        id_meter_data: 101,
        description: 'New',
        sampling_power: 12,
        rate: MeterRate.BI_HOURLY,
        status: MeterDataStatus.WAITING_GRD,
        grd: 'ores',
        grd_source: 'manual',
      });
    });

    it('closes without a request when nothing changed', async () => {
      await openEdition();
      component.onSubmit();
      expect(meterServiceSpy.updateFutureMeterData).not.toHaveBeenCalled();
      expect(dialogRefSpy.close).toHaveBeenCalledWith();
    });

    it('confirms a change of holder, and clears it with null', async () => {
      await openEdition();
      component.metersForm.patchValue({ member: null });
      component.onSubmit();
      expect(meterServiceSpy.updateFutureMeterData).not.toHaveBeenCalled();
      lastConfirmation().accept?.();
      expect(meterServiceSpy.updateFutureMeterData).toHaveBeenCalledWith('EAN123', {
        id_meter_data: 101,
        member_id: null,
      });
    });

    it('never sends a status its procedure drives', async () => {
      await openEdition(true);
      component.metersForm.patchValue({ description: 'New' });
      component.onSubmit();
      expect(meterServiceSpy.updateFutureMeterData).toHaveBeenCalledWith('EAN123', {
        id_meter_data: 101,
        description: 'New',
      });
    });

    it("shows the server's message and stays open when the edition is refused", async () => {
      await openEdition();
      const message = 'The start date must be before April 1, 2027, when the next record starts';
      meterServiceSpy.updateFutureMeterData.mockReturnValue(
        throwError(
          () => new HttpErrorResponse({ status: 400, error: { data: message, error_code: 60019 } }),
        ),
      );
      component.metersForm.patchValue({ dateStart: fromLocalDateString(inDays(45)) });
      component.onSubmit();
      expect(errorHandlerSpy.handleError).toHaveBeenCalledWith(message);
      expect(dialogRefSpy.close).not.toHaveBeenCalled();
    });
  });

  // ── Card radios ──────────────────────────────────────────────────

  // Rate and client type both bind to controls of the one metersForm, and
  // PrimeNG treats radios with the same form root AND the same `name` as one
  // group. Without a name per field, changing the rate emptied the client
  // type's dot while its card stayed highlighted.
  describe('card radios', () => {
    // Choose a card the way a user does: its label clicks the radio.
    async function chooseCard(inputId: string): Promise<void> {
      const label = (fixture.nativeElement as HTMLElement).querySelector<HTMLLabelElement>(
        `label[for="${inputId}"]`,
      );
      if (!label) {
        throw new Error(`label[for="${inputId}"] is not rendered`);
      }
      label.click();
      fixture.detectChanges();
      await fixture.whenStable();
    }

    // The dot is drawn from the radio's own state (a class on its host).
    function radio(inputId: string): { input: boolean; dot: boolean } {
      const input = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>(
        `input#${inputId}`,
      );
      if (!input) {
        throw new Error(`input#${inputId} is not rendered`);
      }
      return {
        input: input.checked,
        dot: !!input.closest('p-radiobutton')?.classList.contains('p-radiobutton-checked'),
      };
    }

    const CHECKED = { input: true, dot: true };

    beforeEach(async () => {
      await configureTestBed(
        buildMeterData({ rate: MeterRate.SIMPLE, client_type: ClientType.RESIDENTIAL }),
      );
      initAndEmitMembers();
      fixture.detectChanges();
      await fixture.whenStable();
    });

    it("keeps the client type's dot when the rate is changed", async () => {
      const client = `client_${ClientType.RESIDENTIAL}`;
      // The meter's own values, as the dialog opens.
      expect(radio(`rate_${MeterRate.SIMPLE}`)).toEqual(CHECKED);
      expect(radio(client)).toEqual(CHECKED);

      await chooseCard(`rate_${MeterRate.BI_HOURLY}`);

      expect(component.metersForm.get('rate')?.value).toMatchObject({ id: MeterRate.BI_HOURLY });
      expect(radio(`rate_${MeterRate.BI_HOURLY}`)).toEqual(CHECKED);
      expect(radio(client)).toEqual(CHECKED);
    });
  });

  // ── Optional fields (core-only meter) ──
  describe('a record of a meter recorded with its core only', () => {
    const bare = (): MetersDataDTO =>
      buildMeterData({
        description: null,
        sampling_power: null,
        amperage: null,
        totalGenerating_capacity: null,
        grd: null,
        injection_status: null,
        production_chain: null,
        member: undefined,
      });

    it('saves a dated update with nothing but the core, sending no 0 for an empty power', async () => {
      await configureTestBed(bare());
      initAndEmitMembers();
      component.metersForm.patchValue({ dateStart: new Date(2099, 0, 1) });
      expect(component.metersForm.valid).toBe(true);

      component.onSubmit();

      const sent = meterServiceSpy.patchMeterData.mock.calls[0][0] as PatchMeterDataDTO;
      expect(sent.sampling_power).toBeUndefined();
      expect(sent.amperage).toBeUndefined();
      expect(sent.total_generating_capacity).toBeUndefined();
      expect(sent).not.toHaveProperty('grd');
    });

    it('reads an empty record as unchanged when it is edited in place', async () => {
      const record = { ...bare(), start_date: '2099-03-01' };
      await configureTestBed(record, false, {
        editFuture: true,
        meter: { futur_meter_data: [record] },
      });
      initAndEmitMembers();

      component.onSubmit();

      // null from the API, '' or null in the inputs: nothing changed, nothing sent.
      expect(meterServiceSpy.updateFutureMeterData).not.toHaveBeenCalled();
      expect(dialogRefSpy.close).toHaveBeenCalled();
    });
  });

  describe('completing the record in force', () => {
    async function openCompletion(missing: MeterMissingField[]): Promise<void> {
      await configureTestBed(
        buildMeterData({
          grd: null,
          injection_status: InjectionStatus.AUTOPROD_OWNER,
          production_chain: null,
          totalGenerating_capacity: null,
        }),
        false,
        { complete: missing },
      );
      initAndEmitMembers();
    }

    it('locks every field but the missing ones, and opens a missing chain empty, not on "Aucun"', async () => {
      await openCompletion(['grd', 'production_chain', 'total_generating_capacity']);

      const enabled = Object.entries(component.metersForm.controls)
        .filter(([, control]) => control.enabled)
        .map(([name]) => name)
        .sort();
      expect(enabled).toEqual(['grd', 'productionChain', 'totalGeneratingCapacity']);
      expect(component.metersForm.get('productionChain')?.value).toBe('');
    });

    it('fills in place only what was missing, with no new period', async () => {
      await openCompletion(['grd', 'production_chain', 'total_generating_capacity']);
      const wind = component.productionChainCategory().find((c) => c.id === ProductionChain.WIND);
      component.metersForm.patchValue({
        grd: 'ores',
        productionChain: wind,
        totalGeneratingCapacity: 9,
      });

      component.onSubmit();

      expect(meterServiceSpy.patchMeterData).not.toHaveBeenCalled();
      expect(meterServiceSpy.completeMeterData).toHaveBeenCalledWith({
        EAN: 'EAN123',
        grd: 'ores',
        grd_source: 'manual',
        production_chain: ProductionChain.WIND,
        total_generating_capacity: 9,
      });
      expect(dialogRefSpy.close).toHaveBeenCalledWith(true);
    });

    it('skips to the next form when nothing was filled', async () => {
      await openCompletion(['grd']);
      expect(component['completionFilled']()).toBe(false);

      component.onSubmit();

      expect(meterServiceSpy.completeMeterData).not.toHaveBeenCalled();
      expect(dialogRefSpy.close).toHaveBeenCalledWith(COMPLETION_SKIPPED);
    });

    it("shows the record's own date, locked", async () => {
      await openCompletion(['grd']);

      expect(component.metersForm.get('dateStart')?.disabled).toBe(true);
      expect(toLocalDateString(component.metersForm.get('dateStart')?.value as Date)).toBe(
        '2024-01-01',
      );
    });

    it('points at a stored power of 0, which is an empty one', async () => {
      await configureTestBed(
        buildMeterData({ production_chain: ProductionChain.WIND, totalGenerating_capacity: 0 }),
        false,
        { complete: ['total_generating_capacity'] },
      );
      initAndEmitMembers();
      fixture.detectChanges();

      expect(component.metersForm.get('totalGeneratingCapacity')?.value).toBe('');
      const capacity = (fixture.nativeElement as HTMLElement).querySelector(
        '[data-testid="meter-data-update__input--total-generating-capacity"]',
      );
      expect(capacity?.classList.contains('missing-field')).toBe(true);
    });

    it('points at the missing fields until they are filled', async () => {
      await openCompletion(['grd']);
      fixture.detectChanges();
      const marked = (): number =>
        (fixture.nativeElement as HTMLElement).querySelectorAll('.missing-field').length;

      expect(marked()).toBe(1);

      component.metersForm.patchValue({ grd: 'ores' });
      fixture.detectChanges();
      expect(marked()).toBe(0);
    });
  });

  it('points at the holder in an ordinary update, which stays a dated change', async () => {
    await configureTestBed(buildMeterData({ member: undefined }), false, { pointAt: ['holder'] });
    initAndEmitMembers();
    fixture.detectChanges();

    const member = (fixture.nativeElement as HTMLElement).querySelector(
      '[data-testid="meter-data-update__select--member"]',
    );
    expect(member?.classList.contains('missing-field')).toBe(true);
    component.metersForm.patchValue({ member: buildMember(), dateStart: new Date(2099, 0, 1) });
    expect(component.metersForm.valid).toBe(true);
    component.onSubmit();
    // A first holder is confirmed, then saved as a new period: never through the completion.
    lastConfirmation().accept?.();
    expect(meterServiceSpy.completeMeterData).not.toHaveBeenCalled();
    expect(meterServiceSpy.patchMeterData).toHaveBeenCalledWith(
      expect.objectContaining({ member_id: 1, start_date: '2099-01-01' }),
    );
  });

  describe('a dated update, absent and emptied', () => {
    it('sends null for a box emptied over a stored value, and leaves untouched ones as they are', async () => {
      await configureTestBed(buildMeterData());
      initAndEmitMembers();
      const none = component.productionChainCategory().find((c) => c.id === ProductionChain.NONE);
      component.metersForm.patchValue({
        dateStart: new Date(2099, 0, 1),
        productionChain: none,
        totalGeneratingCapacity: null,
      });
      component.onChangeProductionChain();

      component.onSubmit();

      const sent = meterServiceSpy.patchMeterData.mock.calls[0][0] as PatchMeterDataDTO;
      // A consumer now: nothing of the producer is carried over.
      expect(sent.production_chain).toBeNull();
      expect(sent.injection_status).toBeNull();
      expect(sent.total_generating_capacity).toBeNull();
      expect(sent.sampling_power).toBe(10);
    });

    it('reminds what the new record will still lack, without blocking the save', async () => {
      await configureTestBed(buildMeterData({ grd: null, member: undefined }));
      initAndEmitMembers();
      fixture.detectChanges();
      component.metersForm.patchValue({ dateStart: new Date(2099, 0, 1) });
      fixture.detectChanges();

      expect(component['emptyExpectedLabels']()).toEqual(
        expect.arrayContaining(['METER.FIELDS.GRD', 'METER.FIELDS.HOLDER']),
      );
      expect(
        (fixture.nativeElement as HTMLElement).querySelector(
          '[data-testid="meter-data-update__message--empty-fields"]',
        ),
      ).not.toBeNull();
      const invalid = Object.entries(component.metersForm.controls)
        .filter(([, control]) => control.invalid)
        .map(([name]) => name);
      expect(invalid).toEqual([]);
    });
  });
});
