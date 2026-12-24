/**
 * The browser build's entry (build.mjs bundles it into audit.js, global
 * AnsvisorAudit): Site Audit's own rules through the offline audit package,
 * so the extension keeps no copy of them.
 */
export { auditHtml } from '../../../packages/audit/index.js';
export { signalsByKey } from '../../../server/src/lib/audit/rubric.js';
