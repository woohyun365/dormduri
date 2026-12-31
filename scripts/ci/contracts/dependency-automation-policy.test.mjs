import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';

import {
  assertSingleVersionUpdateOwner,
  detectVersionUpdateOwners,
  mapRenovateOwnerGroups,
  parsePnpmWorkspaceDependencySurface,
  validateHostedRenovateConfig,
} from './dependency-automation-policy.mjs';

const dependabotConfigPath = resolve(process.cwd(), '.github/dependabot.yml');
const dependabotConfig = existsSync(dependabotConfigPath)
  ? readFileSync(dependabotConfigPath, 'utf8')
  : '';
const renovateConfig = JSON.parse(readFileSync(resolve(process.cwd(), 'renovate.json'), 'utf8'));
const renovateOwnerGroups = JSON.parse(
  readFileSync(
    resolve(process.cwd(), 'scripts/ci/contracts/fixtures/renovate-owner-groups.json'),
    'utf8',
  ),
);

function collectDependencyDeclarations() {
  const manifestPaths = [
    'package.json',
    'packages/database/package.json',
    'packages/legal/contract/package.json',
    'packages/legal/util/package.json',
    'packages/account/contract/package.json',
    'packages/profile/contract/package.json',
    'packages/profile/util/package.json',
    'packages/safety/contract/package.json',
    'packages/safety/util/package.json',
    'packages/moderation/util/package.json',
    'packages/notifications/contract/package.json',
    'packages/product-metrics/contract/package.json',
    'packages/shared/package.json',
    'packages/eslint-config/package.json',
    'packages/tsconfig/package.json',
    'apps/api/package.json',
    'apps/web/package.json',
  ];

  const declarations = manifestPaths.flatMap((manifestPath) => {
    const manifest = JSON.parse(readFileSync(resolve(process.cwd(), manifestPath), 'utf8'));
    return Object.entries({
      ...manifest.dependencies,
      ...manifest.devDependencies,
      ...manifest.optionalDependencies,
    });
  });
  const uniqueNames = (entries) => [...new Set(entries.map(([packageName]) => packageName))].sort();

  return {
    all: uniqueNames(declarations),
    catalog: uniqueNames(declarations.filter(([, version]) => version === 'catalog:')),
    inline: uniqueNames(
      declarations.filter(
        ([, version]) => version !== 'catalog:' && !String(version).startsWith('workspace:'),
      ),
    ),
    workspace: uniqueNames(
      declarations.filter(([, version]) => String(version).startsWith('workspace:')),
    ),
  };
}

const RENOVATE_ONLY = {
  npm: ['renovate'],
  'github-actions': ['renovate'],
  docker: ['renovate'],
  'docker-compose': ['renovate'],
};

test('keeps Renovate as the only version-update owner for every ecosystem', () => {
  const owners = detectVersionUpdateOwners({ dependabotConfig, renovateConfig });

  assert.equal(dependabotConfig, '');
  assert.equal(existsSync(resolve(process.cwd(), '.github/dependabot.yaml')), false);
  assert.deepEqual(owners, RENOVATE_ONLY);
  assert.doesNotThrow(() => assertSingleVersionUpdateOwner(owners));
});

test('rejects Dependabot and Renovate owning the same ecosystem', () => {
  const owners = detectVersionUpdateOwners({
    dependabotConfig: `version: 2
updates:
  - package-ecosystem: 'npm'
    directory: '/'
  - package-ecosystem: 'docker-compose'
    directory: '/infra/user-host'
`,
    renovateConfig,
  });

  assert.deepEqual(owners.npm, ['dependabot', 'renovate']);
  assert.deepEqual(owners['docker-compose'], ['dependabot', 'renovate']);
  assert.deepEqual(owners.docker, ['renovate']);
  assert.throws(() => assertSingleVersionUpdateOwner(owners), /exactly one active npm/u);
});

test('does not count a Dependabot ecosystem paused with a zero pull request limit', () => {
  const owners = detectVersionUpdateOwners({
    dependabotConfig: `version: 2
updates:
  - package-ecosystem: 'github-actions'
    directory: '/'
    open-pull-requests-limit: 0
`,
    renovateConfig,
  });

  assert.deepEqual(owners['github-actions'], ['renovate']);
});

test('rejects an ecosystem without a version-update owner', () => {
  const disabled = detectVersionUpdateOwners({
    renovateConfig: { ...renovateConfig, enabled: false },
  });
  assert.deepEqual(disabled.npm, []);
  assert.throws(() => assertSingleVersionUpdateOwner(disabled), /exactly one active npm/u);

  const npmOnly = detectVersionUpdateOwners({ renovateConfig: { enabledManagers: ['npm'] } });
  assert.deepEqual(npmOnly['github-actions'], []);
  assert.throws(
    () => assertSingleVersionUpdateOwner(npmOnly),
    /exactly one active github-actions/u,
  );
});

test('keeps the hosted Renovate policy active on dev with base branch config merged', () => {
  const policy = validateHostedRenovateConfig(renovateConfig);

  assert.equal(policy.enabled, true);
  // nodenv reads .node-version and has no Dependabot ecosystem, so it adds no second owner to check.
  assert.deepEqual(policy.enabledManagers, [
    'npm',
    'github-actions',
    'dockerfile',
    'docker-compose',
    'nodenv',
    'custom.regex',
  ]);
  assert.deepEqual(policy.baseBranchPatterns, ['dev']);
  assert.equal(policy.useBaseBranchConfig, 'merge');
  assert.notEqual(policy.configMigration, true);
  assert.deepEqual(policy.dependencyDashboard, { enabled: true });
  assert.ok(policy.prConcurrentLimit <= 5);
  assert.ok(policy.prHourlyLimit <= 2);
  assert.equal(policy.vulnerabilityAlerts.prConcurrentLimit, 5);
  assert.equal(policy.minimumReleaseAge, '3 days');
  assert.equal(policy.toolSettings.nodeMaxMemory, 1536);
  assert.equal(policy.env, undefined);

  for (const [mutate, message] of [
    [(config) => delete config.useBaseBranchConfig, /useBaseBranchConfig must be merge/u],
    [(config) => (config.configMigration = true), /configMigration PRs must stay off/u],
    [(config) => (config.dependencyDashboard = true), /dependencyDashboard must remain enabled/u],
    [
      (config) => (config.dependencyDashboard = { enabled: false }),
      /dependencyDashboard must remain enabled/u,
    ],
    [(config) => delete config.dependencyDashboard, /dependencyDashboard must remain enabled/u],
    [(config) => (config.enabledManagers = ['npm']), /enabledManagers must contain exactly/u],
    [
      (config) =>
        (config.enabledManagers = config.enabledManagers.filter((manager) => manager !== 'nodenv')),
      /enabledManagers must contain exactly .*nodenv/u,
    ],
    [(config) => delete config.vulnerabilityAlerts, /vulnerabilityAlerts.prConcurrentLimit/u],
    [
      (config) =>
        (config.enabledManagers = config.enabledManagers.filter((m) => m !== 'custom.regex')),
      /enabledManagers must contain exactly .*custom\.regex/u,
    ],
    [(config) => delete config.customManagers, /customManagers must hold exactly/u],
    [
      (config) => (config.customManagers[0].managerFilePatterns = ['/.*/']),
      /docker regex manager over workflow files/u,
    ],
    [
      (config) =>
        (config.customManagers[0].matchStrings = [
          config.customManagers[0].matchStrings[0].replace(
            '(?<currentDigest>sha256:[a-f0-9]{64})',
            'latest',
          ),
        ]),
      /docker regex manager over workflow files/u,
    ],
    [(config) => (config.customManagers[0].datasourceTemplate = 'npm'), /docker regex manager/u],
  ]) {
    const config = structuredClone(renovateConfig);
    mutate(config);
    assert.throws(() => validateHostedRenovateConfig(config), message);
  }
});

test('lets GitHub auto-merge squash non-major updates only when green', () => {
  const policy = validateHostedRenovateConfig(renovateConfig);
  const automergeRules = policy.packageRules.filter((rule) => rule.automerge === true);

  assert.equal(policy.automerge, false);
  assert.equal(policy.automergeType, 'pr');
  assert.equal(policy.automergeStrategy, 'squash');
  assert.equal(policy.platformAutomerge, true);
  assert.equal(policy.rebaseWhen, 'behind-base-branch');
  assert.ok(automergeRules.length > 0);
  assert.ok(automergeRules.every((rule) => !rule.matchUpdateTypes.includes('major')));
  assert.deepEqual(
    automergeRules
      .filter((rule) => rule.matchUpdateTypes.includes('digest'))
      .map((rule) => rule.matchDatasources),
    [['docker']],
  );

  for (const [mutate, message] of [
    [(config) => (config.platformAutomerge = false), /platformAutomerge must be true/u],
    [(config) => delete config.rebaseWhen, /rebaseWhen must keep/u],
    [(config) => (config.rebaseWhen = 'auto'), /rebaseWhen must keep/u],
    [(config) => (config.digest = { automerge: true }), /digest must not override automerge/u],
    [(config) => (config.patch = { rebaseWhen: 'never' }), /patch must not override rebaseWhen/u],
    [
      (config) => (config.lockFileMaintenance = { platformAutomerge: false }),
      /lockFileMaintenance must not override platformAutomerge/u,
    ],
    [(config) => (config.automergeStrategy = 'merge-commit'), /automergeStrategy must be squash/u],
    [(config) => (config.rebaseWhen = 'conflicted'), /rebaseWhen must keep/u],
    [(config) => (config.rebaseWhen = 'never'), /rebaseWhen must keep/u],
    [(config) => (config.automerge = true), /top-level automerge must stay false/u],
    [
      (config) => (config.vulnerabilityAlerts.automerge = true),
      /vulnerability fixes must automerge only/u,
    ],
    [
      (config) => config.packageRules.push({ matchUpdateTypes: ['major'], automerge: true }),
      /must match only minor, patch, or digest/u,
    ],
    [
      (config) => config.packageRules.push({ matchUpdateTypes: ['digest'], automerge: true }),
      /digest automerge must stay limited to Docker images/u,
    ],
    [
      (config) =>
        config.packageRules.push({
          matchUpdateTypes: ['patch'],
          automerge: true,
          platformAutomerge: false,
        }),
      /packageRules must not override platformAutomerge/u,
    ],
    [
      (config) => (config.vulnerabilityAlerts.platformAutomerge = false),
      /vulnerabilityAlerts must not override platformAutomerge/u,
    ],
    [
      (config) => (config.vulnerabilityAlerts.rebaseWhen = 'never'),
      /vulnerabilityAlerts must not override rebaseWhen/u,
    ],
    [
      (config) =>
        config.packageRules.push({ matchManagers: ['github-actions'], rebaseWhen: 'conflicted' }),
      /packageRules must not override rebaseWhen/u,
    ],
    [
      (config) =>
        config.packageRules.push({
          matchManagers: ['docker-compose'],
          dependencyDashboardApproval: false,
        }),
      /must not lift the major dependency-dashboard approval/u,
    ],
    [
      (config) => {
        config.packageRules = config.packageRules.filter((rule) => rule.automerge !== true);
      },
      /a non-major automerge rule must exist/u,
    ],
    [
      (config) => {
        const automergeRules = config.packageRules.filter((rule) => rule.automerge === true);
        config.packageRules = [
          ...config.packageRules.filter((rule) => rule.automerge !== true),
          ...automergeRules,
        ];
      },
      /automerge rules must come before the group rules/u,
    ],
  ]) {
    const config = structuredClone(renovateConfig);
    mutate(config);
    assert.throws(() => validateHostedRenovateConfig(config), message);
  }

  // DS-R19: a person stops one group by setting automerge to false on its group rule.
  const stoppedGroup = structuredClone(renovateConfig);
  stoppedGroup.packageRules.find((rule) => rule.groupName === 'postgres-image').automerge = false;
  assert.doesNotThrow(() => validateHostedRenovateConfig(stoppedGroup));
});

// Renovate's string pattern rules (lib/util/string-match.ts): an entry written as /…/ or !/…/ is a regex, a leading !
// negates it, and a name matches a list with only negated entries when every negation holds. Only regex entries are
// evaluated here.
function renovatePatternMatches(input, pattern) {
  assert.match(pattern, /^!?\/.*\/i?$/u, `${pattern} must be a Renovate regex pattern`);
  const body = pattern.replace(/^!?\//u, '').replace(/\/i?$/u, '');
  const matched = new RegExp(body, pattern.endsWith('i') ? 'iu' : 'u').test(input);
  return pattern.startsWith('!') ? !matched : matched;
}

function renovatePatternListMatches(input, patterns) {
  const positive = patterns.filter((pattern) => !pattern.startsWith('!'));
  const negative = patterns.filter((pattern) => pattern.startsWith('!'));
  if (positive.length && !positive.some((pattern) => renovatePatternMatches(input, pattern))) {
    return false;
  }
  return negative.every((pattern) => renovatePatternMatches(input, pattern));
}

// Renovate's own log messages (renovatebot/renovate 6df00623, lib/workers/repository/update/branch/status-checks.ts and
// lib/workers/repository/process/lookup/filter-checks.ts).
const BRANCH_TIMESTAMP_OPTIONAL_WARNING =
  "Some upgrade(s) did not have a releaseTimestamp, but as we're running with minimumReleaseAgeBehaviour=timestamp-optional, proceeding. See debug logs for more information";
const LOOKUP_TIMESTAMP_OPTIONAL_WARNING =
  "Some release(s) did not have a releaseTimestamp, but as we're running with minimumReleaseAgeBehaviour=timestamp-optional, proceeding. See debug logs for more information";

test('lets only Docker Hub digest updates pass the stability check without a release timestamp', () => {
  const policy = validateHostedRenovateConfig(renovateConfig);
  const behaviourRules = policy.packageRules.filter(
    (rule) => rule.minimumReleaseAgeBehaviour !== undefined,
  );

  // Every other datasource and update type keeps the default timestamp-required.
  assert.equal(policy.minimumReleaseAgeBehaviour, undefined);
  assert.equal(policy.vulnerabilityAlerts.minimumReleaseAgeBehaviour, undefined);
  assert.equal(policy.digest, undefined);
  assert.equal(policy.minimumReleaseAge, '3 days');
  assert.equal(behaviourRules.length, 1);
  const [dockerHubDigest] = behaviourRules;
  assert.deepEqual(Object.keys(dockerHubDigest).sort(), [
    'description',
    'matchDatasources',
    'matchPackageNames',
    'matchUpdateTypes',
    'minimumReleaseAgeBehaviour',
  ]);
  assert.deepEqual(dockerHubDigest.matchDatasources, ['docker']);
  assert.deepEqual(dockerHubDigest.matchUpdateTypes, ['digest']);
  assert.deepEqual(dockerHubDigest.matchPackageNames, ['!/^[^/]*[.:][^/]*\\//']);
  assert.equal(dockerHubDigest.minimumReleaseAgeBehaviour, 'timestamp-optional');
  // The reason, the residual risk and the removal condition stay next to the rule.
  assert.match(dockerHubDigest.description, /renovatebot\/renovate#45236/u);
  assert.match(dockerHubDigest.description, /tag_last_pushed/u);
  assert.match(dockerHubDigest.description, /Docker Hub tags API fails/u);
  assert.match(dockerHubDigest.description, /renovatebot\/renovate#46645/u);

  // The pattern repeats Renovate's registry test (lib/modules/datasource/docker/common.ts getRegistryRepository): with
  // more than one path segment, a first segment holding a . or : names a registry host; any other name is a Docker Hub
  // repository. The pinned inventory images are compared with that test rather than asserted to be Docker Hub, so an
  // infra change that adds another registry's image keeps this repo-policy test green and that image keeps waiting.
  const { images } = JSON.parse(
    readFileSync(resolve(process.cwd(), 'infra/tooling/image-inventory.json'), 'utf8'),
  );
  const hasRegistryHost = (name) => {
    const [first, ...rest] = name.split('/');
    return rest.length > 0 && /[.:]/u.test(first);
  };
  const pinnedRepositories = [...new Set(images.map(({ repository }) => repository))];
  assert.ok(pinnedRepositories.length > 0);
  for (const name of pinnedRepositories) {
    assert.equal(
      renovatePatternListMatches(name, dockerHubDigest.matchPackageNames),
      !hasRegistryHost(name),
      name,
    );
  }
  for (const name of ['node', 'library/node', 'grafana/loki', 'docker/dockerfile', 'foo.bar']) {
    assert.equal(
      renovatePatternListMatches(name, dockerHubDigest.matchPackageNames),
      true,
      `${name} is a Docker Hub image`,
    );
  }
  // Other registries publish no release timestamp, so their digest updates keep timestamp-required. A Docker Hub
  // name written with a docker.io host is left out too and keeps waiting like before.
  for (const name of [
    'ghcr.io/owner/image',
    'quay.io/prometheus/prometheus',
    'public.ecr.aws/docker/library/node',
    'registry.k8s.io/pause',
    'mcr.microsoft.com/dotnet/runtime',
    'localhost:5000/app',
    'docker.io/library/node',
  ]) {
    assert.equal(
      renovatePatternListMatches(name, dockerHubDigest.matchPackageNames),
      false,
      `${name} is not a Docker Hub image`,
    );
  }

  // The rule logs the branch-level warning for every Docker digest branch, so only that warning moves to info. The
  // lookup-level warning means a lookup aged nothing (the Docker Hub tags API failed) and stays on the Dashboard.
  assert.deepEqual(policy.logLevelRemap, [
    {
      matchMessage:
        "/^Some upgrade\\(s\\) did not have a releaseTimestamp, but as we're running with minimumReleaseAgeBehaviour=timestamp-optional, proceeding/",
      newLogLevel: 'info',
    },
  ]);
  const [branchRemap] = policy.logLevelRemap;
  assert.equal(
    renovatePatternMatches(BRANCH_TIMESTAMP_OPTIONAL_WARNING, branchRemap.matchMessage),
    true,
  );
  assert.equal(
    renovatePatternMatches(LOOKUP_TIMESTAMP_OPTIONAL_WARNING, branchRemap.matchMessage),
    false,
  );

  const dockerHubDigestOf = (config) =>
    config.packageRules.find((rule) => rule.minimumReleaseAgeBehaviour !== undefined);
  for (const [mutate, message] of [
    [
      (config) => (config.minimumReleaseAgeBehaviour = 'timestamp-optional'),
      /only the Docker Hub digest rule may set minimumReleaseAgeBehaviour/u,
    ],
    [
      (config) => (config.vulnerabilityAlerts.minimumReleaseAgeBehaviour = 'timestamp-optional'),
      /only the Docker Hub digest rule may set minimumReleaseAgeBehaviour/u,
    ],
    [
      (config) => (config.digest = { minimumReleaseAgeBehaviour: 'timestamp-optional' }),
      /only the Docker Hub digest rule may set minimumReleaseAgeBehaviour/u,
    ],
    [
      (config) =>
        config.packageRules.push({
          matchDatasources: ['npm'],
          minimumReleaseAgeBehaviour: 'timestamp-optional',
        }),
      /only the Docker Hub digest rule may set minimumReleaseAgeBehaviour/u,
    ],
    [
      (config) => delete dockerHubDigestOf(config).matchDatasources,
      /timestamp-optional must stay limited to Docker Hub digest updates/u,
    ],
    [
      (config) => (dockerHubDigestOf(config).matchDatasources = ['docker', 'github-digest']),
      /timestamp-optional must stay limited to Docker Hub digest updates/u,
    ],
    [
      (config) => delete dockerHubDigestOf(config).matchUpdateTypes,
      /timestamp-optional must stay limited to Docker Hub digest updates/u,
    ],
    [
      (config) => (dockerHubDigestOf(config).matchUpdateTypes = ['digest', 'patch']),
      /timestamp-optional must stay limited to Docker Hub digest updates/u,
    ],
    [
      (config) => delete dockerHubDigestOf(config).matchPackageNames,
      /timestamp-optional must stay limited to Docker Hub digest updates/u,
    ],
    [
      (config) => (dockerHubDigestOf(config).matchPackageNames = ['*']),
      /timestamp-optional must stay limited to Docker Hub digest updates/u,
    ],
    [
      (config) => (dockerHubDigestOf(config).minimumReleaseAge = null),
      /timestamp-optional must stay limited to Docker Hub digest updates/u,
    ],
    [
      (config) =>
        (config.logLevelRemap = [
          {
            matchMessage:
              "/Some .+ did not have a releaseTimestamp, but as we're running with minimumReleaseAgeBehaviour=timestamp-optional, proceeding/",
            newLogLevel: 'info',
          },
        ]),
      /logLevelRemap must lower only the branch-level timestamp-optional warning/u,
    ],
    [
      (config) => delete config.logLevelRemap,
      /logLevelRemap must lower only the branch-level timestamp-optional warning/u,
    ],
    [
      (config) => {
        config.packageRules = config.packageRules.filter(
          (rule) => rule.minimumReleaseAgeBehaviour === undefined,
        );
      },
      /logLevelRemap is only for the Docker Hub digest rule warning/u,
    ],
    // The lookup holds a young digest only under internalChecksFilter strict, which also keeps an open branch from
    // moving to it; loosening it would let a Docker Hub digest through without the wait.
    [
      (config) => (config.internalChecksFilter = 'flexible'),
      /internalChecksFilter must stay strict/u,
    ],
    [
      (config) =>
        config.packageRules.push({ matchDatasources: ['docker'], internalChecksFilter: 'none' }),
      /internalChecksFilter must stay strict/u,
    ],
    // Another registry for docker lookups gives bare names no release timestamp, so the pattern would skip the wait.
    [
      (config) => (config.registryUrls = ['https://mirror.gcr.io']),
      /docker lookups must stay on Docker Hub/u,
    ],
    [
      (config) =>
        config.packageRules.push({
          matchDatasources: ['docker'],
          registryUrls: ['https://mirror.gcr.io'],
        }),
      /docker lookups must stay on Docker Hub/u,
    ],
    [
      (config) =>
        config.packageRules.push({
          matchPackageNames: ['node'],
          defaultRegistryUrls: ['https://mirror.gcr.io'],
        }),
      /docker lookups must stay on Docker Hub/u,
    ],
    [
      (config) => (config.customManagers[0].registryUrlTemplate = 'https://mirror.gcr.io'),
      /docker lookups must stay on Docker Hub/u,
    ],
    // Renovate matches matchDatasources as case-insensitive globs, regexes and negations, each of which reaches docker.
    ...[['!npm'], ['/^dock/'], ['dock*'], ['Docker']].map((matchDatasources) => [
      (config) =>
        config.packageRules.push({ matchDatasources, registryUrls: ['https://mirror.gcr.io'] }),
      /docker lookups must stay on Docker Hub/u,
    ]),
  ]) {
    const config = structuredClone(renovateConfig);
    mutate(config);
    assert.throws(() => validateHostedRenovateConfig(config), message);
  }

  // A registry for another datasource and an explicit strict leave Docker Hub digest updates waiting.
  for (const mutate of [
    (config) =>
      config.packageRules.push({
        matchDatasources: ['npm'],
        registryUrls: ['https://registry.npmjs.org'],
      }),
    (config) =>
      config.packageRules.push({
        matchDatasources: ['github-tags', 'node-version'],
        registryUrls: ['https://example.invalid'],
      }),
    (config) => (config.internalChecksFilter = 'strict'),
  ]) {
    const config = structuredClone(renovateConfig);
    mutate(config);
    assert.doesNotThrow(() => validateHostedRenovateConfig(config));
  }

  // Once Renovate fixes the branch-level check, the rule and the remap go together.
  const upstreamFixed = structuredClone(renovateConfig);
  upstreamFixed.packageRules = upstreamFixed.packageRules.filter(
    (rule) => rule.minimumReleaseAgeBehaviour === undefined,
  );
  delete upstreamFixed.logLevelRemap;
  assert.doesNotThrow(() => validateHostedRenovateConfig(upstreamFixed));
});

test('fails closed when the Node heap guard for pnpm 11.x and earlier is missing or enlarged', () => {
  const missingGuard = structuredClone(renovateConfig);
  delete missingGuard.toolSettings;
  assert.throws(
    () => validateHostedRenovateConfig(missingGuard),
    /nodeMaxMemory must equal 1536 MiB/u,
  );

  const enlargedGuard = structuredClone(renovateConfig);
  enlargedGuard.toolSettings.nodeMaxMemory = 2560;
  assert.throws(
    () => validateHostedRenovateConfig(enlargedGuard),
    /nodeMaxMemory must equal 1536 MiB/u,
  );
});

test('does not treat pnpm worker overrides as a proved hosted OOM fix', () => {
  const config = structuredClone(renovateConfig);
  config.env = { PNPM_MAX_WORKERS: '1', PNPM_WORKERS: '1' };

  assert.throws(
    () => validateHostedRenovateConfig(config),
    /must not assume unproven PNPM_WORKERS overrides/u,
  );
});

test('maps every external direct dependency to exactly one owner group or a parent pin', () => {
  const currentDependencies = collectDependencyDeclarations().all;
  const expectedDependencies = [
    ...Object.values(renovateOwnerGroups.groups).flat(),
    ...renovateOwnerGroups.parentPinnedPackages,
    ...renovateOwnerGroups.ignoredPackages,
  ].sort();
  const externalDependencies = currentDependencies.filter(
    (packageName) =>
      !renovateOwnerGroups.ignoredPackages.includes(packageName) &&
      !renovateOwnerGroups.parentPinnedPackages.includes(packageName),
  );
  const assignments = mapRenovateOwnerGroups(renovateConfig, externalDependencies);

  assert.deepEqual(expectedDependencies, currentDependencies);
  for (const [groupName, packageNames] of Object.entries(renovateOwnerGroups.groups)) {
    for (const packageName of packageNames) {
      assert.equal(assignments[packageName], groupName);
    }
  }
});

test('keeps a parent-pinned dependency out of every owner group and off Renovate updates', () => {
  // cron stays on the exact version @nestjs/schedule pins: SchedulerRegistry takes that cron's CronJob type, so a
  // cron-only update installs a second cron and breaks the API typecheck (#1046).
  assert.deepEqual(renovateOwnerGroups.parentPinnedPackages, ['cron']);
  for (const packageName of renovateOwnerGroups.parentPinnedPackages) {
    assert.throws(
      () => mapRenovateOwnerGroups(renovateConfig, [packageName]),
      /must map to exactly one Renovate owner group, received: \[\]/u,
    );
    const rules = renovateConfig.packageRules.filter((rule) =>
      rule.matchPackageNames?.includes(packageName),
    );
    assert.equal(rules.length, 1);
    const [disableRule] = rules;
    assert.equal(disableRule.enabled, false);
    assert.deepEqual(disableRule.matchManagers, ['npm']);
    assert.deepEqual(disableRule.matchPackageNames, [packageName]);
    // A rule with no update type turns off every update of the dependency, major included.
    assert.equal(disableRule.matchUpdateTypes, undefined);
    assert.equal(disableRule.groupName, undefined);
  }
});

test('locks catalog, inline, workspace, override, and lockfile inputs explicitly', () => {
  const declarations = collectDependencyDeclarations();
  const workspaceSurface = parsePnpmWorkspaceDependencySurface(
    readFileSync(resolve(process.cwd(), 'pnpm-workspace.yaml'), 'utf8'),
  );

  assert.deepEqual(declarations.catalog, renovateOwnerGroups.managedInputs.catalogPackages);
  assert.deepEqual(declarations.inline, renovateOwnerGroups.managedInputs.inlinePackages);
  assert.deepEqual(declarations.workspace, renovateOwnerGroups.managedInputs.workspacePackages);
  assert.deepEqual(
    workspaceSurface.catalogPackages,
    renovateOwnerGroups.managedInputs.catalogPackages,
  );
  assert.deepEqual(
    workspaceSurface.overrideSelectors,
    renovateOwnerGroups.managedInputs.overrideSelectors,
  );
  assert.equal(renovateOwnerGroups.managedInputs.lockfile, 'pnpm-lock.yaml');
  assert.doesNotThrow(() =>
    readFileSync(resolve(process.cwd(), renovateOwnerGroups.managedInputs.lockfile), 'utf8'),
  );
});

test('keeps major updates dashboard-gated and manual, grouping only the ESLint core pair', () => {
  const majorRule = renovateConfig.packageRules.find(
    (rule) =>
      Array.isArray(rule.matchUpdateTypes) &&
      rule.matchUpdateTypes.length === 1 &&
      rule.matchUpdateTypes[0] === 'major' &&
      rule.dependencyDashboardApproval === true,
  );
  // A group rule that selects major by update type; the pnpm group takes every update type and is checked apart.
  const groupedMajorRules = renovateConfig.packageRules.filter(
    (rule) => rule.groupName && rule.matchUpdateTypes?.includes('major'),
  );

  assert.ok(majorRule);
  assert.equal(majorRule.matchManagers, undefined);
  assert.equal(majorRule.automerge, false);
  assert.equal(
    groupedMajorRules.length,
    1,
    'exactly one group rule (eslint-major) selects major updates',
  );
  assert.deepEqual(groupedMajorRules[0].matchManagers, ['npm']);
  assert.deepEqual(groupedMajorRules[0].matchUpdateTypes, ['major']);
  assert.deepEqual([...groupedMajorRules[0].matchPackageNames].sort(), ['@eslint/js', 'eslint']);
  assert.equal(groupedMajorRules[0].groupName, 'eslint-major');
  assert.equal(groupedMajorRules[0].groupSlug, 'eslint-major');
  assert.equal(groupedMajorRules[0].dependencyDashboardApproval, true);
  assert.equal(groupedMajorRules[0].automerge, false);

  const ungated = structuredClone(renovateConfig);
  ungated.packageRules.find((rule) => rule.dependencyDashboardApproval === true).matchManagers = [
    'npm',
  ];
  assert.throws(() => validateHostedRenovateConfig(ungated), /every manager must keep major/u);

  const eslintMajor = (config) =>
    config.packageRules.find((rule) => rule.groupName === 'eslint-major');
  for (const mutate of [
    (config) =>
      config.packageRules.push({
        matchManagers: ['npm'],
        matchUpdateTypes: ['major'],
        matchPackageNames: ['next', 'react'],
        groupName: 'web-major',
        groupSlug: 'web-major',
        dependencyDashboardApproval: true,
        automerge: false,
      }),
    (config) => eslintMajor(config).matchPackageNames.push('typescript'),
    (config) => (eslintMajor(config).matchPackageNames = ['eslint']),
    (config) => (eslintMajor(config).matchManagers = ['npm', 'github-actions']),
    (config) => (eslintMajor(config).groupName = 'lint-major'),
    (config) => (eslintMajor(config).matchUpdateTypes = ['major', 'minor']),
    (config) => delete eslintMajor(config).dependencyDashboardApproval,
  ]) {
    const config = structuredClone(renovateConfig);
    mutate(config);
    assert.throws(
      () => validateHostedRenovateConfig(config),
      /the only major group must be eslint-major/u,
    );
  }

  const everyTypeGroup = structuredClone(renovateConfig);
  everyTypeGroup.packageRules.push({
    matchManagers: ['npm'],
    matchPackageNames: ['next'],
    groupName: 'next-everything',
    groupSlug: 'next-everything',
  });
  assert.throws(
    () => validateHostedRenovateConfig(everyTypeGroup),
    /only the pnpm-package-manager group may group every update type/u,
  );
});

test('groups non-npm updates so shared pins move in one PR', () => {
  const groups = Object.fromEntries(
    renovateConfig.packageRules
      .filter((rule) => rule.groupName)
      .map((rule) => [rule.groupName, rule]),
  );

  assert.deepEqual(groups['actions-minor-patch'].matchManagers, ['github-actions']);
  assert.deepEqual(groups['postgres-image'].matchPackageNames, ['postgres']);
  assert.deepEqual(groups['node-image'].matchPackageNames, ['node']);
  // The Node images (docker) and .node-version (nodenv, node-version datasource) move in one PR.
  assert.deepEqual(groups['node-image'].matchDatasources, ['docker', 'node-version']);
  // The image pin fragments of the two observability config images (user host infra/observability/compose.images.yml,
  // backoffice host Alloy) pin the same observability images as the local stack; one PR moves them all. The deploy
  // documents hold no image pin, so the PR changes no generated document.
  assert.deepEqual(groups['observability-images'].matchFileNames, [
    'infra/observability/**',
    'infra/backoffice-host/alloy/compose.images.yml',
  ]);
  for (const name of [
    'actions-minor-patch',
    'postgres-image',
    'node-image',
    'observability-images',
  ]) {
    assert.ok(!groups[name].matchUpdateTypes.includes('major'), name);
  }
});

test('the API and Web images share one trixie-slim digest pin on the .node-version major', () => {
  const read = (path) => readFileSync(resolve(process.cwd(), path), 'utf8');
  const references = [
    read('apps/api/docker/Dockerfile').match(/^ARG NODE_IMAGE=(\S+)$/mu)?.[1],
    read('apps/web/docker/Dockerfile').match(/^ARG NODE_IMAGE=(\S+)$/mu)?.[1],
  ];
  const nodeMajor = read('.node-version').trim().split('.')[0];

  assert.equal(new Set(references).size, 1, `Node image references drifted: ${references}`);
  // node-image keeps the tag suffix on every update, so the Debian line changes only in a reviewed PR.
  // The group may carry .node-version and the Docker tags on different days, so only the major is compared.
  assert.match(
    references[0],
    new RegExp(`^node:${nodeMajor}\\.\\d+\\.\\d+-trixie-slim@sha256:[0-9a-f]{64}$`, 'u'),
  );
});

test('shows TypeScript and the ESLint core pair majors as dashboard approval lines', () => {
  const majorGroupsFor = (packageName) =>
    renovateConfig.packageRules
      .filter(
        (rule) =>
          rule.groupName &&
          rule.matchUpdateTypes?.includes('major') &&
          rule.matchPackageNames?.includes(packageName),
      )
      .map((rule) => rule.groupName);

  // TypeScript 7 takes the general major rule as its own approval line; eslint and @eslint/js share one.
  assert.deepEqual(majorGroupsFor('typescript'), []);
  assert.deepEqual(majorGroupsFor('eslint'), ['eslint-major']);
  assert.deepEqual(majorGroupsFor('@eslint/js'), ['eslint-major']);

  for (const packageNames of [['typescript'], ['eslint', '@eslint/js']]) {
    const config = structuredClone(renovateConfig);
    config.packageRules.push({
      description: 'revisit: hide this major again.',
      matchManagers: ['npm'],
      matchUpdateTypes: ['major'],
      matchPackageNames: packageNames,
      enabled: false,
    });
    assert.throws(
      () => validateHostedRenovateConfig(config),
      /updates must stay visible as a dashboard approval line/u,
    );
  }
  const disableAll = structuredClone(renovateConfig);
  disableAll.packageRules.push({ matchManagers: ['npm'], enabled: false });
  assert.throws(
    () => validateHostedRenovateConfig(disableAll),
    /typescript updates must stay visible as a dashboard approval line/u,
  );
  // A regex, glob or negation entry may match a held package, so a disabled rule with one is rejected too.
  for (const pattern of ['/^typescript$/', 'typescript{,-eslint}', 'eslint*', '!next']) {
    const config = structuredClone(renovateConfig);
    config.packageRules.push({ matchPackageNames: [pattern], enabled: false });
    assert.throws(
      () => validateHostedRenovateConfig(config),
      /updates must stay visible as a dashboard approval line/u,
      pattern,
    );
  }
  const disableOther = structuredClone(renovateConfig);
  disableOther.packageRules.push({ matchPackageNames: ['@tabler/icons-react'], enabled: false });
  assert.doesNotThrow(() => validateHostedRenovateConfig(disableOther));
});

test('keeps eslint-config-next with the Web framework owner', () => {
  const assignments = mapRenovateOwnerGroups(renovateConfig, ['eslint-config-next']);

  assert.equal(assignments['eslint-config-next'], 'web-framework');
});

test('separates API framework, persistence, runtime, observability, contract, and test owners', () => {
  const assignments = mapRenovateOwnerGroups(renovateConfig, [
    '@nestjs/common',
    '@prisma/client',
    '@aws-sdk/client-secrets-manager',
    '@prometheus-io/client',
    'zod',
    'supertest',
  ]);

  assert.deepEqual(assignments, {
    '@nestjs/common': 'api-framework',
    '@prisma/client': 'api-persistence',
    '@aws-sdk/client-secrets-manager': 'api-runtime',
    '@prometheus-io/client': 'api-observability',
    zod: 'shared-contract',
    supertest: 'api-test-tooling',
  });
});

test('puts the root and CI pnpm pins on one dashboard approval line for every update type', () => {
  const pnpmRules = renovateConfig.packageRules.filter((rule) =>
    rule.matchPackageNames?.includes('pnpm'),
  );

  assert.equal(pnpmRules.length, 1);
  const [pnpmRule] = pnpmRules;
  assert.deepEqual(pnpmRule.matchManagers, ['npm', 'github-actions']);
  assert.deepEqual(pnpmRule.matchDepTypes, ['packageManager', 'uses-with']);
  assert.deepEqual(pnpmRule.matchPackageNames, ['pnpm']);
  assert.equal(pnpmRule.matchUpdateTypes, undefined);
  assert.equal(pnpmRule.groupName, 'pnpm-package-manager');
  assert.equal(pnpmRule.groupSlug, 'pnpm-package-manager');
  assert.equal(pnpmRule.dependencyDashboardApproval, true);
  assert.equal(pnpmRule.automerge, false);
  assert.equal(pnpmRule.enabled, undefined);
  assert.match(pnpmRule.description, /cold lockfile benchmark/u);
  assert.match(pnpmRule.description, /pnpm\/action-setup/u);
  // The first rule automerges every minor and patch; this later group rule wins and keeps pnpm manual.
  assert.ok(
    renovateConfig.packageRules.indexOf(pnpmRule) >
      renovateConfig.packageRules.findLastIndex((rule) => rule.automerge === true),
  );
  assert.doesNotThrow(() => validateHostedRenovateConfig(renovateConfig));

  const pnpmRuleOf = (config) =>
    config.packageRules.find((rule) => rule.matchPackageNames?.includes('pnpm'));
  // The github-actions manager reads the pnpm/action-setup `version` input as a `pnpm` dependency.
  const rootOnly = structuredClone(renovateConfig);
  pnpmRuleOf(rootOnly).matchManagers = ['npm'];
  pnpmRuleOf(rootOnly).matchDepTypes = ['packageManager'];
  assert.throws(
    () => validateHostedRenovateConfig(rootOnly),
    /pnpm updates must stay on one dashboard approval line for the github-actions uses-with pin/u,
  );

  for (const mutate of [
    (config) => (pnpmRuleOf(config).matchUpdateTypes = ['major']),
    (config) => delete pnpmRuleOf(config).dependencyDashboardApproval,
    (config) => (pnpmRuleOf(config).automerge = undefined),
    (config) => delete pnpmRuleOf(config).groupName,
  ]) {
    const config = structuredClone(renovateConfig);
    mutate(config);
    assert.throws(
      () => validateHostedRenovateConfig(config),
      /pnpm updates must stay on one dashboard approval line/u,
    );
  }

  const disabled = structuredClone(renovateConfig);
  pnpmRuleOf(disabled).enabled = false;
  assert.throws(
    () => validateHostedRenovateConfig(disabled),
    /pnpm updates must stay visible as a dashboard approval line/u,
  );

  const automerged = structuredClone(renovateConfig);
  pnpmRuleOf(automerged).automerge = true;
  assert.throws(
    () => validateHostedRenovateConfig(automerged),
    /automerge rules must match only minor, patch, or digest/u,
  );
});

test('gathers Renovate branch creation and rebase into the nightly KST window while security fixes merge at any time', () => {
  const policy = validateHostedRenovateConfig(renovateConfig);
  const nightly = ['* 22-23,0-6 * * *'];

  assert.equal(policy.timezone, 'Asia/Seoul');
  assert.deepEqual(policy.schedule, nightly);
  assert.deepEqual(policy.automergeSchedule, nightly);
  assert.equal(policy.updateNotScheduled, false);
  assert.deepEqual(policy.vulnerabilityAlerts.automergeSchedule, ['at any time']);
  assert.equal(policy.stopUpdatingLabel, 'stop-updating');

  for (const [mutate, message] of [
    [(config) => delete config.timezone, /timezone must be Asia\/Seoul/u],
    [(config) => (config.timezone = 'UTC'), /timezone must be Asia\/Seoul/u],
    [(config) => (config.schedule = ['at any time']), /schedule must be the nightly window/u],
    [(config) => delete config.schedule, /schedule must be the nightly window/u],
    [
      (config) => (config.automergeSchedule = ['* 0-23 * * *']),
      /automergeSchedule must be the nightly window/u,
    ],
    [(config) => delete config.updateNotScheduled, /updateNotScheduled must be false/u],
    [(config) => (config.updateNotScheduled = true), /updateNotScheduled must be false/u],
    [
      (config) => (config.packageRules[0].schedule = ['at any time']),
      /packageRules must not override schedule/u,
    ],
    [
      (config) => (config.packageRules[0].automergeSchedule = ['at any time']),
      /packageRules must not override automergeSchedule/u,
    ],
    [
      (config) => delete config.vulnerabilityAlerts.automergeSchedule,
      /vulnerability fixes must automerge at any time/u,
    ],
    [
      (config) => (config.vulnerabilityAlerts.automergeSchedule = ['* 22-23,0-6 * * *']),
      /vulnerability fixes must automerge at any time/u,
    ],
    [
      (config) => (config.vulnerabilityAlerts.schedule = ['* 22-23,0-6 * * *']),
      /vulnerabilityAlerts must not set schedule/u,
    ],
    [(config) => delete config.stopUpdatingLabel, /stopUpdatingLabel must be stop-updating/u],
    [
      (config) => (config.stopUpdatingLabel = 'renovate-stop'),
      /stopUpdatingLabel must be stop-updating/u,
    ],
  ]) {
    const config = structuredClone(renovateConfig);
    mutate(config);
    assert.throws(() => validateHostedRenovateConfig(config), message);
  }
});
