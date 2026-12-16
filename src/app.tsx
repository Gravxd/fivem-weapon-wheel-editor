import { Star } from 'lucide-react';
import { WeaponWheelTool } from '@/components/weapon-wheel/tool';

function GitHubIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M12 1.27a11 11 0 0 0-3.48 21.46c.55.09.73-.24.73-.53v-1.85c-3.03.66-3.67-1.45-3.67-1.45-.5-1.26-1.21-1.6-1.21-1.6-.99-.68.07-.67.07-.67 1.09.08 1.67 1.12 1.67 1.12.97 1.66 2.54 1.18 3.16.9.1-.7.38-1.18.69-1.45-2.42-.27-4.96-1.21-4.96-5.38 0-1.19.42-2.16 1.12-2.92-.11-.28-.49-1.39.11-2.89 0 0 .92-.29 3 1.12a10.4 10.4 0 0 1 5.5 0c2.08-1.41 3-1.12 3-1.12.6 1.5.22 2.61.11 2.89.7.76 1.12 1.73 1.12 2.92 0 4.18-2.55 5.1-4.98 5.37.39.34.74 1.01.74 2.04v3.02c0 .29.19.63.74.53A11 11 0 0 0 12 1.27" />
    </svg>
  );
}

export function App() {
  return (
    <div className="mx-auto w-full max-w-5xl px-6 py-14 sm:py-20">
      <header className="flex flex-col gap-3">
        <h1 className="font-brand text-2xl text-foreground sm:text-[28px]">
          Weapon Wheel Editor
        </h1>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-xs text-muted">
          <span>
            Edit GTA V &amp; FiveM <code className="font-mono text-foreground/90">hud.gfx</code> weapon icons locally.
          </span>
          <span className="text-line-bright" aria-hidden>·</span>
          <a
            href="https://github.com/Gravxd/fivem-weapon-wheel-editor"
            target="_blank"
            rel="noopener noreferrer"
            className="group inline-flex items-center gap-1.5 rounded-md border border-line bg-surface px-2.5 py-1 text-xs font-medium text-muted transition-colors hover:border-line-bright hover:bg-surface-2 hover:text-foreground"
          >
            <GitHubIcon className="size-3.5 text-foreground/80 transition-colors group-hover:text-foreground" />
            <span className="font-mono text-[11px]">Gravxd/fivem-weapon-wheel-editor</span>
            <span className="mx-0.5 h-3 w-px bg-line-bright" aria-hidden />
            <Star className="size-3 text-muted transition-colors group-hover:fill-amber-400 group-hover:text-amber-400" aria-hidden />
            <span>Star</span>
          </a>
        </div>
      </header>

      <div className="mt-8">
        <WeaponWheelTool />
      </div>
    </div>
  );
}
