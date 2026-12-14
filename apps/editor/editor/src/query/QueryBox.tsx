// The query box's input (M9 A4b, decisions 4 and 90): a text field that
// compiles as you type and shows the first problem under it, with the part
// of the text it's about marked. Only a valid plan is published on `query`,
// with a fresh `planId`, once typing pauses for `PUBLISH_AFTER_MS`. The
// field is uncontrolled: in an isolate the page holds what was typed, and
// the component only reads it from each `input` event.
import { useEffect, useMemo, useState } from 'preact/hooks';
import type { QueryError } from './parse.ts';
import { PUBLISH_AFTER_MS, queryPublisher, type PublishedPlan } from './publish.ts';

/** What the query box says, for the maintainer's review in one place. The errors are the parser's. */
export const QUERY_TEXT = {
  label: 'Query',
  placeholder: 'level=error | count by service',
} as const;

const ERROR_ID = 'query-error';

/** Puts a value on `query`, under the compacted topic's one key. */
export type PublishQuery = (value: PublishedPlan) => Promise<void>;

/**
 * The text with the error's stretch marked; a stretch at the very end marks
 * the place after it. A `span`, as an isolate's page has no `mark` element.
 */
function Marked({ text, error }: { text: string; error: QueryError }) {
  const { start, end } = error;
  return (
    <code class="query-text">
      {text.slice(0, start)}
      <span class="query-mark" data-at-end={start === end ? '' : undefined}>
        {start === end ? ' ' : text.slice(start, end)}
      </span>
      {text.slice(end)}
    </code>
  );
}

export function QueryBox({ publish }: { publish: PublishQuery }) {
  const [shown, setShown] = useState<{ text: string; error?: QueryError }>({ text: '' });
  const [planId, setPlanId] = useState<string>();
  const [failed, setFailed] = useState(false);
  const publisher = useMemo(
    () =>
      queryPublisher(PUBLISH_AFTER_MS, (value) => {
        const sent = publish(value);
        sent.then(
          () => {
            setPlanId(value.planId);
            setFailed(false);
          },
          () => setFailed(true),
        );
        return sent;
      }),
    [publish],
  );
  useEffect(() => publisher.stop, [publisher]);
  const { text, error } = shown;
  return (
    <div
      class="query"
      data-query=""
      data-state={error ? 'invalid' : 'valid'}
      data-plan={planId}
      data-publish-failed={failed ? '' : undefined}
    >
      <label>
        {QUERY_TEXT.label}{' '}
        <input
          type="text"
          name="query"
          autocomplete="off"
          placeholder={QUERY_TEXT.placeholder}
          aria-invalid={error ? 'true' : undefined}
          aria-describedby={error ? ERROR_ID : undefined}
          onInput={(e) => {
            const next = e.currentTarget.value;
            const result = publisher.update(next);
            setShown(result.ok ? { text: next } : { text: next, error: result.error });
          }}
        />
      </label>
      {error && (
        <p class="query-error" id={ERROR_ID} data-start={error.start} data-end={error.end}>
          <Marked text={text} error={error} /> <span>{error.message}</span>
        </p>
      )}
    </div>
  );
}
