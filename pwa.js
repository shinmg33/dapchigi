(() => {
  'use strict';
  const manifest = window.DAPCHIGI_OFFLINE;
  const $ = id => document.getElementById(id);
  const base = new URL('./', location.href);
  const ASSETS = 'dapchigi-assets-v1';
  const supported = location.protocol !== 'file:' && window.isSecureContext && 'serviceWorker' in navigator && 'caches' in window;
  const keyFor = path => {
    const url = new URL(path, base);
    url.searchParams.set('asset', manifest.assets[path]);
    return url.href;
  };
  const sizeText = bytes => `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  let installPrompt = null;
  let registration = null;
  let abort = null;
  let busy = false;
  let applyingUpdate = false;
  let statusGeneration = 0;
  let ready = Promise.resolve(null);
  let checkingUpdate = false;
  let latestVersion = null;
  let waitingRelease = null;
  let activeRelease = null;
  let lastUpdateCheck = 0;
  let updateMessage = '';
  const currentVersion = manifest.appVersion ? `v${manifest.appVersion}` : '현재 버전';
  const validRelease = value => value && /^[a-f0-9]{16}$/.test(value.version) && /^\d+\.\d+\.\d+$/.test(value.appVersion);
  function compareRelease(value) {
    if (!validRelease(value)) return -1;
    const a = value.appVersion.split('.').map(Number), b = manifest.appVersion.split('.').map(Number);
    for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return Math.sign(a[i] - b[i]);
    return 0;
  }
  function newer(value) {
    const order = compareRelease(value);
    return order > 0 || (order === 0 && value.version !== manifest.version && value.version === latestVersion?.version);
  }
  // A waiting worker can be a reinstallation of this release or an older CDN copy.
  // Same-version content updates need agreement between the server and the worker.
  const updates = () => [latestVersion, waitingRelease?.release, activeRelease?.release]
    .filter((v,i) => i === 0 ? compareRelease(v) > 0 : newer(v));
  const isOutdated = () => updates().length > 0;
  const fingerprint = value => /^[a-f0-9]{16}$/.test(value);
  const questionsOnly = v => fingerprint(v?.appHash) && v.appHash === manifest.appHash
    && fingerprint(v.questionHash) && fingerprint(manifest.questionHash) && v.questionHash !== manifest.questionHash;
  const appliedKey = 'sch.pendingQuestionRelease';
  let noticeTimer;
  function showQuestionNotice() {
    const notice = $('questionNotice');
    if (isOutdated()) return;
    notice.hidden = false;
    notice.textContent = '일부 문항 업데이트됨';
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => { notice.hidden = true; }, 5500);
  }
  window.addEventListener('sch:corrections-applied', showQuestionNotice);
  try {
    if (sessionStorage.getItem(appliedKey) === manifest.version) showQuestionNotice();
    sessionStorage.removeItem(appliedKey);
  } catch {}
  function rememberApplied(value) {
    try {
      if (questionsOnly(value)) sessionStorage.setItem(appliedKey, value.version);
      else sessionStorage.removeItem(appliedKey);
    } catch {}
  }
  function workerRelease(worker) {
    if (!worker) return Promise.resolve(null);
    return new Promise(resolve => {
      const channel = new MessageChannel();
      const finish = release => { clearTimeout(timer); channel.port1.close(); resolve(validRelease(release) ? {worker, release} : null); };
      const timer = setTimeout(() => finish(null), 1800);
      channel.port1.onmessage = event => finish(event.data);
      try { worker.postMessage({type: 'GET_RELEASE'}, [channel.port2]); } catch { finish(null); }
    });
  }
  async function refreshWorkers() {
    const reg = registration;
    if (!reg) return;
    const [waiting, active] = await Promise.all([workerRelease(reg.waiting), workerRelease(reg.active)]);
    waitingRelease = waiting?.worker === reg.waiting ? waiting : null;
    activeRelease = active?.worker === reg.active ? active : null;
    updateControls();
  }
  function updateControls() {
    const candidates = updates();
    const outdated = candidates.length > 0;
    const content = outdated && candidates.every(questionsOnly);
    const available = candidates.find(v => !questionsOnly(v)) || candidates[0];
    if (outdated) $('questionNotice').hidden = true;
    $('updateBadge').hidden = !outdated;
    $('updateBadge').dataset.kind = $('updateStatus').dataset.kind = content ? 'questions' : 'app';
    $('updateBadge').textContent = content ? '문항 업데이트 있음' : '새 버전 있음';
    $('updateBadge').title = content ? '일부 문항이 변경됐습니다. 눌러서 문항 업데이트를 적용하세요.' : '최신 버전이 아닙니다. 눌러서 업데이트하세요.';
    $('topbar').classList.toggle('has-update', outdated);
    $('updateStatus').classList.toggle('outdated', outdated);
    $('applyUpdate').disabled = checkingUpdate || applyingUpdate;
    $('updateBadge').disabled = checkingUpdate || applyingUpdate;
    $('applyUpdate').textContent = applyingUpdate ? '업데이트 적용 중…' : checkingUpdate ? '업데이트 확인 중…' : content ? '문항 업데이트 적용' : outdated ? '업데이트 적용' : '업데이트 확인';
    const versionLabel = available && available.appVersion !== manifest.appVersion ? ` · v${available.appVersion} 사용 가능` : '';
    const pending = content ? '일부 문항이 변경됐습니다. 적용하면 풀이 기록을 유지하고 새로고침합니다.' : '최신 버전이 아닙니다' + versionLabel;
    $('updateStatus').textContent = [currentVersion, outdated ? pending : '', updateMessage || (!outdated ? '업데이트를 확인할 수 있습니다.' : '')].filter(Boolean).join(' · ');
  }
  function watchInstalling(reg) {
    const worker = reg.installing;
    worker?.addEventListener('statechange', () => {
      if (worker.state === 'installed' || worker.state === 'activated' || worker.state === 'redundant') refreshWorkers();
      updateControls();
    });
  }
  async function waitForInstall(reg) {
    if (!reg.installing) return;
    const worker = reg.installing;
    await new Promise((resolve, reject) => {
      const finish = error => { clearTimeout(timer); worker.removeEventListener('statechange', changed); error ? reject(error) : resolve(); };
      const changed = () => {
        if (worker.state === 'installed' || worker.state === 'activated') finish();
        else if (worker.state === 'redundant') finish(new Error('업데이트 준비에 실패했습니다. 다시 시도해 주세요.'));
      };
      const timer = setTimeout(() => finish(new Error('업데이트를 준비하는 중입니다. 잠시 후 다시 눌러주세요.')), 45000);
      worker.addEventListener('statechange', changed);
      changed();
    });
  }
  async function bounded(promise, ms = 25000) {
    let timer;
    try {
      return await Promise.race([promise, new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('앱 준비가 지연되고 있습니다. 잠시 후 다시 눌러주세요.')), ms);
      })]);
    } finally { clearTimeout(timer); }
  }
  function applyWaitingUpdate() {
    if (activeRelease?.worker === registration?.active && newer(activeRelease?.release)) {
      applyingUpdate = true;
      rememberApplied(activeRelease.release);
      location.reload();
      return true;
    }
    if (!registration?.waiting || waitingRelease?.worker !== registration.waiting || !newer(waitingRelease.release)) return false;
    applyingUpdate = true;
    rememberApplied(waitingRelease.release);
    updateMessage = questionsOnly(waitingRelease.release) ? '변경된 문항을 적용하고 있습니다.' : '풀이 기록을 유지하며 새 버전으로 전환합니다.';
    updateControls();
    registration.waiting.postMessage({type: 'SKIP_WAITING'});
    setTimeout(() => {
      applyingUpdate = false;
      updateMessage = '전환이 지연되고 있습니다. 다시 눌러주세요.';
      updateControls();
    }, 20000);
    return true;
  }
  async function checkForUpdates(apply = false) {
    if (checkingUpdate || applyingUpdate) return;
    if (apply && applyWaitingUpdate()) return;
    if (!supported) {
      updateMessage = '설치한 앱 또는 온라인 실행 주소에서 업데이트할 수 있습니다.';
      updateControls();
      return;
    }
    if (!navigator.onLine) {
      updateMessage = '인터넷 연결 후 최신 버전을 확인할 수 있습니다.';
      updateControls();
      return;
    }
    checkingUpdate = true;
    lastUpdateCheck = Date.now();
    updateMessage = '';
    updateControls();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      const url = new URL('version.json', base);
      url.searchParams.set('check', Date.now());
      const response = await fetch(url, {cache: 'no-store', signal: controller.signal});
      if (!response.ok) throw new Error('업데이트 확인에 실패했습니다. 다시 눌러주세요.');
      const latest = await response.json();
      if (!validRelease(latest)) throw new Error('버전 정보를 확인하지 못했습니다. 다시 눌러주세요.');
      latestVersion = latest;
      clearTimeout(timeout);
      const reg = await bounded(ready);
      if (!reg) throw new Error('앱 준비에 실패했습니다. 앱을 다시 열어주세요.');
      await bounded(reg.update());
      await waitForInstall(reg);
      await refreshWorkers();
      if (apply) {
        if (applyWaitingUpdate()) return;
      }
      updateMessage = isOutdated() ? ''
        : compareRelease(latestVersion) < 0 ? '서버의 버전 정보를 다시 확인해 주세요. 현재 앱을 계속 사용할 수 있습니다.'
        : latestVersion.version !== manifest.version ? '배포 상태를 확인 중입니다. 잠시 후 다시 확인해 주세요.' : '최신 버전입니다.';
    } catch (error) {
      updateMessage = error.name === 'AbortError' ? '확인 시간이 초과됐습니다. 인터넷 연결 후 다시 눌러주세요.' : error.message || '업데이트를 확인하지 못했습니다.';
    } finally {
      clearTimeout(timeout);
      checkingUpdate = false;
      updateControls();
    }
  }
  updateControls();

  function connection() {
    $('connectionStatus').textContent = navigator.onLine ? '온라인' : '오프라인 · 내려받은 과목 이용 가능';
  }
  window.addEventListener('online', connection);
  window.addEventListener('offline', connection);
  connection();

  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    installPrompt = event;
  });
  window.addEventListener('appinstalled', () => { installPrompt = null; $('installApp').textContent = '설치 완료'; });
  $('installApp').addEventListener('click', async () => {
    if (installPrompt) {
      const prompt = installPrompt;
      installPrompt = null;
      await prompt.prompt();
      await prompt.userChoice;
    } else {
      $('localInstallHint').hidden = location.protocol !== 'file:';
      $('installDialog').showModal();
    }
  });

  if (supported) {
    ready = navigator.serviceWorker.register(new URL('sw.js', base), {scope: base.pathname, updateViaCache: 'none'})
      .then(async reg => {
        registration = reg;
        updateControls();
        refreshWorkers();
        watchInstalling(reg);
        reg.addEventListener('updatefound', () => watchInstalling(reg));
        await navigator.serviceWorker.ready;
        return reg;
      }).catch(() => {
        $('connectionStatus').textContent = '온라인 실행 중 · 오프라인 준비 실패';
        return null;
      });
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (applyingUpdate) location.reload();
      else refreshWorkers();
    });
  }
  $('applyUpdate').addEventListener('click', () => checkForUpdates(true));
  $('updateBadge').addEventListener('click', () => checkForUpdates(true));
  ready.then(() => checkForUpdates());
  const checkWhenVisible = () => {
    if (document.visibilityState === 'visible' && Date.now() - lastUpdateCheck > 60000) checkForUpdates();
  };
  window.addEventListener('focus', checkWhenVisible);
  document.addEventListener('visibilitychange', checkWhenVisible);
  window.addEventListener('online', () => { lastUpdateCheck = 0; checkWhenVisible(); });
  window.addEventListener('offline', () => { updateMessage = '인터넷 연결 후 최신 버전을 확인할 수 있습니다.'; updateControls(); });
  setInterval(checkWhenVisible, 5 * 60 * 1000);

  for (const [id, subject] of Object.entries(manifest.subjects)) {
    if (subject.group) continue;
    const option = document.createElement('option');
    option.value = id;
    option.textContent = `${subject.title} (${subject.count}문제)`;
    $('offlineSubject').append(option);
  }
  async function savedCount(subject) {
    const cache = await caches.open(ASSETS);
    const keys = new Set((await cache.keys()).map(request => request.url));
    return subject.files.filter(path => keys.has(keyFor(path))).length;
  }
  async function status() {
    const generation = ++statusGeneration;
    const subject = manifest.subjects[$('offlineSubject').value];
    $('offlineInfo').textContent = `사진·해설 ${subject.files.length}개 · 약 ${sizeText(subject.bytes)}`;
    $('downloadSubject').disabled = busy || !supported;
    if (busy) return;
    if (!supported) {
      $('downloadStatus').textContent = '모바일 실행 주소에서 열면 이 기기에 과목을 저장할 수 있습니다.';
      return;
    }
    try {
      const count = await savedCount(subject);
      if (generation !== statusGeneration) return;
      $('downloadStatus').textContent = count === subject.files.length
        ? '이미지 저장 완료. 앱 준비까지 확인하려면 저장 버튼을 누르세요.'
        : `${count} / ${subject.files.length}개 저장됨. 중단된 다운로드는 이어서 저장됩니다.`;
    } catch {
      if (generation === statusGeneration) $('downloadStatus').textContent = '이 브라우저의 저장 공간을 사용할 수 없습니다.';
    }
  }
  $('openOffline').addEventListener('click', () => {
    if (!busy) $('offlineSubject').value = $('subject').value;
    $('offlineDialog').showModal();
    status();
  });
  $('offlineSubject').addEventListener('change', status);
  $('closeOffline').addEventListener('click', () => $('offlineDialog').close());
  $('cancelDownload').addEventListener('click', () => abort?.abort());

  $('downloadSubject').addEventListener('click', async () => {
    if (busy || !supported) return;
    const subject = manifest.subjects[$('offlineSubject').value];
    busy = true;
    abort = new AbortController();
    $('offlineSubject').disabled = true;
    $('downloadSubject').disabled = true;
    $('cancelDownload').hidden = false;
    $('downloadProgress').hidden = false;
    $('downloadProgress').max = Math.max(1, subject.files.length);
    $('downloadProgress').value = 0;
    $('downloadStatus').textContent = '앱과 저장 공간을 준비하는 중…';
    let completed = 0;
    let firstError = null;
    let timeout;
    try {
      const reg = await Promise.race([ready, new Promise((_, reject) => { timeout = setTimeout(() => reject(new Error('앱 준비에 시간이 걸립니다. 인터넷 연결을 확인한 뒤 다시 저장해 주세요.')), 30000); })]);
      clearTimeout(timeout);
      if (!reg) throw new Error('오프라인 준비에 실패했습니다. 새로고침한 뒤 다시 저장해 주세요.');
      if (isOutdated()) throw new Error('업데이트를 적용한 뒤 다시 저장해 주세요.');
      const shell = await caches.open(`dapchigi-shell-${manifest.version}`);
      if (!await shell.match(new URL('index.html', base))) throw new Error('앱 버전을 새로고침한 뒤 다시 저장해 주세요.');
      await navigator.storage?.persist?.().catch(() => false);
      const cache = await caches.open(ASSETS);
      let next = 0;
      const worker = async () => {
        while (next < subject.files.length && !abort.signal.aborted && !firstError) {
          const path = subject.files[next++];
          try {
            const key = keyFor(path);
            if (!await cache.match(key)) {
              const response = await fetch(new URL(SCHAssets.path(path), base), {signal: abort.signal, cache: 'reload'});
              if (!response.ok || response.headers.has('X-Dapchigi-Offline-Missing')) throw new Error('인터넷 연결을 확인하고 다시 저장해 주세요.');
              await cache.put(key, response);
            }
            completed++;
            $('downloadProgress').value = completed;
            $('downloadStatus').textContent = `${completed} / ${subject.files.length}개 저장 중…`;
          } catch (error) { firstError ??= error; }
        }
      };
      await Promise.all(Array.from({length: 4}, worker));
      if (firstError) throw firstError;
      if (abort.signal.aborted) throw new DOMException('중단됨', 'AbortError');
      $('downloadStatus').textContent = '다운로드 완료 · 인터넷 없이 이 과목을 학습할 수 있습니다.';
    } catch (error) {
      $('downloadStatus').textContent = error.name === 'AbortError' ? '다운로드를 중단했습니다. 다시 저장하면 이어서 받습니다.'
        : error.name === 'QuotaExceededError' ? '저장 공간이 부족합니다. 기기 공간을 확보한 뒤 다시 저장해 주세요.'
        : `저장 미완료 · ${error.message || '다시 시도해 주세요.'}`;
    } finally {
      clearTimeout(timeout);
      busy = false;
      abort = null;
      $('offlineSubject').disabled = false;
      $('downloadSubject').disabled = false;
      $('cancelDownload').hidden = true;
    }
  });
})();
