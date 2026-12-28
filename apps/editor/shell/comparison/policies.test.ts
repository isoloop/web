import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { policyProblem, READERS, servedPolicies } from './policies.ts';

const OWN = "default-src 'self'";
const same = { page: OWN, scripts: OWN };

describe('policyProblem', () => {
  it('wants one everywhere', () => {
    expect(policyProblem({ '/': same, [READERS]: same })).toBeUndefined();
    for (const half of [{ page: null }, { scripts: null }])
      expect(policyProblem({ '/': same, '/native/': { ...same, ...half } })).toBe(
        '/native/ is served without a policy',
      );
  });
  it('wants the published build’s for the readers pass, page and scripts', () => {
    for (const half of [{ page: "default-src 'none'" }, { scripts: "default-src 'none'" }])
      expect(policyProblem({ '/': same, [READERS]: { ...same, ...half } })).toContain(
        'another policy',
      );
  });
});

describe('servedPolicies', () => {
  const servers: Server[] = [];
  afterEach(() => {
    for (const s of servers.splice(0)) s.close();
  });
  /** A server whose every answer is a page with one script, under `policy`. */
  const serving = async (policy: string): Promise<string> => {
    const server = createServer((_, res) => {
      res.setHeader('Content-Security-Policy', policy);
      res.end('<script type="module" src="a.js"></script>');
    });
    servers.push(server);
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- it listens on a port
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  };
  it('gives every page’s policy, the readers’ own build’s when it’s used', async () => {
    const [shell, readers] = [await serving(OWN), await serving(OWN)];
    expect(Object.keys(await servedPolicies(shell))).toEqual(['/', '/native/', '/native-workers/']);
    expect(await servedPolicies(shell, readers)).toMatchObject({ [READERS]: same });
  });
  it('throws when the readers’ build has another, so nothing is measured', async () => {
    const [shell, readers] = [await serving(OWN), await serving("default-src 'none'")];
    await expect(servedPolicies(shell, readers)).rejects.toThrow('another policy');
  });
});
