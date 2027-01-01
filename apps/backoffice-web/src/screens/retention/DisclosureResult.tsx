import type { ReactNode, Ref } from 'react';
import {
  OPERATOR_SESSION_IDLE_MINUTES,
  OPERATOR_SESSION_MAX_HOURS,
  type RetentionDisclosureResponse,
} from '@repo/shared/backoffice';
import type { SessionEnd } from '@/client/session-end';
import { Button } from '@/ui/Button';
import { formatKstDetail, shortId } from '@/ui/format';
import { RETAINED_IDENTITY_ITEM_LABELS, RETAINED_VAULT_TARGET_LABELS } from '@/ui/labels';
import { Notice } from '@/ui/Notice';
import { downloadDisclosure } from './disclosure-file';
import { payloadGroups, type PayloadField } from './payload-fields';

const TARGET_TYPE_LABELS: Record<
  RetentionDisclosureResponse['unavailable'][number]['type'],
  string
> = {
  RETAINED_IDENTITY: '식별 정보',
  RETAINED_VAULT_OBJECT: '보관 기록',
};

/** Marks over a target, one for about every eight lines, so a photo or a printed page of any part carries one. */
const LINES_PER_MARK = 8;
/** A line of Korean text at the usual width; a phone fits about half, which still leaves a mark on every screen. */
const CHARACTERS_PER_LINE = 40;

function lineCount(fields: readonly PayloadField[]): number {
  return fields
    .flatMap(({ value }) => value.split('\n'))
    .reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / CHARACTERS_PER_LINE)), 0);
}

function Fields({ fields }: { readonly fields: readonly PayloadField[] }) {
  return (
    <dl className="grid gap-x-6 gap-y-1.5 sm:grid-cols-label-value">
      {fields.map(({ label, value }) => (
        <div key={label} className="flex min-w-0 flex-col sm:contents">
          <dt className="text-caption font-semibold text-fg-muted">{label}</dt>
          <dd className="min-w-0 text-body wrap-anywhere whitespace-pre-wrap text-fg-neutral tabular-nums">
            {value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * One opened target. The faint mark is text, not a background, because a browser leaves backgrounds out of a print. It is
 * decoration (`inert`): the heading gives the operator and the time at full contrast.
 */
function OpenedTarget({
  title,
  id,
  mark,
  lines,
  children,
}: {
  readonly title: string;
  readonly id: string;
  readonly mark: string;
  readonly lines: number;
  readonly children: ReactNode;
}) {
  return (
    <li className="relative flex min-w-0 flex-col gap-3 overflow-hidden border-t border-stroke-row px-card py-4">
      <h3 className="text-label font-semibold text-fg-label">
        {title} <span className="font-code text-caption text-fg-muted">{id}</span>
      </h3>
      {children}
      <div
        aria-hidden="true"
        inert
        data-watermark
        className="pointer-events-none absolute inset-0 flex flex-col items-center justify-around select-none"
      >
        {Array.from({ length: Math.max(1, Math.ceil(lines / LINES_PER_MARK)) }, (_, index) => (
          <span
            key={index}
            className="-rotate-6 text-title-2 font-semibold whitespace-nowrap text-fg-muted opacity-20"
          >
            {mark}
          </span>
        ))}
      </div>
    </li>
  );
}

/**
 * What the one opening gave (operator-access OA-R11): every target's fields, the ones that could not be opened, the
 * operator and the time as a watermark on screen and in print, and the file when the approval includes it.
 */
export function DisclosureResult({
  disclosure,
  openedBy,
  headingRef,
}: {
  readonly disclosure: RetentionDisclosureResponse;
  readonly openedBy: string;
  readonly headingRef?: Ref<HTMLHeadingElement>;
}) {
  const { identities, vaultObjects, unavailable } = disclosure;
  const mark = `${openedBy} · ${formatKstDetail(disclosure.openedAt)}`;
  const opened = identities.length + vaultObjects.length;
  return (
    <section
      aria-labelledby="retention-disclosure-heading"
      className="flex min-w-0 flex-col rounded-card border border-stroke-warning bg-layer-default"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 px-card py-4">
        <div className="flex min-w-0 flex-col gap-1">
          <h2
            ref={headingRef}
            id="retention-disclosure-heading"
            tabIndex={-1}
            className="rounded-control text-title-2 font-semibold text-fg-neutral focus-ring"
          >
            열람 결과 · {opened}건
          </h2>
          <p className="text-caption text-fg-description tabular-nums">열람 {mark}</p>
        </div>
        {disclosure.includeExport && opened ? (
          <Button
            tone="secondary"
            size="sm"
            onClick={() => downloadDisclosure(disclosure, openedBy)}
          >
            파일로 내려받기
          </Button>
        ) : null}
      </div>
      <div className="flex flex-col gap-3 px-card pb-4">
        <Notice tone="warning" role="status">
          새로고침하거나 이 화면을 벗어나면 다시 볼 수 없습니다. 읽기만 해도 이 창에서{' '}
          {OPERATOR_SESSION_IDLE_MINUTES}분이 지나면 접속이 끝나 결과가 사라집니다.
        </Notice>
        {unavailable.length ? (
          <div className="flex flex-col gap-1">
            <h3 className="text-label font-semibold text-fg-warning">
              열지 못한 대상 {unavailable.length}건
            </h3>
            <p className="text-caption text-fg-description">
              그 사이 보존 기한이 지나 지웠거나 내용을 풀 수 없는 대상입니다.
            </p>
            <ul className="flex flex-col gap-0.5 text-body text-fg-neutral">
              {unavailable.map((target) => (
                <li key={target.id}>
                  {TARGET_TYPE_LABELS[target.type]}{' '}
                  <span className="font-code text-caption wrap-anywhere">{target.id}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
      {opened ? (
        <ul aria-label="연 대상" className="flex flex-col">
          {identities.map((identity) => {
            const fields = [
              { label: RETAINED_IDENTITY_ITEM_LABELS.EMAIL, value: identity.email },
              {
                label: RETAINED_IDENTITY_ITEM_LABELS.ORIGINAL_USER_ID,
                value: identity.originalUserId,
              },
            ].filter((field): field is PayloadField => field.value !== undefined);
            return (
              <OpenedTarget
                key={identity.retainedIdentityId}
                title="식별 정보"
                id={shortId(identity.retainedIdentityId)}
                mark={mark}
                lines={lineCount(fields)}
              >
                <Fields fields={fields} />
              </OpenedTarget>
            );
          })}
          {vaultObjects.map((object) => {
            const groups = payloadGroups(object.target, object.payload);
            return (
              <OpenedTarget
                key={object.retainedVaultObjectId}
                title={RETAINED_VAULT_TARGET_LABELS[object.target]}
                id={shortId(object.retainedVaultObjectId)}
                mark={mark}
                lines={lineCount(groups.flatMap((group) => group.fields))}
              >
                {groups.map((group, index) => (
                  <div key={index} className="flex min-w-0 flex-col gap-1.5">
                    {group.title ? (
                      <h4 className="text-caption font-semibold text-fg-label">{group.title}</h4>
                    ) : null}
                    <Fields fields={group.fields} />
                  </div>
                ))}
              </OpenedTarget>
            );
          })}
        </ul>
      ) : null}
    </section>
  );
}

const REMOVED_BY: Record<SessionEnd, string> = {
  idle: `${OPERATOR_SESSION_IDLE_MINUTES}분 동안 활동이 없어 접속이 끝나 열람 결과를 화면에서 지웠습니다.`,
  absolute: `로그인한 지 ${OPERATOR_SESSION_MAX_HOURS}시간이 지나 접속이 끝나 열람 결과를 화면에서 지웠습니다.`,
  closed: '접속이 끝나 열람 결과를 화면에서 지웠습니다.',
};

/** What stands where the result was after the session ended: the values are gone, and why. */
export function RemovedDisclosure({
  end,
  headingRef,
}: {
  readonly end: SessionEnd;
  readonly headingRef?: Ref<HTMLHeadingElement>;
}) {
  return (
    <section
      aria-labelledby="retention-removed-heading"
      className="flex min-w-0 flex-col gap-2 rounded-card border border-stroke-warning bg-layer-default px-card py-4"
    >
      <h2
        ref={headingRef}
        id="retention-removed-heading"
        tabIndex={-1}
        className="rounded-control text-title-2 font-semibold text-fg-neutral focus-ring"
      >
        열람 결과를 지웠습니다
      </h2>
      <p className="text-body text-fg-description">
        {REMOVED_BY[end]} 이미 연 요청이라 다시 보려면 새로 요청하세요.
      </p>
    </section>
  );
}
