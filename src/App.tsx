import React, { useCallback, useEffect, useState } from 'react';
import { DemoSimulatorDrawer } from './components/DemoSimulatorDrawer';
import { useSmarkingLive } from './hooks/useSmarkingLive';
import { HomeLanding } from './portals/home/HomeLanding';
import { SplitDemoView } from './portals/PortalLauncher';
import { MobilePortal } from './portals/mobile/MobilePortal';
import { KioskPortal } from './portals/kiosk/KioskPortal';
import { StaffPortal } from './portals/staff/StaffPortal';
import { AdminPortal } from './portals/admin/AdminPortal';

function getCurrentLocation() {
  return {
    pathname: window.location.pathname || '/',
    search: window.location.search || '',
  };
}

export function App() {
  const [loc, setLoc] = useState(getCurrentLocation);
  const [liveVersion, setLiveVersion] = useState(0);

  const bumpVersion = useCallback(() => {
    setLiveVersion((v) => v + 1);
  }, []);

  const { overview, connected, refresh } = useSmarkingLive(bumpVersion);

  const handleActionDone = useCallback(() => {
    refresh();
    setLiveVersion((v) => v + 1);
  }, [refresh]);

  const navigate = useCallback((path: string) => {
    window.history.pushState({}, '', path);
    const nextLoc = getCurrentLocation();
    setLoc(nextLoc);
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, []);

  useEffect(() => {
    const onPop = () => setLoc(getCurrentLocation());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const pathname = loc.pathname.toLowerCase();
  const params = new URLSearchParams(loc.search);

  const isSplit = pathname.startsWith('/split');
  const isMobile = pathname.startsWith('/mobile') || pathname === '/login';
  const isKiosk = pathname.startsWith('/kiosk');
  const isStaff = pathname.startsWith('/staff');
  const isAdmin = pathname.startsWith('/admin');

  return (
    <>
      {/* Main Portal Router */}
      {isMobile ? (
        <MobilePortal
          overview={overview}
          liveVersion={liveVersion}
          onActionDone={handleActionDone}
          pathname={pathname === '/login' ? '/mobile/login' : loc.pathname}
          search={loc.search}
          onNavigate={navigate}
          demoMode={false}
        />
      ) : isKiosk ? (
        <KioskPortal overview={overview} onActionDone={handleActionDone} />
      ) : isStaff ? (
        <StaffPortal
          overview={overview}
          onActionDone={handleActionDone}
          pathname={loc.pathname}
          onNavigate={navigate}
          demoMode={false}
        />
      ) : isAdmin ? (
        <AdminPortal
          overview={overview}
          onActionDone={handleActionDone}
          pathname={loc.pathname}
          onNavigate={navigate}
          demoMode={false}
        />
      ) : isSplit ? (
        <SplitDemoView
          overview={overview}
          liveVersion={liveVersion}
          connected={connected}
          onActionDone={handleActionDone}
          onNavigate={navigate}
          initialLeft={params.get('left') === 'kiosk' ? 'kiosk' : 'mobile'}
          initialRight={params.get('right') === 'admin' ? 'admin' : 'staff'}
          demoMode={false}
        />
      ) : (
        <HomeLanding
          overview={overview}
          connected={connected}
          onNavigate={navigate}
        />
      )}

      {/* Global Collapsible IoT Simulator & Live 17-Table SQLite Inspector (nút tròn 44×44 góc dưới phải) */}
      <DemoSimulatorDrawer
        overview={overview}
        liveVersion={liveVersion}
        onActionDone={handleActionDone}
        liftAboveBottomNav={isMobile}
      />
    </>
  );
}

export default App;
