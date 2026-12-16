import { useState } from 'react';
import { ChevronDown, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui';
import { cn } from '@/lib/utils';
import type { Fix, Problem } from '@/lib/gfx/types';

const DOT = {
  error: 'bg-red-400',
  warn: 'bg-amber-400',
  info: 'bg-muted',
};

export function Problems({ problems, onFix, onCompare }: {
  problems: Problem[];
  onFix: (fix: Fix) => void;
  onCompare: (name: string) => void;
}) {
  const [open, setOpen] = useState(false);

  if (!problems.length) {
    return (
      <p className="flex items-center gap-2 rounded-lg border border-line bg-surface px-4 py-3 text-xs text-muted">
        <ShieldCheck className="size-4 text-tertiary" aria-hidden />
        No issues found.
      </p>
    );
  }

  const worst = problems.some(p => p.severity === 'error') ? 'error'
    : problems.some(p => p.severity === 'warn') ? 'warn' : 'info';

  return (
    <div className="rounded-lg border border-line bg-surface">
      <button
        type="button"
        onClick={() => setOpen(value => !value)}
        aria-expanded={open}
        className="flex w-full items-center gap-2.5 px-4 py-3 text-left"
      >
        <span className={cn('size-1.5 shrink-0 rounded-full', DOT[worst])} aria-hidden />
        <span className="flex-1 text-xs text-foreground">
          {problems.length} issue{problems.length === 1 ? '' : 's'}
        </span>
        <ChevronDown
          className={cn('size-4 shrink-0 text-muted transition-transform', open && 'rotate-180')}
          aria-hidden
        />
      </button>

      {open ? (
        <ul className="grid gap-px border-t border-line bg-line">
          {problems.map(problem => (
            <li key={problem.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 bg-surface px-4 py-3">
              <span className={cn('size-1.5 shrink-0 rounded-full', DOT[problem.severity])} aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="break-words text-xs font-medium text-foreground">{problem.title}</p>
                <p className="mt-0.5 text-xs text-muted">{problem.detail}</p>
              </div>
              {problem.compare ? (
                <Button size="sm" onClick={() => onCompare(problem.compare as string)}>
                  Compare
                </Button>
              ) : null}
              {problem.fix ? (
                <Button size="sm" onClick={() => onFix(problem.fix as Fix)}>
                  {problem.fix.label}
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
