// Sugar Check! Google Sheets & Excel Connector
// Menghubungkan fitur Login & Profil, Catatan Gula, dan Tracker Aktivitas & Kalori
// dengan spreadsheet multi-tab (Login_dan_Profil, Catatan_Gula, Tracker_Aktivitas_dan_Kalori)

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.SugarCheckSheetBridge = factory();
  }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const SHEET_CONFIG_STORAGE_KEY = 'sugar_check_sheet_connector_v1';
  const SHEET_QUEUE_STORAGE_KEY = 'sugar_check_sheet_sync_queue_v1';

  const DEFAULT_CONFIG = {
    spreadsheetTitle: 'SugarCheck_Login_Profil_CatatanGula',
    excelWorkbook: 'SugarCheck_Terkoneksi_Fitur.xlsx',
    webAppUrl: '',
    autoSyncEnabled: true,
    tabs: {
      profile: 'Login_dan_Profil',
      sugar: 'Catatan_Gula',
      activity: 'Tracker_Aktivitas_dan_Kalori'
    },
    dailySugarLimitG: {
      Remaja: 45,
      Dewasa: 50,
      Lansia: 35
    }
  };

  function mapAgeGroupLabel(ageGroupRaw, ageYears) {
    const g = String(ageGroupRaw || '').toLowerCase();
    if (g.includes('lansia')) return 'Lansia';
    if (g.includes('dewasa')) return 'Dewasa';
    if (g.includes('remaja')) return 'Remaja';
    const age = Number(ageYears) || 20;
    if (age >= 50) return 'Lansia';
    if (age >= 21) return 'Dewasa';
    return 'Remaja';
  }

  function getSugarLimitByCategory(kategoriUsia) {
    return DEFAULT_CONFIG.dailySugarLimitG[kategoriUsia] || 50;
  }

  function evaluateCalorieBalance(kaloriMasuk, kaloriTerbakar) {
    const masuk = Math.round(Number(kaloriMasuk) || 0);
    const terbakar = Math.round(Number(kaloriTerbakar) || 0);
    const selisih = masuk - terbakar;
    let statusKeseimbangan = 'Seimbang';
    if (selisih > 300) statusKeseimbangan = 'Surplus Tinggi';
    else if (selisih < 0) statusKeseimbangan = 'Defisit';
    return {
      kaloriMasukKkal: masuk,
      kaloriTerbakarKkal: terbakar,
      selisihKaloriKkal: selisih,
      statusKeseimbangan
    };
  }

  function buildUserIdFromHandle(handle, email) {
    const clean = String(handle || email || 'user')
      .toLowerCase()
      .replace(/^@+/, '')
      .replace(/[^a-z0-9._-]/g, '')
      .slice(0, 20) || 'user';
    return 'USR-' + clean.toUpperCase();
  }

  function loadConfig() {
    try {
      const raw = localStorage.getItem(SHEET_CONFIG_STORAGE_KEY);
      if (!raw) return { ...DEFAULT_CONFIG };
      const parsed = JSON.parse(raw);
      return { ...DEFAULT_CONFIG, ...(parsed || {}) };
    } catch (e) {
      return { ...DEFAULT_CONFIG };
    }
  }

  function saveConfig(nextCfg) {
    const merged = { ...loadConfig(), ...(nextCfg || {}) };
    try {
      localStorage.setItem(SHEET_CONFIG_STORAGE_KEY, JSON.stringify(merged));
    } catch (e) {}
    return merged;
  }

  function loadSyncQueue() {
    try {
      const raw = localStorage.getItem(SHEET_QUEUE_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
      return [];
    }
  }

  function saveSyncQueue(list) {
    try {
      localStorage.setItem(SHEET_QUEUE_STORAGE_KEY, JSON.stringify((list || []).slice(-200)));
    } catch (e) {}
  }

  async function dispatchRow(tabName, payload) {
    const cfg = loadConfig();
    const record = {
      id: 'SYNC-' + Date.now() + '-' + Math.floor(Math.random() * 1000),
      timestamp: new Date().toISOString(),
      tab: tabName,
      payload,
      status: 'queued'
    };

    const queue = loadSyncQueue();
    queue.push(record);
    saveSyncQueue(queue);

    if (!cfg.autoSyncEnabled || !cfg.webAppUrl || cfg.webAppUrl.includes('PASTE_YOUR')) {
      return { ok: true, mode: 'local-buffer', record };
    }

    try {
      const response = await fetch(cfg.webAppUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tab: tabName, payload })
      });
      const result = await response.json();
      record.status = result && (result.ok || result.status === 'ok') ? 'synced' : 'error';
      saveSyncQueue(queue);
      return { ok: record.status === 'synced', mode: 'remote-sheet', result, record };
    } catch (err) {
      record.status = 'offline-queued';
      saveSyncQueue(queue);
      return { ok: false, mode: 'offline-queued', error: String(err.message || err), record };
    }
  }

  function syncLoginAndProfileFromApp(userObj, profileQuiz, passwordHash = '') {
    if (!userObj || !userObj.handle || userObj.handle === '@tamu') return null;
    const dob = userObj.birthday || '2006-01-01';
    const birthYear = Number(String(dob).slice(0, 4)) || 2006;
    const approxAge = Math.max(10, new Date().getFullYear() - birthYear);
    const kategoriUsia = mapAgeGroupLabel(profileQuiz && profileQuiz.ageGroup, approxAge);
    const batasGula = Number(profileQuiz && profileQuiz.dailyLimit) || getSugarLimitByCategory(kategoriUsia);

    const payload = {
      userId: buildUserIdFromHandle(userObj.handle, userObj.email),
      username: String(userObj.handle || '').replace(/^@+/, ''),
      email: userObj.email || '',
      passwordHash: passwordHash || '',
      namaLengkap: userObj.name || '',
      kategoriUsia,
      usia: approxAge,
      batasGulaHarianG: batasGula,
      statusAkun: 'Aktif',
      tanggalDaftar: new Date().toISOString().slice(0, 10)
    };
    return dispatchRow(DEFAULT_CONFIG.tabs.profile, payload);
  }

  function syncSugarEntryFromApp(userObj, entry, dateKey) {
    if (!userObj || !userObj.handle || userObj.handle === '@tamu' || !entry) return null;
    const payload = {
      logId: 'LOG-' + (entry.logId || Date.now()),
      userId: buildUserIdFromHandle(userObj.handle, userObj.email),
      tanggal: dateKey || new Date().toISOString().slice(0, 10),
      waktu: entry.time || new Date().toTimeString().slice(0, 5),
      namaMinumanMakanan: entry.name || '',
      kategori: entry.category || 'Minuman Kemasan',
      takaranSaji: entry.size || '1 sajian',
      gulaG: Number(entry.sugarPerPack ?? entry.sugarPerServing ?? 0),
      catatan: entry.isManualEntry ? 'Catatan Manual' : 'Katalog / Scan'
    };
    return dispatchRow(DEFAULT_CONFIG.tabs.sugar, payload);
  }

  function syncActivityAndCalorieFromApp(userObj, dateKey) {
    if (!userObj || !userObj.handle || userObj.handle === '@tamu') return null;
    const walkSteps = Math.max(0, Number(userObj.walk_steps) || 0);
    const runSteps = Math.max(0, Number(userObj.run_steps) || 0);
    const standMin = Math.max(0, Number(userObj.stand_minutes) || 0);
    const weightKg = Number(userObj.weight_kg) > 0 ? Number(userObj.weight_kg) : 60;
    const wFactor = Math.min(1.6, Math.max(0.75, weightKg / 60));
    const calOut = Number(userObj.calories_out_kcal) > 0
      ? Math.round(Number(userObj.calories_out_kcal))
      : Math.round(((walkSteps * 0.04) + (runSteps * 0.08) + (standMin * 1.2)) * wFactor);
    const calIn = Math.round(Number(userObj.calories_in_kcal) || Number(userObj.calories_base_kcal) || 0);
    const balance = evaluateCalorieBalance(calIn, calOut);

    const payload = {
      actId: 'ACT-' + Date.now(),
      userId: buildUserIdFromHandle(userObj.handle, userObj.email),
      tanggal: dateKey || new Date().toISOString().slice(0, 10),
      jenisAktivitas: `Jalan ${walkSteps} lkh • Lari ${runSteps} lkh`,
      kategoriAktivitas: runSteps > 0 ? 'Kardio' : 'Aktivitas Harian',
      durasiMenit: standMin,
      intensitas: runSteps >= 2000 ? 'Tinggi' : (walkSteps >= 4000 ? 'Sedang' : 'Ringan'),
      kaloriTerbakarKkal: balance.kaloriTerbakarKkal,
      kaloriMasukKkal: balance.kaloriMasukKkal,
      selisihKaloriKkal: balance.selisihKaloriKkal,
      statusKeseimbangan: balance.statusKeseimbangan,
      catatan: `Sumber: ${userObj.sync_source || 'manual'} | Status fisik: ${userObj.health_status || 'standar'}`
    };
    return dispatchRow(DEFAULT_CONFIG.tabs.activity, payload);
  }

  return {
    DEFAULT_CONFIG,
    loadConfig,
    saveConfig,
    loadSyncQueue,
    mapAgeGroupLabel,
    getSugarLimitByCategory,
    evaluateCalorieBalance,
    buildUserIdFromHandle,
    syncLoginAndProfileFromApp,
    syncSugarEntryFromApp,
    syncActivityAndCalorieFromApp
  };
}));
