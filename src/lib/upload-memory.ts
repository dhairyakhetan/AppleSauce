/* Remembers which files this page has already sent in the current attempt, so
   a retry after a failed form send does not upload them a second time (and
   leave the first copy in storage for nobody). A file is the same file when
   its name, size and last-modified time all match. Lives only as long as the
   page, and is cleared once the form is sent. */

export interface FileLike {
  name: string;
  size: number;
  lastModified?: number;
}

export function fileSignature(f: FileLike): string {
  return `${f.name}|${f.size}|${f.lastModified ?? 0}`;
}

export interface UploadMemory<T> {
  get(file: FileLike): T | undefined;
  set(file: FileLike, value: T): void;
  clear(): void;
}

export function createUploadMemory<T>(): UploadMemory<T> {
  const seen = new Map<string, T>();
  return {
    get: (file) => seen.get(fileSignature(file)),
    set: (file, value) => {
      seen.set(fileSignature(file), value);
    },
    clear: () => seen.clear(),
  };
}
