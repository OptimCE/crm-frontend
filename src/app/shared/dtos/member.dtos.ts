import { AddressDTO, CreateAddressDTO, UpdateAddressDTO } from './address.dtos';
import { MemberStatus, MemberType } from '../types/member.types';
import { PaginationQuery, Sort } from './query.dtos';

export interface MemberPartialQuery extends PaginationQuery {
  name?: string;
  member_type?: MemberType;
  status?: MemberStatus;
  /** Only the members whose record is incomplete (true), or only the complete ones (false). */
  incomplete?: boolean;
  sort_name?: Sort;
  sort_type?: Sort;
  sort_status?: Sort;
}

/**
 * A field billing and the regulator filings need. None is required to create a member: a missing
 * one is a warning on the record, never a refusal.
 */
export type MemberMissingField =
  | 'name'
  | 'iban'
  | 'nrn'
  | 'email'
  | 'vat_number'
  | 'manager'
  | 'home_address'
  | 'billing_address'
  | 'sub_type_row';

export interface MembersPartialDTO {
  id: number;
  name: string;
  member_type: MemberType;
  status: MemberStatus;
  /**
   * Which fields of this record are still missing, e.g. `['iban']`.
   *
   * **`undefined` means "not evaluated", NOT "complete."** Completeness is only
   * answerable when the sub-type row and both addresses are loaded, which the
   * members lists and details do and the queries embedding a member as a meter's
   * `holder` do not. Render nothing rather than a clean bill of health.
   *
   * `sub_type_row` is the one value that does not name a form field: the
   * `individual`/`company` row is missing entirely, which is also what makes the
   * detail endpoint fail — so it must not offer an edit link.
   */
  missing_fields?: MemberMissingField[];
}

/** A field nobody has filled in yet is `null`. */
export interface MemberDTO extends MembersPartialDTO {
  iban: string | null;
  home_address: AddressDTO | null;
  billing_address: AddressDTO | null;
  user_link_email?: string;
}

export interface ManagerDTO {
  id: number;
  NRN: string;
  name: string;
  surname: string;
  email: string;
  phone_number?: string | null;
}

export interface IndividualDTO extends MemberDTO {
  NRN: string | null;
  first_name: string;
  email: string | null;
  phone_number: string | null;
  social_rate: boolean;
  manager?: ManagerDTO;
}

export interface CompanyDTO extends MemberDTO {
  vat_number: string | null;
  /** The legal representative. Absent until one is encoded. */
  manager?: ManagerDTO;
}

/** A manager is given whole (the phone number aside) or not at all. */
export interface CreateManagerDTO {
  NRN: string;
  name: string;
  surname: string;
  email: string;
  phone_number?: string;
}

/**
 * Only the type, the name, the status and an individual's first name are required. An empty string
 * or `null` means "not given"; an address and a manager are given whole or not at all.
 */
export interface CreateMemberDTO {
  name: string;
  member_type: MemberType;
  status: MemberStatus;
  iban?: string;
  home_address?: CreateAddressDTO;
  billing_address?: CreateAddressDTO;
  first_name: string;
  NRN?: string; // National Registry Number
  email?: string;
  phone_number?: string;
  social_rate?: boolean;
  vat_number?: string;
  manager?: CreateManagerDTO;
}

/**
 * DTO for updating an existing member. A field left out is unchanged; an optional one sent as `null`
 * is cleared, and an address or a manager sent as `null` is detached. The name, the first name and
 * the status cannot be cleared.
 */
export interface UpdateMemberDTO {
  id: number;
  name?: string;
  status?: MemberStatus;
  iban?: string | null;
  home_address?: UpdateAddressDTO | null;
  billing_address?: UpdateAddressDTO | null;
  first_name?: string;
  NRN?: string | null;
  email?: string | null;
  phone_number?: string | null;
  social_rate?: boolean;
  vat_number?: string | null;
  manager?: CreateManagerDTO | null;
}

/**
 * DTO for patching member status only.
 */
export interface PatchMemberStatusDTO {
  id_member: number;
  status: MemberStatus;
}

/**
 * DTO for inviting a user to link to a member account.
 */
export interface PatchMemberInviteUserDTO {
  id_member: number;
  /** Defaults to the email on the member's record; the API refuses when it has none. */
  user_email?: string;
}

/**
 * DTO representing the link status between a member and a user account.
 */
export interface MemberLinkDTO {
  user_email?: string;
  user_id?: number;
  status?: MemberStatus;
  id?: number;
}

export interface MemberLinkQueryDTO {
  /** Whose link to look for. Without it, any account linked or invited to the member. */
  email?: string;
}
