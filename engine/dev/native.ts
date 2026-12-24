// What the iOS shell does differently: the web view has no downloads, so files go through the
// system share sheet (Files, Photos, Print, AirDrop), and every saved project is mirrored as a
// .vishar file into the app's Documents folder, which the Files app shows.

export const isNative = (): boolean =>
  !!(globalThis as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.();

const base64 = (blob: Blob): Promise<string> => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result).slice(String(r.result).indexOf(',') + 1));
  r.onerror = () => reject(r.error);
  r.readAsDataURL(blob);
});

/** A file name the iOS file system accepts. */
export const safeName = (name: string): string =>
  name.replace(/[/\\:*?"<>|\u0000-\u001f]+/g, '-').replace(/^\.+/, '').slice(0, 80) || 'vishar';

export async function nativeShare(blob: Blob, name: string): Promise<void> {
  const { Filesystem, Directory } = await import('@capacitor/filesystem');
  const { Share } = await import('@capacitor/share');
  const { uri } = await Filesystem.writeFile({ path: `share/${safeName(name)}`, data: await base64(blob), directory: Directory.Cache, recursive: true });
  try {
    await Share.share({ files: [uri] });
  } catch (e) {
    // Closing the share sheet is not an error.
    if (!/cancel/i.test((e as Error).message)) throw e;
  }
}

/** Writes next to the old copy and renames over it, so a crash leaves the previous backup whole. */
export async function backupProject(id: string, file: { blob: Blob; name: string }): Promise<void> {
  const { Filesystem, Directory } = await import('@capacitor/filesystem');
  const directory = Directory.Documents;
  const path = `Projects/${safeName(file.name.replace(/\.vishar$/i, ''))}-${id.slice(0, 6)}.vishar`;
  await Filesystem.writeFile({ path: `${path}.tmp`, data: await base64(file.blob), directory, recursive: true });
  await Filesystem.rename({ from: `${path}.tmp`, to: path, directory, toDirectory: directory });
}

/**
 * Runs `run(id)` once the changes to that id have been quiet for `ms`: a backup carries every photo,
 * too heavy to rewrite after each slider step. `flush` runs what is waiting at once.
 */
export function laterPerId(run: (id: string) => void, ms: number) {
  let waiting: string | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const flush = () => {
    clearTimeout(timer);
    const id = waiting;
    waiting = undefined;
    if (id !== undefined) run(id);
  };
  return {
    schedule(id: string) {
      if (waiting !== id) flush();
      clearTimeout(timer);
      waiting = id;
      timer = setTimeout(flush, ms);
    },
    flush,
  };
}
