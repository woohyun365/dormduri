// 참조 환경 template(stack.template.json)의 계약. 운영과 같아야 하는 값, 지울 때 남지 않게 하는 값, tag, 받는 범위, 부하 host
// role의 권한을 고정한다. 운영과 다른 값은 README '운영과 다른 점'에 있는 것뿐이다.
export const RUN_TAG = 'dormduri-load-test';
export const RUN_NAME = { 'Fn::Sub': 'dormduri-load-test-${RunId}' };

// 문서용 예약 주소(RFC 5737, RFC 3849). 이 주소에서 오는 연결은 없으므로 이것만 적으면 공인 port가 모두 닫힌다.
export const DOCUMENTATION_ADDRESSES = Object.freeze({
  Cidrs: ['192.0.2.1/32'],
  Ipv6Cidrs: ['2001:db8::1/128'],
});

// 운영 parameter group이 정한 값. infra/aws/rds-setup-checklist.md가 원본이고 test가 두 곳을 대조한다.
export const DATABASE_PARAMETERS = Object.freeze({
  log_autovacuum_min_duration: '1000',
  log_connections: 'receipt,authentication,authorization',
  log_disconnections: '1',
  log_lock_waits: '1',
  log_min_duration_statement: '1000',
  log_parameter_max_length: '0',
  'pgaudit.log': 'ddl,role',
  'pgaudit.log_parameter': '0',
  'pgaudit.log_relation': '0',
  shared_preload_libraries: 'pg_stat_statements,pgaudit',
});

const reference = (Ref) => ({ Ref });
const attribute = (resource, name) => ({ 'Fn::GetAtt': [resource, name] });
const REFERENCE_ADDRESS = { 'Fn::Sub': '${ReferenceHost.PrivateIpAddress}/32' };

const RESOURCE_TYPES = {
  ReferenceHost: 'AWS::Lightsail::Instance',
  DatabaseSecurityGroup: 'AWS::EC2::SecurityGroup',
  DatabaseFromLoadHost: 'AWS::EC2::SecurityGroupIngress',
  DatabaseSubnetGroup: 'AWS::RDS::DBSubnetGroup',
  DatabaseParameters: 'AWS::RDS::DBParameterGroup',
  DatabaseLog: 'AWS::Logs::LogGroup',
  Database: 'AWS::RDS::DBInstance',
  LoadSecurityGroup: 'AWS::EC2::SecurityGroup',
  DatabaseFromLoadHostEgress: 'AWS::EC2::SecurityGroupEgress',
  LoadRole: 'AWS::IAM::Role',
  LoadInstanceProfile: 'AWS::IAM::InstanceProfile',
  LoadInterface: 'AWS::EC2::NetworkInterface',
  LoadAddress: 'AWS::EC2::EIP',
  LoadAddressAssociation: 'AWS::EC2::EIPAssociation',
  LoadHost: 'AWS::EC2::Instance',
};

// 참조 host만 먼저 만들어 CPU burst를 채우고, 같은 묶음을 전체로 바꾼다. 고르지 않으면 요금이 적은 참조 host만 만든다. 바꿀 때 참조
// host가 다시 만들어지지 않도록 이 host는 회차 동안 바뀌지 않는 parameter만 읽는다.
const SCOPE = { Type: 'String', Default: 'host', AllowedValues: ['host', 'all'] };
const CONDITIONS = { Full: { 'Fn::Equals': [{ Ref: 'Scope' }, 'all'] } };
const HOST_PARAMETERS = new Set(['RunId', 'ReferenceSshPublicKey']);

// CloudFormation이 tag를 받지 않는 종류. 다른 resource와 함께만 있고 따로 요금이 붙지 않는다.
const WITHOUT_TAGS = new Set([
  'AWS::EC2::SecurityGroupIngress',
  'AWS::EC2::SecurityGroupEgress',
  'AWS::EC2::EIPAssociation',
  'AWS::IAM::InstanceProfile',
]);

// [resource, property, 값]. 앞 묶음은 운영과 같은 값, 뒤 묶음은 일회용이라 다른 값이다.
const FIXED_PROPERTIES = [
  ['ReferenceHost', 'InstanceName', RUN_NAME],
  ['ReferenceHost', 'AvailabilityZone', 'ap-northeast-2a'],
  ['ReferenceHost', 'BundleId', 'medium_3_0'],
  ['ReferenceHost', 'BlueprintId', 'ubuntu_24_04'],
  ['DatabaseParameters', 'Family', 'postgres18'],
  ['DatabaseParameters', 'Parameters', DATABASE_PARAMETERS],
  ['Database', 'Engine', 'postgres'],
  ['Database', 'EngineVersion', '18.6'],
  ['Database', 'DBInstanceClass', 'db.t4g.micro'],
  ['Database', 'StorageType', 'gp3'],
  ['Database', 'AllocatedStorage', '20'],
  ['Database', 'MaxAllocatedStorage', 50],
  ['Database', 'StorageEncrypted', true],
  ['Database', 'AvailabilityZone', 'ap-northeast-2a'],
  ['Database', 'MultiAZ', false],
  ['Database', 'PubliclyAccessible', false],
  ['Database', 'CACertificateIdentifier', 'rds-ca-rsa2048-g1'],
  ['Database', 'ManageMasterUserPassword', true],
  ['Database', 'DatabaseInsightsMode', 'standard'],
  ['Database', 'EnablePerformanceInsights', true],
  ['Database', 'MonitoringInterval', 0],
  ['Database', 'EnableCloudwatchLogsExports', ['postgresql']],
  ['LoadHost', 'InstanceType', 'c7g.large'],
  ['LoadInterface', 'Ipv4PrefixCount', 8],
  ['Database', 'DBName', 'dormduri'],
  ['Database', 'NetworkType', 'IPV4'],
  ['Database', 'MasterUsername', 'dormduri_master'],
  ['Database', 'CopyTagsToSnapshot', true],

  ['Database', 'DBInstanceIdentifier', RUN_NAME],
  ['Database', 'BackupRetentionPeriod', 1],
  ['Database', 'DeleteAutomatedBackups', true],
  ['Database', 'DeletionProtection', false],
  ['Database', 'AutoMinorVersionUpgrade', false],
  [
    'DatabaseLog',
    'LogGroupName',
    { 'Fn::Sub': '/aws/rds/instance/dormduri-load-test-${RunId}/postgresql' },
  ],
  ['DatabaseSubnetGroup', 'DBSubnetGroupName', RUN_NAME],
  ['DatabaseParameters', 'DBParameterGroupName', RUN_NAME],
  ['LoadRole', 'RoleName', RUN_NAME],
  ['LoadInstanceProfile', 'InstanceProfileName', RUN_NAME],
  ['DatabaseLog', 'RetentionInDays', 7],

  // 묶음 안의 연결. 다른 보안 그룹이나 role을 가리키면 아래 받는 범위와 권한이 소용없다.
  ['DatabaseSecurityGroup', 'VpcId', reference('VpcId')],
  ['LoadSecurityGroup', 'VpcId', reference('VpcId')],
  ['DatabaseSubnetGroup', 'SubnetIds', reference('DatabaseSubnetIds')],
  ['Database', 'DBSubnetGroupName', reference('DatabaseSubnetGroup')],
  ['Database', 'DBParameterGroupName', reference('DatabaseParameters')],
  ['Database', 'VPCSecurityGroups', [attribute('DatabaseSecurityGroup', 'GroupId')]],
  ['LoadInterface', 'SubnetId', reference('LoadSubnetId')],
  ['LoadInterface', 'GroupSet', [attribute('LoadSecurityGroup', 'GroupId')]],
  ['LoadAddress', 'Domain', 'vpc'],
  ['LoadAddressAssociation', 'AllocationId', attribute('LoadAddress', 'AllocationId')],
  ['LoadAddressAssociation', 'NetworkInterfaceId', reference('LoadInterface')],
  ['LoadInstanceProfile', 'Roles', [reference('LoadRole')]],
  ['LoadHost', 'ImageId', reference('LoadHostImageId')],
  ['LoadHost', 'IamInstanceProfile', reference('LoadInstanceProfile')],
  [
    'LoadHost',
    'NetworkInterfaces',
    [{ DeviceIndex: '0', NetworkInterfaceId: reference('LoadInterface') }],
  ],
  [
    'LoadRole',
    'AssumeRolePolicyDocument',
    {
      Version: '2012-10-17',
      Statement: [
        {
          Effect: 'Allow',
          Principal: { Service: 'ec2.amazonaws.com' },
          Action: 'sts:AssumeRole',
        },
      ],
    },
  ],
  ['LoadHost', 'PropagateTagsToVolumeOnCreation', true],
  [
    'LoadHost',
    'MetadataOptions',
    { HttpEndpoint: 'enabled', HttpTokens: 'required', HttpPutResponseHopLimit: 1 },
  ],
];

const FIXED_LISTS = {
  'reference host ports': [
    (resources) => resources.ReferenceHost?.Properties?.Networking?.Ports,
    [{ FromPort: 22, ToPort: 22, Protocol: 'tcp', ...DOCUMENTATION_ADDRESSES }],
  ],
  'database ingress': [
    (resources) => rules(resources.DatabaseSecurityGroup?.Properties?.SecurityGroupIngress),
    [{ IpProtocol: 'tcp', FromPort: 5432, ToPort: 5432, CidrIp: REFERENCE_ADDRESS }],
  ],
  'database egress': [
    (resources) => rules(resources.DatabaseSecurityGroup?.Properties?.SecurityGroupEgress),
    [{ IpProtocol: '-1', CidrIp: '127.0.0.1/32' }],
  ],
  'load host egress to the database': [
    (resources) => rules([resources.DatabaseFromLoadHostEgress?.Properties]),
    [
      {
        GroupId: attribute('LoadSecurityGroup', 'GroupId'),
        IpProtocol: 'tcp',
        FromPort: 5432,
        ToPort: 5432,
        DestinationSecurityGroupId: attribute('DatabaseSecurityGroup', 'GroupId'),
      },
    ],
  ],
  'database ingress from the load host': [
    (resources) => rules([resources.DatabaseFromLoadHost?.Properties]),
    [
      {
        GroupId: attribute('DatabaseSecurityGroup', 'GroupId'),
        IpProtocol: 'tcp',
        FromPort: 5432,
        ToPort: 5432,
        SourceSecurityGroupId: attribute('LoadSecurityGroup', 'GroupId'),
      },
    ],
  ],
  'load host ingress': [
    (resources) => resources.LoadSecurityGroup?.Properties?.SecurityGroupIngress ?? [],
    [],
  ],
  'load host egress': [
    (resources) => rules(resources.LoadSecurityGroup?.Properties?.SecurityGroupEgress),
    [
      { IpProtocol: 'tcp', FromPort: 443, ToPort: 443, CidrIp: '0.0.0.0/0' },
      { IpProtocol: 'tcp', FromPort: 22, ToPort: 22, CidrIp: REFERENCE_ADDRESS },
      { IpProtocol: 'tcp', FromPort: 8026, ToPort: 8026, CidrIp: REFERENCE_ADDRESS },
    ],
  ],
  'load host role policies': [
    (resources) =>
      (resources.LoadRole?.Properties?.Policies ?? []).map(
        ({ PolicyDocument }) => PolicyDocument?.Statement,
      ),
    [roleStatements()],
  ],
};

// 위 목록과 stackProblems의 개별 규칙이 보는 property, 그리고 동작이 없는 설명.
const CHECKED_BY_RULES = {
  ReferenceHost: ['Networking', 'UserData'],
  DatabaseSecurityGroup: ['SecurityGroupIngress', 'SecurityGroupEgress'],
  LoadSecurityGroup: ['SecurityGroupIngress', 'SecurityGroupEgress'],
  DatabaseFromLoadHost: Object.keys(FIXED_LISTS['database ingress from the load host'][1][0]),
  DatabaseFromLoadHostEgress: Object.keys(FIXED_LISTS['load host egress to the database'][1][0]),
  LoadRole: ['Policies', 'ManagedPolicyArns'],
  LoadHost: ['BlockDeviceMappings'],
};
const WITHOUT_EFFECT = ['Tags', 'Description', 'GroupDescription', 'DBSubnetGroupDescription'];

const rules = (list) =>
  (list ?? []).map((rule) =>
    Object.fromEntries(Object.entries(rule ?? {}).filter(([key]) => key !== 'Description')),
  );

function roleStatements() {
  const repository = (name) => ({
    'Fn::Sub': `arn:\${AWS::Partition}:ecr:\${AWS::Region}:\${AWS::AccountId}:repository/dormduri/${name}`,
  });
  return [
    {
      Sid: 'SessionManager',
      Effect: 'Allow',
      Action: [
        'ssm:UpdateInstanceInformation',
        'ssmmessages:CreateControlChannel',
        'ssmmessages:CreateDataChannel',
        'ssmmessages:OpenControlChannel',
        'ssmmessages:OpenDataChannel',
      ],
      Resource: '*',
    },
    { Sid: 'EcrLogin', Effect: 'Allow', Action: 'ecr:GetAuthorizationToken', Resource: '*' },
    {
      Sid: 'PullImages',
      Effect: 'Allow',
      Action: ['ecr:BatchGetImage', 'ecr:GetDownloadUrlForLayer'],
      Resource: ['web', 'ingress', 'api', 'api-migrate', 'observability-config'].map(repository),
    },
    {
      Sid: 'DatabaseMasterSecret',
      Effect: 'Allow',
      Action: 'secretsmanager:GetSecretValue',
      Resource: attribute('Database', 'MasterUserSecret.SecretArn'),
    },
    { Sid: 'DatabaseMetrics', Effect: 'Allow', Action: 'cloudwatch:GetMetricData', Resource: '*' },
    {
      Sid: 'ReferenceHostMetrics',
      Effect: 'Allow',
      Action: 'lightsail:GetInstanceMetricData',
      // Lightsail은 이 동작을 instance로 좁히지 못한다. instance ARN만 허용하면 늘 거절된다.
      Resource: '*',
    },
  ];
}

const same = (left, right) => stable(left) === stable(right);
function stable(value) {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (value && typeof value === 'object')
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stable(value[key])}`)
      .join(',')}}`;
  return JSON.stringify(value) ?? 'undefined';
}

const namesIn = (value) =>
  [...JSON.stringify(value).matchAll(/"Ref":"(\w+)"|"Fn::GetAtt":\["(\w+)"|\$\{(\w+)/gu)].map(
    (match) => match[1] ?? match[2] ?? match[3],
  );

/** 참조 host만 만드는 범위와 전체를 만드는 범위가 정한 대로 갈리는지. */
function scopeProblems({ Parameters = {}, Conditions, Resources = {}, Outputs = {} }) {
  const problems = [];
  const { Description, ...scope } = Parameters.Scope ?? {};
  if (!Description || !same(scope, SCOPE)) problems.push('Parameters.Scope: not the agreed choice');
  if (!same(Conditions, CONDITIONS)) problems.push('Conditions: not the agreed condition');
  for (const [name, { Condition }] of Object.entries(Resources)) {
    if (name === 'ReferenceHost') {
      if (Condition !== undefined) problems.push(`${name}.Condition: must be made in every scope`);
    } else if (Condition !== 'Full')
      problems.push(`${name}.Condition: must be made only in the full scope`);
  }
  if (namesIn(Resources.ReferenceHost ?? {}).some((name) => !HOST_PARAMETERS.has(name)))
    problems.push('ReferenceHost: reads a parameter that may change with the scope');
  for (const [name, { Condition, Value }] of Object.entries(Outputs))
    if (Condition !== 'Full' && namesIn(Value).some((used) => used !== 'ReferenceHost'))
      problems.push(`Outputs.${name}: reads a resource the host scope does not have`);
  return problems;
}

/** template이 계약과 다른 곳을 모두 문장으로 낸다. 빈 배열이면 계약대로다. */
export function stackProblems(template) {
  const problems = [];
  const resources = template.Resources ?? {};
  const types = Object.fromEntries(
    Object.entries(resources).map(([name, { Type }]) => [name, Type]),
  );
  if (!same(types, RESOURCE_TYPES))
    problems.push('resources: the set of resources or their types changed');

  for (const [name, property, value] of FIXED_PROPERTIES)
    if (!same(resources[name]?.Properties?.[property], value))
      problems.push(`${name}.${property}: not the agreed value`);
  for (const [name, { Properties = {} }] of Object.entries(resources)) {
    const covered = new Set([
      ...WITHOUT_EFFECT,
      ...(CHECKED_BY_RULES[name] ?? []),
      ...FIXED_PROPERTIES.filter(([resource]) => resource === name).map(([, property]) => property),
    ]);
    for (const property of Object.keys(Properties))
      if (!covered.has(property))
        problems.push(`${name}.${property}: the contract does not cover it`);
  }
  for (const [label, [read, value]] of Object.entries(FIXED_LISTS))
    if (!same(read(resources), value)) problems.push(`${label}: not the agreed list`);

  for (const [name, { Type, Properties = {} }] of Object.entries(resources)) {
    const tag = (Properties.Tags ?? []).find(({ Key }) => Key === RUN_TAG);
    if (!WITHOUT_TAGS.has(Type) && !same(tag?.Value, { Ref: 'RunId' }))
      problems.push(`${name}: run tag is missing`);
    if ((Properties.Tags ?? []).some(({ Key }) => Key === 'dormduri-deploy-target'))
      problems.push(`${name}: the deploy tag would make CD deploy here`);
  }
  for (const name of ['Database', 'DatabaseLog'])
    for (const policy of ['DeletionPolicy', 'UpdateReplacePolicy'])
      if (resources[name]?.[policy] !== 'Delete')
        problems.push(`${name}.${policy}: must be Delete`);
  for (const [name, { DeletionPolicy = 'Delete' }] of Object.entries(resources))
    if (DeletionPolicy !== 'Delete')
      problems.push(`${name}.DeletionPolicy: must not keep the resource`);

  problems.push(...scopeProblems(template));

  if (resources.LoadRole?.Properties?.ManagedPolicyArns)
    problems.push('LoadRole: managed policies are not allowed');
  const volumes = resources.LoadHost?.Properties?.BlockDeviceMappings ?? [];
  if (
    !volumes.length ||
    volumes.some(({ Ebs }) => Ebs?.DeleteOnTermination !== true || Ebs?.Encrypted !== true)
  )
    problems.push('LoadHost: every volume must be encrypted and deleted with the instance');

  // 회차 공개키로 덮어써야 key 이름을 주지 않을 때 함께 등록되는 Region 기본 key가 남지 않는다.
  const userData = resources.ReferenceHost?.Properties?.UserData?.['Fn::Sub'] ?? '';
  if (
    !/printf '%s\\n' '\$\{ReferenceSshPublicKey\}' > \/home\/ubuntu\/\.ssh\/authorized_keys\n/u.test(
      userData,
    )
  )
    problems.push('ReferenceHost.UserData: authorized_keys is not replaced by the run key');
  const parameters = JSON.stringify(template.Parameters ?? {});
  if (/password|secret/iu.test(parameters))
    problems.push('Parameters: a secret must not be a parameter');
  return problems;
}
