// `./Engine`: the engine on the main thread. The shell loads it with the
// federation runtime's `loadRemote` and passes its kernel as the bus, and a
// way to start the writer worker its output goes through (decision 80). The
// shell's worker file loads `./Engine` too, for `serveWriter`.
export { startEngine } from './start.ts';
export { serveWriter, type WriterAnswer, type WriterCall, type WriterPort } from './writer.ts';
