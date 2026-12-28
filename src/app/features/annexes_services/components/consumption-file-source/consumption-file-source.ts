import { formatNumber, formatPercent } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { Message } from 'primeng/message';
import { map, of, Subject, switchMap, catchError } from 'rxjs';

import { LocaleService } from '../../../../core/services/language/locale.service';
import {
  ConsumptionColumnMapping,
  ConsumptionMappingMode,
} from '../../../../shared/components/consumption-column-mapping/consumption-column-mapping';
import { ConsumptionFormatHelp } from '../../../../shared/components/consumption-format-help/consumption-format-help';
import { LocaleNumberPipe } from '../../../../shared/pipes/locale-format/locale-format-pipes';
import { ConsumptionFileService } from '../../../../shared/services/consumption-file.service';
import { extractApiErrorMessage } from '../../../../shared/utils/api-error.utils';
import {
  CanonicalConsumption,
  ColumnMappingDTO,
  parseCanonicalConsumption,
} from '../../../../shared/utils/canonical-consumption';
import { formatBrusselsWallClockDateTime } from '../../../../shared/utils/date.utils';

/** ORES sends a month as two files; three is what the server takes at once. */
const MAX_FILES = 3;
/**
 * The reverse proxy refuses a request over 50 MB, so the files share that limit.
 * The margin is for what multipart adds around them.
 */
const MAX_TOTAL_BYTES = 50 * 1024 * 1024 - 64 * 1024;
const EXTENSIONS = ['.csv', '.xlsx', '.xls'];

/** What the simulation and generation services need from the file source. */
export interface ConsumptionFileSelection {
  /** The canonical CSV, as the server wrote it. */
  file: File;
  mapping: ColumnMappingDTO;
}

/** Something the manager should know before trusting the result. */
interface ReadingWarning {
  key: string;
  params: Record<string, string>;
}

/** The files read as one: what they hold, and the CSV to send to the service. */
interface ReadFiles {
  content: CanonicalConsumption;
  file: File;
}

/**
 * The "upload a file" source of the simulation and generation forms: drop 1 to 3
 * files, see what was read in them, match their columns.
 *
 * `selectionChange` carries the canonical CSV and its mapping once both are
 * complete, and null until then.
 */
@Component({
  selector: 'app-consumption-file-source',
  imports: [
    ConsumptionColumnMapping,
    ConsumptionFormatHelp,
    LocaleNumberPipe,
    Message,
    TranslatePipe,
  ],
  templateUrl: './consumption-file-source.html',
  styleUrl: './consumption-file-source.css',
})
export class ConsumptionFileSource {
  private readonly service = inject(ConsumptionFileService);
  private readonly translate = inject(TranslateService);
  private readonly locale = inject(LocaleService).locale;
  private readonly destroyRef = inject(DestroyRef);

  readonly mode = input.required<ConsumptionMappingMode>();
  /** Simulation only: the names in the selected key, or null before one is selected. */
  readonly participants = input<string[] | null>(null);
  /** Prefix of the `data-testid`s: each hub keeps its own (tours, e2e). */
  readonly testId = input.required<string>();
  /** The form was submitted without a file. */
  readonly missing = input(false);

  readonly selectionChange = output<ConsumptionFileSelection | null>();
  /** True from the first file dropped, whether or not it can be used yet. */
  readonly hasFilesChange = output<boolean>();

  protected readonly accept = EXTENSIONS.join(',');

  readonly files = signal<File[]>([]);
  readonly reading = signal(false);
  readonly error = signal<string | null>(null);
  readonly read = signal<ReadFiles | null>(null);
  private readonly mapping = signal<ColumnMappingDTO | null>(null);

  readonly period = computed(() => {
    const { firstTimestamp, lastTimestamp } = this.read()?.content ?? {};
    // A table without a date column is usable, but nothing says what it covers.
    if (!firstTimestamp || !lastTimestamp) return null;
    return { from: brusselsDay(firstTimestamp), to: brusselsDay(lastTimestamp) };
  });

  readonly consumptionCount = computed(() => this.count('consumption'));
  readonly injectionCount = computed(() => this.count('injection'));
  readonly unknownCount = computed(() => this.count('series'));

  /** The run stays possible, but these change what its result is worth. */
  readonly warnings = computed<ReadingWarning[]>(() => {
    const content = this.read()?.content;
    if (!content) return [];
    const { columnsWithoutEan, filledCells, restoredCells, rowCount, series } = content;
    const warnings: ReadingWarning[] = [];
    if (columnsWithoutEan) {
      const count = this.formatCount(columnsWithoutEan);
      warnings.push({ key: 'CONSUMPTION_FILE.WARNINGS.WITHOUT_EAN', params: { count } });
    }
    if (filledCells) {
      const share = this.formatShare(filledCells / (rowCount * series.length));
      const count = this.formatCount(filledCells);
      warnings.push({ key: 'CONSUMPTION_FILE.WARNINGS.FILLED', params: { count, share } });
    }
    if (restoredCells) {
      // No share: these are cells of ORES's own table, which has more columns than what is kept.
      const count = this.formatCount(restoredCells);
      warnings.push({ key: 'CONSUMPTION_FILE.WARNINGS.RESTORED', params: { count } });
    }
    return warnings;
  });

  private readonly requests = new Subject<File[]>();

  constructor() {
    this.requests
      .pipe(
        // A file added or removed makes the answer about the previous set useless.
        switchMap((files) =>
          files.length
            ? this.service.normalize(files).pipe(
                map((csv) => this.describe(csv, files)),
                catchError((error: unknown) => of(this.messageOf(error))),
              )
            : of(null),
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((outcome) => {
        const failed = typeof outcome === 'string';
        // Matched with the previous columns: the mapping step answers anew for these.
        this.mapping.set(null);
        this.read.set(failed ? null : outcome);
        this.error.set(failed ? outcome : null);
        this.reading.set(false);
      });

    effect(() => {
      const file = this.reading() ? null : this.read()?.file;
      const mapping = this.mapping();
      this.selectionChange.emit(file && mapping ? { file, mapping } : null);
    });
    effect(() => this.hasFilesChange.emit(this.files().length > 0));
  }

  // ----- files -------------------------------------------------------------

  onFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.addFiles(Array.from(input.files ?? []));
    // Allow re-picking the same file later by clearing the input value.
    input.value = '';
  }

  onFileDropped(event: DragEvent): void {
    event.preventDefault();
    this.addFiles(Array.from(event.dataTransfer?.files ?? []));
  }

  onDragOver(event: DragEvent): void {
    event.preventDefault();
  }

  removeFile(file: File): void {
    this.readAll(this.files().filter((other) => other !== file));
  }

  /** Back to an empty drop zone, e.g. once the run is launched. */
  clear(): void {
    this.readAll([]);
  }

  setMapping(mapping: ColumnMappingDTO | null): void {
    this.mapping.set(mapping);
  }

  /**
   * New files join the ones already there: ORES's consumption and production
   * files are often dropped one after the other. Same name, same file: it
   * replaces the previous one.
   */
  private addFiles(added: File[]): void {
    if (!added.length) return;
    const names = new Set(added.map(({ name }) => name));
    const files = [...this.files().filter(({ name }) => !names.has(name)), ...added];
    const refusal = this.refusalOf(added, files);
    if (refusal) {
      this.error.set(this.translate.instant(refusal) as string);
      return;
    }
    this.readAll(files);
  }

  private refusalOf(added: File[], files: File[]): string | null {
    if (added.some(({ name }) => !EXTENSIONS.some((ext) => name.toLowerCase().endsWith(ext)))) {
      return 'CONSUMPTION_FILE.ERRORS.TYPE';
    }
    if (added.some(({ size }) => size === 0)) return 'CONSUMPTION_FILE.ERRORS.EMPTY';
    if (files.length > MAX_FILES) return 'CONSUMPTION_FILE.ERRORS.TOO_MANY';
    const total = files.reduce((sum, { size }) => sum + size, 0);
    return total > MAX_TOTAL_BYTES ? 'CONSUMPTION_FILE.ERRORS.TOO_LARGE' : null;
  }

  /** Until the answer comes, what was read before stays: the matching done on it is kept. */
  private readAll(files: File[]): void {
    this.files.set(files);
    this.error.set(null);
    this.reading.set(files.length > 0);
    this.requests.next(files);
  }

  /** What the server made of the files, or the message to show instead. */
  private describe(csv: string, files: File[]): ReadFiles | string {
    const content = parseCanonicalConsumption(csv);
    if (!content) return this.translate.instant('CONSUMPTION_FILE.ERRORS.UNREADABLE') as string;
    if (!content.rowCount) return this.translate.instant('CONSUMPTION_FILE.ERRORS.EMPTY') as string;
    const name = files[0].name.replace(/\.[^.]+$/, '') + '.csv';
    const file = new File([csv], name, { type: 'text/csv' });
    // It goes through the same proxy at the launch, and can be larger than a compressed workbook.
    if (file.size > MAX_TOTAL_BYTES) {
      return this.translate.instant('CONSUMPTION_FILE.ERRORS.TOO_LARGE') as string;
    }
    return { content, file };
  }

  private messageOf(error: unknown): string {
    // The reverse proxy refuses a request over its own limit before the backend sees it.
    const tooLarge = error instanceof HttpErrorResponse && error.status === 413;
    return (
      extractApiErrorMessage(error) ??
      (this.translate.instant(
        tooLarge ? 'CONSUMPTION_FILE.ERRORS.TOO_LARGE' : 'CONSUMPTION_FILE.ERRORS.FAILED',
      ) as string)
    );
  }

  private count(kind: 'consumption' | 'injection' | 'series'): number {
    return this.read()?.content.series.filter((series) => series.kind === kind).length ?? 0;
  }

  private formatCount(count: number): string {
    return formatNumber(count, this.locale(), '1.0-0');
  }

  /** "12,5 %"; a share too small to show reads "< 0,1 %", never "0 %". */
  private formatShare(share: number): string {
    const smallest = 0.001;
    const text = formatPercent(Math.max(share, smallest), this.locale(), '1.0-1');
    return share < smallest ? `< ${text}` : text;
  }

  protected formatFileSize(size: number): string {
    if (size < 1024) return `${size} B`;
    if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
    return `${(size / (1024 * 1024)).toFixed(2)} MB`;
  }
}

/** The Belgian calendar day a quarter-hour belongs to, as dd/MM/yyyy. */
function brusselsDay(timestamp: string): string {
  return formatBrusselsWallClockDateTime(timestamp).split(' ')[0];
}
