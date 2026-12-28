import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { Button } from 'primeng/button';
import { Message } from 'primeng/message';

/**
 * "This record is incomplete": what is missing, and a way to fill it in.
 *
 * A warning, never an error: the record exists and works, it only lacks what billing or a filing
 * will need. It knows nothing of the record: the page hands it the fields' translated labels and
 * decides what completing means. Nothing to complete, nothing on screen.
 */
@Component({
  selector: 'app-missing-fields-banner',
  imports: [TranslatePipe, Button, Message],
  templateUrl: './missing-fields-banner.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MissingFieldsBanner {
  /** Translated labels of the missing fields, in the order to show them. */
  readonly fields = input.required<readonly string[]>();
  /** The user wants to fill them in. */
  readonly complete = output<void>();

  protected readonly list = computed(() => this.fields().join(', '));
}
