/**
 * Frontend mirror of the backend audit-action registries:
 *  - crm-backend               (src/modules/audit_log/domain/audit-log.actions.ts)
 *  - allocation-key-generation (core/audit_log/actions.py)
 *  - simulation-key            (core/audit_log/actions.py)
 *  - administrative-document   (core/audit_log/actions.py)
 *  - billing                   (core/audit_log/actions.py)
 *  - live-data                 (core/audit_log/actions.py)
 *  - news-board                (core/audit_log/actions.py)
 * notification-dispatch and document-generation write no audit rows.
 *
 * All of these services write to the same shared `audit_log` table. The list is
 * duplicated deliberately: the registries are not exposed at runtime, and the
 * action <p-select> needs the codes at build time to render the option list.
 * Keep in sync when any of those services adds a new code, and add its label
 * under `AUDIT.ACTIONS` in all four locale files (`audit-actions.spec.ts`
 * enforces the second half). A code missing here still renders, through
 * {@link auditActionLabelKey}'s fallback, but it has no label and no filter
 * option.
 */
export const AUDIT_ACTIONS: readonly string[] = [
  'crm.community_subscription.created',
  'crm.community_subscription.reactivated',
  'crm.community_subscription.unsubscribed',
  'crm.community.created',
  'crm.community.updated',
  'crm.community.deleted',
  'crm.community_member.kicked',
  'crm.community_member.left',
  'crm.community_member.role_updated',
  'crm.document.created',
  'crm.document.deleted',
  'crm.manager_invitation.created',
  'crm.manager_invitation.deleted',
  'crm.manager_invitation.accepted',
  'crm.manager_invitation.refused',
  'crm.member_invitation.created',
  'crm.member_invitation.deleted',
  'crm.member_invitation.accepted',
  'crm.member_invitation.refused',
  'crm.allocation_key.created',
  'crm.allocation_key.updated',
  'crm.allocation_key.deleted',
  'crm.member.created',
  'crm.member.updated',
  'crm.member.deleted',
  'crm.member_user_link.invited',
  'crm.member_user_link.deleted',
  'crm.meter.created',
  'crm.meter.updated',
  'crm.meter.deleted',
  'crm.meter_data.created',
  'crm.meter_data.updated',
  'crm.meter_data.deleted',
  'crm.meter_data.deactivated',
  'crm.sharing_operation.created',
  'crm.sharing_operation.updated',
  'crm.sharing_operation.deleted',
  'crm.sharing_operation_key.created',
  'crm.sharing_operation_key.approved',
  'crm.sharing_operation_key.rejected',
  'crm.sharing_op_consumption.uploaded',
  'crm.address.geocode_backfill',
  'crm.export_job.requested',
  'crm.export_job.download_url_issued',
  'crm.export_job.expired',
  'crm.export_job.failed',
  // allocation-key-generation service
  'allocation_key_generation.generation.created',
  'allocation_key_generation.generation.queue_failed',
  'allocation_key_generation.generation.succeeded',
  'allocation_key_generation.generation.failed',
  'allocation_key_generation.generation.deleted',
  'allocation_key_generation.allocation_key.saved',
  'allocation_key_generation.allocation_key_generated.deleted',
  // simulation-key service
  'simulation_key.simulation.created',
  'simulation_key.simulation.queue_failed',
  'simulation_key.simulation.succeeded',
  'simulation_key.simulation.failed',
  'simulation_key.simulation.deleted',
  // administrative-document service
  'administrative_document.dossier.created',
  'administrative_document.dossier.updated',
  'administrative_document.dossier.status_changed',
  'administrative_document.document.created',
  'administrative_document.document.status_changed',
  'administrative_document.document_version.added',
  'administrative_document.document.generation_requested',
  'administrative_document.document.rendered',
  'administrative_document.document.render_failed',
  'administrative_document.deadline.created',
  'administrative_document.deadline.resolved',
  'administrative_document.deadline.missed',
  'administrative_document.deadline.reminded',
  'administrative_document.template.saved',
  'administrative_document.deadline_rule.saved',
  'administrative_document.regulatory_effect.applied',
  'administrative_document.baseline.confirmed',
  'administrative_document.change.deferred',
  'administrative_document.change.deferral_carried',
  'administrative_document.change.deferral_lost',
  'administrative_document.change.excluded',
  // billing service
  'billing.run.created',
  'billing.run.queue_failed',
  'billing.run.computed',
  'billing.run.failed',
  'billing.invoice.issued',
  'billing.invoice.render_requested',
  'billing.invoice.rendered',
  'billing.invoice.render_failed',
  'billing.invoice.pdf_deleted',
  'billing.invoice.sent',
  'billing.invoice.paid',
  'billing.invoice.overdue',
  'billing.invoice.credited',
  'billing.payment.registered',
  // live-data service
  'live_data.device.created',
  'live_data.device.token_issued',
  'live_data.device.revoked',
  'live_data.device.enrolled',
  'live_data.settings.updated',
  // news-board service
  'news.post.created',
  'news.post.updated',
  'news.post.deleted',
  'news.vote.cast',
  'news.vote.retracted',
] as const;

const KNOWN_ACTIONS: ReadonlySet<string> = new Set(AUDIT_ACTIONS);

/**
 * i18n key for an audit action code. The backend stores `action` as a free-form
 * varchar and any annexe can add a code without touching this repository, so an
 * unknown code maps to `AUDIT.UNKNOWN_ACTION` (interpolate `{ code }`) instead of
 * rendering the raw `AUDIT.ACTIONS.<code>` path.
 */
export function auditActionLabelKey(code: string): string {
  return KNOWN_ACTIONS.has(code) ? `AUDIT.ACTIONS.${code}` : 'AUDIT.UNKNOWN_ACTION';
}
