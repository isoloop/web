// The error list (M9 A5b): the lines that aren't records, from
// `parse.errors`, one entry per line (errors.ts, decision 81). It lists the
// first SHOWN_ERRORS lines of the file; the count of all of them is the
// summary's, from `parse.stats`.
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
} as const;

export type ErrorListProps = {
  /** One per line, in line order. */
  errors: readonly LineError[];
  /** All the lines with errors, from the summary's count, when known. */
  total: number | undefined;
};

export function ErrorList({ errors, total }: ErrorListProps) {
  return (
    <section class="panel" data-panel="errors" data-shown={errors.length}>
      <h3>{ERROR_TEXT.title}</h3>
      {errors.length === 0 ? (
        <p>{ERROR_TEXT.none}</p>
      ) : (
        <ol class="panel-errors">
          {errors.map((error) => (
            <li key={error.line} data-error-line={error.line} data-reason={error.reason}>
              {ERROR_TEXT.line(error.line)}: {ERROR_TEXT.reasons[error.reason]}
            </li>
          ))}
        </ol>
      )}
      {total !== undefined && total > errors.length && errors.length >= SHOWN_ERRORS && (
        <p class="panel-note">{ERROR_TEXT.first(total)}</p>
      )}
    </section>
  );
}
