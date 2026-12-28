import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { of, Subject } from 'rxjs';
import { vi } from 'vitest';

import { SharingOperationMetersList } from './sharing-operation-meters-list';
import { provideRegulatoryTesting } from '../../../../../shared/components/regulatory-badge/regulatory-testing';
import { ApiResponse, ApiResponsePaginated } from '../../../../../core/dtos/api.response';
import { PartialMeterDTO } from '../../../../../shared/dtos/meter.dtos';
import { SharingOperationMetersQueryType } from '../../../../../shared/dtos/sharing_operation.dtos';
import { SharingOperationService } from '../../../../../shared/services/sharing_operation.service';
import { MeterDataStatus } from '../../../../../shared/types/meter.types';
import { SharingOperationMeterEventService } from '../sharing-operation.meter.subjet';

/**
 * The one popup of the list serves two purposes, rendered for real here: a question to confirm
 * (deleting a planned row) and the date of a status change. Its template always showed the date
 * picker, so the deletion asked for a date nobody read and never showed its warning.
 */
describe('SharingOperationMetersList: the confirmation popup', () => {
  let fixture: ComponentFixture<SharingOperationMetersList>;
  const service = {
    getSharingOperationMetersList: vi.fn(),
    deleteMeterFromSharingOperation: vi.fn(),
  };
  const planned = {
    EAN: 'EAN001',
    meter_number: 'M1',
    address: { id: 1, street: 'Rue Test', number: '1', postcode: '4000', city: 'Liège' },
    status: MeterDataStatus.WAITING_GRD,
    id_meter_data: 42,
    start_date: '2099-03-01',
  } as PartialMeterDTO;

  beforeEach(async () => {
    vi.clearAllMocks();
    service.getSharingOperationMetersList.mockReturnValue(
      of(
        new ApiResponsePaginated<PartialMeterDTO[]>([planned], {
          total: 1,
          total_pages: 1,
          page: 1,
          limit: 10,
        }),
      ),
    );
    service.deleteMeterFromSharingOperation.mockReturnValue(of(new ApiResponse('OK')));
    await TestBed.configureTestingModule({
      imports: [SharingOperationMetersList, TranslateModule.forRoot()],
      providers: [
        ...provideRegulatoryTesting(),
        provideRouter([]),
        { provide: SharingOperationService, useValue: service },
        {
          provide: SharingOperationMeterEventService,
          useValue: { meterAdded$: new Subject<void>().asObservable() },
        },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(SharingOperationMetersList);
    fixture.componentRef.setInput('id_sharing', 1);
    fixture.componentRef.setInput('type', SharingOperationMetersQueryType.FUTURE);
    await settle();
  });

  async function settle(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }
  async function click(testId: string): Promise<void> {
    document.querySelector<HTMLElement>(`[data-testid="${testId}"] button`)?.click();
    await settle();
  }
  const shown = (testId: string): Element | null =>
    document.querySelector(`[data-testid="${testId}"]`);

  it('asks to confirm the deletion of a planned row, without a date', async () => {
    await click('op-meters-list__btn--hard-delete--0');

    expect(shown('op-meters-list__text--confirm')?.textContent).toContain(
      'SHARING_OPERATION.VIEW.METER.HARD_DELETE_CONFIRM_LABEL',
    );
    expect(shown('op-meters-list__datepicker--status-change')).toBeNull();
    expect(service.deleteMeterFromSharingOperation).not.toHaveBeenCalled();

    document
      .querySelector<HTMLElement>(
        'button.p-confirmpopup-accept-button, .p-confirmpopup-accept-button button',
      )
      ?.click();
    expect(service.deleteMeterFromSharingOperation).toHaveBeenCalledWith(1, {
      id_meter: 'EAN001',
      id_sharing: 1,
      hard_delete: true,
    });
  });

  it('still asks for the date of a status change', async () => {
    await click('op-meters-list__btn--approve--0');

    expect(shown('op-meters-list__datepicker--status-change')).toBeTruthy();
    expect(shown('op-meters-list__text--confirm')).toBeNull();
  });
});
