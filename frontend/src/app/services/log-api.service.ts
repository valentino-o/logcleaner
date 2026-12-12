import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpErrorResponse, HttpHeaders, HttpParams } from '@angular/common/http';
import { Observable, catchError, throwError } from 'rxjs';
import {
  AnalyticsResponse,
  BulkIngestResponse,
  CreateLogPayload,
  DuplicatesResponse,
  HealthResponse,
  LogEntry,
  LogQueryParams,
  PaginatedLogsResponse
} from '../models/log.model';

@Injectable({
  providedIn: 'root'
})
export class LogApiService {
  private readonly http = inject(HttpClient);
  private readonly apiBase = '/api/v1';

  getHealth(): Observable<HealthResponse> {
    return this.http.get<HealthResponse>('/health').pipe(catchError(this.handleError));
  }

  getLogs(query: LogQueryParams = {}): Observable<PaginatedLogsResponse> {
    let params = new HttpParams();
    if (query.search?.trim()) params = params.set('search', query.search.trim());
    if (query.level?.trim()) params = params.set('level', query.level.trim());
    if (query.service?.trim()) params = params.set('service', query.service.trim());
    if (query.start?.trim()) params = params.set('start', query.start.trim());
    if (query.end?.trim()) params = params.set('end', query.end.trim());
    if (query.page) params = params.set('page', String(query.page));
    if (query.limit) params = params.set('limit', String(query.limit));

    return this.http
      .get<PaginatedLogsResponse>(`${this.apiBase}/logs`, { params })
      .pipe(catchError(this.handleError));
  }

  getLogById(id: string): Observable<LogEntry> {
    return this.http
      .get<LogEntry>(`${this.apiBase}/logs/${encodeURIComponent(id)}`)
      .pipe(catchError(this.handleError));
  }

  createLog(payload: CreateLogPayload): Observable<{ message: string; log: LogEntry }> {
    return this.http
      .post<{ message: string; log: LogEntry }>(`${this.apiBase}/logs`, payload)
      .pipe(catchError(this.handleError));
  }

  ingestRawLog(rawLine: string): Observable<LogEntry> {
    const headers = new HttpHeaders({ 'Content-Type': 'text/plain' });
    return this.http
      .post<LogEntry>(`${this.apiBase}/logs/ingest`, rawLine, { headers })
      .pipe(catchError(this.handleError));
  }

  ingestBulkLogs(rawLines: string): Observable<BulkIngestResponse> {
    const headers = new HttpHeaders({ 'Content-Type': 'text/plain' });
    return this.http
      .post<BulkIngestResponse>(`${this.apiBase}/logs/bulk-ingest`, rawLines, { headers })
      .pipe(catchError(this.handleError));
  }

  getLevelStats(): Observable<Record<string, number>> {
    return this.http
      .get<Record<string, number>>(`${this.apiBase}/logs/stats`)
      .pipe(catchError(this.handleError));
  }

  getDuplicates(limit = 50): Observable<DuplicatesResponse> {
    const params = new HttpParams().set('limit', String(limit));
    return this.http
      .get<DuplicatesResponse>(`${this.apiBase}/logs/duplicates`, { params })
      .pipe(catchError(this.handleError));
  }

  getServices(): Observable<{ services: string[] }> {
    return this.http
      .get<{ services: string[] }>(`${this.apiBase}/logs/services`)
      .pipe(catchError(this.handleError));
  }

  getAnalytics(options: { start?: string; end?: string; threshold?: number } = {}): Observable<AnalyticsResponse> {
    let params = new HttpParams();
    if (options.start?.trim()) params = params.set('start', options.start.trim());
    if (options.end?.trim()) params = params.set('end', options.end.trim());
    if (options.threshold && options.threshold > 0) {
      params = params.set('threshold', String(options.threshold));
    }
    return this.http
      .get<AnalyticsResponse>(`${this.apiBase}/logs/analytics`, { params })
      .pipe(catchError(this.handleError));
  }

  exportCsvUrl(query: LogQueryParams = {}): string {
    const params = new URLSearchParams();
    if (query.search?.trim()) params.set('search', query.search.trim());
    if (query.level?.trim()) params.set('level', query.level.trim());
    if (query.service?.trim()) params.set('service', query.service.trim());
    if (query.start?.trim()) params.set('start', query.start.trim());
    if (query.end?.trim()) params.set('end', query.end.trim());
    const qs = params.toString();
    return qs ? `${this.apiBase}/logs/export?${qs}` : `${this.apiBase}/logs/export`;
  }

  streamLogs(): Observable<LogEntry> {
    return new Observable<LogEntry>(observer => {
      if (typeof EventSource === 'undefined') {
        observer.complete();
        return;
      }

      const source = new EventSource(`${this.apiBase}/logs/stream`);
      const onLog = (event: MessageEvent<string>) => {
        try {
          observer.next(JSON.parse(event.data) as LogEntry);
        } catch {
          // Ignore malformed SSE frames
        }
      };

      source.addEventListener('log', onLog as EventListener);
      source.onerror = () => {
        // EventSource automatically retries; keep stream alive unless closed by teardown.
      };

      return () => {
        source.removeEventListener('log', onLog as EventListener);
        source.close();
      };
    });
  }

  private handleError(error: HttpErrorResponse): Observable<never> {
    let message = 'An unexpected error occurred while contacting the backend.';
    if (error.status === 0) {
      message = 'Cannot reach LogCleaner backend API. Verify the server is running on port 8081.';
    } else if (error.error && typeof error.error === 'object' && 'error' in error.error) {
      message = String((error.error as { error: string }).error);
    } else if (typeof error.error === 'string' && error.error.trim()) {
      message = error.error.trim();
    } else if (error.message) {
      message = error.message;
    }
    return throwError(() => new Error(message));
  }
}
