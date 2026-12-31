// Each ecosystem has exactly one version-update owner. Dependabot ecosystems map to the Renovate manager that owns them.
export const VERSION_UPDATE_ECOSYSTEMS = {
  npm: { dependabot: 'npm', renovate: 'npm' },
  'github-actions': { dependabot: 'github-actions', renovate: 'github-actions' },
  docker: { dependabot: 'docker', renovate: 'dockerfile' },
  'docker-compose': { dependabot: 'docker-compose', renovate: 'docker-compose' },
};

// Renovate managers with no Dependabot ecosystem. Renovate is their only possible owner, so the single-owner check
// does not cover them; nodenv keeps .node-version on the Node line of the node-image group. custom.regex updates only the
// workflow build tool images pinned as `<NAME>_IMAGE` env values (validateWorkflowImageManager).
export const RENOVATE_ONLY_MANAGERS = ['nodenv', 'custom.regex'];

// The one custom manager: a regex manager limited to workflow files that captures a docker tag and digest, so a build
// tool image used inside a run script has the same owner and pin rule as every other image.
function validateWorkflowImageManager(managers) {
  if (!Array.isArray(managers) || managers.length !== 1) {
    throw new TypeError('customManagers must hold exactly the workflow image regex manager');
  }
  const [manager] = managers;
  const patterns = manager.managerFilePatterns ?? [];
  const strings = manager.matchStrings ?? [];
  if (
    manager.customType !== 'regex' ||
    manager.datasourceTemplate !== 'docker' ||
    patterns.length !== 1 ||
    !patterns[0].startsWith('/^\\.github/workflows/') ||
    strings.length !== 1 ||
    !strings[0].includes('_IMAGE: ') ||
    !strings[0].includes('(?<currentDigest>sha256:[a-f0-9]{64})')
  ) {
    throw new TypeError(
      'the custom manager must be a docker regex manager over workflow files that captures <NAME>_IMAGE tag and digest',
    );
  }
}

function extractDependabotBlocks(config, ecosystem) {
  if (typeof config !== 'string') return [];
  const blocks = config.split(/\n(?=\s*-\s+package-ecosystem:)/u);
  const pattern = new RegExp(`package-ecosystem:\\s*['"]${ecosystem}['"]`, 'u');
  return blocks.filter((block) => pattern.test(block));
}

function isDependabotVersionUpdateActive(config, ecosystem) {
  return extractDependabotBlocks(config, ecosystem).some(
    (block) => !/open-pull-requests-limit:\s*0(?:\s|$)/u.test(block),
  );
}

function isRenovateManagerActive(config, manager) {
  if (!config || typeof config !== 'object' || Array.isArray(config)) return false;
  if (config.enabled === false) return false;
  return Array.isArray(config.enabledManagers) && config.enabledManagers.includes(manager);
}

const RENOVATE_OWNER_GROUPS = [
  'lint-tooling',
  'web-framework',
  'sentry',
  'web-test-storybook',
  'api-framework',
  'api-persistence',
  'api-runtime',
  'api-observability',
  'shared-contract',
  'api-test-tooling',
  'nx',
];

const HOSTED_RENOVATE_NODE_MAX_MEMORY_MIB = 1536;

function assertStringArray(value, fieldName) {
  if (
    !Array.isArray(value) ||
    value.length === 0 ||
    value.some((item) => typeof item !== 'string')
  ) {
    throw new TypeError(`${fieldName} must be a non-empty string array`);
  }
}

function sameMembers(actual, expected) {
  return (
    Array.isArray(actual) &&
    actual.length === expected.length &&
    [...actual].sort().every((value, index) => value === [...expected].sort()[index])
  );
}

function renovateOwnerRules(config) {
  return config.packageRules.filter((rule) => RENOVATE_OWNER_GROUPS.includes(rule.groupName));
}

const AUTOMERGE_UPDATE_TYPES = ['minor', 'patch', 'digest'];
// How and when an automerge branch merges. Only the top level sets them: a packageRule, the vulnerabilityAlerts object
// that Renovate applies to security fixes after the packageRules, or an update-type object (digest, minor, patch, …) would
// override them for its own updates. An update-type object must not set automerge either, so a digest or major object
// cannot turn on automerge for updates that a person reviews.
// Renovate's update-type configuration objects; each applies to every update of that type, beyond one packageRule.
const UPDATE_TYPE_OBJECTS = [
  'major',
  'minor',
  'patch',
  'pin',
  'digest',
  'pinDigest',
  'lockFileMaintenance',
  'rollback',
  'replacement',
];
const AUTOMERGE_CONTRACT_KEYS = [
  'automergeType',
  'automergeStrategy',
  'platformAutomerge',
  'rebaseWhen',
];

// Toolchain updates a person holds back stay on the Dependency Dashboard as approval lines; a disabled rule would hide
// them from the Dashboard.
const DASHBOARD_HELD_PACKAGES = ['typescript', 'eslint', '@eslint/js', 'pnpm'];

// Renovate reads a matchPackageNames entry that starts with / or ! or holds a glob character as a regex, negation or
// glob. This check does not evaluate patterns, so a disabled rule with one counts as hiding every held package.
const isPackageNamePattern = (name) => /^[/!]|[*?{}[\]]/u.test(name);

function validateDashboardVisibility(config) {
  for (const packageName of DASHBOARD_HELD_PACKAGES) {
    const hidden = config.packageRules.some(
      (rule) =>
        rule.enabled === false &&
        (rule.matchPackageNames === undefined ||
          rule.matchPackageNames.includes(packageName) ||
          rule.matchPackageNames.some(isPackageNamePattern)),
    );
    if (hidden) {
      throw new TypeError(
        `${packageName} updates must stay visible as a dashboard approval line, not disabled`,
      );
    }
  }
}

// pnpm is pinned in the root packageManager field (npm manager) and in the CI pnpm/action-setup version input
// (github-actions manager). One group rule puts both pins, for every update type, on one dashboard approval line and
// branch, so they move together and a person merges the PR after the cold lockfile benchmark and CI.
const PNPM_PIN_SURFACES = [
  ['npm', 'packageManager'],
  ['github-actions', 'uses-with'],
];
const PNPM_GROUP = 'pnpm-package-manager';

function validatePnpmPins(config) {
  for (const [manager, depType] of PNPM_PIN_SURFACES) {
    const gated = config.packageRules.some(
      (rule) =>
        rule.enabled !== false &&
        rule.groupName === PNPM_GROUP &&
        rule.dependencyDashboardApproval === true &&
        rule.automerge === false &&
        rule.matchPackageNames?.includes('pnpm') &&
        rule.matchUpdateTypes === undefined &&
        (rule.matchManagers === undefined || rule.matchManagers.includes(manager)) &&
        (rule.matchDepTypes === undefined || rule.matchDepTypes.includes(depType)),
    );
    if (!gated) {
      throw new TypeError(
        `pnpm updates must stay on one dashboard approval line for the ${manager} ${depType} pin`,
      );
    }
  }
}

// Major updates open one PR per dependency. The exception is a group rule that selects major by update type for the
// ESLint core pair, which moves together. The pnpm group takes every update type, majors included, without selecting
// major; it is the only group rule without an update-type filter.
const ESLINT_MAJOR_GROUP = 'eslint-major';

function validateMajorGroups(config) {
  const majorGroups = config.packageRules.filter(
    (rule) => rule.groupName !== undefined && rule.matchUpdateTypes?.includes('major'),
  );
  const [eslintMajor] = majorGroups;
  if (
    majorGroups.length !== 1 ||
    eslintMajor.groupName !== ESLINT_MAJOR_GROUP ||
    eslintMajor.groupSlug !== ESLINT_MAJOR_GROUP ||
    !sameMembers(eslintMajor.matchManagers, ['npm']) ||
    !sameMembers(eslintMajor.matchUpdateTypes, ['major']) ||
    !sameMembers(eslintMajor.matchPackageNames, ['eslint', '@eslint/js']) ||
    eslintMajor.dependencyDashboardApproval !== true ||
    eslintMajor.automerge !== false
  ) {
    throw new TypeError(
      'the only major group must be eslint-major with exactly eslint and @eslint/js, dashboard-gated and manual',
    );
  }

  const everyUpdateTypeGroups = config.packageRules.filter(
    (rule) => rule.groupName !== undefined && rule.matchUpdateTypes === undefined,
  );
  if (everyUpdateTypeGroups.some((rule) => rule.groupName !== PNPM_GROUP)) {
    throw new TypeError('only the pnpm-package-manager group may group every update type');
  }
}

// Renovate turns on GitHub auto-merge (platformAutomerge) for a security, patch, minor or Docker digest update PR, and
// GitHub merges it as soon as CI summary passes, even when the branch is behind dev: the dev ruleset does not require an
// up-to-date branch, and the dev push CI catches a combination that breaks. rebaseWhen is behind-base-branch because with
// platformAutomerge the auto value no longer guarantees that Renovate rebases a branch that falls behind dev.
function validateAutomerge(config) {
  if (config.automerge !== false) throw new TypeError('top-level automerge must stay false');
  if (config.automergeType !== 'pr') throw new TypeError('automergeType must be pr');
  if (config.automergeStrategy !== 'squash')
    throw new TypeError('automergeStrategy must be squash');
  if (config.platformAutomerge !== true) throw new TypeError('platformAutomerge must be true');
  if (config.rebaseWhen !== 'behind-base-branch') {
    throw new TypeError('rebaseWhen must keep automerge branches up to date with dev');
  }
  if (config.vulnerabilityAlerts?.automerge !== undefined) {
    throw new TypeError(
      'vulnerability fixes must automerge only through the non-major packageRules',
    );
  }
  for (const [owner, settings] of [
    ['vulnerabilityAlerts', config.vulnerabilityAlerts ?? {}],
    ...config.packageRules.map((rule) => ['packageRules', rule]),
  ]) {
    for (const key of AUTOMERGE_CONTRACT_KEYS) {
      if (key in settings) throw new TypeError(`${owner} must not override ${key}`);
    }
  }
  for (const updateType of UPDATE_TYPE_OBJECTS) {
    const settings = config[updateType];
    if (!settings || typeof settings !== 'object') continue;
    for (const key of [...AUTOMERGE_CONTRACT_KEYS, 'automerge']) {
      if (key in settings) throw new TypeError(`${updateType} must not override ${key}`);
    }
  }
  if (config.packageRules.some((rule) => rule.dependencyDashboardApproval === false)) {
    throw new TypeError('packageRules must not lift the major dependency-dashboard approval');
  }

  const automergeRules = config.packageRules.filter((rule) => rule.automerge === true);
  if (automergeRules.length === 0) throw new TypeError('a non-major automerge rule must exist');
  for (const rule of automergeRules) {
    if (
      !Array.isArray(rule.matchUpdateTypes) ||
      rule.matchUpdateTypes.length === 0 ||
      rule.matchUpdateTypes.some((updateType) => !AUTOMERGE_UPDATE_TYPES.includes(updateType))
    ) {
      throw new TypeError('automerge rules must match only minor, patch, or digest updates');
    }
    if (
      rule.matchUpdateTypes.includes('digest') &&
      !sameMembers(rule.matchDatasources, ['docker'])
    ) {
      throw new TypeError('digest automerge must stay limited to Docker images');
    }
  }
  // Renovate applies every matching packageRule in order and a later rule wins, so the automerge rules come before the
  // group rules: setting automerge to false on one group rule stops that group (DS-R19).
  const lastAutomergeRule = config.packageRules.findLastIndex((rule) => rule.automerge === true);
  const firstGroupRule = config.packageRules.findIndex((rule) => rule.groupName !== undefined);
  if (firstGroupRule !== -1 && lastAutomergeRule > firstGroupRule) {
    throw new TypeError('automerge rules must come before the group rules');
  }

  const majorRule = config.packageRules.find(
    (rule) =>
      sameMembers(rule.matchUpdateTypes, ['major']) &&
      rule.dependencyDashboardApproval === true &&
      rule.automerge === false,
  );
  if (!majorRule || majorRule.matchManagers !== undefined) {
    throw new TypeError('every manager must keep major updates dashboard-gated and manual');
  }
}

// Renovate holds a digest update for minimumReleaseAge at lookup, aged against the tag's Docker Hub tag_last_pushed, but
// the branch-level stability check reads upgrade.releaseTimestamp, which a digest update never carries, so under the
// default timestamp-required that check stays pending forever (renovatebot/renovate#45236). One packageRule sets
// timestamp-optional for Docker Hub digest updates only; Renovate still ages any release that has a timestamp. Every
// other datasource and update type keeps timestamp-required, so an update without a release timestamp keeps waiting.
// The package pattern leaves out a name whose first path segment holds a . or :, the registry host test of the docker
// datasource; only Docker Hub publishes release timestamps.
const DOCKER_HUB_IMAGE_PATTERN = '!/^[^/]*[.:][^/]*\\//';
const DOCKER_HUB_DIGEST_RULE_KEYS = [
  'description',
  'matchDatasources',
  'matchUpdateTypes',
  'matchPackageNames',
  'minimumReleaseAgeBehaviour',
];
// The rule makes Renovate log this branch-level warning for every Docker digest branch, so only it moves to info. The
// lookup-level warning ("Some release(s) did not have a releaseTimestamp …") marks a lookup that aged nothing and stays
// a warning on the Dependency Dashboard.
const BRANCH_TIMESTAMP_WARNING_PATTERN =
  "/^Some upgrade\\(s\\) did not have a releaseTimestamp, but as we're running with minimumReleaseAgeBehaviour=timestamp-optional, proceeding/";

function validateMinimumReleaseAgeBehaviour(config) {
  // The top level, vulnerabilityAlerts and the update-type objects (digest, minor, …) apply beyond one packageRule.
  const wideSettings = [
    config,
    ...Object.entries(config)
      .filter(([key, value]) => key !== 'packageRules' && value && typeof value === 'object')
      .map(([, value]) => value),
  ];
  const behaviourRules = config.packageRules.filter(
    (rule) => rule.minimumReleaseAgeBehaviour !== undefined,
  );
  if (
    wideSettings.some((settings) => settings.minimumReleaseAgeBehaviour !== undefined) ||
    behaviourRules.length > 1
  ) {
    throw new TypeError('only the Docker Hub digest rule may set minimumReleaseAgeBehaviour');
  }

  const [dockerHubDigest] = behaviourRules;
  if (
    dockerHubDigest &&
    (dockerHubDigest.minimumReleaseAgeBehaviour !== 'timestamp-optional' ||
      typeof dockerHubDigest.description !== 'string' ||
      !sameMembers(Object.keys(dockerHubDigest), DOCKER_HUB_DIGEST_RULE_KEYS) ||
      !sameMembers(dockerHubDigest.matchDatasources, ['docker']) ||
      !sameMembers(dockerHubDigest.matchUpdateTypes, ['digest']) ||
      !sameMembers(dockerHubDigest.matchPackageNames, [DOCKER_HUB_IMAGE_PATTERN]))
  ) {
    throw new TypeError(
      'timestamp-optional must stay limited to Docker Hub digest updates: the docker datasource, the digest update type and the Docker Hub image pattern',
    );
  }

  const remaps = config.logLevelRemap;
  if (!dockerHubDigest) {
    if (remaps !== undefined) {
      throw new TypeError(
        'logLevelRemap is only for the Docker Hub digest rule warning; remove it with the rule',
      );
    }
    return;
  }
  // Under the default internalChecksFilter strict a digest update younger than minimumReleaseAge marks the lookup
  // pending: Renovate neither creates its branch nor updates an open one to it. With timestamp-optional the branch
  // check no longer holds a Docker Hub digest, so strict is the only wait left and must not be loosened.
  if (
    [...wideSettings, ...config.packageRules].some(
      (settings) =>
        settings.internalChecksFilter !== undefined && settings.internalChecksFilter !== 'strict',
    )
  ) {
    throw new TypeError(
      'internalChecksFilter must stay strict so the lookup keeps holding Docker Hub digest updates',
    );
  }
  // A registryUrls value (or the custom manager's registryUrlTemplate) sends a bare image name to that registry, which
  // publishes no release timestamps, so the Docker Hub image pattern would then skip the age check. Renovate matches
  // matchDatasources as case-insensitive globs, regexes and negations, so only a list of plain lowercase datasource
  // names without docker keeps a rule away from the docker datasource.
  const mayMatchDocker = (rule) =>
    !Array.isArray(rule.matchDatasources) ||
    rule.matchDatasources.some((name) => name === 'docker' || !/^[a-z0-9-]+$/u.test(name));
  if (
    [...wideSettings, ...config.packageRules.filter(mayMatchDocker)].some(
      (settings) =>
        settings.registryUrls !== undefined || settings.defaultRegistryUrls !== undefined,
    ) ||
    (config.customManagers ?? []).some((manager) => manager.registryUrlTemplate !== undefined)
  ) {
    throw new TypeError(
      'docker lookups must stay on Docker Hub: no registryUrls, defaultRegistryUrls or registryUrlTemplate may reach the docker datasource',
    );
  }
  if (
    !Array.isArray(remaps) ||
    remaps.length !== 1 ||
    !sameMembers(Object.keys(remaps[0] ?? {}), ['matchMessage', 'newLogLevel']) ||
    remaps[0].matchMessage !== BRANCH_TIMESTAMP_WARNING_PATTERN ||
    remaps[0].newLogLevel !== 'info'
  ) {
    throw new TypeError(
      'logLevelRemap must lower only the branch-level timestamp-optional warning to info',
    );
  }
}

// Renovate opens and rebases update branches only in the nightly KST window, and the merges follow those rebases, so a
// daytime human PR does not have to catch up with dev and rerun CI after each Renovate merge. A row a person ticks in the Dependency Dashboard still opens
// outside the window, because a Dashboard check forces the PR past the schedule. updateNotScheduled false keeps open branches still outside the
// window. With platformAutomerge Renovate enables the GitHub auto-merge when it creates the PR, so automergeSchedule does
// not bind the merge time: the merge follows the in-window rebase and CI, and may land just after the window closes.
// automergeSchedule still applies when Renovate falls back to its own merge.
// Vulnerability alerts keep Renovate's default empty schedule (they skip the schedule) and set automergeSchedule to at any
// time (without it they would inherit the nightly window), so security fixes open and merge whenever a run finds them. stopUpdatingLabel names the label that a person adds to a Renovate PR that
// needs a human fix, so Renovate stops rebasing and updating it.
const UPDATE_WINDOW_TIMEZONE = 'Asia/Seoul';
const UPDATE_WINDOW = ['* 22-23,0-6 * * *'];
const UPDATE_WINDOW_KEYS = ['schedule', 'automergeSchedule', 'timezone', 'updateNotScheduled'];
const STOP_UPDATING_LABEL = 'stop-updating';

function validateUpdateWindow(config) {
  if (config.timezone !== UPDATE_WINDOW_TIMEZONE) {
    throw new TypeError(`timezone must be ${UPDATE_WINDOW_TIMEZONE}`);
  }
  if (!sameMembers(config.schedule, UPDATE_WINDOW)) {
    throw new TypeError(`schedule must be the nightly window ${UPDATE_WINDOW.join(', ')}`);
  }
  if (!sameMembers(config.automergeSchedule, UPDATE_WINDOW)) {
    throw new TypeError(`automergeSchedule must be the nightly window ${UPDATE_WINDOW.join(', ')}`);
  }
  if (config.updateNotScheduled !== false) {
    throw new TypeError('updateNotScheduled must be false');
  }
  for (const rule of config.packageRules) {
    for (const key of UPDATE_WINDOW_KEYS) {
      if (key in rule) throw new TypeError(`packageRules must not override ${key}`);
    }
  }
  const vulnerabilityAlerts = config.vulnerabilityAlerts ?? {};
  if (!sameMembers(vulnerabilityAlerts.automergeSchedule, ['at any time'])) {
    throw new TypeError('vulnerability fixes must automerge at any time');
  }
  for (const key of ['schedule', 'timezone', 'updateNotScheduled']) {
    if (key in vulnerabilityAlerts) throw new TypeError(`vulnerabilityAlerts must not set ${key}`);
  }
  if (config.stopUpdatingLabel !== STOP_UPDATING_LABEL) {
    throw new TypeError(`stopUpdatingLabel must be ${STOP_UPDATING_LABEL}`);
  }
}

export function validateHostedRenovateConfig(config) {
  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    throw new TypeError('Renovate config must be an object');
  }
  if (config.enabled !== true) {
    throw new TypeError('hosted Renovate version-update owner must remain enabled');
  }
  if (
    !sameMembers(config.enabledManagers, [
      ...Object.values(VERSION_UPDATE_ECOSYSTEMS).map(({ renovate }) => renovate),
      ...RENOVATE_ONLY_MANAGERS,
    ])
  ) {
    throw new TypeError(
      'enabledManagers must contain exactly npm, github-actions, dockerfile, docker-compose, nodenv, and custom.regex',
    );
  }
  validateWorkflowImageManager(config.customManagers);
  if (!sameMembers(config.baseBranchPatterns, ['dev'])) {
    throw new TypeError('baseBranchPatterns must contain only dev');
  }
  if (config.useBaseBranchConfig !== 'merge') {
    throw new TypeError(
      'useBaseBranchConfig must be merge so dev config applies to the dev base branch',
    );
  }
  if (config.configMigration === true) {
    throw new TypeError(
      'configMigration PRs must stay off; renovate.json changes only through reviewed PRs',
    );
  }
  // Renovate's config migration moved the dashboard switch into an object; the boolean form is the pre-migration shape.
  if (
    config.dependencyDashboard === null ||
    typeof config.dependencyDashboard !== 'object' ||
    config.dependencyDashboard.enabled !== true
  ) {
    throw new TypeError('dependencyDashboard must remain enabled as { enabled: true }');
  }
  if (!Number.isInteger(config.prConcurrentLimit) || config.prConcurrentLimit < 1) {
    throw new TypeError('prConcurrentLimit must be a positive integer');
  }
  if (!Number.isInteger(config.prHourlyLimit) || config.prHourlyLimit < 1) {
    throw new TypeError('prHourlyLimit must be a positive integer');
  }
  if (
    !Number.isInteger(config.vulnerabilityAlerts?.prConcurrentLimit) ||
    config.vulnerabilityAlerts.prConcurrentLimit < 1
  ) {
    throw new TypeError('vulnerabilityAlerts.prConcurrentLimit must be a positive integer');
  }
  if (typeof config.minimumReleaseAge !== 'string' || config.minimumReleaseAge.trim() === '') {
    throw new TypeError('minimumReleaseAge must be explicit');
  }
  if (config.toolSettings?.nodeMaxMemory !== HOSTED_RENOVATE_NODE_MAX_MEMORY_MIB) {
    throw new TypeError(
      `toolSettings.nodeMaxMemory must equal ${HOSTED_RENOVATE_NODE_MAX_MEMORY_MIB} MiB as the Node heap guard for pnpm 11.x and earlier`,
    );
  }
  if (config.env?.PNPM_WORKERS !== undefined || config.env?.PNPM_MAX_WORKERS !== undefined) {
    throw new TypeError(
      'repository Renovate config must not assume unproven PNPM_WORKERS overrides',
    );
  }
  if (!Array.isArray(config.packageRules)) {
    throw new TypeError('packageRules must be an array');
  }

  const ownerRules = renovateOwnerRules(config);
  if (
    !sameMembers(
      ownerRules.map((rule) => rule.groupName),
      RENOVATE_OWNER_GROUPS,
    )
  ) {
    throw new TypeError('packageRules must define every bounded owner group exactly once');
  }

  for (const rule of ownerRules) {
    if (!sameMembers(rule.matchManagers, ['npm'])) {
      throw new TypeError(`${rule.groupName} must match only the npm manager`);
    }
    if (!sameMembers(rule.matchUpdateTypes, ['minor', 'patch'])) {
      throw new TypeError(`${rule.groupName} must group only minor and patch updates`);
    }
    assertStringArray(rule.matchPackageNames, `${rule.groupName}.matchPackageNames`);
  }

  validateAutomerge(config);
  validateUpdateWindow(config);
  validateMinimumReleaseAgeBehaviour(config);
  validateDashboardVisibility(config);
  validatePnpmPins(config);
  validateMajorGroups(config);

  return structuredClone(config);
}

export function mapRenovateOwnerGroups(config, packageNames) {
  validateHostedRenovateConfig(config);
  assertStringArray(packageNames, 'packageNames');

  const rules = renovateOwnerRules(config);
  return Object.fromEntries(
    packageNames.map((packageName) => {
      const matchingGroups = rules
        .filter((rule) => rule.matchPackageNames.includes(packageName))
        .map((rule) => rule.groupName);

      if (matchingGroups.length !== 1) {
        throw new Error(
          `${packageName} must map to exactly one Renovate owner group, received: ${JSON.stringify(matchingGroups)}`,
        );
      }

      return [packageName, matchingGroups[0]];
    }),
  );
}

function parseTopLevelYamlMapKeys(input, sectionName) {
  const lines = input.split(/\r?\n/u);
  const keys = [];
  let inSection = false;

  for (const line of lines) {
    if (!inSection) {
      inSection = line === `${sectionName}:`;
      continue;
    }
    if (/^\S/u.test(line)) break;
    if (!/^\s{2}\S/u.test(line)) continue;

    const separatorIndex = line.indexOf(':');
    if (separatorIndex === -1) continue;
    const rawKey = line.slice(0, separatorIndex).trim();
    keys.push(rawKey.replace(/^(['"])(.*)\1$/u, '$2'));
  }

  return keys.sort();
}

export function parsePnpmWorkspaceDependencySurface(input) {
  if (typeof input !== 'string' || input.trim() === '') {
    throw new TypeError('pnpm workspace config must be a non-empty string');
  }

  return {
    catalogPackages: parseTopLevelYamlMapKeys(input, 'catalog'),
    overrideSelectors: parseTopLevelYamlMapKeys(input, 'overrides'),
  };
}

export function detectVersionUpdateOwners({ dependabotConfig = '', renovateConfig } = {}) {
  return Object.fromEntries(
    Object.entries(VERSION_UPDATE_ECOSYSTEMS).map(([ecosystem, { dependabot, renovate }]) => {
      const owners = [];
      if (isDependabotVersionUpdateActive(dependabotConfig, dependabot)) owners.push('dependabot');
      if (isRenovateManagerActive(renovateConfig, renovate)) owners.push('renovate');
      return [ecosystem, owners];
    }),
  );
}

export function assertSingleVersionUpdateOwner(ownersByEcosystem) {
  for (const ecosystem of Object.keys(VERSION_UPDATE_ECOSYSTEMS)) {
    const owners = ownersByEcosystem?.[ecosystem];
    if (!Array.isArray(owners) || owners.length !== 1) {
      throw new Error(
        `expected exactly one active ${ecosystem} version-update owner, received: ${JSON.stringify(owners)}`,
      );
    }
  }
}
