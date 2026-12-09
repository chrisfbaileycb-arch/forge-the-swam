import { useEffect, useState } from 'react';
import { registerSW } from 'virtual:pwa-register';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export type SwStatus = 'unsupported' | 'registering' | 'ready' | 'offline-ready' | 'error';

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const [swStatus, setSwStatus] = useState<SwStatus>('registering');
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [updateSwFn, setUpdateSwFn] = useState<((reload?: boolean) => Promise<void>) | null>(null);

  useEffect(() => {
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsInstalled(isStandalone);

    const userAgent = window.navigator.userAgent.toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(userAgent));

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    if ('serviceWorker' in navigator) {
      try {
        const updateSW = registerSW({
          immediate: true,
          onRegisteredSW(_swUrl, reg) {
            if (reg) {
              setSwStatus('ready');
            }
          },
          onOfflineReady() {
            setSwStatus('offline-ready');
          },
          onNeedRefresh() {
            setUpdateAvailable(true);
          },
          onRegisterError() {
            setSwStatus('error');
          },
        });
        setUpdateSwFn(() => updateSW);
      } catch {
        setSwStatus('error');
      }
    } else {
      setSwStatus('unsupported');
    }

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const install = async (): Promise<boolean> => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setIsInstalled(true);
      setDeferredPrompt(null);
      return true;
    }
    return false;
  };

  const applyUpdate = async () => {
    if (updateSwFn) {
      await updateSwFn(true);
    }
  };

  return {
    isInstallable: Boolean(deferredPrompt),
    isInstalled,
    isIOS,
    swStatus,
    updateAvailable,
    install,
    applyUpdate,
  };
}
