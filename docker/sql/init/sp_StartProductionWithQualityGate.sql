CREATE OR ALTER PROCEDURE sp_StartProductionWithQualityGate
    @BatchCode NVARCHAR(50),
    @OdooMoId INT = NULL,
    @MachineCode NVARCHAR(30),
    @ProductCode NVARCHAR(50),
    @LotNumber NVARCHAR(50),
    @TargetQuantity INT,
    @IdealCycleTimeSec DECIMAL(10,2)
AS
BEGIN
    SET NOCOUNT ON;

    DECLARE @LotId INT, @QualityStatus NVARCHAR(20), @RemainingQty DECIMAL(18,2);

    SELECT @LotId = LotId, @QualityStatus = QualityStatus, @RemainingQty = RemainingQuantity
    FROM RawMaterialLots
    WHERE LotNumber = @LotNumber;

    IF @LotId IS NULL
        THROW 50001, 'HATA: Hammadde lotu bulunamadi.', 1;

    IF @QualityStatus <> 'APPROVED'
        THROW 50002, 'IATF 16949 KALITE KAPISI KILIDI: Onaylanmamis (PENDING/REJECTED) lot ile uretim baslatilamaz!', 1;

    IF @RemainingQty <= 0
        THROW 50003, 'HATA: Secilen lottaki hammadde bakiyesi tukenmis.', 1;

    INSERT INTO ProductionBatches (BatchCode, OdooMoId, MachineCode, ProductCode, RawMaterialLotId, TargetQuantity, IdealCycleTimeSec)
    VALUES (@BatchCode, @OdooMoId, @MachineCode, @ProductCode, @LotId, @TargetQuantity, @IdealCycleTimeSec);

    SELECT SCOPE_IDENTITY() AS CreatedBatchId;
END;
GO