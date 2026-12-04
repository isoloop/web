/** @jsxImportSource preact */
import type { VNode } from 'preact';

/**
 * The footer: the repos, the rules and the licence. On the stable site,
 * `preview` is the same page on the preview site (ADR 0007, decision 9, as
 * amended 2026-12-04): a "Preview" link at the end of the links.
 */
export function Footer({ preview }: { preview?: string } = {}): VNode {
  return (
    <footer class="ui-footer">
      <a href="https://github.com/isoloop/isoloop">Isoloop on GitHub</a>
      <a href="/changelog/">Changelog</a>
      {/* The docs as text for language models (isoloop/isoloop M4c, decision 16). */}
      <a href="/llms.txt">llms.txt</a>
      {/* The rules board: what holds today and every decision behind it (isoloop/isoloop ADR 0026, amended 2026-12-03). It replaced the link to the ADRs on GitHub. */}
      <a href="/rules/">Rules</a>
      <a href="https://github.com/isoloop/web">This site's source</a>
      {preview ? <a href={preview}>Preview</a> : null}
      <span>MIT licence</span>
    </footer>
  );
}
