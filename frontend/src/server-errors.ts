import { getLanguage, translate } from './i18n';

/* The backend answers in Indonesian. For other languages, show the same message from the app's own
   translations, or a plain message for the status code, so the UI never mixes languages. */
const KNOWN: Record<string, string> = {
  "Akun tidak ditemukan.": 'srv.accountNotFound',
  "Autentikasi Google diperlukan.": 'srv.googleRequired',
  "Sesi berakhir. Silakan masuk kembali.": 'srv.sessionExpired',
  "Silakan masuk kembali.": 'srv.signInAgain',
  "Kuota penyimpanan habis.": 'srv.storageFull',
  "Akun ini sudah menggunakan trial Azam. Pilih paket tanpa trial melalui Google Play.": 'srv.trialUsed',
  "Hubungkan akun Google sebelum berlangganan.": 'srv.linkGoogleToSubscribe',
  "Hubungkan akun Google terlebih dahulu untuk mengubah profil.": 'srv.linkGoogleToEdit',
  "Pembelian ini terkait dengan akun Azam lain.": 'srv.purchaseOtherAccount',
  "Masuk dengan akun untuk memakai Lingkaran Sholat.": 'srv.circleNeedsAccount',
  "Alarm tidak ditemukan.": 'srv.alarmNotFound',
  "Berkas tidak ditemukan.": 'srv.fileNotFound',
  "Kode tidak ditemukan.": 'srv.codeNotFound',
  "Lingkaran tidak ditemukan.": 'srv.circleNotFound',
  "Akun Google sudah terhubung ke pengguna lain.": 'srv.googleLinkedOther',
  "Akun ini sudah terhubung dengan Google.": 'srv.alreadyLinked',
  "Akun tamu tidak dapat ditautkan. Silakan coba lagi.": 'srv.guestLinkFailed',
  "Email Google sudah digunakan akun lain.": 'srv.emailUsed',
  "Lingkaran sudah penuh.": 'srv.circleFull',
  "Pemulihan streak bulan ini sudah dipakai.": 'srv.repairUsed',
  "Sudah diingatkan hari ini.": 'srv.nudgedToday',
  "Transaksi sedang diverifikasi. Silakan coba lagi.": 'srv.purchaseVerifying',
  "Verifikasi perlu diulang.": 'srv.verifyAgain',
  "Alarm ini sudah dihapus.": 'srv.alarmDeleted',
  "Metode login lama sudah tidak tersedia. Gunakan Login Google terbaru.": 'srv.oldLogin',
  "Anggota tidak valid.": 'srv.badMember',
  "Belum bisa dicatat untuk hari mendatang.": 'srv.futureDay',
  "Bulan tidak valid.": 'srv.badMonth',
  "Gunakan foto JPG, PNG, atau WEBP.": 'srv.photoType',
  "Hanya dapat dicatat hingga 30 hari ke belakang.": 'srv.backdate30',
  "Hari ini tidak dapat dipulihkan.": 'srv.cannotRepairDay',
  "Maksimal 20 alarm. Hapus alarm lama terlebih dahulu.": 'srv.maxAlarms',
  "Nomor ayat tidak valid untuk surah tersebut.": 'srv.badAyah',
  "Nomor surah harus 1–114.": 'srv.badSurah',
  "Produk langganan tidak sesuai.": 'srv.badProduct',
  "Salat di masa depan belum dapat dicatat.": 'srv.futurePrayer',
  "Tanggal alarm sekali sudah lewat berdasarkan timezone perangkat.": 'srv.alarmPast',
  "Tanggal di luar jangkauan jadwal.": 'srv.scheduleRange',
  "Tanggal di luar jangkauan kalender.": 'srv.calendarRange',
  "Tanggal tidak valid.": 'srv.badDate',
  "Timezone tidak valid. Gunakan nama timezone IANA, misalnya Asia/Jakarta.": 'srv.badTimezoneIana',
  "Ukuran foto maksimal 6 MB.": 'srv.photoSize',
  "Zona waktu tidak valid.": 'srv.badTimezone',
  "Akun belum dapat disimpan. Silakan coba lagi.": 'srv.accountSaveFailed',
  "Berkas belum dapat dimuat.": 'srv.fileLoadFailed',
  "Coba lagi sebentar.": 'srv.tryShortly',
  "Foto belum dapat diunggah. Coba lagi sebentar.": 'srv.photoUploadFailed',
  "Pembayaran Google Play belum diaktifkan.": 'srv.billingOff',
  "Layanan pembayaran belum dapat dijangkau.": 'srv.billingUnreachable',
  "Sumber data belum dapat dijangkau. Silakan coba lagi.": 'srv.sourceUnreachable',
  "Verifikasi pembayaran sementara tidak tersedia.": 'srv.verifyUnavailable',
};

const GENERIC: Record<number, string> = { 401: 'srv.generic.401', 403: 'srv.generic.403', 404: 'srv.generic.404', 409: 'srv.generic.409', 422: 'srv.generic.422', 429: 'srv.generic.429' };

export function localizeServerError(detail: string, status: number): string {
  if (getLanguage() === 'id') return detail;
  const key = KNOWN[detail.trim()] || GENERIC[status] || (status >= 500 ? 'srv.generic.500' : '');
  return key ? translate(key as any) : detail;
}
