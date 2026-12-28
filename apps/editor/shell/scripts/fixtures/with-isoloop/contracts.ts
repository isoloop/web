// A native entry that imports `editor-contracts` in place of
// `editor-contracts/values`, which brings in the topic definitions.
import { newFileId } from 'editor-contracts';

console.log(newFileId());
