import { Pipe, PipeTransform } from '@angular/core';
import { AddressDTO } from '../../dtos/address.dtos';

@Pipe({
  name: 'address',
  standalone: true,
})
export class AddressPipe implements PipeTransform {
  /** An address nobody has filled in yet (a member created without one) reads as an empty text. */
  transform(value: AddressDTO | null | undefined): string {
    if (!value) return '';
    return value.street + ' ' + value.number + '<br>' + value.postcode + ' ' + value.city;
  }
}
