using ForgePulse.Api.Hubs;
using ForgePulse.Api.Services;
using ForgePulse.Api.Workers;
using Scalar.AspNetCore;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddControllers();
builder.Services.AddOpenApi();
builder.Services.AddHttpClient();
builder.Services.AddSignalR();

builder.Services.AddCors(options =>
{
	options.AddDefaultPolicy(policy =>
			policy.AllowAnyHeader()
						.AllowAnyMethod()
						.AllowCredentials()
						.SetIsOriginAllowed(_ => true));
});

builder.Services.AddSingleton<OdooErpService>();
builder.Services.AddHostedService<MachineSimulatorWorker>();
builder.Services.AddHostedService<TelemetryOeeWorker>();

var app = builder.Build();

if (app.Environment.IsDevelopment())
{
	app.MapOpenApi();
	app.MapScalarApiReference();
}

app.UseCors();
app.UseAuthorization();

app.MapControllers();
app.MapHub<OeeHub>("/hubs/oee");

app.Run();