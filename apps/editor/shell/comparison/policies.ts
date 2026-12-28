// The Content-Security-Policy each page of the run is served with, for run.json.

/** One page's policy, and the one its script has, which a worker's comes from; `null` for none. */
export interface Policy {
  page: string | null;
  scripts: string | null;
}
/** By the page's path, and {@link READERS} for the build of the `readers` pass. */
export type Policies = Readonly<Record<string, Policy>>;
export const READERS = 'the readers pass';

const HEADER = 'content-security-policy';

/** Asks the server behind `url` for the page and its first script. */
export async function policyOf(url: string): Promise<Policy> {
  const page = await fetch(url);
  if (!page.ok) throw new Error(`${url} answers ${page.status}`);
  const src = /<script[^>]+src="([^"]+)"/.exec(await page.text())?.[1];
  if (!src) throw new Error(`${url} has no script`);
  const script = await fetch(new URL(src, url));
  if (!script.ok) throw new Error(`${url}'s script answers ${script.status}`);
  return { page: page.headers.get(HEADER), scripts: script.headers.get(HEADER) };
}

/**
 * The policy each page of the run is served with: the three builds behind
 * `shell`, and the readers' own build behind `readers` when it's used. Throws
 * when one is wrong ({@link policyProblem}), so nothing is measured.
 */
export async function servedPolicies(shell: string, readers?: string): Promise<Policies> {
  const all: Policies = {
    '/': await policyOf(shell),
    '/native/': await policyOf(`${shell}native/`),
    '/native-workers/': await policyOf(`${shell}native-workers/`),
    ...(readers === undefined ? {} : { [READERS]: await policyOf(readers) }),
  };
  const wrong = policyProblem(all);
  if (wrong) throw new Error(wrong);
  return all;
}

/** What's wrong with the policies, if anything: every page has one, and the readers' build the published one's. */
export function policyProblem(all: Policies): string | undefined {
  for (const [path, p] of Object.entries(all))
    if (!p.page || !p.scripts) return `${path} is served without a policy`;
  const [own, published] = [all[READERS], all['/']];
  if (own && (own.page !== published?.page || own.scripts !== published.scripts))
    return `${READERS} is served with another policy than the published build`;
  return undefined;
}
