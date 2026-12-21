import { aboutCopy } from './settingsCopy';

/** The version line: the first 7 letters of the commit the build was made from, else the words for a build of our own. */
export function buildVersion(release: string | undefined): string {
  return release && /^[0-9a-f]{40}$/.test(release)
    ? release.slice(0, 7)
    : aboutCopy.developmentVersion;
}
