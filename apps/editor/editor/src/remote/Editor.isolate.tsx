// `./Editor.isolate`: the editor as an isolate, rendered through the Preact
// adapter and loaded by the shell's kernel with `src: 'mf:editor/Editor.isolate'`
// (decisions 7 and 16). Watched values are read-only: in a pool they're frozen.
import { defineIsolate, useWatch } from '@isoloop/preact';
import { CURRENT, parseProgress } from 'editor-contracts';
import { Editor } from './Editor.tsx';

const useProgress = () => useWatch(parseProgress, { key: CURRENT });

export default defineIsolate(() => <Editor where="isolate" useProgress={useProgress} />);
