'use client';

import { useState, type FormEvent } from 'react';
import type {
  BackofficeCodeMailLookupResponse,
  BackofficeUserDetailResponse,
  BackofficeViewPurpose,
} from '@repo/shared/backoffice';
import { postBff } from '@/client/bff-client';
import { shownSessionEnd, useSessionEnd } from '@/client/session-end';
import { Button } from '@/ui/Button';
import { Card } from '@/ui/Card';
import { EmptyState } from '@/ui/EmptyState';
import { SelectField, TextField } from '@/ui/fields';
import { Notice } from '@/ui/Notice';
import { PageHeader } from '@/ui/PageHeader';
import { useFailure, type ResultMessage } from '@/ui/result-message';
import { CodeMailRecords } from './CodeMailRecords';
import { PURPOSE_LABELS } from './member-labels';
import { MemberDetail } from './MemberDetail';

type LookupKind = 'email' | 'nickname' | 'code-mail';
const LOOKUP_KINDS: readonly { value: LookupKind; label: string; hint: string }[] = [
  {
    value: 'email',
    label: '학교 email',
    hint: '가입할 때 쓴 학교 email 전체입니다.',
  },
  { value: 'nickname', label: '닉네임', hint: '지금 쓰는 닉네임 전체입니다.' },
  {
    value: 'code-mail',
    label: '코드 메일 받은 주소',
    hint: '회원이 아니어도 그 주소로 보낸 코드 메일을 봅니다. 복구 email도 여기서 찾습니다.',
  },
];

type Found =
  | {
      readonly kind: 'member';
      readonly detail: BackofficeUserDetailResponse;
      readonly purpose: BackofficeViewPurpose;
    }
  | { readonly kind: 'code-mail'; readonly codeMail: BackofficeCodeMailLookupResponse }
  | { readonly kind: 'nothing' };

/**
 * 회원 찾기 (operator-access.md OA-R12): one member by the whole school email or nickname, or the code mails of one address.
 * Every lookup is recorded as a view, so nothing is looked up until the operator asks, and the found member shows here
 * instead of on another page, which would record a second view. The value and the result stay in this component (no URL, no
 * storage) and go away when the session ends.
 */
export function MemberSearchScreen({
  canEndSessions,
  canGrantAcademicChange,
  canDecideSanctions,
  canDecideAppeals,
  canEnforceNickname,
}: {
  readonly canEndSessions: boolean;
  readonly canGrantAcademicChange: boolean;
  readonly canDecideSanctions: boolean;
  readonly canDecideAppeals: boolean;
  readonly canEnforceNickname: boolean;
}) {
  const failure = useFailure();
  const ended = useSessionEnd();
  const [kind, setKind] = useState<LookupKind>('email');
  const [pending, setPending] = useState(false);
  const [found, setFound] = useState<Found | null>(null);
  const [lookupFailure, setLookupFailure] = useState<ResultMessage | null>(null);
  const [removed, setRemoved] = useState(false);
  const [formKey, setFormKey] = useState(0);
  const [wasEnded, setWasEnded] = useState(ended !== null);
  // Once removed, the values are out of the state: later activity does not bring them back.
  if (wasEnded !== (ended !== null)) {
    setWasEnded(ended !== null);
    if (ended) {
      setRemoved(found !== null || pending);
      setFound(null);
      setLookupFailure(null);
      setFormKey((now) => now + 1);
    }
  }
  const chosen = LOOKUP_KINDS.find((option) => option.value === kind)!;
  const closed = pending || ended !== null;

  async function lookUp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const value = String(form.get('lookup') ?? '').trim();
    const purpose = form.get('purpose') as BackofficeViewPurpose;
    setPending(true);
    // The last result goes first: it must not read as the answer to this lookup.
    setFound(null);
    setRemoved(false);
    setLookupFailure(null);
    const result =
      kind === 'code-mail'
        ? await postBff<BackofficeCodeMailLookupResponse>('/api/users/code-mail-lookup', {
            email: value,
            purpose,
          })
        : await postBff<BackofficeUserDetailResponse>('/api/users/lookup', {
            [kind]: value,
            purpose,
          });
    setPending(false);
    // An answer that comes after the session ended is not shown.
    if (shownSessionEnd()) return;
    setRemoved(false);
    if (!result.ok) {
      if (result.code === 'not_found') return setFound({ kind: 'nothing' });
      return setLookupFailure(failure(result.code));
    }
    setFound(
      'user' in result.data
        ? { kind: 'member', detail: result.data, purpose }
        : { kind: 'code-mail', codeMail: result.data },
    );
  }

  return (
    <>
      <PageHeader title="회원 찾기" meta="회원 한 명의 계정과 기록을 찾아 봅니다." />
      <Card id="member-lookup" title="찾기">
        <form
          key={formKey}
          aria-label="회원 찾기"
          className="flex flex-col gap-4"
          onSubmit={(event) => void lookUp(event)}
        >
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <SelectField
              id="member-lookup-kind"
              label="찾을 값"
              value={kind}
              disabled={closed}
              onChange={(event) => setKind(event.target.value as LookupKind)}
            >
              {LOOKUP_KINDS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </SelectField>
            <TextField
              // Another kind of value starts empty.
              key={kind}
              id="member-lookup-value"
              name="lookup"
              type={kind === 'nickname' ? 'text' : 'email'}
              label={chosen.label}
              hint={chosen.hint}
              autoComplete="off"
              spellCheck={false}
              required
              readOnly={closed}
              maxLength={kind === 'nickname' ? 40 : 254}
            />
            <SelectField
              id="member-lookup-purpose"
              name="purpose"
              label="열람 목적"
              required
              defaultValue=""
              disabled={closed}
            >
              <option value="" disabled>
                목적을 고르세요
              </option>
              {Object.entries(PURPOSE_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </SelectField>
          </div>
          <p className="text-caption text-fg-description">
            값이 전부 같아야 찾습니다. 찾을 때마다 목적과 함께 감사 기록에 남습니다.
          </p>
          {lookupFailure ? (
            <Notice tone={lookupFailure.tone} role={lookupFailure.role}>
              {lookupFailure.text}
            </Notice>
          ) : null}
          <Button type="submit" className="self-start" disabled={closed}>
            {pending ? '찾는 중' : '찾기'}
          </Button>
        </form>
      </Card>
      {/* The answers are read out as they arrive; the region stays mounted for that. */}
      <div role="status" className="sr-only">
        {pending ? '찾는 중입니다.' : ''}
        {found?.kind === 'member' ? '회원을 찾았습니다.' : ''}
        {found?.kind === 'code-mail' ? '코드 메일 기록을 찾았습니다.' : ''}
      </div>
      {removed ? (
        <Notice tone="info" role="status">
          접속이 끝나 찾은 결과를 지웠습니다. 다시 로그인한 뒤 찾으세요.
        </Notice>
      ) : null}
      {found?.kind === 'nothing' ? (
        <EmptyState icon="search" title="찾은 회원이 없습니다.">
          값이 정확한지 확인하세요. 찾은 기록은 감사에 남았습니다.
        </EmptyState>
      ) : null}
      {found?.kind === 'member' ? (
        <MemberDetail
          key={found.detail.user.id}
          detail={found.detail}
          purpose={found.purpose}
          canEndSessions={canEndSessions}
          canGrantAcademicChange={canGrantAcademicChange}
          canDecideSanctions={canDecideSanctions}
          canDecideAppeals={canDecideAppeals}
          canEnforceNickname={canEnforceNickname}
        />
      ) : null}
      {found?.kind === 'code-mail' ? <CodeMailRecords codeMail={found.codeMail} /> : null}
    </>
  );
}
