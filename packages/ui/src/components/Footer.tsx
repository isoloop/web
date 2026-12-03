/** @jsxImportSource preact */
import type { VNode } from 'preact';

/** The footer: the repos, the decisions and the licence. */
export function Footer(): VNode {
  return (
    <footer class="ui-footer">
      <a href="https://github.com/isoloop/isoloop">Isoloop on GitHub</a>
      <a href="/changelog/">Changelog</a>
      {/* The docs as text for language models (isoloop/isoloop M4c, decision 16). */}
      <a href="/llms.txt">llms.txt</a>
      {/* The rules board: what holds today and every decision behind it (isoloop/isoloop ADR 0026, amended 2026-12-03). */}
      <a href="/rules/">Rules</a>
      <a href="https://github.com/isoloop/isoloop/tree/main/docs/adr">Design decisions</a>
      <a href="https://github.com/isoloop/web">This site's source</a>
      <span>MIT licence</span>
    </footer>
  );
}
