import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { DynamicDialogConfig, DynamicDialogRef } from 'primeng/dynamicdialog';
import { Observable, of, throwError } from 'rxjs';
import { vi } from 'vitest';

import { ApiResponse } from '../../../core/dtos/api.response';
import { MetersDataDTO, MetersDTO } from '../../dtos/meter.dtos';
import { MeterService } from '../../services/meter.service';
import { ErrorMessageHandler } from '../../services-ui/error.message.handler';
import { fromLocalDateString } from '../../utils/date.utils';
import { belgianToday, ProcedureDateNotice } from '../../utils/meter-timeline.utils';
import { RecordDateDialog, RecordDateDialogData } from './record-date-dialog';

describe('RecordDateDialog', () => {
  let fixture: ComponentFixture<RecordDateDialog>;
  let component: RecordDateDialog;
  const ref = { close: vi.fn() };
  const meterService = { updateFutureMeterData: vi.fn(), getMeter: vi.fn() };
  const errorHandler = { handleError: vi.fn() };

  const NOTICE: ProcedureDateNotice = { key: 'METER.UPDATE_DATA.NOTIFIED_ENTRY', date: null };
  const unreadable = (): Observable<never> => throwError(() => new Error('timeout'));

  /** The meter as the dialog reads it: the row (record 42), after a record in `operation`. */
  function timeline(operation: number | null, previousStart = '2024-01-01'): Observable<unknown> {
    const row = { id: 42, start_date: '2099-03-01', end_date: '2099-05-31' };
    const previous = { id: 41, start_date: previousStart, end_date: '2099-02-28' };
    return of(
      new ApiResponse({
        futur_meter_data: [
          { ...row, sharing_operation: { id: 1 } } as MetersDataDTO,
          {
            ...previous,
            sharing_operation: operation === null ? undefined : { id: operation },
          } as MetersDataDTO,
        ],
      } as MetersDTO),
    );
  }

  async function open(
    meter: Observable<unknown> = unreadable(),
    notice?: ProcedureDateNotice,
    data: Partial<RecordDateDialogData> = {},
  ): Promise<void> {
    vi.clearAllMocks();
    meterService.getMeter.mockReturnValue(meter);
    meterService.updateFutureMeterData.mockReturnValue(of(new ApiResponse('success')));
    await TestBed.configureTestingModule({
      imports: [RecordDateDialog, TranslateModule.forRoot()],
      providers: [
        { provide: DynamicDialogRef, useValue: ref },
        { provide: MeterService, useValue: meterService },
        { provide: ErrorMessageHandler, useValue: errorHandler },
        {
          provide: DynamicDialogConfig,
          useValue: {
            data: {
              ean: 'EAN001',
              id_meter_data: 42,
              start_date: '2099-03-01',
              end_date: '2099-05-31',
              notices: notice ? [notice] : [],
              ...data,
            },
          },
        },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(RecordDateDialog);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
  }
  const warning = (): string | undefined =>
    (fixture.nativeElement as HTMLElement).querySelector(
      '[data-testid="record-date-dialog__message--notice"]',
    )?.textContent;

  const pick = (day: string | null): void =>
    component.form.setValue({ date: fromLocalDateString(day) });

  it("opens on the record's date, up to its own end", async () => {
    await open();
    expect(component.form.value.date).toEqual(fromLocalDateString('2099-03-01'));
    expect(component.range()).toEqual({ min: null, max: fromLocalDateString('2099-05-31') });
    const input = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>(
      'input#recordDate',
    );
    expect(input?.value).toBe('01/03/2099');
  });

  it('stays after a previous record that is still to come too', async () => {
    await open(timeline(1, '2099-01-10'));
    expect(component.range().min).toEqual(fromLocalDateString('2099-01-11'));
  });

  it('stops a record that has started at today, and says so', async () => {
    await open(unreadable(), undefined, { start_date: '2024-01-01', end_date: undefined });
    expect(component.range()).toEqual({ min: null, max: fromLocalDateString(belgianToday()) });
    const hint = (fixture.nativeElement as HTMLElement).querySelector(
      '[data-testid="record-date-dialog__hint--range"]',
    );
    expect(hint?.textContent).toContain('METER.UPDATE_DATA.START_DATE_UNTIL');
  });

  it('works from the meter it is given, with the notices as they are', async () => {
    const current = { id: 42, start_date: '2024-06-01' } as MetersDataDTO;
    const past = { id: 41, start_date: '2024-01-01', end_date: '2024-05-31' } as MetersDataDTO;
    await open(unreadable(), NOTICE, {
      start_date: '2024-06-01',
      end_date: undefined,
      meter: { meter_data: current, meter_data_history: [past] } as MetersDTO,
    });
    expect(meterService.getMeter).not.toHaveBeenCalled();
    expect(component.range().min).toEqual(fromLocalDateString('2024-01-02'));
    expect(warning()).toContain(NOTICE.key);
  });

  describe('when the entry in the operation is already sent', () => {
    it('warns on the row by which the meter enters the operation', async () => {
      await open(timeline(null), NOTICE);
      expect(warning()).toContain(NOTICE.key);
      TestBed.resetTestingModule();
      await open(timeline(2), NOTICE);
      expect(warning()).toContain(NOTICE.key);
    });

    it('does not on a later change inside the same operation', async () => {
      await open(timeline(1), NOTICE);
      expect(warning()).toBeUndefined();
    });

    it('warns when the meter cannot be read, or an older copy of it came back', async () => {
      await open(unreadable(), NOTICE);
      expect(warning()).toContain(NOTICE.key);
      TestBed.resetTestingModule();
      await open(of(new ApiResponse({ futur_meter_data: [] })), NOTICE);
      expect(warning()).toContain(NOTICE.key);
    });

    it('lets the date be changed all the same', async () => {
      await open(timeline(null), NOTICE);
      pick('2099-04-01');
      component.onSubmit();
      expect(ref.close).toHaveBeenCalledWith(true);
    });
  });

  it('sends the new date alone', async () => {
    await open();
    pick('2099-04-01');
    component.onSubmit();
    expect(meterService.updateFutureMeterData).toHaveBeenCalledWith('EAN001', {
      id_meter_data: 42,
      start_date: '2099-04-01',
    });
    expect(ref.close).toHaveBeenCalledWith(true);
  });

  it('closes without a request when the date is the same', async () => {
    await open();
    component.onSubmit();
    expect(meterService.updateFutureMeterData).not.toHaveBeenCalled();
    expect(ref.close).toHaveBeenCalledWith();
  });

  it('requires a date', async () => {
    await open();
    pick(null);
    component.onSubmit();
    expect(meterService.updateFutureMeterData).not.toHaveBeenCalled();
    expect(ref.close).not.toHaveBeenCalled();
  });

  it("shows the server's message and stays open when the date is refused", async () => {
    await open();
    const message = 'The start date must be after March 10, 2099, when the previous record starts';
    meterService.updateFutureMeterData.mockReturnValue(
      throwError(
        () => new HttpErrorResponse({ status: 400, error: { data: message, error_code: 60018 } }),
      ),
    );
    pick('2099-03-05');
    component.onSubmit();
    expect(errorHandler.handleError).toHaveBeenCalledWith(message);
    expect(component.saving()).toBe(false);
    expect(ref.close).not.toHaveBeenCalled();
  });
});
