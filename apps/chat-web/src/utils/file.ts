const BYTES_PER_KB = 1024;
const BYTES_PER_MB = BYTES_PER_KB * 1024;

/** Readable size such as "840 KB" or "2,4 MB". */
export function formatFileSize(bytes: number): string {
  const [value, unit] =
    bytes < BYTES_PER_MB ? [Math.ceil(bytes / BYTES_PER_KB), 'KB'] : [bytes / BYTES_PER_MB, 'MB'];
  return `${value.toLocaleString('es-VE', { maximumFractionDigits: 1 })} ${unit}`;
}

/** Applies the `accept` rule of a file input, which browsers ignore for dropped files. */
export function isAcceptedFile(file: File, accept: string): boolean {
  const name = file.name.toLowerCase();
  return accept.split(',').some((rule) => rule === file.type || name.endsWith(rule));
}
