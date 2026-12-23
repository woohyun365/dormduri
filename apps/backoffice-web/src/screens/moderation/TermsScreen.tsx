'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type {
  ModerationTerm,
  ModerationTermListResponse,
  ModerationTermWriteResponse,
  NicknameRecheckResponse,
} from '@repo/shared/backoffice';
import { postBff } from '@/client/bff-client';
import { withReauthentication } from '@/client/passkeys';
import { Button } from '@/ui/Button';
import { Card } from '@/ui/Card';
import { EmptyState } from '@/ui/EmptyState';
import { SelectField, TextField } from '@/ui/fields';
import { formatKstShort } from '@/ui/format';
import { Icon } from '@/ui/icons';
import { Notice } from '@/ui/Notice';
import { PageHeader } from '@/ui/PageHeader';
import { success, useFailure, type ResultMessage } from '@/ui/result-message';
import { StatusBadge } from '@/ui/status';
import { TableRegion, TD, TH } from '@/ui/table';
import { TimeText } from '@/ui/text';
import { TextLink } from '@/ui/TextLink';
import {
  TERM_CATEGORY_LABELS,
  TERM_MATCH_LABELS,
  TERM_SOURCE_LABELS,
  TERM_SURFACE_LABELS,
} from './moderation-labels';
import { recheckText } from './recheck-text';
import { TermDrawer, type TermWrite } from './TermDrawer';
import { TERM_TEXT_INPUT, termListHref, type TermAddress } from './term-address';

const FILTERS = [
  { name: 'category', label: '분류', options: TERM_CATEGORY_LABELS },
  { name: 'surface', label: '막는 곳', options: TERM_SURFACE_LABELS },
  { name: 'source', label: '출처', options: TERM_SOURCE_LABELS },
  { name: 'active', label: '사용', options: { true: '사용', false: '사용 안 함' } },
] as const;

/**
 * 금칙어 사전: the words refused in member text and nicknames. Operators change only the words they added; the default words
 * come with a release. A write needs a passkey and checks every nickname again.
 */
export function TermsScreen({
  list,
  address,
}: {
  readonly list: ModerationTermListResponse;
  readonly address: TermAddress;
}) {
  const router = useRouter();
  const failure = useFailure();
  const [editing, setEditing] = useState<ModerationTerm | 'new' | null>(null);
  const [pending, setPending] = useState(false);
  const [drawerFailure, setDrawerFailure] = useState<ResultMessage | null>(null);
  const [message, setMessage] = useState<ResultMessage | null>(null);
  const [unchecked, setUnchecked] = useState(false);
  const resultRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (message) resultRef.current?.focus();
  }, [message]);

  function filter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    router.push(termListHref(Object.fromEntries(new FormData(event.currentTarget)) as TermAddress));
  }

  async function save(write: TermWrite) {
    setPending(true);
    setDrawerFailure(null);
    const path =
      write.kind === 'create'
        ? ('/api/moderation/terms' as const)
        : (`/api/moderation/terms/${write.id}` as const);
    const result = await withReauthentication(() =>
      postBff<ModerationTermWriteResponse>(path, write.body),
    );
    setPending(false);
    if (!result.ok) return setDrawerFailure(failure(result.code));
    const { recheck } = result.data;
    setEditing(null);
    setUnchecked(recheck === null);
    setMessage(
      recheck
        ? success(`저장했습니다. ${recheckText(recheck)}`)
        : { tone: 'warning', role: 'alert', text: '저장했지만 닉네임을 다시 검사하지 못했습니다.' },
    );
    router.refresh();
  }

  async function recheck() {
    setPending(true);
    const result = await postBff<NicknameRecheckResponse>(
      '/api/moderation/nickname-reviews/recheck',
    );
    setPending(false);
    if (!result.ok) return setMessage(failure(result.code));
    setUnchecked(false);
    setMessage(success(recheckText(result.data.recheck)));
  }

  const filtered = Object.values(address).some(Boolean);
  return (
    <>
      <PageHeader
        title="금칙어 사전"
        meta="닉네임과 소개글에서 막는 말입니다. 기본 사전의 말은 배포로만 바뀝니다."
        actions={
          <Button
            onClick={() => {
              setDrawerFailure(null);
              setEditing('new');
            }}
          >
            <Icon name="plus" className="size-4" />
            금칙어 추가
          </Button>
        }
      />
      {message ? (
        <Notice tone={message.tone} role={message.role} focusRef={resultRef}>
          <span className="flex flex-wrap items-center gap-3">
            {message.text}
            {unchecked ? (
              <Button tone="secondary" size="sm" disabled={pending} onClick={() => void recheck()}>
                {pending ? '검사하는 중' : '다시 검사'}
              </Button>
            ) : null}
          </span>
        </Notice>
      ) : null}
      <Card id="term-filter">
        <form
          // Another address fills the filter again.
          key={termListHref(address)}
          aria-label="금칙어 거르기"
          className="grid items-end gap-4 sm:grid-cols-2 xl:grid-cols-6"
          onSubmit={filter}
        >
          <TextField
            id="term-filter-text"
            name="text"
            label="말"
            defaultValue={address.text}
            autoComplete="off"
            {...TERM_TEXT_INPUT}
          />
          {FILTERS.map((item) => (
            <SelectField
              key={item.name}
              id={`term-filter-${item.name}`}
              name={item.name}
              label={item.label}
              defaultValue={address[item.name] ?? ''}
            >
              <option value="">모두</option>
              {Object.entries(item.options).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </SelectField>
          ))}
          <Button type="submit" tone="secondary" className="justify-self-start">
            거르기
          </Button>
        </form>
      </Card>
      {list.terms.length === 0 ? (
        <EmptyState
          icon="words"
          title={filtered ? '이 조건의 말이 없습니다.' : '사전에 말이 없습니다.'}
          action={
            filtered ? (
              <TextLink href="/moderation/terms" className="text-body">
                모두 보기
              </TextLink>
            ) : null
          }
        />
      ) : (
        <Card id="terms" flush>
          <TableRegion label="금칙어 목록">
            <table className="w-full min-w-200 border-t border-stroke-subtle lg:max-xl:min-w-0">
              <thead>
                <tr>
                  {['말', '분류', '비교 방식', '막는 곳', '출처', '사용', '고친 때(KST)'].map(
                    (label) => (
                      <th key={label} scope="col" className={TH}>
                        {label}
                      </th>
                    ),
                  )}
                  <th scope="col" className={TH}>
                    <span className="sr-only">작업</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stroke-row">
                {list.terms.map((term) => (
                  <tr key={term.id}>
                    <td className={`${TD} min-w-28 font-semibold wrap-anywhere`}>{term.term}</td>
                    <td className={TD}>{TERM_CATEGORY_LABELS[term.category]}</td>
                    <td className={TD}>{TERM_MATCH_LABELS[term.matchMode]}</td>
                    <td className={TD}>{TERM_SURFACE_LABELS[term.surface]}</td>
                    <td className={TD}>{TERM_SOURCE_LABELS[term.source]}</td>
                    <td className={TD}>
                      <StatusBadge meaning={term.isActive ? 'success' : 'pending'}>
                        {term.isActive ? '사용' : '사용 안 함'}
                      </StatusBadge>
                    </td>
                    <td className={`${TD} tabular-nums`}>
                      <TimeText text={formatKstShort(term.updatedAt)} />
                    </td>
                    <td className={`${TD} text-right`}>
                      {term.source === 'OPERATIONS' ? (
                        <Button
                          tone="secondary"
                          size="sm"
                          aria-label={`${term.term} 고치기`}
                          onClick={() => {
                            setDrawerFailure(null);
                            setEditing(term);
                          }}
                        >
                          고치기
                        </Button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableRegion>
          {list.nextPage ? (
            <div className="border-t border-stroke-subtle px-card py-3">
              <TextLink href={termListHref(address, list.nextPage)} className="text-body">
                다음 목록
              </TextLink>
            </div>
          ) : null}
        </Card>
      )}
      {editing ? (
        <TermDrawer
          term={editing === 'new' ? null : editing}
          pending={pending}
          failure={drawerFailure}
          onSave={(write) => void save(write)}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </>
  );
}
