using Dapper;
using ForgePulse.Api.Hubs;
using ForgePulse.Api.Models;
using Microsoft.AspNetCore.SignalR;
using Microsoft.Data.SqlClient;
using MQTTnet;
using System.Data;
using System.Text;
using System.Text.Json;

namespace ForgePulse.Api.Workers;

public sealed class TelemetryOeeWorker(
		IConfiguration configuration,
		IHubContext<OeeHub> hubContext,
		ILogger<TelemetryOeeWorker> logger) : BackgroundService
{
	private readonly string _connStr = configuration.GetConnectionString("SqlServer")
					?? throw new InvalidOperationException("SqlServer connection string eksik.");
	private readonly string _host = configuration["Mqtt:Host"] ?? "localhost";
	private readonly int _port = int.TryParse(configuration["Mqtt:Port"], out var p) ? p : 11883;
	private readonly string _topic = configuration["Mqtt:TelemetryTopic"] ?? "forgepulse/telemetry/line-01";

	protected override async Task ExecuteAsync(CancellationToken stoppingToken)
	{
		var factory = new MqttClientFactory();
		using var client = factory.CreateMqttClient();

		client.ApplicationMessageReceivedAsync += async args =>
		{
			try
			{
				var rawJson = Encoding.UTF8.GetString(args.ApplicationMessage.Payload);
				var payload = JsonSerializer.Deserialize<MachineTelemetryPayload>(rawJson);
				if (payload is null)
					return;

				await ProcessTelemetryAsync(payload, stoppingToken);
			}
			catch (Exception ex)
			{
				logger.LogError(ex, "Telemetri mesajı işlenirken hata oluştu.");
			}
		};

		var options = new MqttClientOptionsBuilder()
				.WithTcpServer(_host, _port)
				.WithClientId($"forgepulse-worker-{Guid.NewGuid():N}")
				.Build();

		while (!stoppingToken.IsCancellationRequested)
		{
			try
			{
				if (!client.IsConnected)
				{
					await client.ConnectAsync(options, stoppingToken);
					await client.SubscribeAsync(_topic, cancellationToken: stoppingToken);
					logger.LogInformation("MQTT {Topic} konusuna abone olundu.", _topic);
				}

				await Task.Delay(TimeSpan.FromSeconds(5), stoppingToken);
			}
			catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
			{
				break;
			}
			catch (Exception ex)
			{
				logger.LogWarning(ex, "MQTT dinleyici bağlantı hatası, tekrar denenecek.");
				await Task.Delay(TimeSpan.FromSeconds(5), stoppingToken);
			}
		}
	}

	private async Task ProcessTelemetryAsync(MachineTelemetryPayload payload, CancellationToken ct)
	{
		await using var conn = new SqlConnection(_connStr);

		const string insertSql = """
            INSERT INTO MachineTelemetry (MachineCode, MachineState, ActualCycleTimeSec, MoldTemperatureC, IsScrap, RecordedAt)
            VALUES (@MachineCode, @MachineState, @ActualCycleTimeSec, @MoldTemperatureC, @IsScrap, @RecordedAtUtc);
            """;

		await conn.ExecuteAsync(new CommandDefinition(insertSql, payload, cancellationToken: ct));

		var oeeRow = await conn.QueryFirstOrDefaultAsync<OeeSpRow>(
				new CommandDefinition(
						"sp_GetMachineLiveOee",
						new { payload.MachineCode },
						commandType: CommandType.StoredProcedure,
						cancellationToken: ct));

		if (oeeRow is null)
			return;

		// OEE (%) = (Availability * Performance * Quality) / 10000
		var oeePct = Math.Round((oeeRow.AvailabilityPct * oeeRow.PerformancePct * oeeRow.QualityPct) / 10000m, 2);

		var dto = new LiveOeeDto(
				MachineCode: payload.MachineCode,
				TotalCycles: oeeRow.TotalCycles,
				GoodParts: oeeRow.GoodParts,
				ScrapParts: oeeRow.ScrapParts,
				AvailabilityPct: oeeRow.AvailabilityPct,
				PerformancePct: oeeRow.PerformancePct,
				QualityPct: oeeRow.QualityPct,
				OeePct: oeePct,
				UpdatedAtUtc: DateTime.UtcNow
		);

		await hubContext.Clients.All.SendAsync("ReceiveLiveOee", dto, ct);
	}

	private sealed class OeeSpRow
	{
		public int TotalCycles { get; set; }
		public int GoodParts { get; set; }
		public int ScrapParts { get; set; }
		public decimal AvailabilityPct { get; set; }
		public decimal PerformancePct { get; set; }
		public decimal QualityPct { get; set; }
	}
}