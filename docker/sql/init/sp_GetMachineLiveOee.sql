CREATE OR ALTER PROCEDURE sp_GetMachineLiveOee
    @MachineCode NVARCHAR(30)
AS
BEGIN
    SET NOCOUNT ON;

    DECLARE @Since DATETIME2 = DATEADD(HOUR, -1, SYSUTCDATETIME());

    SELECT 
        @MachineCode AS MachineCode,
        COUNT(*) AS TotalCycles,
        SUM(CASE WHEN IsScrap = 0 AND MachineState = 'RUNNING' THEN 1 ELSE 0 END) AS GoodParts,
        SUM(CASE WHEN IsScrap = 1 THEN 1 ELSE 0 END) AS ScrapParts,
        -- Kullanilabilirlik Orani (%)
        CAST(
            CASE WHEN COUNT(*) = 0 THEN 100.0
            ELSE (SUM(CASE WHEN MachineState = 'RUNNING' THEN 1.0 ELSE 0.0 END) / COUNT(*)) * 100.0
            END AS DECIMAL(5,2)
        ) AS AvailabilityPct,
        -- Performans Orani (%) - Ideal 12.5 sn varsayimi ile
        CAST(
            CASE WHEN AVG(NULLIF(ActualCycleTimeSec, 0)) IS NULL THEN 100.0
            ELSE (12.5 / AVG(NULLIF(ActualCycleTimeSec, 0))) * 100.0
            END AS DECIMAL(5,2)
        ) AS PerformancePct,
        -- Kalite Orani (%)
        CAST(
            CASE WHEN SUM(CASE WHEN MachineState = 'RUNNING' THEN 1 ELSE 0 END) = 0 THEN 100.0
            ELSE (SUM(CASE WHEN IsScrap = 0 AND MachineState = 'RUNNING' THEN 1.0 ELSE 0.0 END) / 
                  SUM(CASE WHEN MachineState = 'RUNNING' THEN 1.0 ELSE 0.0 END)) * 100.0
            END AS DECIMAL(5,2)
        ) AS QualityPct
    FROM MachineTelemetry
    WHERE MachineCode = @MachineCode AND RecordedAt >= @Since;
END;
GO