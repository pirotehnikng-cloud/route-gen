(() => {
  const { prefixToMask, maskToPrefix, collectEntries, generateOutput } = window.RouteGenerators;
  const services = window.ROUTE_SERVICES;
  const categories = window.ROUTE_CATEGORIES;

  const state = {
    selectedIds: new Set(['chatgpt.com', 'youtube.com', 'discord.com']),
    activeCategory: 'all',
    search: '',
    customText: '',
    format: 'keenetic-bat',
    gateway: '0.0.0.0',
    listName: 'vpn_routes',
    includeComments: true,
    dedupe: true,
    activePart: 0,
    generatedFiles: []
  };

  // DOM elements
  const el = {
    categoryTabs: document.getElementById('category-tabs'),
    servicesList: document.getElementById('services-list'),
    searchInput: document.getElementById('search-input'),
    customInput: document.getElementById('custom-input'),
    formatSelect: document.getElementById('format-select'),
    gatewayGroup: document.getElementById('gateway-group'),
    gatewayInput: document.getElementById('gateway-input'),
    gatewayHint: document.getElementById('gateway-hint'),
    listnameGroup: document.getElementById('listname-group'),
    listnameInput: document.getElementById('listname-input'),
    includeComments: document.getElementById('include-comments'),
    dedupeToggle: document.getElementById('dedupe-toggle'),
    statsBadge: document.getElementById('stats-badge'),
    countServices: document.getElementById('count-services'),
    countCidrs: document.getElementById('count-cidrs'),
    countDomains: document.getElementById('count-domains'),
    countParts: document.getElementById('count-parts'),
    partTabs: document.getElementById('part-tabs'),
    outputPreview: document.getElementById('output-preview'),
    btnSelectAll: document.getElementById('btn-select-all'),
    btnClearAll: document.getElementById('btn-clear-all'),
    btnPresetAi: document.getElementById('btn-preset-ai'),
    btnPresetMedia: document.getElementById('btn-preset-media'),
    btnCopy: document.getElementById('btn-copy'),
    btnDownload: document.getElementById('btn-download'),
    btnDownloadAll: document.getElementById('btn-download-all'),
    btnShare: document.getElementById('btn-share'),
    btnTgShare: document.getElementById('btn-tg-share'),
    btnChannel: document.getElementById('btn-channel'),
    btnTheme: document.getElementById('btn-theme'),
    cidrPrefix: document.getElementById('cidr-prefix'),
    cidrMask: document.getElementById('cidr-mask'),
    cidrHosts: document.getElementById('cidr-hosts'),
    toast: document.getElementById('toast'),
    panelLeft: document.querySelector('.panel-left'),
    panelRight: document.querySelector('.panel-right'),
    mobileTabs: document.querySelectorAll('.mobile-tab'),
    mobileBadge: document.getElementById('mobile-badge')
  };

  let toastTimer = null;
  function showToast(msg) {
    el.toast.textContent = msg;
    el.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.toast.classList.remove('show'), 2400);
  }

  function loadFromHash() {
    if (!location.hash || location.hash.length < 2) return;
    try {
      const params = new URLSearchParams(location.hash.slice(1));
      if (params.has('s')) {
        const ids = params.get('s').split(',').filter(Boolean);
        state.selectedIds = new Set(ids);
      }
      if (params.has('f')) state.format = params.get('f');
      if (params.has('g')) state.gateway = params.get('g');
      if (params.has('l')) state.listName = params.get('l');
      if (params.has('c')) state.customText = params.get('c');
    } catch (_) {
      // Игнорируем некорректный hash
    }
  }

  function syncControlsFromState() {
    el.formatSelect.value = state.format;
    el.gatewayInput.value = state.gateway;
    el.listnameInput.value = state.listName;
    el.customInput.value = state.customText;
    el.includeComments.checked = state.includeComments;
    el.dedupeToggle.checked = state.dedupe;
    updateFormatVisibility();
  }

  function updateFormatVisibility() {
    const f = state.format;
    const needsGateway = f === 'keenetic-bat' || f === 'mikrotik-rsc' || f === 'pac-proxy';
    const needsListName = f === 'mikrotik-addrlist' || f === 'openwrt-nftset' || f === 'openwrt-ipset';

    el.gatewayGroup.style.display = needsGateway ? 'flex' : 'none';
    el.listnameGroup.style.display = needsListName ? 'flex' : 'none';

    if (f === 'keenetic-bat') {
      el.gatewayHint.textContent = 'Для Keenetic .bat обычно 0.0.0.0 (шлюз выбирается при импорте) или IP шлюза';
    } else if (f === 'mikrotik-rsc') {
      el.gatewayHint.textContent = 'Укажите имя интерфейса (например WireGuard1) или IP шлюза';
    } else if (f === 'pac-proxy') {
      el.gatewayHint.textContent = 'Например: SOCKS5 127.0.0.1:1080 или PROXY 192.168.1.1:8080';
    }
  }

  function renderCategories() {
    el.categoryTabs.innerHTML = '';
    for (const cat of categories) {
      const count = cat.id === 'all'
        ? services.length
        : services.filter((s) => s.category === cat.id).length;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `cat-tab${state.activeCategory === cat.id ? ' active' : ''}`;
      btn.textContent = `${cat.name} (${count})`;
      btn.addEventListener('click', () => {
        state.activeCategory = cat.id;
        renderCategories();
        renderServices();
      });
      el.categoryTabs.appendChild(btn);
    }
  }

  function getFilteredServices() {
    const q = state.search.trim().toLowerCase();
    return services.filter((svc) => {
      if (state.activeCategory !== 'all' && svc.category !== state.activeCategory) return false;
      if (!q) return true;
      return (
        svc.name.toLowerCase().includes(q) ||
        svc.domains.some((d) => d.includes(q)) ||
        svc.cidrs.some((c) => c.includes(q))
      );
    });
  }

  function renderServices() {
    const filtered = getFilteredServices();
    el.servicesList.innerHTML = '';

    if (filtered.length === 0) {
      el.servicesList.innerHTML = '<div style="color: var(--muted); font-size: 0.85rem;">Ничего не найдено</div>';
      return;
    }

    for (const svc of filtered) {
      const isSelected = state.selectedIds.has(svc.id);
      const card = document.createElement('label');
      card.className = `service-card${isSelected ? ' selected' : ''}`;

      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = isSelected;
      cb.addEventListener('change', () => {
        if (cb.checked) state.selectedIds.add(svc.id);
        else state.selectedIds.delete(svc.id);
        card.classList.toggle('selected', cb.checked);
        renderOutput();
      });

      const info = document.createElement('div');
      info.className = 'service-info';

      const name = document.createElement('div');
      name.className = 'service-name';
      name.textContent = svc.name;

      const meta = document.createElement('div');
      meta.className = 'service-meta';
      meta.textContent = `${svc.cidrs.length} CIDR · ${svc.domains.length} дом.`;

      info.append(name, meta);
      card.append(cb, info);
      el.servicesList.appendChild(card);
    }
  }

  function renderPartTabs() {
    el.partTabs.innerHTML = '';
    const files = state.generatedFiles;
    if (files.length <= 1) {
      el.btnDownloadAll.style.display = 'none';
      return;
    }

    el.btnDownloadAll.style.display = 'inline-block';
    files.forEach((f, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `part-tab${state.activePart === idx ? ' active' : ''}`;
      btn.textContent = `Часть ${idx + 1}`;
      btn.addEventListener('click', () => {
        state.activePart = idx;
        renderPartTabs();
        el.outputPreview.textContent = files[idx].content || '(пусто)';
      });
      el.partTabs.appendChild(btn);
    });
  }

  function renderOutput() {
    const selectedServices = services.filter((s) => state.selectedIds.has(s.id));
    const { cidrItems, domainItems } = collectEntries(selectedServices, state.customText, state.dedupe);

    const { files } = generateOutput({
      format: state.format,
      gateway: state.gateway,
      listName: state.listName,
      includeComments: state.includeComments,
      cidrItems,
      domainItems
    });

    state.generatedFiles = files;
    if (state.activePart >= files.length) state.activePart = 0;

    el.statsBadge.textContent = `${selectedServices.length} сервисов`;
    if (el.mobileBadge) el.mobileBadge.textContent = String(selectedServices.length);
    el.countServices.textContent = String(selectedServices.length);
    el.countCidrs.textContent = String(cidrItems.length);
    el.countDomains.textContent = String(domainItems.length);
    el.countParts.textContent = String(files.length);

    renderPartTabs();
    const activeFile = files[state.activePart];
    const hasData = cidrItems.length > 0 || domainItems.length > 0;
    el.outputPreview.textContent = hasData && activeFile && activeFile.content
      ? activeFile.content
      : 'Выберите сервисы слева или добавьте свои IP / домены...';
  }

  function downloadFile(filename, content) {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  // Event listeners
  el.searchInput.addEventListener('input', (e) => {
    state.search = e.target.value;
    renderServices();
  });

  el.customInput.addEventListener('input', (e) => {
    state.customText = e.target.value;
    renderOutput();
  });

  el.formatSelect.addEventListener('change', (e) => {
    state.format = e.target.value;
    state.activePart = 0;
    updateFormatVisibility();
    renderOutput();
  });

  el.gatewayInput.addEventListener('input', (e) => {
    state.gateway = e.target.value;
    renderOutput();
  });

  el.listnameInput.addEventListener('input', (e) => {
    state.listName = e.target.value;
    renderOutput();
  });

  el.includeComments.addEventListener('change', (e) => {
    state.includeComments = e.target.checked;
    renderOutput();
  });

  el.dedupeToggle.addEventListener('change', (e) => {
    state.dedupe = e.target.checked;
    renderOutput();
  });

  el.btnSelectAll.addEventListener('click', () => {
    for (const svc of getFilteredServices()) {
      state.selectedIds.add(svc.id);
    }
    renderServices();
    renderOutput();
  });

  el.btnClearAll.addEventListener('click', () => {
    state.selectedIds.clear();
    state.customText = '';
    el.customInput.value = '';
    renderServices();
    renderOutput();
  });

  el.btnPresetAi.addEventListener('click', () => {
    for (const svc of services) {
      if (svc.category === 'ai') state.selectedIds.add(svc.id);
    }
    renderServices();
    renderOutput();
    showToast('Добавлены ИИ-сервисы');
  });

  el.btnPresetMedia.addEventListener('click', () => {
    const mediaCats = new Set(['youtube', 'discord', 'video', 'music']);
    for (const svc of services) {
      if (mediaCats.has(svc.category)) state.selectedIds.add(svc.id);
    }
    renderServices();
    renderOutput();
    showToast('Добавлены медиа-сервисы и Discord');
  });

  el.btnCopy.addEventListener('click', async () => {
    const file = state.generatedFiles[state.activePart];
    if (!file || !file.content) return showToast('Нечего копировать');
    try {
      await navigator.clipboard.writeText(file.content);
      showToast('Скопировано в буфер обмена');
    } catch {
      showToast('Не удалось скопировать автоматически');
    }
  });

  el.btnDownload.addEventListener('click', () => {
    const file = state.generatedFiles[state.activePart];
    if (!file || !file.content) return showToast('Нет данных для скачивания');
    downloadFile(file.filename, file.content);
    showToast(`Скачан ${file.filename}`);
  });

  el.btnDownloadAll.addEventListener('click', () => {
    state.generatedFiles.forEach((file, idx) => {
      setTimeout(() => downloadFile(file.filename, file.content), idx * 120);
    });
    showToast(`Скачивание ${state.generatedFiles.length} файлов...`);
  });

  function buildShareUrl() {
    const params = new URLSearchParams();
    params.set('s', [...state.selectedIds].join(','));
    params.set('f', state.format);
    if (state.gateway) params.set('g', state.gateway);
    if (state.listName) params.set('l', state.listName);
    if (state.customText.trim()) params.set('c', state.customText.trim());
    return `${location.origin}${location.pathname}#${params.toString()}`;
  }

  el.btnShare.addEventListener('click', async () => {
    const shareUrl = buildShareUrl();
    history.replaceState(null, '', new URL(shareUrl).hash);
    try {
      await navigator.clipboard.writeText(shareUrl);
      showToast('Ссылка с конфигурацией скопирована!');
    } catch {
      showToast('Ссылка обновлена в адресной строке');
    }
  });

  function switchMobileTab(tabName) {
    el.mobileTabs.forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === tabName);
    });
    if (el.panelLeft && el.panelRight) {
      el.panelLeft.setAttribute('data-hidden', tabName === 'output' ? 'true' : 'false');
      el.panelRight.setAttribute('data-hidden', tabName === 'services' ? 'true' : 'false');
    }
    const tg = window.Telegram && window.Telegram.WebApp;
    if (tg && tg.MainButton && document.documentElement.classList.contains('is-tma')) {
      tg.MainButton.setText(tabName === 'services' ? '⚡ Показать результат' : '📋 Копировать результат');
      tg.MainButton.show();
    }
  }

  el.mobileTabs.forEach((btn) => {
    btn.addEventListener('click', () => switchMobileTab(btn.dataset.tab));
  });

  function openTgUrl(url, isInsideTma, tg) {
    if (isInsideTma && tg && typeof tg.openTelegramLink === 'function') {
      try {
        tg.openTelegramLink(url);
        return;
      } catch (_) {}
    }
    window.open(url, '_blank', 'noopener');
  }

  function initTelegramMiniApp() {
    const tg = window.Telegram && window.Telegram.WebApp;
    const isInsideTma = Boolean(tg && (tg.initData || (tg.platform && tg.platform !== 'unknown')));

    if (el.btnChannel) {
      el.btnChannel.addEventListener('click', (e) => {
        if (isInsideTma) {
          e.preventDefault();
          openTgUrl('https://t.me/mamkin_p', true, tg);
        }
      });
    }

    if (el.btnTgShare) {
      el.btnTgShare.addEventListener('click', async () => {
        let shareUrl = buildShareUrl();
        if (shareUrl.length > 1500) {
          try {
            await navigator.clipboard.writeText(shareUrl);
            showToast('Длинная ссылка скопирована в буфер');
          } catch (_) {}
          shareUrl = `${location.origin}${location.pathname}`;
        }
        const text = `Готовая подборка маршрутов (${state.selectedIds.size} серв., формат: ${state.format})`;
        const tgShareLink = `https://t.me/share/url?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent(text)}`;
        openTgUrl(tgShareLink, isInsideTma, tg);
      });
    }

    if (!isInsideTma) return;

    document.documentElement.classList.add('is-tma');

    try {
      tg.ready();
      tg.expand();
    } catch (_) {}

    if (tg.colorScheme === 'light' || tg.colorScheme === 'dark') {
      document.documentElement.setAttribute('data-theme', tg.colorScheme);
      el.btnTheme.textContent = tg.colorScheme === 'light' ? '☀️ Тема' : '🌙 Тема';
    }

    const tp = tg.themeParams || {};
    const rootStyle = document.documentElement.style;
    if (tp.bg_color) rootStyle.setProperty('--bg', tp.bg_color);
    if (tp.secondary_bg_color) rootStyle.setProperty('--surface', tp.secondary_bg_color);
    if (tp.text_color) rootStyle.setProperty('--text', tp.text_color);
    if (tp.hint_color) rootStyle.setProperty('--muted', tp.hint_color);
    if (tp.button_color) rootStyle.setProperty('--accent', tp.button_color);

    if (tg.MainButton) {
      tg.MainButton.setText('⚡ Показать результат');
      tg.MainButton.show();
      tg.MainButton.onClick(() => {
        const isOutput = el.panelRight && el.panelRight.getAttribute('data-hidden') !== 'true';
        if (!isOutput && window.innerWidth <= 980) {
          switchMobileTab('output');
        } else {
          el.btnCopy.click();
        }
      });
    }
  }

  el.btnTheme.addEventListener('click', () => {
    const isLight = document.documentElement.getAttribute('data-theme') === 'light';
    document.documentElement.setAttribute('data-theme', isLight ? 'dark' : 'light');
    el.btnTheme.textContent = isLight ? '🌙 Тема' : '☀️ Тема';
  });

  // CIDR calculator
  function updateCidrInfo(prefix) {
    const total = Math.pow(2, 32 - prefix);
    const hosts = prefix >= 31 ? total : Math.max(0, total - 2);
    el.cidrHosts.textContent = `Адресов: ${total.toLocaleString('ru-RU')} (хостов: ${hosts.toLocaleString('ru-RU')})`;
  }

  el.cidrPrefix.addEventListener('input', (e) => {
    const p = Math.min(32, Math.max(0, Number(e.target.value) || 0));
    el.cidrMask.value = prefixToMask(p);
    updateCidrInfo(p);
  });

  el.cidrMask.addEventListener('input', (e) => {
    const p = maskToPrefix(e.target.value.trim());
    if (p !== null) {
      el.cidrPrefix.value = p;
      updateCidrInfo(p);
    } else {
      el.cidrHosts.textContent = 'Некорректная маска подсети';
    }
  });

  // Init
  initTelegramMiniApp();
  loadFromHash();
  syncControlsFromState();
  renderCategories();
  renderServices();
  renderOutput();
  switchMobileTab('services');
})();
