// Ordinary interactive session adapter. No child process, permission allow, Home edits,
// or host authentication: files coordinate one task; Claude owns execution/permissions.
import { createHash, randomUUID } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  appendFileSync,
  closeSync,
  openSync,
  readFileSync,
  readSync,
  writeFileSync,
  mkdirSync,
  readdirSync,
  realpathSync,
  renameSync,
  existsSync,
  lstatSync,
  statSync,
  readlinkSync,
} from 'node:fs';
import { join, resolve, dirname, relative, basename, isAbsolute } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { readableEvidencePath, resolveArtifactPath } from '../../artifacts/paths.mjs';
import { unitWorkDirectory } from '../../artifacts/workspace-layout.mjs';
import { validateAdapterReview, validateCrossModelPacket } from '../common/index.mjs';
import { PLAN_ROOT } from '../common/plan-store.mjs';
import { quoteCheckSettlement } from '../common/quote-check.mjs';
import { resultFindingIds, validateAdjudication } from '../common/review-adjudication.mjs';
import { noteReviewTasks, openPacketBinding, tasksOfOtherSubjects } from './review-packet-open.mjs';
import { prepareClaudeWorkflow, validateClaudeWorkflowResults } from './workflow-entry.mjs';
import {
  CLAUDE_AGENT_MODEL_ALIASES,
  CLAUDE_ENVELOPE_ADMISSION,
  CLAUDE_TASK_CLASSIFICATION,
  IMPLEMENTATION_RETIRED,
  claudeModelFamily,
  claudeModelSupportsEffort,
  claudeModelUse,
  claudeModelWarnings,
  claudeRecoveryStep,
  claudeRequestRisk,
  claudeRequiredFacts,
  claudeRoleTableLists,
  claudeRolesForKind,
  evaluateClaudeProfileEligibility,
  isRetiredClaudeTask,
  listClaudeSubagentProfiles,
} from './model-policy.mjs';
import {
  CHILD_TRANSCRIPT_BYTE_LIMIT,
  childTranscriptLimitReason,
  claudeTranscriptEfforts,
  readClaudeStoppedTranscript,
  readClaudeTranscriptModels,
  isClaudeCompletedNotification,
  isClaudeHarnessModel,
  isClaudeModelName,
} from './native-session-evidence.mjs';
import { runClaudePreflight, withClaudeHookDeadline } from './session-preflight.mjs';

const ownDirectory = dirname(fileURLToPath(import.meta.url));
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/u;
const CHILD_ID = /^[a-zA-Z0-9_-]{1,80}$/u;
const ROLE_EFFORTS = ['medium', 'high', 'xhigh'];
const marker = /\n\nKNU_NATIVE_TASK:([a-f0-9-]{36}):(sha256:[a-f0-9]{64})$/u;
// The short Agent input carries only the marker line; PreToolUse injects the registered invocation.
const shortMarker = /^KNU_NATIVE_TASK:([a-f0-9-]{36}):(sha256:[a-f0-9]{64})$/u;
// Denial records of a task's attempts: PermissionDenied of the auto classifier names the denied call's tool_use_id.
const ATTEMPT_DENIALS = 'attempt-denials.jsonl';
const registeredPrompt = ({ prompt, independentReview, taskId }, digest) =>
  `${prompt}${independentReview ? `\n\nKNU_INDEPENDENT_REVIEW_PACKET:${JSON.stringify(independentReview.packet)}` : ''}\n\nKNU_NATIVE_TASK:${taskId}:${digest}`;
// `model` is a key only when the registration passes one (invocationModel).
const agentInputOf = ({ description, subagent_type, model, prompt }) => ({
  description,
  subagent_type,
  ...(model === undefined ? {} : { model }),
  prompt: prompt.slice(prompt.lastIndexOf('KNU_NATIVE_TASK:')),
});
// With CLAUDE_CODE_SUBAGENT_MODEL_FORCE the Agent tool has no `model` argument, so a call there cannot carry the
// registered one.
const subagentModelForced = () => process.env.CLAUDE_CODE_SUBAGENT_MODEL_FORCE === '1';
const withoutModel = ({ model: _model, ...input }) => input;
const hash = (value) =>
  `sha256:${createHash('sha256')
    .update(typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value))
    .digest('hex')}`;
const inputHash = (value) =>
  hash(Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b))));
function check(value, reason) {
  if (!value) throw new TypeError(reason);
}
function exact(value, keys, reason) {
  check(
    value &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      isDeepStrictEqual(Object.keys(value).sort(), [...keys].sort()),
    reason,
  );
}
function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}
function jsonFile(path) {
  check(realpathSync(path) === path, 'artifact symlink');
  const raw = readFileSync(path);
  check(raw.length <= 1024 * 1024, 'oversized artifact');
  return JSON.parse(raw);
}
function taskDirectory(root, id) {
  check(uuid.test(id), 'invalid task id');
  // Fixed repo-local owner: do not let ambient artifact configuration redirect hook writes.
  return resolveArtifactPath(root, ['claude-native', id], {});
}
// A read-only subject's response is its deliverable, so review reads it from this file.
function subjectResponsePath(root, id) {
  return relative(root, join(taskDirectory(root, id), 'subject-response.txt'));
}
// Built from the digest-bound response, never from the mirrored top-level content field.
function subjectResponseText(observation) {
  const content = observation.response?.content;
  return content?.length === 1 && content[0]?.type === 'text'
    ? content[0].text
    : JSON.stringify(content);
}
function sameSubjectResponse(root, path, text) {
  const absolute = join(root, path);
  return (
    existsSync(absolute) &&
    realpathSync(absolute) === absolute &&
    lstatSync(absolute).isFile() &&
    readFileSync(absolute, 'utf8') === text
  );
}
// The roots review evidence stays under: runner outputs and their coverage, a reproduction log and a result's output
// boundary (OSS-SCAFFOLD P1d, Owner 4.1). Returns `.artifacts` for a path under .artifacts/, the work directory of the
// plan unit a path stays under, or null. Only a path under the plans root reads the plan unit rule (the manifest).
export const REVIEW_EVIDENCE_ROOT = '.artifacts';
export function reviewEvidenceRoot(path) {
  if (typeof path !== 'string') return null;
  if (path.startsWith(`${REVIEW_EVIDENCE_ROOT}/`)) return REVIEW_EVIDENCE_ROOT;
  return path.startsWith(`${PLAN_ROOT}/`) ? unitWorkDirectory(path) : null;
}
// Task records, completions and transcripts hold prompts and builder responses. A review path must
// not reach them under another case (case-insensitive filesystems), through a symlink, or through a
// directory under a review evidence root that links into them, however deep or through linked directories.
export function isClaudeNativeEvidencePath(root, path) {
  const base = relative(root, resolveArtifactPath(root, ['claude-native'], {})).toLowerCase();
  const inside = (candidate) => {
    const lower = candidate.toLowerCase();
    return lower === base || lower.startsWith(`${base}/`) || base.startsWith(`${lower}/`);
  };
  if (inside(path)) return true;
  const absolute = join(root, path);
  if (!existsSync(absolute)) return false;
  const realRoot = realpathSync(root);
  const target = realpathSync(absolute);
  if (inside(relative(realRoot, target))) return true;
  // A file write a hook guards is no directory, so it never reaches the plan unit rule.
  if (!statSync(target).isDirectory() || reviewEvidenceRoot(path.toLowerCase()) === null)
    return false;
  // Each real directory is scanned once, so a link cycle ends.
  const seen = new Set();
  const scan = (directory) => {
    if (seen.has(directory)) return false;
    seen.add(directory);
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const child = join(directory, entry.name);
      if (entry.isSymbolicLink()) {
        if (!existsSync(child)) continue;
        const linked = realpathSync(child);
        if (inside(relative(realRoot, linked))) return true;
        if (statSync(linked).isDirectory() && scan(linked)) return true;
      } else if (entry.isDirectory() && scan(child)) return true;
    }
    return false;
  };
  return scan(target);
}
function ensureLocalDirectory(root, target) {
  let current = root;
  for (const part of target.slice(root.length + 1).split('/')) {
    current = join(current, part);
    if (!existsSync(current)) mkdirSync(current, { mode: 0o700 });
    check(
      realpathSync(current) === current && lstatSync(current).isDirectory(),
      'artifact ancestor symlink',
    );
  }
}
// The git calls of the completion and snapshot paths a hook runs (inventory, gitIgnored, headTree). The native-session
// hook commands have timeouts of 10 seconds and more in .claude/settings.json and a hook stopped there records nothing,
// so each call ends before the shortest. Under load a 5 second limit left a foreground completion unrecorded
// (`no-completion-observation`, registry S176). The same completion takes its final snapshot through
// session-preflight.mjs, whose git calls in a hook event share CLAUDE_HOOK_PREFLIGHT_DEADLINE_MS from the event's start:
// a slow snapshot then ends with the named `git-deadline-exceeded` reason before the hook timeout.
export const CLAUDE_HOOK_GIT_TIMEOUT_MS = 8000;
export const CLAUDE_HOOK_PREFLIGHT_DEADLINE_MS = 8000;
function inventory(root, readScope = []) {
  const names = execFileSync(
    'git',
    ['-c', 'core.fsmonitor=false', 'ls-files', '-z', '--cached', '--others', '--exclude-standard'],
    { cwd: root, maxBuffer: 4 * 1024 * 1024, timeout: CLAUDE_HOOK_GIT_TIMEOUT_MS },
  )
    .toString()
    .split('\0')
    .filter(Boolean);
  for (const p of readScope) {
    const path = join(root, p);
    if (existsSync(path) && lstatSync(path).isFile()) names.push(p);
  }
  return Object.fromEntries(
    [...new Set(names)].sort().map((p) => {
      const path = join(root, p);
      if (!existsSync(path)) return [p, null];
      if (realpathSync(path) !== path) return [p, 'symlink-or-ancestor-link'];
      const st = lstatSync(path);
      return [
        p,
        st.isSymbolicLink()
          ? hash({ link: readlinkSync(path) })
          : st.isFile()
            ? hash({ mode: st.mode & 0o777, bytes: hash(readFileSync(path)) })
            : 'directory',
      ];
    }),
  );
}
const delta = (a, b) =>
  [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((p) => a[p] !== b[p]).sort();
const covered = (path, scope) => scope.some((p) => path === p || path.startsWith(p + '/'));
// Between registration and settlement a Parent edit and a child edit look the same. Only changes
// inside the child's write scope count as the child's; any other change is unattributable.
function attributeChanges(paths, writeScope) {
  return {
    changedPaths: paths.filter((p) => covered(p, writeScope)),
    unattributable: paths
      .filter((p) => !covered(p, writeScope))
      .map((p) => `unattributable-change:${p}`),
  };
}
// Review inputs outside the snapshot. A review snapshot binds tracked and non-ignored files only, so
// the ignored plans and evidence a reviewer reads are bound here: the helper writes their digests to a
// manifest named on one prompt line, and registration and every settlement compute them again. The
// set covers ignored files under an ignored read path and, under any read path, ignored files in the
// repository's record locations. Other ignored files (package dependencies, build output) stay out.
export const REVIEW_INPUT_RECORD_DIRS = ['.plans/', '.artifacts/', '.local-docs/'];
export const REVIEW_INPUTS_LINE = 'KNU_REVIEW_INPUTS_FILE:';
const REVIEW_INPUT_LIMITS = { file: 8 * 1024 * 1024, total: 32 * 1024 * 1024, count: 2000 };
export const gitIgnored = (root, path) => {
  const r = spawnSync('git', ['-C', root, 'check-ignore', '-q', '--', path], {
    timeout: CLAUDE_HOOK_GIT_TIMEOUT_MS,
  });
  check(r.status === 0 || r.status === 1, 'git check-ignore failed');
  return r.status === 0;
};
// A read path must name its entries in their stored case. On a case-insensitive filesystem a variant
// (`.Plans` for `.plans`) still reads the files while Git lists nothing for it, so nothing would bind.
function caseVariantOf(root, path) {
  let dir = root;
  for (const part of path.split('/').filter((p) => p && p !== '.')) {
    let names;
    try {
      names = readdirSync(dir);
    } catch {
      return null;
    }
    if (!names.includes(part))
      return names.some((name) => name.toLowerCase() === part.toLowerCase()) ? part : null;
    dir = join(dir, part);
  }
  return null;
}
export const claudeReviewInputsDirectory = (root) =>
  relative(root, resolveArtifactPath(root, ['claude-review-packets'], {}));
// The bound ignored files under readPaths and their digests, inventory's format. A symlink is bound
// by its link text and not followed. Too many or too large inputs are refused, not truncated. The
// helper directory is left out: a packet file, the runner file and a manifest are each bound by their
// own prompt line, and the prompt record (<reviewId>.prompt.json) binds every helper-directory extract
// the reviewer reads: the requirement sections, the binding rows, the Lifecycle and Verification
// sections, a delta round's scope record, the runner file, the result template file and a previous
// result in the helper directory. The helper checks them at the reviewer's settlement and again at its
// native subject's (a lost packet line is refused at registration as review-prompt-unbound, not as a
// missing manifest).
export function claudeReviewInputs(root, readPaths) {
  const helperDir = `${claudeReviewInputsDirectory(root)}/`;
  const paths = new Set();
  for (const readPath of readPaths) {
    if (caseVariantOf(root, readPath) !== null)
      throw new TypeError(
        `review-input-path-case: ${readPath} differs from the stored name; use its exact case`,
      );
    // `ls-files --ignored` also lists the ignored files inside a directory that is not itself ignored.
    const listed = execFileSync(
      'git',
      [
        '-c',
        'core.fsmonitor=false',
        'ls-files',
        '-z',
        '--others',
        '--ignored',
        '--exclude-standard',
        '--',
        literalPathspec(readPath),
      ],
      { cwd: root, maxBuffer: 64 * 1024 * 1024, timeout: 10000 },
    )
      .toString()
      .split('\0')
      .filter(Boolean);
    if (!listed.length) continue;
    const ignoredReadPath = gitIgnored(root, readPath);
    for (const path of listed)
      if (
        (ignoredReadPath || REVIEW_INPUT_RECORD_DIRS.some((dir) => path.startsWith(dir))) &&
        !path.startsWith(helperDir) &&
        !(reviewEvidenceRoot(path) !== null && isClaudeNativeEvidencePath(root, path))
      )
        paths.add(path);
  }
  if (paths.size > REVIEW_INPUT_LIMITS.count)
    throw new TypeError(
      `review-input-too-large: ${paths.size} files > ${REVIEW_INPUT_LIMITS.count}; give narrower read paths`,
    );
  let total = 0;
  const files = {};
  for (const path of [...paths].sort()) {
    const full = join(root, path);
    const st = lstatSync(full);
    if (st.isSymbolicLink()) {
      files[path] = reviewInputDigest(full, st);
      continue;
    }
    if (st.size > REVIEW_INPUT_LIMITS.file)
      throw new TypeError(
        `review-input-too-large: ${path} ${st.size} bytes > ${REVIEW_INPUT_LIMITS.file}`,
      );
    total += st.size;
    if (total > REVIEW_INPUT_LIMITS.total)
      throw new TypeError(
        `review-input-too-large: ignored inputs exceed ${REVIEW_INPUT_LIMITS.total} bytes`,
      );
    files[path] = reviewInputDigest(full, st);
  }
  return files;
}
// One bound input: a symlink by its link text, a regular file by its mode and bytes.
function reviewInputDigest(full, st = lstatSync(full)) {
  if (st.isSymbolicLink()) return hash({ link: readlinkSync(full) });
  return st.isFile()
    ? hash({ mode: st.mode & 0o777, bytes: hash(readFileSync(full)) })
    : 'not-a-file';
}
// Input copies. review copies the bound inputs under an ignored read path to <reviewId>.inputs/ in
// the helper directory, keeping their repository-relative paths, and gives the reviewer that
// directory instead of the originals. The manifest lists each copy with its original and digest:
// a copy that changed, went missing or appeared is refused like a changed input, while an original
// that changed is only reported, because the reviewer read the frozen copy (currentObservation
// refuses one the reviewer is seen reading by path).
export const claudeReviewInputCopiesDirectory = (root, reviewId) =>
  `${claudeReviewInputsDirectory(root)}/${reviewId}.inputs`;
const COPIES_DIRECTORY = /^([a-z0-9]{8}-[a-f0-9]{8})\.inputs$/u;
const isCopiesDirectory = (root, path) => {
  const dir = `${claudeReviewInputsDirectory(root)}/`;
  return path.startsWith(dir) && COPIES_DIRECTORY.test(path.slice(dir.length));
};
// The files under one directory and their digests, by repository-relative path.
function copiedInputs(root, directory) {
  const files = {};
  const walk = (dir) => {
    for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
      const path = `${dir}/${entry.name}`;
      if (entry.isDirectory()) walk(path);
      else files[path] = reviewInputDigest(join(root, path));
    }
  };
  try {
    walk(directory);
  } catch {
    /* A missing directory holds no copies; every listed copy is then reported as changed. */
  }
  return files;
}
// The inputs manifest a reviewer prompt names on its line, or null without one.
function reviewInputsPath(prompt) {
  const line = String(prompt)
    .split('\n')
    .find((l) => l.startsWith(REVIEW_INPUTS_LINE));
  return line === undefined ? null : line.slice(REVIEW_INPUTS_LINE.length).split(' ')[0];
}
function reviewInputManifest(root, prompt) {
  const path = reviewInputsPath(prompt);
  if (path === null) return null;
  try {
    return JSON.parse(readFileSync(join(root, path)));
  } catch {
    return null;
  }
}
// The originals of a reviewer's input copies that no longer match their copy.
export function claudeReviewInputOriginalsChanged(root, prompt) {
  const copies = reviewInputManifest(root, prompt)?.copies;
  if (!copies || typeof copies !== 'object') return [];
  return Object.values(copies)
    .filter(({ original, digest }) => {
      try {
        return reviewInputDigest(join(root, original)) !== digest;
      } catch {
        return true;
      }
    })
    .map(({ original }) => original)
    .sort();
}
// Judges a reviewer prompt against its read scope now. The expected set comes from the read scope,
// not from the line: a prompt that lost the line, an older helper's prompt or a direct registration
// with ignored inputs is refused like a prompt that lost its packet file line.
export function claudeReviewInputErrors(root, prompt, readScope) {
  const line = String(prompt)
    .split('\n')
    .find((l) => l.startsWith(REVIEW_INPUTS_LINE));
  const [manifestPath, digest, ...rest] = (line ?? '').slice(REVIEW_INPUTS_LINE.length).split(' ');
  let expected;
  try {
    expected = claudeReviewInputs(root, readScope);
  } catch (error) {
    return [error.message];
  }
  if (line === undefined)
    return Object.keys(expected).length || readScope.some((path) => isCopiesDirectory(root, path))
      ? ['review-input-manifest-missing']
      : [];
  const dir = `${claudeReviewInputsDirectory(root)}/`;
  let bytes;
  let manifest;
  try {
    check(
      !rest.length &&
        /^sha256:[a-f0-9]{64}$/u.test(digest) &&
        manifestPath.startsWith(dir) &&
        !manifestPath.slice(dir.length).includes('/') &&
        manifestPath.endsWith('.inputs.json') &&
        lstatSync(join(root, manifestPath)).isFile(),
      'manifest line',
    );
    bytes = readFileSync(join(root, manifestPath));
    manifest = JSON.parse(bytes);
    check(
      manifest?.files && typeof manifest.files === 'object' && !Array.isArray(manifest.files),
      'manifest files',
    );
    check(
      manifest.copies === undefined ||
        (manifest.copies &&
          typeof manifest.copies === 'object' &&
          !Array.isArray(manifest.copies) &&
          Object.values(manifest.copies).every(
            (copy) => typeof copy?.original === 'string' && typeof copy.digest === 'string',
          )),
      'manifest copies',
    );
  } catch {
    return ['review-input-manifest-invalid'];
  }
  const errors = hash(bytes) === digest ? [] : ['review-input-manifest-changed'];
  // The copies the manifest lists, against the files now under this review's copy directory.
  const copies = Object.fromEntries(
    Object.entries(manifest.copies ?? {}).map(([path, copy]) => [path, copy.digest]),
  );
  const copied = manifest.copies
    ? copiedInputs(root, manifestPath.replace(/\.inputs\.json$/u, '.inputs'))
    : {};
  const bound = { ...manifest.files, ...copies };
  const current = { ...expected, ...copied };
  for (const path of [...new Set([...Object.keys(bound), ...Object.keys(current)])].sort())
    if (bound[path] !== current[path]) errors.push(`review-input-changed:${path}`);
  return errors;
}
// Reviewer prompt records (G11). review writes the sha256 of each reviewer prompt it builds to
// <reviewId>.prompt.json in the helper directory, and every knu_reviewer registration takes only that
// prompt. A native subject's review id comes from its packet id (review-<reviewId>), a Parent
// subject's from the packet file its prompt names. A record also binds a requirement extract's digest.
export const REVIEW_PACKET_LINE = 'KNU_REVIEW_PACKET_FILE:';
export const REVIEW_PROMPT_SCHEMA = 'claude-review-prompt/v1';
const REVIEW_ID = /^[a-z0-9]{8}-[a-f0-9]{8}$/u;
export function claudeReviewPromptRecord(root, reviewId) {
  if (typeof reviewId !== 'string' || !REVIEW_ID.test(reviewId)) return null;
  const path = join(root, claudeReviewInputsDirectory(root), `${reviewId}.prompt.json`);
  try {
    if (!lstatSync(path).isFile() || realpathSync(path) !== path) return null;
    const record = JSON.parse(readFileSync(path, 'utf8'));
    return record?.schema === REVIEW_PROMPT_SCHEMA &&
      record.reviewId === reviewId &&
      /^sha256:[a-f0-9]{64}$/u.test(record.promptDigest)
      ? record
      : null;
  } catch {
    return null;
  }
}
export function claudeReviewPromptId(root, prompt) {
  const line = String(prompt)
    .split('\n')
    .find((l) => l.startsWith(REVIEW_PACKET_LINE));
  const [path] = (line ?? '').slice(REVIEW_PACKET_LINE.length).split(' ');
  const dir = `${claudeReviewInputsDirectory(root)}/`;
  return path.startsWith(dir)
    ? /^([a-z0-9]{8}-[a-f0-9]{8})\.json$/u.exec(path.slice(dir.length))?.[1]
    : undefined;
}
function checkReviewPrompt(root, prompt, reviewId) {
  const record = claudeReviewPromptRecord(root, reviewId);
  check(
    record !== null,
    `review-prompt-unbound: no prompt record for review ${reviewId ?? '(none named)'}; build the reviewer with review`,
  );
  check(
    record.promptDigest === hash(prompt),
    'review-prompt-changed: the prompt differs from the one review built; register the reviewerSpec prompt unchanged',
  );
}
function markInvalid(dir, reason) {
  try {
    writeFileSync(join(dir, 'observation-error.json'), JSON.stringify({ reason }), {
      flag: 'wx',
      mode: 0o600,
    });
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
  }
}
// The one model a registration for a measurement takes (`exactModel`), else undefined: any model is taken and recorded.
const exactModelOf = (record) => (record.exactModel ? record.expectedResolvedModel : undefined);
function responseErrors(record, r) {
  const errors = [];
  if (!r || r.status !== 'completed' || typeof r.agentId !== 'string' || !r.agentId)
    errors.push('incomplete-child');
  const exact = exactModelOf(record);
  const taken = (m) => (exact === undefined ? isClaudeModelName(m) : m === exact);
  if (!taken(r?.resolvedModel)) errors.push('effective-model-mismatch');
  // A host sentinel such as '<synthetic>' (see isClaudeHarnessModel) is not a model the child ran on;
  // the models that remain must exist and all be taken.
  const modelsUsed = Array.isArray(r?.modelsUsed)
    ? r.modelsUsed.filter((m) => !isClaudeHarnessModel(m))
    : r?.modelsUsed;
  if (
    r?.modelsUsed !== undefined &&
    (!Array.isArray(modelsUsed) || !modelsUsed.length || !modelsUsed.every(taken))
  )
    errors.push('model-changed');
  if (!Array.isArray(r?.content) || !r.content.length) errors.push('missing-child-content');
  return errors;
}
// The models of a record and the marks that apply, for a hook message.
const modelUseText = ({
  modelsUsed,
  notUpgraded,
  differsFromRequested,
  requestedModel,
  unknownModel,
}) =>
  [
    `model ${modelsUsed.join(', ')}`,
    ...(notUpgraded ? ['notUpgraded (this review did not run on Opus alone)'] : []),
    ...(differsFromRequested ? [`differsFromRequested (registered for ${requestedModel})`] : []),
    ...(unknownModel ? [`unknownModel ${unknownModel.join(', ')}`] : []),
  ].join('; ');
// What a record of this task says of its models: those the host response names, then `observed`, the ones its transcript
// adds. Null for a response without a model name.
function modelUseOf({ record }, r, { used = [], effortDiffers } = {}) {
  if (!isClaudeModelName(r?.resolvedModel)) return null;
  const named = Array.isArray(r.modelsUsed) ? r.modelsUsed.filter(isClaudeModelName) : [];
  return claudeModelUse({
    role: record.input.nativeRequest.task.role,
    requestedModel: record.expectedResolvedModel,
    resolvedModel: r.resolvedModel,
    modelsUsed: [...new Set([r.resolvedModel, ...named, ...used])],
    effortDiffers,
  });
}
// Adapter identity source. The digest covers the static import closure of this registry and of the
// task helper it loads on demand, wherever those modules live: the code that registers, observes
// and settles a task. The entry dispatcher the project hooks run this registry through
// (scripts/htyc.mjs, imports none of them statically) is in it too: a change there can change
// what a hook runs. A script in the two agent directories outside that closure (a check the
// Parent runs, a ledger tool) cannot change a settlement, so its change is reported by
// identityOutsideChanges and refused nowhere.
const IDENTITY_ENTRIES = ['native-session.mjs', 'native-task-helper.mjs', '../../htyc.mjs'];
const IDENTITY_OUTSIDE_DIRECTORIES = ['claude', 'common'];
const STATIC_IMPORT =
  /(?:^|\n)[ \t]*(?:import|export)\s(?:[^'"]*?\sfrom\s*)?['"](\.{1,2}\/[^'"]+)['"]/gu;
const identityRoot = resolve(ownDirectory, '../../..');
function identityClosureFiles() {
  const files = new Map();
  const visit = (file) => {
    if (files.has(file)) return;
    const bytes = readFileSync(file);
    files.set(file, bytes);
    for (const [, specifier] of bytes.toString('utf8').matchAll(STATIC_IMPORT))
      visit(resolve(dirname(file), specifier));
  };
  for (const entry of IDENTITY_ENTRIES) visit(join(ownDirectory, entry));
  return new Map(
    [...files]
      .map(([file, bytes]) => [relative(identityRoot, file), bytes])
      .sort(([a], [b]) => (a < b ? -1 : 1)),
  );
}
export const claudeIdentityClosure = () => [...identityClosureFiles().keys()];
// The agent scripts outside the closure and their digests, by the same repository-relative paths.
function identityOutsideFiles() {
  const closure = identityClosureFiles();
  return Object.fromEntries(
    IDENTITY_OUTSIDE_DIRECTORIES.flatMap((owner) => {
      const dir = resolve(ownDirectory, '..', owner);
      return readdirSync(dir)
        .filter((name) => name.endsWith('.mjs'))
        .sort()
        .map((name) => [relative(identityRoot, join(dir, name)), join(dir, name)]);
    })
      .filter(([path]) => !closure.has(path))
      .map(([path, file]) => [path, hash(readFileSync(file))]),
  );
}
function localIdentity(root, role) {
  const source = [...identityClosureFiles()].map(([path, bytes]) => [path, hash(bytes)]);
  const rolePath = join(root, '.claude/agents', role + '.md');
  check(realpathSync(rolePath) === rolePath, 'role symlink');
  const config = ['.claude/settings.json', '.claude/settings.local.json'].map((p) => [
    p,
    existsSync(join(root, p)) ? hash(readFileSync(join(root, p))) : null,
  ]);
  return {
    sourceDigest: hash(source),
    configDigest: hash({ role: hash(readFileSync(rolePath)), config }),
  };
}
// The task helper writes a review's result template to the template file (<reviewId>.template.json in the helper
// directory) the prompt names; an earlier helper put it inline on the prompt line starting with this prefix. The
// runner records a result must carry are in the runner file (<reviewId>.runner.json) the prompt names with its digest;
// a prompt without that line (an earlier helper's) carries them in its inline template.
export const REVIEW_RESULT_TEMPLATE_PREFIX = 'Result template: ';
export const REVIEW_RUNNER_LINE = 'KNU_REVIEW_RUNNER_FILE:';
export const REVIEW_RUNNER_CHANGED = 'review-runner-file-changed';
// The evidence summary file (<reviewId>.evidence.json, OSS-RL P7) the prompt names with its digest: the reviewer reads it
// before the raw runner outputs, so a summary changed after registration is no longer what the reviewer judged. A prompt
// without the line (from before the summary) is settled as before.
export const REVIEW_EVIDENCE_SUMMARY_LINE = 'KNU_REVIEW_EVIDENCE_SUMMARY_FILE:';
export const REVIEW_EVIDENCE_SUMMARY_CHANGED = 'review-evidence-summary-changed';
export function evidenceSummaryChanged(root, prompt) {
  const line = prompt.split('\n').find((l) => l.startsWith(REVIEW_EVIDENCE_SUMMARY_LINE));
  if (line === undefined) return false;
  const [path, digest, ...rest] = line.slice(REVIEW_EVIDENCE_SUMMARY_LINE.length).split(' ');
  const dir = `${claudeReviewInputsDirectory(root)}/`;
  try {
    check(
      !rest.length &&
        path.startsWith(dir) &&
        /^[a-z0-9]{8}-[a-f0-9]{8}\.evidence\.json$/u.test(path.slice(dir.length)) &&
        lstatSync(join(root, path)).isFile(),
      'evidence summary line',
    );
    return hash(readFileSync(join(root, path))) !== digest;
  } catch {
    return true;
  }
}
function boundRunnerRecords(root, prompt) {
  const lines = prompt.split('\n');
  const runner = lines.find((l) => l.startsWith(REVIEW_RUNNER_LINE));
  if (runner !== undefined) {
    const [path, digest, ...rest] = runner.slice(REVIEW_RUNNER_LINE.length).split(' ');
    const dir = `${claudeReviewInputsDirectory(root)}/`;
    try {
      check(
        !rest.length &&
          path.startsWith(dir) &&
          /^[a-z0-9]{8}-[a-f0-9]{8}\.runner\.json$/u.test(path.slice(dir.length)) &&
          lstatSync(join(root, path)).isFile(),
        'runner line',
      );
      const bytes = readFileSync(join(root, path));
      check(hash(bytes) === digest, 'runner digest');
      const records = JSON.parse(bytes).commandsActuallyRun;
      check(Array.isArray(records), 'runner records');
      return { records };
    } catch {
      return { records: null, changed: true };
    }
  }
  const line = lines.find((l) => l.startsWith(REVIEW_RESULT_TEMPLATE_PREFIX));
  if (line === undefined) return { records: undefined };
  try {
    const records = JSON.parse(
      line.slice(REVIEW_RESULT_TEMPLATE_PREFIX.length),
    ).commandsActuallyRun;
    return { records: Array.isArray(records) ? records : null };
  } catch {
    return { records: null };
  }
}
// model-policy owns the decision and reports malformed input only as `invalid-input`. These checks
// mirror its input rules so a refusal names the field; they never admit what the policy refuses. A
// classification value outside the policy's own values (CLAUDE_TASK_CLASSIFICATION) is named with the
// value given and the values allowed, and uncertainty with its meaning (KNU-FRICTION D-KRF-4).
const SAFE_REF = /^[a-zA-Z0-9][a-zA-Z0-9_./:-]{0,299}$/u;
const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u;
export const safeRef = (value) =>
  typeof value === 'string' &&
  SAFE_REF.test(value) &&
  !value.includes('//') &&
  value.split('/').every((segment) => segment !== '.' && segment !== '..');
// A repository-relative path: segments of letters and digits (Unicode, with their combining marks), `.`, `_`, `-`,
// parentheses and brackets (Next.js route groups and dynamic segments). An absolute path, `.`, `..` or empty segment, a
// trailing `/`, control characters, `\`, `*`, `?`, `{` and `}` stay refused. Git reads these paths literally where they
// become pathspecs (literalPathspec below), so a bracket never acts as a glob. A path not in NFC is refused: Git names
// files in NFC, and a decomposed read path would match none of them as a string.
export const safePath = (value) =>
  typeof value === 'string' &&
  value === value.normalize('NFC') &&
  !value.startsWith('/') &&
  !value.endsWith('/') &&
  value.split('/').every((segment) => /^(?!\.{1,2}$)[\p{L}\p{M}\p{N}._()[\]-]+$/u.test(segment));
// `git ls-files` takes pathspecs, where `[`, `]`, `*` and `?` are glob characters; a read path names itself only.
// `git check-ignore` takes path names and refuses pathspec magic, so it gets the path as it is.
export const literalPathspec = (path) => `:(literal)${path}`;
export function nativeRequestIssues(nativeRequest) {
  const issues = [];
  const { issuedAt, expiresAt, selectionBasisRef, task } = nativeRequest ?? {};
  const start = ISO_UTC.test(issuedAt ?? '') ? Date.parse(issuedAt) : NaN;
  const end = ISO_UTC.test(expiresAt ?? '') ? Date.parse(expiresAt) : NaN;
  if (!(start < end)) issues.push('invalid-binding-interval');
  else if (end - start > 30 * 60 * 1000) issues.push('binding-lifetime-exceeds-30m');
  if (!safeRef(selectionBasisRef)) issues.push('unsafe-reference:nativeRequest.selectionBasisRef');
  const keys = new Set();
  for (const [index, fact] of (Array.isArray(task?.facts) ? task.facts : []).entries()) {
    if (!safeRef(fact?.sourceRef))
      issues.push(`unsafe-reference:nativeRequest.task.facts[${index}].sourceRef`);
    if (fact?.confidence !== 'high') issues.push(`fact-confidence-not-high:${fact?.key}`);
    if (keys.has(fact?.key)) issues.push(`duplicate-fact:${fact?.key}`);
    keys.add(fact?.key);
  }
  for (const field of ['readScope', 'writeScope'])
    for (const path of Array.isArray(task?.[field]) ? task[field] : [])
      if (!safePath(path)) issues.push(`unsafe-path:nativeRequest.task.${field}:${path}`);
  for (const [field, allowed] of Object.entries(CLAUDE_TASK_CLASSIFICATION))
    if (!allowed.includes(task?.[field]))
      issues.push(
        `invalid-value:nativeRequest.task.${field} ${String(JSON.stringify(task?.[field])).slice(0, 60)} (allowed ${allowed.join('|')}${field === 'uncertainty' ? `. ${UNCERTAINTY_MEANING}` : ''})`,
      );
  const child = task?.childValue;
  if (!(typeof child === 'string' && child.length > 0 && child.length <= 300))
    issues.push(
      'invalid-value:nativeRequest.task.childValue (a text of 1 to 300 characters naming what the child adds)',
    );
  return issues;
}
// Profile refusal guidance (KNU-FRICTION D-KRF-4): one line per classification reason of the profile decision names
// what the chosen profile admits and which other profile takes the task's value, and an uncertainty refusal adds its
// meaning. model-policy stays the only judge: the lines read its decision on the same selection with one field or the
// profile changed, so they never state a rule of their own. They only add words; the reasons, their order and the
// decision stay as they were. Every other reason the decision can give gets one line naming the field it comes from,
// the values the decision takes and the next step (KNU-CFG 14③ goal 7, reasonGuidance below).
const CLASSIFICATION_TABLE =
  'docs/development/agent-workflows/adapters/claude-model-profiles.md#분류-field-값과-profile-입장-조건';
const UNCERTAINTY_MEANING = `uncertainty는 결과 사실의 불확실성이 아니라 task 정의(범위·acceptance·oracle)가 정해졌는가입니다(값과 profile 조건: ${CLASSIFICATION_TABLE})`;
const PROFILE_REASON_FIELDS = {
  kind: 'kind',
  'impact-risk': 'impactRisk',
  complexity: 'complexity',
  uncertainty: 'uncertainty',
};
const CLASSIFICATION_REASONS = new Set([
  ...Object.keys(PROFILE_REASON_FIELDS),
  'critical-signal',
  'role',
  'kind-role',
  'effort-tier',
  'child-value',
]);
const either = (values) =>
  values.length > 1 ? `${values.slice(0, -1).join(', ')} or ${values.at(-1)}` : values.join('');
export function claudeProfileGuidance(selection, reasons) {
  const profiles = listClaudeSubagentProfiles();
  const profile = profiles.find(({ id }) => id === selection.profileId);
  const reasonsOf = (input) => evaluateClaudeProfileEligibility(input).reasons;
  // Only the selection the policy judged: a reconstruction that decides otherwise gives no guidance.
  if (!isDeepStrictEqual(reasonsOf(selection), reasons)) return [];
  const task = selection.task ?? {};
  const withTask = (patch) => reasonsOf({ ...selection, task: { ...task, ...patch } });
  const takenBy = (admits) => {
    const ids = profiles
      .filter(({ id }) => id !== profile.id && admits(reasonsOf({ ...selection, profileId: id })))
      .map(({ id }) => id);
    return ids.length ? ids.join(', ') : 'no other profile';
  };
  const without = (reason) => (found) => !found.includes(reason);
  const lines = [];
  for (const reason of reasons) {
    const field = PROFILE_REASON_FIELDS[reason];
    if (field) {
      const admitted = CLAUDE_TASK_CLASSIFICATION[field].filter(
        (value) => !withTask({ [field]: value }).includes(reason),
      );
      lines.push(
        `profile ${reason}: ${profile.id} admits ${field} ${admitted.join(', ')}; ${field} ${task[field]} is admitted by ${takenBy(without(reason))}`,
      );
    } else if (reason === 'critical-signal') {
      const signals = ['impactRisk', 'complexity', 'uncertainty'].flatMap((name) =>
        CLAUDE_TASK_CLASSIFICATION[name]
          .filter((value) => !withTask({ [name]: value }).includes(reason))
          .map((value) => `${name} ${value}`),
      );
      lines.push(
        `profile critical-signal: ${profile.id} admits ${either(signals)}; this task's classification is admitted by ${takenBy((found) => !found.some((code) => CLASSIFICATION_REASONS.has(code)))}`,
      );
    } else if (reason === 'role')
      lines.push(
        `profile role: ${profile.id} admits role ${profile.roles.join(', ')}; role ${task.role} is admitted by ${takenBy(without(reason))}`,
      );
    else if (reason === 'effort-tier')
      // A profile that lists the role admits it only as the bound retry; one that does not list it never admits it.
      lines.push(
        `profile effort-tier: ${profile.id} admits role ${profile.roles.filter((role) => role !== task.role).join(', ')}${profile.roles.includes(task.role) ? ` (${task.role} only as the bound one-step retry of an extraction)` : ''}; role ${task.role} is admitted by ${takenBy(without(reason))}`,
      );
    else if (reason === 'child-value')
      lines.push(
        `profile child-value: ${profile.id} admits any childValue but none; childValue none is admitted by ${takenBy(without(reason))}`,
      );
    else {
      const line = reasonGuidance(reason, {
        selection,
        profiles,
        profile,
        task,
        withTask,
        takenBy,
      });
      if (line) lines.push(`profile ${reason}: ${line}`);
    }
  }
  if (reasons.includes('uncertainty')) lines.push(UNCERTAINTY_MEANING);
  return lines;
}
// The line of a reason outside the classification fields (KNU-CFG 14③ goal 7): `field <the value that caused it>;
// takes <what the decision takes>; next: <the next step>`. The values come from model-policy: its envelope table,
// kind-role table and required facts, or its decision with one value changed. A value the policy validated before
// giving the reason is named as it is; any other given value is quoted and cut to sixty characters.
const quoted = (value) => String(JSON.stringify(value)).slice(0, 60);
const listed = (values) => (values.length ? values.join(', ') : 'none');
const counted = (values, one, many) =>
  Array.isArray(values) ? `${values.length} ${values.length === 1 ? one : many}` : quoted(values);
function reasonGuidance(reason, { selection, profiles, profile, task, withTask, takenBy }) {
  const envelope = selection.envelope ?? {};
  const admission = CLAUDE_ENVELOPE_ADMISSION;
  const intents = Object.keys(admission.actionForIntent);
  switch (reason) {
    case 'implementation-retired':
      return `field kind ${quoted(task.kind)}, role ${quoted(task.role)}; takes kind ${CLAUDE_TASK_CLASSIFICATION.kind.join(', ')} with a read-only KNU role; next: the Parent implements and has its diff reviewed with /knu-review --parent-subject`;
    case 'invalid-input':
      return 'field each nativeRequest field the input issues name (none named: the times, digests or envelope the registration fills); takes the value each issue states; next: correct those prepare spec fields and prepare again';
    case 'unknown-profile':
      return `field profileId ${quoted(selection.profileId)}; takes ${profiles.map(({ id }) => id).join(', ')}; next: choose the profile that takes the task classification (${CLASSIFICATION_TABLE}) and prepare again`;
    case 'kind-role':
      return `field kind ${task.kind} with role ${task.role}; takes role ${listed(claudeRolesForKind(task.kind))} for kind ${task.kind} and kind ${listed(CLAUDE_TASK_CLASSIFICATION.kind.filter((kind) => claudeRolesForKind(kind).includes(task.role)))} for role ${task.role}; next: change the role or the kind to a pair the value table takes and prepare again`;
    case 'tools':
      return `field allowedTools ${listed(task.allowedTools)} (the role file tools); takes tools within ${profile.allowedTools.join(', ')} under ${profile.id}, and these tools under ${takenBy((found) => !found.includes(reason))}; next: choose that profile, or restore the role file tools to the role contract in a new session`;
    case 'required-facts': {
      const required = claudeRequiredFacts(profile.id, task.kind);
      const keys = new Set(task.facts.map(({ key }) => key));
      return `field facts misses ${listed(required.filter((key) => !keys.has(key)))}; takes facts ${required.join(', ')} for kind ${task.kind} under ${profile.id}; next: add each missing fact with the source that shows it and prepare again`;
    }
    case 'independence':
      return `field independent ${quoted(task.independent)}; takes true; next: prepare the task with the helper, which sets independent true`;
    case 'known-gaps':
      return `field knownGaps (${counted(task.knownGaps, 'entry', 'entries')}); takes []; next: resolve the gaps that block acceptance before delegating, then prepare again (the helper sets knownGaps [])`;
    case 'read-only':
      return `field writeScope (${counted(task.writeScope, 'path', 'paths')}), writeOwner ${quoted(task.writeOwner)}; takes writeScope [] and writeOwner null; next: every KNU role is read-only, so the Parent writes and prepares only the reading with writeScope []`;
    case 'invalid-intake':
      return `field envelope intent ${envelope.intent}, authorizedAction ${envelope.authorizedAction}, recommendedPath ${envelope.recommendedPath}; takes authorizedAction ${Object.hasOwn(admission.actionForIntent, envelope.intent) ? admission.actionForIntent[envelope.intent] : `for an intent ${intents.join(', ')}`} and recommendedPath ${admission.recommendedPaths.join(', ')}; next: register through prepare, which builds the envelope from the request by the intake`;
    case 'intake-not-child-ready':
      return `field request (intake intent ${envelope.intent}, recommendedPath ${envelope.recommendedPath}); takes intent ${intents.filter((intent) => !admission.notChildReadyIntents.includes(intent)).join(', ')} with recommendedPath ${admission.recommendedPaths.filter((path) => !admission.notChildReadyPaths.includes(path)).join(', ')}; next: write the request as a request the intake reads as analyze (분석해줘, 조사해줘) and prepare again`;
    case 'review-not-authorized':
      return `field request (intake intent ${envelope.intent}) of a review task; takes intent ${admission.reviewIntents.join(', ')}; next: register the reviewer with claude:native review (/knu-review), or write the request as a review`;
    case 'risk-downgrade':
      if (!admission.risks.includes(envelope.risk))
        return `field envelope risk ${quoted(envelope.risk)}; takes ${admission.risks.join(', ')}; next: register through prepare, which takes the risk from the intake of the request`;
      return `field impactRisk ${task.impactRisk} below the request risk ${envelope.risk}; takes impactRisk ${listed(CLAUDE_TASK_CLASSIFICATION.impactRisk.filter((value) => !withTask({ impactRisk: value }).includes(reason)))}; next: raise impactRisk to the request risk or split the request; a read delegation or a reviewer review without a write scope keeps its declared risk (DA-025, DA-027)`;
    default:
      return null;
  }
}
// The first line is the refusal as before; guidance lines follow it.
function notReadyReasons(workflow, nativeRequest, adapterIdentity) {
  const profile = workflow.native.profileAssessment?.reasons ?? [];
  const issues = profile.includes('invalid-input') ? nativeRequestIssues(nativeRequest) : [];
  let guidance = [];
  if (profile.length > 0)
    try {
      guidance = claudeProfileGuidance(
        {
          ...nativeRequest,
          envelope: workflow.envelope,
          sourceDigest: adapterIdentity?.sourceDigest,
          configDigest: adapterIdentity?.configDigest,
        },
        profile,
      );
    } catch {
      guidance = [];
    }
  return [
    [
      workflow.gaps.join(','),
      ...(profile.length ? [`profile: ${profile.join(',')}`] : []),
      ...(issues.length ? [`input: ${issues.join(',')}`] : []),
    ].join('; '),
    ...guidance,
  ].join('\n');
}
function baseline(root) {
  const p = runClaudePreflight({ root, mode: 'fresh' });
  check(p.diagnostics.length === 0, `unobservable source: ${p.diagnostics.join(',')}`);
  return {
    baseSHA: p.baseline.head,
    headSHA: p.baseline.head,
    dirtyDiffDigest: p.baseline.clean ? null : `sha256:${p.baseline.diffHash}`,
    untrackedInputDigests: p.baseline.untrackedInputDigests,
  };
}

// A bound retry keeps these task facts of its first task; only the prompt may add failure evidence.
function recoveryFacts(input) {
  const task = input?.nativeRequest?.task ?? {};
  return {
    request: input?.request,
    kind: task.kind,
    impactRisk: task.impactRisk,
    complexity: task.complexity,
    uncertainty: task.uncertainty,
    childValue: task.childValue,
    owner: input?.directAssignment?.owner,
    readScope: task.readScope,
    writeScope: task.writeScope,
    acceptance: input?.directAssignment?.acceptance,
    reviewDisposition: input?.reviewDisposition,
    facts: task.facts,
  };
}
const RECOVERY_CAUSES = ['result-error', 'omission', 'context-missing'];
// One bound retry per session and fact set. The marker is created exclusively, so a duplicate first
// task with the same facts shares the same retry.
// Key order must not split one fact set into two markers: the facts compare with isDeepStrictEqual.
const canonical = (value) =>
  Array.isArray(value)
    ? value.map(canonical)
    : value && typeof value === 'object'
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map((key) => [key, canonical(value[key])]),
        )
      : value;
function recoveryMarkerPath(root, sessionId, facts) {
  const dir = resolveArtifactPath(root, ['claude-native', 'recovery', sessionId], {});
  return { dir, path: join(dir, `${hash(canonical(facts)).slice(7)}.json`) };
}
// Read-only. Reasons come in a fixed order so each can be seen on its own; nothing is written here.
function bindRecovery(root, sessionId, workflowInput, recovery) {
  exact(recovery, ['of', 'cause'], 'recovery-format');
  check(typeof recovery.of === 'string' && uuid.test(recovery.of), 'recovery-format');
  check(RECOVERY_CAUSES.includes(recovery.cause), `recovery-cause: ${recovery.cause}`);
  let first;
  try {
    first = loadTask(root, recovery.of);
  } catch {
    throw new TypeError('recovery-not-bound: first task not found');
  }
  const { dir, record } = first;
  const facts = recoveryFacts(workflowInput);
  check(record.sessionId === sessionId, 'recovery-not-bound: first task is from another session');
  check(
    isDeepStrictEqual(recoveryFacts(record.input), facts),
    'recovery-not-bound: task facts differ from the first task',
  );
  const firstTask = record.input.nativeRequest.task;
  check(firstTask.recovery === undefined, 'recovery-chain: the first task is itself a retry');
  const from = {
    profileId: record.input.nativeRequest.profileId,
    role: firstTask.role,
    kind: firstTask.kind,
  };
  const step = claudeRecoveryStep(from, {
    profileId: workflowInput?.nativeRequest?.profileId,
    role: workflowInput?.nativeRequest?.task?.role,
    kind: workflowInput?.nativeRequest?.task?.kind,
  });
  check(
    recovery.cause === 'context-missing' ? step === 0 : step === 1,
    `recovery-step: ${recovery.cause} cannot move from ${from.profileId}/${from.role} to this task`,
  );
  // A superseded first task is the result of its used retry, so it is reported as used, even when
  // the retry has since changed files the first task observed.
  const superseded = existsSync(join(dir, 'recovery.json'));
  const marker = recoveryMarkerPath(root, sessionId, facts);
  check(!superseded, 'recovery-used: this work item already used its one bound retry');
  const state = currentObservation(first, { dependency: false });
  const errors = state.errors;
  // Without errors every model of the first task ran at the role effort, but one outside the role table: its other effort
  // is only recorded (effortDiffers), and it binds no retry.
  check(
    existsSync(join(dir, 'attempt.json')) &&
      state.observation.valid === true &&
      errors.length === 0 &&
      !state.modelUse?.effortDiffers,
    `recovery-not-ran: the first task must have run and be observed valid with its effort (${errors.join(',') || 'invalid observation'})`,
  );
  check(!existsSync(join(dir, 'accepted.json')), 'recovery-accepted: the first task was accepted');
  check(!existsSync(marker.path), 'recovery-used: this work item already used its one bound retry');
  return {
    value: {
      of: recovery.of,
      cause: recovery.cause,
      step,
      fromProfileId: from.profileId,
      fromRole: from.role,
    },
    firstDirectory: dir,
    marker,
  };
}
const MODEL_ID = /^claude-[a-zA-Z0-9][a-zA-Z0-9._-]{0,119}$/u;
// The `model` a registered call passes (umbrella D-OSS-20 ④). A role file that names its model runs on it, so the call
// passes none unless the registration asks for another version; that version, like the profile's model, is asked for by
// its family alias, the only names the Agent tool takes. Undefined: no `model` in the call.
function invocationModel({ declared, profileAlias, requested }) {
  if (declared !== undefined && (requested === undefined || requested === declared))
    return undefined;
  if (requested === undefined) return profileAlias;
  const family = claudeModelFamily(requested);
  return CLAUDE_AGENT_MODEL_ALIASES.includes(family) ? family : undefined;
}
// `expectedResolvedModel` names the model version the registration asks for, if any; another model that ran is recorded
// beside the result. `exactModel` (a measurement, a rescore) takes a result of that version only.
export function registerClaudeNativeTask({
  workflowInput,
  sessionId,
  prompt,
  expectedResolvedModel,
  exactModel = false,
  independentReview,
  recovery,
} = {}) {
  check(uuid.test(sessionId), 'current SessionStart session_id required');
  check(
    typeof prompt === 'string' &&
      prompt.length > 0 &&
      prompt.length <= 12000 &&
      !prompt.includes('KNU_NATIVE_TASK:'),
    'bounded prompt required',
  );
  check(
    expectedResolvedModel === undefined ||
      (typeof expectedResolvedModel === 'string' && MODEL_ID.test(expectedResolvedModel)),
    'exact expected model required',
  );
  check(typeof exactModel === 'boolean', 'exact-model-format: exactModel is true or false');
  check(
    !exactModel || expectedResolvedModel !== undefined,
    'exact-model-version-required: exactModel needs the model version (expectedResolvedModel, --reviewer-model)',
  );
  const root = realpathSync(workflowInput?.root ?? process.cwd());
  const role = workflowInput?.nativeRequest?.task?.role;
  check(!isRetiredClaudeTask(workflowInput?.nativeRequest?.task), IMPLEMENTATION_RETIRED);
  check(
    ['knu_explorer', 'knu_explorer_xhigh', 'knu_researcher', 'knu_reviewer'].includes(role),
    'unknown repository role',
  );
  const bound =
    recovery === undefined ? null : bindRecovery(root, sessionId, workflowInput, recovery);
  const given = workflowInput?.nativeRequest?.task?.recovery;
  check(
    given === undefined || (bound !== null && isDeepStrictEqual(given, bound.value)),
    'recovery-unregistered: only the registry writes task.recovery',
  );
  if (bound !== null)
    workflowInput = {
      ...workflowInput,
      nativeRequest: {
        ...workflowInput.nativeRequest,
        task: { ...workflowInput.nativeRequest.task, recovery: bound.value },
      },
    };
  const identity = localIdentity(root, role);
  const input = {
    ...workflowInput,
    root,
    nativeMode: 'interactive-auto',
    adapterIdentity: identity,
    currentSnapshot: workflowInput.currentSnapshot ?? baseline(root),
  };
  const workflow = prepareClaudeWorkflow(input),
    binding = workflow.native.binding;
  check(
    workflow.native.requestStatus === 'eligible' && workflow.gaps.length === 0,
    `workflow not ready: ${notReadyReasons(workflow, input.nativeRequest, input.adapterIdentity)}`,
  );
  check(
    Date.now() >= Date.parse(binding.issuedAt) && Date.now() <= Date.parse(binding.expiresAt),
    'expired binding',
  );
  check(
    isDeepStrictEqual(input.directAssignment.writeOwnership, binding.writeScope),
    'lane/task ownership mismatch',
  );
  let reviewBinding = null;
  if (independentReview !== undefined) {
    exact(
      independentReview,
      ['subjectTaskId', 'reviewerId', 'builderIds', 'packet'],
      'invalid independent review registration',
    );
    const subject = loadTask(root, independentReview.subjectTaskId);
    check(!subject.record.independentReview, 'reviewer-of-reviewer is not supported');
    const subjectState = currentObservation(subject);
    check(
      subjectState.errors.length === 0,
      `completed subject observation required: ${subjectState.errors.join(',')}`,
    );
    const subjectObservation = subjectState.observation;
    check(
      role === 'knu_reviewer' &&
        binding.taskKind === 'review' &&
        binding.writeScope.length === 0 &&
        binding.writeOwner === null,
      'independent reviewer must be read-only knu_reviewer review',
    );
    check(
      input.directAssignment.owner === independentReview.reviewerId &&
        Array.isArray(independentReview.builderIds) &&
        independentReview.builderIds.length > 0 &&
        !independentReview.builderIds.includes(independentReview.reviewerId),
      'reviewer must be independent from builders',
    );
    // A read-only reviewer cannot attest its own commandsActuallyRun as runner evidence.
    check(
      independentReview.packet?.authority?.runnerOwner !== independentReview.reviewerId,
      'read-only reviewer cannot be the packet runner',
    );
    check(
      independentReview.packet?.objective === subject.record.requestSummary,
      'review packet objective mismatch',
    );
    check(
      independentReview.packet?.authority?.writeOwner ===
        subject.record.input.directAssignment.owner &&
        independentReview.builderIds.includes(subject.record.input.directAssignment.owner),
      'review packet writer/builders mismatch',
    );
    check(
      isDeepStrictEqual(subjectObservation.finalSnapshot, input.currentSnapshot) &&
        isDeepStrictEqual(baseline(root), subjectObservation.finalSnapshot),
      'review subject source is not current',
    );
    const packet = deepFreeze(structuredClone(independentReview.packet));
    const packetValidation = validateCrossModelPacket(packet, {
      currentSnapshot: subjectObservation.finalSnapshot,
    });
    check(packetValidation.valid, packetValidation.errors.join('; '));
    check(
      packet.intent.direction === 'same-host-independent-review',
      'terminal reviewer requires same-host-independent-review direction',
    );
    check(packet.lifecycle.transport === 'native', 'terminal reviewer requires native transport');
    const allowedReadPaths = packet.boundaries.allowedReadPaths;
    check(
      allowedReadPaths.every((path) => covered(path, binding.readScope)),
      'packet read scope exceeds reviewer task scope',
    );
    const responsePath = subjectResponsePath(root, subject.record.taskId);
    check(
      allowedReadPaths.includes(responsePath),
      'read-only subject review needs its response artifact',
    );
    check(
      sameSubjectResponse(root, responsePath, subjectResponseText(subjectObservation)),
      'subject response artifact does not match the settled response',
    );
    // Only the bound read-only response artifact may be read from the native evidence directory.
    check(
      allowedReadPaths.every(
        (path) => path === responsePath || !isClaudeNativeEvidencePath(root, path),
      ),
      'native task evidence is not review input',
    );
    check(
      [
        ...subject.record.input.directAssignment.writeOwnership,
        ...subjectObservation.changedPaths,
      ].every((path) => covered(path, allowedReadPaths)),
      'review packet does not cover subject changes',
    );
    checkReviewPrompt(root, prompt, /^review-(.+)$/u.exec(packet.packetId)?.[1]);
    reviewBinding = deepFreeze({
      subjectTaskId: subject.record.taskId,
      reviewerId: independentReview.reviewerId,
      builderIds: [...independentReview.builderIds],
      packet,
      subjectRequestDigest: subject.record.requestDigest,
      subjectBindingDigest: subject.record.bindingDigest,
      subjectResponseDigest: subjectObservation.responseDigest,
      subjectFinalSnapshot: subjectObservation.finalSnapshot,
      subjectAcceptance: [...subject.record.input.directAssignment.acceptance],
    });
  }
  const roleText = readFileSync(join(root, '.claude/agents', role + '.md'), 'utf8');
  const header = /^---\n([\s\S]*?)\n---/u.exec(roleText)?.[1];
  check(header && new RegExp(`^name: ${role}$`, 'mu').test(header), 'project role mismatch');
  const declared = /^tools: (.+)$/mu
    .exec(header)?.[1]
    ?.split(',')
    .map((s) => s.trim());
  check(isDeepStrictEqual(declared, binding.allowedTools), 'project role tools mismatch');
  // The role file fixes the child's effort; observation compares the child transcript against it.
  const expectedEffort = /^effort: (\S+)$/mu.exec(header)?.[1];
  check(
    ROLE_EFFORTS.includes(expectedEffort),
    `invalid-role-effort: ${role} must declare effort ${ROLE_EFFORTS.join('|')}`,
  );
  const declaredModel = /^model: (\S+)$/mu.exec(header)?.[1];
  const model = invocationModel({
    declared: declaredModel,
    profileAlias: binding.requestedModelAlias,
    requested: expectedResolvedModel,
  });
  check(
    !exactModel || model !== undefined || declaredModel === expectedResolvedModel,
    `exact-model-alias-missing: no Agent model alias (${CLAUDE_AGENT_MODEL_ALIASES.join(', ')}) names ${expectedResolvedModel}, and the ${role} role file does not name it`,
  );
  // Extraction skips independent QA only in the low-risk, bounded, resolved range, on any profile:
  // its required facts already demand a fixed input, one step and an independent check.
  const boundedExtraction =
    binding.taskKind === 'extract' &&
    binding.impactRisk === 'low' &&
    binding.complexity === 'bounded' &&
    binding.uncertainty === 'resolved';
  // A researcher with no write scope answers with cited claims; its independent check is the Parent's
  // quote check of the claims moved into evidence, which settlement requires (DA-024).
  const citedResearch = role === 'knu_researcher' && binding.writeScope.length === 0;
  check(
    boundedExtraction ||
      citedResearch ||
      input.reviewDisposition.required === true ||
      Boolean(reviewBinding),
    'independent QA required for this profile',
  );
  // A reviewer without a native subject names its packet file, and so its review, in the prompt.
  if (role === 'knu_reviewer' && reviewBinding === null)
    checkReviewPrompt(root, prompt, claudeReviewPromptId(root, prompt));
  const taskId = randomUUID();
  const record = {
    version: 1,
    taskId,
    sessionId,
    root,
    input,
    prompt,
    expectedResolvedModel: expectedResolvedModel ?? null,
    ...(exactModel ? { exactModel } : {}),
    expectedEffort,
    bindingDigest: binding.bindingDigest,
    requestDigest: workflow.requestDigest,
    requestSummary: workflow.envelope.requestSummary,
    // A read delegation may be declared below the request risk (DA-025); both stay readable here.
    requestRisk: claudeRequestRisk(binding),
    independentReview: reviewBinding,
    initialFiles: inventory(root, binding.readScope),
    identityOutside: identityOutsideFiles(),
  };
  const digest = hash(record);
  const invocation = {
    description: 'Repository bounded task',
    subagent_type: role,
    ...(model === undefined ? {} : { model }),
    prompt: registeredPrompt(record, digest),
  };
  // Every other check has passed: claim the work item's retry, point the first task at this one,
  // then supersede the first task so it can no longer complete.
  if (bound !== null) {
    ensureLocalDirectory(root, bound.marker.dir);
    try {
      writeFileSync(bound.marker.path, JSON.stringify({ of: bound.value.of, taskId }), {
        flag: 'wx',
        mode: 0o600,
      });
    } catch (error) {
      if (error.code === 'EEXIST')
        throw new TypeError('recovery-used: this work item already used its one bound retry');
      throw error;
    }
    writeFileSync(join(bound.firstDirectory, 'recovery.json'), JSON.stringify({ taskId }), {
      flag: 'wx',
      mode: 0o600,
    });
  }
  const dir = taskDirectory(root, taskId);
  ensureLocalDirectory(root, dir);
  writeFileSync(join(dir, 'task.json'), JSON.stringify({ record, invocation }), {
    flag: 'wx',
    mode: 0o600,
  });
  if (bound !== null) markInvalid(bound.firstDirectory, 'superseded-by-recovery');
  noteReviewTasks(root, { subjectOf: (id) => reviewedSubject(root, id) });
  return {
    taskId,
    invocation,
    agentInput: agentInputOf(invocation),
    workflow,
    evidenceDirectory: dir,
    dispatchAuthorized: false,
  };
}

function loadTask(root, id) {
  const dir = taskDirectory(root, id);
  // A task id with no directory was never registered here: name it instead of the realpath ENOENT (registry S191).
  // The root is named because a call from another directory looks for the task there.
  check(
    lstatSync(dir, { throwIfNoEntry: false }) !== undefined,
    `task-not-registered: no native task ${id} in ${root}; prepare registers one`,
  );
  check(realpathSync(dir) === dir, 'task path symlink');
  const { record, invocation } = jsonFile(join(dir, 'task.json'));
  check(record.version === 1 && record.taskId === id && record.root === root, 'foreign task');
  check(marker.exec(invocation.prompt)?.[2] === hash(record), 'task digest mismatch');
  return { dir, record, invocation };
}
// A resumed child appends to its transcript, so a settled result no longer matches its proof.
function childTranscriptDrifted(dir, observation) {
  if (observation.completionSource !== 'SubagentStop+task-notification+transcript') return false;
  try {
    const proof = jsonFile(join(dir, 'transcript-proof.json'));
    check(
      proof.responseDigest === observation.responseDigest &&
        realpathSync(proof.path) === proof.path &&
        lstatSync(proof.path).size <= CHILD_TRANSCRIPT_BYTE_LIMIT &&
        hash(readFileSync(proof.path)) === proof.digest,
      'child resumed/transcript drift',
    );
    return false;
  } catch {
    return true;
  }
}
// A read-only task (empty write scope) depends only on what it was given or seen reading: its read
// scope, a native packet's read paths, the ignored inputs its prompt binds and the Read, Grep and Glob
// targets in its child transcript. Its settlement refuses only changes inside that set; a change
// elsewhere and a HEAD change (another session's edit or commit) are recorded in the judgment. The
// hand-back and web tools read nothing in the repository and are passed over. A transcript that cannot
// be read, a search without a path or of the repository root or a directory above it, a target not
// named in its stored case and any other tool fall back to the repository-wide judgment. When the
// only causes are such searches, the paths the other calls name are still known (`paths` beside the
// reason): the transcript shows what the task read by path, which judges its input originals below.
//
// Claude Code 2.1.347 and later run a child's tools inside REPL scripts. A REPL or Poll call reads nothing itself; each
// call its script made is a virtual assistant row that names the REPL call (`ranByToolUseId`) and is judged like a
// direct call. A script whose text names a read without such a row (replReadsUnobserved), a virtual row no REPL call of
// this transcript made, and a row the host says it hid but did not write (`hostHiddenToolUseIds`) hide what was read.
const DEPENDENCY_IGNORED_TOOLS = new Set(['SubagentHandback', 'WebSearch', 'WebFetch']);
const PATH_TOOLS = ['Read', 'Grep', 'Glob'];
// The script globals that return only the names and descriptions of tools.
const TOOL_LOOKUPS = ['list', 'describeTool', 'searchTools'];
// The reads a REPL script's text names, strings and comments included: each needs a row of its tool among the calls the
// script made, `$` one of a tool that is not judged by its path, a path written out one of that path. A tool picked by
// `tools[…]` has no name to look for, so no row shows it.
function replReadsUnobserved(root, code, calls, directory) {
  if (typeof code !== 'string') return true;
  const made = new Set(calls.map((call) => call.name));
  const named = [...code.matchAll(/(?<![\w/-])tools\s*(?:\?\s*)?\.\s*([A-Za-z_]\w*)/gu)]
    .map((match) => match[1])
    .filter((name) => !TOOL_LOOKUPS.includes(name) && !DEPENDENCY_IGNORED_TOOLS.has(name));
  if (/\b(?:Read|file)\s*\(/u.test(code)) named.push('Read');
  if (/\bGrep\s*\(/u.test(code)) named.push('Grep');
  if (/\bGlob\s*\(/u.test(code)) named.push('Glob');
  if (named.some((name) => !made.has(name))) return true;
  if (/(?<![\w/-])tools\s*(?:\?\s*\.\s*)?\[/u.test(code)) return true;
  if (
    /\$\s*[`(]/u.test(code) &&
    ![...made].some((name) => !PATH_TOOLS.includes(name) && !DEPENDENCY_IGNORED_TOOLS.has(name))
  )
    return true;
  const target = (path) => {
    const absolute = resolve(directory, path);
    return dependencyPath(root, absolute) || absolute;
  };
  const read = new Set(
    calls
      .filter((call) => call.name === 'Read' && typeof call.input?.file_path === 'string')
      .map((call) => target(call.input.file_path)),
  );
  return [
    ...code.matchAll(
      /\bRead\s*\(\s*\{(?:[^{}]*?[\s,])?["']?file_path["']?\s*:\s*(['"`])([^'"`$\n]+)\1\s*[,}]/gu,
    ),
    ...code.matchAll(/\bfile\s*\(\s*(['"`])([^'"`$\n]+)\1\s*[,)]/gu),
  ].some((match) => !read.has(target(match[2])));
}
// Of the virtual rows no REPL call made, the empty REPL row that marks a script error and the tool lookups name no read.
const unboundRowReads = (use) =>
  !TOOL_LOOKUPS.includes(use.name) &&
  !(use.name === 'REPL' && Object.keys(use.input ?? {}).length === 0);
const DEPENDENCY_SOURCE_GAPS = [
  'current-source-head-mismatch',
  'current-source-diff-mismatch',
  'current-untracked-input-mismatch',
];
// A tool path as a repository path (repositoryPath below), or '' for the repository itself or a
// directory above it, which covers every file; null for a path elsewhere.
function dependencyPath(root, path) {
  const absolute = resolve(root, path);
  const inside = repositoryPath(root, absolute);
  if (inside !== null) return inside;
  let real = absolute;
  try {
    real = realpathSync(absolute);
  } catch {
    real = absolute;
  }
  const up = relative(real, root);
  return up === '..' || up.startsWith('../') || isAbsolute(up) ? null : '';
}
function transcriptDependencies(root, dir, record, observation) {
  const path = childTranscriptOf(dir, observation);
  if (
    typeof path !== 'string' ||
    !path.endsWith(`/${record.sessionId}/subagents/agent-${observation.agentId}.jsonl`)
  )
    return { reason: 'child-transcript-unbound' };
  let rows;
  try {
    const stat = lstatSync(path);
    check(realpathSync(path) === path && stat.isFile(), 'child transcript path');
    if (stat.size > CHILD_TRANSCRIPT_BYTE_LIMIT)
      return { reason: childTranscriptLimitReason(stat.size) };
    rows = readFileSync(path, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line));
  } catch {
    return { reason: 'child-transcript-unreadable' };
  }
  const paths = [];
  // The Read targets, for the reads outside a reviewer's read paths (readOutsidePaths).
  const reads = [];
  // A Grep or Glob the review-read hook denied did not run, so it names no dependency.
  const denied = reviewReadDenials(dir);
  const results = new Map();
  const uses = new Set();
  // The calls each REPL call of this transcript made, by its id.
  const scripts = new Map();
  const scriptCalls = [];
  for (const row of rows) {
    if (!Array.isArray(row?.message?.content)) continue;
    for (const part of row.message.content) {
      if (row.type === 'user' && part?.type === 'tool_result') {
        if (typeof part.tool_use_id === 'string') results.set(part.tool_use_id, part);
      } else if (row.type === 'assistant' && part?.type === 'tool_use') {
        uses.add(part.id);
        if (row.isVirtual === true) scriptCalls.push([row.ranByToolUseId, part]);
        else if (part.name === 'REPL' && typeof part.id === 'string') scripts.set(part.id, []);
      }
    }
  }
  for (const [id, part] of scriptCalls) scripts.get(id)?.push(part);
  // The first cause in transcript order is the reason; `untold` marks a cause that hides the reads.
  let reason = null;
  let untold = false;
  for (const row of rows) {
    if (row?.type !== 'assistant' || !Array.isArray(row.message?.content)) continue;
    if ([row.hostHiddenToolUseIds ?? []].flat().some((id) => !uses.has(id))) {
      reason ??= 'host-hidden-row-missing';
      untold = true;
    }
    for (const use of row.message.content) {
      if (use?.type !== 'tool_use') continue;
      const direct = row.isVirtual !== true;
      if (!direct && !scripts.has(row.ranByToolUseId)) {
        if (!unboundRowReads(use)) continue;
        reason ??= 'unattributable-row';
        untold = true;
        continue;
      }
      if (DEPENDENCY_IGNORED_TOOLS.has(use.name) || (direct && use.name === 'Poll')) continue;
      if (direct && use.name === 'REPL') {
        const made = scripts.get(use.id) ?? [];
        if (!replReadsUnobserved(root, use.input?.code, made, row.cwd ?? root)) continue;
        reason ??= 'repl-reads-unobserved';
        untold = true;
        continue;
      }
      if (!PATH_TOOLS.includes(use.name)) {
        reason ??= `unattributable-tool:${use.name}`;
        untold = true;
        continue;
      }
      if (use.name !== 'Read' && typeof use.id === 'string' && denied.has(use.id)) {
        if (readDenialResult(results.get(use.id))) continue;
        // The hook wrote its line and ended before its answer, so the search ran (KNU-CFG 14③ goal 18).
        reason ??= `read-denial-unconfirmed:${use.name}`;
        continue;
      }
      const target = use.name === 'Read' ? use.input?.file_path : use.input?.path;
      if (use.name === 'Read' && typeof target === 'string' && target)
        reads.push(dependencyPath(root, target) || resolve(root, target));
      if (typeof target !== 'string' || !target) {
        reason ??= `without-path:${use.name}`;
        continue;
      }
      const repository = dependencyPath(root, target);
      if (repository === '') {
        reason ??= `whole-repository:${use.name}`;
        continue;
      }
      // On a case-insensitive filesystem a variant reads the file but matches no inventory path.
      if (repository !== null && caseVariantOf(root, repository) !== null) {
        reason ??= `case-variant:${use.name}`;
        untold = true;
        continue;
      }
      if (repository !== null) paths.push(repository);
    }
  }
  if (reason === null) return { paths, reads };
  return untold ? { reason, reads } : { reason, paths, reads };
}
// The review-read hook record (review-read-denials.jsonl in the task directory): one JSON line per denied Grep or Glob,
// appended by the hook. A record with any line that is not such an object is not used at all, so its searches stay
// under the repository-wide judgment. A line counts only when the transcript result of its tool use is that denial: an
// error result that carries the hook's deny reason (READ_DENIAL_LABELS, KNU-CFG 14③ goal 18).
const REVIEW_READ_DENIALS = 'review-read-denials.jsonl';
const READ_DENIAL_LABELS = ['KNU review read: ', 'KNU read: '];
function readDenialResult(result) {
  if (result?.is_error !== true) return false;
  const text =
    typeof result.content === 'string'
      ? result.content
      : Array.isArray(result.content)
        ? result.content.map((part) => (part?.type === 'text' ? part.text : '')).join('')
        : '';
  return READ_DENIAL_LABELS.some((label) => text.includes(label));
}
function reviewReadDenials(dir) {
  const path = join(dir, REVIEW_READ_DENIALS);
  if (!existsSync(path)) return new Set();
  try {
    check(realpathSync(path) === path && lstatSync(path).isFile(), 'denial record path');
    const ids = new Set();
    for (const line of readFileSync(path, 'utf8').split('\n')) {
      if (!line) continue;
      const row = JSON.parse(line);
      check(
        row !== null &&
          typeof row === 'object' &&
          typeof row.toolUseId === 'string' &&
          row.toolUseId,
        'denial row',
      );
      ids.add(row.toolUseId);
    }
    return ids;
  } catch {
    return new Set();
  }
}
// The ignored files a reviewer prompt binds in its inputs manifest; claudeReviewInputErrors judges them.
function boundInputFiles(root, prompt) {
  return Object.keys(reviewInputManifest(root, prompt)?.files ?? {});
}
// What a read-only task was given: its read scope and a native subject packet's read paths.
function givenReadScope(record) {
  return [
    ...new Set(
      [
        ...record.input.nativeRequest.task.readScope,
        ...(record.independentReview?.packet?.boundaries?.allowedReadPaths ?? []),
      ].map((path) => path.replace(/\/+$/u, '')),
    ),
  ].sort();
}
// What a read-only task was given and the paths its transcript names.
function dependencyScope({ record, invocation }, paths) {
  return [
    ...new Set(
      [...givenReadScope(record), ...boundInputFiles(record.root, invocation.prompt), ...paths].map(
        (path) => path.replace(/\/+$/u, ''),
      ),
    ),
  ].sort();
}
function dependencyJudgment(task, observation, finalFiles, current, observed) {
  const { record } = task;
  const changed = [
    ...new Set([
      ...delta(record.initialFiles, finalFiles),
      ...delta(observation.finalFiles ?? {}, finalFiles),
      ...(observation.errors ?? [])
        .filter((error) => error.startsWith('unattributable-change:'))
        .map((error) => error.slice('unattributable-change:'.length)),
    ]),
  ].sort();
  const headChanged =
    current.headSHA !== (record.input.currentSnapshot ?? observation.finalSnapshot)?.headSHA;
  const repository = (reason) => ({
    basis: 'repository',
    reason,
    scope: null,
    inside: changed,
    outside: [],
    headChanged,
  });
  if (observed.reason) return repository(observed.reason);
  const scope = dependencyScope(task, observed.paths);
  return {
    basis: 'dependency',
    reason: null,
    scope,
    inside: changed.filter((path) => covered(path, scope)),
    outside: changed.filter((path) => !covered(path, scope)),
    headChanged,
  };
}
// Settlement judges a read-only task over its dependencies; a recovery binding passes
// dependency: false and keeps the repository-wide judgment.
function currentObservation(task, { dependency = true } = {}) {
  const { dir, record, invocation } = task;
  const errors = [];
  let observation;
  try {
    observation = jsonFile(join(dir, 'completion.json'));
  } catch {
    return {
      observation: { valid: false, errors: ['no-completion-observation'] },
      actualPaths: [],
      errors: ['no-completion-observation'],
      modelUse: null,
      dependencyJudgment: null,
      identityOutsideChanges: [],
      reviewInputOriginalsChanged: [],
      readOutsidePaths: [],
    };
  }
  const finalFiles = inventory(record.root, record.input.nativeRequest.task.readScope);
  const current = baseline(record.root);
  const observed = dependency
    ? transcriptDependencies(record.root, dir, record, observation)
    : null;
  const judgment = dependency
    ? dependencyJudgment(task, observation, finalFiles, current, observed)
    : null;
  const filtering = judgment?.basis === 'dependency';
  const outside = (path) => filtering && !covered(path, judgment.scope);
  const unattributed = (error) =>
    error.startsWith('unattributable-change:') &&
    outside(error.slice('unattributable-change:'.length));
  const stored = (observation.errors ?? []).filter((error) => !unattributed(error));
  errors.push(...stored);
  if (existsSync(join(dir, 'observation-error.json'))) errors.push('observation-error');
  if (childTranscriptDrifted(dir, observation)) errors.push('child-transcript-drift-or-missing');
  let attempt;
  try {
    attempt = jsonFile(join(dir, 'attempt.json'));
  } catch {
    errors.push('missing-pretool');
  }
  if (
    observation.taskId !== record.taskId ||
    observation.bindingDigest !== record.bindingDigest ||
    observation.sessionId !== record.sessionId ||
    observation.toolUseId !== attempt?.toolUseId ||
    attempt?.sessionId !== record.sessionId ||
    observation.inputDigest !== inputHash(invocation) ||
    attempt?.inputDigest !== inputHash(invocation)
  )
    errors.push('foreign-completion');
  errors.push(...responseErrors(record, observation.response));
  if (observation.responseDigest !== hash(observation.response ?? null))
    errors.push('response-digest-mismatch');
  const { changedPaths: actualPaths, unattributable } = attributeChanges(
    delta(record.initialFiles, finalFiles),
    record.input.directAssignment.writeOwnership,
  );
  if (
    filtering
      ? delta(observation.finalFiles ?? {}, finalFiles).some((path) => !outside(path))
      : !isDeepStrictEqual(finalFiles, observation.finalFiles)
  )
    errors.push('post-completion-file-drift');
  errors.push(...unattributable.filter((error) => !unattributed(error)));
  const valid = filtering ? stored.length === 0 : observation.valid;
  if (!valid) errors.push('native-observation-required');
  if (
    !isDeepStrictEqual(
      localIdentity(record.root, invocation.subagent_type),
      record.input.adapterIdentity,
    )
  )
    errors.push('adapter/role/settings drift');
  // A reviewer judged over the whole repository compares trees: a commit that keeps the tree (a fast-forward of an
  // empty commit, a squash merge of the reviewed tree) is no drift. headChanged still records the new HEAD. A
  // recovery binding has no judgment and still compares commits.
  const reviewerRole = record.input.nativeRequest.task.role === 'knu_reviewer';
  if (
    !isDeepStrictEqual(current, observation.finalSnapshot) &&
    !(filtering && judgment.inside.length === 0) &&
    !(
      reviewerRole &&
      judgment?.basis === 'repository' &&
      sameClaudeSourceTree(record.root, current, observation.finalSnapshot)
    )
  )
    errors.push('post-completion-source-drift');
  // An original changed after its copy was made is reported only: the reviewer read the copy. One a
  // call of the reviewer names (the file or a directory above it) is refused as a changed input, and
  // so is any when its reads cannot be told. A search without a path or of the repository root
  // names no original, so under that repository-wide judgment the other calls still decide.
  let reviewInputOriginalsChanged = [];
  // A reviewer's Read targets outside what it was given, recorded only: the judgment above already counts them. The
  // inputs manifest is no read path, but the prompt names it to the reviewer, so opening it is no read outside.
  const given = givenReadScope(record);
  const manifest = reviewInputsPath(invocation.prompt);
  const readOutsidePaths = reviewerRole
    ? [
        ...new Set(
          (observed?.reads ?? []).filter((path) => path !== manifest && !covered(path, given)),
        ),
      ].sort()
    : [];
  if (record.input.nativeRequest.task.role === 'knu_reviewer') {
    errors.push(
      ...claudeReviewInputErrors(
        record.root,
        invocation.prompt,
        record.input.nativeRequest.task.readScope,
      ),
    );
    const originals = claudeReviewInputOriginalsChanged(record.root, invocation.prompt);
    const named = filtering
      ? judgment.scope
      : observed?.paths
        ? dependencyScope(task, observed.paths)
        : null;
    const read = originals.filter((path) => named === null || covered(path, named));
    errors.push(...read.map((path) => `review-input-changed:${path}`));
    reviewInputOriginalsChanged = originals.filter((path) => !read.includes(path));
  }
  const effort = effortObservation(task, { ...observation, valid });
  errors.push(...effort.errors);
  return {
    observation,
    actualPaths,
    errors: [...new Set(errors)],
    observedEfforts: effort.observedEfforts,
    modelUse: modelUseOf(task, observation.response, effort),
    dependencyJudgment: judgment,
    // A record made before the outside digests were kept has nothing to compare.
    identityOutsideChanges: record.identityOutside
      ? delta(record.identityOutside, identityOutsideFiles())
      : [],
    reviewInputOriginalsChanged,
    readOutsidePaths,
  };
}
const settledModelWarnings = ({ record }, { modelUse }) =>
  modelUse
    ? claudeModelWarnings({
        role: record.input.nativeRequest.task.role,
        profileId: record.input.nativeRequest.profileId,
        modelUse,
      })
    : [];
// The settled background transcript, or the location a foreground completion recorded.
function childTranscriptOf(dir, observation) {
  if (observation.completionSource !== 'SubagentStop+task-notification+transcript')
    return observation.childTranscriptPath ?? null;
  try {
    return jsonFile(join(dir, 'transcript-proof.json')).path;
  } catch {
    return null;
  }
}
// Judged on every observation, so a transcript the host writes after completion is still read.
// Pending turns into unobserved once the task lifetime ends. Each model the child used is judged on its own rows: one the
// capability table lists without effort has nothing to compare, one the role table names (any role's) and the model of
// an exact registration are held to the role effort, and for any other the difference is recorded (`effortDiffers`), as
// a model without a level runs a lower one.
function effortObservation({ dir, record, invocation }, observation) {
  if (!observation.valid) return { errors: [], observedEfforts: [] };
  const agentId = observation.agentId;
  const path = childTranscriptOf(dir, observation);
  let read;
  if (path === null) read = { status: 'pending' };
  else if (
    typeof path !== 'string' ||
    !path.endsWith(`/${record.sessionId}/subagents/agent-${agentId}.jsonl`)
  )
    read = { status: 'foreign' };
  else if (!existsSync(path)) read = { status: 'pending' };
  else {
    try {
      const stat = lstatSync(path);
      check(realpathSync(path) === path && stat.isFile(), 'child transcript path');
      read =
        stat.size > CHILD_TRANSCRIPT_BYTE_LIMIT
          ? { status: 'too-large' }
          : readClaudeTranscriptModels(readFileSync(path), {
              sessionId: record.sessionId,
              agentId,
              prompt: invocation.prompt,
              expectedModel: exactModelOf(record),
            });
    } catch {
      read = { status: 'foreign' };
    }
  }
  const observedEfforts = claudeTranscriptEfforts(read).efforts ?? [];
  if (read.status === 'foreign') return { errors: ['effort-transcript-foreign'], observedEfforts };
  if (read.status === 'too-large')
    return { errors: ['effort-transcript-too-large'], observedEfforts };
  if (read.status === 'pending') {
    const ended = Date.now() > Date.parse(record.input.nativeRequest.expiresAt);
    return { errors: [ended ? 'effort-unobserved' : 'effort-transcript-pending'], observedEfforts };
  }
  const errors = [];
  const effortDiffers = [];
  for (const { model, efforts, missing } of read.models) {
    if (!claudeModelSupportsEffort(model)) continue;
    if (!missing && isDeepStrictEqual(efforts, [record.expectedEffort])) continue;
    if (record.exactModel || claudeRoleTableLists(model))
      errors.push(missing ? 'effort-unobserved' : 'effort-mismatch');
    else effortDiffers.push({ model, efforts: [...efforts, ...(missing ? ['not recorded'] : [])] });
  }
  return { errors, observedEfforts, used: read.used, effortDiffers };
}
// The result JSON text of a reviewer's final message (#1268, Owner TSR-Q1): the whole text when it has no fence line,
// else the one fenced block that ends it: an opening line ``` or ```json, a closing line ```, only white space after it
// and no other fence line, so text before the block (prose) is never read. Any other shape has no JSON text (json null).
// The shape counts the fence lines (a line starting, after white space, with ``` or ~~~) and the characters, white
// space trimmed, before the first and after the last fence line.
const FENCE_LINE = /^\s*(?:`{3}|~{3})/u;
const OPENING_FENCE = /^`{3}(?:json)?\s*$/u;
const CLOSING_FENCE = /^`{3}\s*$/u;
export function claudeResultJsonText(text) {
  const lines = text.split('\n');
  const fences = lines.flatMap((line, index) => (FENCE_LINE.test(line) ? [index] : []));
  if (fences.length === 0)
    return { json: text, shape: { fenceLines: 0, textBefore: 0, textAfter: 0 } };
  const first = fences[0];
  const last = fences.at(-1);
  const shape = {
    fenceLines: fences.length,
    textBefore: lines.slice(0, first).join('\n').trim().length,
    textAfter: lines
      .slice(last + 1)
      .join('\n')
      .trim().length,
  };
  const enclosed =
    fences.length === 2 &&
    shape.textAfter === 0 &&
    OPENING_FENCE.test(lines[first]) &&
    CLOSING_FENCE.test(lines[last]);
  return { json: enclosed ? lines.slice(first + 1, last).join('\n') : null, shape };
}
export const claudeResultShapeText = ({ fenceLines, textBefore, textAfter }) =>
  `fence lines ${fenceLines}, text before ${textBefore}, text after ${textAfter}`;
// Where a text stops being JSON (KNU-CFG 14③ goal 19): null for JSON, else the JSON.parse message and the line,
// column and offset it stopped at. JSON.parse names the offset for most errors but not for an unexpected token or the
// end of the input, so the grammar is walked here to find it; the walk stops where JSON.parse names its offset.
export function claudeJsonFailure(text) {
  let message;
  try {
    JSON.parse(text);
    return null;
  } catch (error) {
    message = error.message;
  }
  const offset = jsonStopOffset(text);
  const line = text.slice(0, offset).split('\n').length;
  const column = offset - text.lastIndexOf('\n', offset - 1);
  return `${message}; at line ${line} column ${column} (offset ${offset})`;
}
const JSON_SPACE = new Set([' ', '\t', '\n', '\r']);
const DIGIT = /^[0-9]$/u;
const HEX = /^[0-9a-fA-F]$/u;
function jsonStopOffset(text) {
  let at = 0;
  const stop = new Error('stop');
  const fail = (offset = at) => {
    at = offset;
    throw stop;
  };
  const space = () => {
    while (JSON_SPACE.has(text[at])) at += 1;
  };
  const digits = () => {
    if (!DIGIT.test(text[at] ?? '')) fail();
    while (DIGIT.test(text[at] ?? '')) at += 1;
  };
  const string = () => {
    at += 1;
    for (;;) {
      const char = text[at];
      if (char === undefined || char < ' ') fail();
      if (char === '"') return void (at += 1);
      if (char !== '\\') {
        at += 1;
        continue;
      }
      const escape = text[at + 1];
      if (escape !== undefined && '"\\/bfnrt'.includes(escape)) at += 2;
      else if (escape === 'u') {
        for (let index = 2; index < 6; index += 1)
          if (!HEX.test(text[at + index] ?? '')) fail(at + index);
        at += 6;
      } else fail(at + 1);
    }
  };
  const number = () => {
    if (text[at] === '-') at += 1;
    if (text[at] === '0') at += 1;
    else digits();
    if (text[at] === '.') {
      at += 1;
      digits();
    }
    if (text[at] === 'e' || text[at] === 'E') {
      at += 1;
      if (text[at] === '+' || text[at] === '-') at += 1;
      digits();
    }
  };
  const value = () => {
    space();
    const char = text[at];
    if (char === '{') {
      at += 1;
      space();
      if (text[at] === '}') return void (at += 1);
      for (;;) {
        space();
        if (text[at] !== '"') fail();
        string();
        space();
        if (text[at] !== ':') fail();
        at += 1;
        value();
        space();
        if (text[at] === '}') return void (at += 1);
        if (text[at] !== ',') fail();
        at += 1;
      }
    }
    if (char === '[') {
      at += 1;
      space();
      if (text[at] === ']') return void (at += 1);
      for (;;) {
        value();
        space();
        if (text[at] === ']') return void (at += 1);
        if (text[at] !== ',') fail();
        at += 1;
      }
    }
    if (char === '"') return string();
    if (char === '-' || DIGIT.test(char ?? '')) return number();
    for (const word of ['true', 'false', 'null'])
      if (char === word[0]) {
        for (const letter of word) {
          if (text[at] !== letter) fail();
          at += 1;
        }
        return;
      }
    fail();
  };
  try {
    value();
    space();
    if (at < text.length) fail();
  } catch (error) {
    if (error !== stop) throw error;
  }
  return at;
}
// A foreign call names the event cwd and the task root, and both session ids when the sessions differ (KNU-CFG 14③
// goal 11): an Agent call from a subdirectory is refused here.
function associated(event, task, expectedInput = task.invocation) {
  const { record, invocation } = task;
  const sameSession = event.session_id === record.sessionId;
  check(
    sameSession && realpathSync(event.cwd) === record.root,
    `foreign session/root: cwd ${event.cwd} (task root ${record.root})${sameSession ? '' : `, session ${String(event.session_id).slice(0, 80)} (task session ${record.sessionId})`}`,
  );
  check(event.permission_mode === 'auto', 'expected auto permission mode');
  check(typeof event.tool_use_id === 'string' && event.tool_use_id.length > 0, 'missing tool id');
  check(
    isDeepStrictEqual(event.tool_input, expectedInput) ||
      (subagentModelForced() && isDeepStrictEqual(event.tool_input, withoutModel(expectedInput))),
    'native input/model mismatch',
  );
  check(
    isDeepStrictEqual(
      localIdentity(record.root, invocation.subagent_type),
      record.input.adapterIdentity,
    ),
    'adapter/role/settings drift',
  );
}
function saveCompletion(task, attempt, r, completionSource, childTranscriptPath = null) {
  const { dir, record, invocation } = task,
    root = record.root;
  const errors = responseErrors(record, r);
  if (r?.status === 'completed' && !CHILD_ID.test(r.agentId ?? ''))
    errors.push('invalid-child-identity');
  if (r?.agentType !== undefined && r.agentType !== invocation.subagent_type)
    errors.push('role-mismatch');
  if (r?.prompt !== undefined && r.prompt !== invocation.prompt) errors.push('prompt-mismatch');
  const finalFiles = inventory(root, record.input.nativeRequest.task.readScope);
  const { changedPaths, unattributable } = attributeChanges(
    delta(record.initialFiles, finalFiles),
    record.input.directAssignment.writeOwnership,
  );
  errors.push(...unattributable);
  const observation = {
    completionSource,
    valid: errors.length === 0,
    errors,
    taskId: record.taskId,
    bindingDigest: record.bindingDigest,
    inputDigest: inputHash(invocation),
    response: r,
    finalFiles,
    changedPaths,
    sessionId: record.sessionId,
    toolUseId: attempt.toolUseId,
    agentId: r?.agentId ?? null,
    resolvedModel: r?.resolvedModel ?? null,
    modelUse: modelUseOf(task, r),
    responseDigest: hash(r ?? null),
    content: r?.content ?? null,
    childTranscriptPath,
    finalSnapshot: baseline(root),
    verificationClass: 'local-hook-observation-not-authentication',
  };
  writeFileSync(join(dir, 'completion.json'), JSON.stringify(observation), {
    flag: 'wx',
    mode: 0o600,
  });
  return observation;
}

// A long session's transcript has no size this code can count on (133-197 MiB seen in 2026-12), so it is read line by
// line and only the lines a caller needs are decoded. The last line is empty when the file ends with a line break.
function* parentTranscriptLines(path, sessionId) {
  check(
    typeof path === 'string' &&
      path.endsWith(`/${sessionId}.jsonl`) &&
      realpathSync(path) === path &&
      lstatSync(path).isFile(),
    'parent transcript unavailable',
  );
  const fd = openSync(path, 'r');
  try {
    const chunk = Buffer.allocUnsafe(1024 * 1024);
    let rest = [];
    for (let size; (size = readSync(fd, chunk, 0, chunk.length, null)) > 0;) {
      const read = Buffer.from(chunk.subarray(0, size));
      let from = 0;
      for (let end; (end = read.indexOf(0x0a, from)) !== -1; from = end + 1) {
        yield Buffer.concat([...rest, read.subarray(from, end)]);
        rest = [];
      }
      rest.push(read.subarray(from));
    }
    yield Buffer.concat(rest);
  } finally {
    closeSync(fd);
  }
}
// Only rows mentioning a needle are parsed, so an unrelated malformed row neither hides nor fakes them.
function parentTranscriptRows(path, sessionId, needles) {
  const rows = [];
  for (const line of parentTranscriptLines(path, sessionId))
    if (needles.some((needle) => line.includes(needle)))
      rows.push(JSON.parse(line.toString('utf8')));
  return rows;
}

function settleStoppedTask(task) {
  const { dir, record, invocation } = task;
  if (existsSync(join(dir, 'completion.json'))) return;
  const launch = jsonFile(join(dir, 'launch.json')),
    stop = jsonFile(join(dir, 'stop.json')),
    attempt = jsonFile(join(dir, 'attempt.json'));
  check(
    stop.session_id === record.sessionId &&
      stop.agent_id === launch.response.agentId &&
      stop.agent_type === invocation.subagent_type &&
      launch.toolUseId === attempt.toolUseId &&
      attempt.inputDigest === inputHash(invocation),
    'stop association mismatch',
  );
  const path = stop.agent_transcript_path;
  check(
    typeof path === 'string' &&
      path.endsWith(`/${record.sessionId}/subagents/agent-${stop.agent_id}.jsonl`) &&
      realpathSync(path) === path,
    'unexpected transcript path',
  );
  const stat = lstatSync(path);
  check(stat.isFile(), 'transcript is not a file');
  check(stat.size <= CHILD_TRANSCRIPT_BYTE_LIMIT, childTranscriptLimitReason(stat.size));
  const parentRows = parentTranscriptRows(stop.transcript_path, record.sessionId, [stop.agent_id]);
  check(
    parentRows.some((row) =>
      isClaudeCompletedNotification(row, {
        sessionId: record.sessionId,
        agentId: stop.agent_id,
        toolUseId: attempt.toolUseId,
      }),
    ),
    'matching task completion notification required',
  );
  const bytes = readFileSync(path);
  const r = readClaudeStoppedTranscript(bytes, {
    sessionId: record.sessionId,
    agentId: stop.agent_id,
    prompt: invocation.prompt,
    expectedModel: exactModelOf(record),
    launchedModel: launch.response.resolvedModel,
  });
  const observation = saveCompletion(task, attempt, r, 'SubagentStop+task-notification+transcript');
  writeFileSync(
    join(dir, 'transcript-proof.json'),
    JSON.stringify({ path, digest: hash(bytes), responseDigest: observation.responseDigest }),
    { flag: 'wx', mode: 0o600 },
  );
}
// Report missing completion, not a fabricated success, and name why the recorded Stop did not settle.
function settleIfStopped(task) {
  if (!existsSync(join(task.dir, 'stop.json')) || existsSync(join(task.dir, 'completion.json')))
    return [];
  try {
    settleStoppedTask(task);
    return [];
  } catch (error) {
    return [`stopped-task-settlement-failed: ${error.message}`];
  }
}
const taskIds = (base) => readdirSync(base).filter((id) => uuid.test(id));
// The tasks whose marker files say they still run: launched, and neither completed nor invalid.
function runningTaskIds(base) {
  const has = (id, name) => existsSync(join(base, id, name));
  return taskIds(base).filter(
    (id) =>
      has(id, 'launch.json') && !has(id, 'completion.json') && !has(id, 'observation-error.json'),
  );
}
// Hook paths that look up this session's children skip a task they cannot trust (copied from another
// checkout, symlinked, damaged). Completion still loads each task strictly and refuses such records.
function readableTasks(root, ids) {
  const tasks = [];
  for (const id of ids) {
    try {
      tasks.push(loadTask(root, id));
    } catch {
      continue;
    }
  }
  return tasks;
}
// A record copied from another checkout (its task names another absolute root) cannot be a review
// of a subject here unless it names that subject; only then may it hide a verdict. An empty, damaged
// or symlinked record (`jsonFile` refuses symlinks), or a copy naming the subject, still refuses.
function copiedUnrelatedTask(root, id, subjectTaskId) {
  try {
    return copiedTaskSubject(root, id) !== subjectTaskId;
  } catch {
    return false;
  }
}
function copiedTaskSubject(root, id) {
  const { record } = jsonFile(join(taskDirectory(root, id), 'task.json'));
  // `isAbsolute` throws on a missing or non-string root.
  check(isAbsolute(record.root) && record.root !== root, 'no copy from another checkout');
  return record.independentReview?.subjectTaskId;
}
// The subject a task record reviews, if any, for the review index. It throws for a record a completion refuses.
function reviewedSubject(root, id) {
  try {
    return loadTask(root, id).record.independentReview?.subjectTaskId;
  } catch {
    return copiedTaskSubject(root, id);
  }
}
function launchedAgentId(task) {
  try {
    return jsonFile(join(task.dir, 'launch.json')).response?.agentId;
  } catch {
    return undefined;
  }
}
// The tasks a stopped child can be bound to: the one its transcript names, otherwise the running ones. An ended task
// already has its stop.
function stoppedTaskIds(base, event) {
  try {
    const named = transcriptTaskId(event.agent_transcript_path);
    if (named !== undefined) return [named];
  } catch {
    /* An unreadable transcript names no task. */
  }
  return runningTaskIds(base);
}
// The tasks that can hold the child a message names. A name that is not a child id (a session name with Korean letters)
// holds none; a session name in ASCII looks like a child without a transcript. Without a named task only the running
// ones are read, unless the child is known to have ended (its stop record) or its transcript cannot be read: then every
// task is read, so an ended registered child still refuses the message.
function messagedTaskIds(base, event) {
  const { transcript_path: parent, session_id: sessionId, tool_input: input } = event;
  const child = input?.to;
  if (typeof child !== 'string' || !CHILD_ID.test(child)) return [];
  let named;
  try {
    check(uuid.test(sessionId), 'child transcript path');
    named = transcriptTaskId(join(dirname(parent), sessionId, 'subagents', `agent-${child}.jsonl`));
  } catch {
    return taskIds(base);
  }
  if (named !== undefined) return [named];
  return existsSync(join(base, 'pending-stops', `${sessionId}-${child}.json`))
    ? taskIds(base)
    : runningTaskIds(base);
}
function stopped(event, root) {
  check(
    uuid.test(event.session_id) &&
      typeof event.agent_id === 'string' &&
      /^[a-zA-Z0-9_-]{1,80}$/u.test(event.agent_id) &&
      realpathSync(event.cwd) === root,
    'invalid stop identity',
  );
  const base = resolveArtifactPath(root, ['claude-native'], {});
  if (!existsSync(base)) return {};
  const pendingDir = join(base, 'pending-stops');
  ensureLocalDirectory(root, pendingDir);
  const pendingPath = join(pendingDir, `${event.session_id}-${event.agent_id}.json`);
  if (!existsSync(pendingPath))
    writeFileSync(pendingPath, JSON.stringify(event), { flag: 'wx', mode: 0o600 });
  const matches = readableTasks(root, stoppedTaskIds(base, event)).filter(
    (task) =>
      task.record.sessionId === event.session_id &&
      existsSync(join(task.dir, 'launch.json')) &&
      launchedAgentId(task) === event.agent_id,
  );
  check(matches.length <= 1, 'ambiguous child association');
  if (!matches.length) return {}; // Another role/task is not silently assigned to the newest registration.
  const task = matches[0];
  check(event.agent_type === task.invocation.subagent_type, 'foreign stop role');
  if (existsSync(join(task.dir, 'stop.json'))) {
    const prior = jsonFile(join(task.dir, 'stop.json'));
    check(
      prior.agent_id === event.agent_id &&
        prior.session_id === event.session_id &&
        prior.agent_transcript_path === event.agent_transcript_path,
      'changed stop association',
    );
    return {};
  }
  writeFileSync(
    join(task.dir, 'stop.json'),
    JSON.stringify({
      session_id: event.session_id,
      agent_id: event.agent_id,
      agent_type: event.agent_type,
      agent_transcript_path: event.agent_transcript_path,
      transcript_path: event.transcript_path,
    }),
    { flag: 'wx', mode: 0o600 },
  );
  try {
    settleStoppedTask(task);
  } catch {
    /* Transcript can flush after hook; complete retries the exact recorded stop only. */
  }
  return {};
}
const deny = (reason) => ({
  hookSpecificOutput: {
    hookEventName: 'PreToolUse',
    permissionDecision: 'deny',
    permissionDecisionReason: `KNU native task: ${reason}`,
  },
});
// A file that may not exist yet resolves through its nearest existing ancestor. Null means the
// target is outside the repository or is the repository itself.
function repositoryPath(root, absolute) {
  const rest = [];
  let existing = absolute;
  while (!existsSync(existing)) {
    const parent = dirname(existing);
    if (parent === existing) return null;
    rest.unshift(basename(existing));
    existing = parent;
  }
  const path = relative(root, join(realpathSync(existing), ...rest));
  return !path || path === '..' || path.startsWith('../') || isAbsolute(path) ? null : path;
}
// Read boundary guard (`--hook --review-read`, the frontmatter PreToolUse hook for Grep and Glob of the four read roles:
// knu_reviewer since OSS-REVIEW P6 PR ④, knu_researcher, knu_explorer and knu_explorer_xhigh since KNU-FRICTION
// D-KRF-1). A search without a path, of the repository root or a directory above it, or outside the task's read paths
// (its read scope and a native subject packet's allowedReadPaths) is denied with the reason, and the denied call's tool
// use id is appended to review-read-denials.jsonl in the task directory: the call does not run, so settlement, which
// reads that record for every role, leaves it out of the dependency judgment when the transcript result of that call is
// this denial (KNU-CFG 14③ goal 18: the line is written before the answer). The task is the one of the same role
// whose marker ends the child's first transcript row; without it (no transcript, no marker, another session or role)
// only a search without a path, of the root or above is denied and nothing is recorded. The reviewer's reason names
// the packet's allowedReadPaths and the other roles' names the task readScope; with their task found it ends with the
// paths of that read scope, the first READ_SCOPE_SHOWN and a count of the rest, since nothing else shows a child its
// readScope (KNU-FRICTION Owner 2.1). The main thread, other roles and other tools pass. It never allows.
// A Glob whose path passes is also judged by its `pattern` (registry S189): each brace branch of the pattern, read
// after its escapes, that is absolute or has a `..` segment reaches the directory it names from the path. One reaching
// the repository root or above is denied as `pattern-whole-repository` (with or without the task), and with the task one
// outside the read paths as `pattern-outside-read-paths`. A pattern past GLOB_BRANCH_LIMIT braces or branches or past
// GLOB_SCAN_LIMIT is not checked branch by branch, so it is denied as the first without the task and as the second with
// it. The record also keeps the pattern.
// Grep's `pattern` (a regular expression) and `glob` (a file name filter) are not paths.
const READ_BOUNDARY_ROLES = new Set([
  'knu_reviewer',
  'knu_researcher',
  'knu_explorer',
  'knu_explorer_xhigh',
]);
const READ_SCOPE_SHOWN = 8;
const readScopeShown = (paths) =>
  ` (task readScope: ${paths.slice(0, READ_SCOPE_SHOWN).join(', ')}${
    paths.length > READ_SCOPE_SHOWN ? ` and ${paths.length - READ_SCOPE_SHOWN} more` : ''
  })`;
const denyRead = (role, reason) => ({
  hookSpecificOutput: {
    hookEventName: 'PreToolUse',
    permissionDecision: 'deny',
    permissionDecisionReason: `${role === 'knu_reviewer' ? READ_DENIAL_LABELS[0] : READ_DENIAL_LABELS[1]}${reason}`,
  },
});
// A brace branch leaves its path only through an absolute start or a `..` segment, read after its escapes (`\.` is a
// dot); a `..` or `/` can form across a brace edge (`.{.,x}`, `{x,}/`), so the branches are judged, not the pattern.
const GLOB_ESCAPE = /\\(.)/gsu;
const leavesPath = (branch) => branch.startsWith('/') || /(?:^|\/)\.\.(?:\/|$)/u.test(branch);
const GLOB_MAGIC = /[*?[\]{}()!+@]/u;
const GLOB_BRANCH_LIMIT = 256;
// The characters one pattern's expansion may scan over all its steps: the brace limit keeps the recursion shallow and
// this one bounds the rescans of a long pattern.
const GLOB_SCAN_LIMIT = 1 << 22;
const GLOB_PATTERN_SHOWN = 200;
const shownPattern = (pattern) =>
  pattern.length > GLOB_PATTERN_SHOWN ? `${pattern.slice(0, GLOB_PATTERN_SHOWN)}…` : pattern;
// The brace branches of a pattern (`a{b,c{d,e}}f` is abf, acdf and acef), or null past GLOB_BRANCH_LIMIT braces or
// branches or past GLOB_SCAN_LIMIT.
function globBranches(pattern) {
  let braces = 0;
  for (const char of pattern) if (char === '{' && (braces += 1) > GLOB_BRANCH_LIMIT) return null;
  return expandBraces(pattern, 0, { left: GLOB_SCAN_LIMIT });
}
// One expansion step: a brace without a top-level comma and an unclosed one stay literal, and the braces inside them
// are read from `from` on.
function expandBraces(pattern, from, budget) {
  budget.left -= pattern.length - from;
  if (budget.left < 0) return null;
  let open = -1;
  let depth = 0;
  const commas = [];
  for (let index = from; index < pattern.length; index += 1) {
    const char = pattern[index];
    if (char === '\\') index += 1;
    else if (char === '{') {
      if (depth === 0) {
        open = index;
        commas.length = 0;
      }
      depth += 1;
    } else if (char === ',' && depth === 1) commas.push(index);
    else if (char === '}' && depth > 0 && (depth -= 1) === 0) {
      if (commas.length === 0) return expandBraces(pattern, open + 1, budget);
      const edges = [open, ...commas, index];
      const branches = [];
      for (let part = 0; part < edges.length - 1; part += 1)
        for (const rest of expandBraces(
          pattern.slice(0, open) +
            pattern.slice(edges[part] + 1, edges[part + 1]) +
            pattern.slice(index + 1),
          0,
          budget,
        ) ?? [null]) {
          if (rest === null || branches.length === GLOB_BRANCH_LIMIT) return null;
          branches.push(rest);
        }
      return branches;
    }
  }
  return depth > 0 ? expandBraces(pattern, open + 1, budget) : [pattern];
}
// The highest directory a branch can reach from `base`: its leading literal segments, where `..` steps back over a
// literal or a one-segment wildcard and `**` is taken to match no directory.
function globReach(base, branch) {
  const segments = [];
  let up = 0;
  for (const segment of branch.split('/')) {
    if (segment === '' || segment === '.' || segment === '**') continue;
    if (segment !== '..') segments.push(GLOB_MAGIC.test(segment) ? null : segment);
    else if (segments.length) segments.pop();
    else up += 1;
  }
  const wild = segments.indexOf(null);
  return resolve(
    isAbsolute(branch) ? '/' : base,
    ...Array(up).fill('..'),
    ...segments.slice(0, wild === -1 ? segments.length : wild),
  );
}
const FIRST_ROW_LIMIT = 4 * 1024 * 1024;
function transcriptHead(path) {
  const fd = openSync(path, 'r');
  try {
    const buffer = Buffer.alloc(FIRST_ROW_LIMIT);
    const read = readSync(fd, buffer, 0, FIRST_ROW_LIMIT, 0);
    return buffer.subarray(0, read).toString('utf8');
  } finally {
    closeSync(fd);
  }
}
function rowPrompt(row) {
  const content = row?.message?.content;
  return typeof content === 'string'
    ? content
    : Array.isArray(content)
      ? content.map((part) => (part?.type === 'text' ? part.text : '')).join('')
      : '';
}
// A child's prompt is the first `user` row of its transcript, which other rows may precede. A transcript that cannot be
// read as far as that row throws.
function childPrompt(head) {
  for (const line of head.split('\n')) {
    const row = JSON.parse(line);
    if (row?.type === 'user') return rowPrompt(row);
  }
  throw new Error('child transcript without a user row');
}
// The task a child's own transcript names: a registered prompt ends with the task marker. Undefined without a transcript
// or without a marker.
function transcriptTaskId(path) {
  let head;
  try {
    head = transcriptHead(path);
  } catch (error) {
    if (error.code === 'ENOENT') return undefined;
    throw error;
  }
  return marker.exec(childPrompt(head))?.[1];
}
function reviewReadTask(root, event) {
  try {
    const { transcript_path: parent, session_id: sessionId, agent_id: agentId } = event;
    check(
      typeof parent === 'string' && uuid.test(sessionId ?? '') && CHILD_ID.test(agentId ?? ''),
      'review read ids',
    );
    const head = transcriptHead(
      join(dirname(parent), sessionId, 'subagents', `agent-${agentId}.jsonl`),
    );
    const [, taskId, digest] = marker.exec(childPrompt(head)) ?? [];
    check(taskId !== undefined, 'review read marker');
    const task = loadTask(root, taskId);
    const role = task.record.input.nativeRequest.task.role;
    check(
      task.record.sessionId === sessionId &&
        READ_BOUNDARY_ROLES.has(role) &&
        role === event.agent_type &&
        marker.exec(task.invocation.prompt)?.[2] === digest &&
        jsonFile(join(task.dir, 'attempt.json')).sessionId === sessionId,
      'review read task',
    );
    return task;
  } catch {
    return null;
  }
}
export function guardClaudeReviewRead(event, { root = process.cwd() } = {}) {
  if (event?.hook_event_name !== 'PreToolUse' || !['Grep', 'Glob'].includes(event.tool_name))
    return {};
  if (!READ_BOUNDARY_ROLES.has(event.agent_type)) return {};
  root = realpathSync(root);
  const tool = event.tool_name;
  const reviewer = event.agent_type === 'knu_reviewer';
  const inside = reviewer ? 'packet.boundaries.allowedReadPaths' : 'the task readScope';
  const given = event.tool_input?.path;
  const repository =
    typeof given === 'string' && given
      ? dependencyPath(root, resolve(typeof event.cwd === 'string' ? event.cwd : root, given))
      : undefined;
  const task = reviewReadTask(root, event);
  const pattern = tool === 'Glob' ? event.tool_input?.pattern : undefined;
  let reason;
  let code;
  if (repository === undefined) {
    code = 'without-path';
    reason = `a ${tool} without a path searches the whole repository; give a path inside ${inside}`;
  } else if (repository === '') {
    code = 'whole-repository';
    reason = `${tool} path ${given} is the repository root or a directory above it; give a path inside ${inside}`;
  } else if (task && (repository === null || !covered(repository, givenReadScope(task.record)))) {
    code = 'outside-read-paths';
    reason = `${tool} path ${given} is outside ${inside}; give a path inside ${reviewer ? 'them' : 'it'}`;
  } else if (typeof pattern === 'string') {
    const base = resolve(typeof event.cwd === 'string' ? event.cwd : root, given);
    const branches = globBranches(pattern);
    if (branches === null) {
      code = task ? 'pattern-outside-read-paths' : 'pattern-whole-repository';
      reason = `Glob pattern ${shownPattern(pattern)} is past the brace check limit (${GLOB_BRANCH_LIMIT} braces or branches, ${GLOB_SCAN_LIMIT} scanned characters); give a narrower pattern inside ${inside}`;
    }
    for (const branch of (branches ?? [])
      .map((expanded) => expanded.replace(GLOB_ESCAPE, '$1'))
      .filter(leavesPath)) {
      const reach = globReach(base, branch);
      const target = dependencyPath(root, reach);
      if (target === '') {
        code = 'pattern-whole-repository';
        reason = `Glob pattern ${shownPattern(pattern)} with path ${given} reaches the repository root or a directory above it; give a pattern that stays inside the path`;
      } else if (task && (target === null || !covered(target, givenReadScope(task.record)))) {
        code = 'pattern-outside-read-paths';
        reason = `Glob pattern ${shownPattern(pattern)} with path ${given} reaches ${target ?? reach}, outside ${inside}; give a pattern that stays inside ${reviewer ? 'them' : 'it'}`;
      } else continue;
      break;
    }
    if (code === undefined) return {};
  } else return {};
  if (task)
    appendFileSync(
      join(task.dir, REVIEW_READ_DENIALS),
      `${JSON.stringify({
        toolUseId: typeof event.tool_use_id === 'string' ? event.tool_use_id : null,
        tool,
        path: typeof given === 'string' ? given : null,
        ...(code.startsWith('pattern-') ? { pattern } : {}),
        reason: code,
        at: new Date().toISOString(),
      })}\n`,
      { mode: 0o600 },
    );
  return denyRead(
    event.agent_type,
    task && !reviewer ? `${reason}${readScopeShown(givenReadScope(task.record))}` : reason,
  );
}
// Edit, Write and NotebookEdit guard. It denies a subagent writing native evidence (no child writes the repository,
// D-OSS-35) and asks (`ask`, the permission prompt) before a main-thread write the Parent would have to answer for
// at settlement: a path an open review packet of this checkout binds (review-packet-open.mjs `open` and
// `open-unreadable-inputs`, without `confirmPending`: that settlement has read the source already, and the Parent may
// fix its findings before the second step), or a path a launched (`launch.json`), uncompleted and unreleased native
// task of this checkout compares at settlement as `unattributable-change` (outside its write ownership, and tracked,
// not ignored or a file its read scope names). Every other write is left alone. It never allows. Bash and other tools
// do not reach it, and a missing or failed hook lets the write through, so the collector still refuses unattributable
// changes at settlement.
// What a hook past its time limit does is the host's to decide: an ordinary tool call goes on to the permission checks,
// a call from code (Code Mode) is refused. This entry alone sets `onFailure: "continue"` (.claude/settings.json), so a
// save goes on in both, and then the deny and the ask are both missing. The Agent and message hooks do not set it: a
// call that went on without them would leave no attempt record or resume an ended child. To stay within the limit the
// ask reads the records of open packets (found by the review index, review-packet-open.mjs) and of running tasks (found
// by their marker files) only, however many have ended (umbrella D-OSS-42). The deny reads no record.
export function guardClaudeNativeFileWrite(event, { root = process.cwd() } = {}) {
  const input = event?.tool_input ?? {};
  const target = event?.tool_name === 'NotebookEdit' ? input.notebook_path : input.file_path;
  if (typeof target !== 'string' || !target) return {};
  root = realpathSync(root);
  const base = typeof event.cwd === 'string' && isAbsolute(event.cwd) ? event.cwd : root;
  const path = repositoryPath(root, resolve(base, target));
  if (path === null) return {};
  if (event.agent_id)
    return isClaudeNativeEvidencePath(root, path)
      ? deny('native evidence is written by the hook and helper only')
      : {};
  const binding = writeBinding(root, path);
  return binding === null
    ? {}
    : {
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: 'ask',
          permissionDecisionReason: `KNU file guard: ${binding}`,
        },
      };
}
// What binds a main-thread write target, or null: an open review packet first, then a running task.
function writeBinding(root, path) {
  const packet = openPacketBinding({ root, path });
  if (packet)
    return `${path} is bound by open review packet ${packet.reviewId} (reviewer task ${packet.taskId}${packet.readable ? '' : ', inputs manifest unreadable'}); next: settle that review result and then write, or discard that result and write`;
  const base = resolveArtifactPath(root, ['claude-native'], {});
  if (!existsSync(base)) return null;
  let inventoried;
  for (const { record } of readableTasks(root, runningTaskIds(base))) {
    // readableTasks keeps only this checkout's tasks (loadTask refuses another root).
    if (covered(path, record.input.directAssignment.writeOwnership)) continue;
    inventoried ??= !ignoredUntracked(root, path);
    if (inventoried || (record.input.nativeRequest.task.readScope ?? []).includes(path))
      return `${path} is compared at settlement by launched native task ${record.taskId} (unattributable-change until it completes); next: settle that result and then write, or discard that result and write (a child that has ended without completing: node scripts/htyc.mjs claude:native release --task ${record.taskId} --ended)`;
  }
  return null;
}
// A path git ignores and does not track is outside the settlement inventory (ls-files --cached --others
// --exclude-standard). check-ignore reports a tracked path as not ignored.
function ignoredUntracked(root, path) {
  const run = spawnSync('git', ['-c', 'core.fsmonitor=false', 'check-ignore', '-q', '--', path], {
    cwd: root,
    timeout: CLAUDE_HOOK_GIT_TIMEOUT_MS,
  });
  if (run.status === 0) return true;
  if (run.status === 1) return false;
  throw new Error(`git check-ignore exit ${run.status ?? run.signal}`);
}
// The auto classifier denied an Agent call (PermissionDenied) after PreToolUse recorded its attempt, so the child
// never ran. The task whose latest attempt is that tool_use_id in this session gets a denial record, and PreToolUse
// takes the same input once more. The hook returns no `retry`: Claude Code ignores it for a no-verdict denial, and a
// verdict is the classifier's to give again. Its exit and stderr are ignored, so a failure leaves no record and the
// parent transcript decides a retry (refusedAttempt).
function recordDeniedAttempt(event, root) {
  if (event.tool_name !== 'Agent' || typeof event.tool_use_id !== 'string') return {};
  const prompt = typeof event.tool_input?.prompt === 'string' ? event.tool_input.prompt : '';
  const match = marker.exec(prompt) ?? shortMarker.exec(prompt);
  if (!match) return {};
  const { dir } = loadTask(root, match[1]);
  const path = join(dir, 'attempt.json');
  if (!existsSync(path)) return {};
  const attempt = jsonFile(path);
  if (attempt.sessionId !== event.session_id || attempt.toolUseId !== event.tool_use_id) return {};
  appendFileSync(
    join(dir, ATTEMPT_DENIALS),
    `${JSON.stringify({
      toolUseId: attempt.toolUseId,
      reason: typeof event.reason === 'string' ? event.reason.slice(0, 500) : null,
      at: new Date().toISOString(),
    })}\n`,
    { mode: 0o600 },
  );
  return {};
}
// An attempt record that cannot be read still says the task was attempted.
function attemptRecord(path) {
  try {
    return jsonFile(path) ?? {};
  } catch {
    return {};
  }
}
// A call of an attempted task is taken in two cases. `associated` has already held it to the task's session and input.
// The latest attempt has a denial record and the call sends the same input as that attempt (full or short).
function deniedAttempt(dir, attempt, event) {
  try {
    return (
      attempt.callDigest === inputHash(event.tool_input) &&
      readFileSync(join(dir, ATTEMPT_DENIALS), 'utf8')
        .split('\n')
        .some((line) => {
          try {
            return JSON.parse(line).toolUseId === attempt.toolUseId;
          } catch {
            return false;
          }
        })
    );
  } catch {
    return false;
  }
}
// Or no record was left (another hook or a rule refused the call) and the parent transcript shows that no child of the
// attempt began: its result is an error, and none of the session's children carries its tool_use_id. A child file names
// that id only in its meta file, so the proof needs every child's: each child transcript has a meta file, and so has each
// child a successful Agent result names. Those children began by the call their result answers; only the meta files no
// result names are read, so the cost does not grow with the children that ended. A line that cannot be read may hide a
// result, and nothing here is certain without it.
function refusedAttempt(dir, attempt, record, event) {
  if (['launch.json', 'completion.json', 'stop.json'].some((name) => existsSync(join(dir, name))))
    return false;
  try {
    const calls = new Set();
    const results = new Map();
    for (const line of parentTranscriptLines(event.transcript_path, record.sessionId)) {
      if (!line.length) continue;
      const row = JSON.parse(line.toString('utf8'));
      if (!Array.isArray(row?.message?.content)) continue;
      for (const part of row.message.content)
        if (row.type === 'assistant' && part?.type === 'tool_use' && part.name === 'Agent')
          calls.add(part.id);
        else if (row.type === 'user' && part?.type === 'tool_result')
          results.set(part.tool_use_id, [
            ...(results.get(part.tool_use_id) ?? []),
            part.is_error === true ? null : { child: startedChild(row, part) },
          ]);
    }
    const own = results.get(attempt.toolUseId) ?? [];
    if (!own.length || own.some((result) => result !== null)) return false;
    const directory = join(dirname(event.transcript_path), record.sessionId, 'subagents');
    const names = new Set(existsSync(directory) ? readdirSync(directory) : []);
    const named = new Set();
    for (const id of calls)
      for (const result of results.get(id) ?? []) {
        if (result !== null) named.add(`agent-${result.child}.meta.json`);
      }
    for (const name of names)
      if (/^agent-.*\.jsonl$/u.test(name)) check(names.has(metaName(name)), 'child meta file');
    for (const name of named) check(names.has(name), 'child of an Agent result');
    for (const name of names) {
      if (!/^agent-.*\.meta\.json$/u.test(name) || named.has(name)) continue;
      const { toolUseId } = jsonFile(join(directory, name));
      check(typeof toolUseId === 'string' && toolUseId, 'child toolUseId');
      if (toolUseId === attempt.toolUseId) return false;
    }
    return true;
  } catch {
    return false;
  }
}
const metaName = (transcript) => transcript.replace(/\.jsonl$/u, '.meta.json');
// The child a successful Agent result names: in the row's own field, or in the result text when a REPL script made the
// call.
function startedChild(row, part) {
  if (typeof row.toolUseResult?.agentId === 'string') return row.toolUseResult.agentId;
  const text = Array.isArray(part.content)
    ? part.content.map((item) => (item?.type === 'text' ? item.text : '')).join('\n')
    : String(part.content);
  return /\bagentId: ([a-zA-Z0-9_-]+)/u.exec(text)?.[1];
}
// Two retries may read one refused attempt before either writes. The one that creates the claim of its tool_use_id
// replaces the attempt, by a rename so that the task always has one; the other is refused (registry S216 F-1). A claim
// whose replacement was cut short leaves the task attempted.
function replaceAttempt(dir, refused, attempt) {
  const path = join(dir, 'attempt.json');
  const claim = createHash('sha256').update(refused.toolUseId).digest('hex');
  try {
    writeFileSync(
      join(dir, `attempt-retry-${claim}.json`),
      JSON.stringify({ refused: refused.toolUseId, toolUseId: attempt.toolUseId }),
      { flag: 'wx', mode: 0o600 },
    );
  } catch (error) {
    if (error.code === 'EEXIST') throw new Error('task already attempted');
    throw error;
  }
  const next = `${path}.${process.pid}.tmp`;
  writeFileSync(next, JSON.stringify(attempt), { mode: 0o600 });
  renameSync(next, path);
}
export function handleClaudeNativeSessionEvent(event, options) {
  return withClaudeHookDeadline(Date.now() + CLAUDE_HOOK_PREFLIGHT_DEADLINE_MS, () =>
    handleSessionEvent(event, options),
  );
}
function handleSessionEvent(event, { root = process.cwd() } = {}) {
  root = realpathSync(root);
  if (event?.hook_event_name === 'SubagentStop') return stopped(event, root);
  if (event?.hook_event_name === 'PermissionDenied') return recordDeniedAttempt(event, root);
  if (event?.hook_event_name === 'PreToolUse' && event.tool_name === 'SendMessage') {
    const base = resolveArtifactPath(root, ['claude-native'], {});
    if (existsSync(base))
      for (const task of readableTasks(root, messagedTaskIds(base, event))) {
        if (task.record.sessionId !== event.session_id) continue;
        // A background launch and a foreground completion both bind the child; neither may resume.
        const bound = ['launch.json', 'completion.json']
          .filter((file) => existsSync(join(task.dir, file)))
          .map((file) => {
            try {
              return jsonFile(join(task.dir, file)).response?.agentId;
            } catch {
              return undefined;
            }
          });
        if (bound.includes(event.tool_input?.to))
          return deny('bound child resume requires a new registered Agent task');
      }
    return {};
  }

  if (event?.hook_event_name === 'SessionStart') {
    check(uuid.test(event.session_id) && realpathSync(event.cwd) === root, 'invalid session');
    return {
      hookSpecificOutput: {
        hookEventName: 'SessionStart',
        additionalContext: `KNU native session_id=${event.session_id}. Start with claude --permission-mode auto. For repository knu_* delegation use /knu-delegate, /knu-review and /knu-settle, and read docs/development/agent-workflows/adapters/claude-code.md; the skills register a bounded task with node scripts/htyc.mjs claude:native prepare --spec <JSON file>, then call Agent with the full invocation it returns, every field and no other (subagent_type, description, prompt, and model when it has one). Registration is not permission approval. Third-party plugins: see docs/development/agent-workflows/adapters/README.md#third-party-plugin-호환; do not substitute them for a required KNU role. Missing/error hook is not fail-closed; verify completion receipts and semantic QA.`,
      },
    };
  }
  if (
    !['PreToolUse', 'PostToolUse', 'PostToolUseFailure'].includes(event?.hook_event_name) ||
    event.tool_name !== 'Agent'
  )
    return {};
  const prompt = typeof event.tool_input?.prompt === 'string' ? event.tool_input.prompt : '';
  // Only PreToolUse accepts the short input; afterwards Claude reports the injected invocation.
  const short = event.hook_event_name === 'PreToolUse' && shortMarker.exec(prompt);
  const match = marker.exec(prompt) ?? short;
  const managed =
    event.tool_input?.subagent_type?.startsWith('knu_') ||
    event.tool_input?.prompt?.includes('KNU_NATIVE_TASK:');
  if (!managed) return {}; // Unrelated roles retain their own contract.
  let currentTask;
  let terminalObserved = false;
  try {
    check(match, 'registered task required');
    const task = loadTask(root, match[1]),
      { dir, record } = task;
    // The injected prompt comes from task.json, so it must still be the one the record digest binds;
    // a full-input caller would notice an edited body, a short-input caller cannot.
    if (short) {
      // The whole stored invocation is injected, so it may not carry keys the Lead never saw.
      exact(task.invocation, Object.keys(agentInputOf(task.invocation)), 'task digest mismatch');
      check(
        task.invocation.prompt === registeredPrompt(record, hash(record)) &&
          task.invocation.subagent_type === record.input.nativeRequest.task.role,
        'task digest mismatch',
      );
    }
    // A short input goes through the same checks; only the expected tool input differs.
    associated(event, task, short ? agentInputOf(task.invocation) : task.invocation);
    currentTask = task;
    if (event.hook_event_name === 'PreToolUse') {
      // Only an exact registration cannot use another model's result, so a forced other model is refused before the call.
      const exact = exactModelOf(record);
      const forcedModel = subagentModelForced()
        ? process.env.CLAUDE_CODE_SUBAGENT_MODEL
        : undefined;
      check(
        exact === undefined ||
          !forcedModel ||
          [exact, claudeModelFamily(exact)].includes(forcedModel),
        'conflicting ambient forced model',
      );
      const workflow = prepareClaudeWorkflow(record.input);
      check(
        workflow.gaps.length === 0 &&
          workflow.native.binding?.bindingDigest === record.bindingDigest,
        'stale workflow',
      );
      const b = workflow.native.binding;
      check(
        Date.now() >= Date.parse(b.issuedAt) && Date.now() <= Date.parse(b.expiresAt),
        'expired binding',
      );
      check(
        isDeepStrictEqual(inventory(root, b.readScope), record.initialFiles),
        'input file drift',
      );
      const attempted = join(dir, 'attempt.json');
      const refused = existsSync(attempted) ? attemptRecord(attempted) : null;
      check(
        refused === null ||
          deniedAttempt(dir, refused, event) ||
          refusedAttempt(dir, refused, record, event),
        'task already attempted',
      );
      check(!existsSync(join(dir, 'observation-error.json')), 'task released before dispatch');
      const bound = record.input.nativeRequest.task.recovery;
      if (bound !== undefined) {
        let pointer = null;
        try {
          pointer = jsonFile(join(taskDirectory(root, bound.of), 'recovery.json')).taskId;
        } catch {
          pointer = null;
        }
        check(pointer === record.taskId, 'recovery binding mismatch');
      }
      const attempt = {
        sessionId: event.session_id,
        toolUseId: event.tool_use_id,
        // PostToolUse reports the invocation, whether it was sent in full or injected.
        inputDigest: inputHash(task.invocation),
        // The input as sent (full or short): a retry after a denial record must send the same.
        callDigest: inputHash(event.tool_input),
        // Lets review closure check this session's transcript for calls the hooks missed.
        transcriptPath: typeof event.transcript_path === 'string' ? event.transcript_path : null,
      };
      // Only a refused attempt is replaced.
      if (refused) replaceAttempt(dir, refused, attempt);
      else writeFileSync(attempted, JSON.stringify(attempt), { flag: 'wx', mode: 0o600 });
      // No allow: auto classifier/other permissions still decide.
      return short
        ? {
            hookSpecificOutput: {
              hookEventName: 'PreToolUse',
              updatedInput: subagentModelForced() ? withoutModel(task.invocation) : task.invocation,
            },
          }
        : {};
    }
    const attempt = jsonFile(join(dir, 'attempt.json'));
    check(
      attempt.sessionId === event.session_id &&
        attempt.toolUseId === event.tool_use_id &&
        // `associated` has held this event's input to the invocation.
        attempt.inputDigest === inputHash(task.invocation),
      'missing/foreign pretool observation',
    );
    const r =
      event.hook_event_name === 'PostToolUseFailure' ? { status: 'failed' } : event.tool_response;
    terminalObserved = event.hook_event_name === 'PostToolUseFailure' || r?.status === 'completed';
    if (r?.status === 'async_launched') {
      check(
        typeof r.agentId === 'string' && CHILD_ID.test(r.agentId),
        'missing async child identity',
      );
      const exact = exactModelOf(record);
      check(
        exact === undefined ? isClaudeModelName(r.resolvedModel) : r.resolvedModel === exact,
        `async launch model mismatch: expected ${exact ?? 'a model name'}, observed ${r.resolvedModel}`,
      );
      check(r.prompt === task.invocation.prompt, 'async launch prompt mismatch');
      const modelUse = modelUseOf(task, r);
      writeFileSync(
        join(dir, 'launch.json'),
        JSON.stringify({
          response: r,
          sessionId: record.sessionId,
          toolUseId: attempt.toolUseId,
          modelUse,
        }),
        { flag: 'wx', mode: 0o600 },
      );
      const pending = resolveArtifactPath(
        root,
        ['claude-native', 'pending-stops', `${record.sessionId}-${r.agentId}.json`],
        {},
      );
      if (existsSync(pending)) stopped(jsonFile(pending), root);
      // Native auto dispatch is asynchronous; this is not completion.
      return {
        hookSpecificOutput: {
          hookEventName: event.hook_event_name,
          additionalContext: `KNU task ${record.taskId} launched: ${modelUseText(modelUse)}. This is not completion.`,
        },
      };
    }
    // A foreground child's transcript sits beside the parent's; only its location is recorded here,
    // since the host may still be writing it. Observation reads it at settle/complete.
    const childTranscript =
      r?.status === 'completed' &&
      CHILD_ID.test(r.agentId ?? '') &&
      typeof event.transcript_path === 'string' &&
      isAbsolute(event.transcript_path)
        ? join(
            dirname(event.transcript_path),
            record.sessionId,
            'subagents',
            `agent-${r.agentId}.jsonl`,
          )
        : null;
    const observation = saveCompletion(task, attempt, r, event.hook_event_name, childTranscript);
    const errors = observation.errors;
    return {
      hookSpecificOutput: {
        hookEventName: event.hook_event_name,
        additionalContext: `KNU task ${record.taskId}: ${observation.valid ? 'child completed; effort, semantic acceptance and QA are judged at settle' : 'NOT COMPLETE: ' + errors.join(',')}. ${observation.modelUse ? modelUseText(observation.modelUse) + '. ' : ''}Evidence ${dir}/completion.json. Complete with node scripts/htyc.mjs claude:native complete --task ${record.taskId} --input <result JSON>.`,
      },
    };
  } catch (error) {
    if (currentTask && terminalObserved) markInvalid(currentTask.dir, error.message);
    if (event.hook_event_name === 'PreToolUse') return deny(error.message);
    return {
      hookSpecificOutput: {
        hookEventName: event.hook_event_name,
        additionalContext: `KNU native result NOT VERIFIED: ${error.message}. Do not claim completion.`,
      },
    };
  }
}

// Hooks record one Agent call per reviewer task; a failed hook records none. The linked reviewer's
// settled parent transcript still shows every Agent call of that session and whether it returned
// only an error (a deny by any hook, rule or auto classifier). Any other call carrying a reviewer's
// marker is a review the hooks did not observe. An unreadable transcript blocks instead of passing.
function reviewAgentCalls(path, sessionId, ids) {
  const calls = parentTranscriptRows(
    path,
    sessionId,
    ids.map((id) => `KNU_NATIVE_TASK:${id}:`),
  ).flatMap((row) =>
    row?.type === 'assistant' && Array.isArray(row.message?.content)
      ? row.message.content
          .filter((c) => c?.type === 'tool_use' && c.name === 'Agent')
          .flatMap((c) =>
            ids
              .filter((id) => String(c.input?.prompt ?? '').includes(`KNU_NATIVE_TASK:${id}:`))
              .map((id) => ({ id, toolUseId: String(c.id) })),
          )
      : [],
  );
  if (!calls.length) return [];
  const results = parentTranscriptRows(
    path,
    sessionId,
    calls.map((call) => call.toolUseId),
  ).flatMap((row) =>
    row?.type === 'user' && Array.isArray(row.message?.content)
      ? row.message.content.filter((c) => c?.type === 'tool_result')
      : [],
  );
  // A call without a result is still in flight and counts as dispatched.
  return calls.map((call) => ({
    ...call,
    errored: results.some((r) => r.tool_use_id === call.toolUseId && r.is_error === true),
  }));
}
function reviewDispatchErrors(root, reviewerTaskId, recorded, unsettled) {
  const pending = (ids) =>
    ids.map((id) => `subject has an unsettled or released review attempt: ${id}`);
  let calls = [];
  try {
    const { dir, record } = loadTask(root, reviewerTaskId);
    const attempt = jsonFile(join(dir, 'attempt.json'));
    recorded = new Map(recorded).set(reviewerTaskId, {
      toolUseId: attempt.toolUseId,
      transcriptPath: existsSync(join(dir, 'stop.json'))
        ? jsonFile(join(dir, 'stop.json')).transcript_path
        : (attempt.transcriptPath ?? null),
      sessionId: record.sessionId,
    });
    // Every session transcript a reviewer attempt came from, including other sessions.
    const sources = new Map();
    for (const { transcriptPath, sessionId } of recorded.values())
      if (transcriptPath) sources.set(transcriptPath, sessionId);
    if (!sources.has(recorded.get(reviewerTaskId).transcriptPath)) return pending(unsettled); // Legacy attempt without a transcript: nothing to compare.
    for (const [path, sessionId] of sources)
      calls.push(...reviewAgentCalls(path, sessionId, [...recorded.keys()]));
  } catch (error) {
    return [`review dispatch check unavailable: ${error.message}`, ...pending(unsettled)];
  }
  const errors = [];
  for (const [id, { toolUseId }] of recorded)
    if (calls.some((c) => c.id === id && c.toolUseId !== toolUseId && !c.errored))
      errors.push(`subject has a review dispatch not observed by hooks: ${id}`);
  // A call refused after PreToolUse returns only an error and fires no Post event.
  errors.push(
    ...pending(
      unsettled.filter(
        (id) =>
          !calls.some(
            (c) => c.id === id && c.toolUseId === recorded.get(id).toolUseId && c.errored,
          ),
      ),
    ),
  );
  return errors;
}

// First-round review group (qa.md E5, I3). Each member prompt carries this line second; the
// registry binds the prompt, so membership cannot change after registration.
const REVIEW_GROUP_LINE = /^KNU review group ([a-f0-9]{8}) ([1-9]\d*)\/([1-9]\d*) (e2|e3)$/u;
const BLOCKING_SEVERITIES = ['critical', 'high', 'medium'];
function reviewGroupOf(invocation) {
  const match = REVIEW_GROUP_LINE.exec(String(invocation?.prompt ?? '').split('\n')[1] ?? '');
  return match
    ? { id: match[1], index: Number(match[2]), size: Number(match[3]), composition: match[4] }
    : null;
}
// A file the adjudication names: inside the root, a regular file and not native task evidence.
function adjudicationFile(root, path) {
  const rel = typeof path === 'string' ? relative(root, resolve(root, path)) : '';
  check(
    rel && !rel.startsWith('..') && !isAbsolute(rel) && !isClaudeNativeEvidencePath(root, rel),
    `${path} must be a repository file outside native task evidence`,
  );
  check(
    existsSync(join(root, rel)) && lstatSync(join(root, rel)).isFile(),
    `${path} is not a file`,
  );
  return join(root, rel);
}
const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
// An id counts only as a whole token: m2-F1 does not name m2-F10.
const namesId = (text, id) =>
  new RegExp(`(?:^|[^A-Za-z0-9-])${escapeRegExp(id)}(?![A-Za-z0-9-])`, 'u').test(text);
// A rejection is bound when its reason cites, in backticks, a reproduction log under a review evidence root
// (.artifacts/ or a plan unit's work directory) whose first line is this builder's snapshot header. A
// native record or a packet runner output (the evidence the review already saw) is not a reproduction,
// under another spelling of its path or as a byte-identical copy either (any spelling of the same file
// has the same bytes); an edited copy is the Parent's responsibility.
function runnerOutputDigests(root, paths) {
  const digests = new Set();
  for (const path of paths)
    try {
      digests.add(hash(readFileSync(join(root, path))));
    } catch {
      /* A runner output that cannot be read has no bytes to compare. */
    }
  return digests;
}
// Each root is matched on its own, so a path under the plans root never changes which .artifacts/ path is cited.
const CITED_EVIDENCE = [
  /`(\.artifacts\/[^`\s]+)`/gu,
  new RegExp(`\`(${escapeRegExp(PLAN_ROOT)}/[^\`\\s]+)\``, 'gu'),
];
const citedEvidence = (reason) =>
  CITED_EVIDENCE.flatMap((pattern) => [...String(reason ?? '').matchAll(pattern)])
    .map(([, path]) => path)
    .filter((path) => reviewEvidenceRoot(path) !== null);
function boundRejection(root, reason, header, runnerOutputs) {
  return citedEvidence(reason).some((path) => {
    try {
      const bytes = readFileSync(adjudicationFile(root, path));
      if (runnerOutputs.has(hash(bytes))) return false;
      return bytes.toString('utf8').split('\n')[0] === header;
    } catch {
      return false;
    }
  });
}
// A member result the group rule can judge: an object with the result arrays it reads.
const judgeableResult = (result) =>
  result !== null &&
  typeof result === 'object' &&
  !Array.isArray(result) &&
  ['findings', 'notRun', 'knownGaps', 'acceptanceCoverage'].every((key) =>
    Array.isArray(result[key]),
  );
// When a same-subject reviewer is not PASS, the builder links a PASS member only if every
// dispatched reviewer belongs to the linked reviewer's first-round group and the Parent's
// review-adjudication/v1 record rejects every blocking finding of each non-PASS member with a
// reproduction log bound to the builder snapshot. Returns the reasons it is not closed.
function reviewGroupErrors(root, { linked, siblings, reviewAdjudication, finalSnapshot }) {
  if (!linked.group) return [];
  if (reviewAdjudication === undefined) return ['review-adjudication-required'];
  const errors = [];
  const dispatched = [linked, ...siblings.filter((member) => member.status !== 'undispatched')];
  for (const member of dispatched) {
    const g = member.group;
    if (
      !g ||
      g.id !== linked.group.id ||
      g.size !== linked.group.size ||
      g.composition !== linked.group.composition ||
      g.index > g.size
    )
      errors.push(`review-group-mismatch: ${member.id}`);
  }
  // A failed Agent call returned no result; its index may be dispatched again.
  const counted = dispatched.filter((member) => member.status !== 'failed-call');
  const indexes = counted.map((member) => member.group?.index);
  for (const index of new Set(indexes))
    if (indexes.filter((value) => value === index).length > 1)
      errors.push(`review-group-duplicate-member: ${index}`);
  // A non-PASS member whose result or receipt cannot be read keeps blocking; it is never dropped.
  for (const member of counted)
    if (member.status === 'nonpass' && !judgeableResult(member.result))
      errors.push(`review-group-unreadable-member: ${member.id}`);
  if (errors.length) return errors;
  const delivered = counted.filter((member) => member.result);
  let record;
  const resultFiles = new Map();
  // The record and the results it names are read at their new place when a move bundle relocated them.
  try {
    record = JSON.parse(
      readFileSync(adjudicationFile(root, readableEvidencePath(root, reviewAdjudication)), 'utf8'),
    );
    check(record && typeof record === 'object' && !Array.isArray(record), 'not a JSON object');
  } catch (error) {
    return [`review-adjudication-invalid: ${error.message}`];
  }
  const violations = validateAdjudication(record, (resultPath) => {
    const value = JSON.parse(
      readFileSync(adjudicationFile(root, readableEvidencePath(root, resultPath)), 'utf8'),
    );
    resultFiles.set(resultPath, value);
    return value;
  });
  for (const v of violations)
    errors.push(`review-adjudication-invalid: ${v.kind}${v.id ? ` ${v.id}` : ''}: ${v.detail}`);
  if (record.round !== 1) errors.push('review-adjudication-invalid: a group record is round 1');
  const named = new Set(
    (Array.isArray(record.reviews) ? record.reviews : []).map((r) => r?.taskId),
  );
  if (named.size !== delivered.length || !delivered.every((member) => named.has(member.id)))
    errors.push(
      'review-adjudication-invalid: reviews must name every member that delivered a result',
    );
  for (const review of Array.isArray(record.reviews) ? record.reviews : []) {
    const member = delivered.find((m) => m.id === review?.taskId);
    if (member && !isDeepStrictEqual(resultFiles.get(review.resultPath), member.result))
      errors.push(`review-adjudication-result-mismatch: ${member.id}`);
  }
  if (errors.length) return errors;
  const byId = new Map(record.findings.map((finding) => [finding.id, finding]));
  const target = (finding) => (finding?.duplicateOf ? byId.get(finding.duplicateOf) : finding);
  const header = `KNU review snapshot ${claudeNativeSnapshotDigest(finalSnapshot)}`;
  const runnerOutputs = runnerOutputDigests(
    root,
    dispatched.flatMap((member) => member.packet?.evidence?.sanitizedLinks ?? []),
  );
  for (const member of delivered.filter((m) => m.status === 'nonpass')) {
    const { result } = member;
    if (result.notRun.length) errors.push(`review-not-run-not-rejectable: ${member.id}`);
    const ids = resultFindingIds(member.id, result);
    const blocking = ids.filter(
      (findingId, index) =>
        BLOCKING_SEVERITIES.includes(result.findings[index]?.severity) ||
        BLOCKING_SEVERITIES.includes(byId.get(findingId)?.severity),
    );
    if (!blocking.length) {
      errors.push(`review-gap-not-rejectable: ${member.id} has no blocking finding to reject`);
      continue;
    }
    const gaps = [
      ...result.acceptanceCoverage
        .map((entry) => entry?.gap)
        .filter((gap) => gap !== null && gap !== undefined),
      ...result.knownGaps,
    ].map(String);
    for (const gap of gaps)
      if (!blocking.some((findingId) => namesId(gap, findingId)))
        errors.push(`review-gap-not-rejectable: ${member.id}: ${gap.slice(0, 120)}`);
    for (const findingId of blocking) {
      const decided = target(byId.get(findingId));
      if (decided?.disposition !== 'rejected')
        errors.push(`review-blocking-not-rejected: ${findingId}`);
      else if (!boundRejection(root, decided.reason, header, runnerOutputs))
        errors.push(`review-rejection-unbound: ${findingId}`);
    }
  }
  return errors;
}

export function completeClaudeNativeTask(
  id,
  {
    results = [],
    review,
    reviewerTaskId,
    reviewAdjudication,
    reviewResult,
    responseDigest,
    acceptance = [],
    quoteCheck,
  } = {},
  { root = process.cwd(), passError = () => null } = {},
) {
  root = realpathSync(root);
  const task = loadTask(root, id),
    { dir, record, invocation } = task;
  const settlement = settleIfStopped(task);
  const currentState = currentObservation(task);
  const observation = currentState.observation;
  const errors = [...currentState.errors, ...settlement];
  const modelWarnings = settledModelWarnings(task, currentState);
  // A read-only task with no change among its dependencies is compared with the source it was
  // registered for, not with a final snapshot that another session's edit or commit moved.
  const judgment = currentState.dependencyJudgment;
  const dependencyClean = judgment?.basis === 'dependency' && judgment.inside.length === 0;
  const actualPaths = currentState.actualPaths;
  const reported = [...new Set(results.flatMap((r) => r.changedPaths ?? []))].sort();
  if (!isDeepStrictEqual(actualPaths, reported)) errors.push('reported-change-path-mismatch');
  if (responseDigest !== observation.responseDigest || !responseDigest)
    errors.push('same-response-semantic-check-required');
  for (const criterion of record.input.directAssignment.acceptance) {
    if (
      !acceptance.some(
        (a) =>
          a.criterion === criterion &&
          a.passed === true &&
          typeof a.evidenceRef === 'string' &&
          a.evidenceRef.trim(),
      )
    )
      errors.push(`semantic-acceptance-required:${criterion}`);
  }
  let linkedReview = review;
  let pendingReviewReceipt = null;
  if (
    !record.independentReview &&
    record.input.reviewDisposition.required === true &&
    reviewerTaskId === undefined
  )
    errors.push('native required QA requires linked reviewerTaskId');
  // A researcher settled without a linked reviewer is checked by the Parent's quote-check output: it must
  // name this task and this response, and every claim it checked must be in the child response. Claims it
  // did not find stay out of the evidence candidates with their reason; they do not refuse the settlement.
  const quotedResearch =
    record.input.nativeRequest.task.role === 'knu_researcher' &&
    !record.independentReview &&
    record.input.reviewDisposition.required !== true &&
    reviewerTaskId === undefined;
  let quoteRecord = null;
  if (quoteCheck !== undefined && !quotedResearch)
    errors.push('quote-check output is only for a researcher settled without a linked reviewer');
  if (quotedResearch && quoteCheck === undefined)
    errors.push('researcher without a linked reviewer requires a quote-check output');
  if (quotedResearch && quoteCheck !== undefined) {
    let output;
    try {
      // Like a review adjudication, the output is a repository file outside native task evidence.
      output = jsonFile(adjudicationFile(root, quoteCheck));
    } catch (error) {
      errors.push(`quote-check-output-unreadable: ${error.message}`);
    }
    if (output !== undefined) {
      const gate = quoteCheckSettlement(output, {
        taskId: record.taskId,
        responseDigest: observation.responseDigest,
        response: observation.response,
      });
      errors.push(...gate.errors);
      quoteRecord = {
        output: quoteCheck,
        outputDigest: hash(output),
        candidates: gate.candidates,
        excluded: gate.excluded,
      };
    }
  }
  if (record.independentReview) {
    if (reviewerTaskId !== undefined || review !== undefined)
      errors.push('reviewer task cannot consume another review');
    let delivered;
    try {
      check(
        observation.response.content.length === 1 &&
          observation.response.content[0]?.type === 'text',
        'review response must contain one JSON text result',
      );
      const text = observation.response.content[0].text;
      // A fenced result is read from its block and an error names the shape (#1268); a bare one is read whole.
      const read = typeof text === 'string' ? claudeResultJsonText(text) : null;
      check(
        read === null || read.json !== null,
        `review-result-unparsed: ${read && claudeResultShapeText(read.shape)}`,
      );
      const failure = read ? claudeJsonFailure(read.json) : null;
      const shown = read?.shape.fenceLines ? `; ${claudeResultShapeText(read.shape)}` : '';
      check(failure === null, `review-result-unparsed: ${failure}${shown}`);
      delivered = JSON.parse(read ? read.json : text);
      check(
        delivered !== null && typeof delivered === 'object' && !Array.isArray(delivered),
        'review result must be a delivered JSON object',
      );
      check(
        isDeepStrictEqual(delivered, reviewResult),
        'review result differs from delivered JSON',
      );
    } catch (error) {
      errors.push(error.message);
    }
    if (delivered) {
      // The model a reviewer names is its own statement; the observed one replaces it below and the settlement says so.
      // An exact registration refuses the contradiction, and a value that is no text is a malformed result.
      const namedModels = [delivered.identity?.resolvedModel, delivered.identity?.observedModel];
      const contradicting = namedModels.filter(
        (model) => model !== 'unknown' && model !== observation.resolvedModel,
      );
      if (contradicting.some((model) => record.exactModel || typeof model !== 'string'))
        errors.push('review result model contradicts native observation');
      else if (contradicting.length)
        modelWarnings.push(
          `review-result-model: the result names ${[...new Set(contradicting)].join(', ')}; the observed ${observation.resolvedModel} is recorded`,
        );
      const verifiedResult = structuredClone(delivered);
      if (verifiedResult.identity) {
        verifiedResult.identity.resolvedModel = observation.resolvedModel;
        verifiedResult.identity.observedModel = observation.resolvedModel;
      }
      const qa = validateAdapterReview({
        reviewerId: record.independentReview.reviewerId,
        builderIds: record.independentReview.builderIds,
        packet: record.independentReview.packet,
        result: verifiedResult,
        currentSnapshot: dependencyClean
          ? record.independentReview.packet.snapshot
          : observation.finalSnapshot,
      });
      errors.push(...qa.errors);
      if (delivered.status !== 'complete' || !['PASS', 'FAIL'].includes(delivered.verdict))
        errors.push('review result must be terminal complete PASS or FAIL');
      const runner = boundRunnerRecords(root, invocation.prompt);
      if (runner.changed) errors.push(REVIEW_RUNNER_CHANGED);
      else if (
        runner.records !== undefined &&
        !isDeepStrictEqual(delivered.commandsActuallyRun, runner.records)
      )
        errors.push('review commandsActuallyRun differs from the bound runner records');
      // The evidence summary binding (OSS-RL P7) is its own check: it adds a reason and leaves the runner ones as they were.
      if (evidenceSummaryChanged(root, invocation.prompt))
        errors.push(REVIEW_EVIDENCE_SUMMARY_CHANGED);
      for (const criterion of record.independentReview.subjectAcceptance) {
        if (
          !delivered.acceptanceCoverage?.some(
            (item) => item?.criterion === criterion && item.gap === null,
          )
        )
          errors.push(`review coverage required:${criterion}`);
      }
      if (errors.length === 0) {
        pendingReviewReceipt = {
          reviewerTaskId: record.taskId,
          subjectTaskId: record.independentReview.subjectTaskId,
          subjectRequestDigest: record.independentReview.subjectRequestDigest,
          subjectBindingDigest: record.independentReview.subjectBindingDigest,
          subjectResponseDigest: record.independentReview.subjectResponseDigest,
          subjectFinalSnapshot: record.independentReview.subjectFinalSnapshot,
          reviewerBindingDigest: record.bindingDigest,
          reviewerResponseDigest: observation.responseDigest,
          reviewerFinalSnapshot: observation.finalSnapshot,
          reviewerResolvedModel: observation.resolvedModel,
          reviewerObservedEfforts: currentState.observedEfforts,
          reviewerId: record.independentReview.reviewerId,
          builderIds: record.independentReview.builderIds,
          packet: record.independentReview.packet,
          result: delivered,
        };
      }
    }
  } else if (reviewerTaskId !== undefined) {
    if (review !== undefined) errors.push('native reviewer link cannot override review payload');
    // Every dispatched review of this subject must end in PASS; a later PASS cannot hide another
    // reviewer's delivered or recorded non-PASS, and an unsettled attempt has no known verdict.
    const base = resolveArtifactPath(root, ['claude-native'], {});
    // Each same-subject reviewer and the Agent call id its PreToolUse recorded (null: none seen).
    const recorded = new Map();
    const unsettled = [];
    // Same-subject reviewers and their state, for a first-round group adjudication.
    const siblings = [];
    const siblingTasks = new Map();
    const nonPassErrors = [];
    // A task the index names as another subject's says nothing here (umbrella D-OSS-42). A same-subject record, one
    // without a name and one that changed since it was named are read.
    const unrelated = tasksOfOtherSubjects(root, record.taskId);
    for (const otherId of readdirSync(base).filter((name) => uuid.test(name))) {
      if (otherId === reviewerTaskId || unrelated.has(otherId)) continue;
      let other;
      try {
        other = loadTask(root, otherId);
      } catch {
        if (!copiedUnrelatedTask(root, otherId, record.taskId))
          errors.push(`unreadable native task: ${otherId}`);
        continue;
      }
      if (other.record.independentReview?.subjectTaskId !== record.taskId) continue;
      const receiptPath = join(other.dir, 'review-receipt.json');
      const completionPath = join(other.dir, 'completion.json');
      const attemptPath = join(other.dir, 'attempt.json');
      let attempt = null;
      try {
        if (existsSync(attemptPath)) attempt = jsonFile(attemptPath);
      } catch {
        errors.push(`unreadable native task: ${otherId}`);
        continue;
      }
      const recordedId = attempt?.toolUseId ?? null;
      const sibling = {
        id: otherId,
        group: reviewGroupOf(other.invocation),
        packet: other.record.independentReview.packet,
        judged: existsSync(receiptPath),
        status: 'undispatched',
        result: null,
      };
      siblings.push(sibling);
      siblingTasks.set(otherId, other);
      recorded.set(otherId, {
        toolUseId: recordedId,
        transcriptPath: attempt?.transcriptPath ?? null,
        sessionId: other.record.sessionId,
      });
      // A settled review resumed later (for example SendMessage while hooks were down) may have
      // delivered a different verdict than the one recorded.
      if (existsSync(completionPath)) {
        let settled;
        try {
          settled = jsonFile(completionPath);
        } catch {
          errors.push(`unreadable native task: ${otherId}`);
          continue;
        }
        if (childTranscriptDrifted(other.dir, settled))
          errors.push(
            `subject has a review whose child transcript changed after settlement: ${otherId}`,
          );
      }
      if (existsSync(receiptPath)) {
        let verdict;
        try {
          sibling.result = jsonFile(receiptPath).result ?? null;
          verdict = sibling.result?.verdict;
        } catch {
          verdict = undefined;
        }
        sibling.status = verdict === 'PASS' ? 'pass' : 'nonpass';
        if (verdict !== 'PASS') nonPassErrors.push(`subject has a FAIL review receipt: ${otherId}`);
      } else if (recordedId === null) {
        continue; // Hooks saw no dispatch; missed dispatches are checked against the transcript.
      } else if (!existsSync(completionPath)) {
        sibling.status = 'unsettled';
        unsettled.push(otherId);
      } else {
        let response;
        try {
          response = jsonFile(completionPath).response;
        } catch {
          response = undefined;
        }
        // A failed Agent tool call returned an error to the parent, never a verdict.
        if (response?.status === 'failed' && response.content === undefined) {
          sibling.status = 'failed-call';
          continue;
        }
        let verdict;
        try {
          const content = response?.content;
          if (content?.length === 1 && content[0]?.type === 'text') {
            // Read as the completion reads a delivered result (#1268): the whole text or its one closing fenced block.
            const read =
              typeof content[0].text === 'string' ? claudeResultJsonText(content[0].text) : null;
            sibling.result = read?.json == null ? null : JSON.parse(read.json);
            verdict = sibling.result?.verdict;
          }
        } catch {
          verdict = undefined;
        }
        sibling.status = verdict === 'PASS' ? 'pass' : 'nonpass';
        if (verdict !== 'PASS')
          nonPassErrors.push(`subject has a delivered non-PASS review: ${otherId}`);
      }
    }
    // A PASS sibling blocks too while the caller says it does not count (`passError`: a line the Parent has to confirm).
    for (const member of siblings) {
      const error = member.status === 'pass' ? passError(member) : null;
      if (error) errors.push(error);
    }
    // A non-PASS sibling blocks unless the linked reviewer's first-round group closes it (V1c).
    if (nonPassErrors.length) {
      let linked = { id: reviewerTaskId, group: null, packet: null, status: 'pass', result: null };
      try {
        const linkedTask = loadTask(root, reviewerTaskId);
        linked = {
          ...linked,
          group: reviewGroupOf(linkedTask.invocation),
          packet: linkedTask.record.independentReview?.packet ?? null,
          result: jsonFile(join(linkedTask.dir, 'review-receipt.json')).result ?? null,
        };
      } catch {
        /* The linked receipt checks below name an unreadable reviewer. */
      }
      const groupErrors = reviewGroupErrors(root, {
        linked,
        siblings,
        reviewAdjudication,
        finalSnapshot: observation.finalSnapshot,
      });
      // The linked reviewer's inputs are judged by currentObservation below; a sibling is only read
      // from its receipt, so each member that delivered a result is judged here by its own manifest.
      if (linked.group)
        for (const member of siblings.filter((m) => ['pass', 'nonpass'].includes(m.status))) {
          const { record: memberRecord, invocation } = siblingTasks.get(member.id);
          for (const error of claudeReviewInputErrors(
            root,
            invocation.prompt,
            memberRecord.input.nativeRequest.task.readScope,
          ))
            groupErrors.push(`${error} (${member.id})`);
        }
      if (!linked.group || groupErrors.length) errors.push(...nonPassErrors, ...groupErrors);
    }
    errors.push(...reviewDispatchErrors(root, reviewerTaskId, recorded, unsettled));
    try {
      const reviewer = loadTask(root, reviewerTaskId);
      const receipt = jsonFile(join(reviewer.dir, 'review-receipt.json'));
      const reviewerState = currentObservation(reviewer);
      check(
        reviewerState.errors.length === 0,
        `reviewer observation is no longer valid: ${reviewerState.errors.join(',')}`,
      );
      const reviewerObservation = reviewerState.observation;
      check(reviewer.record.independentReview?.subjectTaskId === record.taskId, 'foreign reviewer');
      check(receipt.reviewerTaskId === reviewerTaskId, 'review receipt task mismatch');
      check(receipt.subjectTaskId === record.taskId, 'foreign review receipt');
      check(
        receipt.subjectRequestDigest === record.requestDigest,
        'review request digest mismatch',
      );
      check(receipt.subjectBindingDigest === record.bindingDigest, 'review binding mismatch');
      check(
        receipt.subjectResponseDigest === observation.responseDigest,
        'review response mismatch',
      );
      check(
        isDeepStrictEqual(receipt.subjectFinalSnapshot, observation.finalSnapshot) &&
          isDeepStrictEqual(receipt.reviewerFinalSnapshot, observation.finalSnapshot),
        'review snapshot mismatch',
      );
      check(
        receipt.reviewerBindingDigest === reviewer.record.bindingDigest &&
          receipt.reviewerResponseDigest === reviewerObservation.responseDigest &&
          receipt.reviewerResolvedModel === reviewerObservation.resolvedModel,
        'reviewer observation mismatch',
      );
      check(
        receipt.reviewerId === reviewer.record.independentReview.reviewerId &&
          isDeepStrictEqual(receipt.builderIds, reviewer.record.independentReview.builderIds) &&
          isDeepStrictEqual(receipt.packet, reviewer.record.independentReview.packet),
        'reviewer scope mismatch',
      );
      // The receipt result was read from the whole text or the one fenced block that ends it (#1268).
      const [reviewerContent] = reviewerObservation.response.content;
      const deliveredJson =
        reviewerObservation.response.content.length === 1 &&
        reviewerContent?.type === 'text' &&
        typeof reviewerContent.text === 'string'
          ? claudeResultJsonText(reviewerContent.text).json
          : null;
      check(
        deliveredJson !== null && isDeepStrictEqual(JSON.parse(deliveredJson), receipt.result),
        'review result is not the delivered reviewer response',
      );
      const derivedResult = structuredClone(receipt.result);
      derivedResult.identity.resolvedModel = reviewerObservation.resolvedModel;
      derivedResult.identity.observedModel = reviewerObservation.resolvedModel;
      linkedReview = {
        requestDigest: record.requestDigest,
        reviewerId: receipt.reviewerId,
        builderIds: receipt.builderIds,
        packet: receipt.packet,
        result: derivedResult,
      };
    } catch (error) {
      errors.push(error.message);
    }
  }
  // Common fan-in checks changedPaths against assignment; parent still reproduces findings.
  const common = validateClaudeWorkflowResults(
    { ...record.input, currentSnapshot: observation.finalSnapshot ?? record.input.currentSnapshot },
    { results, review: linkedReview },
  );
  // Only these three source reasons are judged by the dependency set instead; every other fan-in
  // gap stays, and the replaced ones are recorded with the judgment.
  const replacedSourceGaps = dependencyClean
    ? common.errors.filter((error) => DEPENDENCY_SOURCE_GAPS.includes(error))
    : [];
  errors.push(...common.errors.filter((error) => !replacedSourceGaps.includes(error)));
  if (pendingReviewReceipt && errors.length === 0) {
    const receiptPath = join(dir, 'review-receipt.json');
    if (existsSync(receiptPath)) {
      if (!isDeepStrictEqual(jsonFile(receiptPath), pendingReviewReceipt))
        errors.push('review receipt changed');
    } else {
      writeFileSync(receiptPath, JSON.stringify(pendingReviewReceipt), {
        flag: 'wx',
        mode: 0o600,
      });
    }
  }
  // A valid completion is the Parent's acceptance; a bound retry of this task is then refused. It
  // keeps the dependency judgment, so changes a read-only task did not depend on stay on record.
  const dependencyRecord = judgment && { ...judgment, replacedSourceGaps };
  if (errors.length === 0) {
    try {
      writeFileSync(
        join(dir, 'accepted.json'),
        JSON.stringify({
          taskId: record.taskId,
          responseDigest: observation.responseDigest,
          ...(dependencyRecord ? { dependencyJudgment: dependencyRecord } : {}),
          ...(quoteRecord ? { quoteCheck: quoteRecord } : {}),
          ...(currentState.modelUse ? { modelUse: currentState.modelUse } : {}),
        }),
        { flag: 'wx', mode: 0o600 },
      );
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
  }
  return {
    valid: errors.length === 0,
    errors,
    observation,
    observedEfforts: currentState.observedEfforts,
    modelUse: currentState.modelUse,
    ...(modelWarnings.length ? { modelWarnings } : {}),
    dependencyJudgment: dependencyRecord,
    identityOutsideChanges: currentState.identityOutsideChanges,
    reviewInputOriginalsChanged: currentState.reviewInputOriginalsChanged,
    readOutsidePaths: currentState.readOutsidePaths,
    ...(quoteRecord ? { quoteCheck: quoteRecord } : {}),
    common,
    verificationClass: 'local-evidence-and-static-contract',
    dispatchAuthorized: false,
    runtimeQualified: false,
  };
}

// Observation view for the task helper. Like complete, it first settles a recorded Stop (writing
// completion.json), but it accepts no result and writes no receipt.
export function observeClaudeNativeTask(id, { root = process.cwd() } = {}) {
  root = realpathSync(root);
  const task = loadTask(root, id);
  const settlement = settleIfStopped(task);
  const state = currentObservation(task);
  return {
    record: task.record,
    observation: state.observation,
    changedPaths: state.actualPaths,
    observedEfforts: state.observedEfforts,
    modelUse: state.modelUse,
    modelWarnings: settledModelWarnings(task, state),
    dependencyJudgment: state.dependencyJudgment,
    identityOutsideChanges: state.identityOutsideChanges,
    reviewInputOriginalsChanged: state.reviewInputOriginalsChanged,
    readOutsidePaths: state.readOutsidePaths,
    errors: [...state.errors, ...settlement],
    evidenceDirectory: task.dir,
  };
}
// Writes a settled read-only subject's response once; a later call only confirms the file is unchanged.
// `write: false` (the budget check) only checks the subject and names the path the review would write.
export function writeClaudeNativeSubjectResponse(id, { root = process.cwd(), write = true } = {}) {
  root = realpathSync(root);
  const task = loadTask(root, id);
  const state = currentObservation(task);
  check(
    state.errors.length === 0,
    `completed subject observation required: ${state.errors.join(',')}`,
  );
  const path = subjectResponsePath(root, id);
  if (!write) return path;
  const text = subjectResponseText(state.observation);
  if (existsSync(join(root, path)))
    check(
      sameSubjectResponse(root, path, text),
      'subject response artifact does not match the settled response',
    );
  else writeFileSync(join(root, path), text, { flag: 'wx', mode: 0o600 });
  return path;
}
export function currentClaudeNativeSnapshot(root = process.cwd()) {
  return baseline(realpathSync(root));
}
export function claudeNativeSnapshotDigest(snapshot) {
  const { baseSHA, headSHA, dirtyDiffDigest, untrackedInputDigests } = snapshot;
  return hash({ baseSHA, headSHA, dirtyDiffDigest, untrackedInputDigests });
}
// Two snapshots of the same source: the same HEAD tree, dirty diff and untracked input digests. Only the commit may
// differ (a fast-forward of an empty commit, a squash merge of the reviewed tree). A commit Git cannot read is no match.
const headTree = (root, sha) => {
  const r = spawnSync('git', ['-C', root, 'rev-parse', '--verify', '-q', `${sha}^{tree}`], {
    encoding: 'utf8',
    timeout: CLAUDE_HOOK_GIT_TIMEOUT_MS,
  });
  return r.status === 0 ? r.stdout.trim() : null;
};
export function sameClaudeSourceTree(root, a, b) {
  if (!a || !b) return false;
  if (isDeepStrictEqual(a, b)) return true;
  if (
    typeof a.headSHA !== 'string' ||
    typeof b.headSHA !== 'string' ||
    a.dirtyDiffDigest !== b.dirtyDiffDigest ||
    !isDeepStrictEqual(a.untrackedInputDigests ?? [], b.untrackedInputDigests ?? [])
  )
    return false;
  const tree = headTree(root, a.headSHA);
  return tree !== null && tree === headTree(root, b.headSHA);
}

const RELEASE_USAGE =
  'release --task ID --ended (a dispatched task, after it actually ended) | release --task ID --not-dispatched (a registration never dispatched: no attempt.json; a child that ran while the hook failed has none either, so confirm no child ran)';
// Release closes a task that will not complete. A dispatched task is released only after it actually ended;
// a registration with no dispatch record (no attempt.json) is cancelled and can no longer be dispatched
// (DA-024). Either way the task stays invalid and is never a completion.
export function releaseClaudeNativeTask(
  id,
  { root = process.cwd(), ended = false, notDispatched = false } = {},
) {
  check(ended === true || notDispatched === true, 'verify actual native task ended before release');
  check(!(ended === true && notDispatched === true), RELEASE_USAGE);
  root = realpathSync(root);
  const { dir } = loadTask(root, id);
  if (notDispatched) {
    check(
      !existsSync(join(dir, 'attempt.json')),
      'release --not-dispatched refused: this task has a dispatch record (attempt.json); after it actually ended use release --task ID --ended',
    );
    markInvalid(dir, 'released-before-dispatch');
    return { taskId: id, released: true, dispatched: false, completed: false };
  }
  markInvalid(dir, 'explicitly-released-after-end');
  return { taskId: id, released: true, completed: false };
}

const REVIEW_OPTIONS = {
  '--subject': 'subjectTaskId',
  '--parent-subject': 'parentSubject',
  '--runner-evidence': 'runnerEvidence',
  '--basis': 'selectionBasisRef',
  '--reviewer-model': 'reviewerModel',
  '--session': 'sessionId',
  '--round': 'reviewRound',
  '--previous-result': 'previousResult',
  '--criteria': 'criteria',
  '--composition': 'composition',
  '--reviewers': 'reviewers',
  // Repeated: each a repository-relative requirement source file of a native subject.
  '--requirement-source': 'requirementSources',
  // From round 4: the quality stop table file the registration judges (review-stop-analysis/v1).
  '--stop-analysis': 'stopAnalysis',
};
// review-run takes the review options and these: where its result files go, the declared risk
// trigger and plan grade, a plan subject's staging inputs and the checkout board line's session.
const REVIEW_RUN_OPTIONS = {
  ...REVIEW_OPTIONS,
  '--out': 'out',
  '--risk-trigger': 'riskTrigger',
  '--plan-grade': 'planGrade',
  '--plan-drafts': 'planDrafts',
  '--plan-view': 'planView',
  '--plan-baseline': 'planBaseline',
  '--board-session': 'boardSession',
  '--board-checkout': 'boardCheckout',
};
// Flags without a value. --exact-model: the result counts only on the --reviewer-model version (a measurement, a rescore).
const REVIEW_FLAGS = { '--exact-model': 'exactModel' };
// And of review-run: --budget-check measures the prompt before the runner runs (OSS-RL P7).
const REVIEW_RUN_FLAGS = { ...REVIEW_FLAGS, '--budget-check': 'budgetCheck' };
// A JSON file the CLI is given for prepare and settle may sit under a symlinked directory, such as macOS /var for
// /private/var (registry S175 ②): its directory is resolved first, and the file itself may still not be a symlink.
function cliFilePath(path) {
  const absolute = resolve(path);
  return join(realpathSync(dirname(absolute)), basename(absolute));
}
const cliJsonFile = (path) => jsonFile(cliFilePath(path));
async function helperCommand(action, args) {
  // Loaded on demand: the helper consumes this module, and hooks never need it.
  const helper = await import('./native-task-helper.mjs');
  if (action === 'prepare') {
    check(args.length === 2 && args[0] === '--spec', 'expected prepare --spec FILE');
    return helper.prepareClaudeNativeTask(cliJsonFile(args[1]));
  }
  if (action === 'settle') {
    const [task, id, option, path] = args;
    check(
      task === '--task' &&
        (args.length === 2 ||
          (args.length === 4 && ['--judgment', '--adjudication'].includes(option))),
      'expected settle --task ID [--judgment FILE | --adjudication FILE]',
    );
    return option === '--adjudication'
      ? helper.settleClaudeNativeTask(id, undefined, { adjudication: cliFilePath(path) })
      : helper.settleClaudeNativeTask(id, option ? cliJsonFile(path) : undefined);
  }
  const options = {};
  const run = action === 'review-run';
  const known = run ? REVIEW_RUN_OPTIONS : REVIEW_OPTIONS;
  const flags = run ? REVIEW_RUN_FLAGS : REVIEW_FLAGS;
  for (let i = 0; i < args.length; i += 2) {
    if (Object.hasOwn(flags, args[i])) {
      check(!Object.hasOwn(options, flags[args[i]]), `${args[i]} given twice`);
      options[flags[args[i]]] = true;
      i -= 1;
      continue;
    }
    const key = Object.hasOwn(known, args[i]) ? known[args[i]] : undefined;
    check(
      key && args[i + 1] && (key === 'requirementSources' || !Object.hasOwn(options, key)),
      run
        ? 'expected review-run --subject ID [--requirement-source PATH]... | --parent-subject FILE --runner-evidence FILE --basis REF [--reviewer-model ID [--exact-model]] --round N --out DIR [--previous-result FILE] [--stop-analysis FILE] [--criteria ID,ID] [--composition e2|e3 --reviewers N] [--session ID] [--risk-trigger ITEM] [--plan-grade P2|P3|PLAN=P2,PLAN=P3 --plan-drafts DIR --plan-view DIR --plan-baseline DIR] [--board-session NAME] [--board-checkout NAME] [--budget-check (before the runner; --runner-evidence only for a round that carries records)]'
        : 'expected review --subject ID [--requirement-source PATH]... | --parent-subject FILE [--runner-evidence FILE --basis REF [--reviewer-model ID [--exact-model]] --round N [--previous-result FILE] [--stop-analysis FILE] [--criteria ID,ID] [--composition e2|e3 --reviewers N] [--session ID]]',
    );
    const value = args[i + 1];
    options[key] = ['parentSubject', 'runnerEvidence'].includes(key)
      ? jsonFile(resolve(value))
      : key === 'reviewRound' || key === 'reviewers'
        ? /^[1-9]\d*$/u.test(value)
          ? Number(value)
          : value
        : key === 'previousResult' || key === 'stopAnalysis'
          ? resolve(value)
          : key === 'criteria'
            ? value.split(',')
            : key === 'requirementSources'
              ? [...(options.requirementSources ?? []), value]
              : value;
  }
  return run ? helper.runClaudeNativeReview(options) : helper.buildClaudeNativeReview(options);
}
// Edit-time sensors (OSS-REVIEW P5) load only through these two calls, so a broken sensor module never
// reaches the registry hooks above. Every error ends with exit 0: one error record through the module,
// or one stderr line when the module cannot record (docs/development/agent-workflows/review-criteria/README.md#센서-동작).
const SENSOR_MODULE = '../common/edit-sensors.mjs';
async function sensorFailure(sensors, root, event, point, error) {
  try {
    sensors.recordSensorFailure({
      root,
      sessionId: event?.session_id,
      host: 'claude',
      point,
      error,
    });
  } catch {
    process.stderr.write(`KNU edit sensor failed: ${error.message}\n`);
  }
}
async function sensorHook(root) {
  let event;
  let sensors;
  try {
    const raw = readFileSync(0);
    check(raw.length <= 1024 * 1024, 'hook payload limit');
    event = JSON.parse(raw);
    sensors = await import(SENSOR_MODULE);
  } catch (error) {
    process.stderr.write(`KNU edit sensor failed: ${error.message}\n`);
    return;
  }
  try {
    const output = sensors.claudeSensorHook(event, { root, env: process.env });
    if (output) process.stdout.write(JSON.stringify(output));
  } catch (error) {
    await sensorFailure(
      sensors,
      root,
      event,
      event?.hook_event_name === 'Stop' ? '끝' : '직후',
      error,
    );
  }
}
async function sensorBaseline(event, root) {
  let sensors;
  try {
    sensors = await import(SENSOR_MODULE);
    sensors.recordParentBaseline({
      root,
      sessionId: event.session_id,
      host: 'claude',
      env: process.env,
    });
  } catch (error) {
    await sensorFailure(sensors ?? {}, root, event, '끝', error);
  }
}
async function main(args) {
  if (args[0] === 'review-run') {
    // The result is in the --out files; stdout is the one summary line.
    const { exitCode, stdout } = await helperCommand(args[0], args.slice(1));
    process.stdout.write(stdout);
    process.exitCode = exitCode;
    return;
  }
  if (['prepare', 'review', 'settle'].includes(args[0])) {
    const result = await helperCommand(args[0], args.slice(1));
    process.stdout.write(JSON.stringify(result, null, 2) + '\n');
    // A settle status with observation errors (effort included) is not an acceptable observation.
    if (result.valid === false || result.observationErrors?.length) process.exitCode = 1;
    return;
  }
  if (args[0] === '--hook' && args[1] === '--file-guard' && args.length === 2) {
    try {
      const raw = readFileSync(0);
      check(raw.length <= 1024 * 1024, 'hook payload limit');
      const result = guardClaudeNativeFileWrite(JSON.parse(raw), {
        root: process.env.CLAUDE_PROJECT_DIR ?? process.cwd(),
      });
      process.stdout.write(JSON.stringify(result));
    } catch (error) {
      process.stderr.write(`KNU file guard failed: ${error.message}\n`);
      // Exit 1 is a non-blocking error: a broken guard must never stop an ordinary edit.
      process.exitCode = 1;
    }
    return;
  }
  // The read boundary hook of the four read roles' frontmatter (guardClaudeReviewRead). The branch keeps the name the
  // reviewer hook was given first; the role files name it.
  if (args[0] === '--hook' && args[1] === '--review-read' && args.length === 2) {
    try {
      const raw = readFileSync(0);
      check(raw.length <= 1024 * 1024, 'hook payload limit');
      const result = guardClaudeReviewRead(JSON.parse(raw), {
        root: process.env.CLAUDE_PROJECT_DIR ?? process.cwd(),
      });
      process.stdout.write(JSON.stringify(result));
    } catch (error) {
      process.stderr.write(`KNU review read guard failed: ${error.message}\n`);
      // Exit 1 is a non-blocking error: the call runs and settlement judges it over the whole repository.
      process.exitCode = 1;
    }
    return;
  }
  if (args[0] === '--hook' && args[1] === '--sensor' && args.length === 2) {
    await sensorHook(process.env.CLAUDE_PROJECT_DIR ?? process.cwd());
    return;
  }
  if (args[0] === '--hook' && args.length === 1) {
    let event;
    let answered = false;
    try {
      const raw = readFileSync(0);
      check(raw.length <= 1024 * 1024, 'hook payload limit');
      event = JSON.parse(raw);
      process.stdout.write(
        JSON.stringify(
          handleClaudeNativeSessionEvent(event, {
            root: process.env.CLAUDE_PROJECT_DIR ?? process.cwd(),
          }),
        ),
      );
      answered = true;
    } catch (error) {
      process.stderr.write(`KNU hook failed: ${error.message}\n`);
      // Exit 2 blocks a PreToolUse call but also keeps a subagent from stopping, so a failed stop or
      // session-start hook reports a non-blocking error. PostToolUse exit 2 only shows stderr.
      process.exitCode = ['SubagentStop', 'SessionStart'].includes(event?.hook_event_name) ? 1 : 2;
    }
    // The Parent baseline of the edit-time sensors comes after the session check has answered and
    // never changes its output or exit.
    if (answered && event.hook_event_name === 'SessionStart')
      await sensorBaseline(event, process.env.CLAUDE_PROJECT_DIR ?? process.cwd());
    return;
  }
  const action = args.shift(),
    options = {};
  if (action === 'release') {
    check(
      args.length === 3 &&
        args[0] === '--task' &&
        ['--ended', '--not-dispatched'].includes(args[2]),
      `${RELEASE_USAGE}; --ended requires actual task termination first`,
    );
    const choice = args[2] === '--ended' ? { ended: true } : { notDispatched: true };
    process.stdout.write(JSON.stringify(releaseClaudeNativeTask(args[1], choice)) + '\n');
    return;
  }
  for (let i = 0; i < args.length; i += 2) {
    check(
      ['--input', '--task'].includes(args[i]) && args[i + 1] && !Object.hasOwn(options, args[i]),
      'expected register --input FILE | complete --task ID --input FILE',
    );
    options[args[i]] = args[i + 1];
  }
  check(options['--input'], 'input file required');
  const input = jsonFile(resolve(options['--input']));
  const result =
    action === 'register'
      ? registerClaudeNativeTask(input)
      : action === 'complete'
        ? completeClaudeNativeTask(options['--task'], input)
        : null;
  check(result, 'unknown operation');
  process.stdout.write(JSON.stringify(result, null, 2) + '\n');
  if (result.valid === false) process.exitCode = 1;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2).filter((a, i) => !(i === 0 && a === '--'))).catch((error) => {
    process.stderr.write(error.message + '\n');
    process.exitCode = 1;
  });
}
