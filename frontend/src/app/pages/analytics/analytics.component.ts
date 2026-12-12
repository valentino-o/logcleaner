import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { LogApiService } from '../../services/log-api.service';
import { AnalyticsResponse } from '../../models/log.model';
import { buildTimeSeriesPath } from '../../utils/format';

@Component({
  selector: 'app-analytics',
  standalone: true,
  imports: [RouterLink],
  template: `
    <div class="page-stack">
      <header class="page-header">
        <div>
          <h2>Analytics &amp; Trends</h2>
          <p>Time-series volume, service-wise breakdown, error trend detection, and IST date-range analytics.</p>
        </div>
        <button class="btn" (click)="loadAnalytics()" [disabled]="loading()">
          {{ loading() ? 'Analyzing...' : 'Refresh Analytics' }}
        </button>
      </header>

      <section class="card filter-card">
        <div class="filter-row">
          <div class="field">
            <label for="aStart">Start Date (IST)</label>
            <input id="aStart" class="input" type="date" [value]="startDate()" (change)="onStart($event)" />
          </div>
          <div class="field">
            <label for="aEnd">End Date (IST)</label>
            <input id="aEnd" class="input" type="date" [value]="endDate()" (change)="onEnd($event)" />
          </div>
          <div class="field">
            <label for="aThresh">Error Alert Threshold (%)</label>
            <input id="aThresh" class="input" type="number" min="1" max="100" [value]="threshold()" (change)="onThreshold($event)" />
          </div>
          <div class="filter-actions">
            <button class="btn btn-primary" (click)="loadAnalytics()">Apply Range</button>
            <button class="btn" (click)="resetFilters()">Reset</button>
          </div>
        </div>
      </section>

      @if (error()) {
        <div class="alert-banner danger">
          <span>{{ error() }}</span>
          <button class="btn btn-sm" (click)="loadAnalytics()">Retry</button>
        </div>
      }

      @if (analytics()) {
        <section class="trend-grid">
          <article class="card trend-card">
            <span class="meta-label">Error Rate Status</span>
            <div class="trend-main">
              <strong>{{ analytics()!.error_trend.recent_error_rate.toFixed(1) }}%</strong>
              <span class="status-pill" [class.alert]="analytics()!.error_trend.alert_triggered">
                {{ analytics()!.error_trend.alert_triggered ? 'ALERT TRIGGERED' : 'WITHIN THRESHOLD' }}
              </span>
            </div>
            <small class="meta-sub">
              Threshold: {{ analytics()!.error_trend.threshold_percent }}% ·
              {{ analytics()!.error_trend.recent_errors }} errors in {{ analytics()!.error_trend.recent_total }} recent logs
            </small>
          </article>

          <article class="card trend-card">
            <span class="meta-label">Error Trend Direction</span>
            <div class="trend-main">
              <strong class="cap">{{ analytics()!.error_trend.direction }}</strong>
              <span class="delta-pill" [class]="analytics()!.error_trend.direction">
                {{ analytics()!.error_trend.change_percent >= 0 ? '+' : '' }}{{ analytics()!.error_trend.change_percent.toFixed(1) }}%
              </span>
            </div>
            <small class="meta-sub">
              Recent window: {{ analytics()!.error_trend.recent_errors }} vs Previous window: {{ analytics()!.error_trend.previous_errors }}
            </small>
          </article>

          <article class="card trend-card">
            <span class="meta-label">Range Total &amp; Duplicates</span>
            <div class="trend-main">
              <strong>{{ analytics()!.total_logs }}</strong>
              <span class="dup-pill">{{ analytics()!.duplicate_count }} duplicates</span>
            </div>
            <small class="meta-sub">Filtered across Asia/Kolkata boundaries</small>
          </article>
        </section>

        <section class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">Log Volume &amp; Error Overlay Over Time</h3>
              <p class="card-subtitle">Total volume (blue) vs Error count (red) in IST buckets</p>
            </div>
          </div>

          @if (analytics()!.time_series.length === 0) {
            <div class="state-box">No log volume data found for this date range.</div>
          } @else {
            <div class="chart-shell">
              <svg viewBox="0 0 720 220" class="line-svg" preserveAspectRatio="none">
                <defs>
                  <linearGradient id="analyticsArea" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stop-color="#3b82f6" stop-opacity="0.35" />
                    <stop offset="100%" stop-color="#3b82f6" stop-opacity="0.02" />
                  </linearGradient>
                </defs>
                <path [attr.d]="totalPath().areaPath" fill="url(#analyticsArea)" />
                <path [attr.d]="totalPath().linePath" fill="none" stroke="#3b82f6" stroke-width="2.5" vector-effect="non-scaling-stroke" />
                <path [attr.d]="errorPath().linePath" fill="none" stroke="#f43f5e" stroke-width="2" vector-effect="non-scaling-stroke" />
                @for (pt of totalPath().points; track pt.label + $index) {
                  <circle [attr.cx]="pt.x" [attr.cy]="pt.y" r="3" fill="#60a5fa">
                    <title>{{ pt.label }} — Total: {{ pt.value }}</title>
                  </circle>
                }
              </svg>
              <div class="x-labels">
                @for (lbl of xAxisLabels(); track lbl) {
                  <span>{{ lbl }}</span>
                }
              </div>
            </div>
          }
        </section>

        <section class="two-col">
          <article class="card">
            <div class="card-header">
              <div>
                <h3 class="card-title">Level Breakdown</h3>
                <p class="card-subtitle">Distribution across severity levels</p>
              </div>
            </div>

            <div class="bars-list">
              @for (lvl of ['ERROR', 'WARNING', 'INFO', 'DEBUG']; track lvl) {
                <div class="bar-row">
                  <div class="bar-label">
                    <span class="level-dot" [class]="lvl.toLowerCase()"></span>
                    <span>{{ lvl }}</span>
                    <strong>{{ analytics()!.level_counts[lvl] || 0 }}</strong>
                  </div>
                  <div class="bar-track">
                    <div
                      class="bar-fill"
                      [class]="lvl.toLowerCase()"
                      [style.width.%]="levelPercent(lvl)">
                    </div>
                  </div>
                </div>
              }
            </div>
          </article>

          <article class="card">
            <div class="card-header">
              <div>
                <h3 class="card-title">Service-Wise Distribution</h3>
                <p class="card-subtitle">Top active services ranked by log volume</p>
              </div>
            </div>

            @if (analytics()!.services.length === 0) {
              <div class="state-box">No service metrics available.</div>
            } @else {
              <div class="table-wrap">
                <table class="data-table">
                  <thead>
                    <tr>
                      <th>Service</th>
                      <th>Total</th>
                      <th>Error</th>
                      <th>Warn</th>
                      <th>Info</th>
                      <th>Debug</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (svc of analytics()!.services; track svc.service) {
                      <tr>
                        <td>
                          <a [routerLink]="['/logs']" [queryParams]="{ service: svc.service }" class="svc-link">
                            {{ svc.service }}
                          </a>
                        </td>
                        <td><strong>{{ svc.total }}</strong></td>
                        <td class="err-cell">{{ svc.error }}</td>
                        <td class="warn-cell">{{ svc.warning }}</td>
                        <td>{{ svc.info }}</td>
                        <td>{{ svc.debug }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            }
          </article>
        </section>
      } @else if (loading()) {
        <section class="card"><div class="state-box">Computing analytics...</div></section>
      }
    </div>
  `,
  styles: [`
    .page-stack { display: flex; flex-direction: column; gap: 18px; }
    .page-header { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; flex-wrap: wrap; }
    .page-header h2 { margin: 0; font-size: 22px; font-weight: 700; }
    .page-header p { margin: 4px 0 0; font-size: 13px; color: var(--text-secondary); }
    .filter-card { padding: 16px 20px; }
    .filter-row { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)) auto; gap: 12px; align-items: end; }
    .field { display: flex; flex-direction: column; gap: 6px; }
    .field label { font-size: 11px; font-weight: 600; color: var(--text-secondary); text-transform: uppercase; letter-spacing: 0.04em; }
    .filter-actions { display: flex; gap: 8px; }
    .trend-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px; }
    .trend-card { display: flex; flex-direction: column; gap: 10px; }
    .meta-label { font-size: 12px; color: var(--text-secondary); }
    .trend-main { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
    .trend-main strong { font-size: 24px; }
    .cap { text-transform: capitalize; }
    .meta-sub { font-size: 11px; color: var(--text-muted); }
    .status-pill, .delta-pill, .dup-pill { padding: 3px 8px; border-radius: 6px; font-size: 11px; font-weight: 600; background: rgba(16, 185, 129, 0.14); color: #6ee7b7; }
    .status-pill.alert, .delta-pill.increasing { background: rgba(244, 63, 94, 0.15); color: #fda4af; }
    .delta-pill.stable { background: rgba(148, 163, 184, 0.16); color: var(--text-secondary); }
    .dup-pill { background: rgba(245, 158, 11, 0.15); color: #fcd34d; }
    .chart-shell { display: flex; flex-direction: column; gap: 8px; }
    .line-svg { width: 100%; height: 210px; background: repeating-linear-gradient(to bottom, transparent 0, transparent 50px, rgba(50,65,93,0.35) 51px); border-radius: 6px; }
    .x-labels { display: flex; justify-content: space-between; font-size: 11px; color: var(--text-muted); }
    .two-col { display: grid; grid-template-columns: 1fr 1.3fr; gap: 16px; }
    .bars-list { display: flex; flex-direction: column; gap: 14px; }
    .bar-row { display: flex; flex-direction: column; gap: 6px; }
    .bar-label { display: flex; align-items: center; gap: 8px; font-size: 13px; }
    .bar-label strong { margin-left: auto; }
    .bar-track { height: 10px; border-radius: 999px; background: var(--bg-elevated); overflow: hidden; }
    .bar-fill { height: 100%; border-radius: 999px; }
    .bar-fill.info { background: var(--color-info); }
    .bar-fill.warning { background: var(--color-warning); }
    .bar-fill.error { background: var(--color-error); }
    .bar-fill.debug { background: var(--color-debug); }
    .svc-link { color: var(--accent-primary); font-weight: 500; }
    .err-cell { color: var(--color-error); font-weight: 600; }
    .warn-cell { color: var(--color-warning); font-weight: 600; }
    @media (max-width: 960px) { .filter-row, .trend-grid, .two-col { grid-template-columns: 1fr; } }
  `]
})
export class AnalyticsComponent implements OnInit {
  private readonly api = inject(LogApiService);

  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  protected readonly analytics = signal<AnalyticsResponse | null>(null);

  protected readonly startDate = signal('');
  protected readonly endDate = signal('');
  protected readonly threshold = signal(Number(localStorage.getItem('logcleaner_threshold') || '20'));

  protected readonly totalPath = computed(() =>
    buildTimeSeriesPath(this.analytics()?.time_series ?? [], 720, 220, b => b.total)
  );

  protected readonly errorPath = computed(() => {
    const series = this.analytics()?.time_series ?? [];
    const maxTotal = Math.max(...series.map(b => b.total), 1);
    return buildTimeSeriesPath(series, 720, 220, b => b.error, maxTotal);
  });

  protected readonly xAxisLabels = computed(() => {
    const series = this.analytics()?.time_series ?? [];
    if (series.length <= 6) return series.map(b => b.bucket);
    const step = Math.ceil(series.length / 6);
    return series.filter((_, i) => i % step === 0 || i === series.length - 1).map(b => b.bucket);
  });

  ngOnInit(): void {
    this.loadAnalytics();
  }

  loadAnalytics(): void {
    this.loading.set(true);
    this.error.set(null);

    this.api
      .getAnalytics({
        start: this.startDate(),
        end: this.endDate(),
        threshold: this.threshold()
      })
      .subscribe({
        next: res => {
          this.analytics.set(res);
          this.loading.set(false);
        },
        error: (err: Error) => {
          this.error.set(err.message);
          this.loading.set(false);
        }
      });
  }

  onStart(event: Event): void {
    this.startDate.set((event.target as HTMLInputElement).value);
  }

  onEnd(event: Event): void {
    this.endDate.set((event.target as HTMLInputElement).value);
  }

  onThreshold(event: Event): void {
    const val = Math.min(100, Math.max(1, Number((event.target as HTMLInputElement).value) || 20));
    this.threshold.set(val);
    localStorage.setItem('logcleaner_threshold', String(val));
  }

  resetFilters(): void {
    this.startDate.set('');
    this.endDate.set('');
    this.loadAnalytics();
  }

  levelPercent(lvl: string): number {
    const total = this.analytics()?.total_logs ?? 0;
    if (!total) return 0;
    const count = this.analytics()?.level_counts[lvl] ?? 0;
    return (count / total) * 100;
  }
}
