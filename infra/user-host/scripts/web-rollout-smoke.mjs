// Web 배포 document의 전환(infra/user-host/ssm/deploy.sh·rollout.sh)을 실제 Docker·compose·ingress image로 돌린다. document 본문의 배포
// 갈래와 함수를 그대로 쓰고 host가 해 주는 것(ECR·Auth 단계 기록)만 비운 script를 이 host의 bash로 실행한다. 실시간 socket 하나를 열어
// 둔 채 공개 port로 요청을 계속 보낸다(회원이 화면을 열어 두면 늘 그렇다). Web과 API 자리는 stub image다.
// - same: 내용이 같은 ingress를 다시 build한 쌍. 실패 요청 0, ingress container 그대로, socket이 끊기지 않음.
// - changed: ingress 내용도 바뀐 쌍. ingress를 바꾸는 동안만 끊기고 그 길이가 상한 안, socket은 한 번 끊기고 다시 붙음.
// - broken: 문서 출처 확인에 실패하는 새 Web. 실패 요청 0, 지금 Web·ingress container가 그대로.
// - rollback: 앞 쌍으로 돌아가기. 끊기는 길이가 상한 안.
// 이름에 PID·시각을 붙이고 끝나면 이 실행이 만든 container·network·volume·image만 지운다. node 내장 module만 쓴다.
import { spawn, spawnSync } from 'node:child_process';
import {
  chmodSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  loadImageInventory,
  resolveImageReference,
} from '../../tooling/scripts/artifacts/image-inventory.mjs';
import { readSources } from './ssm-document.mjs';

const defaultRepoRoot = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
const SMOKE_DIRECTORY = fileURLToPath(new URL('./web-rollout-smoke', import.meta.url));
const API_STUB = fileURLToPath(new URL('./api-rollout-smoke/api.mjs', import.meta.url));
export const LABEL = 'dormduri.local.created-by=infra/user-host/scripts/web-rollout-smoke.mjs';
// ingress container를 바꾸는 동안 끊겨도 되는 길이. 실제로는 1초가 안 되고, 열린 연결을 기다리는 결함은 종료 유예(15초)를 다 쓴다.
export const INGRESS_REPLACE_LIMIT_MS = 5_000;
const digest = (character) => `sha256:${character.repeat(64)}`;

function docker(args, options = {}) {
  const result = spawnSync('docker', args, { encoding: 'utf8', ...options });
  if (result.status !== 0 && !options.allowFailure)
    throw new Error(`docker ${args.slice(0, 3).join(' ')} failed: ${result.stderr}`);
  return result;
}
const lines = (text) => text.split('\n').filter(Boolean);
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

// 배포 document 본문에서 이 host에 없는 것만 바꾼 script. 바꾸는 자리가 본문에 없으면 멈춘다.
export function webRolloutScript({ script, lib, rollout }, { root, project, port }) {
  const start = script.indexOf('\npull_pair() {');
  const branch = script.lastIndexOf('\ncase "${action}" in\n');
  if (start < 0 || branch < start) throw new Error('deploy.sh lost its functions or action case');
  const functions = script
    .slice(start, branch)
    .replace('#__WEB_ROLLOUT__', () => rollout.replace('/proc/meminfo', () => `${root}/meminfo`));
  return [
    '#!/usr/bin/env bash',
    'set -euo pipefail',
    `root=${root}`,
    `project=${project}`,
    'base=${root}/host state=${root}/host/state mode_dir=${root}/host/mode log=${root}/deploy.log',
    'host=dormduri.com action=$1 web=$2 ingress=$3 registry=smoke current_since=',
    lib,
    'new_release=web-$(date -u +%Y%m%dT%H%M%SZ)-${web:7:12}-$$',
    'new_dir=${releases}/web/${new_release}',
    'mkdir -p "${new_dir}" && cp "${root}/web-fragment.yml" "${new_dir}/compose.yml"',
    "printf 'recordFormat=2\\nrelease=%s\\nweb=%s\\ningress=%s\\nfragment=%s\\n' \\",
    '  "${new_release}" "${web}" "${ingress}" "${new_dir}/compose.yml" >"${new_dir}/record"',
    functions,
    // 이 host에 없는 것: registry, Auth 단계 기록, image 정리. 공개 주소는 임시 loopback port로 간다.
    'ref() { cat "${root}/images/${2#sha256:}"; }',
    'pull_pair() { :; }',
    'note_auth_stage() { :; }',
    'prune_repository_images() { :; }',
    `curl() { command curl -k --connect-to "::127.0.0.1:${port}" "$@"; }`,
    'if ! command -v sha256sum >/dev/null; then sha256sum() { shasum -a 256; }; fi',
    // 옛 Web을 멈추기 전 35초와 확인 사이의 2초를 줄인다. 35초가 받은 요청을 덮는지는 ssm-document.test.mjs가 본다.
    'sleep() { case "$1" in 35) command sleep 3 ;; 2) command sleep 0.2 ;; *) command sleep "$1" ;; esac; }',
    script.slice(branch),
  ].join('\n');
}

const freePort = () =>
  new Promise((done, reject) => {
    const server = createServer();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => done(port));
    });
  });

// 한 host를 만들고 배포와 요청을 다루는 손잡이를 낸다. 끝나면 close()가 이 실행의 것만 지운다.
export async function openWebRolloutHost({ repoRoot = defaultRepoRoot } = {}) {
  const nodeImage = resolveImageReference(
    defaultRepoRoot,
    loadImageInventory(defaultRepoRoot).images.find((image) => image.name === 'web-build-node'),
  );
  const project = `dormduri-web-rollout-smoke-${process.pid}-${Date.now()}`;
  const network = `${project}-api`;
  const root = mkdtempSync(join(tmpdir(), 'dormduri-web-rollout-smoke-'));
  const host = join(root, 'host');
  const images = [];
  const ofProject = ['--filter', `label=com.docker.compose.project=${project}`];
  const close = () => {
    const ids = [
      ...lines(docker(['ps', '-aq', ...ofProject]).stdout),
      ...lines(docker(['ps', '-aq', '--filter', `name=^${project}-`]).stdout),
    ];
    if (ids.length) docker(['rm', '-f', '-v', ...new Set(ids)], { allowFailure: true });
    for (const kind of ['network', 'volume']) {
      const names = lines(docker([kind, 'ls', '-q', ...ofProject]).stdout);
      if (names.length) docker([kind, 'rm', ...names], { allowFailure: true });
    }
    docker(['network', 'rm', network], { allowFailure: true });
    if (images.length) docker(['image', 'rm', '-f', ...images], { allowFailure: true });
    rmSync(root, { recursive: true, force: true });
  };
  const build = (character, args, options) => {
    const tag = `${project}:${character}`;
    docker(['build', '--quiet', '--label', LABEL, '-t', tag, ...args], options);
    images.push(tag);
    writeFileSync(join(root, 'images', character.repeat(64)), tag);
  };
  try {
    for (const path of ['state', 'releases/web', 'acme-webroot', 'tls', 'mode'])
      mkdirSync(join(host, path), { recursive: true });
    mkdirSync(join(root, 'images'));
    writeFileSync(join(root, 'meminfo'), 'MemAvailable: 4000000 kB\n');
    writeFileSync(join(root, 'token'), 'rollout-smoke-token\n');
    const tls = spawnSync(
      'openssl',
      [
        ...['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2'],
        ...['-subj', '/CN=dormduri.com', '-keyout', join(host, 'tls/privkey.pem')],
        ...['-out', join(host, 'tls/fullchain.pem')],
      ],
      { encoding: 'utf8' },
    );
    if (tls.status !== 0) throw new Error(`openssl failed: ${tls.stderr}`);
    for (const file of ['privkey.pem', 'fullchain.pem']) chmodSync(join(host, 'tls', file), 0o644);

    const sources = readSources(repoRoot);
    const [port, httpPort] = [await freePort(), await freePort()];
    const fragment = sources.compose
      .replaceAll('/opt/dormduri', host)
      .replaceAll('dormduri-api-transit', network)
      .replace("'80:8080'", `'127.0.0.1:${httpPort}:8080'`)
      .replace("'443:8443'", `'127.0.0.1:${port}:8443'`);
    if (!fragment.includes(`127.0.0.1:${port}:8443`)) throw new Error('compose lost its port 443');
    writeFileSync(join(root, 'web-fragment.yml'), fragment);
    writeFileSync(join(root, 'deploy.sh'), webRolloutScript(sources, { root, project, port }));
    docker(['network', 'create', '--label', LABEL, network]);
    docker([
      ...['run', '-d', '--name', `${project}-stub-api`, '--label', LABEL],
      ...['--network', network, '--network-alias', 'api', '-e', 'STUB_VERSION=api'],
      ...['-v', `${API_STUB}:/app/api.mjs:ro`],
      ...['-v', `${join(root, 'token')}:/run/secrets/dormduri-api/METRICS_BEARER_TOKEN:ro`],
      ...[nodeImage, 'node', '/app/api.mjs'],
    ]);
    return {
      close,
      // 같은 내용이라도 매번 cache 없이 build한다(CD처럼 digest가 달라진다).
      buildIngress: (character, { change } = {}) => {
        const context = join(root, `ingress-${character}`);
        cpSync(resolve(repoRoot, 'infra/user-host/ingress'), context, { recursive: true });
        if (change) writeFileSync(join(context, 'snippets/smoke-change.conf'), `# ${change}\n`);
        build(character, ['--no-cache', context]);
      },
      buildWeb: (character, version, { legal = 'published' } = {}) => {
        const source = readFileSync(join(SMOKE_DIRECTORY, 'web.mjs')).toString('base64');
        build(character, ['-'], {
          input: [
            `FROM ${nodeImage}`,
            `ENV STUB_VERSION=${version} STUB_LEGAL=${legal}`,
            `RUN echo ${source} | base64 -d >/web.mjs && install -d -m 0777 /var/lib/dormduri/legal`,
            'USER node',
            `HEALTHCHECK --interval=15s --start-period=20s --start-interval=1s CMD ["node", "-e", "fetch('http://127.0.0.1:3000/').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]`,
            'CMD ["node", "/web.mjs"]',
            '',
          ].join('\n'),
        });
      },
      deploy: (action, web, ingress) =>
        new Promise((done) => {
          const child = spawn(
            'bash',
            [join(root, 'deploy.sh'), action, digest(web), digest(ingress)],
            { env: process.env },
          );
          let output = '';
          child.stdout.on('data', (chunk) => (output += chunk));
          child.stderr.on('data', (chunk) => (output += chunk));
          child.on('close', (exit) =>
            done({
              exit,
              output,
              result: /RESULT=.*$/mu.exec(output)?.[0] ?? 'none',
              log: readFileSync(join(root, 'deploy.log'), 'utf8').slice(-4_000),
            }),
          );
        }),
      containers: (service) => {
        const ids = lines(
          docker([
            ...['ps', '-aq', '--no-trunc', ...ofProject],
            ...['--filter', `label=com.docker.compose.service=${service}`],
          ]).stdout,
        );
        if (!ids.length) return [];
        return JSON.parse(docker(['inspect', ...ids]).stdout).map((item) => ({
          id: item.Id,
          startedAt: item.State.StartedAt,
          status: item.State.Status,
        }));
      },
      startClient: async () => {
        const control = mkdtempSync(join(root, 'control-'));
        const child = spawn('docker', [
          ...['run', '--rm', '--name', `${project}-client-${Date.now()}`, '--label', LABEL],
          ...['--network', 'host', '-e', `PORT=${port}`, '-v', `${control}:/control:ro`],
          ...['-v', `${join(SMOKE_DIRECTORY, 'client.mjs')}:/client.mjs:ro`],
          ...[nodeImage, 'node', '/client.mjs'],
        ]);
        let output = '';
        child.stdout.on('data', (chunk) => (output += chunk));
        child.stderr.on('data', (chunk) => (output += chunk));
        const closed = new Promise((done) => child.on('close', done));
        for (let wait = 0; !output.includes('ready'); wait += 1) {
          if (wait > 300) throw new Error(`the client did not start: ${output}`);
          await sleep(100);
        }
        return {
          stop: async () => {
            writeFileSync(join(control, 'stop'), '');
            await closed;
            return JSON.parse(lines(output).at(-1));
          },
        };
      },
    };
  } catch (error) {
    close();
    throw error;
  }
}

// 첫 실패가 시작한 때부터 마지막 실패가 끝난 때까지.
export function gapOf(failed) {
  if (!failed.length) return 0;
  return Math.max(...failed.map(({ to }) => to)) - Math.min(...failed.map(({ from }) => from));
}

export function judgeStep(name, { deploy, traffic, before, after }, expected) {
  const problems = [];
  const say = (problem) => problems.push(`${name}: ${problem}`);
  if (deploy.exit !== expected.exit || !deploy.result.startsWith(expected.result))
    say(`exit ${deploy.exit} ${deploy.result}`);
  if (!deploy.output.includes('ROLLOUT order=rolling orderReason=none'))
    say('the Web was not switched side by side');
  if (traffic.sent < 50) say(`only ${traffic.sent} requests were sent`);
  const gap = gapOf(traffic.failed);
  if (gap > expected.gap)
    say(
      `${traffic.failed.length} of ${traffic.sent} requests failed over ${gap} ms (limit ${expected.gap}): ${JSON.stringify(traffic.failed[0])}`,
    );
  if (traffic.versions.join() !== expected.versions.join())
    say(`answering versions ${traffic.versions.join()}, not ${expected.versions.join()}`);
  const { opened, closed } = traffic.socket;
  if (opened !== expected.opened || closed !== expected.opened - 1)
    say(`socket opened ${opened} closed ${closed}, not ${expected.opened} opened`);
  for (const service of ['web', 'ingress'])
    if (after[service].length !== 1 || after[service][0].status !== 'running')
      say(`${service} containers left: ${JSON.stringify(after[service])}`);
  for (const service of expected.kept)
    if (JSON.stringify(after[service]) !== JSON.stringify(before[service]))
      say(`the ${service} container was replaced`);
  return problems;
}

export const STEPS = Object.freeze({
  same: {
    exit: 0,
    result: 'RESULT=succeeded action=deploy',
    gap: 0,
    versions: ['v1', 'v2'],
    opened: 1,
    kept: ['ingress'],
  },
  changed: {
    exit: 0,
    result: 'RESULT=succeeded action=deploy',
    gap: INGRESS_REPLACE_LIMIT_MS,
    versions: ['v2', 'v3'],
    opened: 2,
    kept: [],
  },
  broken: {
    exit: 1,
    result: 'RESULT=failed action=deploy reason=rolled-back-to-current',
    gap: 0,
    versions: ['v3'],
    opened: 1,
    kept: ['web', 'ingress'],
  },
  rollback: {
    exit: 0,
    result: 'RESULT=succeeded action=rollback',
    gap: INGRESS_REPLACE_LIMIT_MS,
    versions: ['v3', 'v2'],
    opened: 2,
    kept: [],
  },
});

export async function runWebRolloutSmoke({ repoRoot = defaultRepoRoot, only = null } = {}) {
  const host = await openWebRolloutHost({ repoRoot });
  try {
    host.buildIngress('a');
    host.buildIngress('b');
    host.buildIngress('c', { change: 'another configuration' });
    for (const [character, version] of [
      ['1', 'v1'],
      ['2', 'v2'],
      ['3', 'v3'],
    ])
      host.buildWeb(character, version);
    host.buildWeb('4', 'v4', { legal: 'missing' });
    await sleep(1_000);
    const first = await host.deploy('deploy', '1', 'a');
    if (first.exit !== 0) throw new Error(`the first deploy failed: ${first.output}\n${first.log}`);
    const state = () => ({ web: host.containers('web'), ingress: host.containers('ingress') });
    const steps = {};
    for (const [name, action, web, ingress] of [
      ['same', 'deploy', '2', 'b'],
      ['changed', 'deploy', '3', 'c'],
      ['broken', 'deploy', '4', 'c'],
      ['rollback', 'rollback', '2', 'b'],
    ]) {
      if (only && !only.includes(name)) continue;
      const before = state();
      const client = await host.startClient();
      await sleep(1_000);
      const deploy = await host.deploy(action, web, ingress);
      await sleep(1_000);
      steps[name] = { deploy, traffic: await client.stop(), before, after: state() };
    }
    return {
      steps,
      problems: Object.entries(steps).flatMap(([name, step]) => judgeStep(name, step, STEPS[name])),
    };
  } finally {
    host.close();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  // `--repo-root=`는 다른 checkout의 배포 입력을, `--only=same,changed`는 그 단계만 돌린다.
  const option = (name) =>
    process.argv.find((argument) => argument.startsWith(`--${name}=`))?.slice(name.length + 3);
  const { steps, problems } = await runWebRolloutSmoke({
    repoRoot: resolve(option('repo-root') ?? defaultRepoRoot),
    only: option('only')?.split(',') ?? null,
  });
  if (process.argv.includes('--output')) console.log(JSON.stringify(steps, null, 2));
  for (const [name, { deploy, traffic }] of Object.entries(steps))
    console.log(
      `${name}: ${deploy.result.split(' ')[0]} ${traffic.failed.length}/${traffic.sent} failed, gap ${gapOf(traffic.failed)} ms, socket opened ${traffic.socket.opened}`,
    );
  for (const problem of problems) console.error(problem);
  console.log(`web-rollout: ${problems.length} problems.`);
  process.exitCode = problems.length ? 1 : 0;
}
