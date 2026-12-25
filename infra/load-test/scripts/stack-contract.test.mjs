import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'vitest';

import { DATABASE_PARAMETERS, stackProblems } from './stack-contract.mjs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const template = () => JSON.parse(read('../stack.template.json'));
const problemsAfter = (change) => {
  const value = template();
  change(value.Resources, value);
  return stackProblems(value);
};

test('the template keeps the agreed values', () => {
  assert.deepEqual(stackProblems(template()), []);
});

test('the database parameters are the ones the production checklist sets', () => {
  const checklist = read('../../aws/rds-setup-checklist.md');
  for (const [name, value] of Object.entries(DATABASE_PARAMETERS)) {
    const row = checklist.split('\n').find((line) => line.startsWith(`| \`${name}\``));
    assert.ok(row, `${name} is not in the checklist`);
    assert.equal(/`([^`]*)`/u.exec(row.split('|')[2])?.[1], value, name);
  }
});

test('a value that drifts from production is named', () => {
  assert.deepEqual(
    problemsAfter((resources) => (resources.Database.Properties.DBInstanceClass = 'db.t4g.small')),
    ['Database.DBInstanceClass: not the agreed value'],
  );
  assert.deepEqual(
    problemsAfter(
      (resources) => delete resources.DatabaseParameters.Properties.Parameters.log_lock_waits,
    ),
    ['DatabaseParameters.Parameters: not the agreed value'],
  );
});

test('anything that survives a stack deletion is refused', () => {
  assert.deepEqual(
    problemsAfter((resources) => delete resources.Database.DeletionPolicy),
    ['Database.DeletionPolicy: must be Delete'],
  );
  assert.deepEqual(
    problemsAfter((resources) => (resources.Database.Properties.DeletionProtection = true)),
    ['Database.DeletionProtection: not the agreed value'],
  );
  assert.deepEqual(
    problemsAfter((resources) => (resources.LoadAddress.DeletionPolicy = 'Retain')),
    ['LoadAddress.DeletionPolicy: must not keep the resource'],
  );
  assert.deepEqual(
    problemsAfter(
      (resources) =>
        (resources.LoadHost.Properties.BlockDeviceMappings[0].Ebs.DeleteOnTermination = false),
    ),
    ['LoadHost: every volume must be encrypted and deleted with the instance'],
  );
});

test('every resource that can carry a tag has the run id, and none has the deploy tag', () => {
  assert.deepEqual(
    problemsAfter((resources) => (resources.LoadAddress.Properties.Tags = [])),
    ['LoadAddress: run tag is missing'],
  );
  assert.deepEqual(
    problemsAfter((resources) =>
      resources.ReferenceHost.Properties.Tags.push({
        Key: 'dormduri-deploy-target',
        Value: 'user',
      }),
    ),
    ['ReferenceHost: the deploy tag would make CD deploy here'],
  );
});

test('a wider network rule is refused', () => {
  const open = { FromPort: 443, ToPort: 443, Protocol: 'tcp' };
  assert.deepEqual(
    problemsAfter((resources) => resources.ReferenceHost.Properties.Networking.Ports.push(open)),
    ['reference host ports: not the agreed list'],
  );
  assert.deepEqual(
    problemsAfter(
      (resources) => delete resources.ReferenceHost.Properties.Networking.Ports[0].Ipv6Cidrs,
    ),
    ['reference host ports: not the agreed list'],
  );
  assert.deepEqual(
    problemsAfter(
      (resources) =>
        (resources.DatabaseSecurityGroup.Properties.SecurityGroupIngress[0].CidrIp = '0.0.0.0/0'),
    ),
    ['database ingress: not the agreed list'],
  );
});

test('the load host role has only the agreed actions', () => {
  const statements = (resources) =>
    resources.LoadRole.Properties.Policies[0].PolicyDocument.Statement;
  assert.deepEqual(
    problemsAfter((resources) => statements(resources)[2].Action.push('ecr:PutImage')),
    ['load host role policies: not the agreed list'],
  );
  assert.deepEqual(
    problemsAfter((resources) => (statements(resources)[3].Resource = '*')),
    ['load host role policies: not the agreed list'],
  );
  assert.deepEqual(
    problemsAfter((resources) => (resources.LoadRole.Properties.ManagedPolicyArns = ['x'])),
    ['LoadRole: managed policies are not allowed'],
  );
});

test('who may take the role and what the hosts attach to are fixed', () => {
  assert.deepEqual(
    problemsAfter(
      ({ LoadRole }) =>
        (LoadRole.Properties.AssumeRolePolicyDocument.Statement[0].Principal = { AWS: '*' }),
    ),
    ['LoadRole.AssumeRolePolicyDocument: not the agreed value'],
  );
  for (const [name, property] of [
    ['Database', 'VPCSecurityGroups'],
    ['LoadInterface', 'GroupSet'],
  ])
    assert.deepEqual(
      problemsAfter((resources) => (resources[name].Properties[property] = ['sg-other'])),
      [`${name}.${property}: not the agreed value`],
    );
  assert.deepEqual(
    problemsAfter(
      (resources) =>
        (resources.DatabaseFromLoadHostEgress.Properties.DestinationSecurityGroupId = 'sg-other'),
    ),
    ['load host egress to the database: not the agreed list'],
  );
  assert.deepEqual(
    problemsAfter(
      (resources) =>
        (resources.DatabaseSecurityGroup.Properties.SecurityGroupEgress[0].CidrIp = '0.0.0.0/0'),
    ),
    ['database egress: not the agreed list'],
  );
});

test('a property nobody agreed on is refused', () => {
  assert.deepEqual(
    problemsAfter((resources) => (resources.Database.Properties.Iops = 9000)),
    ['Database.Iops: the contract does not cover it'],
  );
});

test('the reference host accepts only the run key', () => {
  assert.deepEqual(
    problemsAfter((resources) => {
      const userData = resources.ReferenceHost.Properties.UserData;
      userData['Fn::Sub'] = userData['Fn::Sub'].replace("' > /home", "' >> /home");
    }),
    ['ReferenceHost.UserData: authorized_keys is not replaced by the run key'],
  );
});

test('only the reference host is made without the full scope', () => {
  const value = template();
  const conditional = (entries) =>
    Object.entries(entries)
      .filter(([, { Condition }]) => Condition === 'Full')
      .map(([name]) => name);
  assert.deepEqual(
    Object.keys(value.Resources).filter((name) => !conditional(value.Resources).includes(name)),
    ['ReferenceHost'],
  );
  assert.deepEqual(conditional(value.Outputs), [
    'DatabaseEndpoint',
    'DatabaseSecretArn',
    'LoadHostInstanceId',
  ]);
});

test('a scope that would change what is made is refused', () => {
  assert.deepEqual(
    problemsAfter((resources) => (resources.ReferenceHost.Condition = 'Full')),
    ['ReferenceHost.Condition: must be made in every scope'],
  );
  assert.deepEqual(
    problemsAfter((resources) => delete resources.LoadAddress.Condition),
    ['LoadAddress.Condition: must be made only in the full scope'],
  );
  assert.deepEqual(
    problemsAfter((_, value) => delete value.Outputs.DatabaseEndpoint.Condition),
    ['Outputs.DatabaseEndpoint: reads a resource the host scope does not have'],
  );
  // 고르지 않고 만들면 값이 싼 쪽이고 나중에 전체로 바꿀 수 있다.
  assert.deepEqual(
    problemsAfter((_, value) => (value.Parameters.Scope.Default = 'all')),
    ['Parameters.Scope: not the agreed choice'],
  );
  assert.deepEqual(
    problemsAfter((_, value) => (value.Conditions.Full = { 'Fn::Equals': ['a', 'a'] })),
    ['Conditions: not the agreed condition'],
  );
});

test('the reference host does not read the scope, so the full scope keeps it', () => {
  assert.deepEqual(
    problemsAfter(
      (resources) =>
        (resources.ReferenceHost.Properties.UserData['Fn::Sub'] += '# ${Scope} ${VpcId}\n'),
    ),
    ['ReferenceHost: reads a parameter that may change with the scope'],
  );
});

test('no secret is a parameter', () => {
  assert.deepEqual(
    problemsAfter((_, value) => (value.Parameters.MasterPassword = { Type: 'String' })),
    ['Parameters: a secret must not be a parameter'],
  );
});
