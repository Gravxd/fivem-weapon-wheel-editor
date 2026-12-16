import { useEffect, useRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'default' | 'primary' | 'danger' | 'ghost';
  size?: 'sm' | 'md';
};

const VARIANTS = {
  default: 'border-line-bright bg-surface-2 text-foreground hover:border-muted hover:bg-line',
  primary: 'border-transparent bg-accent/40 text-foreground hover:bg-accent/60',
  danger: 'border-red-900/60 bg-red-950/40 text-red-300 hover:border-red-700 hover:bg-red-950/70',
  ghost: 'border-transparent bg-transparent text-muted hover:border-line hover:text-foreground',
};

export function Button({ variant = 'default', size = 'md', className, ...props }: ButtonProps) {
  return (
    <button
      type="button"
      {...props}
      className={cn(
        'inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md border font-medium transition-colors',
        'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
        'disabled:pointer-events-none disabled:opacity-40',
        size === 'sm' ? 'px-2.5 py-1 text-xs' : 'px-3 py-1.5 text-sm',
        VARIANTS[variant],
        className,
      )}
    />
  );
}

export function Badge({ children, tone = 'default', className }: {
  children: ReactNode;
  tone?: 'default' | 'accent' | 'warn';
  className?: string;
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded border px-1.5 py-0.5 text-[11px] font-semibold leading-4 tracking-normal',
        tone === 'accent' && 'border-accent/30 bg-accent-dim text-tertiary',
        tone === 'warn' && 'border-amber-900/60 bg-amber-950/40 text-amber-300',
        tone === 'default' && 'border-line-bright bg-surface-2 text-foreground/85',
        className,
      )}
    >
      {children}
    </span>
  );
}

type ModalProps = {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  subtitle?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'md' | 'lg';
};

export function Modal({ open, onClose, title, subtitle, children, footer, size = 'md' }: ModalProps) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      onCancel={event => { event.preventDefault(); onClose(); }}
      // The browser can close a dialog itself, so tell the parent
      onClose={() => { if (open) onClose(); }}
      onClick={event => { if (event.target === ref.current) onClose(); }}
      className={cn(
        'w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-line bg-surface p-0 text-foreground shadow-2xl',
        size === 'lg' ? 'max-w-3xl' : 'max-w-lg',
      )}
    >
      <div className="flex max-h-[85vh] flex-col">
        <header className="flex items-start gap-3 border-b border-line px-5 py-4">
          <div className="min-w-0 flex-1">
            <h2 className="break-words text-sm font-medium text-foreground">{title}</h2>
            {subtitle ? <div className="mt-1 break-words text-xs text-muted">{subtitle}</div> : null}
          </div>
          <Button variant="ghost" size="sm" onClick={onClose} aria-label="Close" className="-mr-1 -mt-1">
            <X className="size-4" aria-hidden />
          </Button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>

        {footer ? (
          <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-line bg-surface-2 px-5 py-3">
            {footer}
          </footer>
        ) : null}
      </div>
    </dialog>
  );
}

export function Notice({ tone, children }: { tone: 'warn' | 'error' | 'info'; children: ReactNode }) {
  return (
    <p
      className={cn(
        'rounded-md border px-3 py-2 text-xs leading-relaxed',
        tone === 'error' && 'border-red-900/60 bg-red-950/30 text-red-200',
        tone === 'warn' && 'border-amber-900/50 bg-amber-950/25 text-amber-200',
        tone === 'info' && 'border-line-bright bg-surface-2 text-muted',
      )}
    >
      {children}
    </p>
  );
}
