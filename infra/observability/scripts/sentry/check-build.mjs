// Web build 산출물의 Sentry source map 검사.
// - 인자 없음: source map gate가 닫힌 build(CI 기본). 공개 산출물(.next/static, public)에 `.map`이 없고 build secret
//   sentinel이 산출물에 없다.
// - `--exported=<디렉터리> --runtime=<디렉터리>`: gate를 연 image build. 내보내기 target 산출물(apps/web/docker/Dockerfile
//   `source-maps`)에 browser(`static/`)·server(`server/`) `.map`이 있고, 내보낸 JS가 `sourceMappingURL`로 가리키는 map이 모두
//   내보내져 있으며, debug ID 주석이 있는 JS는 그 map과 같은 debug ID를 갖는다. Browser map은 모두 그것을 가리키는 JS와 함께
//   나가고(어떤 JS도 가리키지 않고 debug ID도 없는 map은 세기만 함) 그 짝은 모두 debug ID를 갖는다(server는 Turbopack runtime·진입 stub·edge chunk처럼 SDK가 debug ID를 넣지 않는 JS가
//   있어 debug ID 짝이 하나 이상이면 된다). 실행 image의 산출물(`docker cp`로 꺼낸 /app)에는 `.map`이 없다. 두 산출물 모두
//   secret sentinel이 없다.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, join, relative, resolve } from 'node:path';

const repoRoot = resolve(import.meta.dirname, '../../../..');
const webRoot = resolve(repoRoot, 'apps/web');
const nextRoot = resolve(webRoot, '.next');
const secretSentinel = process.env.SENTRY_ARTIFACT_SECRET_SENTINEL;

function option(name) {
  const prefix = `--${name}=`;
  const found = process.argv.slice(2).find((argument) => argument.startsWith(prefix));
  return found ? resolve(found.slice(prefix.length)) : undefined;
}

function walk(root) {
  try {
    if (!statSync(root).isDirectory()) return [];
  } catch {
    return [];
  }

  return readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
    const target = join(root, entry.name);
    return entry.isDirectory() ? walk(target) : [target];
  });
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function leakedSecretFiles(roots) {
  if (!secretSentinel) return [];
  return roots
    .flatMap(walk)
    .filter((file) => ['.js', '.json', '.html', '.txt', '.map'].includes(extname(file)))
    .filter((file) => readFileSync(file, 'utf8').includes(secretSentinel))
    .map((file) => relative(repoRoot, file));
}

function report(result) {
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
}

function checkClosedGateBuild() {
  const buildIdPath = resolve(nextRoot, 'BUILD_ID');
  assert(
    statSync(buildIdPath).isFile(),
    'Next production build is missing apps/web/.next/BUILD_ID.',
  );
  const publicRoots = [resolve(nextRoot, 'static'), resolve(webRoot, 'public')];
  const artifactRoots = [...publicRoots, resolve(nextRoot, 'standalone')];

  const publicMaps = publicRoots.flatMap(walk).filter((file) => extname(file) === '.map');
  assert(
    publicMaps.length === 0,
    `Public source maps must be absent when the source map gate is closed: ${publicMaps
      .map((file) => relative(repoRoot, file))
      .join(', ')}`,
  );
  const leaked = leakedSecretFiles(artifactRoots);
  assert(leaked.length === 0, `Sentry build secret leaked into artifact: ${leaked.join(', ')}`);

  report({
    mode: 'gate-closed',
    buildId: readFileSync(buildIdPath, 'utf8').trim(),
    inspectedFiles: artifactRoots.flatMap(walk).length,
    publicSourceMaps: publicMaps.length,
    secretLeakFiles: leaked.length,
  });
}

function checkOpenGateImage(exported, runtime) {
  assert(existsSync(exported), `The exported source map directory is missing: ${exported}`);
  assert(existsSync(runtime), `The runtime image directory is missing: ${runtime}`);
  const exportedMaps = walk(exported).filter((file) => extname(file) === '.map');
  const browserMaps = exportedMaps.filter((file) => relative(exported, file).startsWith('static/'));
  const serverMaps = exportedMaps.filter((file) => relative(exported, file).startsWith('server/'));
  assert(browserMaps.length > 0, 'The export has no browser source map (static/).');
  assert(serverMaps.length > 0, 'The export has no server source map (server/).');

  // Pair each exported JS with the map its last `sourceMappingURL` comment names (a relative file, not a data URL).
  const pairs = walk(exported)
    .filter((file) => ['.js', '.mjs', '.cjs'].includes(extname(file)))
    .flatMap((code) => {
      const text = readFileSync(code, 'utf8');
      const url = [...text.matchAll(/^\/\/# sourceMappingURL=(\S+)$/gmu)].at(-1)?.[1];
      if (!url || url.startsWith('data:')) return [];
      const codeId = /^\/\/# debugId=([0-9a-f-]{36})$/mu.exec(text)?.[1];
      return [{ code, map: resolve(dirname(code), decodeURIComponent(url)), codeId }];
    });
  const unexported = pairs
    .filter(({ map }) => !existsSync(map))
    .map(({ code }) => relative(exported, code));
  assert(
    unexported.length === 0,
    `JS whose source map is not in the export: ${unexported.slice(0, 20).join(', ')}`,
  );
  const mapId = (map) => {
    const sourceMap = JSON.parse(readFileSync(map, 'utf8'));
    return sourceMap.debugId ?? sourceMap.debug_id;
  };
  const mismatched = pairs
    .filter(({ map, codeId }) => codeId && mapId(map) !== codeId)
    .map(({ code }) => relative(exported, code));
  assert(
    mismatched.length === 0,
    `JS and source map pairs with different debug IDs: ${mismatched.slice(0, 20).join(', ')}`,
  );
  const withDebugId = pairs.filter(({ codeId }) => codeId);
  const isBrowser = (file) => relative(exported, file).startsWith('static/');
  const browserPairs = pairs.filter(({ code }) => isBrowser(code));
  const browserWithoutId = browserPairs
    .filter(({ codeId }) => !codeId)
    .map(({ code }) => relative(exported, code));
  assert(
    browserWithoutId.length === 0,
    `Browser JS without a debug ID: ${browserWithoutId.slice(0, 20).join(', ')}`,
  );
  // A browser map with a debug ID must leave with the JS that names it. Maps no JS names and without a debug ID (a chunk
  // Turbopack did not emit) resolve no frame, so they are only counted.
  const pairedMaps = new Set(pairs.map(({ map }) => map));
  const orphanBrowserMaps = browserMaps.filter((map) => !pairedMaps.has(map));
  const orphanWithDebugId = orphanBrowserMaps
    .filter((map) => mapId(map))
    .map((map) => relative(exported, map));
  assert(
    orphanWithDebugId.length === 0,
    `Browser source maps with a debug ID exported without the JS that names them: ${orphanWithDebugId.slice(0, 20).join(', ')}`,
  );
  assert(
    withDebugId.some(({ code }) => !isBrowser(code)),
    'The export has no server JS and source map pair with a debug ID.',
  );

  const runtimeMaps = walk(runtime).filter((file) => extname(file) === '.map');
  assert(
    runtimeMaps.length === 0,
    `The runtime image keeps source maps: ${runtimeMaps
      .slice(0, 20)
      .map((file) => relative(runtime, file))
      .join(', ')}`,
  );
  const leaked = leakedSecretFiles([exported, runtime]);
  assert(leaked.length === 0, `Sentry build secret leaked into artifact: ${leaked.join(', ')}`);

  report({
    mode: 'gate-open',
    exportedBrowserSourceMaps: browserMaps.length,
    exportedServerSourceMaps: serverMaps.length,
    exportedBrowserPairs: browserPairs.length,
    exportedPairsWithDebugId: withDebugId.length,
    exportedPairsWithoutDebugId: pairs.length - withDebugId.length,
    exportedBrowserMapsNamedByNoJs: orphanBrowserMaps.length,
    runtimeSourceMaps: runtimeMaps.length,
    secretLeakFiles: leaked.length,
  });
}

const exported = option('exported');
const runtime = option('runtime');
if (exported || runtime) {
  assert(exported && runtime, 'Pass both --exported and --runtime for the gate-open image check.');
  checkOpenGateImage(exported, runtime);
} else {
  checkClosedGateBuild();
}
