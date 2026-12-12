import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { LogApiService } from '../../services/log-api.service';
import { LogEntry } from '../../models/log.model';
import { formatIstTimestamp } from '../../utils/format';

@Component({
  selector: 'app-log-detail',
  standalone: true,
  imports: [RouterLink],
  template: `
    <div class="page-stack">
      <header class="page-header">
        <div>
          <a routerLink="/logs" class="back-link">← Back to Log Explorer</a>
          <h2>Log Details</h2>
        </div>
        @if (log()) {
          <div class="header-controls">
            <button class="btn" (click)="copyJson()">
              {{ copied() ? 'Copied JSON' : 'Copy JSON' }}
            </button>
            <a [routerLink]="['/logs']" [queryParams]="{ service: log()!.service }" class="btn btn-primary">
              Filter by Service
            </a>
          </div>
        }
      </header>

      @if (loading()) {
        <section class="card"><div class="state-box">Loading log record...</div></section>
      } @else if (error()) {
        <div class="alert-banner danger">
          <span>{{ error() }}</span>
          <a routerLink="/logs" class="btn btn-sm">Back to Explorer</a>
        </div>
      } @else if (log()) {
        <section class="card">
          <div class="detail-top">
            <span class="level-badge" [class]="log()!.level.toLowerCase()">
              <span class="level-dot" [class]="log()!.level.toLowerCase()"></span>
              {{ log()!.level }}
            </span>
            <span class="mono id-pill">{{ log()!.id }}</span>
          </div>

          <div class="meta-grid">
            <div class="meta-item">
              <span class="meta-label">Timestamp (IST)</span>
              <strong class="mono">{{ formatIst(log()!.timestamp) }}</strong>
            </div>
            <div class="meta-item">
              <span class="meta-label">ISO Timestamp</span>
              <strong class="mono">{{ log()!.timestamp }}</strong>
            </div>
            <div class="meta-item">
              <span class="meta-label">Source</span>
              <strong>{{ log()!.source }}</strong>
            </div>
            <div class="meta-item">
              <span class="meta-label">Service</span>
              <strong>{{ log()!.service }}</strong>
            </div>
          </div>

          <div class="message-block">
            <span class="meta-label">Log Message</span>
            <pre class="message-pre">{{ log()!.message }}</pre>
          </div>

          <div class="message-block">
            <span class="meta-label">Structured JSON Payload</span>
            <pre class="json-pre">{{ prettyJson() }}</pre>
          </div>
        </section>
      }
    </div>
  `,
  styles: [`
    .page-stack { display: flex; flex-direction: column; gap: 18px; }
    .page-header { display: flex; justify-content: space-between; align-items: flex-end; gap: 16px; flex-wrap: wrap; }
    .back-link { display: inline-block; margin-bottom: 6px; font-size: 12px; color: var(--accent-primary); }
    .page-header h2 { margin: 0; font-size: 22px; font-weight: 700; }
    .header-controls { display: flex; gap: 10px; }
    .detail-top { display: flex; align-items: center; gap: 12px; margin-bottom: 20px; flex-wrap: wrap; }
    .id-pill { font-size: 12px; color: var(--text-secondary); background: var(--bg-elevated); padding: 4px 10px; border-radius: 6px; border: 1px solid var(--border-subtle); }
    .meta-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; margin-bottom: 20px; }
    .meta-item { background: var(--bg-elevated); border: 1px solid var(--border-subtle); border-radius: 8px; padding: 12px 14px; display: flex; flex-direction: column; gap: 6px; }
    .meta-label { font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em; color: var(--text-muted); font-weight: 600; }
    .meta-item strong { font-size: 13px; color: var(--text-primary); word-break: break-all; }
    .message-block { display: flex; flex-direction: column; gap: 8px; margin-top: 16px; }
    .message-pre, .json-pre { margin: 0; padding: 14px; border-radius: 8px; background: var(--bg-canvas); border: 1px solid var(--border-subtle); font-size: 13px; line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere; }
    .json-pre { color: #93c5fd; font-size: 12px; }
    @media (max-width: 640px) { .meta-grid { grid-template-columns: 1fr; } }
  `]
})
export class LogDetailComponent implements OnInit {
  private readonly api = inject(LogApiService);
  private readonly route = inject(ActivatedRoute);

  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  protected readonly log = signal<LogEntry | null>(null);
  protected readonly copied = signal(false);

  protected readonly prettyJson = computed(() =>
    this.log() ? JSON.stringify(this.log(), null, 2) : ''
  );

  ngOnInit(): void {
    const id = this.route.snapshot.paramMap.get('id') ?? '';
    this.api.getLogById(id).subscribe({
      next: entry => {
        this.log.set(entry);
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

  copyJson(): void {
    if (!this.log() || typeof navigator === 'undefined' || !navigator.clipboard) return;
    void navigator.clipboard.writeText(this.prettyJson()).then(() => {
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), 2000);
    });
  }
}
