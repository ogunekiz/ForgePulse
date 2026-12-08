# ForgePulse — MES-to-ERP Entegrasyon Prototipi

**ForgePulse**, otomotiv ve plastik enjeksiyon/imalat hatlarındaki üretim verilerini gerçek zamanlı toplayan, hammadde lot izlenebilirliğini **IATF 16949** standartlarına göre veritabanı seviyesinde denetleyen ve müşteri siparişlerini (**OEM EDI Call-Off**) **Odoo 17.0 ERP** üzerindeki anlık stoklarla karşılaştıran uçtan uca bir Proof of Concept (PoC) entegrasyon platformudur.

---

## Temel Özellikler ve Mimari Akış

1. **Canlı IIoT Telemetri & OEE Hesaplama:**
   - Makine simülatörü (`MachineSimulatorWorker`), **Eclipse Mosquitto (MQTT)** broker üzerinden çevrim süresi, kalıp sıcaklığı, sağlam/hurda adet ve duruş sinyalleri yayınlar.
   - Arka plan tüketicisi (`TelemetryOeeWorker`) verileri **MS SQL Server**'a kaydeder, T-SQL prosedürü ile **Kullanılabilirlik × Performans × Kalite (OEE)** skorunu hesaplar ve **SignalR** aracılığıyla operatör ekranını anlık günceller.
2. **IATF 16949 Lot Kalite Kapısı (Poka-Yoke):**
   - Yeni üretim partisi başlatılırken hammadde lotunun kalite durumu (`APPROVED` / `PENDING`) MS SQL Server üzerindeki `sp_StartProductionWithQualityGate` prosedürü tarafından kontrol edilir. Onaysız lotlarla üretim başlatılması veritabanı seviyesinde engellenir.
3. **Odoo 17.0 ERP & OEM EDI Stok Sapma Kontrolü:**
   - `.NET 9.0` servisi, **JSON-RPC** üzerinden Odoo 17.0 üzerindeki açık üretim emirlerini (`mrp.production`) ve anlık ürün stoklarını (`product.product`) okur.
   - Müşteriden gelen EDI Call-Off talepleri Odoo stoğu ile kıyaslanır; stok açığı oluştuğunda `SHORTAGE_ALERT` üretilir.
4. **Saha Operatör ve ERP/EDI Kontrol Paneli:**
   - **React 19 + TypeScript** ile geliştirilen arayüz; canlı OEE kartları, tek tıkla duruş nedeni girişi, lot kalite kapısı kontrolü ve Odoo/EDI stok sapma takibini iki sekmeli yapıda sunar.

---

## Teknoloji Yığını

| Katman | Teknolojiler |
| :--- | :--- |
| **Backend & API** | .NET 9.0 Web API, Dapper, Scalar OpenAPI, SignalR, MQTTnet |
| **ERP Entegrasyonu** | Odoo 17.0 Community (JSON-RPC API: `mrp.production`, `product.product`) |
| **Veritabanı** | Microsoft SQL Server (MES & T-SQL Stored Procedures), PostgreSQL (Odoo DB) |
| **Mesajlaşma & IIoT** | Eclipse Mosquitto (MQTT), RabbitMQ |
| **Frontend** | React 19, TypeScript, Vite |
| **Altyapı** | Docker & Docker Compose (CPU/RAM limitli, çakışmasız izole port yapısı) |

---

## Kurulum ve Çalıştırma Adımları

### 1. Docker Altyapısını Başlatma
Proje kök dizininde `docker-compose.yml` ile MS SQL Server, Odoo 17.0, PostgreSQL, Mosquitto MQTT ve RabbitMQ konteynerlerini ayağa kaldırın:

```bash
docker compose up -d
```
Varsayılan servis portları (yerel port çakışmalarını önlemek için offset uygulanmıştır):

MS SQL Server: localhost,11433

Odoo 17.0 Web UI: http://localhost:18069

Mosquitto MQTT: localhost:11883

RabbitMQ Management: http://localhost:15672

<img width="1693" height="428" alt="docker" src="https://github.com/user-attachments/assets/ab15748f-471d-4d15-9816-e49e36612b22" />

### 2. Veritabanı Şeması ve Stored Procedure Kurulumu (init/ Klasörü)

ForgePulseDb veritabanı tablolarının, başlangıç lot kayıtlarının (LOT-2026-PP01, LOT-2026-PP02) ve OEE / Kalite Kapısı prosedürlerinin oluşturulması için init/ klasörü altındaki SQL betiklerini sırasıyla çalıştırın:

init/01_schema.sql — Tablolar (ProductionBatches, RawMaterialLots, MachineTelemetry, MachineDowntimes, EdiCallOffs) ve başlangıç seed verileri.

init/02_procedures.sql (veya klasördeki ilgili T-SQL prosedür dosyaları) — sp_CalculateMachineOee ve sp_StartProductionWithQualityGate stored procedure tanımları.

`Not: Konteyner ilk ayağa kalktığında otomatik init tetiklenmediyse, SSMS / Azure Data Studio veya sqlcmd üzerinden localhost,11433 sunucusuna bağlanarak init/ klasöründeki .sql dosyalarını sırayla çalıştırın.`

### 3. Odoo 17.0 ERP Hazırlığı

Tarayıcıda http://localhost:18069 adresine giderek veritabanı oluşturun ve Manufacturing (mrp) uygulamasını kurun.

Products menüsünde Internal Reference değeri OEM-BUMPER-CLIP-A1 olan bir ürün oluşturun ve Update Quantity ile başlangıç stoğu (örn. 500 adet) girin.

Manufacturing Orders menüsünden bu ürün için bir üretim emri oluşturup Confirm durumuna getirin.

<img width="1916" height="438" alt="odoo" src="https://github.com/user-attachments/assets/20a7bf34-cd64-487a-b007-e8c5896afda4" />

### 4. Backend API (.NET 9.0) Başlatma

ForgePulse.Api/appsettings.json dosyasındaki MS SQL bağlantı dizesi ve Odoo JSON-RPC kimlik bilgilerinin yerel ortamınızla eşleştiğini doğrulayın.

Visual Studio 2022 ile ForgePulse.sln dosyasını açıp ForgePulse.Api projesini başlatın (veya terminalden dotnet run çalıştırın).

API dokümantasyonu için https://localhost:7001/scalar/v1 adresini kullanabilirsiniz.

<img width="1798" height="956" alt="api" src="https://github.com/user-attachments/assets/141b7282-b59f-4801-b375-783b6076ea7b" />

### 5. Frontend Operatör Paneli (React 19) Başlatma

```
cd frontend/forgepulse-ui
npm install
npm run dev
```
Arayüz http://localhost:5173 adresinde açılacaktır.

<img width="1126" height="769" alt="dashboard" src="https://github.com/user-attachments/assets/fb4c3120-ae57-44a2-a289-93455e1e75d8" />

### Doğrulama Senaryoları

Canlı OEE Akışı: Sağ üstte SignalR Bağlı rozeti aktifken makine simülatörünün her 4 saniyede bir ürettiği çevrim verilerinin OEE kartlarını güncellediğini gözlemleyin.

Kalite Kapısı Engeli: LOT-2026-PP02 (onaysız lot) seçilerek parti başlatılmaya çalışıldığında veritabanı prosedürünün işlemi reddettiğini; LOT-2026-PP01 ile partinin başarıyla başlatıldığını doğrulayın.

EDI Stok Sapma Kontrolü: İkinci sekmede Odoo üretim emirlerini listeleyin; mevcut Odoo stoğundan yüksek bir EDI Call-Off talebi göndererek SHORTAGE_ALERT uyarısının oluştuğunu test edin.
