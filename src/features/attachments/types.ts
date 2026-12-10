/** A photo or file chosen by the user but not yet attached to a task (pure, no native imports). */
export interface PickedFile {
  uri: string;
  name: string;
  mime: string;
  size: number | null;
}

export function isImageMime(mime: string | null | undefined): boolean {
  return !!mime && mime.startsWith('image/');
}

/** «2,4 МБ», «830 КБ». */
export function formatSize(bytes: number | null | undefined, units: { kb: string; mb: string }): string {
  if (bytes == null) return '';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} ${units.kb}`;
  return `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} ${units.mb}`;
}
