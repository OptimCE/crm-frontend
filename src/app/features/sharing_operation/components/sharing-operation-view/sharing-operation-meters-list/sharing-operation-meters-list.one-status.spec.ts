import { NO_ERRORS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { of, Subject } from 'rxjs';
import { Mock, vi } from 'vitest';

import { SharingOperationMetersList } from './sharing-operation-meters-list';
import { SharingOperationService } from '../../../../../shared/services/sharing_operation.service';
import { SharingOperationMeterEventService } from '../sharing-operation.meter.subjet';
import { ErrorMessageHandler } from '../../../../../shared/services-ui/error.message.handler';
import { ApiResponse, ApiResponsePaginated } from '../../../../../core/dtos/api.response';
import { PartialMeterDTO } from '../../../../../shared/dtos/meter.dtos';
import { SharingOperationMetersQueryType } from '../../../../../shared/dtos/sharing_operation.dtos';
import { MeterDataStatus } from '../../../../../shared/types/meter.types';
import { ConfirmationService, MessageService } from 'primeng/api';
import { ConfirmPopup } from 'primeng/confirmpopup';
import { DialogService } from 'primeng/dynamicdialog';
import { Toast } from 'primeng/toast';
import { provideRegulatoryTesting } from '../../../../../shared/components/regulatory-badge/regulatory-testing';
import {
  RegulatoryStatus,
  RegulatoryStatusDTO,
  RegulatoryStatusQuery,
  RegulatorySubjectType,
} from '../../../../../shared/dtos/regulatory-status.dtos';
import { RegulatoryStatusService } from '../../../../../shared/services/regulatory-status.service';

function meter(EAN: string, status: MeterDataStatus): PartialMeterDTO {
  return {
    EAN,
    meter_number: 'M-' + EAN,
    address: { id: 1, street: 'Rue Test', number: '1', postcode: '4000', city: 'Liège' },
    status,
  };
}

function episode(subject_ref: string, regulatory_status: RegulatoryStatus): RegulatoryStatusDTO {
  return {
    id: subject_ref,
    id_sharing_operation: 1,
    subject_type: RegulatorySubjectType.METER,
    subject_ref,
    regulatory_status,
    valid_from: regulatory_status === RegulatoryStatus.ACTIVE ? '2026-06-01' : null,
    valid_to: null,
    regulatory_ref: '12',
    updated_at: '2026-11-01T10:00:00Z',
  };
}

/**
 * One status for a meter in an operation (2026-11-01): a meter its procedure
 * tracks shows the procedure's status in place of the CRM's own, and loses the
 * hand controls; any other keeps both.
 */
describe('SharingOperationMetersList — one status', () => {
  let fixture: ComponentFixture<SharingOperationMetersList>;
  let status: Mock<(query: RegulatoryStatusQuery) => unknown>;

  /** `onDate`: what the core answers for a given day, `rows` being today's. */
  async function render(
    rows: RegulatoryStatusDTO[],
    type = SharingOperationMetersQueryType.NOW,
    meters = [
      meter('TRACKED', MeterDataStatus.WAITING_GRD),
      meter('FREE', MeterDataStatus.WAITING_GRD),
      meter('WITHDRAWN', MeterDataStatus.WAITING_GRD),
    ],
    onDate: Record<string, RegulatoryStatusDTO[]> = {},
  ): Promise<HTMLElement> {
    status = vi.fn(({ date }: RegulatoryStatusQuery) =>
      of({ data: date ? (onDate[date] ?? []) : rows }),
    );
    await TestBed.configureTestingModule({
      imports: [SharingOperationMetersList, TranslateModule.forRoot()],
      providers: [
        ...provideRegulatoryTesting(rows),
        { provide: RegulatoryStatusService, useValue: { status } },
        {
          provide: SharingOperationService,
          useValue: {
            getSharingOperationMetersList: vi.fn().mockReturnValue(
              of(
                new ApiResponsePaginated<PartialMeterDTO[]>(meters, {
                  total: 3,
                  total_pages: 1,
                  page: 1,
                  limit: 10,
                }),
              ),
            ),
            patchMeterStatus: vi.fn().mockReturnValue(of(new ApiResponse('OK'))),
            deleteMeterFromSharingOperation: vi.fn().mockReturnValue(of(new ApiResponse('OK'))),
          },
        },
        {
          provide: SharingOperationMeterEventService,
          useValue: { meterAdded$: new Subject<void>().asObservable() },
        },
        provideRouter([]),
      ],
    })
      .overrideComponent(SharingOperationMetersList, {
        remove: {
          imports: [ConfirmPopup, Toast],
          providers: [DialogService, ConfirmationService, MessageService, ErrorMessageHandler],
        },
        add: {
          providers: [
            { provide: ErrorMessageHandler, useValue: { handleError: vi.fn() } },
            { provide: ConfirmationService, useValue: { confirm: vi.fn() } },
            { provide: MessageService, useValue: { add: vi.fn() } },
            { provide: DialogService, useValue: {} },
          ],
          schemas: [NO_ERRORS_SCHEMA],
        },
      })
      .compileComponents();
    fixture = TestBed.createComponent(SharingOperationMetersList);
    fixture.componentRef.setInput('id_sharing', 1);
    fixture.componentRef.setInput('type', type);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  function desktopRow(el: HTMLElement, index: number): HTMLElement {
    const row = el.querySelector<HTMLElement>(
      `[data-testid="op-meters-list__row--desktop--${index}"]`,
    );
    if (!row) throw new Error(`no desktop row ${index}`);
    return row;
  }

  describe('the list of rows to come', () => {
    const { FUTURE, NOW } = SharingOperationMetersQueryType;
    const planned = (EAN: string, start_date: string): PartialMeterDTO => ({
      ...meter(EAN, MeterDataStatus.WAITING_GRD),
      start_date,
      id_meter_data: 1,
    });
    /** In the operation today, its exit planned. */
    const inForce = (EAN: string): RegulatoryStatusDTO => ({
      ...episode(EAN, RegulatoryStatus.LEAVING),
      valid_from: '2024-01-01',
      valid_to: '2098-12-31',
    });
    const badge = (el: HTMLElement, index: number): string =>
      el.querySelector(`[data-testid="op-meters-list__regulatory--desktop--${index}"]`)
        ?.textContent ?? '';
    const datedReads = (): RegulatoryStatusQuery[] =>
      status.mock.calls.map(([query]) => query).filter(({ date }) => date !== undefined);

    it("says where a comeback stands on its first day, not today's stay, one read per day", async () => {
      const el = await render(
        [inForce('A'), inForce('B'), inForce('C'), episode('NEW', RegulatoryStatus.PENDING_GRD)],
        FUTURE,
        [
          planned('A', '2099-03-01'),
          planned('B', '2099-03-01'),
          planned('C', '2099-06-01'),
          planned('NEW', '2099-03-01'),
        ],
        {
          '2099-03-01': [
            episode('A', RegulatoryStatus.TO_NOTIFY),
            { ...episode('B', RegulatoryStatus.AUTHORIZED), valid_from: '2099-03-01' },
          ],
          '2099-06-01': [episode('C', RegulatoryStatus.PENDING_REGULATOR)],
        },
      );

      expect(badge(el, 0)).toContain('REGULATORY.BADGE.METER.TO_NOTIFY');
      expect(badge(el, 1)).toContain('REGULATORY.BADGE.METER.AUTHORIZED_FROM');
      expect(badge(el, 2)).toContain('REGULATORY.BADGE.METER.PENDING_REGULATOR');
      expect(badge(el, 3)).toContain('REGULATORY.BADGE.METER.PENDING_GRD');
      expect(datedReads()).toEqual([
        {
          id_sharing_operation: 1,
          subject_type: RegulatorySubjectType.METER,
          subject_ref: ['A', 'B'],
          date: '2099-03-01',
        },
        {
          id_sharing_operation: 1,
          subject_type: RegulatorySubjectType.METER,
          subject_ref: ['C'],
          date: '2099-06-01',
        },
      ]);
    });

    it("shows the CRM's own status for a comeback nothing tracks yet", async () => {
      const el = await render([inForce('A')], FUTURE, [planned('A', '2099-03-01')]);
      expect(badge(el, 0)).toBe('');
      expect(desktopRow(el, 0).textContent).toContain('WAITING_FOR_GRD_ACCEPTANCE_LABEL');
    });

    it('asks nothing more in the usual case, nor in the list of current meters', async () => {
      await render([episode('NEW', RegulatoryStatus.PENDING_GRD)], FUTURE, [
        planned('NEW', '2099-03-01'),
      ]);
      expect(datedReads()).toEqual([]);
      TestBed.resetTestingModule();
      const el = await render([inForce('A')], NOW, [planned('A', '2024-01-01')]);
      expect(datedReads()).toEqual([]);
      expect(badge(el, 0)).toContain('REGULATORY.BADGE.METER.LEAVING_UNTIL');
    });
  });

  it('shows the procedure status alone for a tracked meter, the hand tag for the others', async () => {
    const el = await render([
      episode('TRACKED', RegulatoryStatus.PENDING_GRD),
      episode('WITHDRAWN', RegulatoryStatus.WITHDRAWN),
    ]);

    const tracked = desktopRow(el, 0);
    expect(
      tracked.querySelector('[data-testid="op-meters-list__regulatory--desktop--0"]'),
    ).not.toBeNull();
    expect(tracked.textContent).not.toContain('WAITING_FOR_GRD_ACCEPTANCE_LABEL');
    for (const index of [1, 2]) {
      const row = desktopRow(el, index);
      expect(
        row.querySelector(`[data-testid="op-meters-list__regulatory--desktop--${index}"]`),
      ).toBeNull();
      expect(row.textContent).toContain('WAITING_FOR_GRD_ACCEPTANCE_LABEL');
    }
  });

  it('hides approve and put-on-waiting while the procedure drives the status; keeps remove', async () => {
    const el = await render([episode('TRACKED', RegulatoryStatus.REFUSED)]);

    expect(el.querySelector('[data-testid="op-meters-list__btn--approve--0"]')).toBeNull();
    expect(el.querySelector('[data-testid="op-meters-list__btn--card-approve--0"]')).toBeNull();
    expect(el.querySelector('[data-testid="op-meters-list__btn--delete--0"]')).not.toBeNull();
    expect(el.querySelector('[data-testid="op-meters-list__btn--approve--1"]')).not.toBeNull();
  });

  it('gives the status back to the manager once the episode ended', async () => {
    const el = await render([episode('TRACKED', RegulatoryStatus.ENDED)]);

    expect(el.querySelector('[data-testid="op-meters-list__btn--approve--0"]')).not.toBeNull();
  });

  it('says which meters the GRD no longer counts in the sharing, and since when', async () => {
    const ended = { ...episode('TRACKED', RegulatoryStatus.ENDED), valid_to: '2026-11-30' };
    const el = await render([ended]);

    const banner = el.querySelector('[data-testid="op-meters-list__message--ended"]');
    expect(banner).not.toBeNull();
    expect(banner?.textContent).toContain('ENDED_STILL_IN');
    expect(fixture.componentInstance.ended()).toEqual({
      count: 1,
      since: new Date(2026, 11, 1),
    });
  });

  it('says nothing while every meter is still in the sharing', async () => {
    const el = await render([episode('TRACKED', RegulatoryStatus.ACTIVE)]);
    expect(el.querySelector('[data-testid="op-meters-list__message--ended"]')).toBeNull();
  });
});
