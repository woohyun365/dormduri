import type {
  RetentionCaseReason,
  RetentionLookupResponse,
  RetentionVaultObjectLookupResponse,
} from '@repo/shared/backoffice';
import { Button } from '@/ui/Button';
import { formatKstShort, shortId } from '@/ui/format';
import { RETAINED_VAULT_TARGET_LABELS, RETENTION_CASE_REASON_LABELS } from '@/ui/labels';
import { TableRegion, TD, TH } from '@/ui/table';
import { TimeText } from '@/ui/text';

type Identity = RetentionLookupResponse['identities'][number];
type VaultObject = RetentionVaultObjectLookupResponse['objects'][number];

/** The kind the API cannot open yet: it is found, so its hold is seen, and not chosen. */
const NOT_OPENABLE = 'CHAT_MESSAGE_SEGMENT';

function reasons(codes: readonly RetentionCaseReason[]): string {
  return codes.length ? codes.map((code) => RETENTION_CASE_REASON_LABELS[code]).join(', ') : '—';
}

/** No deadline while a hold without an end keeps the target. */
function Deadline({ at }: { readonly at: string | null }) {
  return at ? <TimeText text={formatKstShort(at)} /> : <>끝 없음</>;
}

function Pick({
  name,
  checked,
  disabled,
  onChange,
}: {
  readonly name: string;
  readonly checked: boolean;
  readonly disabled: boolean;
  readonly onChange: (on: boolean) => void;
}) {
  return (
    <input
      type="checkbox"
      aria-label={`${name} 고르기`}
      checked={checked}
      disabled={disabled}
      onChange={(event) => onChange(event.target.checked)}
      className="size-4 focus-ring"
    />
  );
}

/** Retained identities a lookup found. The whole id shows: it is what a later lookup by id takes. */
export function IdentityTable({
  identities,
  picked,
  browsed,
  disabled,
  onPick,
  onBrowse,
}: {
  readonly identities: readonly Identity[];
  readonly picked: readonly string[];
  readonly browsed: string | null;
  readonly disabled: boolean;
  readonly onPick: (id: string, on: boolean) => void;
  readonly onBrowse: (id: string) => void;
}) {
  return (
    <TableRegion label="식별 정보 표">
      <table className="w-full">
        <thead>
          <tr>
            <th scope="col" className={TH}>
              <span className="sr-only">고르기</span>
            </th>
            <th scope="col" className={TH}>
              식별 정보 id
            </th>
            <th scope="col" className={TH}>
              탈퇴 시각 (KST)
            </th>
            <th scope="col" className={TH}>
              보존 기한 (KST)
            </th>
            <th scope="col" className={TH}>
              보존 사유
            </th>
            <th scope="col" className={TH}>
              <span className="sr-only">보관 기록</span>
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-stroke-row">
          {identities.map((identity) => {
            const id = identity.retainedIdentityId;
            return (
              <tr key={id} className={id === browsed ? 'bg-layer-selected' : undefined}>
                <td className={TD}>
                  <Pick
                    name={`식별 정보 ${shortId(id)}`}
                    checked={picked.includes(id)}
                    disabled={disabled}
                    onChange={(on) => onPick(id, on)}
                  />
                </td>
                <td className={`${TD} font-code tabular-nums`}>{id}</td>
                <td className={`${TD} tabular-nums`}>
                  <TimeText text={formatKstShort(identity.deletedAt)} />
                </td>
                <td className={`${TD} tabular-nums`}>
                  <Deadline at={identity.disposeAfter} />
                </td>
                <td className={TD}>{reasons(identity.activeHoldReasons)}</td>
                <td className={`${TD} text-right`}>
                  <Button
                    tone="secondary"
                    size="sm"
                    disabled={disabled}
                    aria-label={`식별 정보 ${shortId(id)}의 보관 기록 보기`}
                    onClick={() => onBrowse(id)}
                  >
                    보관 기록 보기
                  </Button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </TableRegion>
  );
}

/** Vault objects a lookup found, newest first. */
export function VaultObjectTable({
  objects,
  picked,
  disabled,
  onPick,
}: {
  readonly objects: readonly VaultObject[];
  readonly picked: readonly string[];
  readonly disabled: boolean;
  readonly onPick: (object: VaultObject, on: boolean) => void;
}) {
  const blocked = objects.some((object) => object.target === NOT_OPENABLE);
  return (
    <>
      <TableRegion label="보관 기록 표">
        <table className="w-full">
          <thead>
            <tr>
              <th scope="col" className={TH}>
                <span className="sr-only">고르기</span>
              </th>
              <th scope="col" className={TH}>
                보관 기록 id
              </th>
              <th scope="col" className={TH}>
                종류
              </th>
              <th scope="col" className={TH}>
                보관 시각 (KST)
              </th>
              <th scope="col" className={TH}>
                보존 기한 (KST)
              </th>
              <th scope="col" className={TH}>
                보존 사유
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stroke-row">
            {objects.map((object) => {
              const id = object.retainedVaultObjectId;
              return (
                <tr key={id}>
                  <td className={TD}>
                    <Pick
                      name={`보관 기록 ${shortId(id)}`}
                      checked={picked.includes(id)}
                      disabled={disabled || object.target === NOT_OPENABLE}
                      onChange={(on) => onPick(object, on)}
                    />
                  </td>
                  <td className={`${TD} font-code tabular-nums`}>{id}</td>
                  <td className={TD}>{RETAINED_VAULT_TARGET_LABELS[object.target]}</td>
                  <td className={`${TD} tabular-nums`}>
                    <TimeText text={formatKstShort(object.retainedAt)} />
                  </td>
                  <td className={`${TD} tabular-nums`}>
                    <Deadline at={object.disposeAfter} />
                  </td>
                  <td className={TD}>{reasons(object.activeHoldReasons)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableRegion>
      {blocked ? (
        <p className="text-caption text-fg-description">
          채팅 대화 묶음은 아직 열 수 없어 고를 수 없습니다.
        </p>
      ) : null}
    </>
  );
}
