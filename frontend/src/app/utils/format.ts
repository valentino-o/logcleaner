import { TimeBucket } from '../models/log.model';

export function formatIstTimestamp(iso: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  }).format(d);
}

export function formatIstDateForInput(date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(date);
  return parts;
}

export function buildTimeSeriesPath(
  buckets: TimeBucket[],
  width: number,
  height: number,
  accessor: (b: TimeBucket) => number,
  maxOverride?: number
): { linePath: string; areaPath: string; maxVal: number; points: { x: number; y: number; value: number; label: string }[] } {
  if (buckets.length === 0) {
    return { linePath: '', areaPath: '', maxVal: 0, points: [] };
  }

  const maxVal = maxOverride ?? Math.max(...buckets.map(accessor), 1);
  const padX = 10;
  const padY = 12;
  const usableW = Math.max(width - padX * 2, 1);
  const usableH = Math.max(height - padY * 2, 1);

  const points = buckets.map((bucket, idx) => {
    const val = accessor(bucket);
    const x = buckets.length === 1 ? width / 2 : padX + (idx / (buckets.length - 1)) * usableW;
    const y = padY + usableH - (val / maxVal) * usableH;
    return { x: Number(x.toFixed(2)), y: Number(y.toFixed(2)), value: val, label: bucket.bucket };
  });

  if (points.length === 1) {
    const p = points[0];
    const linePath = `M${padX} ${p.y} L${width - padX} ${p.y}`;
    const areaPath = `${linePath} L${width - padX} ${height} L${padX} ${height} Z`;
    return { linePath, areaPath, maxVal, points };
  }

  const linePath = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x} ${p.y}`).join(' ');
  const first = points[0];
  const last = points[points.length - 1];
  const areaPath = `${linePath} L${last.x} ${height} L${first.x} ${height} Z`;

  return { linePath, areaPath, maxVal, points };
}

export function buildSampleBulkLogs(): string {
  const now = new Date();
  const formatLine = (minutesAgo: number, level: string, source: string, message: string): string => {
    const d = new Date(now.getTime() - minutesAgo * 60_000);
    const istParts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    }).formatToParts(d);

    const get = (type: string) => istParts.find(p => p.type === type)?.value ?? '00';
    const ts = `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}:${get('second')}`;
    return `${ts} ${level} ${source} ${message}`;
  };

  return [
    formatLine(55, 'INFO', 'api-gateway', 'Server listening on port 8080'),
    formatLine(50, 'DEBUG', 'auth-service', 'JWT key cache warmed up in 14ms'),
    formatLine(45, 'INFO', 'auth-service', 'User login successful userID=1042'),
    formatLine(40, 'WARNING', 'inventory-service', 'Low stock threshold reached sku=SKU-8891'),
    formatLine(35, 'ERROR', 'payment-service', 'Payment gateway timeout after 5000ms orderID=98211'),
    formatLine(32, 'ERROR', 'payment-service', 'Payment gateway timeout after 5000ms orderID=98211'),
    formatLine(28, 'INFO', 'checkout-service', 'Order confirmation queued orderID=98212'),
    formatLine(22, 'ERROR', 'auth-service', 'Invalid JWT signature from IP 203.0.113.42'),
    formatLine(18, 'ERROR', 'auth-service', 'Invalid JWT signature from IP 203.0.113.42'),
    formatLine(15, 'ERROR', 'auth-service', 'Invalid JWT signature from IP 203.0.113.42'),
    formatLine(10, 'WARNING', 'checkout-service', 'Retry attempt 2 for fulfillment webhook'),
    formatLine(6, 'DEBUG', 'api-gateway', 'Upstream health probe succeeded in 8ms'),
    formatLine(3, 'INFO', 'payment-service', 'Webhook signature verified orderID=98215'),
    formatLine(1, 'ERROR', 'order-service', 'Database connection pool exhausted waiting for replica')
  ].join('\n');
}
