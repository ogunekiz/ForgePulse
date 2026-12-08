using Microsoft.AspNetCore.SignalR;

namespace ForgePulse.Api.Hubs;

public sealed class OeeHub : Hub
{
	public async Task JoinMachineGroup(string machineCode)
	{
		await Groups.AddToGroupAsync(Context.ConnectionId, machineCode);
	}
}