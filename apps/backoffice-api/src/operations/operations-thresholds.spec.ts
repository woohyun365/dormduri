import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { OPERATIONS_THRESHOLDS } from './operations-thresholds.js';

// The rule file is an Nx input of this test target (package.json), so a rule change reruns it.
const RULES = fileURLToPath(
  new URL(
    '../../../../infra/observability/prometheus/rules/operations-alerts.yml',
    import.meta.url,
  ),
);

/** `- alert: Name` blocks of the rule file, by name. */
function alertBlocks(source: string): Map<string, string> {
  const blocks = new Map<string, string>();
  for (const block of source.split(/^\s+- alert: /mu).slice(1)) {
    const [name = '', ...rest] = block.split('\n');
    blocks.set(name.trim(), rest.join('\n'));
  }
  return blocks;
}

describe('operations thresholds', () => {
  const blocks = alertBlocks(readFileSync(RULES, 'utf8'));
  const exprOf = (alert: string) => {
    const block = blocks.get(alert);
    if (block === undefined) throw new Error(`no rule ${alert}`);
    return block.slice(0, block.indexOf('for:'));
  };

  it('uses the overview constants as the alert rule thresholds', () => {
    expect(exprOf('SupportTicketWaitExceeded')).toMatch(
      new RegExp(`\\) > ${OPERATIONS_THRESHOLDS.supportTicketWaitSeconds}\\s*$`, 'u'),
    );
    expect(exprOf('ReportCaseWaitExceeded')).toMatch(
      new RegExp(`\\) > ${OPERATIONS_THRESHOLDS.reportCaseWaitSeconds}\\s*$`, 'u'),
    );
    expect(exprOf('HighRiskReportWaitExceeded')).toMatch(
      new RegExp(`\\) > ${OPERATIONS_THRESHOLDS.highRiskReportWaitSeconds}\\s*$`, 'u'),
    );
    expect(exprOf('HighRiskReportUnreviewed')).toMatch(
      new RegExp(`\\) > ${OPERATIONS_THRESHOLDS.highRiskReportUnreviewedAbove}\\s*$`, 'u'),
    );
    expect(exprOf('SupportPrivacyRequestDueSoon')).toMatch(
      new RegExp(`\\) < ${OPERATIONS_THRESHOLDS.privacyRequestDueSoonSeconds}\\s*$`, 'u'),
    );
    const window = `offset ${OPERATIONS_THRESHOLDS.highRiskReportAddedWindowSeconds / 60}m`;
    expect(exprOf('HighRiskReportAdded').split(window)).toHaveLength(3);
  });

  it('reads the high-risk lines only where the threshold is about high-risk reports', () => {
    for (const alert of [
      'HighRiskReportUnreviewed',
      'HighRiskReportAdded',
      'HighRiskReportWaitExceeded',
    ]) {
      expect(exprOf(alert), alert).toContain('risk_tier="high"');
    }
    expect(exprOf('ReportCaseWaitExceeded')).not.toContain('risk_tier');
  });
});
