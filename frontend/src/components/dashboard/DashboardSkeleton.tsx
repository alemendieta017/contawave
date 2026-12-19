import React from 'react';

export function DashboardSkeleton() {
  return (
    <div aria-label="Cargando resumen financiero" className="space-y-4 animate-pulse">
      {/* Row 1 */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="h-44 rounded-xl bg-muted border border-border" />
        <div className="h-44 rounded-xl bg-card border border-border p-5 space-y-3">
          <div className="h-4 w-32 rounded bg-muted" />
          <div className="h-8 w-44 rounded bg-muted" />
          <div className="space-y-2 pt-2">
            <div className="h-3 w-full rounded bg-muted" />
            <div className="h-3 w-4/5 rounded bg-muted" />
          </div>
        </div>
        <div className="h-44 rounded-xl bg-card border border-border p-5 space-y-3">
          <div className="h-4 w-32 rounded bg-muted" />
          <div className="h-8 w-44 rounded bg-muted" />
          <div className="space-y-2 pt-2">
            <div className="h-3 w-full rounded bg-muted" />
            <div className="h-3 w-3/4 rounded bg-muted" />
          </div>
        </div>
      </div>

      {/* Row 2 */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-8 h-80 rounded-xl bg-card border border-border p-5 space-y-4">
          <div className="h-5 w-36 rounded bg-muted" />
          <div className="h-56 w-full rounded-lg bg-muted" />
        </div>
        <div className="lg:col-span-4 h-80 rounded-xl bg-card border border-border p-5 space-y-4">
          <div className="h-5 w-40 rounded bg-muted" />
          <div className="h-44 w-44 mx-auto rounded-full bg-muted" />
        </div>
      </div>

      {/* Row 3 */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 h-72 rounded-xl bg-card border border-border p-5 space-y-4">
          <div className="h-5 w-48 rounded bg-muted" />
          <div className="h-48 w-full rounded-lg bg-muted" />
        </div>
        <div className="lg:col-span-5 h-72 rounded-xl bg-card border border-border p-5 space-y-3">
          <div className="h-5 w-32 rounded bg-muted" />
          <div className="h-4 w-full rounded bg-muted" />
          <div className="h-4 w-5/6 rounded bg-muted" />
          <div className="h-4 w-4/5 rounded bg-muted" />
        </div>
      </div>

      {/* Row 4 */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-6 h-72 rounded-xl bg-card border border-border p-5 space-y-3">
          <div className="h-5 w-44 rounded bg-muted" />
          <div className="h-12 w-full rounded-lg bg-muted" />
          <div className="h-12 w-full rounded-lg bg-muted" />
          <div className="h-12 w-full rounded-lg bg-muted" />
        </div>
        <div className="lg:col-span-6 h-72 rounded-xl bg-card border border-border p-5 space-y-3">
          <div className="h-5 w-44 rounded bg-muted" />
          <div className="h-12 w-full rounded-lg bg-muted" />
          <div className="h-12 w-full rounded-lg bg-muted" />
          <div className="h-12 w-full rounded-lg bg-muted" />
        </div>
      </div>
    </div>
  );
}
