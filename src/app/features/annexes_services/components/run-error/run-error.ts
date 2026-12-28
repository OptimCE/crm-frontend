import { Component, computed, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

import { FileRunOutcomeDTO } from '../../../../shared/dtos/simulation.dtos';
import { seriesLabel } from '../../../../shared/utils/canonical-consumption';

/** The codes both services use for a file they cannot work with, and what each one names. */
const FILE_ERROR_PARAMS: Record<string, readonly string[]> = {
  FILE_UNSUPPORTED_FORMAT: [],
  FILE_EMPTY: [],
  FILE_INJECTION_COLUMN_NOT_FOUND: ['columns'],
  FILE_CONSUMER_COLUMNS_MISSING: ['columns'],
  FILE_NON_NUMERIC_VALUE: ['column', 'row'],
  FILE_UNREADABLE: [],
};

/**
 * Why a run failed, in the reader's language when the service said which file
 * problem it was, and in the service's own words otherwise.
 */
@Component({
  selector: 'app-run-error',
  imports: [TranslatePipe],
  template: `
    @if (fileError(); as error) {
      {{ error.key | translate: error.params }}
    } @else {
      {{ outcome()?.error_message }}
    }
  `,
})
export class RunError {
  readonly outcome = input<FileRunOutcomeDTO | null | undefined>(null);

  readonly fileError = computed(() => {
    const { error_code: code, error_params: values } = this.outcome() ?? {};
    if (code === 'FILE_CONSUMER_COLUMNS_MISSING' && isEmptyList(values?.['columns'])) {
      // Not a column of the file: the key gained a participant after the launch.
      const names = values?.['consumers'];
      return isEmptyList(names)
        ? null
        : {
            key: 'CONSUMPTION_FILE.RUN_ERRORS.PARTICIPANTS_WITHOUT_COLUMN',
            params: { participants: asText(names) },
          };
    }
    const names = code ? FILE_ERROR_PARAMS[code] : undefined;
    if (!names || names.some((name) => values?.[name] === undefined)) return null;
    return {
      key: `CONSUMPTION_FILE.RUN_ERRORS.${code}`,
      params: Object.fromEntries(names.map((name) => [name, asText(values?.[name])])),
    };
  });
}

function isEmptyList(value: unknown): boolean {
  return !Array.isArray(value) || !value.length;
}

/** Columns are named after the canonical file: `consumption:5414…` reads as `5414…`. */
function asText(value: unknown): string {
  const values: unknown[] = Array.isArray(value) ? value : [value];
  return values.map((item) => seriesLabel(String(item))).join(', ');
}
