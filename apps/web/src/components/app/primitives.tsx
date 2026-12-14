'use client';

/**
 * Shared, accessible UI primitives built on Radix (unstyled) + our design tokens.
 * Overlays portal into the `.sl-app` root (see PortalContainer) so they share all app styles;
 * `.sl-layer` also carries the design tokens for any overlay rendered outside the shell.
 */
import {
  createContext,
  useCallback,
  useContext,
  useState,
  type CSSProperties,
  type ReactNode
} from 'react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import * as Dialog from '@radix-ui/react-dialog';
import * as RTooltip from '@radix-ui/react-tooltip';
import { X } from 'lucide-react';

export { toast } from 'sonner';

/**
 * Element that portals (menus, dialogs, tooltips) mount into. The app shell sets it to the
 * `.sl-app` root so overlays inherit every app style; outside the shell it falls back to body.
 */
export const PortalContainer = createContext<HTMLElement | null>(null);
const usePortal = () => useContext(PortalContainer) ?? undefined;

/* ---------------- Dropdown menu ---------------- */

export function Menu({
  trigger,
  children,
  align = 'end',
  width = 200,
  onOpenChange
}: {
  onOpenChange?: (open: boolean) => void;
  trigger: ReactNode;
  children: ReactNode;
  align?: 'start' | 'center' | 'end';
  width?: number;
}) {
  const container = usePortal();
  return (
    <DropdownMenu.Root modal={false} onOpenChange={onOpenChange}>
      <DropdownMenu.Trigger asChild>{trigger}</DropdownMenu.Trigger>
      <DropdownMenu.Portal container={container}>
        <DropdownMenu.Content
          className="sl-layer sl-dmenu"
          align={align}
          sideOffset={6}
          collisionPadding={8}
          style={{ minWidth: width }}
        >
          {children}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

export function MenuItem({
  children,
  onSelect,
  danger,
  icon,
  href,
  external
}: {
  children: ReactNode;
  onSelect?: () => void;
  danger?: boolean;
  icon?: ReactNode;
  /** Render as a link (keeps native navigation, middle-click, etc.). */
  href?: string;
  /** Open the link in a new tab. */
  external?: boolean;
}) {
  const inner = (
    <>
      {icon && <span className="sl-dmenu-icon">{icon}</span>}
      <span className="sl-dmenu-text">{children}</span>
    </>
  );
  return (
    <DropdownMenu.Item
      className={`sl-dmenu-item ${danger ? 'danger' : ''}`}
      onSelect={onSelect}
      asChild={!!href}
    >
      {href ? (
        <a href={href} {...(external ? { target: '_blank', rel: 'noopener' } : {})}>
          {inner}
        </a>
      ) : (
        inner
      )}
    </DropdownMenu.Item>
  );
}

export const MenuSeparator = () => <DropdownMenu.Separator className="sl-dmenu-sep" />;

export const MenuLabel = ({ children }: { children: ReactNode }) => (
  <DropdownMenu.Label className="sl-dmenu-label">{children}</DropdownMenu.Label>
);

/* ---------------- Dialog ---------------- */

export function Modal({
  open,
  onOpenChange,
  title,
  description,
  children,
  width = 440
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  width?: number;
}) {
  const container = usePortal();
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal container={container}>
        <Dialog.Overlay className="sl-layer sl-overlay" />
        <Dialog.Content className="sl-layer sl-dialog" style={{ maxWidth: width }}>
          <div className="sl-dialog-head">
            <Dialog.Title className="sl-dialog-title">{title}</Dialog.Title>
            <Dialog.Close className="sl-icon-btn" aria-label="Close">
              <X size={18} />
            </Dialog.Close>
          </div>
          {description ? (
            <Dialog.Description className="sl-dialog-desc">{description}</Dialog.Description>
          ) : (
            <Dialog.Description className="sl-sr-only">{title}</Dialog.Description>
          )}
          <div className="sl-dialog-body">{children}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/* ---------------- Tooltip ---------------- */

export function Tip({
  label,
  children,
  side = 'top'
}: {
  label: ReactNode;
  children: ReactNode;
  side?: 'top' | 'bottom' | 'left' | 'right';
}) {
  const container = usePortal();
  return (
    <RTooltip.Root>
      <RTooltip.Trigger asChild>{children}</RTooltip.Trigger>
      <RTooltip.Portal container={container}>
        <RTooltip.Content className="sl-layer sl-tip" side={side} sideOffset={6}>
          {label}
        </RTooltip.Content>
      </RTooltip.Portal>
    </RTooltip.Root>
  );
}

/* ---------------- Skeleton ---------------- */

export function Skeleton({
  width = '100%',
  height = 14,
  radius = 6,
  style
}: {
  width?: number | string;
  height?: number | string;
  radius?: number;
  style?: CSSProperties;
}) {
  return (
    <span
      className="sl-skel"
      aria-hidden="true"
      style={{ width, height, borderRadius: radius, ...style }}
    />
  );
}

/** Placeholder for a stream/recording card while data loads. */
export function CardSkeleton() {
  return (
    <div className="sl-skel-card" aria-hidden="true">
      <Skeleton height="auto" radius={12} style={{ aspectRatio: '16 / 9' }} />
      <div style={{ display: 'flex', gap: 10, marginTop: 12 }}>
        <Skeleton width={34} height={34} radius={17} />
        <div style={{ flex: 1, display: 'grid', gap: 7 }}>
          <Skeleton width="85%" />
          <Skeleton width="55%" height={12} />
        </div>
      </div>
    </div>
  );
}

export function CardGridSkeleton({ count = 8 }: { count?: number }) {
  return (
    <div className="sl-vgrid" role="status" aria-label="Loading">
      {Array.from({ length: count }, (_, i) => (
        <CardSkeleton key={i} />
      ))}
    </div>
  );
}

/** Placeholder for a player page (video + title) while data loads. */
export function PlayerSkeleton() {
  return (
    <div role="status" aria-label="Loading">
      <Skeleton height="auto" radius={14} style={{ aspectRatio: '16 / 9' }} />
      <div style={{ display: 'flex', gap: 12, marginTop: 18, alignItems: 'center' }}>
        <Skeleton width={46} height={46} radius={23} />
        <div style={{ flex: 1, display: 'grid', gap: 8 }}>
          <Skeleton width="45%" height={18} />
          <Skeleton width="25%" height={12} />
        </div>
      </div>
    </div>
  );
}

/* ---------------- Confirm dialog ---------------- */

export interface ConfirmOptions {
  title: ReactNode;
  description?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  /** Red confirm button for destructive actions. */
  danger?: boolean;
}

type ConfirmFn = (opts: ConfirmOptions) => Promise<boolean>;
const ConfirmContext = createContext<ConfirmFn>(async (o) =>
  typeof window !== 'undefined' ? window.confirm(String(o.title)) : false
);

/** `const confirm = useConfirm(); if (await confirm({ title: 'Delete?', danger: true })) …` */
export const useConfirm = () => useContext(ConfirmContext);

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<(ConfirmOptions & { resolve: (v: boolean) => void }) | null>(
    null
  );
  const confirm = useCallback<ConfirmFn>(
    (opts) => new Promise<boolean>((resolve) => setState({ ...opts, resolve })),
    []
  );
  const close = (v: boolean) => {
    state?.resolve(v);
    setState(null);
  };
  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {state && (
        <Modal
          open
          onOpenChange={(o) => !o && close(false)}
          title={state.title}
          description={state.description}
          width={420}
        >
          <div className="sl-row" style={{ justifyContent: 'flex-end', gap: 8 }}>
            <button type="button" className="sl-btn" onClick={() => close(false)}>
              {state.cancelLabel ?? 'Cancel'}
            </button>
            <button
              type="button"
              className={`sl-btn ${state.danger ? 'sl-btn-danger-solid' : 'sl-btn-primary'}`}
              onClick={() => close(true)}
              autoFocus
            >
              {state.confirmLabel ?? 'Confirm'}
            </button>
          </div>
        </Modal>
      )}
    </ConfirmContext.Provider>
  );
}

/** Generic page placeholder (stat cards + a content card) for dashboard-style pages. */
export function PageSkeleton({ cards = 4 }: { cards?: number }) {
  return (
    <div role="status" aria-label="Loading" style={{ display: 'grid', gap: 16 }}>
      {cards > 0 && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: `repeat(${cards}, minmax(0, 1fr))`,
            gap: 16
          }}
        >
          {Array.from({ length: cards }, (_, i) => (
            <Skeleton key={i} height={104} radius={14} />
          ))}
        </div>
      )}
      <Skeleton height={300} radius={14} />
    </div>
  );
}
