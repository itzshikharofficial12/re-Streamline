'use client';

import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  CalendarClock,
  Globe,
  ImagePlus,
  Link2,
  Lock,
  Radio,
  Trash2,
  Video,
  X,
  Images
} from 'lucide-react';
import { toast } from 'sonner';
import type { StreamDTO, StreamVisibility } from '@streamline/types';
import { api, ApiError } from '@/lib/api';
import { useSession } from '@/lib/session';
import { Alert, Avatar } from '@/components/app/ui';
import { PresetPicker } from '@/components/app/PresetPicker';
import { THUMBNAIL_PRESETS } from '@/lib/presets';

/** The ready-made thumbnail that fits each category (preselected in the gallery). */
const CATEGORY_THUMB: Record<string, string> = {
  art: 'art',
  education: 'study',
  gaming: 'gaming',
  music: 'music',
  science: 'science',
  sports: 'sports',
  talk: 'talk-show',
  tech: 'coding'
};

const LANGUAGES: [string, string][] = [
  ['en', 'English'],
  ['hi', 'Hindi'],
  ['bn', 'Bengali'],
  ['ta', 'Tamil'],
  ['te', 'Telugu'],
  ['mr', 'Marathi'],
  ['es', 'Spanish'],
  ['pt-BR', 'Portuguese (Brazil)'],
  ['fr', 'French'],
  ['de', 'German'],
  ['ja', 'Japanese'],
  ['ko', 'Korean'],
  ['zh', 'Chinese'],
  ['ar', 'Arabic'],
  ['ru', 'Russian']
];

const VISIBILITY: { value: StreamVisibility; label: string; hint: string; icon: typeof Globe }[] = [
  { value: 'PUBLIC', label: 'Public', hint: 'Everyone can find and watch it', icon: Globe },
  { value: 'UNLISTED', label: 'Unlisted', hint: 'Only people with the link', icon: Link2 },
  { value: 'PRIVATE', label: 'Private', hint: 'Only you', icon: Lock }
];

const TITLE_MAX = 100;
const DESC_MAX = 2000;
const THUMB_MAX = 2 * 1024 * 1024;
const TAG_RE = /^[a-z0-9_-]{2,30}$/;

/** `<input type="datetime-local">` value for a Date (local time). */
function toLocalInput(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function Toggle({
  checked,
  onChange,
  label,
  hint
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  hint: string;
}) {
  return (
    <label className="sl-toggle-row">
      <span>
        <b>{label}</b>
        <small>{hint}</small>
      </span>
      <input
        type="checkbox"
        className="sl-switch"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
    </label>
  );
}

/**
 * YouTube-style stream details form, used to create a stream (`/studio/streams/new`) and to
 * edit one (`/studio/streams/[id]/edit`).
 */
export function StreamDetailsForm({ stream }: { stream?: StreamDTO }) {
  const editing = !!stream;
  const router = useRouter();
  const { user } = useSession();
  const { data: categories } = useQuery({
    queryKey: ['categories'],
    queryFn: api.streams.categories,
    staleTime: 300_000
  });

  const [title, setTitle] = useState(stream?.title ?? '');
  const [description, setDescription] = useState(stream?.description ?? '');
  const [categoryId, setCategoryId] = useState(stream?.category?.id ?? '');
  const [tags, setTags] = useState<string[]>(stream?.tags ?? []);
  const [tagDraft, setTagDraft] = useState('');
  const [language, setLanguage] = useState(stream ? (stream.language ?? '') : 'en');
  const [visibility, setVisibility] = useState<StreamVisibility>(stream?.visibility ?? 'PUBLIC');
  const [scheduled, setScheduled] = useState(!!stream?.scheduledFor);
  const [when, setWhen] = useState(() =>
    toLocalInput(
      stream?.scheduledFor ? new Date(stream.scheduledFor) : new Date(Date.now() + 86400_000)
    )
  );
  const [isMature, setIsMature] = useState(stream?.isMature ?? false);
  const [paidPromotion, setPaidPromotion] = useState(stream?.paidPromotion ?? false);
  const [recordReplay, setRecordReplay] = useState(stream?.recordReplay ?? true);
  const [thumb, setThumb] = useState<File | null>(null);
  const [thumbUrl, setThumbUrl] = useState<string | null>(null);
  const [gallery, setGallery] = useState(false);
  // Edit mode: the stream's current custom thumbnail (removed on save if cleared).
  const [existingThumb, setExistingThumb] = useState<string | null>(
    stream?.hasCustomThumbnail ? stream.thumbnailUrl : null
  );
  const [busy, setBusy] = useState<false | 'create' | 'live'>(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!thumb) return setThumbUrl(existingThumb);
    const url = URL.createObjectURL(thumb);
    setThumbUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [thumb, existingThumb]);

  const pickThumb = (file: File | undefined) => {
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      toast.error('Use a PNG, JPEG or WebP image.');
      return;
    }
    if (file.size > THUMB_MAX) {
      toast.error('Thumbnails can be up to 2 MB.');
      return;
    }
    setThumb(file);
  };

  const addTag = (raw: string) => {
    const t = raw.trim().toLowerCase().replace(/^#/, '').replace(/\s+/g, '-');
    if (!t) return;
    if (!TAG_RE.test(t)) {
      toast.error('Tags use 2–30 lowercase letters, numbers, - or _.');
      return;
    }
    if (tags.length >= 10) {
      toast.error('Up to 10 tags.');
      return;
    }
    if (!tags.includes(t)) setTags([...tags, t]);
    setTagDraft('');
  };
  const onTagKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      addTag(tagDraft);
    } else if (e.key === 'Backspace' && !tagDraft && tags.length) {
      setTags(tags.slice(0, -1));
    }
  };

  const scheduleIso = useMemo(
    () => (scheduled && when ? new Date(when).toISOString() : null),
    [scheduled, when]
  );
  const category = categories?.find((c) => c.id === categoryId);

  const submit = async (mode: 'create' | 'live', e?: FormEvent) => {
    e?.preventDefault();
    setError(null);
    if (!title.trim()) {
      setError('Add a title for your stream.');
      return;
    }
    if (tagDraft.trim()) addTag(tagDraft);
    setBusy(mode);
    try {
      const details = {
        title: title.trim(),
        categoryId: categoryId || null,
        tags,
        visibility,
        language: language || null,
        isMature,
        recordReplay,
        paidPromotion
      };
      let id: string;
      if (editing) {
        const prevSchedule = stream.scheduledFor
          ? new Date(stream.scheduledFor).toISOString()
          : null;
        await api.streams.update(stream.id, {
          ...details,
          description: description.trim() || null,
          // Only send the schedule when it changed (an unchanged past time would be rejected).
          ...(scheduleIso !== prevSchedule ? { scheduledFor: scheduleIso } : {})
        });
        id = stream.id;
        if (!thumb && !existingThumb && stream.hasCustomThumbnail)
          await api.streams.removeThumbnail(id);
      } else {
        const created = await api.streams.create({
          ...details,
          description: description.trim() || undefined,
          scheduledFor: mode === 'create' ? scheduleIso : null
        });
        id = created.id;
      }
      if (thumb) {
        await api.streams.uploadThumbnail(id, thumb).catch((err) => {
          toast.error(
            err instanceof ApiError ? `Thumbnail: ${err.message}` : 'Thumbnail upload failed'
          );
        });
      }
      toast.success(
        editing
          ? 'Changes saved.'
          : mode === 'live'
            ? 'Stream created. Set up your camera and go live.'
            : 'Stream created.'
      );
      router.push(mode === 'live' ? `/studio/${id}` : editing ? '/studio/streams' : '/studio');
      router.refresh();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : editing
            ? 'Could not save changes.'
            : 'Could not create the stream.'
      );
      setBusy(false);
    }
  };

  return (
    <form className="sl-create" onSubmit={(e) => void submit('create', e)}>
      <div className="sl-create-head">
        <Link href={editing ? '/studio/streams' : '/studio'} className="sl-btn sl-btn-sm">
          <ArrowLeft size={15} />
          {editing ? 'Streams' : 'Dashboard'}
        </Link>
        <div>
          <h1>{editing ? 'Edit stream details' : 'Create a stream'}</h1>
          <p>
            {editing
              ? 'Update what viewers see. Changes apply right away, even while live.'
              : 'Set the details viewers see. You can change everything later.'}
          </p>
        </div>
      </div>

      <div className="sl-create-grid">
        <div className="sl-create-form">
          {error && <Alert kind="error">{error}</Alert>}

          {/* Details */}
          <section className="sl-form-card">
            <h2>Details</h2>
            <div className="sl-field">
              <label className="sl-label" htmlFor="cs-title">
                Title <span className="sl-req">required</span>
              </label>
              <input
                id="cs-title"
                className="sl-input"
                value={title}
                maxLength={TITLE_MAX}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Add a title that describes your stream"
                autoFocus
              />
              <span className="sl-counter">
                {title.length}/{TITLE_MAX}
              </span>
            </div>
            <div className="sl-field">
              <label className="sl-label" htmlFor="cs-desc">
                Description
              </label>
              <textarea
                id="cs-desc"
                className="sl-input"
                rows={5}
                value={description}
                maxLength={DESC_MAX}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Tell viewers what your stream is about, links, schedule…"
              />
              <span className="sl-counter">
                {description.length}/{DESC_MAX}
              </span>
            </div>

            <div className="sl-field">
              <span className="sl-label">Thumbnail</span>
              <p className="sl-field-hint">
                Shown on cards, your channel and the replay. 1280×720 recommended · PNG, JPEG or
                WebP · up to 2 MB. Without one, a frame from your live video is used.
              </p>
              <div className="sl-thumb-pick">
                {thumbUrl ? (
                  <div className="sl-thumb-preview">
                    <img src={thumbUrl} alt="Thumbnail preview" />
                    <button
                      type="button"
                      className="sl-icon-btn"
                      onClick={() => {
                        setThumb(null);
                        setExistingThumb(null);
                      }}
                      aria-label="Remove thumbnail"
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="sl-thumb-drop"
                    onClick={() => fileRef.current?.click()}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      pickThumb(e.dataTransfer.files[0]);
                    }}
                  >
                    <ImagePlus size={22} />
                    <b>Upload thumbnail</b>
                    <small>or drop an image here</small>
                  </button>
                )}
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  hidden
                  onChange={(e) => {
                    pickThumb(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
              </div>
              <button
                type="button"
                className="sl-btn sl-btn-sm sl-thumb-gallery-btn"
                onClick={() => setGallery(true)}
              >
                <Images size={14} /> Choose a ready-made thumbnail
              </button>
              <PresetPicker
                open={gallery}
                onOpenChange={setGallery}
                title="Choose a thumbnail"
                description="Ready-made thumbnails for common streams. It's saved with the stream."
                presets={THUMBNAIL_PRESETS}
                shape="thumbnail"
                initial={category ? (CATEGORY_THUMB[category.slug] ?? null) : null}
                confirmLabel="Use thumbnail"
                onPick={(file) => pickThumb(file)}
              />
            </div>

            <div className="sl-field-row">
              <div className="sl-field">
                <label className="sl-label" htmlFor="cs-cat">
                  Category
                </label>
                <select
                  id="cs-cat"
                  className="sl-input"
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                >
                  <option value="">None</option>
                  {(categories ?? []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sl-field">
                <label className="sl-label" htmlFor="cs-lang">
                  Stream language
                </label>
                <select
                  id="cs-lang"
                  className="sl-input"
                  value={language}
                  onChange={(e) => setLanguage(e.target.value)}
                >
                  <option value="">Not set</option>
                  {LANGUAGES.map(([v, l]) => (
                    <option key={v} value={v}>
                      {l}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="sl-field">
              <label className="sl-label" htmlFor="cs-tags">
                Tags <span className="sl-subtle">({tags.length}/10)</span>
              </label>
              <div
                className="sl-tag-input"
                onClick={() => document.getElementById('cs-tags')?.focus()}
              >
                {tags.map((t) => (
                  <span key={t} className="sl-tag-chip">
                    #{t}
                    <button
                      type="button"
                      onClick={() => setTags(tags.filter((x) => x !== t))}
                      aria-label={`Remove ${t}`}
                    >
                      <X size={12} />
                    </button>
                  </span>
                ))}
                <input
                  id="cs-tags"
                  value={tagDraft}
                  onChange={(e) => setTagDraft(e.target.value)}
                  onKeyDown={onTagKey}
                  onBlur={() => tagDraft && addTag(tagDraft)}
                  placeholder={tags.length ? '' : 'Type a tag and press Enter'}
                />
              </div>
            </div>
          </section>

          {/* Visibility & schedule */}
          <section className="sl-form-card">
            <h2>Visibility</h2>
            <div className="sl-choice-grid">
              {VISIBILITY.map((v) => (
                <label key={v.value} className={`sl-choice ${visibility === v.value ? 'on' : ''}`}>
                  <input
                    type="radio"
                    name="visibility"
                    value={v.value}
                    checked={visibility === v.value}
                    onChange={() => setVisibility(v.value)}
                  />
                  <v.icon size={18} />
                  <b>{v.label}</b>
                  <small>{v.hint}</small>
                </label>
              ))}
            </div>
            <Toggle
              checked={scheduled}
              onChange={setScheduled}
              label="Schedule for later"
              hint="Show it as upcoming with a start time. You can still go live any time."
            />
            {scheduled && (
              <div className="sl-field" style={{ marginTop: 10 }}>
                <label className="sl-label" htmlFor="cs-when">
                  Start time ({Intl.DateTimeFormat().resolvedOptions().timeZone})
                </label>
                <input
                  id="cs-when"
                  type="datetime-local"
                  className="sl-input"
                  value={when}
                  min={toLocalInput(new Date())}
                  onChange={(e) => setWhen(e.target.value)}
                />
              </div>
            )}
          </section>

          {/* Audience */}
          <section className="sl-form-card">
            <h2>Audience</h2>
            <Toggle
              checked={isMature}
              onChange={setIsMature}
              label="Restrict to viewers 18+"
              hint="Age-restricted content gets a warning before viewers can watch."
            />
            <Toggle
              checked={paidPromotion}
              onChange={setPaidPromotion}
              label="Includes paid promotion"
              hint="Sponsorships, endorsements or product placement. Viewers see a disclosure."
            />
          </section>

          {/* Replay */}
          <section className="sl-form-card">
            <h2>Replay & chat</h2>
            <Toggle
              checked={recordReplay}
              onChange={setRecordReplay}
              label="Save a replay"
              hint="Record the broadcast in all qualities so viewers can watch it after it ends."
            />
            <p className="sl-field-hint" style={{ marginTop: 8 }}>
              Chat rules (slow mode, followers-only, links) apply to all your streams. Change them
              in{' '}
              <Link href="/studio/moderation" className="sl-link">
                Moderation
              </Link>
              .
            </p>
          </section>
        </div>

        {/* Preview + actions */}
        <aside className="sl-create-side">
          <div className="sl-form-card sl-preview-card">
            <h2>Preview</h2>
            <div className="sl-preview-thumb">
              {thumbUrl ? (
                <img src={thumbUrl} alt="" />
              ) : (
                <span>
                  <Video size={26} />
                  Live frame
                </span>
              )}
              {scheduleIso ? (
                <span className="sl-preview-badge">Upcoming</span>
              ) : (
                <span className="sl-preview-badge live">Live</span>
              )}
            </div>
            <div className="sl-preview-meta">
              {user && <Avatar name={user.username} size={34} src={user.avatarUrl} />}
              <div>
                <b>{title.trim() || 'Your stream title'}</b>
                <small>
                  {user?.username}
                  {category ? ` · ${category.name}` : ''}
                </small>
              </div>
            </div>
            <ul className="sl-preview-facts">
              <li>
                {VISIBILITY.find((v) => v.value === visibility)?.label}
                {language ? ` · ${LANGUAGES.find(([v]) => v === language)?.[1] ?? language}` : ''}
              </li>
              {scheduleIso && (
                <li>
                  <CalendarClock size={14} /> {new Date(scheduleIso).toLocaleString()}
                </li>
              )}
              {isMature && <li>18+ only</li>}
              {paidPromotion && <li>Includes paid promotion</li>}
              <li>{recordReplay ? 'Replay will be saved' : 'No replay'}</li>
            </ul>
            <div className="sl-create-actions">
              {editing ? (
                <>
                  <button
                    type="submit"
                    className="sl-btn sl-btn-primary sl-btn-lg"
                    disabled={!!busy}
                  >
                    {busy ? 'Saving…' : 'Save changes'}
                  </button>
                  <Link href={`/studio/${stream.id}`} className="sl-btn sl-btn-lg">
                    <Radio size={16} />
                    Open stream manager
                  </Link>
                </>
              ) : (
                <>
                  {scheduled ? (
                    <button
                      type="submit"
                      className="sl-btn sl-btn-primary sl-btn-lg"
                      disabled={!!busy}
                    >
                      <CalendarClock size={16} />
                      {busy === 'create' ? 'Scheduling…' : 'Schedule stream'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="sl-btn sl-btn-primary sl-btn-lg"
                      disabled={!!busy}
                      onClick={() => void submit('live')}
                    >
                      <Radio size={16} />
                      {busy === 'live' ? 'Creating…' : 'Create and go live'}
                    </button>
                  )}
                  {!scheduled && (
                    <button type="submit" className="sl-btn sl-btn-lg" disabled={!!busy}>
                      {busy === 'create' ? 'Saving…' : 'Save for later'}
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        </aside>
      </div>
    </form>
  );
}
