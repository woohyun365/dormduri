// 부하 도중 API를 바꾸는 차례(LT4). 명령은 참조 host가 운영 배포의 함수로 한다(infra/load-test/scripts/reference-host.sh api-*). 여기는
// 언제 부르는지와 각 때를 적는 일만 한다. 도중에 실패하면 그대로 던지고, 하나로 되돌리는 일은 run-stage.mjs가 한다.

/** 앞 실행이 남긴 둘째 API를 치우고 시작한다. 되돌리기를 먼저 적어 두므로 어디서 실패해도 하나로 돌아온다. */
export async function startWithOneApi(command, undo) {
  undo.push(() => command('api-single'));
  await command('api-single');
}

/**
 * 새 API를 옆에 띄우고, 답을 확인하고, 도는 작업을 넘긴다. 요청은 아직 옛 API로 간다. 작업을 넘긴 API는 지표에 답하지 않으므로 그 API가 센
 * 수는 beforeHandOver에서 읽는다.
 */
export async function prepareApi(command, beforeHandOver) {
  await command('api-beside');
  await command('api-check');
  await beforeHandOver();
  await command('api-hand-over');
}

/** plan은 단계 표의 rollout, times는 단계 기록에 남기는 때들이다. */
export async function performRollout({
  plan,
  startedAt,
  times,
  command,
  beforeHandOver,
  now = Date.now,
  pause,
}) {
  const until = (seconds) => pause(startedAt + seconds * 1_000 - now());
  const mark = (name) => (times[name] = new Date(now()).toISOString());
  if (plan.prepareAfterSeconds !== undefined) {
    await until(plan.prepareAfterSeconds);
    await prepareApi(command, beforeHandOver);
  }
  if (plan.switchAtSeconds !== undefined) await until(plan.switchAtSeconds);
  mark('switchStartedAt');
  await command('api-switch');
  mark('switchedAt');
  if (now() > startedAt + (plan.switchBySeconds ?? Infinity) * 1_000)
    throw new Error(`${plan.switchBySeconds / 60}분까지 보낼 곳을 바꾸지 못함`);
  await pause(plan.keepSeconds * 1_000);
  mark('stopStartedAt');
  await command('api-stop-old');
  mark('stoppedAt');
}
