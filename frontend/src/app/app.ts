import { Component, OnDestroy, OnInit, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { Subscription, interval } from 'rxjs';
import { LogApiService } from './services/log-api.service';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [DatePipe, RouterOutlet, RouterLink, RouterLinkActive],
  templateUrl: './app.html',
  styleUrl: './app.scss'
})
export class App implements OnInit, OnDestroy {
  private readonly api = inject(LogApiService);
  private healthSub?: Subscription;
  private streamSub?: Subscription;

  protected readonly mobileMenuOpen = signal(false);
  protected readonly backendOnline = signal<boolean | null>(null);
  protected readonly dbStatus = signal('checking');
  protected readonly lastChecked = signal(new Date());
  protected readonly liveEventsCount = signal(0);

  protected readonly navItems = [
    { path: '/overview', label: 'Overview', icon: '◈' },
    { path: '/logs', label: 'Log Explorer', icon: '≡' },
    { path: '/ingest', label: 'Ingestion', icon: '+' },
    { path: '/duplicates', label: 'Duplicates', icon: '⧉' },
    { path: '/analytics', label: 'Analytics', icon: '∿' }
  ];

  ngOnInit(): void {
    this.checkHealth();
    this.healthSub = interval(30_000).subscribe(() => this.checkHealth());
    this.streamSub = this.api.streamLogs().subscribe(() => {
      this.liveEventsCount.update(c => c + 1);
      this.lastChecked.set(new Date());
    });
  }

  ngOnDestroy(): void {
    this.healthSub?.unsubscribe();
    this.streamSub?.unsubscribe();
  }

  checkHealth(): void {
    this.api.getHealth().subscribe({
      next: res => {
        this.backendOnline.set(res.status === 'online');
        this.dbStatus.set(res.database || 'connected');
        this.lastChecked.set(new Date());
      },
      error: () => {
        this.backendOnline.set(false);
        this.dbStatus.set('unreachable');
        this.lastChecked.set(new Date());
      }
    });
  }

  toggleMobileMenu(): void {
    this.mobileMenuOpen.update(v => !v);
  }

  closeMobileMenu(): void {
    this.mobileMenuOpen.set(false);
  }
}
