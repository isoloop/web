// The query box's input (M9 A4b, decisions 4 and 90): a text field that
// compiles as you type and shows the first problem under it, with the part
// of the text it's about marked. Only a valid plan is published on `query`,
// with a fresh `planId`, once typing pauses for `PUBLISH_AFTER_MS`. The
// field is uncontrolled: in an isolate the page holds what was typed, and
// the component only reads it from each `input` event. On the main thread a
// composition in progress, as with an IME, counts as typing (isoloop/web#442);
// an isolate isn't told of one. An editor that
// restarted fills it with the query the output follows (isoloop/web#539).
import type { Query } from 'editor-contracts';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { QueryError } from './parse.ts';
import { PUBLISH_AFTER_MS, queryPublisher, type PublishedPlan } from './publish.ts';

/** What the query box says, for the maintainer's review in one place. The errors are the parser's. */
export const QUERY_TEXT = {
  label: 'Query',
  placeholder: 'level=error | count by service',
} as const;

const ERROR_ID = 'query-error';

/**
 * Puts a plan on `query`, under the compacted topic's one key. The isolate
 * adds the text it was typed as, to read back after a restart; elsewhere
 * nothing reads it.
 */
export type PublishQuery = (value: PublishedPlan, text: string) => Promise<void>;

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

/**
 * @param compositions The field's composition events reach the editor: on the
 *   main thread only, since the page forwards none to an isolate.
 * @param saved The newest record on `query`, where the editor can restart
 *   and reads it back: the box shows its text until something is typed.
 */
export function QueryBox({
  publish,
  saved,
  compositions = false,
}: {
  publish: PublishQuery;
  saved?: Query | undefined;
  compositions?: boolean;
}) {
  const [shown, setShown] = useState<{ text: string; error?: QueryError }>({ text: '' });
  const [planId, setPlanId] = useState<string>();
  const [failed, setFailed] = useState(false);
  const [restored, setRestored] = useState<string>();
  const publisher = useMemo(
    () =>
      queryPublisher(PUBLISH_AFTER_MS, (value, typed) => {
        const sent = publish(value, typed);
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
  const field = useRef<HTMLInputElement>(null);
  const composing = useRef(false);
  const typed = (text: string): void => {
    const result = publisher.update(text, composing.current);
    setShown(result.ok ? { text } : { text, error: result.error });
  };
  // The pause starts when the composition ends, whether the browser sends its
  // last `input` event before or after that.
  useEffect(() => {
    const input = field.current;
    if (!compositions || !input) return undefined;
    const start = (): void => {
      composing.current = true;
      publisher.stop();
    };
    const end = (): void => {
      composing.current = false;
      typed(input.value);
    };
    input.addEventListener('compositionstart', start);
    input.addEventListener('compositionend', end);
    return () => {
      input.removeEventListener('compositionstart', start);
      input.removeEventListener('compositionend', end);
    };
  }, [compositions, publisher]);
  // A bus restart takes the record away for a moment: the box keeps what it has.
  useEffect(() => {
    if (saved?.text === undefined) return;
    const { text: savedText, ...plan } = saved;
    if (!publisher.restore(plan)) return;
    setRestored(savedText);
    setPlanId(saved.planId);
  }, [publisher, saved]);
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
          ref={field}
          type="text"
          name="query"
          autocomplete="off"
          placeholder={QUERY_TEXT.placeholder}
          // The default, not the value: the browser drops it once the user has typed.
          defaultValue={restored}
          aria-invalid={error ? 'true' : undefined}
          aria-describedby={error ? ERROR_ID : undefined}
          onInput={(e) => typed(e.currentTarget.value)}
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
