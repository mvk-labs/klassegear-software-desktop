# Klassegear Software Desktop

Windows desktop wrapper for **Klassegear Online Keyboard Driver & Config Tool** (`https://keyboard.klassegear.software/`) built with Electron — featuring full offline support, automatic WebHID single-device connection, Turkish locale, and persistent profile name protection.

> **TR:** `https://keyboard.klassegear.software/` web sürücüsünü internetsiz çalışabilen, tek cihazda otomatik bağlanan, Türkçe arayüzlü ve profil adlarını koruyan bağımsız bir Windows masaüstü uygulamasına dönüştüren Electron projesi.

---

## Kurulum / İndirme (Son Kullanıcılar İçin)

Geliştirici ortamı kurmadan doğrudan kullanmak için **[GitHub Releases (Son Sürüm)](https://github.com/mvk-labs/klassegear-software-desktop/releases/latest)** sayfasından istediğiniz `.exe` dosyasını indirin:

- **[Klassegear Software-Setup.exe](https://github.com/mvk-labs/klassegear-software-desktop/releases/latest/download/Klassegear.Software-Setup.exe)** — Klasik Windows kurulum dosyası (Başlat Menüsü ve Masaüstü kısayolu oluşturur).
- **[Klassegear Software-Portable.exe](https://github.com/mvk-labs/klassegear-software-desktop/releases/latest/download/Klassegear.Software-Portable.exe)** — Kurulum gerektirmeyen tek dosya taşınabilir sürüm.

### Özellikler
- **Tam Çevrimdışı Destek (`offline-site/`):** V2 arayüzü (`v2.html`, `boot.js`, `app.js`, `style.css`), `QK75CHEARGB` klavye haritası, dil dosyaları ve görseller yerel paket içinden sunulur. Klavye ayarları internet olmadan WebHID üzerinden çalışır *(yalnızca çevrimiçi firmware güncelleme kontrolü internet gerektirir)*.
- **Otomatik Bağlantı & Çoklu Cihaz Seçici:**
  - Bilgisayarda **1 adet** uyumlu cihaz varsa açılıştaki erişim ekranını otomatik geçip doğrudan bağlanır.
  - **2 veya daha fazla** cihaz bağlıysa koyu temalı cihaz seçici penceresi (`picker.html`) açılır.
- **Tek Arayüz:** Gereksiz sürüm değiştirme butonu (`version-switch`) gizlenmiştir.
- **Kalıcı Profil Adı Koruması:** Profil adlarını `userData/profile-names.json` içinde yedekler ve beklenmedik sıfırlamalara karşı geri yükler.

> **Antivirüs Notu:** İmzasız özel derleme `.exe` dosyaları Windows Defender veya Kaspersky gibi yazılımlarda davranışsal uyarı (false positive) tetikleyebilir. Kaynak kodların tamamı bu depoda açıktır; dilerseniz kendiniz inceleyip aşağıdaki adımlarla derleyebilirsiniz.

---

## Kaynak Koddan Çalıştırma ve Derleme (Geliştiriciler İçin)

Gereksinim: **Node.js 20+**

```bash
npm install
npm start
```

Windows kurulum (`Setup.exe`) ve taşınabilir (`Portable.exe`) paketlerini üretmek için:

```bash
npm run dist:win
```

---

## Sorumluluk Reddi / Disclaimer

Bu proje resmi bir Klassegear ürünü değildir. Gömülü web arayüzü ve klavye yapılandırma dosyaları `keyboard.klassegear.software` kaynağından alınmıştır; tüm hakları ilgili sahiplerine aittir.
