export type LogLevel = 'INFO' | 'WARNING' | 'ERROR' | 'DEBUG';

export interface LogEntry {
  id: string;
  timestamp: string;
  level: LogLevel;
  source: string;
  message: string;
  service: string;
}

export interface CreateLogPayload {
  level: LogLevel;
  source: string;
  service?: string;
  message: string;
  timestamp?: string;
}

export interface LogQueryParams {
  search?: string;
  level?: string;
  service?: string;
  start?: string;
  end?: string;
  page?: number;
  limit?: number;
}

export interface PaginatedLogsResponse {
  page: number;
  limit: number;
  count: number;
  total: number;
  total_pages: number;
  has_next: boolean;
  has_previous: boolean;
  logs: LogEntry[];
}

export interface DuplicateGroup {
  message: string;
  level: LogLevel;
  count: number;
  duplicate_count: number;
  services: string[];
  first_seen: string;
  last_seen: string;
  sample_id: string;
}

export interface DuplicatesResponse {
  duplicate_count: number;
  total_logs: number;
  unique_messages: number;
  deduplication_rate: number;
  groups: DuplicateGroup[];
}

export interface TimeBucket {
  bucket: string;
  timestamp: string;
  total: number;
  info: number;
  warning: number;
  error: number;
  debug: number;
}

export interface ServiceStat {
  service: string;
  total: number;
  info: number;
  warning: number;
  error: number;
  debug: number;
}

export interface ErrorTrend {
  recent_total: number;
  recent_errors: number;
  previous_errors: number;
  recent_error_rate: number;
  change_percent: number;
  direction: 'increasing' | 'decreasing' | 'stable';
  threshold_percent: number;
  alert_triggered: boolean;
}

export interface AnalyticsResponse {
  total_logs: number;
  duplicate_count: number;
  level_counts: Record<string, number>;
  services: ServiceStat[];
  time_series: TimeBucket[];
  error_trend: ErrorTrend;
}

export interface HealthResponse {
  status: string;
  database: string;
  service: string;
}

export interface BulkIngestResponse {
  message: string;
  total_ingested: number;
  logs: LogEntry[];
}
