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
        const update = () => { $('applyUpdate').hidden = !reg.waiting; };
        update();
        reg.addEventListener('updatefound', () => reg.installing?.addEventListener('statechange', update));
        await navigator.serviceWorker.ready;
        return reg;
      }).catch(() => {
        $('connectionStatus').textContent = '온라인 실행 중 · 오프라인 준비 실패';
        return null;
      });
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (applyingUpdate) location.reload();
    });
  }
  $('applyUpdate').addEventListener('click', () => {
    if (!registration?.waiting) return;
    applyingUpdate = true;
    registration.waiting.postMessage({type: 'SKIP_WAITING'});
  });

  for (const [id, subject] of Object.entries(manifest.subjects)) {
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
      if (registration.waiting) throw new Error('새 버전이 준비됐습니다. 업데이트 적용 후 다시 저장해 주세요.');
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
              const response = await fetch(new URL(path, base), {signal: abort.signal, cache: 'reload'});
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
