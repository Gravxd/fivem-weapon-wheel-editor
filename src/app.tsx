import { WeaponWheelTool } from '@/components/weapon-wheel/tool';

export function App() {
  return (
    <div className="mx-auto w-full max-w-5xl px-6 py-14 sm:py-20">
      <h1 className="font-display text-2xl font-bold tracking-tight text-foreground">
        Weapon Wheel Editor
      </h1>

      <div className="mt-8">
        <WeaponWheelTool />
      </div>
    </div>
  );
}
