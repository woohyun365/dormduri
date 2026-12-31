// Types of the retention catalogue: for every Prisma model and every place outside the database, what is kept, for how
// long, why, who removes it and with which database role. Pure types; the architecture test
// (test/architecture/domains/compliance/retention-catalogue.spec.ts) checks the rows against the schema, the role grant matrix,
// the policy table (docs/policies/data-retention.md) and the privacy policy draft.
import type { Prisma } from '@repo/database/client';
import type { ArchiveJobTarget } from '@repo/database/enums';

export type RetentionModelName = Prisma.ModelName;

/** The groups of the retention survey: each model belongs to exactly one. */
export type RetentionGroupId =
  | 'G01'
  | 'G02'
  | 'G03'
  | 'G04'
  | 'G05'
  | 'G06'
  | 'G07'
  | 'G08'
  | 'G09'
  | 'G10'
  | 'G11'
  | 'G12'
  | 'G13'
  | 'G14'
  | 'G15'
  | 'G16'
  | 'G17'
  | 'G18'
  | 'G19'
  | 'G20'
  | 'G22'
  | 'G23'
  | 'G24'
  | 'G25'
  | 'G26';

/** Database group roles (packages/database/prisma/role-grants/role-grant-matrix.csv). */
export type RetentionDatabaseRole =
  'app_runtime' | 'retention_worker' | 'backoffice_runtime' | 'backoffice_retention';

export type RetentionPrivilege = 'SELECT' | 'INSERT' | 'UPDATE' | 'DELETE';

/**
 * A row of data-retention.md: a numbered row of the summary table (`#4`) or a rule id (`DR-R11`). A numbered row
 * that carries a rule id is cited by the rule id.
 */
export type RetentionPolicyRowId = `#${number}` | `DR-R${number}`;

/**
 * - `deidentify`: values are replaced by de-identified values and the row stays.
 * - `delete`: the row is deleted.
 * - `vault`: the original values move to the restricted vault and the row is reduced.
 * - `cascade`: the row goes with its parent row (foreign key `onDelete: Cascade`).
 */
export type RetentionAction = 'deidentify' | 'delete' | 'vault' | 'cascade';

export type RetentionPeriod =
  | { readonly kind: 'days'; readonly days: number }
  | { readonly kind: 'immediate' }
  /** Until the latest unreleased hold ends (`disposeAfter`). */
  | { readonly kind: 'hold' }
  | { readonly kind: 'season-end' }
  | { readonly kind: 'with-parent' }
  /** The period is owned by another app's or library's settings (the backoffice API, the Socket.IO adapter). */
  | { readonly kind: 'app-setting'; readonly owner: string };

export type RetentionEvent = 'account-withdrawal' | 'mail-sent' | 'notification-published';

/**
 * What a disposal query selects by.
 * - `column`: the clock column. The query uses an index that starts with it, or the row says why not.
 * - `event`: a product command (withdrawal) handles the rows of one account by key.
 * - `parent`: the parent row decides.
 * - `condition`: a condition that is not a clock (no hold or report points at the row).
 */
export type RetentionBasis =
  | {
      readonly kind: 'column';
      readonly column: string;
      readonly index: 'leading' | { readonly exception: string };
    }
  | { readonly kind: 'event'; readonly event: RetentionEvent }
  | { readonly kind: 'parent'; readonly parent: RetentionModelName }
  | { readonly kind: 'condition'; readonly description: string };

/** Disposal tasks of the user API retention sweep. */
export type RetentionTaskName =
  | 'retained-identity-anchor'
  | 'detached-archive-job'
  | 'retained-vault-object'
  | 'retention-case'
  | 'retention-access-log'
  | 'registration-block'
  | 'account-carryover'
  | 'data-disposal-record'
  | 'auth-expired-session'
  | 'auth-verification-code'
  | 'auth-verification-request-log'
  | 'auth-login-attempt'
  | 'auth-security-event'
  | 'auth-verification-mail'
  | 'auth-realtime-ticket'
  | 'support-ticket'
  | 'support-incident-ticket'
  | 'report-case'
  | 'sanction'
  | 'content-measure'
  | 'user-block'
  | 'user-notification'
  | 'member-feedback'
  | 'member-feedback-note'
  | 'product-metrics'
  | 'signup-attributions'
  | 'user-account';

/** Work issues of the disposal code that does not exist yet. */
export type RetentionWorkIssue = 1219;

interface RetentionGrantNeed {
  readonly role: RetentionDatabaseRole;
  /** Privileges the role needs on this model's table. */
  readonly privileges: readonly RetentionPrivilege[];
}

export type RetentionExecution =
  | ({ readonly kind: 'sweep-task'; readonly task: RetentionTaskName } & RetentionGrantNeed)
  /** The account deletion transaction (account-lifecycle). */
  | ({ readonly kind: 'withdrawal' } & RetentionGrantNeed)
  /** A deletion archive job moves the values to the vault. */
  | ({ readonly kind: 'archive-job'; readonly target: ArchiveJobTarget } & RetentionGrantNeed)
  /** A dispatcher of the owning module removes the rows after delivery. */
  | ({ readonly kind: 'dispatcher'; readonly owner: string } & RetentionGrantNeed)
  /** A backoffice API step; its period is the backoffice API setting. */
  | ({
      readonly kind: 'backoffice';
      readonly step: string;
      readonly sqlFile: string | null;
    } & RetentionGrantNeed)
  | { readonly kind: 'cascade'; readonly parent: RetentionModelName }
  /** No disposal code yet: the work issue that adds it and the event that starts the first deadline. */
  | ({
      readonly kind: 'none-yet';
      readonly issue: RetentionWorkIssue;
      readonly firstDeadline: string;
    } & RetentionGrantNeed);

/** Rows a disposal query leaves until the reason ends. */
export type RetentionException =
  'open-report' | 'active-sanction' | 'legal-hold' | 'linked-records';

export interface RetentionRule {
  /** Which rows of the model the rule covers. */
  readonly scope: string;
  readonly basis: RetentionBasis;
  readonly period: RetentionPeriod;
  readonly action: RetentionAction;
  readonly execution: RetentionExecution;
  readonly exceptions?: readonly RetentionException[];
}

export interface RetentionModelEntry {
  readonly group: RetentionGroupId;
  readonly personalData: boolean;
  readonly policyRows: readonly RetentionPolicyRowId[];
  /** Row names of the privacy policy retention table (제2조 주요 보유기간과 파기 기준). */
  readonly privacyPolicyRows: readonly string[];
  readonly rules: readonly RetentionRule[];
  /** Why a model without personal data has no rule. */
  readonly noRuleReason?: string;
}

export interface RetentionOutsideDatabaseEntry {
  readonly place: string;
  readonly personalData: boolean;
  readonly policyRows: readonly RetentionPolicyRowId[];
  readonly privacyPolicyRows: readonly string[];
  readonly removal: string;
  readonly basis: string;
  /** Set when nothing removes it yet: who adds the removal. */
  readonly openWith?: string;
}
