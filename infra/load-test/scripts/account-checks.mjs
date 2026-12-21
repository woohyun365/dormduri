#!/usr/bin/env node
// 운영자 자리에서 도는 읽기 전용 점검 둘. AWS CLI profile은 AWS_PROFILE로 준다. 화면에는 판정과 개수만 나오고 식별자·주소는
// 나오지 않는다. 조회가 하나라도 실패하면 '0'이 아니라 '모름'이고 통과가 아니다.
//   before-run --run <회차 id> --production-instance <운영 RDS 이름>   공인 port가 닫혔고 운영 DB 값이 template과 같은지
//   after-delete --run <회차 id>                                      묶음을 지운 기록이 있고 종류마다 남은 resource가 0인지
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { connect } from 'node:net';
import { fileURLToPath } from 'node:url';
import { parseArgs, promisify } from 'node:util';

import { DATABASE_PARAMETERS, DOCUMENTATION_ADDRESSES, RUN_TAG } from './stack-contract.mjs';

const execute = promisify(execFile);
const RUN_ID = /^[a-z0-9]{6,12}$/u;
export const runName = (runId) => `dormduri-load-test-${runId}`;

/** 회차 resource인지 본다. tag가 회차 id이거나, 이름·연결 대상 어디에든 회차 이름이 있으면 그 회차 것이다. */
export function belongsToRun(item, runId) {
  const tags = [
    ...(item.Tags ?? []),
    ...(item.TagList ?? []),
    ...(item.TagSet ?? []),
    ...(item.tags ?? []),
  ];
  return (
    tags.some((tag) => (tag.Key ?? tag.key) === RUN_TAG && (tag.Value ?? tag.value) === runId) ||
    new RegExp(`${runName(runId)}(?![a-z0-9])`, 'u').test(JSON.stringify(item))
  );
}

// [종류, 명령, 응답에서 목록 꺼내기]. 상태를 거르는 것은 이미 지워져 요금이 없는 것뿐이다.
const RESOURCE_QUERIES = [
  ['CloudFormation 묶음', ['cloudformation', 'describe-stacks'], (r) => r.Stacks],
  ['Lightsail instance', ['lightsail', 'get-instances'], (r) => r.instances],
  ['Lightsail static IP', ['lightsail', 'get-static-ips'], (r) => r.staticIps],
  ['Lightsail snapshot', ['lightsail', 'get-instance-snapshots'], (r) => r.instanceSnapshots],
  ['Lightsail disk', ['lightsail', 'get-disks'], (r) => r.disks],
  ['RDS instance', ['rds', 'describe-db-instances'], (r) => r.DBInstances],
  ['RDS snapshot', ['rds', 'describe-db-snapshots'], (r) => r.DBSnapshots],
  [
    'RDS 자동 백업',
    ['rds', 'describe-db-instance-automated-backups'],
    (r) => r.DBInstanceAutomatedBackups,
  ],
  ['RDS parameter group', ['rds', 'describe-db-parameter-groups'], (r) => r.DBParameterGroups],
  ['RDS subnet group', ['rds', 'describe-db-subnet-groups'], (r) => r.DBSubnetGroups],
  [
    'EC2 instance',
    ['ec2', 'describe-instances'],
    (r) =>
      r.Reservations.flatMap(({ Instances }) => Instances).filter(
        ({ State }) => State.Name !== 'terminated',
      ),
  ],
  ['EC2 volume', ['ec2', 'describe-volumes'], (r) => r.Volumes],
  ['network interface', ['ec2', 'describe-network-interfaces'], (r) => r.NetworkInterfaces],
  ['보안 그룹', ['ec2', 'describe-security-groups'], (r) => r.SecurityGroups],
  ['탄력 IP', ['ec2', 'describe-addresses'], (r) => r.Addresses],
  ['IAM role', ['iam', 'list-roles'], (r) => r.Roles],
  ['IAM instance profile', ['iam', 'list-instance-profiles'], (r) => r.InstanceProfiles],
  [
    'Secrets Manager secret',
    ['secretsmanager', 'list-secrets', '--include-planned-deletion'],
    (r) => r.SecretList,
  ],
  ['log group', ['logs', 'describe-log-groups'], (r) => r.logGroups],
];

/** 종류마다 남은 수. 조회나 해석이 실패한 종류는 null이다. */
export async function countRemaining(runId, call) {
  if (!RUN_ID.test(runId ?? '')) throw new Error('--run is not a run id');
  const counts = [];
  for (const [kind, command, listOf] of RESOURCE_QUERIES) {
    const count = await call(command)
      .then((response) => listOf(response).filter((item) => belongsToRun(item, runId)).length)
      .catch(() => null);
    counts.push({ kind, count });
  }
  return counts;
}

/** 이 계정에 그 회차 묶음을 지운 기록이 있는지. 없으면 0은 다른 계정이나 틀린 회차 id에서 나온 0일 수 있다. 못 읽으면 null이다. */
export async function wasDeleted(runId, call) {
  return call(['cloudformation', 'list-stacks'])
    .then(({ StackSummaries }) =>
      StackSummaries.some(
        ({ StackName, StackStatus }) =>
          StackName === runName(runId) && StackStatus === 'DELETE_COMPLETE',
      ),
    )
    .catch(() => null);
}

export function judgeRemaining(counts, deleted) {
  const unknown = counts.filter(({ count }) => count === null).length;
  const left = counts.filter(({ count }) => count > 0).length;
  if (unknown) return `unknown (${unknown} of ${counts.length} kinds could not be read)`;
  if (left) return `left (${left} of ${counts.length} kinds)`;
  if (deleted === null) return 'unknown (the deleted stacks could not be read)';
  return deleted ? 'zero' : 'unknown (this account has no deleted stack of this run)';
}

/** Lightsail이 답한 port 상태에서 문서용 예약 주소 말고 열린 것이 있는지. */
export function portProblems(portStates) {
  if (!Array.isArray(portStates)) return ['port states could not be read'];
  const problems = portStates
    .filter(({ state }) => state !== 'closed')
    .filter(
      ({ fromPort, toPort, protocol, cidrs, ipv6Cidrs, cidrListAliases }) =>
        fromPort !== 22 ||
        toPort !== 22 ||
        protocol !== 'tcp' ||
        JSON.stringify(cidrs) !== JSON.stringify(DOCUMENTATION_ADDRESSES.Cidrs) ||
        JSON.stringify(ipv6Cidrs) !== JSON.stringify(DOCUMENTATION_ADDRESSES.Ipv6Cidrs) ||
        cidrListAliases?.length,
    )
    .map(({ fromPort, toPort, protocol }) => `${protocol} ${fromPort}-${toPort} is open`);
  return problems;
}

// 운영 instance와 template의 이름이 같은 값. 저장 크기는 운영이 늘었으면 다르게 나온다.
const DATABASE_FIELDS = [
  ['EngineVersion', (value) => value.EngineVersion],
  ['DBInstanceClass', (value) => value.DBInstanceClass],
  ['StorageType', (value) => value.StorageType],
  ['AllocatedStorage', (value) => Number(value.AllocatedStorage)],
  ['MaxAllocatedStorage', (value) => value.MaxAllocatedStorage],
  ['AvailabilityZone', (value) => value.AvailabilityZone],
  ['MultiAZ', (value) => value.MultiAZ],
  ['CACertificateIdentifier', (value) => value.CACertificateIdentifier],
];

/** 운영 RDS의 지금 값이 template과 다른 이름들. */
export function productionProblems(instance, parameters, template) {
  if (!instance || !Array.isArray(parameters)) return ['production values could not be read'];
  const expected = template.Resources.Database.Properties;
  const problems = DATABASE_FIELDS.filter(([, read]) => read(instance) !== read(expected)).map(
    ([name]) => name,
  );
  const actual = Object.fromEntries(
    parameters.map(({ ParameterName, ParameterValue }) => [ParameterName, ParameterValue]),
  );
  for (const name of new Set([...Object.keys(actual), ...Object.keys(DATABASE_PARAMETERS)]))
    if (actual[name] !== DATABASE_PARAMETERS[name]) problems.push(name);
  return problems;
}

async function aws(command) {
  const args = [...command, '--region', 'ap-northeast-2', '--output', 'json', '--no-cli-pager'];
  return JSON.parse(
    (await execute('aws', args, { maxBuffer: 64 * 1024 * 1024, timeout: 120_000 })).stdout,
  );
}

const opens = (host, port) =>
  new Promise((done) => {
    const socket = connect({ host, port });
    const finish = (result) => {
      socket.destroy();
      done(result);
    };
    socket.setTimeout(5_000, () => finish(false));
    socket.on('connect', () => finish(true));
    socket.on('error', () => finish(false));
  });

async function beforeRun(runId, productionInstance) {
  const problems = [];
  const name = runName(runId);
  const states = await aws([
    'lightsail',
    'get-instance-port-states',
    '--instance-name',
    name,
  ]).catch(() => ({}));
  problems.push(...portProblems(states.portStates));
  // 실제로 붙어 본다. 이 자리의 회선이 살아 있어야 닫힘으로 읽는다. IPv6는 위 port 상태로만 본다.
  const instance = await aws(['lightsail', 'get-instance', '--instance-name', name]).catch(
    () => ({}),
  );
  const address = instance.instance?.publicIpAddress;
  if (!address) problems.push('the reference host could not be read');
  else if (!(await opens('aws.amazon.com', 443)))
    problems.push('the control connection from here failed');
  else
    for (const port of [22, 80, 443])
      if (await opens(address, port))
        problems.push(`the reference host accepts ${port} from the internet`);

  const described = await aws([
    'rds',
    'describe-db-instances',
    '--db-instance-identifier',
    productionInstance,
  ]).catch(() => ({}));
  const production = described.DBInstances?.[0];
  const group = production?.DBParameterGroups?.[0]?.DBParameterGroupName;
  const parameters = group
    ? await aws([
        'rds',
        'describe-db-parameters',
        '--db-parameter-group-name',
        group,
        '--source',
        'user',
      ]).catch(() => ({}))
    : {};
  const template = JSON.parse(
    readFileSync(new URL('../stack.template.json', import.meta.url), 'utf8'),
  );
  problems.push(
    ...productionProblems(production, parameters.Parameters, template).map(
      (value) => `production database: ${value}`,
    ),
  );
  return problems;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { run: { type: 'string' }, 'production-instance': { type: 'string' } },
  });
  if (!RUN_ID.test(values.run ?? '')) throw new Error('--run is not a run id');
  if (positionals[0] === 'after-delete') {
    const counts = await countRemaining(values.run, aws);
    for (const { kind, count } of counts) process.stdout.write(`${count ?? '모름'}\t${kind}\n`);
    const verdict = judgeRemaining(counts, await wasDeleted(values.run, aws));
    process.stdout.write(`REMAINING ${verdict} run=${values.run}\n`);
    process.exitCode = verdict === 'zero' ? 0 : 1;
  } else if (positionals[0] === 'before-run' && values['production-instance']) {
    const problems = await beforeRun(values.run, values['production-instance']);
    for (const problem of problems) process.stdout.write(`FAIL ${problem}\n`);
    // 이 줄을 부하 host의 시작 전 점검에 OPERATOR_CHECK로 넘긴다.
    if (!problems.length)
      process.stdout.write(
        `OPERATOR_CHECK run=${values.run} at=${new Date().toISOString()} ports=closed production=same\n`,
      );
    process.exitCode = problems.length ? 1 : 0;
  } else {
    process.stderr.write(
      'usage: account-checks.mjs before-run|after-delete --run <id> [--production-instance <name>]\n',
    );
    process.exitCode = 64;
  }
}
