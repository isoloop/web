// The error list (M9 A5b): the lines that aren't records, from
// `parse.errors`, one entry per line (errors.ts, decision 81). It lists the
// first SHOWN_ERRORS lines of the file; the count of all of them is the
// summary's, from `parse.stats`. When the summary counts more than the list
// has seen, the topic no longer holds the file's first errors (it keeps the
// last 1,000), and the list says so rather than "No errors" or "The first".
import type { LineError } from 'editor-contracts';
import { SHOWN_ERRORS } from './errors.ts';

/** What the list says, for the maintainer's review in one place. */
export const ERROR_TEXT = {
  title: 'Errors',
  none: 'No errors',
  reasons: {
    invalid_json: 'not valid JSON',
    not_an_object: 'valid JSON, but not an object',
  },
  line: (line: number) => `Line ${line.toLocaleString('en')}`,
  first: (total: number) =>
    `The first ${SHOWN_ERRORS} of ${total.toLocaleString('en')} lines with errors.`,
  missed: 'This list started after these errors were reported, so it doesn’t show them.',
} as const;

export type ErrorListProps = {
  /** One per line, in line order. */
  errors: readonly LineError[];
  /** All the lines with errors, from the summary's count, when known. */
  total: number | undefined;
  /** Distinct lines with errors the list has seen for the file. */
  seen: number;
};

export function ErrorList({ errors, total, seen }: ErrorListProps) {
  const missed = total !== undefined && total > seen;
  return (
    <section
      class="panel"
      data-panel="errors"
      data-shown={errors.length}
      data-missed={missed ? '' : undefined}
    >
      <h3>{ERROR_TEXT.title}</h3>
      {missed && <p class="panel-note">{ERROR_TEXT.missed}</p>}
      {errors.length === 0 ? (
        !missed && <p>{ERROR_TEXT.none}</p>
      ) : (
        <ol class="panel-errors">
          {errors.map((error) => (
            <li key={error.line} data-error-line={error.line} data-reason={error.reason}>
              {ERROR_TEXT.line(error.line)}: {ERROR_TEXT.reasons[error.reason]}
            </li>
          ))}
        </ol>
      )}
      {!missed && total !== undefined && total > errors.length && errors.length >= SHOWN_ERRORS && (
        <p class="panel-note">{ERROR_TEXT.first(total)}</p>
      )}
    </section>
  );
}
