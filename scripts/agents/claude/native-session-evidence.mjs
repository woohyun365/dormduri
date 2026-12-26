// One bound for every child transcript read. It guards memory, not integrity: every row is still
// checked whatever the size (the longest observed child, a reviewer that read many screen images, wrote 40.2 MB).
export const CHILD_TRANSCRIPT_BYTE_LIMIT = 64 * 1024 * 1024;
export const childTranscriptLimitReason = (bytes) =>
  `transcript byte limit: ${bytes} > ${CHILD_TRANSCRIPT_BYTE_LIMIT}`;
// Claude Code also writes rows no model turn produced: tool calls a model ran inside a REPL call
// (`isVirtual`, model `<synthetic>` since 2.1.347), injected context (`isMeta`) and the host's own
// stand-in replies, whose model is an angle-bracket sentinel such as `<synthetic>`. The row shape is
// the host's, not a documented contract, so a harness row is told by those marks rather than by a list
// of known names: a later version that adds a marked row or a new sentinel does not refuse settlement.
// A harness row is never evidence: no effort, handback or final text is read from it. A real model name on a harness row
// is one the child used as well, and the model rows must exist.
const HARNESS_ROW_FLAGS = ['isVirtual', 'isMeta'];
const HARNESS_MODEL = /^<[^<>]+>$/u;
// A model value the host writes for its own rows and replies, never a model the task ran on.
export const isClaudeHarnessModel = (model) =>
  typeof model === 'string' && HARNESS_MODEL.test(model);
// A model name a task can have run on: any text but the host's own values.
export const isClaudeModelName = (model) =>
  typeof model === 'string' && model !== '' && !isClaudeHarnessModel(model);
export function isClaudeHarnessRow(row) {
  if (HARNESS_ROW_FLAGS.some((flag) => row?.[flag] === true)) return true;
  return isClaudeHarnessModel(row?.message?.model);
}
const modelLabel = (model) => {
  const text = typeof model === 'string' ? model : (JSON.stringify(model) ?? String(model));
  return text.length > 80 ? `${text.slice(0, 80)}…` : text;
};
const countLabels = (rows) => {
  const counts = new Map();
  for (const r of rows) {
    const label = modelLabel(r.message?.model);
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  const shown = [...counts].slice(0, 5).map(([label, n]) => `${label}×${n}`);
  if (counts.size > 5) shown.push(`+${counts.size - 5} more`);
  return shown.join(', ');
};
// The assistant rows of one child transcript split by who wrote them, and `models`, every model name on them in the
// order it first appears. `expectedModel` is given only for a registration that takes one exact model; without it any
// model name is taken. `mismatch` names, with counts, the models that are not taken, so the next host change is
// readable from the refusal.
function assistantModelRows(messages, expectedModel) {
  const assistants = messages.filter((r) => r.type === 'assistant');
  const modelRows = assistants.filter((r) => !isClaudeHarnessRow(r));
  const harnessRows = assistants.filter(isClaudeHarnessRow);
  const taken = (model) =>
    expectedModel === undefined ? isClaudeModelName(model) : model === expectedModel;
  const wrong = [
    ...modelRows.filter((r) => !taken(r.message?.model)),
    ...harnessRows.filter((r) => {
      const model = r.message?.model;
      return model !== undefined && !(isClaudeHarnessModel(model) || taken(model));
    }),
  ];
  const models = [...new Set(assistants.map((r) => r.message?.model).filter(isClaudeModelName))];
  const expected = expectedModel === undefined ? 'a model name' : modelLabel(expectedModel);
  const mismatch =
    modelRows.length && !wrong.length
      ? null
      : `transcript model mismatch: expected ${expected}; model rows ${modelRows.length}` +
        (wrong.length ? `, unexpected ${countLabels(wrong)}` : '') +
        `; harness rows ${harnessRows.length}` +
        (harnessRows.length ? ` (${countLabels(harnessRows)})` : '');
  return { assistants, modelRows, models, wrong, mismatch };
}
// Bounded normalization of an observed SubagentStop transcript, not a host grant. `launchedModel` is the model the host
// resolved at launch; the child may have used others after it.
export function readClaudeStoppedTranscript(
  bytes,
  { sessionId, agentId, prompt, expectedModel, launchedModel },
) {
  if (!Buffer.isBuffer(bytes)) throw new TypeError('transcript bytes required');
  if (bytes.length > CHILD_TRANSCRIPT_BYTE_LIMIT)
    throw new TypeError(childTranscriptLimitReason(bytes.length));
  const raw = bytes.toString('utf8');
  if (!Buffer.from(raw).equals(bytes) || !raw.endsWith('\n'))
    throw new TypeError('incomplete transcript');
  const rows = raw
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
  const messages = rows.filter((r) => ['assistant', 'user'].includes(r.type));
  if (!messages.length || messages.some((r) => r.sessionId !== sessionId || r.agentId !== agentId))
    throw new TypeError('foreign transcript');
  const evidence = messages.filter((r) => !isClaudeHarnessRow(r));
  const first = evidence[0];
  if (first?.type !== 'user' || first.message?.content !== prompt)
    throw new TypeError('transcript prompt mismatch');
  const { assistants, modelRows, models, mismatch } = assistantModelRows(messages, expectedModel);
  if (mismatch) throw new TypeError(mismatch);
  // A harness reply after the last model row (an API error, an interrupted turn) means the model did
  // not finish; reading an earlier model text as its answer would settle a cut-off child. Virtual rows
  // are tool calls a REPL script ran, not replies, and a script still running after the final answer
  // can write them after it, so they do not end the transcript.
  const lastReply = assistants.filter((r) => r.isVirtual !== true).at(-1);
  if (isClaudeHarnessRow(lastReply))
    throw new TypeError(
      `transcript ends with harness row: ${modelLabel(lastReply.message?.model)}`,
    );
  const calls = new Map();
  let deliveredText = null;
  for (const row of evidence) {
    const content = Array.isArray(row.message?.content) ? row.message.content : [];
    for (const c of content) {
      if (row.type === 'assistant' && c.type === 'tool_use' && c.name === 'SubagentHandback') {
        if (
          typeof c.id !== 'string' ||
          !c.id ||
          calls.has(c.id) ||
          typeof c.input?.message !== 'string'
        )
          throw new TypeError('malformed/duplicate handback');
        calls.set(c.id, { text: c.input.message, delivered: false });
      } else if (row.type === 'user' && c.type === 'tool_result' && calls.has(c.tool_use_id)) {
        const call = calls.get(c.tool_use_id);
        if (call.delivered || c.is_error === true)
          throw new TypeError('failed/duplicate handback result');
        call.delivered = true;
        deliveredText = call.text;
      }
    }
  }
  if ([...calls.values()].some((call) => !call.delivered))
    throw new TypeError('undelivered handback');
  const text =
    deliveredText ??
    modelRows
      .flatMap((r) => r.message?.content ?? [])
      .filter((c) => c.type === 'text')
      .at(-1)?.text;
  if (typeof text !== 'string' || !text.trim()) throw new TypeError('missing final child response');
  return {
    status: 'completed',
    agentId,
    resolvedModel: launchedModel ?? models[0],
    modelsUsed: [...new Set([launchedModel ?? models[0], ...models])],
    prompt,
    content: [{ type: 'text', text }],
  };
}

export function isClaudeCompletedNotification(row, { sessionId, agentId, toolUseId }) {
  // Claude can deliver a notification between turns as a user message, or absorb it
  // mid-turn as this typed attachment. Queue enqueue alone is not delivery evidence.
  const attached =
    row?.type === 'attachment' &&
    row.isSidechain === false &&
    row.attachment?.type === 'queued_command' &&
    row.attachment.commandMode === 'task-notification';
  const text = attached ? row.attachment.prompt : row?.message?.content;
  // `sessionId` is the transcript's session. After `--resume` the same transcript also records the
  // new process as `session_id`, so only its shape is checked; the caller already requires the
  // registered session's transcript file.
  if (
    (row?.type !== 'user' && !attached) ||
    row.sessionId !== sessionId ||
    (row.session_id !== undefined &&
      row.session_id !== sessionId &&
      !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/u.test(row.session_id)) ||
    typeof text !== 'string' ||
    !text.endsWith('</task-notification>')
  )
    return false;
  const header =
    /^<task-notification>\n<task-id>([^<>\n]+)<\/task-id>\n<tool-use-id>([^<>\n]+)<\/tool-use-id>\n(?:<output-file>[^<>\n]*<\/output-file>\n)?<status>([^<>\n]+)<\/status>\n/u.exec(
      text,
    );
  if (!header || header[1] !== agentId || header[2] !== toolUseId || header[3] !== 'completed')
    return false;
  return ['task-id', 'tool-use-id', 'status'].every(
    (tag) => text.split(`<${tag}>`).length === 2 && text.split(`</${tag}>`).length === 2,
  );
}

// The models a finished child transcript was written with, and the effort of each: `used` lists every model name in the
// order it first appears and `models` the efforts of the model rows by model. A transcript still being written
// (absent, partial last row, no assistant row yet) is pending; rows from another child or prompt, or with a model that
// is not taken (assistantModelRows), are foreign. `missing` reports a model row without the field, which no flush adds.
// Harness rows (see isClaudeHarnessRow) carry no effort.
export function readClaudeTranscriptModels(bytes, { sessionId, agentId, prompt, expectedModel }) {
  if (bytes === null) return { status: 'pending' };
  if (!Buffer.isBuffer(bytes)) return { status: 'foreign' };
  if (bytes.length > CHILD_TRANSCRIPT_BYTE_LIMIT) return { status: 'too-large' };
  const raw = bytes.toString('utf8');
  if (!Buffer.from(raw).equals(bytes)) return { status: 'foreign' };
  if (!raw.endsWith('\n')) return { status: 'pending' };
  let rows;
  try {
    rows = raw
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
  } catch {
    return { status: 'foreign' };
  }
  const messages = rows.filter((r) => ['assistant', 'user'].includes(r?.type));
  if (messages.some((r) => r.sessionId !== sessionId || r.agentId !== agentId))
    return { status: 'foreign' };
  const evidence = messages.filter((r) => !isClaudeHarnessRow(r));
  if (evidence.length && (evidence[0].type !== 'user' || evidence[0].message?.content !== prompt))
    return { status: 'foreign' };
  const { modelRows, models: used, wrong } = assistantModelRows(messages, expectedModel);
  if (wrong.length) return { status: 'foreign' };
  if (!modelRows.length) return { status: 'pending' };
  const models = used
    .map((model) => ({ model, rows: modelRows.filter((r) => r.message.model === model) }))
    .filter(({ rows }) => rows.length)
    .map(({ model, rows }) => ({ model, ...rowEfforts(rows) }));
  return { status: 'observed', used, models };
}
const rowEfforts = (rows) => ({
  efforts: [...new Set(rows.map((r) => r.effort).filter((e) => typeof e === 'string'))].sort(),
  missing: rows.some((r) => typeof r.effort !== 'string'),
});
// The same efforts over all model rows of a transcript read (readClaudeTranscriptModels).
export function claudeTranscriptEfforts({ status, models }) {
  if (status !== 'observed') return { status };
  return {
    status,
    efforts: [...new Set(models.flatMap(({ efforts }) => efforts))].sort(),
    missing: models.some(({ missing }) => missing),
  };
}
export const readClaudeTranscriptEfforts = (bytes, context) =>
  claudeTranscriptEfforts(readClaudeTranscriptModels(bytes, context));
