import { Component } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

/**
 * The first rows of the downloadable template (`public/templates/`).
 *
 * Decimal commas, and semicolons in the CSV: a Belgian Excel opens that file as
 * a table, while it can read "1.250" as 1250, which nothing downstream detects.
 */
const EXAMPLE_HEADERS = [
  'timestamp',
  'consumption:541448000000000001',
  'consumption:541448000000000002',
  'injection:541448000000000003',
];
const EXAMPLE_ROWS = [
  ['2025-03-01T11:00:00Z', '0,125', '0,310', '1,250'],
  ['2025-03-01T11:15:00Z', '0,140', '0,295', '1,375'],
  ['2025-03-01T11:30:00Z', '0,110', '0,305', '1,500'],
];

/**
 * Which consumption files OptimCE reads, in plain words: the template to fill
 * in, and the grid operators' files as they are sent.
 */
@Component({
  selector: 'app-consumption-format-help',
  imports: [TranslatePipe],
  templateUrl: './consumption-format-help.html',
  styleUrl: './consumption-format-help.css',
})
export class ConsumptionFormatHelp {
  protected readonly headers = EXAMPLE_HEADERS;
  protected readonly rows = EXAMPLE_ROWS;
}
