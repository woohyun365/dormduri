import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'vitest';

import {
  belongsToRun,
  countRemaining,
  hostBurst,
  judgeBurst,
  judgeRemaining,
  portProblems,
  productionProblems,
  wasDeleted,
} from './account-checks.mjs';
import { DATABASE_PARAMETERS } from './stack-contract.mjs';

const EMPTY = {
  'list-stacks': {
    StackSummaries: [{ StackName: 'dormduri-load-test-run001', StackStatus: 'DELETE_COMPLETE' }],
  },
  'describe-stacks': { Stacks: [] },
  'get-instances': { instances: [] },
  'get-static-ips': { staticIps: [] },
  'get-instance-snapshots': { instanceSnapshots: [] },
  'get-disks': { disks: [] },
  'describe-db-instances': { DBInstances: [] },
  'describe-db-snapshots': { DBSnapshots: [] },
  'describe-db-instance-automated-backups': { DBInstanceAutomatedBackups: [] },
  'describe-db-parameter-groups': { DBParameterGroups: [] },
  'describe-db-subnet-groups': { DBSubnetGroups: [] },
  'describe-instances': { Reservations: [] },
  'describe-volumes': { Volumes: [] },
  'describe-network-interfaces': { NetworkInterfaces: [] },
  'describe-security-groups': { SecurityGroups: [] },
  'describe-addresses': { Addresses: [] },
  'list-roles': { Roles: [] },
  'list-instance-profiles': { InstanceProfiles: [] },
  'list-secrets': { SecretList: [] },
  'describe-log-groups': { logGroups: [] },
};
const account =
  (changes = {}) =>
  async ([, operation]) => {
    const response = { ...EMPTY, ...changes }[operation];
    if (response instanceof Error) throw response;
    return response;
  };
const remaining = async (changes) => {
  const counts = await countRemaining('run001', account(changes));
  return [
    judgeRemaining(counts, await wasDeleted('run001', account(changes))),
    counts.filter(({ count }) => count !== 0).map(({ kind }) => kind),
  ];
};
const TAGS = [{ Key: 'dormduri-load-test', Value: 'run001' }];

test('an empty account has nothing left', async () => {
  assert.deepEqual(await remaining(), ['zero', []]);
});

test('a query that fails is unknown, never zero', async () => {
  assert.deepEqual(await remaining({ 'describe-volumes': new Error('AccessDenied') }), [
    'unknown (1 of 19 kinds could not be read)',
    ['EC2 volume'],
  ]);
  // 모양이 다른 응답도 읽은 것이 아니다.
  assert.deepEqual((await remaining({ 'list-secrets': {} }))[1], ['Secrets Manager secret']);
});

test('zero needs the record of the deleted stack in this account', async () => {
  const summaries = (StackName, StackStatus) => ({
    'list-stacks': { StackSummaries: [{ StackName, StackStatus }] },
  });
  const missing = 'unknown (this account has no deleted stack of this run)';
  assert.equal((await remaining({ 'list-stacks': { StackSummaries: [] } }))[0], missing);
  assert.equal(
    (await remaining(summaries('dormduri-load-test-run002', 'DELETE_COMPLETE')))[0],
    missing,
  );
  assert.equal(
    (await remaining(summaries('dormduri-load-test-run001', 'DELETE_FAILED')))[0],
    missing,
  );
  assert.equal(
    (await remaining({ 'list-stacks': new Error('AccessDenied') }))[0],
    'unknown (the deleted stacks could not be read)',
  );
});

test('leftovers are found by tag, by name and by what they point to', async () => {
  const [verdict, kinds] = await remaining({
    'describe-volumes': { Volumes: [{ VolumeId: 'v', Tags: TAGS }] },
    'describe-db-snapshots': {
      DBSnapshots: [
        { DBSnapshotIdentifier: 'final', DBInstanceIdentifier: 'dormduri-load-test-run001' },
      ],
    },
    'list-roles': { Roles: [{ RoleName: 'dormduri-load-test-run001' }] },
    'describe-log-groups': {
      logGroups: [{ logGroupName: '/aws/rds/instance/dormduri-load-test-run001/postgresql' }],
    },
  });
  assert.equal(verdict, 'left (4 of 19 kinds)');
  assert.deepEqual(kinds, ['RDS snapshot', 'EC2 volume', 'IAM role', 'log group']);
});

test('a terminated instance and another run do not count', async () => {
  const instance = (name) => ({ State: { Name: name }, Tags: TAGS });
  assert.equal(
    (
      await remaining({
        'describe-instances': { Reservations: [{ Instances: [instance('terminated')] }] },
      })
    )[0],
    'zero',
  );
  assert.equal(
    (
      await remaining({
        'describe-instances': { Reservations: [{ Instances: [instance('stopping')] }] },
      })
    )[0],
    'left (1 of 19 kinds)',
  );
  assert.equal(belongsToRun({ name: 'dormduri-load-test-run0012' }, 'run001'), false);
  assert.equal(
    belongsToRun({ Tags: [{ Key: 'dormduri-load-test', Value: 'run002' }] }, 'run001'),
    false,
  );
});

test('the run id is checked before any query', async () => {
  await assert.rejects(countRemaining('', account()));
});

const CLOSED = {
  fromPort: 22,
  toPort: 22,
  protocol: 'tcp',
  state: 'open',
  cidrs: ['192.0.2.1/32'],
  ipv6Cidrs: ['2001:db8::1/128'],
};

test('only the documentation address may be open', () => {
  assert.deepEqual(portProblems([CLOSED]), []);
  assert.deepEqual(
    portProblems([CLOSED, { ...CLOSED, fromPort: 80, toPort: 80, cidrs: ['0.0.0.0/0'] }]),
    ['tcp 80-80 is open'],
  );
  assert.deepEqual(portProblems([{ ...CLOSED, ipv6Cidrs: ['::/0'] }]), ['tcp 22-22 is open']);
  assert.deepEqual(portProblems([{ ...CLOSED, fromPort: 0 }]), ['tcp 0-22 is open']);
  assert.deepEqual(portProblems([{ ...CLOSED, toPort: 65535 }]), ['tcp 22-65535 is open']);
  assert.deepEqual(portProblems([{ ...CLOSED, cidrListAliases: ['lightsail-connect'] }]), [
    'tcp 22-22 is open',
  ]);
  assert.deepEqual(portProblems(undefined), ['port states could not be read']);
});

const NOW = Date.parse('2026-12-28T00:07:00Z');
const point = (minutesAgo, average) => ({
  timestamp: new Date(NOW - minutesAgo * 60_000).toISOString(),
  average,
});

test('the newest burst decides whether the load may start', () => {
  assert.equal(judgeBurst([point(7, 55), point(12, 90)], NOW), 'enough 55.0%');
  assert.equal(judgeBurst([point(12, 90), point(7, 54.9)], NOW), 'short 54.9% of 55%');
});

test('a burst that is missing or old is unknown, not enough', () => {
  for (const points of [undefined, [], [point(7, undefined)], [point(21, 80)], [point(-1, 80)]])
    assert.match(judgeBurst(points, NOW), /^unknown/u);
});

test('the burst is asked for this run from a five minute boundary', async () => {
  const asked = [];
  const call = async (command) => {
    asked.push(command);
    return { metricData: [point(7, 80)] };
  };
  assert.equal(await hostBurst('run001', call, NOW), 'enough 80.0%');
  const value = (name) => asked[0][asked[0].indexOf(name) + 1];
  assert.equal(value('--instance-name'), 'dormduri-load-test-run001');
  assert.equal(value('--metric-name'), 'BurstCapacityPercentage');
  assert.equal(value('--start-time'), '2026-12-27T23:35:00.000Z');
  const refused = async () => Promise.reject(new Error('AccessDenied'));
  assert.equal(await hostBurst('run001', refused, NOW), 'unknown (the metric could not be read)');
});

test('a production database that moved away from the template is named', () => {
  const template = JSON.parse(
    readFileSync(new URL('../stack.template.json', import.meta.url), 'utf8'),
  );
  const instance = { ...template.Resources.Database.Properties, AllocatedStorage: 20 };
  const parameters = Object.entries(DATABASE_PARAMETERS).map(([ParameterName, ParameterValue]) => ({
    ParameterName,
    ParameterValue,
  }));
  assert.deepEqual(productionProblems(instance, parameters, template), []);
  assert.deepEqual(
    productionProblems(
      { ...instance, EngineVersion: '18.7', AllocatedStorage: 25 },
      parameters,
      template,
    ),
    ['EngineVersion', 'AllocatedStorage'],
  );
  assert.deepEqual(
    productionProblems(
      instance,
      [...parameters.slice(1), { ParameterName: 'work_mem', ParameterValue: '1' }],
      template,
    ),
    ['work_mem', parameters[0].ParameterName],
  );
  assert.deepEqual(productionProblems(undefined, parameters, template), [
    'production values could not be read',
  ]);
});
