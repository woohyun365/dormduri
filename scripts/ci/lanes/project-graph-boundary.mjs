#!/usr/bin/env node
// Project graph boundaries, read from the Nx project graph of the working tree (`nx graph --file`). The Cross-app e2e job
// and the Infrastructure static gate run it; its decision logic is tested in the repo-policy lane
// (project-graph-boundary.test.mjs).
//
// 1. The cross-app e2e workspace (e2e/README.md) depends on the apps; no project may depend on it. An app's own e2e that
//    imports the workspace would make the app's lane run the workspace and turn the dependency direction around. Any
//    project that depends on the e2e project, directly or through another project, fails.
// 2. Every project carries `nx.tags` in its package.json (a scope and a type), and every dependency of the graph (static
//    and implicit) must satisfy TAG_CONSTRAINTS: a source with the constraint's tag may only depend on a target that has
//    every tag of one of the allowed sets. A project without a scope:* and a type:* tag fails, as in Nx: "Projects
//    without any tags cannot depend on any other projects." (Nx itself adds npm:private to private packages, so that tag
//    does not count.) The library table and the reason for each type are the decision record
//    docs/architecture/decisions/infra.md (`infra.arch.code-unit`).
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { loadProjectGraph, projectsDependingOn } from './affected-projects.mjs';

export const E2E_PROJECT = 'e2e';

const only = (...sets) => Object.freeze(sets.map((set) => Object.freeze(set)));
export const TAG_CONSTRAINTS = Object.freeze([
  // Types: what a project of each type may build on.
  { sourceTag: 'type:contract', allowed: only(['type:contract'], ['type:config']) },
  { sourceTag: 'type:util', allowed: only(['type:util'], ['type:contract'], ['type:config']) },
  {
    sourceTag: 'type:data-access-api',
    allowed: only(['type:contract'], ['type:util'], ['type:config']),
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
  { sourceTag: 'type:config', allowed: only(['type:config']) },
  // Scopes: a domain library builds on its own domain and tooling only.
  { sourceTag: 'scope:legal', allowed: only(['scope:legal'], ['scope:tooling']) },
  // Transitional exception: the signup request and backoffice Legal API contracts of @repo/shared use the Legal
  // contract. Remove the scope:legal set when those two move to their own domain libraries.
  {
    sourceTag: 'scope:shared',
    allowed: only(['scope:shared'], ['scope:tooling'], ['scope:legal', 'type:contract']),
  },
  {
    sourceTag: 'scope:user',
    allowed: only(['scope:user'], ['scope:legal'], ['scope:shared'], ['scope:tooling']),
  },
  {
    sourceTag: 'scope:backoffice',
    allowed: only(['scope:backoffice'], ['scope:legal'], ['scope:shared'], ['scope:tooling']),
  },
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
  const untagged = Object.keys(graph.nodes)
    .filter((project) =>
      ['scope:', 'type:'].some(
        (prefix) => !tagsOf(graph, project).some((tag) => tag.startsWith(prefix)),
      ),
    )
    .map((project) => `${project} has no scope:* and type:* tags (package.json nx.tags)`);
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

export function projectGraphBoundaryViolations(graph) {
  return [...e2eDirectionViolations(graph), ...tagBoundaryViolations(graph)].sort();
}

const isDirectExecution =
  process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url;

if (isDirectExecution) {
  const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));
  const violations = projectGraphBoundaryViolations(loadProjectGraph({ cwd: repoRoot }));
  if (violations.length > 0) {
    console.error(
      'project graph boundary failed: no project may depend on the cross-app e2e workspace, and every dependency must satisfy the tag constraints (scripts/ci/lanes/project-graph-boundary.mjs)',
    );
    for (const violation of violations) console.error(`- ${violation}`);
    process.exit(1);
  }
  console.log(
    `project graph boundary ok: no project depends on ${E2E_PROJECT}, every project is tagged and every dependency satisfies the tag constraints`,
  );
}
