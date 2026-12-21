import assert from 'node:assert/strict';
import { once } from 'node:events';
import { afterEach, test } from 'vitest';

import { createMailSink, findCode } from '../mail-sink/server.mjs';

const TOKEN = 't'.repeat(64);
const ACCESS_KEY = 'LOADTESTONLY';
const SIGNED = {
  authorization: `AWS4-HMAC-SHA256 Credential=${ACCESS_KEY}/20261221/ap-northeast-2/ses/aws4_request`,
};
const READER = { authorization: `Bearer ${TOKEN}` };
const RUN_ID = 'run001';
let open = [];

afterEach(async () => {
  await Promise.all(open.map((server) => new Promise((done) => server.close(done))));
  open = [];
});

async function start(options = {}) {
  const lines = [];
  const sink = createMailSink({
    runId: RUN_ID,
    token: TOKEN,
    accessKeyId: ACCESS_KEY,
    delayMs: 0,
    log: (line) => lines.push(JSON.stringify(line)),
    ...options,
  });
  const base = {};
  for (const name of ['ses', 'reader']) {
    sink[name].listen(0, '127.0.0.1');
    await once(sink[name], 'listening');
    open.push(sink[name]);
    base[name] = `http://127.0.0.1:${sink[name].address().port}`;
  }
  const call = async (url, { method = 'GET', body, headers } = {}) => {
    const response = await fetch(url, {
      method,
      headers,
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });
    return {
      status: response.status,
      type: response.headers.get('x-amzn-errortype'),
      body: await response.json(),
    };
  };
  return {
    lines,
    send: (body, headers = SIGNED) =>
      call(`${base.ses}/v2/email/outbound-emails`, { method: 'POST', body, headers }),
    ses: (path, headers = SIGNED) => call(`${base.ses}${path}`, { headers }),
    read: (method, path, body, headers = READER) =>
      call(`${base.reader}${path}`, { method, body, headers }),
  };
}
const mail = (to, text = '인증 코드: 123456') => ({
  Destination: { ToAddresses: [to] },
  Content: { Simple: { Subject: { Data: '제목' }, Body: { Text: { Data: text } } } },
});
const ADDRESS = `lt${RUN_ID}-a1@example.invalid`;

test('a mail gives its code to the reader that has the token', async () => {
  const sink = await start();
  assert.equal((await sink.send(mail(ADDRESS))).status, 200);
  const first = await sink.read('POST', '/v1/codes/read', { address: ADDRESS });
  assert.equal(first.status, 200);
  assert.equal(first.body.code, '123456');

  // after보다 뒤에 온 code만 준다. 재발송을 기다리는 쪽이 옛 code를 받지 않는다.
  const { sequence } = first.body;
  assert.equal(
    (await sink.read('POST', '/v1/codes/read', { address: ADDRESS, after: sequence })).status,
    404,
  );
  await sink.send(mail(ADDRESS, '인증 코드: 654321'));
  const second = await sink.read('POST', '/v1/codes/read', {
    address: ADDRESS.toUpperCase(),
    after: sequence,
  });
  assert.equal(second.body.code, '654321');
});

test('the reader refuses a request without the run token', async () => {
  const sink = await start();
  await sink.send(mail(ADDRESS));
  for (const headers of [{}, { authorization: 'Bearer wrong' }]) {
    const response = await sink.read('POST', '/v1/codes/read', { address: ADDRESS }, headers);
    assert.equal(response.status, 401);
    assert.equal(JSON.stringify(response.body).includes('123456'), false);
  }
});

test('a malformed request, a foreign address and a foreign credential are refused and counted', async () => {
  const sink = await start();
  assert.equal((await sink.send('not json')).type, 'BadRequestException');
  assert.equal((await sink.send({ Destination: {} })).type, 'BadRequestException');
  assert.equal(
    (await sink.send({ ...mail(ADDRESS), Destination: { ToAddresses: [ADDRESS, ADDRESS] } }))
      .status,
    400,
  );
  assert.equal((await sink.send(mail('someone@example.com'))).type, 'MessageRejected');
  assert.equal((await sink.send(mail('ltother1-a1@example.invalid'))).type, 'MessageRejected');
  const foreign = {
    authorization: 'AWS4-HMAC-SHA256 Credential=ASIAOTHER/20261221/ap-northeast-2/ses/aws4_request',
  };
  assert.equal((await sink.send(mail(ADDRESS), foreign)).status, 403);
  assert.equal((await sink.send(mail(ADDRESS), {})).status, 403);

  const { body } = await sink.read('GET', '/v1/stats');
  assert.deepEqual(
    [body.accepted, body.rejectedRequest, body.rejectedRecipient, body.rejectedCredential],
    [0, 3, 2, 2],
  );
});

test('a mail without one clear code is accepted and counted apart', async () => {
  const sink = await start();
  await sink.send(mail(ADDRESS, '비밀번호를 바꿨습니다.'));
  await sink.send(mail(ADDRESS, '111111 또는 222222'));
  const { body } = await sink.read('GET', '/v1/stats');
  assert.deepEqual([body.accepted, body.withoutCode, body.addresses], [2, 2, 0]);
});

test('log lines and refusals carry no address, code or token', async () => {
  const sink = await start();
  await sink.send(mail(ADDRESS));
  await sink.send(mail('someone@example.com', '인증 코드: 777777'));
  await sink.send('{"broken');
  await sink.ses('/v2/email/unknown');
  await sink.read('POST', '/v1/codes/read', { address: ADDRESS }, {});
  assert.ok(sink.lines.length >= 3);
  for (const secret of ['@', '123456', '777777', TOKEN, ACCESS_KEY, 'broken'])
    assert.equal(sink.lines.join('\n').includes(secret), false, secret);
});

test('the three reads of the mail config check succeed', async () => {
  const sink = await start();
  assert.equal((await sink.ses('/v2/email/account')).body.SendingEnabled, true);
  assert.equal(
    (await sink.ses('/v2/email/configuration-sets/x')).body.SendingOptions.SendingEnabled,
    true,
  );
  assert.equal((await sink.ses('/v2/email/identities/x')).body.VerifiedForSendingStatus, true);
  assert.equal((await sink.ses('/v2/email/account', {})).status, 403);
});

test('the delay is a setting within bounds', async () => {
  const sink = await start();
  assert.equal((await sink.read('PUT', '/v1/delay', { delayMs: 150 })).body.delayMs, 150);
  const started = performance.now();
  await sink.send(mail(ADDRESS));
  assert.ok(performance.now() - started >= 140);
  assert.equal((await sink.read('PUT', '/v1/delay', { delayMs: 60_000 })).status, 400);
  assert.equal((await sink.read('GET', '/v1/run')).body.runId, RUN_ID);
});

test('only a separate six digit number is a code', () => {
  assert.equal(findCode('인증 코드: 123456\n10분'), '123456');
  assert.equal(findCode('1234567'), null);
  assert.equal(findCode('012345'), null);
});

test('the sink does not start without run secrets', () => {
  assert.throws(() => createMailSink({ runId: 'x', token: TOKEN, accessKeyId: ACCESS_KEY }));
  assert.throws(() => createMailSink({ runId: RUN_ID, token: 'short', accessKeyId: ACCESS_KEY }));
});
