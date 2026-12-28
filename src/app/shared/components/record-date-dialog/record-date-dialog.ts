import { Component, computed, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslatePipe } from '@ngx-translate/core';
import { Button } from 'primeng/button';
import { DatePicker } from 'primeng/datepicker';
import { DynamicDialogConfig, DynamicDialogRef } from 'primeng/dynamicdialog';
import { Message } from 'primeng/message';

import { ErrorHandlerComponent } from '../error.handler/error.handler.component';
import { meterRecords, MetersDTO } from '../../dtos/meter.dtos';
import { LocaleDatePipe } from '../../pipes/locale-format/locale-format-pipes';
import { MeterService } from '../../services/meter.service';
import { ErrorMessageHandler } from '../../services-ui/error.message.handler';
import { extractApiErrorMessage } from '../../utils/api-error.utils';
import { fromLocalDateString, toLocalDateString } from '../../utils/date.utils';
import {
  neighbourRecords,
  ProcedureDateNotice,
  recordStartRange,
  startRangeKey,
} from '../../utils/meter-timeline.utils';

/** The record to move. */
export interface RecordDateDialogData {
  ean: string;
  id_meter_data: number;
  start_date: string;
  end_date?: string;
  /** The meter, when the caller has it: the dialog reads it otherwise. */
  meter?: MetersDTO;
  /**
   * What moving the record changes for the meter's procedures. Shown as they are with `meter`;
   * without it, only if the record turns out to be the meter's entry in the operation.
   */
  notices?: ProcedureDateNotice[];
}

/**
 * Moves the start date of a record, still to come or already started, and nothing else.
 *
 * The record alone bounds it within its own end (and today, once started). The meter, given or read
 * on opening, adds its other records, and whether this one is an entry. When it cannot be read (or
 * an older copy of it was cached, without the record), the dialog works from the record, and the
 * backend has the last word on the date.
 */
@Component({
  selector: 'app-record-date-dialog',
  imports: [
    ReactiveFormsModule,
    DatePicker,
    Button,
    Message,
    TranslatePipe,
    LocaleDatePipe,
    ErrorHandlerComponent,
  ],
  templateUrl: './record-date-dialog.html',
})
export class RecordDateDialog implements OnInit {
  private ref = inject(DynamicDialogRef);
  private meterService = inject(MeterService);
  private errorHandler = inject(ErrorMessageHandler);
  private destroyRef = inject(DestroyRef);

  readonly data = inject(DynamicDialogConfig).data as RecordDateDialogData;
  readonly range = signal(recordStartRange(this.data.meter, this.data));
  readonly rangeKey = computed(() => startRangeKey(this.range()));
  readonly notices = signal<ProcedureDateNotice[]>([]);
  readonly saving = signal(false);
  readonly form = new FormGroup({
    date: new FormControl<Date | null>(fromLocalDateString(this.data.start_date), [
      Validators.required,
    ]),
  });

  ngOnInit(): void {
    if (this.data.meter) {
      this.warn();
      return;
    }
    this.meterService
      .getMeter(this.data.ean)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (response) => this.readTimeline(response.data as MetersDTO),
        error: () => this.warn(),
      });
  }

  private readTimeline(meter: MetersDTO): void {
    const record = meterRecords(meter).find(
      ({ id, start_date }) => id === this.data.id_meter_data && start_date === this.data.start_date,
    );
    if (!record) {
      this.warn();
      return;
    }
    this.range.set(recordStartRange(meter, record));
    const before = neighbourRecords(meter, record).previous?.sharing_operation?.id;
    if (before !== record.sharing_operation?.id) this.warn();
  }

  private warn(): void {
    this.notices.set(this.data.notices ?? []);
  }

  onSubmit(): void {
    const date = this.form.getRawValue().date;
    if (this.form.invalid || !date) {
      this.form.markAllAsTouched();
      return;
    }
    const start_date = toLocalDateString(date);
    if (start_date === this.data.start_date) {
      this.ref.close();
      return;
    }
    this.saving.set(true);
    this.meterService
      .updateFutureMeterData(this.data.ean, {
        id_meter_data: this.data.id_meter_data,
        start_date,
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => this.ref.close(true),
        error: (error: unknown) => {
          this.saving.set(false);
          this.errorHandler.handleError(extractApiErrorMessage(error));
        },
      });
  }
}
