import { useState } from 'react';
import { FileText, Image as ImageIcon, Lock, Trash2, UploadCloud } from 'lucide-react';
import type { ListingMediaItem, ListingMediaType } from '../../shared/types';
import { api } from '../api/client';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function MediaUploadPanel({
  items,
  onChange,
  accent = 'sales',
}: {
  items: ListingMediaItem[];
  onChange: (next: ListingMediaItem[]) => void;
  accent?: 'sales' | 'rental';
}) {
  const [uploadingType, setUploadingType] = useState<ListingMediaType | null>(null);
  const [err, setErr] = useState('');

  const handleFiles = async (mediaType: ListingMediaType, fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setErr('');
    setUploadingType(mediaType);
    try {
      const added: ListingMediaItem[] = [];
      for (const file of Array.from(fileList)) {
        const res = await api.uploadMedia(file, mediaType);
        added.push(res.media);
      }
      onChange([...items, ...added]);
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'File upload failed.');
    } finally {
      setUploadingType(null);
    }
  };

  const handleRemove = async (id: string) => {
    setErr('');
    try {
      await api.deleteMedia(id);
      onChange(items.filter((m) => m.id !== id));
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Could not remove file.');
    }
  };

  const photos = items.filter((m) => m.mediaType === 'photo');
  const ownershipDocs = items.filter((m) => m.mediaType === 'ownership_proof');
  const addressDocs = items.filter((m) => m.mediaType === 'address_proof');

  const accentCls =
    accent === 'rental'
      ? 'border-[#5B1F31]/30 bg-[#5B1F31]/5 text-[#5B1F31]'
      : 'border-[#790B13]/30 bg-[#790B13]/5 text-[#790B13]';

  const renderSlot = (
    mediaType: ListingMediaType,
    title: string,
    subtitle: string,
    accept: string,
    list: ListingMediaItem[],
    isPrivate: boolean,
    multiple: boolean,
  ) => (
    <div className="rounded-xl border border-dashed border-[#DFC9AC] bg-white p-3.5 space-y-2.5">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-xs font-bold text-[#261314] flex items-center gap-1.5">
            {isPrivate ? (
              <Lock size={12} className="text-[#790B13]" />
            ) : (
              <ImageIcon size={12} className="text-[#5B1F31]" />
            )}
            <span>{title}</span>
          </p>
          <p className="text-[11px] text-stone-500 mt-0.5">{subtitle}</p>
        </div>
        <label
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-[11px] font-bold cursor-pointer shrink-0 transition hover:opacity-85 ${accentCls}`}
        >
          <UploadCloud size={13} />
          <span>{uploadingType === mediaType ? 'Uploading…' : 'Choose File'}</span>
          <input
            type="file"
            accept={accept}
            multiple={multiple}
            disabled={uploadingType !== null}
            className="sr-only"
            onChange={(e) => {
              handleFiles(mediaType, e.target.files);
              e.target.value = '';
            }}
          />
        </label>
      </div>

      {list.length > 0 && (
        <div className="space-y-1.5 pt-1">
          {list.map((m) => (
            <div
              key={m.id}
              className="flex items-center justify-between gap-2 rounded-lg bg-[#FFFBF5] border border-[#E6D3B8] px-2.5 py-1.5 text-xs"
            >
              <div className="flex items-center gap-2 min-w-0">
                {m.mediaType === 'photo' ? (
                  <img
                    src={m.url}
                    alt={m.originalName}
                    className="w-8 h-8 rounded object-cover border border-[#E6D3B8] shrink-0"
                  />
                ) : (
                  <FileText size={15} className="text-[#790B13] shrink-0" />
                )}
                <div className="min-w-0">
                  <a
                    href={m.url}
                    target="_blank"
                    rel="noreferrer"
                    className="font-medium text-[#261314] hover:underline truncate block"
                  >
                    {m.originalName}
                  </a>
                  <span className="text-[10px] text-stone-400">
                    {formatBytes(m.sizeBytes)} ·{' '}
                    {m.storageProvider === 'supabase' ? 'Supabase Storage' : 'Secure Local'}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleRemove(m.id)}
                className="text-stone-400 hover:text-rose-600 cursor-pointer shrink-0 p-1"
                title="Remove upload"
                aria-label={`Remove ${m.originalName}`}
              >
                <Trash2 size={13} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-3 border-t border-[#E6D3B8] pt-4">
      <div>
        <p className="text-xs font-bold uppercase tracking-wider text-[#790B13]">
          Secure Document &amp; Photo Uploads (Anti-Fake Verification)
        </p>
        <p className="text-[11px] text-stone-500 mt-0.5">
          Ownership &amp; address proof files stay strictly private (only you and the admin can
          open them). Photos go public only after approval.
        </p>
      </div>

      {renderSlot(
        'photo',
        'Property / Room Photos',
        'JPG, PNG, or WEBP · max 5 MB each',
        'image/jpeg,image/png,image/webp',
        photos,
        false,
        true,
      )}
      <div className="grid sm:grid-cols-2 gap-3">
        {renderSlot(
          'ownership_proof',
          'Ownership Proof (Private)',
          'Sale Deed / Khata / Patta · PDF, JPG, PNG · max 10 MB',
          'application/pdf,image/jpeg,image/png',
          ownershipDocs,
          true,
          false,
        )}
        {renderSlot(
          'address_proof',
          'Address Proof (Private)',
          'Electricity Bill / Tax Receipt · PDF, JPG, PNG · max 10 MB',
          'application/pdf,image/jpeg,image/png',
          addressDocs,
          true,
          false,
        )}
      </div>

      {err && (
        <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
          {err}
        </p>
      )}
    </div>
  );
}
