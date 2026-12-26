// 부하 host에서 도는 script가 함께 쓰는 회차 값과 참조 host SSH. 회차 값은 /opt/dormduri-load-test/run.env에 있고 secret이
// 아니다. secret은 inputs/ 아래 파일로만 있고 명령 인자나 출력에 넣지 않는다.
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { promisify } from 'node:util';

export const LOAD_HOST_ROOT = process.env.LOAD_TEST_ROOT ?? '/opt/dormduri-load-test';
export const INPUTS = `${LOAD_HOST_ROOT}/inputs`;
const REFERENCE_SCRIPT = '/opt/dormduri/load-test/reference-host.sh';

const DIGEST = /^sha256:[0-9a-f]{64}$/u;
const RUN_KEYS = {
  LOAD_TEST_RUN_ID: /^[a-z0-9]{6,12}$/u,
  LOAD_TEST_REPOSITORY: /^[\w.-]+\/[\w.-]+$/u,
  LOAD_TEST_PRODUCTION_COMMIT: /^[0-9a-f]{40}$/u,
  LOAD_TEST_REFERENCE_ADDRESS: /^172\.26\.\d{1,3}\.\d{1,3}$/u,
  LOAD_TEST_DATABASE_HOST: /^dormduri-load-test-[a-z0-9.-]+\.rds\.amazonaws\.com$/u,
  LOAD_TEST_DATABASE_SECRET_ARN:
    /^arn:aws:secretsmanager:ap-northeast-2:\d{12}:secret:rds!db-[\w-]+$/u,
  LOAD_TEST_WEB_DIGEST: DIGEST,
  LOAD_TEST_INGRESS_DIGEST: DIGEST,
  LOAD_TEST_API_DIGEST: DIGEST,
  LOAD_TEST_API_MIGRATE_DIGEST: DIGEST,
  LOAD_TEST_OBSERVABILITY_CONFIG_DIGEST: DIGEST,
};

/** run.env를 읽어 모양을 본다. 이름이 모르는 것이거나 빠졌거나 값이 모양과 다르면 그 이름만 적어 멈춘다. */
export function parseRunEnvironment(text) {
  const values = {};
  for (const line of text.split('\n')) {
    if (!line.trim() || line.startsWith('#')) continue;
    const at = line.indexOf('=');
    values[line.slice(0, at)] = line.slice(at + 1);
  }
  const wrong = [
    ...Object.keys(RUN_KEYS).filter((key) => !RUN_KEYS[key].test(values[key] ?? '')),
    ...Object.keys(values).filter((key) => !Object.hasOwn(RUN_KEYS, key)),
  ];
  if (wrong.length) throw new Error(`run.env: wrong or missing ${wrong.join(', ')}`);
  return values;
}

export const readRunEnvironment = () =>
  parseRunEnvironment(readFileSync(`${LOAD_HOST_ROOT}/run.env`, 'utf8'));

export const sshArguments = (run) => [
  '-i',
  `${INPUTS}/ssh/id_ed25519`,
  '-o',
  'BatchMode=yes',
  '-o',
  'ConnectTimeout=10',
  '-o',
  'ServerAliveInterval=15',
  // host key는 처음 붙을 때 받는다. 사설 망 안이고 회차마다 새 host라 미리 알 수 없다.
  '-o',
  'StrictHostKeyChecking=accept-new',
  '-o',
  `UserKnownHostsFile=${LOAD_HOST_ROOT}/known_hosts`,
  `ubuntu@${run.LOAD_TEST_REFERENCE_ADDRESS}`,
];

/** 명령마다의 시간 상한(초). 두 API를 띄우고 작업을 넘기고 하나로 되돌리는 명령은 안에서 150~180초까지 기다린다. */
const COMMAND_SECONDS = { 'api-beside': 240, 'api-hand-over': 240, 'api-single': 240 };
export const commandSeconds = (command) => COMMAND_SECONDS[command] ?? 180;

/** reference-host.sh 명령 하나를 부르는 process의 이름과 인자. 명령의 인자는 숫자와 쉼표뿐이다. */
export const referenceShell = (run, command, args = []) => [
  'ssh',
  ...sshArguments(run),
  ...['sudo', 'bash', REFERENCE_SCRIPT, command, ...args.map(String)],
];

/** 참조 host의 reference-host.sh 명령 하나를 부르고 표준 출력을 준다. */
export async function referenceCommand(run, command, args = []) {
  const [shell, ...shellArguments] = referenceShell(run, command, args);
  const { stdout } = await promisify(execFile)(shell, shellArguments, {
    maxBuffer: 64 * 1024 * 1024,
    timeout: commandSeconds(command) * 1_000,
  });
  return stdout;
}

if (process.argv[2] === '--check') {
  readRunEnvironment();
  process.stdout.write('run.env ok\n');
}
