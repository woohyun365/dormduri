import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { PassThrough, Readable } from 'node:stream';
import { pathToFileURL } from 'node:url';
import test from 'node:test';

// The identifier mask for the output of cloud and SaaS CLIs an agent runs (agent-execution-contract.md "Untrusted input
// and destructive boundaries"): each identifier form is found in its own context and replaced by `[masked:<kind>]`;
// public values, times, hashes and UUIDs without such a context stay as they are.
const root = resolve(import.meta.dirname, '../../../..');
const MODULE = join(root, 'scripts/agents/common/identifier-mask.mjs');
const DISPATCHER = join(root, 'scripts/htyc.mjs');
const load = () => import(pathToFileURL(MODULE).href);

// IAM unique IDs are put together here so that no tracked line holds a key-shaped literal. An access key ID is its prefix
// and 16 characters and other unique IDs are longer, so 16 is the shortest that is masked.
const uniqueId = (prefix, length = 16) => prefix + 'EXAMPLE0ID123456789XYZ'.slice(0, length);
const UNIQUE_ID_PREFIXES = [
  'ABIA',
  'ACCA',
  'AGPA',
  'AIDA',
  'AIPA',
  'AKIA',
  'ANPA',
  'ANVA',
  'APKA',
  'AROA',
  'ASCA',
  'ASIA',
];

// [input line, masked line] for each form the execution contract bullet lists.
const MASKED = [
  ['    "Account": "111122223333",', '    "Account": "[masked:account-id]",'],
  ['AWS_ACCOUNT_ID=111122223333', 'AWS_ACCOUNT_ID=[masked:account-id]'],
  ['"OwnerId": "111122223333"', '"OwnerId": "[masked:account-id]"'],
  ['Account ID: 1111-2222-3333', 'Account ID: [masked:account-id]'],
  ['--account-id 111122223333', '--account-id [masked:account-id]'],
  ['AccountId      111122223333', 'AccountId      [masked:account-id]'],
  // A key counts by the words in its name, with any words before or after them and in any notation (Owner choice at the
  // round 3 quality stop): `account`, `owner`, `registry id`, `user id`, `support code`, `activation code`, `activation id`.
  ['PROD_AWS_ACCOUNT_ID=111122223333', 'PROD_AWS_ACCOUNT_ID=[masked:account-id]'],
  ['CDK_DEFAULT_ACCOUNT=111122223333', 'CDK_DEFAULT_ACCOUNT=[masked:account-id]'],
  ['TF_VAR_account_id=111122223333', 'TF_VAR_account_id=[masked:account-id]'],
  ['"target_aws_account_id": "111122223333",', '"target_aws_account_id": "[masked:account-id]",'],
  ['AWS_ACCOUNT_ID_PROD=111122223333', 'AWS_ACCOUNT_ID_PROD=[masked:account-id]'],
  ['aws.account.id=111122223333', 'aws.account.id=[masked:account-id]'],
  ['"aws:SourceAccount": "111122223333"', '"aws:SourceAccount": "[masked:account-id]"'],
  [
    'ORG_TARGET_ACCOUNT_IDS=111122223333,444455556666',
    'ORG_TARGET_ACCOUNT_IDS=[masked:account-id],[masked:account-id]',
  ],
  ['SSM_ACTIVATION_CODE=Xb1EXAMPLEcode0123', 'SSM_ACTIVATION_CODE=[masked:activation]'],
  ['ssmActivationCode: Xb1EXAMPLEcode0123', 'ssmActivationCode: [masked:activation]'],
  // A spaced key takes its second word after one space.
  ['User ID: 111122223333', 'User ID: [masked:account-id]'],
  ['Registry ID 111122223333', 'Registry ID [masked:account-id]'],
  [
    'Support Code: 111122223333/i-0123456789abcdef0',
    'Support Code: [masked:account-id]/[masked:instance-id]',
  ],
  [
    'Account IDs: 111122223333, 444455556666',
    'Account IDs: [masked:account-id], [masked:account-id]',
  ],
  ['Activation Code: Xb1EXAMPLEcode0123', 'Activation Code: [masked:activation]'],
  ['"registryId": "111122223333"', '"registryId": "[masked:account-id]"'],
  // AWS CLI table rows put the key and the value in `|` cells.
  [
    '|  OwnerId              |  111122223333   |',
    '|  OwnerId              |  [masked:account-id]   |',
  ],
  ['|  ActivationCode  |  Xb1EXAMPLEcode0123  |', '|  ActivationCode  |  [masked:activation]  |'],
  [
    "The repository with name 'web' does not exist in the registry with id '111122223333'",
    "The repository with name 'web' does not exist in the registry with id '[masked:account-id]'",
  ],
  ['    "UserId": "111122223333",', '    "UserId": "[masked:account-id]",'],
  [
    '"AccountIds": ["111122223333", "444455556666"]',
    '"AccountIds": ["[masked:account-id]", "[masked:account-id]"]',
  ],
  ['"AccountIds": "111122223333"', '"AccountIds": "[masked:account-id]"'],
  [
    '--account-ids 111122223333 444455556666',
    '--account-ids [masked:account-id] [masked:account-id]',
  ],
  [
    'AWS_ACCOUNT_IDS=111122223333,444455556666',
    'AWS_ACCOUNT_IDS=[masked:account-id],[masked:account-id]',
  ],
  // The list ends the AccountIds context; a value after it keeps its own rules.
  [
    '{"AccountIds": ["111122223333"], "NextToken": "123456789012"}',
    '{"AccountIds": ["[masked:account-id]"], "NextToken": "123456789012"}',
  ],
  // A JSON-encoded string field (CloudTrail `lookup-events` `CloudTrailEvent`, a CloudWatch Logs message) escapes the
  // quotes around its keys and values.
  [
    '"CloudTrailEvent": "{\\"accountId\\":\\"111122223333\\",\\"recipientAccountId\\":\\"111122223333\\"}",',
    '"CloudTrailEvent": "{\\"accountId\\":\\"[masked:account-id]\\",\\"recipientAccountId\\":\\"[masked:account-id]\\"}",',
  ],
  ['{\\"AccountIds\\":[\\"111122223333\\"]}', '{\\"AccountIds\\":[\\"[masked:account-id]\\"]}'],
  // An AWS log delivery key (also under an organization ID) and a log file or stream name hold the account ID.
  [
    'AWSLogs/111122223333/CloudTrail/ap-northeast-2/2026/12/05/111122223333_CloudTrail_ap-northeast-2_20261205T1000Z_AbCd.json.gz',
    'AWSLogs/[masked:account-id]/CloudTrail/ap-northeast-2/2026/12/05/[masked:account-id]_CloudTrail_ap-northeast-2_20261205T1000Z_AbCd.json.gz',
  ],
  [
    's3://trail-bucket/AWSLogs/o-exampleorg/111122223333/CloudTrail-Digest/us-east-1/2026/12/05/111122223333_CloudTrail-Digest_us-east-1_trail_us-east-1_20261205T100000Z.json.gz',
    's3://trail-bucket/AWSLogs/o-exampleorg/[masked:account-id]/CloudTrail-Digest/us-east-1/2026/12/05/[masked:account-id]_CloudTrail-Digest_us-east-1_trail_us-east-1_20261205T100000Z.json.gz',
  ],
  [
    '"logStreamName": "111122223333_CloudTrail_ap-northeast-2",',
    '"logStreamName": "[masked:account-id]_CloudTrail_ap-northeast-2",',
  ],
  [
    'flow 111122223333_vpcflowlogs_ap-northeast-2_fl-0123456789abcdef0_20261205T1000Z_hash.log.gz',
    'flow [masked:account-id]_vpcflowlogs_ap-northeast-2_fl-0123456789abcdef0_20261205T1000Z_hash.log.gz',
  ],
  [
    '"supportCode": "111122223333/i-0123456789abcdef0"',
    '"supportCode": "[masked:account-id]/[masked:instance-id]"',
  ],
  [
    '"repositoryUri": "111122223333.dkr.ecr.ap-northeast-2.amazonaws.com/web"',
    '"repositoryUri": "[masked:account-id].dkr.ecr.ap-northeast-2.amazonaws.com/web"',
  ],
  [
    'dual-stack 111122223333.dkr-ecr.ap-northeast-2.on.aws/web',
    'dual-stack [masked:account-id].dkr-ecr.ap-northeast-2.on.aws/web',
  ],
  [
    'sign in at https://111122223333.signin.aws.amazon.com/console',
    'sign in at https://[masked:account-id].signin.aws.amazon.com/console',
  ],
  // An account alias label is masked even when it holds a region name.
  [
    'https://team-ap-northeast-2.signin.aws.amazon.com/console',
    'https://[masked:account-id].signin.aws.amazon.com/console',
  ],
  [
    'https://eu-west-1-prod.signin.aws.amazon.com/console',
    'https://[masked:account-id].signin.aws.amazon.com/console',
  ],
  [
    '"Arn": "arn:aws:sts::111122223333:assumed-role/AWSReservedSSO_ReadOnly_0123456789abcdef/user@example.com"',
    '"Arn": "[masked:arn]"',
  ],
  ['on resource: arn:aws:s3:::example-bucket.', 'on resource: [masked:arn].'],
  ['see arn:aws:s3:::example-bucket...', 'see [masked:arn]...'],
  ['(arn:aws:iam::111122223333:role/deploy)', '([masked:arn])'],
  [
    '"RoleName": "AWSReservedSSO_AdministratorAccess_0123456789abcdef"',
    '"RoleName": "[masked:sso-role]"',
  ],
  ['role AWSReservedSSO_ReadOnly_0123456789abcdef/user, then', 'role [masked:sso-role], then'],
  [`"UserId": "${uniqueId('AIDA')}"`, '"UserId": "[masked:aws-unique-id]"'],
  [`"AccessKeyId": "${uniqueId('ASIA')}",`, '"AccessKeyId": "[masked:aws-unique-id]",'],
  [
    `"AssumedRoleId": "${uniqueId('AROA')}:user@example.com"`,
    '"AssumedRoleId": "[masked:aws-unique-id]"',
  ],
  ['"InstanceId": "i-0123456789abcdef0"', '"InstanceId": "[masked:instance-id]"'],
  ['"InstanceId": "i-0a1b2c3d"', '"InstanceId": "[masked:instance-id]"'],
  ['managed node mi-0123456789abcdef0 is online', 'managed node [masked:instance-id] is online'],
  ['"ActivationCode": "Xb1+EXAMPLEcode/0123"', '"ActivationCode": "[masked:activation]"'],
  [
    '"ActivationId": "4c1e2f3a-0b9d-4e8f-a7c6-5d4e3f2a1b0c"',
    '"ActivationId": "[masked:activation]"',
  ],
  ['--activation-code Xb1EXAMPLEcode0123', '--activation-code [masked:activation]'],
  ['--activation-code Ab12Cd34', '--activation-code [masked:activation]'],
  ['contact: ops@example.com.', 'contact: [masked:email].'],
  ['owner: dev@example.kr', 'owner: [masked:email]'],
  // The longest local part (64) and host label (63) are masked whole.
  [`mail ${'a'.repeat(64)}@example.com`, 'mail [masked:email]'],
  [
    `https://team-${'a'.repeat(58)}.signin.aws.amazon.com/console`,
    'https://[masked:account-id].signin.aws.amazon.com/console',
  ],
  [`portal https://${'d'.repeat(63)}.awsapps.com/start`, 'portal [masked:access-portal-url]'],
  [
    'account URI https://acme-v02.api.letsencrypt.org/acme/acct/123456789',
    'account URI [masked:acme-account-uri]',
  ],
  ['Location: /acme/acct/123456789', 'Location: [masked:acme-account-uri]'],
  ['portal https://d-1234567890.awsapps.com/start#/', 'portal [masked:access-portal-url]'],
  [
    'portal https://ssoins-0123456789abcdef.portal.ap-northeast-2.app.aws',
    'portal [masked:access-portal-url]',
  ],
  ['endpoint 192.0.2.10 is healthy.', 'endpoint [masked:ipv4] is healthy.'],
  ['gateway 203.0.113.254', 'gateway [masked:ipv4]'],
  ['peer 10.251.0.7 up', 'peer [masked:ipv4] up'],
  // EC2 and SSM host names that spell the address with dashes.
  [
    '"PrivateDnsName": "ip-10-0-1-23.ap-northeast-2.compute.internal",',
    '"PrivateDnsName": "ip-[masked:ipv4].ap-northeast-2.compute.internal",',
  ],
  [
    '"PublicDnsName": "ec2-203-0-113-25.ap-northeast-2.compute.amazonaws.com",',
    '"PublicDnsName": "ec2-[masked:ipv4].ap-northeast-2.compute.amazonaws.com",',
  ],
  ['"ComputerName": "ip-172-26-1-23",', '"ComputerName": "ip-[masked:ipv4]",'],
  ['cidr 10.0.0.0/16', 'cidr [masked:ipv4]/16'],
  ['address [2001:db8::17]:443', 'address [[masked:ipv6]]:443'],
  ['link-local fe80::1%en0 up', 'link-local [masked:ipv6] up'],
  ['mapped ::ffff:198.51.100.7', 'mapped [masked:ipv6]'],
  ['prefix 2001:db8:: route', 'prefix [masked:ipv6] route'],
  // A sentence colon after an address is given back; the address without it is still a valid one.
  ['ends with 2001:db8:0:0:0:0:2:1:', 'ends with [masked:ipv6]:'],
  ...UNIQUE_ID_PREFIXES.map((prefix) => [
    `id ${uniqueId(prefix)} found`,
    'id [masked:aws-unique-id] found',
  ]),
];

// Lines with no identifier context: public values, times, hashes, UUIDs, versions and code.
const KEPT = [
  'https://github.com/o/r/actions/runs/123456789012/job/345678901234',
  '345678901234',
  'job 345678901234 finished in 12s',
  'GHSA-2x7q-9m4v-wh8f',
  '2026-12-05T20:10:54+09:00 started, 2026-12-05T11:10:54.123Z ended, 20:10:54 local',
  'HEAD 49a46fd4bd67e5a951a8a7075a41cbd9774387eb',
  'request 123e4567-e89b-42d3-a456-426614174000',
  'packages/database/prisma/migrations/000000000000_initial_baseline',
  'listening on 127.0.0.1:3000 and 0.0.0.0:3001 and [::1]:3002 and [::]:3003',
  'aws-cli/2.15.30 Python/3.11.8 Darwin/25.0.0 Chrome/120.0.6099.109',
  'std::vector<int> and crate::module::item and dead::beef',
  'is not authorized to perform: route53:ListHostedZonesByName',
  'signin.aws.amazon.com and https://us-east-1.signin.aws.amazon.com/oauth',
  'the account was created; owner is the platform team',
  // Near misses: a longer number or hex run, an ID inside a word, an invalid address, a version with more parts.
  'account 1234567890123 rows',
  'image ami-0123456789abcdef0',
  'id i-0123456789abcdef0123',
  'learn:aws:docs',
  'activation code: pending',
  // A key whose name holds none of the key words is no context, whatever its value.
  'run_id=123456789012 attempt 1',
  'activation_state: Xb1EXAMPLEcode0123',
  '"user_id": 12345678',
  '"AccountIds": ["1111222233334"]',
  // A 13-digit run is no account ID in a log path or name, and a 12-digit run before a name without a region is no log name.
  'AWSLogs/1111222233334/CloudTrail/',
  '1111222233334_CloudTrail_ap-northeast-2',
  'backup 202612051000_nightly_full',
  'snapshot 202612051000_db_us-east-copy',
  '| Account | Arn |',
  'host ip-10-0-1 and ip-10-0-1-23-extra and zip-10-0-1-23',
  'host ip-999-0-0-1 and ip-127-0-0-1',
  'https://acme-v02.api.letsencrypt.org/acme/new-order',
  'call foo2::ab1 now',
  'bad ::1.2.3.256 address',
  'bad fe80::1:%en0 address',
  'value 2001:db8::1.5 is not an address',
  'version 1.2.3.4.5',
  'id 3192.0.2.10',
  `short ${uniqueId('AKIA', 15)} kept`,
  `word EUR${uniqueId('ASIA')} kept`,
  `mixed ${uniqueId('AIDA')}abc kept`,
];

test('each identifier form is masked in its context (14② goal 1)', async () => {
  const { maskText } = await load();
  for (const [input, expected] of MASKED) assert.equal(maskText(input), expected, input);
});

test('public values, times, hashes, UUIDs and the Prisma baseline name stay as they are (14② goal 1)', async () => {
  const { maskText } = await load();
  for (const line of KEPT) assert.equal(maskText(line), line, line);
});

// Route 53 IDs are made up here in the documented shape: at most 32 upper-case letters and digits (the `HostedZoneId`
// pattern `^[A-Z0-9]{1,32}$` of AWS::Route53::DNSSEC and the `Id` length of the API's HostedZone and ChangeInfo types).
const ZONE = 'Z0EXAMPLE0ZONE01';
const CHANGE = 'C0EXAMPLE0CHANGE';
const zoneMask = '[masked:hosted-zone-id]';
const changeMask = '[masked:change-id]';

test('a Route 53 hosted zone ID is masked in a /hostedzone/ path (14i goal 5)', async () => {
  const { maskText } = await load();
  for (const [input, expected] of [
    [`    "Id": "/hostedzone/${ZONE}",`, `    "Id": "/hostedzone/${zoneMask}",`],
    [`<Id>/hostedzone/${ZONE}</Id>`, `<Id>/hostedzone/${zoneMask}</Id>`],
    [
      `POST https://route53.amazonaws.com/2013-04-01/hostedzone/${ZONE}/rrset HTTP/1.1`,
      `POST https://route53.amazonaws.com/2013-04-01/hostedzone/${zoneMask}/rrset HTTP/1.1`,
    ],
    [`zone /hostedzone/${ZONE}.`, `zone /hostedzone/${zoneMask}.`],
    // A key before the path adds nothing: the path is the context.
    [`"HostedZoneId": "/hostedzone/${ZONE}"`, `"HostedZoneId": "/hostedzone/${zoneMask}"`],
    // The documented pattern names no first letter, and 32 characters is the longest ID.
    ['/hostedzone/0EXAMPLE', `/hostedzone/${zoneMask}`],
    [`/hostedzone/${'Z'.repeat(32)}`, `/hostedzone/${zoneMask}`],
  ])
    assert.equal(maskText(input), expected, input);
});

test('a Route 53 change ID is masked in a /change/ path (14i goal 5)', async () => {
  const { maskText } = await load();
  for (const [input, expected] of [
    [`        "Id": "/change/${CHANGE}",`, `        "Id": "/change/${changeMask}",`],
    [`--id /change/${CHANGE} --query Status`, `--id /change/${changeMask} --query Status`],
    [
      `GET https://route53.amazonaws.com/2013-04-01/change/${CHANGE} HTTP/1.1`,
      `GET https://route53.amazonaws.com/2013-04-01/change/${changeMask} HTTP/1.1`,
    ],
    [`waiting for /change/${CHANGE}.`, `waiting for /change/${changeMask}.`],
    ['/change/0EXAMPLE', `/change/${changeMask}`],
    [`/change/${'C'.repeat(32)}`, `/change/${changeMask}`],
  ])
    assert.equal(maskText(input), expected, input);
});

test('a Route 53 hosted zone ID is masked after a hosted zone id key in any notation (14i goal 5)', async () => {
  const { maskText } = await load();
  for (const key of [
    // CLI flags, JSON, YAML, env and an AWS CLI table cell.
    '--hosted-zone-id ',
    '--hosted-zone-id=',
    '"HostedZoneId": "',
    '"hostedZoneId":"',
    'HostedZoneId: ',
    'hosted_zone_id = "',
    'HOSTED_ZONE_ID=',
    '|  HostedZoneId  |  ',
    '{\\"hostedZoneId\\":\\"',
    // Any words before or after the key words.
    '"CanonicalHostedZoneId": "',
    'PROD_HOSTED_ZONE_ID=',
    'HOSTED_ZONE_ID_PROD=',
    'route53.hosted.zone.id=',
    // Spaced keys, also with a part of the words joined.
    'Hosted zone ID: ',
    'Hosted Zone Id ',
    'HostedZone ID: ',
    'hosted zone_id: ',
    // A word of a sentence after the key does not take the key of the value behind it.
    'no hosted zone id in hostedZoneId=',
    'bad hosted zone id hostedZoneId=',
    'bad hosted zone id HOSTED_ZONE_ID=',
  ])
    for (const end of ['', '"', ' |', ', next', '.'])
      assert.equal(maskText(key + ZONE + end), key + zoneMask + end, key + end);
});

test('a string outside the Route 53 contexts or shapes stays as it is (14i goal 5)', async () => {
  const { maskText } = await load();
  for (const line of [
    // No context: the shape alone is a common one.
    ZONE,
    CHANGE,
    `zone ${ZONE} is ready after change ${CHANGE}`,
    `"Id": "${ZONE}"`,
    `ZONE_ID=${ZONE}`,
    `hosted zone ${ZONE}`,
    // A path that ends in no ID, or in a run longer than an ID.
    'PUT /account/change/password',
    '/change/2026-12-26-notes',
    '/change/1234',
    '/change/ABC-123',
    '/change/ABC_123',
    'docs/change/README.md',
    `/change/${'C'.repeat(33)}`,
    `/hostedzone/${'Z'.repeat(33)}`,
    '/hostedzone/example.com',
    'GET /2013-04-01/hostedzone/ Id',
    // A key with no ID after it.
    'the hosted zone id is missing',
    'Hosted zone ID: pending',
    `HOSTED_ZONE_ID=${'Z'.repeat(33)}`,
    'HostedZoneCount: 12',
    // Name servers are public.
    'ns-2048.awsdns-64.com, ns-2049.awsdns-65.net',
  ])
    assert.equal(maskText(line), line, line);
  assert.equal(
    maskText('AWS_ACCOUNT_ID=111122223333 on ns-2048.awsdns-64.com'),
    'AWS_ACCOUNT_ID=[masked:account-id] on ns-2048.awsdns-64.com',
  );
});

test('a long hosted zone key, blank run or path is masked within a time limit (14i goal 5)', async () => {
  await load();
  // Each is read once, as the same runs of the account rules are.
  const blank = ' '.repeat(262_144);
  const kept = [
    'hosted_zone_'.repeat(21_845),
    `hostedZoneId${blank}x`,
    `/hostedzone/${'Z'.repeat(262_144)}`,
    `/change/${'1'.repeat(262_144)}`,
  ].join(' ');
  const result = spawnSync(process.execPath, [MODULE], {
    cwd: root,
    input: `${kept} HOSTED_ZONE_ID=${ZONE}\n`,
    encoding: 'utf8',
    timeout: 10_000,
    maxBuffer: 8 * 1024 * 1024,
  });
  assert.equal(result.signal, null, 'the mask ends within 10 s');
  assert.equal(result.status, 0, result.stderr);
  assert.ok(
    result.stdout === `${kept} HOSTED_ZONE_ID=${zoneMask}\n`,
    'only the last value is masked',
  );
});

test('the mask bullet names the Route 53 contexts the tool masks (14i goal 5)', async () => {
  await load();
  const bullet = readFileSync(
    join(root, 'docs/development/agent-workflows/agent-execution-contract.md'),
    'utf8',
  )
    .split('\n- ')
    .find((item) => item.startsWith('Agent가 실행한 cloud·SaaS CLI의 출력은'));
  assert.ok(bullet, 'mask bullet');
  for (const context of ['`/hostedzone/`', '`/change/`', '`hosted zone id`'])
    assert.ok(bullet.includes(context), `the bullet names the context ${context}`);
});

// What `aws sts get-caller-identity` and a refused call print, between lines a tool run also prints.
const SAMPLE_LOG = [
  '$ aws sts get-caller-identity 2>&1',
  '{',
  `    "UserId": "${uniqueId('AROA')}:user@example.com",`,
  '    "Account": "111122223333",',
  '    "Arn": "arn:aws:sts::111122223333:assumed-role/AWSReservedSSO_ReadOnly_0123456789abcdef/user@example.com"',
  '}',
  'An error occurred (AccessDenied) when calling the ListHostedZonesByName operation: User: arn:aws:sts::111122223333:assumed-role/AWSReservedSSO_ReadOnly_0123456789abcdef/user@example.com is not authorized to perform: route53:ListHostedZonesByName',
  '2026-12-05T20:10:54+09:00 health check 192.0.2.10 healthy (run https://github.com/o/r/actions/runs/123456789012)',
  '한글 설명 줄 49a46fd4bd67e5a951a8a7075a41cbd9774387eb',
  '',
].join('\n');

test('a CLI log keeps its line count and every character outside the masked spans (14② goal 1)', async () => {
  const { maskText } = await load();
  const masked = maskText(SAMPLE_LOG);
  assert.equal(masked.split('\n').length, SAMPLE_LOG.split('\n').length);
  assert.doesNotMatch(masked, /111122223333|example\.com|192\.0\.2\.10|AWSReservedSSO|AROA/u);
  const before = SAMPLE_LOG.split('\n');
  masked.split('\n').forEach((line, index) => {
    // The parts between placeholders appear in the input line in the same order, so no character was changed.
    let from = 0;
    for (const part of line.split(/\[masked:[a-z0-9-]+\]/u)) {
      const at = before[index].indexOf(part, from);
      assert.ok(at >= from, `line ${index + 1} keeps ${JSON.stringify(part)}`);
      from = at + part.length;
    }
    if (!line.includes('[masked:')) assert.equal(line, before[index]);
  });
  assert.equal(masked.split('\n')[8], before[8]);
  assert.equal(maskText('a 192.0.2.1\r\nb'), 'a [masked:ipv4]\r\nb');
  // No pattern reaches across a line end: a key at the end of one line does not mask a number on the next.
  assert.equal(maskText('Account\n111122223333'), 'Account\n111122223333');
});

test('a stream split inside an identifier or a multibyte character masks as the whole text does (14② goal 1)', async () => {
  const { maskStream, maskText } = await load();
  const bytes = Buffer.from(SAMPLE_LOG, 'utf8');
  const cuts = [3, 60, 61, 200, bytes.indexOf(Buffer.from('한')) + 1, bytes.length - 2];
  const chunks = [];
  let start = 0;
  for (const cut of [...cuts.sort((a, b) => a - b), bytes.length]) {
    chunks.push(bytes.subarray(start, cut));
    start = cut;
  }
  assert.ok(chunks.length > 6 && chunks.every((chunk) => chunk.length > 0));
  const output = new PassThrough();
  const collected = (async () => {
    let text = '';
    for await (const chunk of output) text += chunk;
    return text;
  })();
  await maskStream(Readable.from(chunks), output);
  output.end();
  const text = await collected;
  assert.equal(text, maskText(SAMPLE_LOG));
  assert.ok(text.endsWith('\n'));
});

async function streamOf(chunks) {
  const { maskStream } = await load();
  const output = new PassThrough();
  const collected = (async () => {
    let text = '';
    for await (const chunk of output) text += chunk;
    return text;
  })();
  await maskStream(Readable.from(chunks), output);
  output.end();
  return collected;
}

test('a stream writes the last line without a newline and ends a cut UTF-8 character as U+FFFD (14② goal 1)', async () => {
  assert.equal(
    await streamOf([Buffer.from('a 192.0.2.1\nb 192.0.2.2')]),
    'a [masked:ipv4]\nb [masked:ipv4]',
  );
  assert.equal(await streamOf([Buffer.from([0x61, 0x0a, 0x62, 0xe2, 0x82])]), 'a\nb�');
});

// A stream that holds complete lines back never writes the first chunk, so the wait is bounded.
test(
  'a stream writes every complete line before the input ends (14② goal 1)',
  { timeout: 10_000 },
  async () => {
    const { maskStream } = await load();
    const input = new PassThrough();
    const output = new PassThrough();
    const chunks = [];
    output.on('data', (chunk) => chunks.push(String(chunk)));
    const done = maskStream(input, output);
    const first = once(output, 'data');
    input.write('a 192.0.2.1\nb 192.0.2.2\nc');
    await first;
    assert.equal(chunks.join(''), 'a [masked:ipv4]\nb [masked:ipv4]\n');
    input.end();
    await done;
    assert.equal(chunks.join(''), 'a [masked:ipv4]\nb [masked:ipv4]\nc');
  },
);

function run(args, input = '') {
  const result = spawnSync(process.execPath, args, { cwd: root, input, encoding: 'utf8' });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

test('the CLI masks stdin or a file to stdout, directly and through the dispatcher (14② goal 1)', async () => {
  const { maskText } = await load();
  const expected = { status: 0, stdout: maskText(SAMPLE_LOG), stderr: '' };
  assert.deepEqual(run([MODULE], SAMPLE_LOG), expected);
  assert.deepEqual(run([MODULE, '-'], SAMPLE_LOG), expected);
  assert.deepEqual(run([DISPATCHER, 'common:identifier-mask'], SAMPLE_LOG), expected);
  const dir = mkdtempSync(join(tmpdir(), 'identifier-mask-'));
  try {
    const file = join(dir, 'cli.log');
    writeFileSync(file, SAMPLE_LOG);
    assert.deepEqual(run([MODULE, file]), expected);
    assert.deepEqual(run([DISPATCHER, 'common:identifier-mask', file]), expected);
    assert.equal(readFileSync(file, 'utf8'), SAMPLE_LOG, 'the input file is not rewritten');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('an unknown option, a second file or an unreadable file is an input error with exit 2 (14② goal 1)', async () => {
  await load();
  const dir = mkdtempSync(join(tmpdir(), 'identifier-mask-'));
  try {
    const file = join(dir, 'cli.log');
    writeFileSync(file, SAMPLE_LOG);
    for (const [args, reason] of [
      [['--zz'], 'unknown option: --zz'],
      [[file, file], 'expected one file or stdin, got 2 files'],
      [
        ['/nonexistent/identifier-mask-input.log'],
        'cannot read /nonexistent/identifier-mask-input.log',
      ],
    ]) {
      const result = run([MODULE, ...args], 'x');
      assert.equal(result.status, 2, args.join(' '));
      assert.equal(result.stdout, '', args.join(' '));
      assert.ok(result.stderr.startsWith(`identifier-mask: ${reason}`), result.stderr);
      assert.match(result.stderr, /\nusage: node scripts\/htyc\.mjs common:identifier-mask/u);
    }
    // `--` ends the options, so a file name that starts with `-` is read.
    const dashed = join(dir, '-dashed.log');
    writeFileSync(dashed, SAMPLE_LOG);
    const { maskText } = await load();
    assert.deepEqual(run([MODULE, '--', dashed]), {
      status: 0,
      stdout: maskText(SAMPLE_LOG),
      stderr: '',
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  const help = run([MODULE, '--help']);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /^usage: node scripts\/htyc\.mjs common:identifier-mask/u);
});

test('a direct run through a symlinked checkout path masks as the real path does (14② goal 1)', async () => {
  const { maskText } = await load();
  const dir = mkdtempSync(join(tmpdir(), 'identifier-mask-'));
  try {
    const link = join(dir, 'checkout');
    symlinkSync(root, link, 'dir');
    assert.deepEqual(run([join(link, 'scripts/agents/common/identifier-mask.mjs')], SAMPLE_LOG), {
      status: 0,
      stdout: maskText(SAMPLE_LOG),
      stderr: '',
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a long unbroken line is masked within a time limit (14② goal 1)', async () => {
  await load();
  // 256 KiB runs of host label, dotted, underscore and mixed-case characters, then identifiers at the end of the line.
  // The run must be scanned once, not again from every position in it.
  const runs = ['ab12-cd3', 'ab12.cd3', 'ab12_cd3', 'A1b2C3d4'].map((unit) => unit.repeat(32_768));
  const tail =
    'contact owner@example.com at https://d-1234567890.awsapps.com/start via 111122223333.signin.aws.amazon.com';
  const result = spawnSync(process.execPath, [MODULE], {
    cwd: root,
    input: `${runs.join(' ')} ${tail}\n`,
    encoding: 'utf8',
    timeout: 10_000,
    maxBuffer: 8 * 1024 * 1024,
  });
  assert.equal(result.signal, null, 'the mask ends within 10 s');
  assert.equal(result.status, 0, result.stderr);
  assert.equal(
    result.stdout,
    `${runs.join(' ')} contact [masked:email] at [masked:access-portal-url] via [masked:account-id].signin.aws.amazon.com\n`,
  );
});

test('a key followed by a long whitespace run and no value is masked within a time limit (14② goal 1)', async () => {
  await load();
  // The separator after an account or activation key is tried once per key, not again from every split of the run.
  const blank = ' '.repeat(262_144);
  const line = `"accountId"${blank}x ActivationCode${blank}! "accountId": "111122223333"`;
  const result = spawnSync(process.execPath, [MODULE], {
    cwd: root,
    input: `${line}\n`,
    encoding: 'utf8',
    timeout: 10_000,
    maxBuffer: 8 * 1024 * 1024,
  });
  assert.equal(result.signal, null, 'the mask ends within 10 s');
  assert.equal(result.status, 0, result.stderr);
  assert.equal(
    result.stdout,
    `"accountId"${blank}x ActivationCode${blank}! "accountId": "[masked:account-id]"\n`,
  );
});

test('a long key name is read once and the mask ends within a time limit (14② goal 1)', async () => {
  await load();
  // A key name starts where no name character comes before it, so a long name with or without a key word and no value
  // after it costs its length, not its length squared.
  const plain = 'a_'.repeat(131_072);
  const keyWords = 'account_'.repeat(32_768);
  const line = `${plain}=1 ${keyWords}=x AWS_ACCOUNT_ID=111122223333`;
  const result = spawnSync(process.execPath, [MODULE], {
    cwd: root,
    input: `${line}\n`,
    encoding: 'utf8',
    timeout: 10_000,
    maxBuffer: 8 * 1024 * 1024,
  });
  assert.equal(result.signal, null, 'the mask of a long key name ends within 10 s');
  assert.equal(result.status, 0, result.stderr);
  assert.equal(
    result.stdout,
    `${plain}=1 ${keyWords}=x AWS_ACCOUNT_ID=[masked:account-id]\n`,
    'the long names stay as they are and the key after them is masked',
  );
});

test('a reader that closes early ends the mask with exit 0 and no error (14② goal 1)', async () => {
  await load();
  const child = spawn(process.execPath, [MODULE], { cwd: root, stdio: ['pipe', 'pipe', 'pipe'] });
  let stderr = '';
  child.stderr.on('data', (chunk) => (stderr += chunk));
  child.stdout.destroy();
  child.stdin.on('error', () => {});
  const line = 'endpoint 192.0.2.10 is healthy\n';
  child.stdin.end(line.repeat(200_000));
  const [status] = await once(child, 'close');
  assert.equal(status, 0, stderr);
  assert.equal(stderr, '');
});

test('the execution contract mask bullet names the tool and keeps the fallback (14② goal 1)', async () => {
  await load();
  const bullet = readFileSync(
    join(root, 'docs/development/agent-workflows/agent-execution-contract.md'),
    'utf8',
  )
    .split('\n- ')
    .find((item) => item.startsWith('Agent가 실행한 cloud·SaaS CLI의 출력은'));
  assert.ok(bullet, 'mask bullet');
  assert.match(bullet, /node scripts\/htyc\.mjs common:identifier-mask/u);
  assert.match(bullet, /Python 등/u);
});

test('the mask bullet puts output selection first and names every key word the tool masks (14② goal 1)', async () => {
  await load();
  const bullet = readFileSync(
    join(root, 'docs/development/agent-workflows/agent-execution-contract.md'),
    'utf8',
  )
    .split('\n- ')
    .find((item) => item.startsWith('Agent가 실행한 cloud·SaaS CLI의 출력은'));
  assert.ok(bullet, 'mask bullet');
  const selection = bullet.indexOf('1차 보장');
  assert.ok(selection !== -1, 'the bullet names the first guarantee');
  assert.ok(
    selection < bullet.indexOf('common:identifier-mask'),
    'output selection comes before the mask tool',
  );
  assert.match(bullet.slice(selection), /^1차 보장은[^.]*`--query`/u);
  for (const word of [
    '`account`',
    '`owner`',
    '`registry id`',
    '`user id`',
    '`support code`',
    '`activation code`',
    '`activation id`',
  ])
    assert.ok(bullet.includes(word), `the bullet names the key word ${word}`);
});
