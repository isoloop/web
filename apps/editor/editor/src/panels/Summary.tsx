// The summary panel (M9 A5b): the counts on `parse.stats`, read with a
// watch, so it skips the values it can't keep up with and shows the newest.
// Each map keeps at most 256 keys of at most 64 UTF-16 code units; a count
// for any other key goes to the map's `other` count, which the panel shows
// (decision 72). The isolate editor's panel also shows how many stats values
// its reader handed it (decision 99, src/panels/shown.ts).
import type { Stats } from 'editor-contracts';

/** Keys shown per map, the largest counts first. */
export const SUMMARY_KEYS = 10;

/** What the panel says, for the maintainer's review in one place. */
export const SUMMARY_TEXT = {
  title: 'Summary',
  none: 'No counts yet',
  records: 'Records',
  errors: 'Errors',
  blank: 'Blank lines',
  maps: { byLevel: 'Levels', byService: 'Services', fields: 'Fields' },
  more: (n: number) => `and ${n.toLocaleString('en')} more`,
  shown: (n: number) => `Stats updates shown: ${n.toLocaleString('en')}`,
  other: 'Other',
  otherNote:
    'Each list keeps the first 256 distinct names in the file, and no name longer than 64 characters. Other counts every use of a name that isn’t kept.',
} as const;

const MAPS = ['byLevel', 'byService', 'fields'] as const;
const n = (count: number): string => count.toLocaleString('en');

/**
 * The stats values the isolate editor's reader handed it, for this file
 * (decision 99), whenever the isolate editor shows: 0 included.
 */
const ShownLine = ({ shown }: { shown: number | undefined }) =>
  shown === undefined ? null : <p data-stats-shown={shown}>{SUMMARY_TEXT.shown(shown)}</p>;

export function Summary({ stats, shown }: { stats: Stats | undefined; shown?: number }) {
  if (!stats)
    return (
      <div class="panel" data-panel="summary">
        <h3>{SUMMARY_TEXT.title}</h3>
        <p>{SUMMARY_TEXT.none}</p>
        <ShownLine shown={shown} />
      </div>
    );
  const anyOther = MAPS.some((map) => stats.other[map] > 0);
  return (
    <div
      class="panel"
      data-panel="summary"
      data-records={stats.records}
      data-errors={stats.errors}
      data-blank={stats.blank}
      data-other-levels={stats.other.byLevel}
      data-other-services={stats.other.byService}
      data-other-fields={stats.other.fields}
    >
      <h3>{SUMMARY_TEXT.title}</h3>
      {/* A table, since an isolate's page doesn't allow `dl`, `dt` or `dd`. */}
      <table class="panel-counts">
        <tbody>
          <tr>
            <th scope="row">{SUMMARY_TEXT.records}</th>
            <td>{n(stats.records)}</td>
          </tr>
          <tr>
            <th scope="row">{SUMMARY_TEXT.errors}</th>
            <td>{n(stats.errors)}</td>
          </tr>
          <tr>
            <th scope="row">{SUMMARY_TEXT.blank}</th>
            <td>{n(stats.blank)}</td>
          </tr>
        </tbody>
      </table>
      {MAPS.map((map) => {
        const entries = Object.entries(stats[map]).toSorted(
          ([a, x], [b, y]) => y - x || (a < b ? -1 : a > b ? 1 : 0),
        );
        const other = stats.other[map];
        return (
          <div class="panel-map" key={map} data-map={map} data-keys={entries.length}>
            <h4>{SUMMARY_TEXT.maps[map]}</h4>
            <ul>
              {entries.slice(0, SUMMARY_KEYS).map(([key, count]) => (
                <li key={key}>
                  <code>{key}</code> {n(count)}
                </li>
              ))}
              {entries.length > SUMMARY_KEYS && (
                <li data-more>{SUMMARY_TEXT.more(entries.length - SUMMARY_KEYS)}</li>
              )}
              {other > 0 && (
                <li data-other>
                  {SUMMARY_TEXT.other} {n(other)}
                </li>
              )}
            </ul>
          </div>
        );
      })}
      {anyOther && <p class="panel-note">{SUMMARY_TEXT.otherNote}</p>}
      <ShownLine shown={shown} />
    </div>
  );
}
