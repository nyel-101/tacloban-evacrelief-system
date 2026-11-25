import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, AlertCircle, Radio } from 'lucide-react';
import { apiRequest, clearAuth, createSyncWebSocket, getSavedUser, getToken } from './api/client';
import Sidebar from './components/Sidebar';
import Header from './components/Header';
import AccountSecurityModal from './components/AccountSecurityModal';
import SituationReportModal from './components/SituationReportModal';
import LoginPage from './pages/LoginPage';
import DashboardPage from './pages/DashboardPage';
import HazardMapPage from './pages/HazardMapPage';
import CentersPage from './pages/CentersPage';
import EvacueesPage from './pages/EvacueesPage';
import InventoryPage from './pages/InventoryPage';
import NeedsPage from './pages/NeedsPage';
import DistributionsPage from './pages/DistributionsPage';
import UsersPage from './pages/UsersPage';
import SecurityCenterPage from './pages/SecurityCenterPage';

const IDLE_TIMEOUT_SECONDS = 15 * 60;

export default function App() {
  const [user, setUser] = useState(() => (getToken() ? getSavedUser() : null));
  const [activePage, setActivePage] = useState('dashboard');
  const [wsConnected, setWsConnected] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [accountSecurityOpen, setAccountSecurityOpen] = useState(false);
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [idleSecondsLeft, setIdleSecondsLeft] = useState(IDLE_TIMEOUT_SECONDS);

  const [summary, setSummary] = useState(null);
  const [centers, setCenters] = useState([]);
  const [evacuees, setEvacuees] = useState([]);
  const [resources, setResources] = useState([]);
  const [stockInLogs, setStockInLogs] = useState([]);
  const [needs, setNeeds] = useState([]);
  const [distributionsData, setDistributionsData] = useState({ logs: [], integrity: null });
  const [users, setUsers] = useState([]);
  const [weather, setWeather] = useState(null);
  const [toast, setToast] = useState(null);

  const showToast = useCallback((message, type = 'info') => {
    setToast({ message, type, id: Date.now() });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(timer);
  }, [toast]);

  const handleLogout = useCallback(async (reason = null) => {
    try {
      if (getToken()) {
        await apiRequest('/api/auth/logout', { method: 'POST' });
      }
    } catch {
      // ignore if token already expired
    } finally {
      clearAuth();
      setUser(null);
      setActivePage('dashboard');
      setAccountSecurityOpen(false);
      setReportModalOpen(false);
      if (reason) {
        showToast(reason, 'error');
      }
    }
  }, [showToast]);

  useEffect(() => {
    if (!user) return;
    setIdleSecondsLeft(IDLE_TIMEOUT_SECONDS);

    const resetIdle = () => setIdleSecondsLeft(IDLE_TIMEOUT_SECONDS);
    const events = ['mousemove', 'keydown', 'click', 'scroll'];
    events.forEach((ev) => window.addEventListener(ev, resetIdle, { passive: true }));

    const interval = setInterval(() => {
      setIdleSecondsLeft((prev) => {
        if (prev <= 1) {
          handleLogout('Session closed after 15 minutes of inactivity.');
          return IDLE_TIMEOUT_SECONDS;
        }
        return prev - 1;
      });
    }, 1000);

    return () => {
      events.forEach((ev) => window.removeEventListener(ev, resetIdle));
      clearInterval(interval);
    };
  }, [user, handleLogout]);

  const fetchWeather = useCallback(async (force = false) => {
    if (!getToken()) return;
    try {
      const w = await apiRequest(`/api/integrations/weather${force ? '?refresh=true' : ''}`);
      setWeather(w);
    } catch {
      // handled silently
    }
  }, []);

  const fetchAllOperationalData = useCallback(async () => {
    if (!getToken() || !user) return;
    try {
      const requests = [
        apiRequest('/api/dashboard/summary'),
        apiRequest('/api/centers'),
        apiRequest('/api/evacuees'),
        apiRequest('/api/resources'),
        apiRequest('/api/resources/stock-in-logs'),
        apiRequest('/api/needs'),
        apiRequest('/api/distributions'),
      ];
      if (user.role === 'admin') {
        requests.push(apiRequest('/api/users'));
      }

      const results = await Promise.all(requests);
      setSummary(results[0]);
      setCenters(results[1]);
      setEvacuees(results[2]);
      setResources(results[3]);
      setStockInLogs(results[4]);
      setNeeds(results[5]);
      setDistributionsData(results[6]);
      if (user.role === 'admin' && results[7]) {
        setUsers(results[7]);
      }
    } catch (err) {
      showToast(err.message, 'error');
    }
  }, [user, showToast]);

  useEffect(() => {
    const onExpired = () => {
      setUser(null);
      setActivePage('dashboard');
    };
    window.addEventListener('auth-expired', onExpired);
    return () => window.removeEventListener('auth-expired', onExpired);
  }, []);

  useEffect(() => {
    if (!user) return;

    fetchAllOperationalData();
    fetchWeather(false);

    const cleanupWs = createSyncWebSocket(
      (msg) => {
        fetchAllOperationalData();
        if (msg.entity === 'weather' || msg.entity === 'centers') {
          fetchWeather(true);
        }
        showToast(msg.message, 'sync');
      },
      (connected) => setWsConnected(connected)
    );

    return cleanupWs;
  }, [user, fetchAllOperationalData, fetchWeather, showToast]);

  if (!user) {
    return <LoginPage onLoginSuccess={(u) => setUser(u)} />;
  }

  const pendingUsersCount = users.filter((u) => u.status === 'Pending').length;

  return (
    <div className="min-h-screen flex flex-col bg-[#F4F6F8]">
      <Header
        user={user}
        wsConnected={wsConnected}
        weather={weather}
        idleSecondsLeft={idleSecondsLeft}
        onToggleSidebar={() => setMobileMenuOpen((v) => !v)}
        onOpenAccountSecurity={() => setAccountSecurityOpen(true)}
        onLogout={() => handleLogout(null)}
        onRefreshAll={() => {
          fetchAllOperationalData();
          fetchWeather(true);
          showToast('Operational records and weather data refreshed.', 'success');
        }}
      />

      <div className="flex-1 flex min-w-0">
        <Sidebar
          activePage={activePage}
          onNavigate={setActivePage}
          user={user}
          pendingUsersCount={pendingUsersCount}
          onOpenAccountSecurity={() => setAccountSecurityOpen(true)}
          mobileOpen={mobileMenuOpen}
          onCloseMobile={() => setMobileMenuOpen(false)}
        />

        <main className="flex-1 p-5 sm:p-6 max-w-[1380px] w-full mx-auto min-w-0">
          {activePage === 'dashboard' && (
            <DashboardPage
              summary={summary}
              weather={weather}
              user={user}
              evacuees={evacuees}
              resources={resources}
              needs={needs}
              users={users}
              onNavigate={setActivePage}
              onOpenReport={() => setReportModalOpen(true)}
            />
          )}
          {activePage === 'map' && (
            <HazardMapPage
              centers={centers}
              weather={weather}
              user={user}
              onRefreshWeather={fetchWeather}
              onNotify={showToast}
            />
          )}
          {activePage === 'centers' && (
            <CentersPage centers={centers} user={user} onRefresh={fetchAllOperationalData} onNotify={showToast} />
          )}
          {activePage === 'evacuees' && (
            <EvacueesPage
              evacuees={evacuees}
              centers={centers}
              user={user}
              onRefresh={fetchAllOperationalData}
              onNotify={showToast}
            />
          )}
          {activePage === 'inventory' && (
            <InventoryPage
              resources={resources}
              stockInLogs={stockInLogs}
              user={user}
              onRefresh={fetchAllOperationalData}
              onNotify={showToast}
            />
          )}
          {activePage === 'needs' && (
            <NeedsPage
              needs={needs}
              centers={centers}
              resources={resources}
              user={user}
              onRefresh={fetchAllOperationalData}
              onNotify={showToast}
            />
          )}
          {activePage === 'distributions' && (
            <DistributionsPage
              distributionsData={distributionsData}
              centers={centers}
              resources={resources}
              needs={needs}
              user={user}
              onRefresh={fetchAllOperationalData}
              onNotify={showToast}
            />
          )}
          {activePage === 'users' && user.role === 'admin' && (
            <UsersPage users={users} currentUser={user} onRefresh={fetchAllOperationalData} onNotify={showToast} />
          )}
          {activePage === 'security' && user.role === 'admin' && (
            <SecurityCenterPage onNotify={showToast} />
          )}
        </main>
      </div>

      <SituationReportModal
        isOpen={reportModalOpen}
        onClose={() => setReportModalOpen(false)}
        summary={summary}
        centers={centers}
        resources={resources}
        needs={needs}
        distributions={distributionsData?.logs || []}
        weather={weather}
        user={user}
        onNotify={showToast}
      />

      <AccountSecurityModal
        isOpen={accountSecurityOpen}
        onClose={() => setAccountSecurityOpen(false)}
        user={user}
        onNotify={showToast}
        onRefresh={fetchAllOperationalData}
      />

      {toast && (
        <div className="no-print fixed bottom-5 right-5 z-50 max-w-md">
          <div
            className={`flex items-start gap-2.5 px-4 py-3 rounded-lg shadow-lg border text-xs font-medium ${
              toast.type === 'error'
                ? 'bg-rose-700 text-white border-rose-800'
                : toast.type === 'sync'
                ? 'bg-[#0F2942] text-white border-[#1A3B5C]'
                : 'bg-emerald-700 text-white border-emerald-800'
            }`}
          >
            {toast.type === 'error' ? (
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            ) : toast.type === 'sync' ? (
              <Radio className="w-4 h-4 shrink-0 mt-0.5 text-teal-300" />
            ) : (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            )}
            <span>{toast.message}</span>
          </div>
        </div>
      )}
    </div>
  );
}
