using System.Text.Json;
using ForgePulse.Api.Models;
using MQTTnet;

namespace ForgePulse.Api.Workers;

public sealed class MachineSimulatorWorker(
		IConfiguration configuration,
		ILogger<MachineSimulatorWorker> logger) : BackgroundService
{
	private readonly string _host = configuration["Mqtt:Host"] ?? "localhost";
	private readonly int _port = int.TryParse(configuration["Mqtt:Port"], out var p) ? p : 11883;
	private readonly string _topic = configuration["Mqtt:TelemetryTopic"] ?? "forgepulse/telemetry/line-01";

	protected override async Task ExecuteAsync(CancellationToken stoppingToken)
	{
		var factory = new MqttClientFactory();
		using var client = factory.CreateMqttClient();

		var options = new MqttClientOptionsBuilder()
				.WithTcpServer(_host, _port)
				.WithClientId($"forgepulse-sim-{Environment.MachineName}")
				.Build();

		var random = Random.Shared;
		var tick = 0;

		while (!stoppingToken.IsCancellationRequested)
		{
			try
			{
				if (!client.IsConnected)
				{
					await client.ConnectAsync(options, stoppingToken);
				}

				tick++;
				// Her 12 çevrimde bir kısa duruş simüle et
				var isDowntime = tick % 12 == 0;
				var state = isDowntime ? "DOWNTIME" : "RUNNING";
				var cycleTime = isDowntime ? 0m : Math.Round((decimal)(11.5 + random.NextDouble() * 3.0), 2);
				var moldTemp = Math.Round((decimal)(215.0 + random.NextDouble() * 12.0), 1);
				var isScrap = !isDowntime && random.Next(100) < 6; // %6 hurda olasılığı

				var payload = new MachineTelemetryPayload(
						MachineCode: "INJ-LINE-01",
						MachineState: state,
						ActualCycleTimeSec: cycleTime,
						MoldTemperatureC: moldTemp,
						IsScrap: isScrap,
						RecordedAtUtc: DateTime.UtcNow
				);

				var json = JsonSerializer.Serialize(payload);
				var message = new MqttApplicationMessageBuilder()
						.WithTopic(_topic)
						.WithPayload(json)
						.Build();

				await client.PublishAsync(message, stoppingToken);
			}
			catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
			{
				break;
			}
			catch (Exception ex)
			{
				logger.LogWarning(ex, "MQTT simülatör yayın hatası, yeniden denenecek.");
			}

			await Task.Delay(TimeSpan.FromSeconds(4), stoppingToken);
		}
	}
}