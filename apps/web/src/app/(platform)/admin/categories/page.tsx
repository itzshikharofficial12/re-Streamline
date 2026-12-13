'use client';

import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { api, ApiError } from '@/lib/api';
import { EmptyState } from '@/components/app/ui';
import { Modal, Skeleton, useConfirm } from '@/components/app/primitives';
import { StaffOnly } from '@/components/admin/guards';

const errText = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong');

function Categories() {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const { data, isLoading } = useQuery({
    queryKey: ['admin', 'categories'],
    queryFn: api.admin.categories
  });
  const [editing, setEditing] = useState<{ id?: string; name: string; slug: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const refresh = () => qc.invalidateQueries({ queryKey: ['admin', 'categories'] });

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setBusy(true);
    try {
      const input = { name: editing.name.trim(), slug: editing.slug.trim() || undefined };
      if (editing.id) await api.admin.updateCategory(editing.id, input);
      else await api.admin.createCategory(input);
      toast.success(editing.id ? 'Category updated.' : 'Category created.');
      setEditing(null);
      void refresh();
    } catch (err) {
      toast.error(errText(err));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string, name: string, streams: number) => {
    const ok = await confirm({
      title: `Delete “${name}”?`,
      description: streams
        ? `${streams} stream${streams === 1 ? '' : 's'} will become uncategorised.`
        : 'No streams use this category.',
      confirmLabel: 'Delete category',
      danger: true
    });
    if (!ok) return;
    try {
      await api.admin.deleteCategory(id);
      toast.success('Category deleted.');
      void refresh();
    } catch (err) {
      toast.error(errText(err));
    }
  };

  return (
    <>
      <div className="sl-page-head">
        <div>
          <h2>Categories</h2>
          <p>What creators can pick for their streams and viewers can browse by.</p>
        </div>
        <button
          type="button"
          className="sl-btn sl-btn-primary"
          onClick={() => setEditing({ name: '', slug: '' })}
        >
          <Plus size={16} />
          New category
        </button>
      </div>
      <div className="sl-card">
        {isLoading ? (
          <div className="sl-card-body" style={{ display: 'grid', gap: 10 }}>
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} height={40} radius={8} />
            ))}
          </div>
        ) : !data?.length ? (
          <EmptyState title="No categories yet">Create the first one.</EmptyState>
        ) : (
          <table className="sl-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Slug</th>
                <th>Streams</th>
                <th className="right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {data.map((c) => (
                <tr key={c.id}>
                  <td style={{ fontWeight: 500 }}>{c.name}</td>
                  <td>
                    <code>{c.slug}</code>
                  </td>
                  <td>{c.streams}</td>
                  <td className="right">
                    <div className="sl-row" style={{ gap: 6, justifyContent: 'flex-end' }}>
                      <button
                        type="button"
                        className="sl-btn sl-btn-sm"
                        onClick={() => setEditing({ id: c.id, name: c.name, slug: c.slug })}
                      >
                        <Pencil size={14} />
                        Edit
                      </button>
                      <button
                        type="button"
                        className="sl-btn sl-btn-sm sl-btn-danger"
                        aria-label={`Delete ${c.name}`}
                        onClick={() => void remove(c.id, c.name, c.streams)}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {editing && (
        <Modal
          open
          onOpenChange={(o) => !o && setEditing(null)}
          title={editing.id ? 'Edit category' : 'New category'}
        >
          <form onSubmit={save}>
            <div className="sl-field">
              <label className="sl-label" htmlFor="cat-name">
                Name
              </label>
              <input
                id="cat-name"
                className="sl-input"
                value={editing.name}
                onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                maxLength={40}
                required
                autoFocus
              />
            </div>
            <div className="sl-field">
              <label className="sl-label" htmlFor="cat-slug">
                Slug <span className="sl-subtle">(optional, used in links)</span>
              </label>
              <input
                id="cat-slug"
                className="sl-input"
                value={editing.slug}
                onChange={(e) => setEditing({ ...editing, slug: e.target.value })}
                placeholder="generated from the name"
                maxLength={40}
              />
            </div>
            <div className="sl-row" style={{ justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="sl-btn" onClick={() => setEditing(null)}>
                Cancel
              </button>
              <button
                type="submit"
                className="sl-btn sl-btn-primary"
                disabled={busy || editing.name.trim().length < 2}
              >
                {busy ? 'Saving…' : 'Save'}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}

export default function CategoriesPage() {
  return (
    <StaffOnly>
      <Categories />
    </StaffOnly>
  );
}
