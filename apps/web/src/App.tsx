import { Navigate, Route, Routes } from 'react-router-dom';
import { Layout, type NavItem } from './components/Layout';
import { useScope } from './hooks/useScope';
import { Depreciation } from './pages/Depreciation';
import { Headcount } from './pages/Headcount';
import { Pipeline } from './pages/Pipeline';
import { Settings } from './pages/Settings';
import { SyncIssues } from './pages/SyncIssues';
import { Periods } from './pages/Periods';

const NAV: NavItem[] = [
  { to: '/', label: 'Capex pipeline', icon: '◆' },
  { to: '/headcount', label: 'Headcount', icon: '☰' },
  { to: '/depreciation', label: 'Depreciation', icon: '↘' },
  { to: '/periods', label: 'Periods', icon: '⊟' },
  { to: '/device', label: 'Device & sync', icon: '⟳' },
];

export function App() {
  const { code } = useScope();
  return (
    <Layout title="Capexplan" scope={code} nav={NAV}>
      <Routes>
        <Route path="/" element={<Pipeline />} />
        <Route path="/headcount" element={<Headcount />} />
        <Route path="/depreciation" element={<Depreciation />} />
        <Route path="/periods" element={<Periods />} />
        <Route path="/device" element={<><SyncIssues /><Settings /></>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Layout>
  );
}
