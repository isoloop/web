/** @jsxImportSource preact */
import type { VNode } from 'preact';
import { editorArchitecture as t } from '../copy.ts';
import { PageIntro } from './intro.tsx';
import type { Page } from './types.ts';

/** The diagrams sit next to this page (build/diagrams.ts, editorDiagrams). */
function EditorArchitecture(): VNode {
  return (
    <main class="ui-shell">
      <PageIntro title={t.heading} image="examples">
        <p class="ui-lede">{t.intro}</p>
        <ul class="ui-uses">
          {t.diagrams.map((d) => (
            <li key={d.name}>
              <a href={`./${d.name}.html`}>{d.link}</a>: {d.text}
            </li>
          ))}
        </ul>
        <p class="ui-links">
          <a href="/examples/editor/">{t.live}</a>
          <a href="/examples/#editor">{t.example}</a>
        </p>
      </PageIntro>
    </main>
  );
}

export const editorArchitecturePage: Page = {
  path: '/examples/editor/architecture/',
  section: 'examples',
  head: { title: t.title, description: t.description },
  render: () => <EditorArchitecture />,
};
