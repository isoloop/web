// The app tags release.yml runs on: each one's E2E, its release notes and its
// smoke test on the live site (deploy.yml) point at that app's own folder. An
// app missing from the E2E expression would run markets' tests instead, one
// missing from release-notes.sh would fail the run after the deploy, and one
// missing from the smoke matrix would ship with nothing checking it live.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

const yaml = readFileSync('.github/workflows/release.yml', 'utf8');
const tags = [...(/^ {4}tags: \[(.*)\]$/m.exec(yaml)?.[1] ?? '').matchAll(/'([a-z]+)-v\*'/g)].map(
  (m) => m[1] ?? '',
);
const apps = tags.filter((t) => t !== 'site' && t !== 'next');

/** Where the site serves each app, under /examples/ (scripts/assemble-site.sh). */
const ADDRESS: Readonly<Record<string, string>> = {
  markets: 'dashboards/markets',
  plant: 'dashboards/plant',
  basic: 'basic',
  processor: 'processor',
  editor: 'editor',
};

/** deploy.yml's smoke matrix: each app's folder under apps/, and its address. */
const smoke = [
  ...readFileSync('.github/workflows/deploy.yml', 'utf8').matchAll(
    /^ {10}- \{ app: (\S+), path: (\S+) \}$/gm,
  ),
].map((m) => `apps/${m[1]} at ${m[2]}`);

/** The app the `apps:` expression gives a tag: its own case, or the last value for any other. */
function e2eApp(tag: string): string | undefined {
  const line = /^ {6}apps: \$\{\{ (.*) \}\}$/m.exec(yaml)?.[1] ?? '';
  const cases = [...line.matchAll(/startsWith\(github\.ref_name, '([^']+)'\) && '\["([^"]+)"\]'/g)];
  const other = /\|\| '\["([^"]+)"\]'$/.exec(line)?.[1];
  return cases.find((c) => tag.startsWith(c[1] ?? ''))?.[2] ?? other;
}

/** The app folder release-notes.sh reads a tag's changelog from. */
function notesDir(tag: string): string | undefined {
  const out = execFileSync('scripts/release-notes.sh', [tag], { encoding: 'utf8' });
  return new RegExp(`/blob/${tag}/(.+)/CHANGELOG\\.md`).exec(out)?.[1];
}

function packageName(dir: string): unknown {
  const json: unknown = JSON.parse(readFileSync(`${dir}/package.json`, 'utf8'));
  return typeof json === 'object' && json !== null ? Reflect.get(json, 'name') : undefined;
}

void describe('release.yml app tags', () => {
  void it('has the five apps', () => {
    assert.deepEqual(apps.toSorted(), ['basic', 'editor', 'markets', 'plant', 'processor']);
  });
  for (const app of apps) {
    void it(`${app}-v*: its E2E and its notes are the app's own`, () => {
      const tag = `${app}-v0.1.0`;
      const dir = `apps/${e2eApp(tag)}`;
      assert.equal(packageName(dir), app);
      assert.equal(notesDir(tag), dir);
    });
  }
  void it('each app has one smoke test on the live site, at its own address', () => {
    assert.deepEqual(
      smoke.toSorted(),
      apps.map((app) => `apps/${e2eApp(`${app}-v0.1.0`)} at ${ADDRESS[app]}`).toSorted(),
    );
  });
  void it('site-v*: its notes are the site’s', () => {
    assert.equal(notesDir('site-v0.1.0'), 'apps/site');
  });
});
