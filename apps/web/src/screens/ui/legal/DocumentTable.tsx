import { Fragment, useId } from 'react';
import type { LegalDocumentSection } from '@repo/legal-contract';
import {
  isLegalLink,
  splitLegalName,
  toLegalLines,
  toLegalTableView,
  type LegalField,
  type LegalPair,
  type LegalTableGroup,
  type LegalTableRecord,
} from '../model/legalDocument';
import { legalDocumentCopy } from '../model/legalDocumentCopy';
import { ScrollRegion } from './ScrollRegion';

type Table = Extract<LegalDocumentSection, { type: 'table' }>;

const sentence = 'break-keep wrap-anywhere';
const columnName = 'text-body-sm text-fg-muted';
// Rows under the caption: a strong line first, light lines between them.
const rows = 'divide-y divide-stroke-subtle border-t border-fg-neutral';

// A published table as names and values (Owner 2026-12-28, ui/model/legalDocument.ts): read down the page at every
// width, so nothing scrolls sideways on a phone. Every column name and cell of the version is there. A table of a shape
// the model does not know is drawn as the table it is.
export function DocumentTable({ table, narrow }: { table: Table; narrow: boolean }) {
  const captionId = useId();
  const view = toLegalTableView(table);
  if (view.kind === 'table') return <PlainTable table={table} captionId={captionId} />;
  const labelledBy = table.caption ? captionId : undefined;
  return (
    <div role={labelledBy && 'group'} aria-labelledby={labelledBy} className="mt-6 first:mt-0">
      {table.caption ? (
        <p id={captionId} className={`mb-2 text-body-lg font-bold ${sentence}`}>
          {table.caption}
        </p>
      ) : null}
      {view.kind === 'pairs' ? (
        <Pairs headers={view.headers} rows={view.rows} narrow={narrow} />
      ) : (
        <>
          <p className={`pb-1 ${columnName}`}>{view.nameHeader}</p>
          {view.kind === 'groups' ? (
            <Groups columns={view.columns} groups={view.groups} narrow={narrow} />
          ) : (
            <Records records={view.records} narrow={narrow} />
          )}
        </>
      )}
    </div>
  );
}

// A row of a name and its value: side by side from md, one over the other below it and in a narrow column.
const pairRow = (narrow: boolean) => (narrow ? '' : 'md:flex md:gap-6');
const pairName = (narrow: boolean) => (narrow ? '' : 'md:w-45 md:shrink-0');

function Pairs({
  headers: [nameHeader, valueHeader],
  rows: pairs,
  narrow,
}: {
  headers: [string, string];
  rows: LegalPair[];
  narrow: boolean;
}) {
  return (
    <>
      <p className={`flex gap-3 pb-1 ${columnName} ${pairRow(narrow)}`}>
        <span className={pairName(narrow)}>{nameHeader}</span> <span>{valueHeader}</span>
      </p>
      <dl className={rows}>
        {pairs.map(({ name, value }, index) => (
          <div key={index} className={`py-3.5 text-body-lg ${pairRow(narrow)}`}>
            <dt className={`font-bold ${pairName(narrow)} ${sentence}`}>{name}</dt>
            <dd className={`min-w-0 ${sentence}`}>
              <Value value={value} />
            </dd>
          </div>
        ))}
      </dl>
    </>
  );
}

function Records({ records, narrow }: { records: LegalTableRecord[]; narrow: boolean }) {
  return (
    <ul className={rows}>
      {records.map(({ name, fields }, index) => (
        <li key={index} className="py-5">
          <Name text={name} />
          <dl className="mt-3 space-y-2">
            {fields.map((field) => (
              <Field key={field.header} field={field} narrow={narrow} />
            ))}
          </dl>
        </li>
      ))}
    </ul>
  );
}

function Field({ field: { header, value }, narrow }: { field: LegalField; narrow: boolean }) {
  return (
    <div className={narrow ? '' : 'md:flex md:items-baseline md:gap-5'}>
      <dt className={`${columnName} ${sentence} ${narrow ? '' : 'md:w-32 md:shrink-0'}`}>
        {header}
      </dt>
      <dd className={`min-w-0 text-body-lg ${sentence}`}>
        <Value value={value} />
      </dd>
    </div>
  );
}

// The rows that stand under one name (a processor's sub-processors): what they share comes once under the name, the
// rest is a small table. On a phone a row is its first cell with the others on the line under it, and the column names
// stand over the rows the same way, so each says what it names. The roles keep it a table for a screen reader where its
// parts are no longer laid out as one.
function Groups({
  columns,
  groups,
  narrow,
}: {
  columns: string[];
  groups: LegalTableGroup[];
  narrow: boolean;
}) {
  const row = `block py-2.5 ${narrow ? '' : 'md:flex md:gap-4 md:py-2'}`;
  const wide = narrow ? '' : 'md:block md:min-w-0 md:flex-1';
  const first = `block ${wide}`;
  const other = `inline ${wide}`;
  const between = (at: number) =>
    at > 0 ? (
      <span aria-hidden="true" className={narrow ? '' : 'md:hidden'}>
        {' · '}
      </span>
    ) : null;
  return (
    <ul className={rows}>
      {groups.map(({ name, shared, rows: own }, index) => (
        <li key={index} className="py-5">
          <Name text={name} />
          {shared.length > 0 ? (
            <dl className="mt-1">
              {shared.map(({ header, value }) => (
                <div key={header} className="flex flex-wrap gap-x-3 text-body-sm">
                  <dt className="text-fg-muted">{header}</dt>
                  <dd className={`min-w-0 ${sentence}`}>
                    <Value value={value} />
                  </dd>
                </div>
              ))}
            </dl>
          ) : null}
          <table
            role="table"
            aria-label={name}
            className="mt-3 block w-full text-left text-body-sm"
          >
            <thead className="block">
              <tr role="row" className={`border-b border-stroke-subtle text-fg-muted ${row}`}>
                {columns.map((column, at) => (
                  <th
                    key={column}
                    role="columnheader"
                    scope="col"
                    className={`font-normal ${at === 0 ? first : other} ${sentence}`}
                  >
                    {between(at - 1)}
                    {column}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="block">
              {own.map(([head = '', ...others], rowIndex) => (
                <tr
                  key={rowIndex}
                  role="row"
                  className={`${rowIndex > 0 ? `border-t border-stroke-subtle ${narrow ? '' : 'md:border-t-0'}` : ''} ${row}`}
                >
                  <th role="rowheader" scope="row" className={`font-medium ${first} ${sentence}`}>
                    <Value value={head} />
                  </th>
                  {others.map((value, at) => (
                    <td
                      key={at}
                      // eslint-disable-next-line jsx-a11y/no-interactive-element-to-noninteractive-role -- the role a cell has, kept where it is not laid out as one.
                      role="cell"
                      className={`text-fg-muted ${narrow ? '' : 'md:text-fg-neutral'} ${other} ${sentence}`}
                    >
                      {between(at)}
                      <Value value={value} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </li>
      ))}
    </ul>
  );
}

function Name({ text }: { text: string }) {
  const { name, detail } = splitLegalName(text);
  return (
    <p className={sentence}>
      <span className="text-body-lg font-bold">{name}</span>
      {detail ? <span className="block text-body-sm text-fg-muted">{detail}</span> : null}
    </p>
  );
}

// A long address turns the line after a slash, not in the middle of a word.
function Value({ value }: { value: string }) {
  if (isLegalLink(value)) {
    return (
      <a
        href={value}
        target="_blank"
        rel="noopener noreferrer"
        className="text-fg-brand underline underline-offset-4 focus-visible:focus-ring"
      >
        {value.split(/(?<=\/)(?!\/)/u).map((part, index) => (
          <Fragment key={index}>
            {part}
            <wbr />
          </Fragment>
        ))}
        <span className="sr-only"> ({legalDocumentCopy.newTab})</span>
      </a>
    );
  }
  const lines = toLegalLines(value);
  if (lines.length === 1) return value;
  return lines.map((line, index) => (
    <span key={index} className="block">
      {line}
    </span>
  ));
}

function PlainTable({ table, captionId }: { table: Table; captionId: string }) {
  return (
    <ScrollRegion
      labelledBy={table.caption ? captionId : undefined}
      label={table.caption ? undefined : table.headers.join(', ')}
      className="mt-6 overflow-x-auto rounded-control border border-stroke-subtle focus-visible:focus-ring print:overflow-visible"
    >
      <table className="w-full border-collapse text-left text-body-sm">
        {table.caption && (
          <caption id={captionId} className="px-4 pt-3 pb-2 text-left font-bold">
            {table.caption}
          </caption>
        )}
        <thead className="bg-layer-basement">
          <tr>
            {table.headers.map((header, index) => (
              <th
                key={index}
                scope="col"
                className={`min-w-32 px-4 py-3 align-bottom font-bold ${sentence}`}
              >
                {header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((row, rowIndex) => (
            <tr key={rowIndex} className="border-t border-stroke-subtle">
              {row.map((cell, cellIndex) => (
                <td key={cellIndex} className={`min-w-32 px-4 py-3 align-top ${sentence}`}>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </ScrollRegion>
  );
}
