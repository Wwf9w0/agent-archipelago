<div align="center">

# 🏝️ Agent Bahçesi

**Claude Code oturumlarını ve alt agent'larını canlı bir 3B takımada olarak izleyin.**

Her proje bir ada, her agent bir hayvan. Kim çalışıyor, kim sizi bekliyor, kim işini bitirdi: tek bakışta.

![Node.js ≥ 20](https://img.shields.io/badge/node-%E2%89%A5%2020-3c873a?logo=node.js&logoColor=white)
![Bağımlılık yok](https://img.shields.io/badge/ba%C4%9F%C4%B1ml%C4%B1l%C4%B1k-yok-2ea44f)
![Yerel çalışır](https://img.shields.io/badge/veri-yaln%C4%B1zca%20yerel-0a7ea4)
![Lisans MIT](https://img.shields.io/badge/lisans-MIT-blue)

<img src="docs/screenshot.jpg" alt="Agent Bahçesi: solda durumlarına göre sıralı projeler, ortada agent'ların hayvan olarak çalıştığı ada" width="900">

</div>

---

## İçindekiler

- [Neden?](#neden)
- [Hızlı başlangıç](#hızlı-başlangıç)
- [Kurulumu Claude'a yaptırın](#kurulumu-claudea-yaptırın)
- [Nasıl çalışır](#nasıl-çalışır)
- [Arayüzü okumak](#arayüzü-okumak)
- [Komutlar](#komutlar)
- [Yapılandırma](#yapılandırma)
- [Başka agent'ları bağlamak](#başka-agentları-bağlamak)
- [Gizlilik ve güvenlik](#gizlilik-ve-güvenlik)
- [Sorun giderme](#sorun-giderme)
- [Kaldırma](#kaldırma)
- [Geliştirme](#geliştirme)
- [Lisans](#lisans)

## Neden?

Aynı anda birkaç Claude Code oturumu açıp her birine alt agent'lar çalıştırdığınızda, hangisinin iş yaptığını, hangisinin onayınızı beklediğini ve hangisinin çoktan bittiğini takip etmek zorlaşır. Agent Bahçesi bütün oturumlarınızı tek bir pencerede, canlı olarak gösterir:

- **Tek bakışta durum.** Soldaki listede projeler renkle ayrılır ve kendiliğinden sıralanır: 🟢 çalışanlar en üstte, 🔴 onayınızı bekleyenler ortada, ⚪ duranlar en altta.
- **Projenin kendi ikonu.** iOS, Android, Flutter, Expo, Godot ya da web projenizin uygulama ikonu bulunup listede gösterilir.
- **Yalnızca güncel durum.** Bitmiş ya da yarıda kalmış eski agent'lar gizlenir; istenirse tek tıkla geri açılır.
- **Ayrıntı bir tık uzakta.** Bir hayvana tıklayınca o agent'ın görevi, kullandığı araçlar, etkinlik grafiği ve zaman çizelgesi açılır.
- **Sizi bekleyeni kaçırmayın.** Onay bekleyen agent'ın sorusu başının üstünde kalır; isterseniz masaüstü bildirimi ve ses de alırsınız.
- **Kurulumu kolay, bağımlılığı yok.** `npm install` gerekmez. three.js ve Rapier projenin içinde gelir, internet bağlantısı gerekmez.

## Hızlı başlangıç

**Gereksinimler:** [Node.js](https://nodejs.org) 20 ya da üstü, [Claude Code](https://claude.com/claude-code), WebGL 2 destekleyen güncel bir tarayıcı. macOS ve Linux'ta çalışır.

```bash
git clone <repo-adresi> agent-bahcesi
cd agent-bahcesi
node setup.mjs
```

Hepsi bu. `setup.mjs` şunları yapar:

1. `~/.claude/settings.json` dosyasının yedeğini alır.
2. Claude Code'a, her olayda panele haber veren küçük bir hook ekler. Diğer ayarlarınıza ve hook'larınıza dokunmaz; tekrar çalıştırmak aynı hook'u ikinci kez eklemez.
3. Sunucuyu arka planda başlatır.

Ardından **<http://127.0.0.1:4777>** adresini açın. Bundan sonra açtığınız her Claude Code oturumu panele kendiliğinden düşer.

> [!TIP]
> Kurulumdan önce açık olan oturumlar için Claude Code içinde `/hooks` menüsünü bir kez açıp kapatmanız yeterli.

**Önce denemek mi istiyorsunuz?** Hook kurmadan sahte bir ekiple arayüzü görün:

```bash
node server.mjs      # bir terminalde
node demo.mjs        # başka bir terminalde: ~45 saniyelik örnek bir oturum oynatır
```

## Kurulumu Claude'a yaptırın

Projeyi indirdikten sonra kurulumu Claude Code'a da yaptırabilirsiniz. Aşağıdaki istemi bir Claude Code oturumuna yapıştırın; `<KLASÖR>` yerine projeyi indirdiğiniz yolu yazın:

```text
<KLASÖR> klasöründe "Agent Bahçesi" adında bir proje var. Bu proje, bu bilgisayarda çalışan
Claude Code oturumlarını ve alt agent'larını canlı bir arayüzde gösteriyor.

Sen dahil bu makinede açılan bütün Claude Code oturumlarını ve alt agent'larını bu arayüze bağla;
her oturumun verisi panele kendiliğinden aksın.

1. Önce projedeki README.md ve setup.mjs dosyalarını oku; neyi değiştireceğini bana kısaca söyle.
2. Kurulumu `node setup.mjs` ile yap. Bu komut ~/.claude/settings.json dosyasına hook'ları ekler ve
   önce yedek alır. Oradaki diğer ayarlara ve hook'lara dokunma; aynı hook'u iki kez ekleme.
3. `node server.mjs status` ile sunucunun çalıştığını doğrula ve http://127.0.0.1:4777 adresini aç.
4. Kendi oturumunun panelde göründüğünü kontrol et. Hook'lar açık oturumlarda /hooks menüsü
   bir kez açılıp kapatılınca devreye girer.
5. Sonunda neyi değiştirdiğini, yedeğin nerede olduğunu ve kurulumu nasıl geri alacağımı özetle.
```

## Nasıl çalışır

```mermaid
flowchart LR
    A["Claude Code<br/>oturumları ve alt agent'lar"] -- "hook olayları<br/>(eşzamansız)" --> B["claude-hook.mjs"]
    B -- "satır ekler" --> C[("data/events/<br/>&lt;oturum&gt;.ndjson")]
    C -- "izler" --> D["server.mjs<br/>127.0.0.1:4777"]
    D -- "SSE ile canlı akış" --> E["Tarayıcı<br/>3B takımada"]
```

1. **Hook:** Claude Code her olayda (istem, araç kullanımı, alt agent başlangıcı/bitişi, bildirim, oturum sonu…) `claude-hook.mjs` dosyasını çalıştırır. Hook **eşzamansız** çalışır, Claude'u hiçbir zaman bekletmez ya da engellemez; bir sorun olursa sessizce çıkar.
2. **Kayıt:** Her oturum kendi `data/events/<oturum>.ndjson` dosyasına tek satırlık JSON olaylar ekler. Oturumlar birbirinin dosyasına yazmadığı için çakışma olmaz.
3. **Sunucu:** `server.mjs` bu dosyaları izler, olayları birleştirip tarayıcıya [Server-Sent Events](https://developer.mozilla.org/docs/Web/API/Server-sent_events) ile akıtır. Sunucu kapalıysa ilk hook onu kendiliğinden başlatır.
4. **Arayüz:** `public/` altındaki sayfa durumu three.js ile çizer; fizik için Rapier kullanır.

Sunucu sıfır bağımlılıklıdır; yalnızca Node.js'in kendi modüllerini kullanır.

## Arayüzü okumak

### Projeler (sol liste)

| Renk | Anlamı | Sıra |
| :--: | --- | --- |
| 🟢 Yeşil | En az bir agent çalışıyor ya da düşünüyor | En üstte |
| 🔴 Kırmızı | Bir agent onayınızı bekliyor ya da hata verdi | Ortada |
| ⚪ Gri | Projede çalışan agent yok | En altta |

Durum değişince proje kayarak yeni grubuna geçer. Durum renkle birlikte yazıyla da gösterilir ("Çalışıyor / Bekliyor / Durdu"). Her satırda projenin uygulama ikonu yer alır; ikonu olmayan proje baş harfli bir avatar alır.

### Agent'lar (ada)

| Hayvanın üstünde | Durum |
| --- | --- |
| Dönen araç küpü | Çalışıyor |
| Yörüngede küreler | Düşünüyor |
| Pembe ünlem ve ışık sütunu | Sizi bekliyor |
| zZz | Boşta |
| Yıldız | Bitti |
| Kırmızı duman | Hata |

Ana agent taç, alt agent'lar renkli fular takar; ebeveynden çocuğa taş yollar uzanır. Kullanılan her araç adaya küçük bir kutu olarak düşer. Mesajlar konuşma balonunda görünür. Hayvanı sürükleyip fırlatabilirsiniz; denize düşerse yüzüp geri gelir.

**Yalnızca güncel durum gösterilir.** Biten alt agent'lar 90 saniye sonra, 30 dakikadır ses vermeyen alt agent'lar hemen gizlenir. Ana agent ve sizi bekleyenler her zaman görünür. Kayıtlar silinmez: agent listesinin altındaki **göster** bağlantısıyla ya da ⚙ Ayarlar › **Bitmiş agent'ları göster** ile geri açılır.

### Kısayollar

| Tuş | İşlev |
| --- | --- |
| `⌘K` / `Ctrl K` / `/` | Proje, agent ya da komut ara |
| `1`–`9` · `0` | Listedeki projeye git · tüm takımada |
| `[` `]` | Önceki / sonraki agent |
| `F` | Seçili olana odaklan |
| `N` | Işığı değiştir (gerçek saat, gündüz, gün batımı, gece) |
| `M` | Sesi aç / kapat |
| `?` | Yardım |
| `Esc` | Geri |

Seçiminiz adres çubuğunda (`#p=proje&a=agent`) saklanır; sayfayı yenileseniz de aynı yerde açılır.

## Komutlar

| Komut | Ne yapar |
| --- | --- |
| `node setup.mjs` | Hook'ları kurar ya da günceller, sunucuyu başlatır |
| `node setup.mjs --dry-run` | Değişiklik yapmadan ne yapılacağını gösterir |
| `node setup.mjs --uninstall` | Hook'ları kaldırır (diğer hook'larınıza dokunmaz) |
| `node server.mjs` | Sunucuyu ön planda başlatır (`Ctrl+C` ile durur) |
| `node server.mjs start -d` | Sunucuyu arka planda başlatır |
| `node server.mjs stop` | Arka plandaki sunucuyu durdurur |
| `node server.mjs restart` | Yeniden başlatır; güncellemeden sonra kullanın |
| `node server.mjs status` | Sunucu çalışıyor mu? |
| `node demo.mjs` | Sahte bir oturum oynatır |

Aynı komutlar `npm run setup`, `npm start`, `npm run stop`, `npm run restart`, `npm run status` ve `npm run demo` olarak da çalışır.

## Yapılandırma

| Ortam değişkeni | Varsayılan | Açıklama |
| --- | --- | --- |
| `AGENT_UI_PORT` | `4777` | Sunucunun portu (hook ve sunucuda aynı olmalı) |
| `AGENT_UI_DATA` | `./data` | Olay kayıtlarının ve ikon kopyalarının klasörü |
| `AGENT_UI_KEEP_DAYS` | `7` | Bundan eski oturum dosyaları açılışta yüklenmez (silinmez); `0` sınırsız |
| `AGENT_UI_OFF` | – | `1` ise hook hiçbir şey yazmaz (geçici olarak kapatmak için) |
| `CLAUDE_CONFIG_DIR` | `~/.claude` | `setup.mjs`'in düzenleyeceği Claude Code ayar klasörü |

Ayarlar paneli (⚙) ışık, kalite (Ultra / Yüksek / Düşük, varsayılan kare hızına göre otomatik), ses, masaüstü bildirimi, sinematik kamera ve bitmiş agent'ları göster seçeneklerini içerir; tercihler tarayıcıda saklanır. Adres parametreleri de çalışır: `?q=low`, `?light=night`.

## Başka agent'ları bağlamak

Panel Claude Code'a bağlı değildir; olay dosyasına yazabilen her araç kendini gösterebilir. En kolayı `report.mjs`:

```bash
node report.mjs init --name "Gece taraması"            # → session=gece-taramasi-1a2b
node report.mjs --session gece-taramasi-1a2b --agent tarayici --parent main \
    --name "Tarayıcı" --status working --tool Bash --msg "npm audit"
node report.mjs --session gece-taramasi-1a2b --agent tarayici --status done
```

Ya da doğrudan `data/events/<oturum>.ndjson` dosyasına satır ekleyin:

```json
{"ts":1765000000000,"session":"gece-taramasi","agent":"tarayici","parent":"main","name":"Tarayıcı","status":"working","tool":"Bash","msg":"npm audit","sessionName":"Gece taraması","cwd":"/yol/proje"}
```

Durumlar: `working`, `thinking`, `waiting`, `idle`, `done`, `error`. `cwd` verilirse proje ikonu oradan bulunur.

## Gizlilik ve güvenlik

- **Her şey yerelde kalır.** Sunucu yalnızca `127.0.0.1` üzerinde dinler; hiçbir veri dışarıya gönderilmez, telemetri yoktur.
- **Kayıtlarda istemleriniz bulunur.** `data/` klasöründe istemlerinizin ve araç özetlerinin kısaltılmış halleri durur. Klasör `.gitignore` içindedir; paylaşmadan önce kontrol edin. Arayüzdeki **Bitenleri temizle** ya da projenin yanındaki **×** kayıtları siler.
- **Tarayıcı korumaları.** Sunucu yalnızca `localhost` / `127.0.0.1` Host başlığını kabul eder (DNS rebinding'e karşı). Silme isteklerinde kaynak denetlenir, statik dosyalar `public/` dışına çıkamaz. Yanıtlar `nosniff`, `X-Frame-Options: DENY` ve `no-referrer` başlıklarıyla gelir.
- **İkonlar sınırlı okunur.** Yalnızca proje kökünün içindeki resim dosyaları okunur; küçük bir kopyası `data/icons/` altına konur.
- **Hook Claude'u etkilemez.** Hook eşzamansız çalışır, 5 saniyelik zaman aşımı vardır ve her hatada sessizce çıkar.

## Sorun giderme

<details>
<summary><b>Panel boş, oturumlarım görünmüyor</b></summary>

- `node server.mjs status` ile sunucuyu kontrol edin; gerekirse `node server.mjs start -d` ile başlatın.
- Kurulumdan önce açılmış oturumlarda Claude Code içinde `/hooks` menüsünü bir kez açıp kapatın ya da yeni bir oturum açın.
- `node setup.mjs --dry-run` hook'ların kurulu olup olmadığını gösterir.
- Hook `node` komutunu `PATH` üzerinde bulamıyorsa (örneğin nvm kullanıyorsanız) Node.js'in Claude Code'un başladığı kabukta erişilebilir olduğundan emin olun.
</details>

<details>
<summary><b>Güncellemeden sonra yeni özellikler görünmüyor</b></summary>

Node.js sunucu kodunu yalnızca açılışta okur: `node server.mjs restart`, ardından sayfayı yenileyin.
</details>

<details>
<summary><b>Port 4777 dolu</b></summary>

Başka bir port seçin: `AGENT_UI_PORT=5000 node server.mjs`. Hook'un da aynı portu kullanması için değişkeni kabuk profilinize ekleyin.
</details>

<details>
<summary><b>Arayüz yavaş</b></summary>

Kalite kare hızına göre kendiliğinden düşer. Elle seçmek için ⚙ Ayarlar › Kalite › Düşük ya da adres çubuğunda `?q=low` kullanın.
</details>

<details>
<summary><b>Proje ikonu yanlış ya da hiç yok</b></summary>

İkon şu sırayla aranır:

1. Ayar dosyalarında tanımlı ikon (`flutter_launcher_icons`, Expo `app.json`, Godot `project.godot`).
2. iOS/macOS `AppIcon.appiconset` ve Android `mipmap` ikonları.
3. Web manifest ve favicon.

Flutter'ın hazır şablon ikonları yalnızca başka ikon yoksa kullanılır. İkonu değiştirdiğinizde birkaç dakika içinde yenisi gelir.
</details>

## Kaldırma

```bash
node setup.mjs --uninstall   # hook'ları kaldırır, ayar dosyasının yedeğini alır
node server.mjs stop         # sunucuyu durdurur
```

Ardından klasörü silebilirsiniz. Kayıtlar yalnızca bu klasörün içindeki `data/` altında durur.

## Geliştirme

```bash
npm test     # hook, sunucu, ikon, kurulum ve sözdizimi testleri (node:test, bağımlılık yok)
```

```text
├── setup.mjs          Hook kurulumu / kaldırma
├── claude-hook.mjs    Claude Code hook köprüsü (olay → ndjson)
├── report.mjs         Başka araçlar için bildirim komutu
├── server.mjs         Dosya izleyici + SSE + statik sunucu + start/stop
├── icons.mjs          Proje ikonu bulma ve önbelleği
├── demo.mjs           Sahte oturum oynatıcı
├── public/            Arayüz (three.js, Rapier, post-processing, ses)
│   └── vendor/        Kütüphaneler (internet gerektirmez)
├── test/              node:test testleri
└── data/              Yerel kayıtlar (git'e girmez)
```

Her `push` ve pull request'te GitHub Actions testleri macOS ve Linux'ta, Node 20, 22 ve 24 ile koşar.

## Lisans

[MIT](LICENSE). Projenin içinde gelen kütüphaneler kendi lisanslarıyla dağıtılır: [three.js](https://threejs.org) (MIT, `public/vendor/LICENSE-three.txt`) ve [Rapier](https://rapier.rs) (Apache-2.0, `public/vendor/LICENSE-rapier.txt`).
