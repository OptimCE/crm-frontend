import { Component, inject, input, OnInit, output, signal } from '@angular/core';
import { ErrorHandlerComponent } from '../../../../../../shared/components/error.handler/error.handler.component';
import { InputText } from 'primeng/inputtext';
import { Button } from 'primeng/button';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FormGroup, ReactiveFormsModule } from '@angular/forms';
import { ErrorAdded } from '../../../../../../shared/types/error.types';
import { Message } from 'primeng/message';
import { MemberMissingField } from '../../../../../../shared/dtos/member.dtos';
import { isRequired, isToComplete } from '../../member-form';

@Component({
  selector: 'app-new-member-banking-info',
  imports: [ReactiveFormsModule, ErrorHandlerComponent, InputText, Button, Message, TranslatePipe],
  templateUrl: './new-member-banking-info.html',
  styleUrl: './new-member-banking-info.css',
})
export class NewMemberBankingInfo implements OnInit {
  private translate = inject(TranslateService);
  readonly ibanForm = input.required<FormGroup>();
  /** The controls to point at while they are empty, when the record was opened to complete it. */
  readonly toComplete = input<readonly string[]>([]);
  /** The expected fields left empty over the whole wizard. Reminded here, never refused. */
  readonly emptyFields = input<readonly MemberMissingField[]>([]);
  /** i18n key of the sentence above them. It says who completes them, which depends on the host. */
  readonly emptyFieldsReminder = input<string>('MEMBER.ADD.EMPTY_FIELDS_REMINDER');
  readonly backClicked = output<void>();
  readonly formSubmitted = output<void>();
  readonly ibanErrorAdded = signal<ErrorAdded>({});

  ngOnInit(): void {
    this.setupErrorTranslation();
  }

  setupErrorTranslation(): void {
    this.translate
      .get(['MEMBER.ADD.BANK.ERROR.IBAN'])
      .subscribe((translation: Record<string, string>) => {
        this.ibanErrorAdded.set({
          invalidIban: () => translation['MEMBER.ADD.BANK.ERROR.IBAN'],
        });
      });
  }

  /** ` *` beside the label of a field that must be filled in as the form stands. */
  protected requiredMark(name: string): string {
    return isRequired(this.ibanForm(), name) ? ' *' : '';
  }

  /** Whether the record was opened to complete this field, which is still empty. */
  protected isToComplete(name: string): boolean {
    return isToComplete(this.ibanForm(), this.toComplete(), name);
  }

  goBack(): void {
    this.backClicked.emit();
  }

  submit(): void {
    if (this.ibanForm().valid) {
      this.formSubmitted.emit();
    }
  }
}
