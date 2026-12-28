import { formatNumber } from '@angular/common';
import {
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  input,
  linkedSignal,
  OnInit,
  output,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { TranslatePipe } from '@ngx-translate/core';
import { Checkbox } from 'primeng/checkbox';
import { InputText } from 'primeng/inputtext';
import { MultiSelect } from 'primeng/multiselect';
import { Select } from 'primeng/select';

import { LocaleService } from '../../../core/services/language/locale.service';
import { LocaleNumberPipe } from '../../pipes/locale-format/locale-format-pipes';
import { MeterService } from '../../services/meter.service';
import { ColumnMappingDTO, ConsumptionSeries } from '../../utils/canonical-consumption';

/** What the columns are matched with: a key's participants, or a key to be generated. */
export type ConsumptionMappingMode = 'simulation' | 'generation';

interface SeriesOption {
  label: string;
  value: string;
}

/** A consumption series of the file, as the generated key will carry it. */
interface GenerationRow {
  id: string;
  included: boolean;
  name: string;
}

/**
 * One page of meters, only to show the holder beside an EAN. A larger community
 * misses some names, never a column.
 */
const METERS_PAGE_LIMIT = 500;

/** Length of a consumer's name, in both services and in the CRM. */
const NAME_MAX_LENGTH = 255;

/**
 * The step between "here is my file" and "launch": which column is whose.
 *
 * The file of a grid operator names its columns after EANs, and a key names its
 * participants freely (the EAN by convention), so equal names are matched here
 * and the manager settles the rest. `mappingChange` is null for as long as the
 * services would refuse the run, and the component says why.
 */
@Component({
  selector: 'app-consumption-column-mapping',
  imports: [Checkbox, FormsModule, InputText, LocaleNumberPipe, MultiSelect, Select, TranslatePipe],
  templateUrl: './consumption-column-mapping.html',
  styleUrl: './consumption-column-mapping.css',
})
export class ConsumptionColumnMapping implements OnInit {
  private readonly meters = inject(MeterService);
  private readonly locale = inject(LocaleService).locale;
  private readonly destroyRef = inject(DestroyRef);

  readonly mode = input.required<ConsumptionMappingMode>();
  readonly series = input.required<ConsumptionSeries[]>();
  /** Simulation only: the names in the selected key, or null before one is selected. */
  readonly participants = input<string[] | null>(null);

  /** The mapping to send, or null while it is incomplete. */
  readonly mappingChange = output<ColumnMappingDTO | null>();

  protected readonly nameMaxLength = NAME_MAX_LENGTH;

  /** Meter EAN -> its holder's name, to recognise who a column belongs to. */
  private readonly holders = signal<ReadonlyMap<string, string>>(new Map());

  /** The columns that can feed a participant: everything but an injection. */
  private readonly consumptionSeries = computed(() =>
    this.series().filter((series) => series.kind !== 'injection'),
  );

  /** The columns that can be production: everything but a meter's consumption. */
  private readonly productionSeries = computed(() =>
    this.series().filter((series) => series.kind !== 'consumption'),
  );

  readonly consumptionOptions = computed(() => this.toOptions(this.consumptionSeries()));
  readonly productionOptions = computed(() => this.toOptions(this.productionSeries()));

  // ----- choices ---------------------------------------------------------
  // Each survives a file added or removed, where it still fits.

  /** Production columns: every injection series, until the manager says otherwise. */
  readonly production = linkedSignal<ConsumptionSeries[], string[]>({
    source: this.productionSeries,
    computation: (series, previous) => {
      const known = new Set(previous?.source.map(({ id }) => id));
      const chosen = new Set(previous?.value);
      return series
        .filter(({ id, kind }) => (known.has(id) ? chosen.has(id) : kind === 'injection'))
        .map(({ id }) => id);
    },
  });

  /** Simulation: participant -> column, null while nothing matches. */
  readonly assignments = linkedSignal<
    { participants: string[]; series: ConsumptionSeries[] },
    ReadonlyMap<string, string | null>
  >({
    source: () => ({
      participants: this.participants() ?? [],
      series: this.consumptionSeries(),
    }),
    computation: ({ participants, series }, previous) =>
      new Map(
        participants.map((participant) => {
          const kept = previous?.value.get(participant);
          const match =
            series.find(({ id }) => id === kept) ??
            series.find(({ label }) => label === participant.trim());
          return [participant, match?.id ?? null];
        }),
      ),
  });

  /** Generation: every column that could become a participant. */
  private readonly rows = linkedSignal<ConsumptionSeries[], GenerationRow[]>({
    source: this.consumptionSeries,
    computation: (series, previous) =>
      series.map(
        ({ id, label, totalKwh }) =>
          previous?.value.find((row) => row.id === id) ?? {
            id,
            // The EAN as a name is what lets members find their share in the key.
            name: label,
            // As for a run on the CRM's data: a meter that drew nothing is no participant.
            included: totalKwh > 0,
          },
      ),
  });

  /** A column chosen as production is no longer offered as a participant. */
  readonly generationRows = computed(() => {
    const production = new Set(this.production());
    const series = new Map(this.consumptionSeries().map((item) => [item.id, item]));
    return this.rows()
      .filter(({ id }) => !production.has(id))
      .map((row) => {
        const { label = row.id, totalKwh = 0 } = series.get(row.id) ?? {};
        return { ...row, label, totalKwh, holder: this.holders().get(label) };
      });
  });

  private readonly includedRows = computed(() =>
    this.generationRows().filter(({ included }) => included),
  );

  readonly participantRows = computed(() =>
    [...this.assignments()].map(([name, column]) => ({
      name,
      column,
      holder: this.holders().get(name.trim()),
    })),
  );

  // ----- what stops the launch -------------------------------------------

  readonly unmatchedCount = computed(
    () => this.participantRows().filter(({ column }) => column === null).length,
  );

  /** Labels of the columns used twice, which both services refuse. */
  readonly repeatedColumns = computed(() => {
    const labels = new Map(this.series().map(({ id, label }) => [id, label]));
    const used = [...this.consumerColumns(), ...this.production()];
    return repeated(used).map((id) => labels.get(id) ?? id);
  });

  readonly repeatedNames = computed(() =>
    this.mode() === 'generation'
      ? repeated(this.includedRows().map(({ name }) => name.trim())).filter(Boolean)
      : [],
  );

  readonly hasBlankName = computed(
    () => this.mode() === 'generation' && this.includedRows().some(({ name }) => !name.trim()),
  );

  readonly hasNoConsumer = computed(
    () => this.mode() === 'generation' && !this.includedRows().length,
  );

  readonly mapping = computed<ColumnMappingDTO | null>(() => {
    const consumers =
      this.mode() === 'simulation'
        ? [...this.assignments()]
        : this.includedRows().map(({ id, name }) => [name.trim(), id] as const);
    if (
      !consumers.length ||
      !this.production().length ||
      this.unmatchedCount() ||
      this.repeatedColumns().length ||
      this.repeatedNames().length ||
      this.hasBlankName()
    ) {
      return null;
    }
    return {
      consumers: Object.fromEntries(consumers) as Record<string, string>,
      injection: this.production(),
    };
  });

  /** Columns of the file the run will not read. */
  readonly ignoredSeries = computed(() => {
    const used = new Set([...this.consumerColumns(), ...this.production()]);
    return this.series().filter(({ id }) => !used.has(id));
  });

  private readonly consumerColumns = computed(() =>
    this.mode() === 'simulation'
      ? [...this.assignments().values()].filter((column) => column !== null)
      : this.includedRows().map(({ id }) => id),
  );

  constructor() {
    effect(() => this.mappingChange.emit(this.mapping()));
  }

  ngOnInit(): void {
    this.meters
      .getMetersList({ page: 1, limit: METERS_PAGE_LIMIT })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ data }) => {
          if (!Array.isArray(data)) return;
          this.holders.set(
            new Map(data.flatMap(({ EAN, holder }) => (holder ? [[EAN, holder.name]] : []))),
          );
        },
        error: () => {
          // The names only help to recognise a meter: the EANs are enough to go on.
        },
      });
  }

  assign(participant: string, column: string | null): void {
    this.assignments.update((current) => new Map(current).set(participant, column));
  }

  updateRow(id: string, change: Partial<Omit<GenerationRow, 'id'>>): void {
    this.rows.update((rows) => rows.map((row) => (row.id === id ? { ...row, ...change } : row)));
  }

  /** `<EAN> — <holder> (<total> kWh)`, the EAN first so that it can be searched. */
  private toOptions(series: ConsumptionSeries[]): SeriesOption[] {
    return series.map(({ id, label, totalKwh }) => {
      const holder = this.holders().get(label);
      const total = formatNumber(totalKwh, this.locale(), '1.0-0');
      return { value: id, label: `${label}${holder ? ` — ${holder}` : ''} (${total} kWh)` };
    });
  }
}

/** The values found more than once, each given once. */
function repeated(values: string[]): string[] {
  return [...new Set(values.filter((value, index) => values.indexOf(value) !== index))];
}
