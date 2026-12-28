import { formatNumber, formatPercent as ngFormatPercent } from '@angular/common';
import { Component, computed, DestroyRef, effect, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { TranslatePipe } from '@ngx-translate/core';
import { Skeleton } from 'primeng/skeleton';
import { map } from 'rxjs';

import { KeyConformity } from '../../../../../../shared/components/key-conformity/key-conformity';
import { extractApiErrorMessage } from '../../../../../../shared/utils/api-error.utils';
import { injectionShares } from '../../../../../../shared/utils/injection-share.utils';
import { LocaleService } from '../../../../../../core/services/language/locale.service';
import {
  SimulationConsumerResultDTO,
  SimulationDetailDTO,
  SimulationStatus,
  SimulationTimeseriesDTO,
} from '../../../../../../shared/dtos/simulation.dtos';
import {
  KeyConformityService,
  NO_CONFORMITY,
} from '../../../../../../shared/services/key-conformity.service';
import { SimulationService } from '../../../../../../shared/services/simulation.service';
import { ErrorMessageHandler } from '../../../../../../shared/services-ui/error.message.handler';
import { RunError } from '../../../../components/run-error/run-error';
import { RunFileMapping } from '../../../../components/run-file-mapping/run-file-mapping';
import { SimulationTimeseriesChart } from '../simulation-timeseries-chart/simulation-timeseries-chart';

@Component({
  selector: 'app-simulation-results',
  standalone: true,
  imports: [
    TranslatePipe,
    KeyConformity,
    RunError,
    RunFileMapping,
    Skeleton,
    SimulationTimeseriesChart,
  ],
  templateUrl: './simulation-results.html',
  styleUrl: './simulation-results.css',
})
export class SimulationResults {
  private readonly service = inject(SimulationService);
  private readonly errorHandler = inject(ErrorMessageHandler);
  private readonly destroyRef = inject(DestroyRef);
  private readonly locale = inject(LocaleService).locale;

  readonly detail = input.required<SimulationDetailDTO>();

  readonly timeseries = signal<SimulationTimeseriesDTO | null>(null);
  readonly timeseriesLoading = signal(false);
  readonly timeseriesError = signal(false);
  private loadedForId: number | null = null;

  // Iteration numbers whose per-consumer table is expanded.
  readonly expandedIterations = signal<ReadonlySet<number>>(new Set());
  private iterationsInitForId: number | null = null;

  readonly keyResult = computed(() => this.detail().key_result);

  // A result never changes: its run's id says when another one is shown.
  private readonly resultId = computed(() => (this.keyResult() ? this.detail().id : null));

  /** Of the key as it was simulated: it may have been changed, or deleted, since. */
  readonly conformity = toSignal(
    inject(KeyConformityService).live(
      toObservable(this.resultId).pipe(map(() => this.keyResult())),
    ),
    { initialValue: NO_CONFORMITY },
  );

  /** The injection percentage of each iteration, as people read it (`injectionShares`). */
  readonly injectionPercentages = computed(() =>
    injectionShares(
      (this.keyResult()?.iterations ?? []).map((it) => it.energy_allocated_percentage),
    ),
  );

  protected readonly SimulationStatus = SimulationStatus;

  constructor() {
    effect(() => {
      const detail = this.detail();
      const result = detail.key_result;

      // Open the first iteration once per simulation shown (so the user lands
      // on a populated table) without overriding later manual toggles.
      if (result && this.iterationsInitForId !== detail.id) {
        const first = result.iterations[0];
        this.expandedIterations.set(new Set(first ? [first.number] : []));
        this.iterationsInitForId = detail.id;
      }

      // Lazily fetch the per-timestep series the first time a successful run is
      // shown. Guarded by loadedForId so re-renders don't refetch.
      if (
        detail.status === SimulationStatus.SUCCESS &&
        detail.has_timeseries &&
        this.loadedForId !== detail.id
      ) {
        this.loadTimeseries(detail.id);
      }
    });
  }

  private loadTimeseries(id: number): void {
    this.loadedForId = id;
    this.timeseriesLoading.set(true);
    this.timeseriesError.set(false);
    this.service
      .getTimeseries(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (response) => {
          const data = response.data && typeof response.data !== 'string' ? response.data : null;
          this.timeseries.set(data);
          this.timeseriesLoading.set(false);
          if (!data) this.timeseriesError.set(true);
        },
        error: (error: unknown) => {
          this.timeseriesLoading.set(false);
          this.timeseriesError.set(true);
          this.loadedForId = null; // allow a retry when the row is reopened
          this.errorHandler.handleError(extractApiErrorMessage(error));
        },
      });
  }

  toggleIteration(iterationNumber: number): void {
    this.expandedIterations.update((current) => {
      const next = new Set(current);
      if (next.has(iterationNumber)) {
        next.delete(iterationNumber);
      } else {
        next.add(iterationNumber);
      }
      return next;
    });
  }

  isIterationExpanded(iterationNumber: number): boolean {
    return this.expandedIterations().has(iterationNumber);
  }

  /** Per-consumer self-consumption coverage (consumed / consumption) as 0–100. */
  consumerCoverage(consumer: SimulationConsumerResultDTO): number {
    if (consumer.consumption_total <= 0) return 0;
    return Math.max(
      0,
      Math.min(100, (consumer.energy_allocated_consumed_total / consumer.consumption_total) * 100),
    );
  }

  /** Whole kWh, grouped the reader's way: "1,235" in English, "1 235" in French. */
  formatEnergy(value: number): string {
    return formatNumber(value, this.locale(), '1.0-0');
  }

  /** A 0–1 rate as a percentage with one decimal, sign included: "45.7%", "45,7 %". */
  formatPercent(value: number): string {
    return ngFormatPercent(value, this.locale(), '1.1-1');
  }

  /** Clamp a 0–1 rate to a 0–100 number for the radial gauge fill. */
  percentValue(value: number): number {
    return Math.max(0, Math.min(100, value * 100));
  }
}
