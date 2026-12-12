import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { Subscription, forkJoin } from 'rxjs';
import { LogApiService } from '../../services/log-api.service';
import { AnalyticsResponse, LogEntry } from '../../models/log.model';
import { buildTimeSeriesPath, formatIstTimestamp } from '../../utils/format';

@Component({
  selector: 'app-overview',
  standalone: true,
  imports: [RouterLink],
  template: `
    <div class="page-stack">
      <header class="page-header">
        <div>
          <h2>System Overview</h2>
          <p>Real-time log health, severity breakdown, and recent activity (Asia/Kolkata).</p>
        </div>
        <div class="header-controls">
          <button class="btn" (click)="loadOverview()" [disabled]="loading()">
            {{ loading() ? 'Refreshing...' : 'Refresh' }}
          </button>
          <a routerLink="/ingest" class="btn btn-primary">+ Ingest Logs</a>
        </div>
      </header>

      @if (error()) {
        <div class="alert-banner danger">
          <span>{{ error() }}</span>
          <button class="btn btn-sm" (click)="loadOverview()">Retry</button>
        </div>
      }

      @if (analytics()?.error_trend?.alert_triggered) {
        <div class="alert-banner danger">
          <span>
            <strong>High Error Rate Alert:</strong>
            Recent error rate is {{ analytics()!.error_trend.recent_error_rate.toFixed(1) }}%
            (threshold {{ analytics()!.error_trend.threshold_percent }}%).
          </span>
          <a routerLink="/analytics" class="btn btn-sm">Inspect Trend</a>
        </div>
      }

      <section class="kpi-grid">
        <article class="kpi-card">
          <span class="kpi-label">Total Logs</span>
          <strong class="kpi-value">{{ totalLogs() }}</strong>
          <small class="kpi-meta">{{ duplicateCount() }} duplicates detected</small>
        </article>
        <article class="kpi-card">
          <span class="kpi-label"><span class="level-dot error"></span> Error Logs</span>
          <strong class="kpi-value error-val">{{ levelCounts()['ERROR'] || 0 }}</strong>
          <small class="kpi-meta">{{ levelPct('ERROR') }}% of total</small>
        </article>
        <article class="kpi-card">
          <span class="kpi-label"><span class="level-dot warning"></span> Warning Logs</span>
          <strong class="kpi-value warn-val">{{ levelCounts()['WARNING'] || 0 }}</strong>
          <small class="kpi-meta">{{ levelPct('WARNING') }}% of total</small>
        </article>
        <article class="kpi-card">
          <span class="kpi-label"><span class="level-dot info"></span> Info Logs</span>
          <strong class="kpi-value info-val">{{ levelCounts()['INFO'] || 0 }}</strong>
          <small class="kpi-meta">{{ levelPct('INFO') }}% of total</small>
        </article>
        <article class="kpi-card">
          <span class="kpi-label"><span class="level-dot debug"></span> Debug Logs</span>
          <strong class="kpi-value debug-val">{{ levelCounts()['DEBUG'] || 0 }}</strong>
          <small class="kpi-meta">{{ levelPct('DEBUG') }}% of total</small>
        </article>
      </section>

      <section class="charts-grid">
        <article class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">Logs Over Time</h3>
              <p class="card-subtitle">Event volume across IST time buckets</p>
            </div>
            <a routerLink="/analytics" class="btn btn-sm">Full Analytics</a>
          </div>

          @if (loading() && !analytics()) {
            <div class="state-box">Loading time-series metrics...</div>
          } @else if (timeSeries().length === 0) {
            <div class="state-box">
              No log events recorded yet. <a routerLink="/ingest" class="text-link">Ingest sample logs</a> to populate charts.
            </div>
          } @else {
            <div class="chart-shell">
              <svg viewBox="0 0 640 200" class="line-svg" preserveAspectRatio="none">
                <defs>
                  <linearGradient id="overviewArea" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stop-color="#3b82f6" stop-opacity="0.4" />
                    <stop offset="100%" stop-color="#3b82f6" stop-opacity="0.02" />
                  </linearGradient>
                </defs>
                <path [attr.d]="chartGeom().areaPath" fill="url(#overviewArea)" />
                <path [attr.d]="chartGeom().linePath" fill="none" stroke="#3b82f6" stroke-width="2.5" vector-effect="non-scaling-stroke" />
                @for (pt of chartGeom().points; track pt.label + $index) {
                  <circle [attr.cx]="pt.x" [attr.cy]="pt.y" r="3.5" fill="#60a5fa">
                    <title>{{ pt.label }}: {{ pt.value }} logs</title>
                  </circle>
                }
              </svg>
              <div class="x-labels">
                @for (b of xAxisLabels(); track b) {
                  <span>{{ b }}</span>
                }
              </div>
            </div>
          }
        </article>

        <article class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">Log-Level Distribution</h3>
              <p class="card-subtitle">Share of severity levels</p>
            </div>
          </div>

          @if (totalLogs() === 0) {
            <div class="state-box">No distribution data available.</div>
          } @else {
            <div class="dist-stack">
              <div class="stacked-bar" aria-label="Log level distribution bar">
                @for (lvl of levels; track lvl.key) {
                  @if (levelPctNum(lvl.key) > 0) {
                    <div
                      class="bar-segment"
                      [class]="lvl.key.toLowerCase()"
                      [style.width.%]="levelPctNum(lvl.key)"
                      [title]="lvl.key + ': ' + (levelCounts()[lvl.key] || 0)">
                    </div>
                  }
                }
              </div>

              <div class="dist-rows">
                @for (lvl of levels; track lvl.key) {
                  <div class="dist-row">
                    <div class="dist-left">
                      <span class="level-dot" [class]="lvl.key.toLowerCase()"></span>
                      <span>{{ lvl.key }}</span>
                    </div>
                    <div class="dist-right">
                      <strong>{{ levelCounts()[lvl.key] || 0 }}</strong>
                      <span class="muted">{{ levelPct(lvl.key) }}%</span>
                    </div>
                  </div>
                }
              </div>
            </div>
          }
        </article>
      </section>

      <section class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">Recent Activity</h3>
            <p class="card-subtitle">Latest ingested logs (click a row for full details)</p>
          </div>
          <a routerLink="/logs" class="btn btn-sm">Open Log Explorer</a>
        </div>

        @if (loading() && recentLogs().length === 0) {
          <div class="state-box">Loading recent logs...</div>
        } @else if (recentLogs().length === 0) {
          <div class="state-box">
            No logs in database yet. Head to <a routerLink="/ingest" class="text-link">Ingestion</a> to add or load sample logs.
          </div>
        } @else {
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Timestamp (IST)</th>
                  <th>Level</th>
                  <th>Service</th>
                  <th>Source</th>
                  <th>Message</th>
                </tr>
              </thead>
              <tbody>
                @for (log of recentLogs(); track log.id) {
                  <tr class="clickable" (click)="openDetail(log.id)">
                    <td class="mono muted-cell">{{ formatTime(log.timestamp) }}</td>
                    <td>
                      <span class="level-badge" [class]="log.level.toLowerCase()">
                        <span class="level-dot" [class]="log.level.toLowerCase()"></span>
                        {{ log.level }}
                      </span>
                    </td>
                    <td>{{ log.service }}</td>
                    <td class="muted-cell">{{ log.source }}</td>
                    <td class="msg-cell">{{ log.message }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      </section>
    </div>
  `,
  styles: [`
    .page-stack { display: flex; flex-direction: column; gap: 20px; }
    .page-header { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; flex-wrap: wrap; }
    .page-header h2 { margin: 0; font-size: 22px; font-weight: 700; }
    .page-header p { margin: 4px 0 0; font-size: 13px; color: var(--text-secondary); }
    .header-controls { display: flex; gap: 10px; }
    .kpi-grid { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 12px; }
    .kpi-card { background: var(--bg-surface); border: 1px solid var(--border-subtle); border-radius: 10px; padding: 16px; display: flex; flex-direction: column; gap: 8px; }
    .kpi-label { display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--text-secondary); }
    .kpi-value { font-size: 26px; font-weight: 700; line-height: 1.1; }
    .kpi-meta { font-size: 11px; color: var(--text-muted); }
    .error-val { color: var(--color-error); }
    .warn-val { color: var(--color-warning); }
    .info-val { color: var(--color-info); }
    .debug-val { color: var(--color-debug); }
    .charts-grid { display: grid; grid-template-columns: 1.6fr 1fr; gap: 16px; }
    .chart-shell { display: flex; flex-direction: column; gap: 8px; }
    .line-svg { width: 100%; height: 190px; background: repeating-linear-gradient(to bottom, transparent 0, transparent 46px, rgba(50,65,93,0.35) 47px); border-radius: 6px; }
    .x-labels { display: flex; justify-content: space-between; font-size: 11px; color: var(--text-muted); }
    .dist-stack { display: flex; flex-direction: column; gap: 18px; }
    .stacked-bar { display: flex; height: 14px; border-radius: 999px; overflow: hidden; background: var(--bg-elevated); }
    .bar-segment.info { background: var(--color-info); }
    .bar-segment.warning { background: var(--color-warning); }
    .bar-segment.error { background: var(--color-error); }
    .bar-segment.debug { background: var(--color-debug); }
    .dist-rows { display: flex; flex-direction: column; gap: 12px; }
    .dist-row { display: flex; justify-content: space-between; align-items: center; font-size: 13px; }
    .dist-left { display: flex; align-items: center; gap: 8px; color: var(--text-secondary); }
    .dist-right { display: flex; align-items: center; gap: 10px; }
    .muted { color: var(--text-muted); font-size: 12px; min-width: 42px; text-align: right; }
    .muted-cell { color: var(--text-secondary); white-space: nowrap; }
    .msg-cell { min-width: 240px; max-width: 520px; overflow-wrap: anywhere; }
    .text-link { color: var(--accent-primary); text-decoration: underline; }
    @media (max-width: 1100px) { .kpi-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); } .charts-grid { grid-template-columns: 1fr; } }
    @media (max-width: 640px) { .kpi-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
  `]
})
export class OverviewComponent implements OnInit, OnDestroy {
  private readonly api = inject(LogApiService);
  private readonly router = inject(Router);
  private streamSub?: Subscription;

  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly analytics = signal<AnalyticsResponse | null>(null);
  protected readonly recentLogs = signal<LogEntry[]>([]);

  protected readonly levels = [
    { key: 'ERROR' },
    { key: 'WARNING' },
    { key: 'INFO' },
    { key: 'DEBUG' }
  ];

  protected readonly levelCounts = computed(() => this.analytics()?.level_counts ?? {});
  protected readonly totalLogs = computed(() => this.analytics()?.total_logs ?? 0);
  protected readonly duplicateCount = computed(() => this.analytics()?.duplicate_count ?? 0);
  protected readonly timeSeries = computed(() => this.analytics()?.time_series ?? []);

  protected readonly chartGeom = computed(() =>
    buildTimeSeriesPath(this.timeSeries(), 640, 200, b => b.total)
  );

  protected readonly xAxisLabels = computed(() => {
    const series = this.timeSeries();
    if (series.length <= 6) return series.map(b => b.bucket);
    const step = Math.ceil(series.length / 6);
    return series.filter((_, i) => i % step === 0 || i === series.length - 1).map(b => b.bucket);
  });

  ngOnInit(): void {
    this.loadOverview();
    this.streamSub = this.api.streamLogs().subscribe(() => {
      this.loadOverview(true);
    });
  }

  ngOnDestroy(): void {
    this.streamSub?.unsubscribe();
  }

  loadOverview(silent = false): void {
    if (!silent) this.loading.set(true);
    this.error.set(null);

    const savedThreshold = Number(localStorage.getItem('logcleaner_threshold') || '20');
    forkJoin({
      analytics: this.api.getAnalytics({ threshold: savedThreshold }),
      logs: this.api.getLogs({ page: 1, limit: 8 })
    }).subscribe({
      next: ({ analytics, logs }) => {
        this.analytics.set(analytics);
        this.recentLogs.set(logs.logs ?? []);
        this.loading.set(false);
      },
      error: (err: Error) => {
        this.error.set(err.message);
        this.loading.set(false);
      }
    });
  }

  levelPctNum(level: string): number {
    const total = this.totalLogs();
    if (!total) return 0;
    return ((this.levelCounts()[level] || 0) / total) * 100;
  }

  levelPct(level: string): string {
    return this.levelPctNum(level).toFixed(1);
  }

  formatTime(ts: string): string {
    return formatIstTimestamp(ts);
  }

  openDetail(id: string): void {
    void this.router.navigate(['/logs', id]);
  }
}
