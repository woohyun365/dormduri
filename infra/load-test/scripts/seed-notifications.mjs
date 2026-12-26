// API image 안에서 도는 명령(reference-host.sh start-notifications). 회원마다 정한 간격에 알림 하나를 제품의 writer로 쓴다. 참조
// 환경에는 알림을 쓰는 백오피스가 없다. 종류는 메일이 가지 않는 것이라 메일 수 대조에 섞이지 않는다.
//   node seed-notifications.mjs <회차> <계정을 만든 번호> <간격 초> <길이 초> <계정 번호,…>
// 받는 회원의 99%를 찾고 하나를 써 보면 'READY <수>'를 내고, 끝나거나 SIGTERM을 받으면 쓴 때의 초마다 센 수를 JSON 한 줄로 낸다. 연결 URL은
// mount한 파일에서만 읽는다. 주소와 id, 오류 문구는 내지 않는다.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';

/** 계정 단계(apps/api/test/stress/reference/k6/client.js의 memberKey)가 만든 주소. */
export const accountEmail = ({ runId, serial, account }) =>
  `lt${runId}-${String(serial).padStart(2, '0')}${String(account).padStart(5, '0')}@kangwon.ac.kr`;

/** migration URL의 TLS 인자를 pg가 읽는 모양으로 바꾼다(infra/database/psql-tls.sh와 같은 뜻). */
export function connectionSettings(text) {
  const url = new URL(text);
  const { sslmode, sslcert, sslaccept, ...rest } = Object.fromEntries(url.searchParams);
  if (sslmode !== 'require' || sslaccept !== 'strict' || !sslcert)
    throw new Error('the migration URL does not check the server certificate');
  url.search = new URLSearchParams({
    ...rest,
    sslmode: 'verify-full',
    sslrootcert: sslcert,
  }).toString();
  return { connectionString: url.toString(), max: 1 };
}

/** 계정 단계(k6/accounts.k6.js)는 만들지 못한 계정을 1%까지 받아들인다. */
export const enoughMembers = (found, asked) => found > 0 && found >= asked * 0.99;

/** 회원을 차례로 돌며 간격에 고르게 쓴다. DB가 느려 밀리면 기다리지 않고 따라잡는다. */
export async function send({
  recipients,
  intervalSeconds,
  seconds,
  write,
  now,
  pause,
  stopped = () => false,
}) {
  const startedAt = now();
  const gap = (intervalSeconds * 1_000) / recipients.length;
  const written = {};
  let failed = 0;
  for (let turn = 0; turn * gap < seconds * 1_000; turn += 1) {
    await pause(startedAt + turn * gap - now());
    if (stopped()) break;
    const at = new Date(now());
    try {
      await write(recipients[turn % recipients.length], at);
      const second = Math.floor(at.getTime() / 1_000);
      written[second] = (written[second] ?? 0) + 1;
    } catch {
      failed += 1;
    }
  }
  return { written, failed };
}

async function main([runId, serial, interval, seconds, accounts]) {
  const [{ default: pg }, { PrismaPg }, { PrismaClient }, notifications] = await Promise.all([
    import('pg'),
    import('@prisma/adapter-pg'),
    import('@repo/database/client'),
    import('@repo/notifications-data-access'),
  ]);
  const { notificationOutboxChannel, notificationSourceEventKeys, writeNotification } =
    notifications;
  const pool = new pg.Pool(connectionSettings(readFileSync('/run/database-url', 'utf8').trim()));
  const prisma = new PrismaClient({ adapter: new PrismaPg(pool) });
  let stopping = false;
  const stop = new Promise((done) =>
    process.once('SIGTERM', () => {
      stopping = true;
      done();
    }),
  );
  try {
    const emails = accounts.split(',').map((account) => accountEmail({ runId, serial, account }));
    const found = await prisma.userAccount.findMany({
      where: { emailNormalized: { in: emails } },
      select: { id: true },
    });
    if (!enoughMembers(found.length, emails.length))
      throw new Error(`found ${found.length} of ${emails.length} members`);
    const outboxChannel = notificationOutboxChannel('public');
    const write = (recipientUserId, occurredAt) => {
      const reportId = randomUUID();
      return prisma.$transaction((tx) =>
        writeNotification(
          tx,
          {
            kind: 'REPORT_RECEIVED',
            recipientUserId,
            sender: { type: 'SYSTEM' },
            sourceEventKey: notificationSourceEventKeys.reportReceived(reportId),
            targetId: reportId,
            payload: { status: 'RECEIVED', occurredAt: occurredAt.toISOString() },
            occurredAt,
          },
          { outboxChannel },
        ),
      );
    };
    // 부하 전에 하나를 써 본다. 제품의 writer가 바뀌어 쓰지 못하면 여기서 끝난다. 회원이 붙기 전이고 쓴 수에는 넣지 않는다.
    await write(found[0].id, new Date());
    process.stdout.write(`READY ${found.length}\n`);
    const result = await send({
      recipients: found.map(({ id }) => id),
      intervalSeconds: Number(interval),
      seconds: Number(seconds),
      now: Date.now,
      // 멈추라는 신호는 기다리는 도중에도 듣는다.
      pause: (ms) => Promise.race([stop, new Promise((done) => setTimeout(done, Math.max(0, ms)))]),
      stopped: () => stopping,
      write,
    });
    process.stdout.write(`${JSON.stringify(result)}\n`);
  } finally {
    await prisma.$disconnect();
    await pool.end();
  }
}

if (import.meta.main)
  await main(process.argv.slice(2)).then(
    () => process.exit(0),
    (error) => {
      // 오류 문구에 연결 값이 들 수 있어 이 파일이 만든 문구만 그대로 낸다.
      const known = /^(found \d+ of \d+ members|the migration URL .*)$/u.test(error.message);
      process.stderr.write(`FAILED ${known ? error.message : error.name}\n`);
      process.exit(1);
    },
  );
