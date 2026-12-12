import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { LogApiService } from './log-api.service';

describe('LogApiService', () => {
  let service: LogApiService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [LogApiService, provideHttpClient(), provideHttpClientTesting()]
    });
    service = TestBed.inject(LogApiService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('should query logs with combined filters and pagination', () => {
    service.getLogs({ search: 'timeout', level: 'ERROR', service: 'payment-service', page: 2, limit: 25 }).subscribe();

    const req = httpMock.expectOne(
      r =>
        r.url === '/api/v1/logs' &&
        r.params.get('search') === 'timeout' &&
        r.params.get('level') === 'ERROR' &&
        r.params.get('service') === 'payment-service' &&
        r.params.get('page') === '2' &&
        r.params.get('limit') === '25'
    );
    expect(req.request.method).toBe('GET');
    req.flush({ page: 2, limit: 25, count: 0, total: 0, total_pages: 0, has_next: false, has_previous: true, logs: [] });
  });

  it('should build export CSV URL with active filters', () => {
    const url = service.exportCsvUrl({ level: 'ERROR', start: '2026-12-11', end: '2026-12-12' });
    expect(url).toContain('/api/v1/logs/export?');
    expect(url).toContain('level=ERROR');
    expect(url).toContain('start=2026-12-11');
  });
});
