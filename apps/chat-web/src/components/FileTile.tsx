import { Icon } from './Icon';

const KIND_BY_EXTENSION: Record<string, string> = { pdf: 'pdf', xlsx: 'sheet' };

/** Small sheet that tells a PDF from an Excel file at a glance. */
export function FileTile({ fileName = '' }: { fileName?: string }) {
  const extension = fileName.split('.').pop()?.toLowerCase() ?? '';
  return (
    <span className={`file-tile file-tile-${KIND_BY_EXTENSION[extension] ?? 'other'}`}>
      <Icon name="notes" size={20} />
    </span>
  );
}
