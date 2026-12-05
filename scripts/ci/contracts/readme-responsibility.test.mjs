import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';

const repoRoot = resolve(import.meta.dirname, '../../..');
const read = (path) => readFileSync(resolve(repoRoot, path), 'utf8');

test('docs, infrastructure and repository scripts expose one root responsibility index each', () => {
  for (const path of ['docs/README.md', 'infra/README.md', 'scripts/README.md']) {
    assert.equal(existsSync(resolve(repoRoot, path)), true, `${path} is missing`);
  }
});

test('deploy assets own runtime candidates while local rehearsal remains a separate owner', () => {
  const deploy = read('infra/user-host/README.md');

  assert.match(deploy, /runtime candidate/u);
  assert.match(deploy, /infra\/rehearsal\/README\.md/u);
  assert.doesNotMatch(deploy, /local container rehearsal[^\n]*소유/u);
});

test('database and observability READMEs link procedures to their lifecycle runbook owners', () => {
  const database = read('infra/database/README.md');
  const observability = read('infra/observability/README.md');

  assert.match(database, /operator script/u);
  assert.match(database, /infra\/database\/runbooks\/backup-restore\.md/u);
  assert.match(observability, /configuration asset/u);
  assert.match(observability, /infra\/observability\/runbooks\/production-stack\.md/u);
  assert.match(observability, /infra\/rehearsal\/README\.md/u);
});

test('documentation and provider checklist indexes explain their non-overlapping boundaries', () => {
  const docsRunbooks = read('docs/runbooks/README.md');
  const observabilityRunbooks = read('docs/runbooks/observability/README.md');
  const aws = read('infra/aws/README.md');

  assert.match(docsRunbooks, /infra\/release\/runbooks/u);
  assert.match(observabilityRunbooks, /제품·서비스/u);
  assert.match(observabilityRunbooks, /infra\/observability\/runbooks/u);
  assert.match(aws, /release-gated/u);
  assert.match(aws, /실제 target evidence/u);
});

test('human-facing agentic engineering methodology is discoverable without becoming an instruction owner', () => {
  const development = read('docs/development/README.md');
  const methodology = read('docs/evidence/agent-workflows/agentic-engineering-methodology.md');
  const rootReadme = read('README.md');

  assert.match(development, /agentic-engineering-methodology\.md/u);
  assert.match(rootReadme, /agentic-engineering-methodology\.md/u);
  for (const concept of [
    'Agentic Programming',
    'Harness Engineering',
    'Context Engineering',
    'Policy-first',
    'Contract-driven',
    'Evidence-driven',
    'Human-governed',
    'Full SDD',
    'Autonomous Software Factory',
    'Vibe Coding',
  ]) {
    assert.match(methodology, new RegExp(concept, 'u'));
  }
  assert.match(methodology, /human-to-human/u);
  assert.match(methodology, /AGENTS\.md.*instruction owner/u);
  assert.doesNotMatch(methodology, /\bPhase\s+\d+(?:[.-]\d+)?\b/u);
});

test('server cost documentation is indexed and keeps billing identifiers out of the repository', () => {
  // The operating environment and server cost documents are sections of the infra README.
  const docs = read('docs/README.md');
  const infra = read('infra/README.md');
  const section = (heading) => {
    const start = infra.indexOf(`\n${heading}\n`);
    assert.ok(start >= 0, `infra/README.md has ${heading}`);
    const rest = infra.slice(start + heading.length + 2);
    const level = heading.indexOf(' ');
    const next = rest.search(new RegExp(`^#{1,${level}} `, 'mu'));
    return next === -1 ? rest : rest.slice(0, next);
  };
  const deploy = section('## 운영 환경과 비용');
  const serverCosts = section('### Server costs');

  assert.match(docs, /\]\(\.\.\/infra\/README\.md#운영-환경과-비용\)/u);
  assert.match(deploy, /\]\(#server-costs\)/u);
  assert.match(serverCosts, /Card number.*commit하지 않습니다/su);
  assert.doesNotMatch(
    serverCosts,
    /(?:card number|invoice ID|billing address|tax identifier|credential value)\s*[:=]\s*\S+/iu,
  );
});
