import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { Shell } from './components/Shell';
import './index.css';
import { Activity } from './pages/Activity';
import { Metrics } from './pages/Metrics';
import { Overview } from './pages/Overview';
import { Settings } from './pages/Settings';
import { TicketDetail } from './pages/TicketDetail';
import { Tickets } from './pages/Tickets';

const qc = new QueryClient({
  defaultOptions: { queries: { staleTime: 5_000, retry: 1, refetchOnWindowFocus: true } },
});

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <QueryClientProvider client={qc}>
      <BrowserRouter>
        <Routes>
          <Route element={<Shell />}>
            <Route index element={<Overview />} />
            <Route path="tickets" element={<Tickets />} />
            <Route path="tickets/:id" element={<TicketDetail />} />
            <Route path="activity" element={<Activity />} />
            <Route path="metrics" element={<Metrics />} />
            <Route path="settings" element={<Settings />} />
            <Route path="*" element={<p className="p-8 text-muted">Page not found.</p>} />
          </Route>
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
