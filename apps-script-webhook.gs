// Pasang di Google Sheets (SugarCheck_Login_Profil_CatatanGula) -> Extensions -> Apps Script -> Deploy as Web App
const TABS = {
  PROFILE: "Login_dan_Profil",
  SUGAR: "Catatan_Gula",
  ACTIVITY: "Tracker_Aktivitas_dan_Kalori"
};

function doPost(e) {
  try {
    const body = JSON.parse((e && e.postData && e.postData.contents) || "{}");
    const tab = body.tab;
    const p = body.payload || {};
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss.getSheetByName(tab);
    if (!sheet) return jsonOut({ ok: false, error: "Tab tidak ditemukan: " + tab });

    if (tab === TABS.PROFILE) {
      sheet.appendRow([
        p.userId, p.username, p.email, p.passwordHash, p.namaLengkap,
        p.kategoriUsia, p.usia, p.batasGulaHarianG, p.statusAkun, p.tanggalDaftar
      ]);
    } else if (tab === TABS.SUGAR) {
      sheet.appendRow([
        p.logId, p.userId, "", "", p.tanggal, p.waktu,
        p.namaMinumanMakanan, p.kategori, p.takaranSaji, p.gulaG,
        "", "", "", p.catatan
      ]);
    } else if (tab === TABS.ACTIVITY) {
      sheet.appendRow([
        p.actId, p.userId, "", p.tanggal, p.jenisAktivitas,
        p.kategoriAktivitas, p.durasiMenit, p.intensitas,
        p.kaloriTerbakarKkal, p.kaloriMasukKkal, p.selisihKaloriKkal,
        "", p.statusKeseimbangan, p.catatan
      ]);
    } else {
      return jsonOut({ ok: false, error: "Tab tidak didukung: " + tab });
    }
    return jsonOut({ ok: true, tab: tab });
  } catch (err) {
    return jsonOut({ ok: false, error: String(err.message || err) });
  }
}

function jsonOut(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
