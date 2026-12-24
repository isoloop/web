/**
 * This page load's id, which names the channel its workers' `mf:` messages
 * come on (src/mf-channel.ts). Imported by the page only: a worker that
 * imported it would make an id of its own.
 */
export const PAGE_ID: string = crypto.randomUUID();
