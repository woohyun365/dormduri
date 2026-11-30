#!/usr/bin/env node
// The cross-app e2e workspace (e2e/README.md) depends on the apps; no project may depend on it. An app's own e2e that
// imports the workspace would make the app's lane run the workspace and turn the dependency direction around. This
// check reads the Nx project graph of the working tree (`nx graph --file`) and fails on any project that depends on the
// e2e project, directly or through another project. The Cross-app e2e job and the Infrastructure static gate run it; its
// decision logic is tested in the repo-policy lane (project-graph-boundary.test.mjs).
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { loadProjectGraph, projectsDependingOn } from './affected-projects.mjs';

export const E2E_PROJECT = 'e2e';

export function projectGraphBoundaryViolations(graph) {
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

const isDirectExecution =
  process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url;

if (isDirectExecution) {
  const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));
  const violations = projectGraphBoundaryViolations(loadProjectGraph({ cwd: repoRoot }));
  if (violations.length > 0) {
    console.error(
      'project graph boundary failed: no project may depend on the cross-app e2e workspace',
    );
    for (const violation of violations) console.error(`- ${violation}`);
    process.exit(1);
  }
  console.log(`project graph boundary ok: no project depends on ${E2E_PROJECT}`);
}
