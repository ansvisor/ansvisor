/** Set while the workspace may not save files (trial-files.tsx): what a refused save does instead. */
let refused: (() => void) | null = null;

/** Closes saving files on this page, or opens it again with null. */
export function closeDownloads(onRefused: (() => void) | null): void {
  refused = onRefused;
}

/** Whether saving files is closed: an export not made isn't logged as one. */
export const downloadsClosed = (): boolean => refused !== null;

/**
 * Saves a file the browser built (an export): every one goes through here,
 * so a trial without downloads (lib/account-trial.ts) refuses them all. A
 * file that holds no data of the workspace's, as an empty template, passes
 * `always`. The object URL is revoked once the download has started; revoked
 * at once, some browsers drop it.
 */
export function saveBlob(blob: Blob, fileName: string, { always = false } = {}) {
  if (refused && !always) {
    refused();
    return;
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
