import { Component, OnDestroy, OnInit, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';
import { LogApiService } from '../../services/log-api.service';
import { LogEntry } from '../../models/log.model';
import { formatIstTimestamp } from '../../utils/format';

@Component({
  selector: 'app-log-explorer',
  standalone: true,
  imports: [RouterLink],
  template: `
    <div class="page-stack">
      <header class="page-header">
        <div>
          <h2>Log Explorer</h2>
          <p>Search, filter, inspect, and export persisted logs (Asia/Kolkata timestamps).</p>
        </div>
        <div class="header-controls">
          <a class="btn" [href]="exportUrl()" download="logcleaner-export.csv">Export CSV</a>
          <button class="btn" (click)="fetchLogs()" [disabled]="loading()">
            {{ loading() ? 'Loading...' : 'Refresh' }}
          </button>
          <a routerLink="/ingest" class="btn btn-primary">+ Ingest Log</a>
        </div>
      </header>

      <section class="card filter-card">
        <div class="filter-grid">
          <div class="field search-field">
            <label for="searchInput">Search</label>
            <input
              id="searchInput"
              class="input"
              type="text"
              placeholder="Search message, source, service, or ID..."
              [value]="search()"
              (input)="onSearchInput($event)"
              (keydown.enter)="applyFilters()" />
          </div>

          <div class="field">
            <label for="levelSelect">Level</label>
            <select id="levelSelect" class="select" [value]="level()" (change)="onLevelChange($event)">
              <option value="">All Levels</option>
              <option value="ERROR">ERROR</option>
              <option value="WARNING">WARNING</option>
              <option value="INFO">INFO</option>
              <option value="DEBUG">DEBUG</option>
            </select>
          </div>

          <div class="field">
            <label for="serviceSelect">Service</label>
            <select id="serviceSelect" class="select" [value]="service()" (change)="onServiceChange($event)">
              <option value="">All Services</option>
              @for (svc of services(); track svc) {
                <option [value]="svc">{{ svc }}</option>
              }
            </select>
          </div>

          <div class="field">
            <label for="startInput">Start Date (IST)</label>
            <input id="startInput" class="input" type="date" [value]="startDate()" (change)="onStartChange($event)" />
          </div>

          <div class="field">
            <label for="endInput">End Date (IST)</label>
            <input id="endInput" class="input" type="date" [value]="endDate()" (change)="onEndChange($event)" />
          </div>

          <div class="field actions-field">
            <label>&nbsp;</label>
            <div class="filter-btns">
              <button class="btn btn-primary" (click)="applyFilters()">Apply</button>
              <button class="btn" (click)="clearFilters()">Reset</button>
            </div>
          </div>
        </div>
      </section>

      @if (error()) {
        <div class="alert-banner danger">
          <span>{{ error() }}</span>
          <button class="btn btn-sm" (click)="fetchLogs()">Retry</button>
        </div>
      }

      <section class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">Logs</h3>
            <p class="card-subtitle">{{ total() }} matching records</p>
          </div>
          <div class="limit-wrap">
            <label for="limitSelect">Rows:</label>
            <select id="limitSelect" class="select select-sm" [value]="limit()" (change)="onLimitChange($event)">
              <option value="10">10</option>
              <option value="25">25</option>
              <option value="50">50</option>
            </select>
          </div>
        </div>

        @if (loading() && logs().length === 0) {
          <div class="state-box">Loading logs from PostgreSQL...</div>
        } @else if (logs().length === 0) {
          <div class="state-box">
            No logs match your current filters. Try clearing filters or ingesting new logs.
          </div>
        } @else {
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Log ID</th>
                  <th>Timestamp (IST)</th>
                  <th>Level</th>
                  <th>Source</th>
                  <th>Service</th>
                  <th>Message</th>
                </tr>
              </thead>
              <tbody>
                @for (log of logs(); track log.id) {
                  <tr class="clickable" (click)="openDetails(log.id)">
                    <td class="mono id-cell" [title]="log.id">{{ shortId(log.id) }}</td>
                    <td class="mono nowrap">{{ formatTime(log.timestamp) }}</td>
                    <td>
                      <span class="level-badge" [class]="log.level.toLowerCase()">
                        <span class="level-dot" [class]="log.level.toLowerCase()"></span>
                        {{ log.level }}
                      </span>
                    </td>
                    <td class="nowrap">{{ log.source }}</td>
                    <td class="nowrap">{{ log.service }}</td>
                    <td class="msg-cell">{{ log.message }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>

          <footer class="pagination-bar">
            <span class="page-info">
              Page {{ page() }} of {{ totalPages() || 1 }} ({{ total() }} total)
            </span>
            <div class="page-btns">
              <button class="btn btn-sm" (click)="prevPage()" [disabled]="!hasPrevious() || loading()">
                Previous
              </button>
              <button class="btn btn-sm" (click)="nextPage()" [disabled]="!hasNext() || loading()">
                Next
              </button>
            </div>
          </footer>
        }
      </section>
    </div>
  `,
  styles: [`
    .page-stack { display: flex; flex-direction: column; gap: 18px; }
    .page-header { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; flex-wrap: wrap; }
    .page-header h2 { margin: 0; font-size: 22px; font-weight: 700; }
    .page-header p { margin: 4px 0 0; font-size: 13px; color: var(--text-secondary); }
    .header-controls { display: flex; gap: 10px; flex-wrap: wrap; }
    .filter-card { padding: 16px 20px; }
    .filter-grid { display: grid; grid-template-columns: 2fr 1fr 1fr 1fr 1fr auto; gap: 12px; align-items: end; }
    .field { display: flex; flex-direction: column; gap: 6px; }
    .field label { font-size: 11px; font-weight: 600; color: var(--text-secondary); text-transform: uppercase; letter-spacing: 0.04em; }
    .filter-btns { display: flex; gap: 8px; }
    .limit-wrap { display: flex; align-items: center; gap: 8px; font-size: 12px; color: var(--text-secondary); }
    .select-sm { width: auto; padding: 6px 10px; font-size: 12px; }
    .id-cell { color: var(--accent-primary); font-size: 12px; white-space: nowrap; }
    .nowrap { white-space: nowrap; color: var(--text-secondary); }
    .msg-cell { min-width: 260px; max-width: 480px; overflow-wrap: anywhere; }
    .pagination-bar { display: flex; justify-content: space-between; align-items: center; margin-top: 16px; gap: 12px; flex-wrap: wrap; }
    .page-info { font-size: 12px; color: var(--text-secondary); }
    .page-btns { display: flex; gap: 8px; }
    @media (max-width: 1150px) { .filter-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
    @media (max-width: 680px) { .filter-grid { grid-template-columns: 1fr; } }
  `]
})
export class LogExplorerComponent implements OnInit, OnDestroy {
  private readonly api = inject(LogApiService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private streamSub?: Subscription;
  private searchDebounce?: ReturnType<typeof setTimeout>;

  protected readonly logs = signal<LogEntry[]>([]);
  protected readonly services = signal<string[]>([]);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly search = signal('');
  protected readonly level = signal('');
  protected readonly service = signal('');
  protected readonly startDate = signal('');
  protected readonly endDate = signal('');
  protected readonly page = signal(1);
  protected readonly limit = signal(10);
  protected readonly total = signal(0);
  protected readonly totalPages = signal(0);
  protected readonly hasNext = signal(false);
  protected readonly hasPrevious = signal(false);

  ngOnInit(): void {
    const q = this.route.snapshot.queryParamMap;
    if (q.get('search')) this.search.set(q.get('search') ?? '');
    if (q.get('level')) this.level.set(q.get('level') ?? '');
    if (q.get('service')) this.service.set(q.get('service') ?? '');
    if (q.get('start')) this.startDate.set(q.get('start') ?? '');
    if (q.get('end')) this.endDate.set(q.get('end') ?? '');

    this.loadServices();
    this.fetchLogs();

    this.streamSub = this.api.streamLogs().subscribe(() => {
      if (this.page() === 1) {
        this.fetchLogs(true);
        this.loadServices();
      }
    });
  }

  ngOnDestroy(): void {
    this.streamSub?.unsubscribe();
    if (this.searchDebounce) clearTimeout(this.searchDebounce);
  }

  loadServices(): void {
    this.api.getServices().subscribe({
      next: res => this.services.set(res.services ?? []),
      error: () => {}
    });
  }

  fetchLogs(silent = false): void {
    if (!silent) this.loading.set(true);
    this.error.set(null);

    this.api
      .getLogs({
        search: this.search(),
        level: this.level(),
        service: this.service(),
        start: this.startDate(),
        end: this.endDate(),
        page: this.page(),
        limit: this.limit()
      })
      .subscribe({
        next: res => {
          this.logs.set(res.logs ?? []);
          this.total.set(res.total);
          this.totalPages.set(res.total_pages);
          this.hasNext.set(res.has_next);
          this.hasPrevious.set(res.has_previous);
          this.loading.set(false);
        },
        error: (err: Error) => {
          this.error.set(err.message);
          this.loading.set(false);
        }
      });
  }

  onSearchInput(event: Event): void {
    const val = (event.target as HTMLInputElement).value;
    this.search.set(val);
    if (this.searchDebounce) clearTimeout(this.searchDebounce);
    this.searchDebounce = setTimeout(() => {
      this.page.set(1);
      this.fetchLogs();
    }, 300);
  }

  onLevelChange(event: Event): void {
    this.level.set((event.target as HTMLSelectElement).value);
    this.page.set(1);
    this.fetchLogs();
  }

  onServiceChange(event: Event): void {
    this.service.set((event.target as HTMLSelectElement).value);
    this.page.set(1);
    this.fetchLogs();
  }

  onStartChange(event: Event): void {
    this.startDate.set((event.target as HTMLInputElement).value);
  }

  onEndChange(event: Event): void {
    this.endDate.set((event.target as HTMLInputElement).value);
  }

  onLimitChange(event: Event): void {
    this.limit.set(Number((event.target as HTMLSelectElement).value) || 10);
    this.page.set(1);
    this.fetchLogs();
  }

  applyFilters(): void {
    this.page.set(1);
    this.fetchLogs();
  }

  clearFilters(): void {
    this.search.set('');
    this.level.set('');
    this.service.set('');
    this.startDate.set('');
    this.endDate.set('');
    this.page.set(1);
    this.fetchLogs();
  }

  prevPage(): void {
    if (this.hasPrevious()) {
      this.page.update(p => p - 1);
      this.fetchLogs();
    }
  }

  nextPage(): void {
    if (this.hasNext()) {
      this.page.update(p => p + 1);
      this.fetchLogs();
    }
  }

  exportUrl(): string {
    return this.api.exportCsvUrl({
      search: this.search(),
      level: this.level(),
      service: this.service(),
      start: this.startDate(),
      end: this.endDate()
    });
  }

  shortId(id: string): string {
    return id.length > 14 ? `${id.slice(0, 14)}…` : id;
  }

  formatTime(ts: string): string {
    return formatIstTimestamp(ts);
  }

  openDetails(id: string): void {
    void this.router.navigate(['/logs', id]);
  }
}
