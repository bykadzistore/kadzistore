/* KadziStore Telegram Mini App V26 authentication.
   Uses the same Supabase Auth user and KDS profile as kadzistore.com.
   Telegram identity is linked only through the existing one-time bot link flow. */
(() => {
  'use strict';

  const SUPABASE_URL = 'https://vpuaihznkswrpsqxgcvm.supabase.co';
  const SUPABASE_KEY = 'sb_publishable_MwVrOiMsgKJU5XBNaAsy_Q_xeE-kY9P';
  const TMA_AUTH_URL = `${SUPABASE_URL}/functions/v1/kds-tma-auth`;
  const NOTIFICATIONS_URL = `${SUPABASE_URL}/functions/v1/kds-notifications`;
  const LINK_STATUS_URL = `${SUPABASE_URL}/functions/v1/kds-telegram-link-status`;
  const STORE_API_URL = `${SUPABASE_URL}/functions/v1/kds-api-v9?api=1`;
  const KDS_WEB_URL = `${SUPABASE_URL}/functions/v1/kds-web`;
  const PRIVACY_VERSION = '2026-12-02-2';
  const TERMS_VERSION = '2026-12-02-1';
  const tg = window.Telegram?.WebApp || null;
  const $ = (id) => document.getElementById(id);

  let client = null;
  let mode = 'login';
  let pendingSession = null;
  let pendingProfile = null;
  let linkUrl = '';
  let linkPolling = false;
  let currentTelegramId = 0;
  let statusNode = $('kdsAuthStatus');

  window.__kdsTmaMode = true;
  window.__kdsWebMode = false;
  window.__kdsWebAuthenticated = false;
  window.__kdsWebLegalAccepted = false;
  window.__kdsTmaGuest = true;
  window.__kdsAuthSession = null;
  window.__kdsAuthProfile = null;
  window.__kdsTmaReady = null;
  window.__kdsAuthReady = null;

  function showStatus(message, error = false) {
    if (!statusNode) statusNode = $('kdsAuthStatus');
    if (!statusNode) return;
    statusNode.textContent = message || '';
    statusNode.style.color = error ? '#ff8798' : '#aab2c1';
  }

  function showGate(message = '') {
    const gate = $('gate');
    if (!gate) return;
    gate.hidden = false;
    gate.style.display = 'flex';
    document.body.classList.add('kds-auth-dialog-open');
    document.documentElement.classList.remove('kds-web-pending');
    if (message && $('kdsWebGateMessage')) $('kdsWebGateMessage').textContent = message;
    $('kdsBoot')?.remove();
  }

  function hideGate() {
    const gate = $('gate');
    if (gate) { gate.hidden = true; gate.style.display = 'none'; }
    document.body.classList.remove('kds-auth-dialog-open');
  }

  function updateHeader(isAuthenticated) {
    const actions = document.querySelector('.header-actions');
    const login = $('kdsWebLoginButton');
    const register = $('kdsWebRegisterButton');
    if (actions) actions.classList.toggle('kds-guest-actions', !isAuthenticated);
    for (const button of [login, register]) {
      if (button) {
        button.hidden = !!isAuthenticated;
        button.style.display = isAuthenticated ? 'none' : '';
      }
    }
  }

  function setGuest(guest) {
    window.__kdsTmaGuest = !!guest;
    window.__kdsTmaAuthenticated = !guest;
    updateHeader(!guest);
  }

  function setMode(nextMode) {
    mode = nextMode;
    const form = $('kdsAuthForm');
    const label = $('kdsAuthIdentifierLabel');
    const identifier = $('kdsAuthEmail');
    const confirm = $('kdsAuthPasswordConfirm');
    const username = $('kdsAuthUsernameWrap');
    const legal = $('kdsAuthLegalWrap');
    const submit = $('kdsAuthSubmit');
    const reset = $('kdsAuthReset');
    const switchButton = $('kdsAuthSwitch');
    const title = $('kdsAuthTitle');
    const google = $('kdsAuthGoogle');
    const usernameStep = $('kdsUsernameStep');
    const mfaStep = $('kdsMfaLoginStep');

    if (form) form.hidden = false;
    if (usernameStep) usernameStep.hidden = true;
    if (mfaStep) mfaStep.hidden = true;
    if (identifier) {
      identifier.disabled = false;
      identifier.type = nextMode === 'register' ? 'email' : 'text';
      identifier.autocomplete = nextMode === 'register' ? 'email' : 'username';
      identifier.placeholder = nextMode === 'register' ? 'name@example.com' : 'name@example.com или KadziPlayer';
      identifier.required = nextMode !== 'consent';
    }
    if (label) label.textContent = nextMode === 'register' ? 'Электронная почта' : 'Email или никнейм KADZI';
    if (confirm) { confirm.hidden = nextMode !== 'register'; confirm.required = nextMode === 'register'; confirm.value = ''; }
    if (username) username.hidden = nextMode !== 'register';
    if (legal) legal.hidden = !['register', 'consent'].includes(nextMode);
    if ($('kdsAuthLegal')) $('kdsAuthLegal').checked = false;
    if (google) { google.hidden = true; google.style.display = 'none'; }
    if (submit) {
      submit.disabled = false;
      submit.textContent = nextMode === 'register' ? 'Создать аккаунт' : nextMode === 'consent' ? 'Принять и продолжить' : 'Войти';
    }
    if (reset) reset.hidden = nextMode !== 'login';
    if (switchButton) {
      switchButton.hidden = !['login', 'register'].includes(nextMode);
      switchButton.textContent = nextMode === 'register' ? 'Уже есть аккаунт? Войти' : 'Нет аккаунта? Зарегистрироваться';
    }
    if (title) title.textContent = nextMode === 'register' ? 'Создание аккаунта' : nextMode === 'consent' ? 'Подтверждение документов' : 'Вход в аккаунт';
    if (nextMode === 'consent' && $('kdsWebGateMessage')) $('kdsWebGateMessage').textContent = 'Для продолжения подтверди, что ознакомился с Политикой конфиденциальности и Условиями использования.';
    if (nextMode === 'register' && $('kdsWebGateMessage')) $('kdsWebGateMessage').textContent = 'Создай аккаунт KadziStore прямо в Telegram Mini App.';
    if (nextMode === 'login' && $('kdsWebGateMessage')) $('kdsWebGateMessage').textContent = 'Войди в существующий аккаунт KadziStore. Подойдут email или никнейм KADZI и пароль.';
    showStatus('');
  }

  async function fetchProfile() {
    const { data, error } = await client.rpc('kds_auth_get_profile');
    if (error) throw new Error(error.message || 'Не удалось загрузить профиль KadziStore.');
    if (!data?.kds_id) throw new Error('Профиль KadziStore не найден. Обратись в поддержку @ByKadzi.');
    return data;
  }

  async function acceptLegal() {
    if (!$('kdsAuthLegal')?.checked) {
      throw new Error('Поставь отметку, что принимаешь Политику конфиденциальности и Пользовательское соглашение.');
    }
    const session = (await client.auth.getSession()).data?.session;
    if (!session?.access_token) throw new Error('Сессия входа истекла. Войди ещё раз.');
    const response = await fetch(`${KDS_WEB_URL}/auth/accept-legal-auth`, {
      method: 'POST',
      cache: 'no-store',
      headers: {
        'Content-Type': 'application/json',
        'apikey': SUPABASE_KEY,
        'Authorization': `Bearer ${session.access_token}`
      },
      body: JSON.stringify({ accepted: true, privacy_policy_version: PRIVACY_VERSION, user_agreement_version: TERMS_VERSION })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.success !== true) throw new Error(data.message || data.error || 'Не удалось сохранить согласие с документами.');
  }

  async function verifyMfaIfNeeded(session) {
    const { data: level, error: levelError } = await client.auth.mfa.getAuthenticatorAssuranceLevel();
    if (levelError) throw levelError;
    if (level?.nextLevel !== 'aal2' || level?.currentLevel === 'aal2') return session;
    const { data: factorsData, error: factorsError } = await client.auth.mfa.listFactors();
    if (factorsError) throw factorsError;
    const factor = (factorsData?.totp || []).find(item => item.status === 'verified');
    if (!factor) return session;
    pendingSession = session;
    $('kdsAuthForm').hidden = true;
    $('kdsAuthGoogle').hidden = true;
    $('kdsAuthSwitch').hidden = true;
    $('kdsAuthReset').hidden = true;
    $('kdsMfaLoginStep').hidden = false;
    $('kdsAuthTitle').textContent = 'Подтверждение входа';
    $('kdsWebGateMessage').textContent = 'Аккаунт защищён Authenticator. Введи шестизначный код.';
    showStatus('');
    $('kdsMfaLoginCode')?.focus();
    return null;
  }

  async function checkStoreProfileMatches(profile) {
    const response = await fetch(STORE_API_URL, {
      method: 'GET', cache: 'no-store',
      headers: { 'X-Telegram-Init-Data': tg?.initData || '' }
    });
    const data = await response.json().catch(() => ({}));
    // The V26 API intentionally pauses private data until the user accepts
    // the in-product device/privacy notice. Telegram identity and account link
    // are already validated before this response is returned.
    if (data?.privacy_update_required === true) return data;
    if (!response.ok || !data?.user || String(data.user.id) !== String(profile.kds_id)) {
      throw new Error('Telegram не связан с этим профилем KadziStore. Обратись в поддержку @ByKadzi.');
    }
    return data;
  }

  async function pollTelegramLink() {
    if (linkPolling) return;
    linkPolling = true;
    const started = Date.now();
    try {
      while (Date.now() - started < 10 * 60 * 1000) {
        await new Promise(resolve => setTimeout(resolve, 3000));
        if (document.visibilityState === 'hidden') continue;
        const response = await fetch(LINK_STATUS_URL, {
          method: 'POST', cache: 'no-store',
          headers: { 'Content-Type': 'application/json', 'apikey': SUPABASE_KEY, 'X-Telegram-Init-Data': tg?.initData || '' },
          body: '{}'
        });
        const status = await response.json().catch(() => ({}));
        if (response.ok && status.linked === true) {
          await checkStoreProfileMatches(pendingProfile);
          showStatus('Telegram подключён. Открываем твой аккаунт…');
          setGuest(false);
          window.__kdsAuthSession = (await client.auth.getSession()).data?.session || pendingSession;
          window.__kdsAuthProfile = pendingProfile;
          window.location.reload();
          return;
        }
        if (!response.ok && response.status !== 401) {
          showStatus('Проверка привязки временно недоступна. Вернись в приложение и повтори попытку.', true);
        }
      }
      showStatus('Ссылка привязки истекла. Повтори вход, чтобы создать новую ссылку.', true);
    } catch (error) {
      showStatus(error.message || 'Не удалось проверить привязку Telegram.', true);
    } finally {
      linkPolling = false;
    }
  }

  function showLinkButton(url) {
    linkUrl = url;
    let button = $('kdsTmaLinkButton');
    if (!button) {
      button = document.createElement('button');
      button.id = 'kdsTmaLinkButton';
      button.type = 'button';
      button.className = 'btn primary';
      button.style.cssText = 'width:100%;margin-top:12px';
      button.textContent = 'Открыть бота и привязать Telegram';
      statusNode?.insertAdjacentElement('afterend', button);
      button.addEventListener('click', () => {
        if (!linkUrl) return;
        try {
          if (tg?.openTelegramLink) tg.openTelegramLink(linkUrl);
          else window.open(linkUrl, '_blank', 'noopener,noreferrer');
          showStatus('В боте нажми «Запустить» / Start. Затем вернись сюда, привязка завершится автоматически.');
          pollTelegramLink();
        } catch (_) {
          showStatus('Не удалось открыть бота. Открой @kadzistore_bot вручную и отправь ссылку привязки из кнопки.', true);
        }
      });
    }
    button.hidden = false;
  }

  async function beginTelegramLink(session, profile) {
    if (profile.telegram_user_id && Number(profile.telegram_user_id) !== currentTelegramId) {
      await client.auth.signOut({ scope: 'local' });
      throw new Error('Этот аккаунт уже привязан к другому Telegram. Для смены привязки напиши @ByKadzi.');
    }
    if (Number(profile.telegram_user_id) === currentTelegramId && currentTelegramId > 0) {
      await checkStoreProfileMatches(profile);
      window.__kdsAuthSession = session;
      window.__kdsAuthProfile = profile;
      setGuest(false);
      showStatus('Вход выполнен. Загружаем KadziStore…');
      window.location.reload();
      return;
    }

    if (profile.legal_accepted !== true) {
      pendingSession = session;
      pendingProfile = profile;
      setMode('consent');
      showGate('Перед привязкой Telegram прими документы KadziStore.');
      showStatus('Отметь согласие и нажми «Принять и продолжить».');
      return;
    }

    const response = await fetch(NOTIFICATIONS_URL, {
      method: 'POST', cache: 'no-store',
      headers: {
        'Content-Type': 'application/json', 'apikey': SUPABASE_KEY,
        'Authorization': `Bearer ${session.access_token}`
      },
      body: JSON.stringify({ action: 'start_telegram_link' })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.url) throw new Error(data.message || data.error || 'Не удалось создать ссылку привязки Telegram.');
    pendingSession = session;
    pendingProfile = profile;
    setGuest(true);
    showGate('Остался последний шаг: привяжи этот Telegram к своему аккаунту KadziStore.');
    showStatus('Открой бота, нажми Start и вернись в Mini App. Аккаунт и баланс останутся общими с сайтом.');
    showLinkButton(data.url);
  }

  async function continueWithProfile(session, profile) {
    pendingSession = session;
    pendingProfile = profile;
    window.__kdsAuthSession = session;
    window.__kdsAuthProfile = profile;
    if (!profile.platform_username) {
      $('kdsAuthForm').hidden = true;
      $('kdsUsernameStep').hidden = false;
      $('kdsUsernameValue')?.focus();
      $('kdsAuthTitle').textContent = 'Заверши профиль';
      $('kdsWebGateMessage').textContent = 'Выбери никнейм Kadzi: 3-20 латинских букв или цифр.';
      return;
    }
    if (profile.legal_accepted !== true) {
      setMode('consent');
      showGate('Для продолжения прими документы KadziStore.');
      showStatus('Отметь чекбокс и нажми «Принять и продолжить».');
      return;
    }
    await beginTelegramLink(session, profile);
  }

  async function processAuthenticatedSession(session) {
    if (!session?.access_token) throw new Error('Не удалось получить сессию Supabase Auth.');
    const checkedSession = await verifyMfaIfNeeded(session);
    if (!checkedSession) return;
    pendingSession = checkedSession;
    const profile = await fetchProfile();
    pendingProfile = profile;
    await continueWithProfile(checkedSession, profile);
  }

  async function handleMfaVerify() {
    const code = String($('kdsMfaLoginCode')?.value || '').trim();
    if (!/^\d{6}$/.test(code) || !pendingSession) {
      showStatus('Введи шестизначный код Authenticator.', true);
      return;
    }
    const button = $('kdsMfaLoginVerify');
    button.disabled = true;
    try {
      const { data: factorsData, error: factorsError } = await client.auth.mfa.listFactors();
      if (factorsError) throw factorsError;
      const factor = (factorsData?.totp || []).find(item => item.status === 'verified');
      if (!factor) throw new Error('Подтверждённый Authenticator не найден.');
      const challenge = await client.auth.mfa.challenge({ factorId: factor.id });
      if (challenge.error) throw challenge.error;
      const verified = await client.auth.mfa.verify({ factorId: factor.id, challengeId: challenge.data.id, code });
      if (verified.error) throw verified.error;
      const session = verified.data?.session || (await client.auth.getSession()).data?.session || pendingSession;
      $('kdsMfaLoginStep').hidden = true;
      $('kdsAuthForm').hidden = false;
      await processAuthenticatedSession(session);
    } catch (error) {
      showStatus(error.message || 'Код Authenticator не принят.', true);
    } finally {
      button.disabled = false;
    }
  }

  async function handleLogin(identifier, password) {
    if (!currentTelegramId || !tg?.initData) throw new Error('Открой KadziStore через бота @kadzistore_bot, чтобы войти.');
    const response = await fetch(TMA_AUTH_URL, {
      method: 'POST', cache: 'no-store',
      headers: { 'Content-Type': 'application/json', 'apikey': SUPABASE_KEY, 'X-Telegram-Init-Data': tg.initData },
      body: JSON.stringify({ identifier, password })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const message = data.error === 'TELEGRAM_ALREADY_LINKED'
        ? (data.message || 'Этот аккаунт уже привязан к другому Telegram.')
        : data.error === 'RATE_LIMITED'
          ? 'Слишком часто. Подожди несколько секунд и попробуй снова.'
          : data.error === 'INVALID_CREDENTIALS'
            ? 'Не удалось войти. Проверь email или никнейм и пароль. Если аккаунт создан через Google, для входа по паролю он должен быть установлен в аккаунте.'
            : (data.message || 'Не удалось выполнить вход. Попробуй ещё раз.');
      throw new Error(message);
    }
    if (!data.access_token || !data.refresh_token) throw new Error('Сервер входа не вернул сессию. Попробуй позже.');
    const { data: sessionData, error } = await client.auth.setSession({
      access_token: data.access_token,
      refresh_token: data.refresh_token
    });
    if (error) throw error;
    await processAuthenticatedSession(sessionData.session);
  }

  async function handleRegister(email, password, confirmPassword, username) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Укажи корректный email.');
    if (!/^[A-Za-z0-9]{3,20}$/.test(username)) throw new Error('Никнейм: 3-20 символов, только латинские буквы и цифры.');
    if (password.length < 8) throw new Error('Пароль должен содержать минимум 8 символов.');
    if (password !== confirmPassword) throw new Error('Пароли не совпадают.');
    if (!$('kdsAuthLegal')?.checked) throw new Error('Прими Политику конфиденциальности и Пользовательское соглашение.');
    if (!tg?.initData) throw new Error('Регистрация доступна при открытии Mini App через @kadzistore_bot.');
    const { data, error } = await client.auth.signUp({
      email: email.toLowerCase(), password,
      options: {
        emailRedirectTo: 'https://kadzistore.com/',
        data: { platform_username: username }
      }
    });
    if (error) throw error;
    if (!data.session) {
      setMode('login');
      showGate('Подтверди адрес электронной почты по ссылке из письма, затем вернись в Telegram.');
      showStatus('Письмо для подтверждения отправлено. После подтверждения войди здесь по email или никнейму и паролю.');
      return;
    }
    const { error: nickError } = await client.rpc('kds_auth_set_platform_username', { p_username: username });
    if (nickError) throw new Error(nickError.message || 'Не удалось сохранить никнейм KADZI.');
    const { error: legalError } = await (async () => {
      const response = await fetch(`${KDS_WEB_URL}/auth/accept-legal-auth`, {
        method: 'POST', cache: 'no-store',
        headers: { 'Content-Type': 'application/json', 'apikey': SUPABASE_KEY, 'Authorization': `Bearer ${data.session.access_token}` },
        body: JSON.stringify({ accepted: true, privacy_policy_version: PRIVACY_VERSION, user_agreement_version: TERMS_VERSION })
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || result.success !== true) return { error: new Error(result.message || result.error || 'Не удалось сохранить согласие с документами.') };
      return { error: null };
    })();
    if (legalError) throw legalError;
    const profile = await fetchProfile();
    await beginTelegramLink(data.session, profile);
  }

  async function onFormSubmit(event) {
    event.preventDefault();
    const submit = $('kdsAuthSubmit');
    if (submit?.disabled) return;
    if (submit) submit.disabled = true;
    try {
      if (mode === 'consent') {
        if (!$('kdsAuthLegal')?.checked) throw new Error('Поставь отметку о принятии документов.');
        await acceptLegal();
        const profile = await fetchProfile();
        setMode('login');
        await beginTelegramLink(pendingSession, profile);
        return;
      }
      const identifier = String($('kdsAuthEmail')?.value || '').trim();
      const password = String($('kdsAuthPassword')?.value || '');
      if (mode === 'register') {
        await handleRegister(identifier, password, String($('kdsAuthPasswordConfirm')?.value || ''), String($('kdsAuthUsername')?.value || '').trim());
      } else {
        showStatus('Проверяем данные аккаунта…');
        await handleLogin(identifier, password);
      }
    } catch (error) {
      showStatus(error.message || 'Ошибка авторизации.', true);
    } finally {
      if (submit) submit.disabled = false;
    }
  }

  async function onUsernameSubmit(event) {
    event.preventDefault();
    const username = String($('kdsUsernameValue')?.value || '').trim();
    if (!/^[A-Za-z0-9]{3,20}$/.test(username)) { showStatus('Никнейм: 3-20 символов, только латинские буквы и цифры.', true); return; }
    try {
      const { error } = await client.rpc('kds_auth_set_platform_username', { p_username: username });
      if (error) throw error;
      $('kdsUsernameStep').hidden = true;
      $('kdsAuthForm').hidden = false;
      const profile = await fetchProfile();
      await continueWithProfile(pendingSession, profile);
    } catch (error) { showStatus(error.message || 'Не удалось сохранить никнейм.', true); }
  }

  async function resetPassword() {
    const email = String($('kdsAuthEmail')?.value || '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      showStatus('Для восстановления пароля укажи email, а не никнейм.', true);
      $('kdsAuthEmail')?.focus();
      return;
    }
    const button = $('kdsAuthReset');
    if (button) button.disabled = true;
    try {
      const { error } = await client.auth.resetPasswordForEmail(email.toLowerCase(), { redirectTo: 'https://kadzistore.com/' });
      if (error) throw error;
      showStatus('Письмо для восстановления пароля отправлено. Открой ссылку из письма, задай новый пароль и вернись в Telegram.');
    } catch (error) { showStatus(error.message || 'Не удалось отправить письмо.', true); }
    finally { if (button) button.disabled = false; }
  }

  async function checkTelegramSession() {
    if (!tg?.initData || !currentTelegramId) return false;
    try {
      const response = await fetch(STORE_API_URL, {
        method: 'GET', cache: 'no-store',
        headers: { 'X-Telegram-Init-Data': tg.initData }
      });
      const data = await response.json().catch(() => ({}));
      if ((response.ok && data?.user?.id) || data?.privacy_update_required === true) {
        setGuest(false);
        window.__kdsTmaExistingTelegramSession = true;
        return true;
      }
      return false;
    } catch (_) { return false; }
  }

  async function init() {
    try {
      if (tg) { tg.ready?.(); tg.expand?.(); }
      currentTelegramId = Number(tg?.initDataUnsafe?.user?.id || 0);
      if (!window.supabase?.createClient) throw new Error('Модуль Supabase не загрузился. Перезапусти Mini App.');
      client = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false }
      });
      window.kdsSupabase = client;

      $('kdsAuthForm')?.addEventListener('submit', onFormSubmit);
      $('kdsUsernameForm')?.addEventListener('submit', onUsernameSubmit);
      $('kdsMfaLoginVerify')?.addEventListener('click', handleMfaVerify);
      $('kdsAuthClose')?.addEventListener('click', hideGate);
      $('kdsAuthSwitch')?.addEventListener('click', () => {
        pendingSession = null; pendingProfile = null;
        setMode(mode === 'register' ? 'login' : 'register');
        showGate(mode === 'register' ? 'Создай аккаунт KadziStore прямо в Telegram.' : 'Войди в существующий аккаунт KadziStore.');
      });
      $('kdsWebLoginButton')?.addEventListener('click', () => { setMode('login'); showGate('Войди в существующий аккаунт KadziStore по email или никнейму и паролю.'); });
      $('kdsWebRegisterButton')?.addEventListener('click', () => { setMode('register'); showGate('Создай аккаунт KadziStore прямо в Telegram.'); });
      $('kdsAuthReset')?.addEventListener('click', resetPassword);
      document.addEventListener('keydown', event => { if (event.key === 'Escape' && !$('gate')?.hidden) hideGate(); });
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && linkUrl && !linkPolling) pollTelegramLink();
      });

      setMode('login');
      const { data: sessionData, error: sessionError } = await client.auth.getSession();
      if (sessionError) throw sessionError;
      if (sessionData?.session) {
        const session = sessionData.session;
        try {
          const profile = await fetchProfile();
          if (profile.telegram_user_id && Number(profile.telegram_user_id) !== currentTelegramId) {
            await client.auth.signOut({ scope: 'local' });
            setGuest(true);
            showGate('Этот Supabase аккаунт привязан к другому Telegram. Для смены привязки обратись в @ByKadzi.');
          } else {
            await continueWithProfile(session, profile);
          }
        } catch (error) {
          console.warn('KDS TMA saved session check:', error.message || error);
          setGuest(true);
        }
      } else {
        const linked = await checkTelegramSession();
        if (!linked) setGuest(true);
      }
      return true;
    } catch (error) {
      console.error('KDS TMA auth init failed:', error.message || error);
      setGuest(true);
      showGate('Не удалось проверить Telegram-сессию. Можно открыть вход по email или никнейму KADZI.');
      showStatus(error.message || 'Ошибка инициализации входа.', true);
      return false;
    } finally {
      document.documentElement.classList.remove('kds-web-pending');
      if ($('kdsBoot') && window.__kdsTmaGuest === true) {
        // The app's normal data bootstrap owns the boot screen after this auth gate is ready.
      }
    }
  }

  window.kdsStartTmaLogin = (message = 'Войди в свой аккаунт KadziStore.', nextMode = 'login') => {
    setMode(nextMode);
    showGate(message);
    $('kdsAuthEmail')?.focus();
  };

  window.__kdsTmaReady = init();
  window.__kdsAuthReady = window.__kdsTmaReady;
})();
