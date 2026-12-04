/* KadziStore Telegram Mini App V26 authentication bridge.
   Sign-in and registration are performed on kadzistore.com.
   Already-linked Telegram accounts continue to authenticate through Telegram initData. */
(() => {
  'use strict';

  const STORE_API_URL = 'https://vpuaihznkswrpsqxgcvm.supabase.co/functions/v1/kds-api-v9?api=1';
  const SITE_URL = 'https://kadzistore.com/';
  const tg = window.Telegram?.WebApp || null;
  const $ = (id) => document.getElementById(id);

  window.__kdsTmaMode = true;
  window.__kdsWebMode = false;
  window.__kdsWebAuthenticated = false;
  window.__kdsWebLegalAccepted = false;
  window.__kdsTmaGuest = true;
  window.__kdsAuthSession = null;
  window.__kdsAuthProfile = null;
  window.__kdsTmaExistingTelegramSession = false;
  window.__kdsTmaBootstrapData = null;
  window.__kdsTmaAuthStatus = 'checking';
  document.documentElement.classList.add('kds-tma');

  function setGuest(guest) {
    window.__kdsTmaGuest = !!guest;
    window.__kdsTmaAuthenticated = !guest;
    const actions = document.querySelector('.header-actions');
    if (actions) actions.classList.toggle('kds-guest-actions', !!guest);
    for (const id of ['kdsWebLoginButton', 'kdsWebRegisterButton']) {
      const button = $(id);
      if (!button) continue;
      button.hidden = !guest;
      button.style.display = guest ? '' : 'none';
    }
  }

  window.kdsMarkTmaAuthenticated = () => {
    setGuest(false);
    window.__kdsTmaExistingTelegramSession = true;
    window.__kdsTmaAuthStatus = 'authenticated';
    try { window.dispatchEvent(new CustomEvent('kds:tma-authenticated')); } catch (_) {}
  };

  function redirectToWebsite(mode = 'login') {
    const target = new URL(SITE_URL);
    target.searchParams.set('kdsAuth', mode === 'register' ? 'register' : 'login');
    target.searchParams.set('from', 'telegram');
    window.location.assign(target.toString());
  }

  window.kdsStartTmaLogin = (_message = '', nextMode = 'login') => {
    redirectToWebsite(nextMode);
    return false;
  };
  window.kdsStartTmaRegister = () => {
    redirectToWebsite('register');
    return false;
  };

  async function init() {
    try {
      if (tg) { tg.ready?.(); tg.expand?.(); }
      setGuest(true);
      const initData = String(tg?.initData || '');
      const telegramId = Number(tg?.initDataUnsafe?.user?.id || 0);
      if (!initData || !telegramId) return false;

      // A previously linked Telegram identity can continue directly without a second login.
      const response = await fetch(STORE_API_URL, {
        method: 'GET',
        cache: 'no-store',
        headers: { 'X-Telegram-Init-Data': initData }
      });
      const data = await response.json().catch(() => ({}));
      if (response.ok && data?.user?.id) {
        // Keep the verified bootstrap payload for the store's first refresh.
        window.__kdsTmaBootstrapData = data;
        window.kdsMarkTmaAuthenticated();
        return true;
      }
      if (data?.privacy_update_required === true) {
        // A legal notice is a gate, not proof of an authenticated profile.
        window.kdsDevicePrivacyPending = true;
        window.__kdsTmaAuthStatus = 'legal_pending';
        setGuest(true);
        return false;
      }
      window.__kdsTmaAuthStatus = 'guest';
      return false;
    } catch (error) {
      console.warn('KDS TMA Telegram identity check:', error?.message || error);
      setGuest(true);
      window.__kdsTmaAuthStatus = 'error';
      return false;
    }
  }

  $('kdsWebLoginButton')?.addEventListener('click', () => redirectToWebsite('login'));
  $('kdsWebRegisterButton')?.addEventListener('click', () => redirectToWebsite('register'));
  $('kdsAuthSwitch')?.addEventListener('click', () => {
    const isRegister = /уже есть аккаунт/i.test($('kdsAuthSwitch')?.textContent || '');
    redirectToWebsite(isRegister ? 'login' : 'register');
  });
  $('kdsAuthForm')?.addEventListener('submit', event => {
    event.preventDefault();
    redirectToWebsite('login');
  });

  window.__kdsTmaReady = init();
  window.__kdsAuthReady = window.__kdsTmaReady;
})();
