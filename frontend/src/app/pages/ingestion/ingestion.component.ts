import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { LogApiService } from '../../services/log-api.service';
import { LogLevel } from '../../models/log.model';
import { buildSampleBulkLogs } from '../../utils/format';

type IngestTab = 'manual' | 'raw' | 'bulk';

@Component({
  selector: 'app-ingestion',
  standalone: true,
  imports: [FormsModule, RouterLink],
  template: `
    <div class="page-stack">
      <header class="page-header">
        <div>
          <h2>Log Ingestion</h2>
          <p>Submit structured logs, parse raw log lines, or ingest bulk logs transactionally.</p>
        </div>
        <a routerLink="/logs" class="btn">View Log Explorer</a>
      </header>

      <div class="tabs">
        <button class="tab-btn" [class.active]="activeTab() === 'manual'" (click)="switchTab('manual')">
          Manual Structured Log
        </button>
        <button class="tab-btn" [class.active]="activeTab() === 'raw'" (click)="switchTab('raw')">
          Raw Text Line
        </button>
        <button class="tab-btn" [class.active]="activeTab() === 'bulk'" (click)="switchTab('bulk')">
          Bulk Log Ingestion
        </button>
      </div>

      @if (successMessage()) {
        <div class="alert-banner success">
          <span>{{ successMessage() }}</span>
          <a routerLink="/logs" class="btn btn-sm">Inspect in Explorer</a>
        </div>
      }

      @if (errorMessage()) {
        <div class="alert-banner danger">
          <span>{{ errorMessage() }}</span>
        </div>
      }

      @if (activeTab() === 'manual') {
        <section class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">Create Single Log</h3>
              <p class="card-subtitle">Posts JSON payload to <code class="mono">POST /api/v1/logs</code></p>
            </div>
          </div>

          <form class="form-grid" (ngSubmit)="submitManual()">
            <div class="field">
              <label for="manualLevel">Severity Level *</label>
              <select id="manualLevel" name="level" class="select" [(ngModel)]="manualLevel">
                <option value="INFO">INFO</option>
                <option value="WARNING">WARNING</option>
                <option value="ERROR">ERROR</option>
                <option value="DEBUG">DEBUG</option>
              </select>
            </div>

            <div class="field">
              <label for="manualSource">Source *</label>
              <input
                id="manualSource"
                name="source"
                class="input"
                type="text"
                placeholder="e.g. auth-service"
                [(ngModel)]="manualSource"
                required />
            </div>

            <div class="field">
              <label for="manualService">Service (optional)</label>
              <input
                id="manualService"
                name="service"
                class="input"
                type="text"
                placeholder="Defaults to source if empty"
                [(ngModel)]="manualService" />
            </div>

            <div class="field full">
              <label for="manualMessage">Message *</label>
              <textarea
                id="manualMessage"
                name="message"
                class="textarea"
                rows="3"
                placeholder="e.g. Payment gateway timeout while confirming orderID=88412"
                [(ngModel)]="manualMessage"
                required></textarea>
            </div>

            <div class="form-actions full">
              <button type="submit" class="btn btn-primary" [disabled]="submitting()">
                {{ submitting() ? 'Submitting...' : 'Submit Log' }}
              </button>
            </div>
          </form>
        </section>
      }

      @if (activeTab() === 'raw') {
        <section class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">Raw Text Log Ingestion</h3>
              <p class="card-subtitle">
                Posts plain text to <code class="mono">POST /api/v1/logs/ingest</code>.
                Format: <code class="mono">YYYY-MM-DD HH:MM:SS LEVEL SOURCE MESSAGE</code>
              </p>
            </div>
            <button type="button" class="btn btn-sm" (click)="fillRawExample()">Fill Example</button>
          </div>

          <form class="form-stack" (ngSubmit)="submitRaw()">
            <div class="field">
              <label for="rawLine">Raw Log Line *</label>
              <input
                id="rawLine"
                name="rawLine"
                class="input mono"
                type="text"
                placeholder="2026-12-12 00:45:00 ERROR auth-service Invalid JWT token detected"
                [(ngModel)]="rawLine"
                required />
            </div>

            <div class="form-actions">
              <button type="submit" class="btn btn-primary" [disabled]="submitting()">
                {{ submitting() ? 'Parsing & Saving...' : 'Ingest Raw Log' }}
              </button>
            </div>
          </form>
        </section>
      }

      @if (activeTab() === 'bulk') {
        <section class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">Bulk Log Ingestion (Transactional)</h3>
              <p class="card-subtitle">
                Posts newline-delimited logs to <code class="mono">POST /api/v1/logs/bulk-ingest</code> using a PostgreSQL transaction.
              </p>
            </div>
            <button type="button" class="btn btn-sm" (click)="loadSampleBulk()">
              Load Sample Hackathon Logs
            </button>
          </div>

          <form class="form-stack" (ngSubmit)="submitBulk()">
            <div class="field">
              <label for="bulkText">Log Lines (one per line) *</label>
              <textarea
                id="bulkText"
                name="bulkText"
                class="textarea mono"
                rows="11"
                placeholder="2026-12-12 00:30:00 INFO api-gateway Server started&#10;2026-12-12 00:31:00 ERROR payment-service Gateway timeout"
                [(ngModel)]="bulkText"
                required></textarea>
            </div>

            <div class="form-actions">
              <button type="submit" class="btn btn-primary" [disabled]="submitting()">
                {{ submitting() ? 'Ingesting Batch...' : 'Ingest Bulk Logs' }}
              </button>
              <button type="button" class="btn" (click)="bulkText = ''">Clear</button>
            </div>
          </form>
        </section>
      }
    </div>
  `,
  styles: [`
    .page-stack { display: flex; flex-direction: column; gap: 18px; }
    .page-header { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; flex-wrap: wrap; }
    .page-header h2 { margin: 0; font-size: 22px; font-weight: 700; }
    .page-header p { margin: 4px 0 0; font-size: 13px; color: var(--text-secondary); }
    .tabs { display: flex; gap: 8px; flex-wrap: wrap; }
    .tab-btn { padding: 9px 14px; border-radius: 8px; border: 1px solid var(--border-subtle); background: var(--bg-surface); color: var(--text-secondary); font-size: 13px; font-weight: 500; }
    .tab-btn.active { background: var(--bg-elevated); border-color: var(--accent-primary); color: var(--text-primary); }
    .form-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px; }
    .form-stack { display: flex; flex-direction: column; gap: 14px; }
    .field { display: flex; flex-direction: column; gap: 6px; }
    .field.full { grid-column: 1 / -1; }
    .field label { font-size: 12px; font-weight: 600; color: var(--text-secondary); }
    .form-actions { display: flex; gap: 10px; }
    @media (max-width: 760px) { .form-grid { grid-template-columns: 1fr; } }
  `]
})
export class IngestionComponent {
  private readonly api = inject(LogApiService);

  protected readonly activeTab = signal<IngestTab>('manual');
  protected readonly submitting = signal(false);
  protected readonly successMessage = signal<string | null>(null);
  protected readonly errorMessage = signal<string | null>(null);

  protected manualLevel: LogLevel = 'ERROR';
  protected manualSource = 'auth-service';
  protected manualService = '';
  protected manualMessage = '';

  protected rawLine = '';
  protected bulkText = '';

  switchTab(tab: IngestTab): void {
    this.activeTab.set(tab);
    this.successMessage.set(null);
    this.errorMessage.set(null);
  }

  submitManual(): void {
    this.successMessage.set(null);
    this.errorMessage.set(null);

    if (!this.manualSource.trim() || !this.manualMessage.trim()) {
      this.errorMessage.set('Source and message are required.');
      return;
    }

    this.submitting.set(true);
    this.api
      .createLog({
        level: this.manualLevel,
        source: this.manualSource.trim(),
        service: this.manualService.trim() || undefined,
        message: this.manualMessage.trim()
      })
      .subscribe({
        next: res => {
          this.submitting.set(false);
          this.successMessage.set(`Created log ${res.log?.id ?? ''} (${this.manualLevel}).`);
          this.manualMessage = '';
        },
        error: (err: Error) => {
          this.submitting.set(false);
          this.errorMessage.set(err.message);
        }
      });
  }

  fillRawExample(): void {
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const ts = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
    this.rawLine = `${ts} ERROR payment-service Payment gateway timeout after 5000ms`;
  }

  submitRaw(): void {
    this.successMessage.set(null);
    this.errorMessage.set(null);

    if (!this.rawLine.trim()) {
      this.errorMessage.set('Please enter a raw log line.');
      return;
    }

    this.submitting.set(true);
    this.api.ingestRawLog(this.rawLine.trim()).subscribe({
      next: created => {
        this.submitting.set(false);
        this.successMessage.set(`Parsed and stored log ${created.id} (${created.level} · ${created.service}).`);
        this.rawLine = '';
      },
      error: (err: Error) => {
        this.submitting.set(false);
        this.errorMessage.set(err.message);
      }
    });
  }

  loadSampleBulk(): void {
    this.bulkText = buildSampleBulkLogs();
    this.successMessage.set(null);
    this.errorMessage.set(null);
  }

  submitBulk(): void {
    this.successMessage.set(null);
    this.errorMessage.set(null);

    if (!this.bulkText.trim()) {
      this.errorMessage.set('Please provide at least one log line.');
      return;
    }

    this.submitting.set(true);
    this.api.ingestBulkLogs(this.bulkText).subscribe({
      next: res => {
        this.submitting.set(false);
        this.successMessage.set(`${res.message}: ${res.total_ingested} logs saved in a single transaction.`);
      },
      error: (err: Error) => {
        this.submitting.set(false);
        this.errorMessage.set(err.message);
      }
    });
  }
}
