'use client';

import { useEffect, useState } from 'react';
import { Check } from 'lucide-react';
import type { ImagePreset } from '@/lib/presets';
import { Modal, toast } from './primitives';

/**
 * Gallery of built-in images (profile pictures, banners, thumbnails). Picking one fetches the
 * preset and hands it on as a normal File, so it goes through the same upload path (and
 * server-side checks) as an image from the user's device.
 */
export function PresetPicker({
  open,
  onOpenChange,
  title,
  description,
  presets,
  shape,
  initial,
  confirmLabel = 'Use this',
  onPick
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  presets: ImagePreset[];
  /** Tile shape: round avatars, wide banners, or 16:9 thumbnails. */
  shape: 'avatar' | 'banner' | 'thumbnail';
  /** Preset selected when the picker opens. */
  initial?: string | null;
  confirmLabel?: string;
  onPick: (file: File, preset: ImagePreset) => Promise<unknown> | unknown;
}) {
  const [selected, setSelected] = useState<string | null>(initial ?? null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) setSelected(initial ?? null);
  }, [open, initial]);

  const choice = presets.find((p) => p.id === selected) ?? null;

  const confirm = async () => {
    if (!choice) return;
    setBusy(true);
    try {
      const res = await fetch(choice.src);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      await onPick(new File([blob], `${choice.id}.webp`, { type: 'image/webp' }), choice);
      onOpenChange(false);
    } catch {
      toast.error('Could not use that image. Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onOpenChange={(o) => !busy && onOpenChange(o)}
      title={title}
      description={description}
      width={shape === 'avatar' ? 560 : 820}
    >
      <div className={`sl-presets sl-presets-${shape}`} role="radiogroup" aria-label={title}>
        {presets.map((p) => {
          const on = p.id === selected;
          return (
            <button
              key={p.id}
              type="button"
              role="radio"
              aria-checked={on}
              aria-label={p.label}
              className={`sl-preset${on ? ' on' : ''}`}
              onClick={() => setSelected(p.id)}
            >
              <span className="sl-preset-img">
                <img src={p.src} alt="" loading="lazy" draggable={false} />
                {on && (
                  <span className="sl-preset-check" aria-hidden>
                    <Check size={14} strokeWidth={3} />
                  </span>
                )}
              </span>
              <span className="sl-preset-label">{p.label}</span>
            </button>
          );
        })}
      </div>
      <div className="sl-dialog-actions">
        <button
          type="button"
          className="sl-btn"
          onClick={() => onOpenChange(false)}
          disabled={busy}
        >
          Cancel
        </button>
        <button
          type="button"
          className="sl-btn sl-btn-primary"
          onClick={() => void confirm()}
          disabled={!choice || busy}
        >
          {busy ? 'Applying…' : confirmLabel}
        </button>
      </div>
    </Modal>
  );
}
