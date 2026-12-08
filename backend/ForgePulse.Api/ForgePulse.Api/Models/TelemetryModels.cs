namespace ForgePulse.Api.Models;

public sealed record MachineTelemetryPayload(
		string MachineCode,
		string MachineState,       // RUNNING, DOWNTIME
		decimal ActualCycleTimeSec,
		decimal MoldTemperatureC,
		bool IsScrap,
		DateTime RecordedAtUtc
);

public sealed record LiveOeeDto(
		string MachineCode,
		int TotalCycles,
		int GoodParts,
		int ScrapParts,
		decimal AvailabilityPct,
		decimal PerformancePct,
		decimal QualityPct,
		decimal OeePct,
		DateTime UpdatedAtUtc
);