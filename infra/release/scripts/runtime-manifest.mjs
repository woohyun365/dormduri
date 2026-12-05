#!/usr/bin/env node
// CD가 build한 image의 runtime manifest(저장소 구조 계획 Owner S5-Q5·S5-Q7·S5-Q9). 마지막 성공 배포 기록의 manifest와 같으면
// lockfile만 바뀐 승격에서 그 서비스 배포를 건너뛴다(infra/release/scripts/deploy-plan.mjs). 두 종류다.
// - packages: `pnpm deploy`가 만든 node_modules의 외부 package 목록(`node_modules/.pnpm` 아래 `<이름>@<판>` 디렉터리). workspace
//   package(`file+…`·`link+…`)는 빼는데, 그 원본은 image 입력 파일 대조가 본다.
// - next: Next.js standalone 출력 디렉터리 파일마다 경로와 내용 sha256. build마다 새로 정해지는 값(BUILD_ID, preview mode key 셋,
//   server action 암호 key)은 그 값을 읽어 자리표시로 바꾼 뒤 잰다. 정규화가 모자라면 같은 입력도 다르게 보여 배포 쪽으로 틀린다.
// image filesystem은 OCI layout(`docker buildx build --output type=oci,tar=false`)의 layer를 차례로 겹쳐(whiteout 포함) 읽는다.
//
//   node infra/release/scripts/runtime-manifest.mjs <packages|next> <OCI layout 디렉터리> <image 안 경로>
// 출력: 첫 줄 `sha256:<manifest digest>`, 이어서 manifest 줄. 출력에는 package 이름·판과 파일 경로·digest만 있다.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';

const sha256 = (data) => createHash('sha256').update(data).digest('hex');
const ATTESTATION = 'attestation-manifest';
const INDEX_TYPES = [
  'application/vnd.oci.image.index.v1+json',
  'application/vnd.docker.distribution.manifest.list.v2+json',
];

// tar 묶음 → [{ path, type, data, link }]. ustar와 pax(`x`)·GNU 긴 이름(`L`·`K`)만 읽는다(BuildKit layer 형식).
export function readTar(buffer) {
  const entries = [];
  let offset = 0;
  let pending = {};
  const text = (start, length) =>
    buffer
      .subarray(start, start + length)
      .toString('utf8')
      .replace(/\0.*$/su, '');
  while (offset + 512 <= buffer.length) {
    const start = offset;
    const header = buffer.subarray(offset, offset + 512);
    if (header.every((byte) => byte === 0)) break;
    const size = Number.parseInt(text(offset + 124, 12).trim() || '0', 8);
    const type = String.fromCharCode(header[156]) || '0';
    const prefix = text(offset + 345, 155);
    const name = text(offset, 100);
    const data = buffer.subarray(offset + 512, offset + 512 + size);
    offset += 512 + Math.ceil(size / 512) * 512;
    if (type === 'x') {
      for (const record of data.toString('utf8').split('\n').filter(Boolean)) {
        const [, key, value] = /^\d+ ([^=]+)=(.*)$/su.exec(record) ?? [];
        if (key === 'path') pending.path = value;
        if (key === 'linkpath') pending.link = value;
      }
      continue;
    }
    if (type === 'g') continue;
    if (type === 'L' || type === 'K') {
      pending[type === 'L' ? 'path' : 'link'] = data.toString('utf8').replace(/\0.*$/su, '');
      continue;
    }
    const path = (pending.path ?? (prefix ? `${prefix}/${name}` : name))
      .replace(/^\.\//u, '')
      .replace(/\/$/u, '');
    entries.push({
      path,
      type: type === '\0' ? '0' : type,
      data,
      link: pending.link ?? text(start + 157, 100),
    });
    pending = {};
  }
  return entries;
}

// layer를 차례로 겹친 filesystem → Map(path → { type, data, link }). whiteout(`.wh.<이름>`)은 아래 layer의 그 경로를 지우고,
// opaque whiteout(`.wh..wh..opq`)은 그 디렉터리의 아래 layer 내용을 지운다.
export function overlay(layers) {
  const files = new Map();
  const removeUnder = (directory) => {
    for (const path of [...files.keys()])
      if (path === directory || path.startsWith(`${directory}/`)) files.delete(path);
  };
  for (const entries of layers) {
    for (const entry of entries) {
      const slash = entry.path.lastIndexOf('/');
      const directory = slash < 0 ? '' : entry.path.slice(0, slash);
      const base = entry.path.slice(slash + 1);
      if (base === '.wh..wh..opq') {
        for (const path of [...files.keys()])
          if (path.startsWith(`${directory}/`)) files.delete(path);
        continue;
      }
      if (base.startsWith('.wh.')) {
        removeUnder(`${directory ? `${directory}/` : ''}${base.slice(4)}`);
        continue;
      }
      if (entry.type === '1') {
        const target = files.get(entry.link.replace(/^\.\//u, ''));
        files.set(entry.path, target ? { ...target } : { type: '1', link: entry.link });
        continue;
      }
      files.set(entry.path, { type: entry.type, data: entry.data, link: entry.link });
    }
  }
  return files;
}

// OCI layout 디렉터리 → platform image의 layer 목록(차례대로 읽은 tar entry).
export function readLayout(directory) {
  const blob = (digest) => readFileSync(join(directory, 'blobs', ...digest.split(':')));
  const json = (digest) => JSON.parse(blob(digest).toString('utf8'));
  const index = JSON.parse(readFileSync(join(directory, 'index.json'), 'utf8'));
  let manifest = index.manifests[0];
  while (INDEX_TYPES.includes(manifest.mediaType)) {
    const images = json(manifest.digest).manifests.filter(
      (entry) => entry.annotations?.['vnd.docker.reference.type'] !== ATTESTATION,
    );
    if (images.length !== 1) throw new Error(`the layout has ${images.length} platform images`);
    manifest = images[0];
  }
  return json(manifest.digest).layers.map((layer) => {
    const data = blob(layer.digest);
    return readTar(/gzip/u.test(layer.mediaType) ? gunzipSync(data) : data);
  });
}

const under = (files, root) => {
  const prefix = `${root.replace(/^\/+|\/+$/gu, '')}/`;
  return [...files.entries()]
    .filter(([path]) => path.startsWith(prefix))
    .map(([path, entry]) => [path.slice(prefix.length), entry]);
};

// 외부 package 목록: `.pnpm` 아래 첫 단계 디렉터리 이름 가운데 판이 붙은 것(`<이름>@<판>`). registry 밖 원천(git·tarball,
// `<이름>@<원천>`)도 세므로 lockfile만으로 그 원천이 바뀌어도 목록이 달라진다. workspace package(`file+`·`link+` 디렉터리, `pnpm deploy`가
// 넣은 `<이름>@file+…`)는 뺀다(그 source는 배포 입력 파일로 본다).
export function packageLines(files, store) {
  const names = new Set();
  for (const [path] of under(files, store)) {
    const name = path.split('/')[0];
    if (!name || name === 'node_modules' || name === 'lock.yaml') continue;
    if (/^(?:file|link|workspace)\+/u.test(name)) continue;
    if (/^(?:@[^+@]+\+)?[^@]+@(?!(?:file|link|workspace)\+)./u.test(name)) names.add(name);
  }
  return [...names].sort();
}

// Next 출력에서 build마다 새로 정해지는 값. 값이 있는 파일을 찾지 못하면 그 값은 없는 것으로 본다(정규화가 빠지면 배포 쪽으로 틀림).
export const NEXT_VOLATILE = Object.freeze([
  { name: 'BUILD_ID', read: (files, next) => text(files, `${next}/BUILD_ID`)?.trim() },
  ...['previewModeId', 'previewModeSigningKey', 'previewModeEncryptionKey'].map((key) => ({
    name: key,
    read: (files, next) => json(files, `${next}/prerender-manifest.json`)?.preview?.[key],
  })),
  {
    name: 'serverActionsEncryptionKey',
    read: (files, next) =>
      json(files, `${next}/server/server-reference-manifest.json`)?.encryptionKey,
  },
]);
function text(files, path) {
  const entry = files.get(path);
  return entry?.type === '0' ? entry.data.toString('utf8') : undefined;
}
function json(files, path) {
  const value = text(files, path);
  try {
    return value === undefined ? undefined : JSON.parse(value);
  } catch {
    return undefined;
  }
}

// standalone 디렉터리 파일마다 `<경로> <sha256>`(symlink는 `<경로> -> <대상>`). `rules`로 정규화 규칙을 고를 수 있다(test용).
export function nextLines(files, root, rules = NEXT_VOLATILE) {
  const prefix = root.replace(/^\/+|\/+$/gu, '');
  const nextDirectory = [...files.keys()]
    .filter((path) => path.startsWith(`${prefix}/`) && path.endsWith('/.next/BUILD_ID'))
    .map((path) => path.slice(0, -'/BUILD_ID'.length))
    .sort()[0];
  const volatile = nextDirectory
    ? rules
        .map(({ name, read }) => [name, read(files, nextDirectory)])
        .filter(([, value]) => typeof value === 'string' && value.length >= 8)
    : [];
  const normalize = (value) =>
    volatile.reduce((result, [name, secret]) => result.split(secret).join(`<${name}>`), value);
  return under(files, prefix)
    .filter(([, entry]) => entry.type !== '5')
    .map(([path, entry]) => {
      if (entry.type === '2') return `${normalize(path)} -> ${normalize(entry.link)}`;
      const content = normalize(entry.data?.toString('latin1') ?? '');
      return `${normalize(path)} ${sha256(Buffer.from(content, 'latin1'))}`;
    })
    .sort();
}

export const manifestDigest = (lines) => `sha256:${sha256(`${lines.join('\n')}\n`)}`;

export function runtimeManifest(kind, layoutDirectory, root) {
  const files = overlay(readLayout(layoutDirectory));
  const lines = kind === 'packages' ? packageLines(files, root) : nextLines(files, root);
  if (!lines.length) throw new Error(`${layoutDirectory}: nothing under ${root}`);
  return { digest: manifestDigest(lines), lines };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [kind, layout, root] = process.argv.slice(2);
  if (!['packages', 'next'].includes(kind) || !layout || !root) {
    console.error(
      'usage: runtime-manifest.mjs <packages|next> <OCI layout directory> <path in the image>',
    );
    process.exit(2);
  }
  const { digest, lines } = runtimeManifest(kind, layout, root);
  console.log([digest, ...lines].join('\n'));
}
