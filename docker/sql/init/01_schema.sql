CREATE DATABASE ForgePulseDb;
GO
USE ForgePulseDb;
GO

-- 1. Hammadde Lotları (IATF 16949 Giriş Kalite Kontrolü)
CREATE TABLE RawMaterialLots (
    LotId INT IDENTITY(1,1) PRIMARY KEY,
    LotNumber NVARCHAR(50) NOT NULL UNIQUE,
    MaterialCode NVARCHAR(50) NOT NULL,          -- Örn: PP-TD20-BLK (Polipropilen Granül)
    SupplierName NVARCHAR(100) NOT NULL,
    ReceivedQuantity DECIMAL(18,2) NOT NULL,
    RemainingQuantity DECIMAL(18,2) NOT NULL,
    QualityStatus NVARCHAR(20) NOT NULL DEFAULT 'PENDING', -- APPROVED, REJECTED, PENDING
    ReceivedAt DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME()
);
GO

-- 2. Üretim Partileri / İş Emirleri (Odoo mrp.production ile eşleşir)
CREATE TABLE ProductionBatches (
    BatchId INT IDENTITY(1,1) PRIMARY KEY,
    BatchCode NVARCHAR(50) NOT NULL UNIQUE,
    OdooMoId INT NULL,                           -- Odoo mrp.production ID
    MachineCode NVARCHAR(30) NOT NULL,           -- Örn: INJ-LINE-01
    ProductCode NVARCHAR(50) NOT NULL,           -- Örn: OEM-BUMPER-CLIP-A1
    RawMaterialLotId INT NOT NULL FOREIGN KEY REFERENCES RawMaterialLots(LotId),
    TargetQuantity INT NOT NULL,
    ProducedQuantity INT NOT NULL DEFAULT 0,
    ScrapQuantity INT NOT NULL DEFAULT 0,
    IdealCycleTimeSec DECIMAL(10,2) NOT NULL,    -- Örn: 12.5 saniye
    Status NVARCHAR(20) NOT NULL DEFAULT 'RUNNING', -- RUNNING, COMPLETED, HALTED
    SyncedToOdoo BIT NOT NULL DEFAULT 0,
    StartedAt DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
    CompletedAt DATETIME2 NULL
);
CREATE NONCLUSTERED INDEX IX_ProductionBatches_Machine_Status ON ProductionBatches(MachineCode, Status);
GO

-- 3. Makine Telemetri ve OEE Logları (Zaman Serisi)
CREATE TABLE MachineTelemetry (
    TelemetryId BIGINT IDENTITY(1,1) PRIMARY KEY,
    MachineCode NVARCHAR(30) NOT NULL,
    BatchId INT NULL FOREIGN KEY REFERENCES ProductionBatches(BatchId),
    MachineState NVARCHAR(20) NOT NULL,          -- RUNNING, IDLE, DOWNTIME
    ActualCycleTimeSec DECIMAL(10,2) NOT NULL,
    MoldTemperatureC DECIMAL(6,2) NOT NULL,
    IsScrap BIT NOT NULL DEFAULT 0,
    RecordedAt DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME()
);
CREATE NONCLUSTERED INDEX IX_MachineTelemetry_Machine_Time ON MachineTelemetry(MachineCode, RecordedAt DESC) INCLUDE (MachineState, ActualCycleTimeSec, IsScrap);
GO

-- 4. Duruş Kayıtları (Operatör Neden Girişi)
CREATE TABLE MachineDowntimes (
    DowntimeId INT IDENTITY(1,1) PRIMARY KEY,
    MachineCode NVARCHAR(30) NOT NULL,
    BatchId INT NULL FOREIGN KEY REFERENCES ProductionBatches(BatchId),
    ReasonCode NVARCHAR(30) NOT NULL DEFAULT 'UNASSIGNED', -- MOLD_CHANGE, MATERIAL_WAIT, MECHANICAL_FAULT
    Description NVARCHAR(250) NULL,
    StartedAt DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
    EndedAt DATETIME2 NULL
);
GO

-- 5. OEM EDI Call-Off Siparişleri ve Stok Sapma Kayıtları
CREATE TABLE EdiCallOffs (
    EdiId INT IDENTITY(1,1) PRIMARY KEY,
    EdiReferenceNo NVARCHAR(60) NOT NULL UNIQUE,
    CustomerCode NVARCHAR(50) NOT NULL,          -- Örn: TOFAS-OEM, RENAULT-OEM
    ProductCode NVARCHAR(50) NOT NULL,
    RequestedQuantity INT NOT NULL,
    OdooAvailableStock INT NOT NULL,
    VarianceQuantity AS (OdooAvailableStock - RequestedQuantity), -- Computed Column
    DeliveryDate DATE NOT NULL,
    Status NVARCHAR(20) NOT NULL DEFAULT 'RECEIVED', -- RECEIVED, SHORTAGE_ALERT, ASN_SENT
    RawEdiPayload NVARCHAR(MAX) NOT NULL,
    CreatedAt DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME()
);
GO