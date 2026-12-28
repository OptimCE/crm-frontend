import { Component, computed, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

import { ColumnMappingDTO, seriesLabel } from '../../../../shared/utils/canonical-consumption';

/** Which columns of its file a run read, and as what. */
@Component({
  selector: 'app-run-file-mapping',
  imports: [TranslatePipe],
  templateUrl: './run-file-mapping.html',
  styleUrl: './run-file-mapping.css',
})
export class RunFileMapping {
  readonly mapping = input.required<ColumnMappingDTO>();

  readonly consumers = computed(() =>
    Object.entries(this.mapping().consumers).map(([name, column]) => ({
      name,
      column: seriesLabel(column),
    })),
  );
  readonly injection = computed(() => this.mapping().injection.map(seriesLabel).join(', '));
}
