using System.Text.Json.Serialization;

namespace ForgePulse.Api.Models;

public sealed record OdooProductionOrder(
		int Id,
		string Name,
		string ProductCode,
		decimal ProductQty,
		string State
);

internal sealed class OdooJsonRpcRequest
{
	[JsonPropertyName("jsonrpc")]
	public string JsonRpc { get; init; } = "2.0";

	[JsonPropertyName("method")]
	public string Method { get; init; } = "call";

	[JsonPropertyName("params")]
	public required object Params { get; init; }

	[JsonPropertyName("id")]
	public long Id { get; init; } = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
}

internal sealed class OdooJsonRpcResponse<T>
{
	[JsonPropertyName("result")]
	public T? Result { get; init; }

	[JsonPropertyName("error")]
	public OdooRpcError? Error { get; init; }
}

internal sealed class OdooRpcError
{
	[JsonPropertyName("message")]
	public string? Message { get; init; }

	[JsonPropertyName("data")]
	public OdooRpcErrorData? Data { get; init; }
}

internal sealed class OdooRpcErrorData
{
	[JsonPropertyName("message")]
	public string? Message { get; init; }
}