import { Component, inject, input, OnInit, output, signal } from '@angular/core';
import { ErrorHandlerComponent } from '../../../../../../shared/components/error.handler/error.handler.component';
import { InputText } from 'primeng/inputtext';
import { Checkbox, CheckboxChangeEvent } from 'primeng/checkbox';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FormErrorSummaryComponent } from '../../../../../../shared/components/summary-error.handler/summary-error.handler.component';
import { Button } from 'primeng/button';
import { FormGroup, FormsModule, ReactiveFormsModule } from '@angular/forms';
import { ErrorAdded, ErrorSummaryAdded } from '../../../../../../shared/types/error.types';
import { MemberType } from '../../../../../../shared/types/member.types';
import { isRequired, isToComplete } from '../../member-form';

@Component({
  selector: 'app-new-member-informations',
  imports: [
    FormsModule,
    ReactiveFormsModule,
    ErrorHandlerComponent,
    InputText,
    Checkbox,
    TranslatePipe,
    FormErrorSummaryComponent,
    Button,
  ],
  templateUrl: './new-member-informations.html',
  styleUrl: './new-member-informations.css',
})
export class NewMemberInformations implements OnInit {
  private translate = inject(TranslateService);
  readonly form = input.required<FormGroup>();
  readonly typeClient = input.required<number>();
  readonly gestionnaire = input<boolean>(false);
  /** The controls to point at while they are empty, when the record was opened to complete it. */
  readonly toComplete = input<readonly string[]>([]);
  /** i18n key of the line above the fields. It says who completes the rest, which depends on the host. */
  readonly optionalHint = input<string>('MEMBER.ADD.OPTIONAL_HINT');

  readonly backClicked = output<void>();
  readonly formSubmitted = output<void>();
  readonly gestionnaireChangeEvent = output<CheckboxChangeEvent>();
  readonly idErrorAdded = signal<ErrorAdded>({});
  readonly errorsSummaryAdded = signal<ErrorSummaryAdded>({});

  ngOnInit(): void {
    this.setupErrorTranslation();
  }

  /** ` *` beside the label of a field that must be filled in as the form stands. */
  protected requiredMark(name: string): string {
    return isRequired(this.form(), name) ? ' *' : '';
  }

  /** Whether the record was opened to complete this field, which is still empty. */
  protected isToComplete(name: string): boolean {
    return isToComplete(this.form(), this.toComplete(), name);
  }

  goBack(): void {
    this.backClicked.emit();
  }

  setupErrorTranslation(): void {
    this.translate
      .get(['MEMBER.ADD.INFORMATIONS.ERROR.SOCIAL_SECURITY_NUMBER'])
      .subscribe((translation: Record<string, string>) => {
        this.idErrorAdded.set({
          invalidNumReg: () => translation['MEMBER.ADD.INFORMATIONS.ERROR.SOCIAL_SECURITY_NUMBER'],
        });
        this.errorsSummaryAdded.set({
          invalidNumReg: (_: unknown, _controlName: string) =>
            translation['MEMBER.ADD.INFORMATIONS.ERROR.SOCIAL_SECURITY_NUMBER'],
        });
      });
  }

  submit(): void {
    if (this.form().valid) {
      this.formSubmitted.emit();
    } else {
      this.form().markAsTouched();
    }
  }

  gestionnaireChange($event: CheckboxChangeEvent): void {
    this.gestionnaireChangeEvent.emit($event);
  }

  protected readonly MemberType = MemberType;
}
