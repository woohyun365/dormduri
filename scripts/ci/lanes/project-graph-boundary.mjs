#!/usr/bin/env node
// Project graph boundaries, read from the Nx project graph of the working tree (`nx graph --file`). The e2e project's
// `ci:graph-boundary` target and the infrastructure static check run it; its decision logic is tested by the repository
// policy target (project-graph-boundary.test.mjs).
//
// 1. The cross-app e2e workspace (e2e/README.md) depends on the apps; no project may depend on it. An app's own e2e that
//    imports the workspace would make the app's lane run the workspace and turn the dependency direction around. Any
//    project that depends on the e2e project, directly or through another project, fails.
// 2. Every project carries `nx.tags` in its package.json (a scope and a type), and every dependency of the graph (static
//    and implicit) must satisfy TAG_CONSTRAINTS: a source with the constraint's tag may only depend on a target that has
//    every tag of one of the allowed sets. A project without a scope:* and a type:* tag fails, as in Nx: "Projects
//    without any tags cannot depend on any other projects." (Nx itself adds npm:private to private packages, so that tag
//    does not count.) A project needs exactly one scope:* and one type:* tag, each one the table names (a constraint's
//    source tag or UNCONSTRAINED_SCOPES), so a misspelt or new tag cannot leave a project unconstrained. The library table
//    and the reason for each type are the decision record docs/architecture/decisions/infra.md (`infra.arch.code-unit`).
// 3. The Web screen model allowlist (apps/web/eslint.config.mjs) opens @repo/<domain>-contract and @repo/<domain>-util by
//    name, so a project with such a name carries the type of its suffix, and a renderer-neutral library (type:contract or
//    type:util) depends on workspace projects and NEUTRAL_EXTERNAL_DEPENDENCIES only (package.json dependencies,
//    peerDependencies and optionalDependencies; pnpm does not resolve an undeclared package such as react from the
//    library). The decision records are infra.md `infra.arch.code-unit` and fe.md `fe.comp.renderer-neutral-import-allowlist`.
// 4. A domain data-access library (packages/<domain>/data-access, @repo/<domain>-data-access) holds the server code both
//    API apps share. It carries type:data-access-api, depends on workspace projects and NEUTRAL_EXTERNAL_DEPENDENCIES only
//    (no framework such as Nest; it takes the transaction client of @repo/database/client), and reaches the database
//    package through the scope:shared + type:data-access-api set of the tag constraints. Only the projects of
//    SHARED_DATA_ACCESS_PROJECTS may carry that set, so a library tagged by mistake cannot become a dependency of every
//    domain library. The decision records are infra.md `infra.arch.code-unit` and be.md `be.domain.owner-unit/backoffice`.
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { loadProjectGraph, projectsDependingOn } from './affected-projects.mjs';

export const E2E_PROJECT = 'e2e';

const only = (...sets) => Object.freeze(sets.map((set) => Object.freeze(set)));
export const TAG_CONSTRAINTS = Object.freeze([
  // Types: what a project of each type may build on.
  { sourceTag: 'type:contract', allowed: only(['type:contract'], ['type:config']) },
  { sourceTag: 'type:util', allowed: only(['type:util'], ['type:contract'], ['type:config']) },
  // A data-access library builds on contracts, rules and the database package (the scope:shared set), never on another
  // data-access library.
  {
    sourceTag: 'type:data-access-api',
    allowed: only(
      ['type:contract'],
      ['type:util'],
      ['type:config'],
      ['scope:shared', 'type:data-access-api'],
    ),
  },
  // The Web apps do not use the database package; apps never depend on each other.
  {
    sourceTag: 'type:app-web',
    allowed: only(['type:contract'], ['type:util'], ['type:config']),
  },
  {
    sourceTag: 'type:app-api',
    allowed: only(['type:contract'], ['type:util'], ['type:data-access-api'], ['type:config']),
  },
  {
    sourceTag: 'type:e2e',
    allowed: only(
      ['type:app-web'],
      ['type:app-api'],
      ['type:contract'],
      ['type:util'],
      ['type:config'],
    ),
  },
  { sourceTag: 'type:test', allowed: only(['type:config']) },
  // Repository tooling (the scripts/* Nx projects) builds on other tooling and configuration only; no app or library
  // depends on it.
  { sourceTag: 'type:tooling', allowed: only(['type:tooling'], ['type:config']) },
  { sourceTag: 'type:config', allowed: only(['type:config']) },
  // Scopes: a domain library builds on its own domain, tooling and the database package only (its data-access library
  // reaches the database package; the type rows keep contracts and rules off it).
  {
    sourceTag: 'scope:legal',
    allowed: only(['scope:legal'], ['scope:tooling'], ['scope:shared', 'type:data-access-api']),
  },
  {
    sourceTag: 'scope:profile',
    allowed: only(['scope:profile'], ['scope:tooling'], ['scope:shared', 'type:data-access-api']),
  },
  // The account contract builds on the profile contract (gender, campus, college and the profile fields of the
  // academic identity) and the Legal contract (the signup legal acceptances).
  {
    sourceTag: 'scope:account',
    allowed: only(
      ['scope:account'],
      ['scope:tooling'],
      ['scope:shared', 'type:data-access-api'],
      ['scope:profile', 'type:contract'],
      ['scope:legal', 'type:contract'],
    ),
  },
  // The retention data-access library seals envelopes, hashes identities (the account contract normalizes the email)
  // and holds retained rows through the database package (docs/architecture/decisions/infra.md `infra.arch.code-unit`).
  {
    sourceTag: 'scope:retention',
    allowed: only(
      ['scope:retention'],
      ['scope:tooling'],
      ['scope:shared', 'type:data-access-api'],
      ['scope:account', 'type:contract'],
    ),
  },
  // The safety domain (reports, sanctions and content measures) builds on its own domain, the
  // database package for its data-access library and the account contract for the session end signal of the account
  // restriction (docs/architecture/decisions/infra.md `infra.arch.code-unit`).
  {
    sourceTag: 'scope:safety',
    allowed: only(
      ['scope:safety'],
      ['scope:tooling'],
      ['scope:shared', 'type:data-access-api'],
      ['scope:account', 'type:contract'],
    ),
  },
  // The notifications domain (the member notification contract and the writer both API apps share) builds on its own
  // domain and the database package for its data-access library (docs/architecture/decisions/infra.md
  // `infra.arch.code-unit`).
  {
    sourceTag: 'scope:notifications',
    allowed: only(
      ['scope:notifications'],
      ['scope:tooling'],
      ['scope:shared', 'type:data-access-api'],
    ),
  },
  // The product metrics domain (the metric names and the requests and answers both API apps and both Web apps share)
  // builds on its own domain and the profile contract for the campus names (docs/architecture/decisions/infra.md
  // `infra.arch.code-unit`).
  {
    sourceTag: 'scope:product-metrics',
    allowed: only(['scope:product-metrics'], ['scope:tooling'], ['scope:profile', 'type:contract']),
  },
  // The support domain (the ticket status rules and operator actions both API apps share) builds on its own domain and the
  // database package for its data-access library (docs/architecture/decisions/infra.md `infra.arch.code-unit`).
  {
    sourceTag: 'scope:support',
    allowed: only(['scope:support'], ['scope:tooling'], ['scope:shared', 'type:data-access-api']),
  },
  // The moderation domain (the text rules, the dictionary and the nickname review list both API apps share) builds on its
  // own domain and the database package for its data-access library (docs/architecture/decisions/infra.md
  // `infra.arch.code-unit`).
  {
    sourceTag: 'scope:moderation',
    allowed: only(
      ['scope:moderation'],
      ['scope:tooling'],
      ['scope:shared', 'type:data-access-api'],
    ),
  },
  // The matching domain (the nickname copies of the season profiles and the match history an operator's replacement
  // changes) builds on its own domain and the database package for its data-access library
  // (docs/architecture/decisions/infra.md `infra.arch.code-unit`). The user API writes its own copies, so only the
  // backoffice may use it.
  {
    sourceTag: 'scope:matching',
    allowed: only(['scope:matching'], ['scope:tooling'], ['scope:shared', 'type:data-access-api']),
  },
  // Transitional exceptions: the backoffice Legal API contract of @repo/shared uses the Legal contract, and its current
  // user, home, season, roommate search, campus and dormitory contracts use the account and profile contracts. Remove a
  // set when the branches that use it move to their own domain libraries.
  {
    sourceTag: 'scope:shared',
    allowed: only(
      ['scope:shared'],
      ['scope:tooling'],
      ['scope:legal', 'type:contract'],
      ['scope:account', 'type:contract'],
      ['scope:profile', 'type:contract'],
    ),
  },
  {
    sourceTag: 'scope:user',
    allowed: only(
      ['scope:user'],
      ['scope:legal'],
      ['scope:account'],
      ['scope:profile'],
      ['scope:retention'],
      ['scope:safety'],
      ['scope:notifications'],
      ['scope:product-metrics'],
      ['scope:support'],
      ['scope:moderation'],
      ['scope:shared'],
      ['scope:tooling'],
    ),
  },
  {
    sourceTag: 'scope:backoffice',
    allowed: only(
      ['scope:backoffice'],
      ['scope:legal'],
      ['scope:account'],
      ['scope:profile'],
      ['scope:retention'],
      ['scope:safety'],
      ['scope:notifications'],
      ['scope:product-metrics'],
      ['scope:support'],
      ['scope:moderation'],
      ['scope:matching'],
      ['scope:shared'],
      ['scope:tooling'],
    ),
  },
]);

// Scopes without a scope constraint: the tooling packages and the test projects. Their type tag constrains them.
export const UNCONSTRAINED_SCOPES = Object.freeze(['scope:tooling', 'scope:e2e', 'scope:infra']);
// The external packages a renderer-neutral library may depend on.
export const NEUTRAL_EXTERNAL_DEPENDENCIES = Object.freeze(['zod']);
const NEUTRAL_TYPES = Object.freeze(['type:contract', 'type:util']);
const DOMAIN_LIBRARY_NAME = /^@repo\/[a-z][a-z0-9-]*-(contract|util)$/u;
const DATA_ACCESS_LIBRARY_NAME = /^@repo\/[a-z][a-z0-9-]*-data-access$/u;
const DATA_ACCESS_TYPE = 'type:data-access-api';
const SHARED_DATA_ACCESS_SET = Object.freeze(['scope:shared', DATA_ACCESS_TYPE]);
// The projects that may carry the scope:shared + type:data-access-api set: the database package only.
export const SHARED_DATA_ACCESS_PROJECTS = Object.freeze(['@repo/database']);
const RUNTIME_DEPENDENCY_FIELDS = Object.freeze([
  'dependencies',
  'peerDependencies',
  'optionalDependencies',
]);

const tagsOf = (graph, project) => graph.nodes[project]?.data?.tags ?? [];

export function e2eDirectionViolations(graph) {
  if (!graph?.nodes || !Object.hasOwn(graph.nodes, E2E_PROJECT))
    return [`the project graph has no ${E2E_PROJECT} project`];
  const direct = Object.entries(graph.dependencies).flatMap(([source, edges]) =>
    edges
      .filter((edge) => edge.target === E2E_PROJECT)
      .map((edge) => `${source} depends on ${E2E_PROJECT} (${edge.type})`),
  );
  const throughOthers = projectsDependingOn(graph, E2E_PROJECT)
    .filter((project) => !direct.some((line) => line.startsWith(`${project} depends on`)))
    .map((project) => `${project} depends on ${E2E_PROJECT} through another project`);
  return [...direct, ...throughOthers].sort();
}

export function tagBoundaryViolations(graph, constraints = TAG_CONSTRAINTS) {
  if (!graph?.nodes) return ['the project graph has no projects'];
  const known = new Set([
    ...constraints.map((constraint) => constraint.sourceTag),
    ...UNCONSTRAINED_SCOPES,
  ]);
  const untagged = Object.keys(graph.nodes).flatMap((project) => {
    const axes = ['scope:', 'type:'].map((prefix) =>
      tagsOf(graph, project).filter((tag) => tag.startsWith(prefix)),
    );
    if (axes.some((tags) => tags.length === 0))
      return [`${project} has no scope:* and type:* tags (package.json nx.tags)`];
    return [
      ...axes
        .filter((tags) => tags.length > 1)
        .map(
          (tags) =>
            `${project} has more than one ${tags[0].split(':')[0]}:* tag (${tags.join(',')})`,
        ),
      ...axes
        .flat()
        .filter((tag) => !known.has(tag))
        .map((tag) => `${project} has the tag ${tag}, which the tag constraints do not name`),
    ];
  });
  const forbidden = Object.entries(graph.dependencies ?? {}).flatMap(([source, edges]) =>
    edges
      // External packages (npm:…) are not projects of the graph.
      .filter((edge) => Object.hasOwn(graph.nodes, edge.target))
      .flatMap((edge) => {
        const targetTags = tagsOf(graph, edge.target);
        return constraints
          .filter((constraint) => tagsOf(graph, source).includes(constraint.sourceTag))
          .filter(
            (constraint) =>
              !constraint.allowed.some((set) => set.every((tag) => targetTags.includes(tag))),
          )
          .map(
            (constraint) =>
              `${source} [${constraint.sourceTag}] may not depend on ${edge.target} [${targetTags.join(',') || 'no tags'}] (${edge.type})`,
          );
      }),
  );
  return [...untagged, ...forbidden].sort();
}

// readPackage(root) returns the parsed package.json of a project root.
export function neutralLibraryViolations(graph, readPackage) {
  if (!graph?.nodes) return ['the project graph has no projects'];
  return Object.entries(graph.nodes)
    .flatMap(([project, node]) => {
      const tags = tagsOf(graph, project);
      const suffix = DOMAIN_LIBRARY_NAME.exec(project)?.[1];
      const named =
        suffix && !tags.includes(`type:${suffix}`)
          ? [`${project} is named like a ${suffix} library but has no type:${suffix} tag`]
          : [];
      const type = NEUTRAL_TYPES.find((tag) => tags.includes(tag));
      if (!type) return named;
      const manifest = readPackage(node.data.root);
      const external = RUNTIME_DEPENDENCY_FIELDS.flatMap((field) =>
        Object.keys(manifest?.[field] ?? {})
          .filter(
            (name) =>
              !Object.hasOwn(graph.nodes, name) && !NEUTRAL_EXTERNAL_DEPENDENCIES.includes(name),
          )
          .map(
            (name) =>
              `${project} [${type}] may not depend on the external package ${name} (${field}; renderer-neutral libraries use ${NEUTRAL_EXTERNAL_DEPENDENCIES.join(', ')} and workspace projects only)`,
          ),
      );
      return [...named, ...external];
    })
    .sort();
}

// readPackage(root) returns the parsed package.json of a project root.
export function dataAccessLibraryViolations(graph, readPackage) {
  if (!graph?.nodes) return ['the project graph has no projects'];
  return Object.entries(graph.nodes)
    .flatMap(([project, node]) => {
      const tags = tagsOf(graph, project);
      const shared =
        SHARED_DATA_ACCESS_SET.every((tag) => tags.includes(tag)) &&
        !SHARED_DATA_ACCESS_PROJECTS.includes(project)
          ? [
              `${project} carries ${SHARED_DATA_ACCESS_SET.join(' + ')}, which only ${SHARED_DATA_ACCESS_PROJECTS.join(', ')} may carry`,
            ]
          : [];
      if (!DATA_ACCESS_LIBRARY_NAME.test(project)) return shared;
      const named = tags.includes(DATA_ACCESS_TYPE)
        ? []
        : [`${project} is named like a data-access library but has no ${DATA_ACCESS_TYPE} tag`];
      const manifest = readPackage(node.data.root);
      const external = RUNTIME_DEPENDENCY_FIELDS.flatMap((field) =>
        Object.keys(manifest?.[field] ?? {})
          .filter(
            (name) =>
              !Object.hasOwn(graph.nodes, name) && !NEUTRAL_EXTERNAL_DEPENDENCIES.includes(name),
          )
          .map(
            (name) =>
              `${project} [${DATA_ACCESS_TYPE}] may not depend on the external package ${name} (${field}; domain data-access libraries use ${NEUTRAL_EXTERNAL_DEPENDENCIES.join(', ')} and workspace projects only)`,
          ),
      );
      return [...shared, ...named, ...external];
    })
    .sort();
}

export function projectGraphBoundaryViolations(graph, readPackage) {
  return [
    ...e2eDirectionViolations(graph),
    ...tagBoundaryViolations(graph),
    ...neutralLibraryViolations(graph, readPackage),
    ...dataAccessLibraryViolations(graph, readPackage),
  ].sort();
}

const isDirectExecution =
  process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url;

if (isDirectExecution) {
  const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));
  const violations = projectGraphBoundaryViolations(loadProjectGraph({ cwd: repoRoot }), (root) =>
    JSON.parse(readFileSync(join(repoRoot, root, 'package.json'), 'utf8')),
  );
  if (violations.length > 0) {
    console.error(
      'project graph boundary failed: no project may depend on the cross-app e2e workspace, every project carries one known scope and type tag, every dependency must satisfy the tag constraints, renderer-neutral and domain data-access libraries keep their names and external dependencies, and only the database package carries scope:shared + type:data-access-api (scripts/ci/lanes/project-graph-boundary.mjs)',
    );
    for (const violation of violations) console.error(`- ${violation}`);
    process.exit(1);
  }
  console.log(
    `project graph boundary ok: no project depends on ${E2E_PROJECT}, every project is tagged and every dependency satisfies the tag constraints, renderer-neutral and domain data-access libraries keep their names and external dependencies, only the database package carries scope:shared + type:data-access-api`,
  );
}
