'use client';

import type { Route } from 'next';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  RETENTION_DISCLOSURE_WINDOW_HOURS,
  type PageCursor,
  type RetainedVaultObjectTarget,
  type RetentionLookupRequest,
  type RetentionLookupResponse,
  type RetentionVaultObjectLookupRequest,
  type RetentionVaultObjectLookupResponse,
} from '@repo/shared/backoffice';
import { postBff } from '@/client/bff-client';
import { withReauthentication } from '@/client/passkeys';
import { Button } from '@/ui/Button';
import { Card } from '@/ui/Card';
import { EmptyState } from '@/ui/EmptyState';
import { SelectField, TextField } from '@/ui/fields';
import { shortId } from '@/ui/format';
import { RETAINED_VAULT_TARGET_LABELS } from '@/ui/labels';
import { Notice } from '@/ui/Notice';
import { PageHeader } from '@/ui/PageHeader';
import { success, useFailure, type ResultMessage } from '@/ui/result-message';
import { TextLink } from '@/ui/TextLink';
import { DisclosureRequestForm } from './DisclosureRequestForm';
import { IdentityTable, VaultObjectTable } from './LookupTables';
import { HoldRequestForm } from './HoldRequestForm';
import { NOTHING_PICKED, type PickedTargets } from './picked-targets';
import { PickedTargetsCard } from './PickedTargetsCard';

type Identity = RetentionLookupResponse['identities'][number];
type VaultObject = RetentionVaultObjectLookupResponse['objects'][number];
type LookupKind = 'email' | 'identity' | 'vault-object';

const LOOKUP_KINDS: readonly { value: LookupKind; label: string; field: string; hint: string }[] = [
  {
    value: 'email',
    label: '탈퇴 회원 이메일',
    field: '탈퇴 회원 이메일',
    hint: '탈퇴할 때 쓰던 학교 이메일입니다. 입력한 이메일은 기록에 남지 않습니다.',
  },
  {
    value: 'identity',
    label: '식별 정보 id',
    field: '식별 정보 id',
    hint: '앞서 찾은 식별 정보의 전체 id입니다.',
  },
  {
    value: 'vault-object',
    label: '보관 기록 id',
    field: '보관 기록 id',
    hint: '앞서 찾은 보관 기록의 전체 id입니다.',
  },
];

const NOTHING_FOUND = '찾은 보존 정보가 없습니다.';
const NOTHING_FOUND_REASON = '보존 기한이 지나 지웠거나 탈퇴 처리가 끝나지 않았을 수 있습니다.';

/** The vault objects on screen: of one identity and kind, page by page, or the one object an id named. */
type VaultResult = {
  readonly objects: readonly VaultObject[];
  readonly of: {
    readonly retainedIdentityId: string;
    readonly target: RetainedVaultObjectTarget;
  } | null;
  readonly nextPage: PageCursor | null;
};

/**
 * 대상 찾기 (operator-access OA-R11): finds a withdrawn member's retained identity by email or id, then the vault
 * objects it has by kind, and names the chosen targets in a request to open them. The results show ids, times and hold
 * reasons only. What is found is recorded, so nothing is looked up until the officer asks; the input and the results
 * stay in this component (no URL, no storage).
 */
export function RetentionLookupScreen({
  canExport,
  canHold = false,
}: {
  readonly canExport: boolean;
  readonly canHold?: boolean;
}) {
  const failure = useFailure();
  const [kind, setKind] = useState<LookupKind>('email');
  const [identities, setIdentities] = useState<readonly Identity[] | null>(null);
  const [browsed, setBrowsed] = useState<string | null>(null);
  const [vault, setVault] = useState<VaultResult | null>(null);
  const [picked, setPicked] = useState<PickedTargets>(NOTHING_PICKED);
  const [asking, setAsking] = useState<'open' | 'hold'>('open');
  const [pending, setPending] = useState<'lookup' | 'vault' | 'more' | null>(null);
  const [requesting, setRequesting] = useState(false);
  const [lookupFailure, setLookupFailure] = useState<ResultMessage | null>(null);
  const [vaultFailure, setVaultFailure] = useState<ResultMessage | null>(null);
  const [message, setMessage] = useState<(ResultMessage & { of: 'open' | 'hold' }) | null>(null);
  // A request that went out takes its form away: focus waits on the result (design guide ④).
  const resultRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (message) resultRef.current?.focus();
  }, [message]);
  const chosen = LOOKUP_KINDS.find((option) => option.value === kind)!;
  const busy = pending !== null;

  function lookUpVaultObjects(request: Omit<RetentionVaultObjectLookupRequest, 'limit'>) {
    return withReauthentication(() =>
      postBff<RetentionVaultObjectLookupResponse>('/api/retention/lookups/vault-objects', request),
    );
  }

  async function lookUp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = String(new FormData(event.currentTarget).get('lookup') ?? '').trim();
    setPending('lookup');
    setMessage(null);
    setLookupFailure(null);
    setVaultFailure(null);
    // The results of the last lookup go first: they must not read as the answer to this one.
    setIdentities(null);
    setBrowsed(null);
    setVault(null);
    if (kind === 'vault-object') {
      const result = await lookUpVaultObjects({ retainedVaultObjectId: value });
      setPending(null);
      if (!result.ok) return setLookupFailure(failure(result.code));
      return setVault({ objects: result.data.objects, of: null, nextPage: null });
    }
    const request: RetentionLookupRequest =
      kind === 'email' ? { email: value } : { retainedIdentityId: value };
    const result = await withReauthentication(() =>
      postBff<RetentionLookupResponse>('/api/retention/lookups/identities', request),
    );
    setPending(null);
    if (!result.ok) return setLookupFailure(failure(result.code));
    setIdentities(result.data.identities);
  }

  async function lookUpKind(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!browsed) return;
    const target = String(
      new FormData(event.currentTarget).get('target'),
    ) as RetainedVaultObjectTarget;
    const of = { retainedIdentityId: browsed, target };
    setPending('vault');
    setVaultFailure(null);
    setVault(null);
    const result = await lookUpVaultObjects(of);
    setPending(null);
    if (!result.ok) return setVaultFailure(failure(result.code));
    setVault({ objects: result.data.objects, of, nextPage: result.data.nextPage });
  }

  async function lookUpMore(shown: VaultResult) {
    if (!shown.of || !shown.nextPage) return;
    setPending('more');
    setVaultFailure(null);
    const result = await lookUpVaultObjects({ ...shown.of, ...shown.nextPage });
    setPending(null);
    if (!result.ok) return setVaultFailure(failure(result.code));
    setVault({
      objects: [...shown.objects, ...result.data.objects],
      of: shown.of,
      nextPage: result.data.nextPage,
    });
  }

  function pickIdentity(id: string, on: boolean) {
    const found = identities?.find((identity) => identity.retainedIdentityId === id);
    setPicked((now) => ({
      ...now,
      disposeAfter: { ...now.disposeAfter, [id]: found?.disposeAfter ?? null },
      identities: on ? [...now.identities, id] : now.identities.filter((other) => other !== id),
    }));
  }

  function pickVaultObject(object: VaultObject, on: boolean) {
    const id = object.retainedVaultObjectId;
    setPicked((now) => ({
      ...now,
      disposeAfter: { ...now.disposeAfter, [id]: object.disposeAfter },
      vaultObjects: on
        ? [...now.vaultObjects, { id, target: object.target }]
        : now.vaultObjects.filter((other) => other.id !== id),
    }));
  }

  const choice = canHold ? (
    <fieldset className="flex flex-col gap-2">
      <legend className="text-label font-semibold text-fg-label">무엇을 요청할까요?</legend>
      <div className="flex flex-wrap gap-x-6 gap-y-2 pt-1.5">
        {(
          [
            ['open', '열람'],
            ['hold', '보존 걸기'],
          ] as const
        ).map(([value, label]) => (
          <label key={value} className="flex items-center gap-2 text-body text-fg-label">
            <input
              type="radio"
              name="retention-asking"
              checked={asking === value}
              disabled={requesting}
              onChange={() => setAsking(value)}
              className="size-4 focus-ring"
            />
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  ) : null;

  function requested(of: 'open' | 'hold', text: string) {
    setPicked(NOTHING_PICKED);
    setMessage({ ...success(text), of });
  }

  return (
    <>
      <PageHeader title="대상 찾기" />
      <Card id="retention-lookup" title="찾기">
        <form aria-label="대상 찾기" className="flex flex-col gap-4" onSubmit={lookUp}>
          <div className="grid gap-4 sm:grid-cols-2">
            <SelectField
              id="retention-lookup-kind"
              label="찾을 값"
              value={kind}
              disabled={busy}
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
              id="retention-lookup-value"
              name="lookup"
              type={kind === 'email' ? 'email' : 'text'}
              label={chosen.field}
              hint={chosen.hint}
              autoComplete="off"
              spellCheck={false}
              required
              maxLength={254}
            />
          </div>
          <p className="text-caption text-fg-description">찾은 대상은 감사 기록에 남습니다.</p>
          {lookupFailure ? (
            <Notice tone={lookupFailure.tone} role={lookupFailure.role}>
              {lookupFailure.text}
            </Notice>
          ) : null}
          <Button type="submit" className="self-start" disabled={busy}>
            {pending === 'lookup' ? '찾는 중' : '찾기'}
          </Button>
        </form>
      </Card>
      {/* The answers are read out as they arrive; the region stays mounted for that. */}
      <div role="status" className="sr-only">
        {pending ? '찾는 중입니다.' : ''}
        {!pending && identities ? `식별 정보 ${identities.length}건을 찾았습니다.` : ''}
        {!pending && vault ? `보관 기록 ${vault.objects.length}건이 보입니다.` : ''}
      </div>
      {identities ? (
        <Card id="retention-identities" title="식별 정보" flush={identities.length > 0}>
          {identities.length ? (
            <IdentityTable
              identities={identities}
              picked={picked.identities}
              browsed={browsed}
              disabled={busy}
              onPick={pickIdentity}
              onBrowse={(id) => {
                setBrowsed(id);
                setVault(null);
                setVaultFailure(null);
              }}
            />
          ) : (
            <EmptyState icon="search" title={NOTHING_FOUND}>
              {NOTHING_FOUND_REASON}
            </EmptyState>
          )}
        </Card>
      ) : null}
      {browsed || vault ? (
        <Card
          id="retention-vault"
          title={browsed ? `보관 기록 · 식별 정보 ${shortId(browsed)}` : '보관 기록'}
        >
          {browsed ? (
            <form
              key={browsed}
              aria-label="보관 기록 찾기"
              className="flex flex-wrap items-end gap-3"
              onSubmit={lookUpKind}
            >
              <SelectField id="retention-vault-target" name="target" label="종류" disabled={busy}>
                {Object.entries(RETAINED_VAULT_TARGET_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </SelectField>
              <Button type="submit" tone="secondary" disabled={busy}>
                {pending === 'vault' ? '찾는 중' : '보관 기록 찾기'}
              </Button>
            </form>
          ) : null}
          {vault?.objects.length ? (
            <VaultObjectTable
              objects={vault.objects}
              picked={picked.vaultObjects.map((object) => object.id)}
              disabled={busy}
              onPick={pickVaultObject}
            />
          ) : vault ? (
            <EmptyState icon="search" title={NOTHING_FOUND}>
              {NOTHING_FOUND_REASON}
            </EmptyState>
          ) : null}
          {vaultFailure ? (
            <Notice tone={vaultFailure.tone} role={vaultFailure.role}>
              {vaultFailure.text}
            </Notice>
          ) : null}
          {vault?.nextPage ? (
            <Button
              tone="secondary"
              className="self-start"
              disabled={busy}
              onClick={() => void lookUpMore(vault)}
            >
              {pending === 'more' ? '찾는 중' : '더 보기'}
            </Button>
          ) : null}
        </Card>
      ) : null}
      {picked.identities.length || picked.vaultObjects.length ? (
        <PickedTargetsCard
          title={asking === 'hold' ? '보존 요청' : '열람 요청'}
          picked={picked}
          pending={requesting}
          onClear={() => setPicked(NOTHING_PICKED)}
        >
          {choice}
          {asking === 'hold' ? (
            <HoldRequestForm
              picked={picked}
              pending={requesting}
              onPending={setRequesting}
              onRequested={() =>
                requested('hold', '보존 요청을 보냈습니다. 승인되면 바로 반영합니다.')
              }
            />
          ) : (
            <DisclosureRequestForm
              picked={picked}
              canExport={canExport}
              pending={requesting}
              onPending={setRequesting}
              onRequested={() =>
                requested(
                  'open',
                  `요청을 보냈습니다. 승인되면 ${RETENTION_DISCLOSURE_WINDOW_HOURS}시간 안에 한 번 열 수 있습니다.`,
                )
              }
            />
          )}
        </PickedTargetsCard>
      ) : null}
      {message ? (
        <Notice tone={message.tone} role={message.role} focusRef={resultRef}>
          {message.text}{' '}
          {message.of === 'hold' ? (
            <TextLink href={'/retention/holds?view=pending' as Route}>보존 요청 보기</TextLink>
          ) : (
            <TextLink href="/retention/requests">열람 요청 보기</TextLink>
          )}
        </Notice>
      ) : null}
    </>
  );
}
