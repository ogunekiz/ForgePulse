using System.Data;
using Dapper;
using ForgePulse.Api.Models;
using ForgePulse.Api.Services;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.SqlClient;

namespace ForgePulse.Api.Controllers;

[ApiController]
[Route("api/[controller]")]
public sealed class ForgePulseController(
		IConfiguration configuration,
		OdooErpService odooService) : ControllerBase
{
	private readonly string _connStr = configuration.GetConnectionString("SqlServer")
			?? throw new InvalidOperationException("SqlServer connection string eksik.");

	public sealed record StartProductionRequest(
			string BatchCode,
			int? OdooMoId,
			string MachineCode,
			string ProductCode,
			string LotNumber,
			int TargetQuantity,
			decimal IdealCycleTimeSec
	);

	public sealed record LogDowntimeRequest(
			string MachineCode,
			int? BatchId,
			string ReasonCode,
			string? Description
	);

	public sealed record EdiCallOffRequest(
			string EdiReferenceNo,
			string CustomerCode,
			string ProductCode,
			int RequestedQuantity,
			DateOnly DeliveryDate,
			string RawEdiPayload
	);

	public sealed record SyncOdooQtyRequest(
			int OdooMoId,
			decimal QtyProducing
	);

	[HttpPost("production/start")]
	public async Task<IActionResult> StartProduction([FromBody] StartProductionRequest req, CancellationToken ct)
	{
		try
		{
			await using var conn = new SqlConnection(_connStr);
			var batchId = await conn.ExecuteScalarAsync<decimal?>(
					new CommandDefinition(
							"sp_StartProductionWithQualityGate",
							new
							{
								req.BatchCode,
								req.OdooMoId,
								req.MachineCode,
								req.ProductCode,
								req.LotNumber,
								req.TargetQuantity,
								req.IdealCycleTimeSec
							},
							commandType: CommandType.StoredProcedure,
							cancellationToken: ct));

			return Ok(new { BatchId = batchId, Message = "Üretim partisi kalite kapısından geçti ve başlatıldı." });
		}
		catch (SqlException ex)
		{
			return BadRequest(new { Error = ex.Message });
		}
	}

	[HttpGet("oee/{machineCode}")]
	public async Task<IActionResult> GetLiveOee(string machineCode, CancellationToken ct)
	{
		await using var conn = new SqlConnection(_connStr);
		var row = await conn.QueryFirstOrDefaultAsync<dynamic>(
				new CommandDefinition(
						"sp_GetMachineLiveOee",
						new { MachineCode = machineCode },
						commandType: CommandType.StoredProcedure,
						cancellationToken: ct));

		if (row is null)
			return NotFound();

		decimal avail = row.AvailabilityPct ?? 0m;
		decimal perf = row.PerformancePct ?? 0m;
		decimal qual = row.QualityPct ?? 0m;
		decimal oee = Math.Round((avail * perf * qual) / 10000m, 2);

		return Ok(new LiveOeeDto(
				MachineCode: machineCode,
				TotalCycles: (int)(row.TotalCycles ?? 0),
				GoodParts: (int)(row.GoodParts ?? 0),
				ScrapParts: (int)(row.ScrapParts ?? 0),
				AvailabilityPct: avail,
				PerformancePct: perf,
				QualityPct: qual,
				OeePct: oee,
				UpdatedAtUtc: DateTime.UtcNow
		));
	}

	[HttpPost("downtime")]
	public async Task<IActionResult> LogDowntime([FromBody] LogDowntimeRequest req, CancellationToken ct)
	{
		await using var conn = new SqlConnection(_connStr);
		const string sql = """
            INSERT INTO MachineDowntimes (MachineCode, BatchId, ReasonCode, Description)
            VALUES (@MachineCode, @BatchId, @ReasonCode, @Description);
            SELECT CAST(SCOPE_IDENTITY() AS INT);
            """;

		var id = await conn.ExecuteScalarAsync<int>(new CommandDefinition(sql, req, cancellationToken: ct));
		return Ok(new { DowntimeId = id, Message = "Duruş nedeni kaydedildi." });
	}

	[HttpPost("edi/call-off")]
	public async Task<IActionResult> ProcessEdiCallOff([FromBody] EdiCallOffRequest req, CancellationToken ct)
	{
		var odooStock = await odooService.GetProductAvailableQtyAsync(req.ProductCode, ct);
		var availableInt = (int)Math.Floor(odooStock);
		var status = availableInt >= req.RequestedQuantity ? "READY_FOR_DISPATCH" : "SHORTAGE_ALERT";

		await using var conn = new SqlConnection(_connStr);
		const string sql = """
            INSERT INTO EdiCallOffs
                (EdiReferenceNo, CustomerCode, ProductCode, RequestedQuantity, OdooAvailableStock, DeliveryDate, Status, RawEdiPayload)
            VALUES
                (@EdiReferenceNo, @CustomerCode, @ProductCode, @RequestedQuantity, @OdooAvailableStock, @DeliveryDate, @Status, @RawEdiPayload);
            SELECT CAST(SCOPE_IDENTITY() AS INT);
            """;

		int id;
		try
		{
			id = await conn.ExecuteScalarAsync<int>(new CommandDefinition(sql, new
			{
				req.EdiReferenceNo,
				req.CustomerCode,
				req.ProductCode,
				req.RequestedQuantity,
				OdooAvailableStock = availableInt,
				DeliveryDate = req.DeliveryDate.ToDateTime(TimeOnly.MinValue),
				Status = status,
				req.RawEdiPayload
			}, cancellationToken: ct));
		}
		catch (SqlException ex) when (ex.Number is 2601 or 2627)
		{
			return Conflict(new { error = $"'{req.EdiReferenceNo}' referanslı EDI kaydı zaten mevcut. Yeni bir referans numarası kullanın." });
		}

		//var id = await conn.ExecuteScalarAsync<int>(new CommandDefinition(sql, new
		//{
		//	req.EdiReferenceNo,
		//	req.CustomerCode,
		//	req.ProductCode,
		//	req.RequestedQuantity,
		//	OdooAvailableStock = availableInt,
		//	DeliveryDate = req.DeliveryDate.ToDateTime(TimeOnly.MinValue),
		//	Status = status,
		//	req.RawEdiPayload
		//}, cancellationToken: ct));

		return Ok(new
		{
			EdiId = id,
			req.ProductCode,
			req.RequestedQuantity,
			OdooAvailableStock = availableInt,
			Variance = availableInt - req.RequestedQuantity,
			Status = status
		});
	}

	[HttpGet("odoo/orders")]
	public async Task<IActionResult> GetOdooOrders(CancellationToken ct)
	{
		var orders = await odooService.GetOpenProductionOrdersAsync(ct);
		return Ok(orders);
	}

	[HttpPost("odoo/sync-qty")]
	public async Task<IActionResult> SyncOdooQty([FromBody] SyncOdooQtyRequest req, CancellationToken ct)
	{
		var updated = await odooService.UpdateProductionQtyAsync(req.OdooMoId, req.QtyProducing, ct);
		return updated
				? Ok(new { Message = "Odoo üretim miktarı güncellendi." })
				: BadRequest(new { Error = "Odoo üretim emri güncellenemedi." });
	}

	[HttpGet("edi/call-offs")]
	public async Task<IActionResult> GetEdiCallOffs(CancellationToken ct)
	{
		await using var conn = new SqlConnection(_connStr);
		const string sql = """
            SELECT TOP 25
                EdiId,
                EdiReferenceNo,
                CustomerCode,
                ProductCode,
                RequestedQuantity,
                OdooAvailableStock,
                VarianceQuantity,
                DeliveryDate,
                Status,
                CreatedAt
            FROM EdiCallOffs
            ORDER BY EdiId DESC;
            """;

		var rows = await conn.QueryAsync(new CommandDefinition(sql, cancellationToken: ct));
		return Ok(rows);
	}

	[HttpGet("production/next-batch-code")]
	public async Task<IActionResult> GetNextBatchCode(CancellationToken ct)
	{
		await using var conn = new SqlConnection(_connStr);
		const string sql = """
            SELECT TOP 1 BatchCode
            FROM ProductionBatches
            ORDER BY BatchId DESC;
            """;

		var lastCode = await conn.ExecuteScalarAsync<string?>(
				new CommandDefinition(sql, cancellationToken: ct));

		var nextCode = BuildNextSequentialCode(lastCode, fallback: "BATCH-001", padWidth: 3);
		return Ok(new { nextBatchCode = nextCode, lastBatchCode = lastCode });
	}

	[HttpGet("edi/next-reference")]
	public async Task<IActionResult> GetNextEdiReference(CancellationToken ct)
	{
		await using var conn = new SqlConnection(_connStr);
		const string sql = """
            SELECT TOP 1 EdiReferenceNo
            FROM EdiCallOffs
            ORDER BY EdiId DESC;
            """;

		var lastRef = await conn.ExecuteScalarAsync<string?>(
				new CommandDefinition(sql, cancellationToken: ct));

		var nextRef = BuildNextSequentialCode(lastRef, fallback: "DELFOR-2026-9901", padWidth: 4);
		return Ok(new { nextEdiReference = nextRef, lastEdiReference = lastRef });
	}

	private static string BuildNextSequentialCode(string? current, string fallback, int padWidth)
	{
		if (string.IsNullOrWhiteSpace(current))
			return fallback;

		var match = System.Text.RegularExpressions.Regex.Match(current, @"(\d+)$");
		if (!match.Success || !long.TryParse(match.Value, out var num))
			return fallback;

		var nextNum = num + 1;
		var prefix = current[..match.Index];
		var formattedNum = nextNum.ToString().PadLeft(Math.Max(padWidth, match.Value.Length), '0');
		return $"{prefix}{formattedNum}";
	}
}