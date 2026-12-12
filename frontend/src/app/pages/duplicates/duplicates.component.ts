import { Component, OnInit, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { LogApiService } from '../../services/log-api.service';
import { DuplicatesResponse } from '../../models/log.model';
import { formatIstTimestamp } from '../../utils/format';

@Component({
  selector: 'app-duplicates',
  standalone: true,
  imports: [RouterLink],
  template: `
    <div class="page-stack">
      <header class="page-header">
        <div>
          <h2>Duplicate Detection</h2>
          <p>Identify noisy, repeated log messages across services to reduce storage and alert fatigue.</p>
        </div>
        <button class="btn" (click)="loadDuplicates()" [disabled]="loading()">
          {{ loading() ? 'Scanning...' : 'Refresh Scan' }}
        </button>
      </header>

      @if (error()) {
        <div class="alert-banner danger">
          <span>{{ error() }}</span>
          <button class="btn btn-sm" (click)="loadDuplicates()">Retry</button>
        </div>
      }

      @if (data()) {
        <section class="kpi-grid">
          <article class="kpi-card">
            <span class="kpi-label">Duplicate Logs Detected</span>
            <strong class="kpi-value accent">{{ data()!.duplicate_count }}</strong>
            <small class="kpi-meta">Extra occurrences beyond first seen</small>
          </article>
          <article class="kpi-card">
            <span class="kpi-label">Total Logs Scanned</span>
            <strong class="kpi-value">{{ data()!.total_logs }}</strong>
            <small class="kpi-meta">Across all services</small>
          </article>
          <article class="kpi-card">
            <span class="kpi-label">Unique Messages</span>
            <strong class="kpi-value">{{ data()!.unique_messages }}</strong>
            <small class="kpi-meta">Distinct normalized payloads</small>
          </article>
          <article class="kpi-card">
            <span class="kpi-label">Deduplication Potential</span>
            <strong class="kpi-value green">{{ data()!.deduplication_rate.toFixed(1) }}%</strong>
            <small class="kpi-meta">Noise reduction ratio</small>
          </article>
        </section>

        <section class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">Grouped Duplicate Messages</h3>
              <p class="card-subtitle">Messages occurring more than once, sorted by frequency</p>
            </div>
          </div>

          @if (data()!.groups.length === 0) {
            <div class="state-box">
              No duplicate log messages found. Every stored message is currently unique.
            </div>
          } @else {
            <div class="table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Level</th>
                    <th>Repeated Message</th>
                    <th>Occurrences</th>
                    <th>Extra Duplicates</th>
                    <th>Services</th>
                    <th>Last Seen (IST)</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  @for (grp of data()!.groups; track grp.sample_id) {
                    <tr>
                      <td>
                        <span class="level-badge" [class]="grp.level.toLowerCase()">
                          <span class="level-dot" [class]="grp.level.toLowerCase()"></span>
                          {{ grp.level }}
                        </span>
                      </td>
                      <td class="msg-cell">{{ grp.message }}</td>
                      <td><strong>{{ grp.count }}</strong></td>
                      <td class="warn-text">+{{ grp.duplicate_count }}</td>
                      <td>
                        <div class="svc-pills">
                          @for (svc of grp.services; track svc) {
                            <span class="svc-pill">{{ svc }}</span>
                          }
                        </div>
                      </td>
                      <td class="mono nowrap">{{ formatIst(grp.last_seen) }}</td>
                      <td class="nowrap">
                        <a
                          [routerLink]="['/logs']"
                          [queryParams]="{ search: grp.message.slice(0, 60) }"
                          class="btn btn-sm">
                          Inspect
                        </a>
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
        </section>
      } @else if (loading()) {
        <section class="card"><div class="state-box">Analyzing duplicate log patterns...</div></section>
      }
    </div>
  `,
  styles: [`
    .page-stack { display: flex; flex-direction: column; gap: 18px; }
    .page-header { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; flex-wrap: wrap; }
    .page-header h2 { margin: 0; font-size: 22px; font-weight: 700; }
    .page-header p { margin: 4px 0 0; font-size: 13px; color: var(--text-secondary); }
    .kpi-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; }
    .kpi-card { background: var(--bg-surface); border: 1px solid var(--border-subtle); border-radius: 10px; padding: 16px; display: flex; flex-direction: column; gap: 8px; }
    .kpi-label { font-size: 12px; color: var(--text-secondary); }
    .kpi-value { font-size: 26px; font-weight: 700; }
    .kpi-value.accent { color: var(--color-warning); }
    .kpi-value.green { color: var(--color-success); }
    .kpi-meta { font-size: 11px; color: var(--text-muted); }
    .msg-cell { min-width: 240px; max-width: 460px; overflow-wrap: anywhere; }
    .warn-text { color: var(--color-warning); font-weight: 600; }
    .svc-pills { display: flex; gap: 6px; flex-wrap: wrap; }
    .svc-pill { font-size: 11px; padding: 2px 7px; border-radius: 5px; background: var(--bg-elevated); border: 1px solid var(--border-subtle); color: var(--text-secondary); }
    .nowrap { white-space: nowrap; color: var(--text-secondary); }
    @media (max-width: 900px) { .kpi-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
  `]
})
export class DuplicatesComponent implements OnInit {
  private readonly api = inject(LogApiService);

  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  protected readonly data = signal<DuplicatesResponse | null>(null);

  ngOnInit(): void {
    this.loadDuplicates();
  }

  loadDuplicates(): void {
    this.loading.set(true);
    this.error.set(null);
    this.api.getDuplicates(50).subscribe({
      next: res => {
        this.data.set(res);
        this.loading.set(false);
      },
      error: (err: Error) => {
        this.error.set(err.message);
        this.loading.set(false);
      }
    });
  }

  formatIst(ts: string): string {
    return formatIstTimestamp(ts);
  }
}
