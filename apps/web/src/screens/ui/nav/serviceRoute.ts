import type { Route } from 'next';

// Typed routes check a link against the app's pages, and the link parts of screens/ui take a Route only. Some
// activity pages come with later domain PRs and a path built from an id is a plain string, so a service path becomes
// a Route here, in this one module; serviceRoute.test.ts keeps the list of the pages without a route closed.
export function serviceRoute(path: string): Route {
  return path as Route;
}
