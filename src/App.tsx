import { useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { INITIAL_STORE_SETTINGS } from './data/initialCatalog';
import { auth, testConnection } from './lib/firebase';
import {
  subscribeApprovedReviews,
  subscribeMedicines,
  subscribeStoreSettings,
} from './services/storeService';
import { type Medicine, type Review, type StoreSettings } from './types/store';
import { ErrorBoundary } from './components/ErrorBoundary';
import { StorefrontView } from './components/StorefrontView';
import { AdminDashboard } from './components/AdminDashboard';
import { OfflineIndicator } from './components/PWAInstallButton';

function MainApp() {
  const [viewMode, setViewMode] = useState<'store' | 'admin'>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('view') === 'admin' ? 'admin' : 'store';
  });
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);

  const [settings, setSettings] = useState<StoreSettings>({ ...INITIAL_STORE_SETTINGS });
  const [medicines, setMedicines] = useState<Medicine[]>([]);
  const [medicinesLoading, setMedicinesLoading] = useState(true);
  const [approvedReviews, setApprovedReviews] = useState<Review[]>([]);

  useEffect(() => {
    testConnection();
    const unsubAuth = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);
    });

    const unsubSettings = subscribeStoreSettings(setSettings);
    const unsubMeds = subscribeMedicines((items) => {
      setMedicines(items);
      setMedicinesLoading(false);
    });
    const unsubReviews = subscribeApprovedReviews(setApprovedReviews);

    return () => {
      unsubAuth();
      unsubSettings();
      unsubMeds();
      unsubReviews();
    };
  }, []);

  useEffect(() => {
    if (settings.storeName) {
      document.title = `${settings.storeName} — Medicine Store`;
    }
  }, [settings.storeName]);

  const navigateView = (next: 'store' | 'admin') => {
    setViewMode(next);
    const url = new URL(window.location.href);
    if (next === 'admin') url.searchParams.set('view', 'admin');
    else url.searchParams.delete('view');
    window.history.replaceState({}, '', url.toString());
  };

  return (
    <>
      {viewMode === 'admin' ? (
        <AdminDashboard
          user={user}
          authReady={authReady}
          settings={settings}
          medicines={medicines}
          onBackToStore={() => navigateView('store')}
        />
      ) : (
        <StorefrontView
          settings={settings}
          medicines={medicines}
          medicinesLoading={medicinesLoading}
          approvedReviews={approvedReviews}
          onOpenAdmin={() => navigateView('admin')}
        />
      )}
      <OfflineIndicator />
    </>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <MainApp />
    </ErrorBoundary>
  );
}
