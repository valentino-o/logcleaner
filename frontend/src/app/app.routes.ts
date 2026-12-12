import { Routes } from '@angular/router';
import { OverviewComponent } from './pages/overview/overview.component';
import { LogExplorerComponent } from './pages/log-explorer/log-explorer.component';
import { LogDetailComponent } from './pages/log-detail/log-detail.component';
import { IngestionComponent } from './pages/ingestion/ingestion.component';
import { DuplicatesComponent } from './pages/duplicates/duplicates.component';
import { AnalyticsComponent } from './pages/analytics/analytics.component';

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'overview' },
  { path: 'overview', component: OverviewComponent },
  { path: 'logs', component: LogExplorerComponent },
  { path: 'logs/:id', component: LogDetailComponent },
  { path: 'ingest', component: IngestionComponent },
  { path: 'duplicates', component: DuplicatesComponent },
  { path: 'analytics', component: AnalyticsComponent },
  { path: '**', redirectTo: 'overview' }
];
