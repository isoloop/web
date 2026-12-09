// `./Engine`: the engine on the main thread. The shell loads it with the
// federation runtime's `loadRemote` and passes its kernel as the bus.
export { startEngine } from './start.ts';
