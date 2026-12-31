export type BrowserPackage = { name: string; directory: string };
export type PackageLicense = { name: string; copyright: string; text: string };

export const noticeFile: string;
export function packageDirectory(source: string): string | null;
export function browserPackages(staticRoot: string, root: string): BrowserPackage[];
export function splitLicense(source: string): {
  copyright: string[];
  text: string;
  note: string;
};
export function renderNotice(licenses: readonly PackageLicense[]): string;
export function dropSourceMaps(staticRoot: string): void;
export function writeOpenSourceLicenses(options: {
  staticRoot?: string;
  root?: string;
  keepSourceMaps: boolean;
}): { target: string; count: number };
