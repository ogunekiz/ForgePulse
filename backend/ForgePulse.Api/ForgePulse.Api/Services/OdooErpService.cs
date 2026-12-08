using ForgePulse.Api.Models;
using System.Text.Json;

namespace ForgePulse.Api.Services;

public sealed class OdooErpService(IHttpClientFactory httpClientFactory, IConfiguration configuration, ILogger<OdooErpService> logger)
{
	private readonly string _baseUrl = configuration["Odoo:BaseUrl"] ?? "http://localhost:18069";
	private readonly string _db = configuration["Odoo:Database"] ?? "forgepulse_odoo";
	private readonly string _username = configuration["Odoo:Username"] ?? "admin";
	private readonly string _password = configuration["Odoo:Password"] ?? "admin";

	private int? _cachedUid;

	private async Task<int> AuthenticateAsync(CancellationToken ct = default)
	{
		if (_cachedUid.HasValue)
			return _cachedUid.Value;

		var client = httpClientFactory.CreateClient();
		var payload = new OdooJsonRpcRequest
		{
			Params = new
			{
				service = "common",
				method = "login",
				args = new object[] { _db, _username, _password }
			}
		};

		var response = await client.PostAsJsonAsync($"{_baseUrl}/jsonrpc", payload, ct);
		response.EnsureSuccessStatusCode();

		var result = await response.Content.ReadFromJsonAsync<OdooJsonRpcResponse<JsonElement>>(ct);
		if (result?.Error is not null)
			throw new InvalidOperationException($"Odoo login hatası: {result.Error.Data?.Message ?? result.Error.Message}");

		if (result?.Result.ValueKind == JsonValueKind.Number && result.Result.TryGetInt32(out var uid) && uid > 0)
		{
			_cachedUid = uid;
			return uid;
		}

		throw new UnauthorizedAccessException("Odoo kimlik doğrulaması başarısız (uid alınamadı).");
	}

	public async Task<List<OdooProductionOrder>> GetOpenProductionOrdersAsync(CancellationToken ct = default)
	{
		var uid = await AuthenticateAsync(ct);
		var client = httpClientFactory.CreateClient();

		var payload = new OdooJsonRpcRequest
		{
			Params = new
			{
				service = "object",
				method = "execute_kw",
				args = new object[]
						{
										_db,
										uid,
										_password,
										"mrp.production",
										"search_read",
										new object[]
										{
												new object[]
												{
														new object[] { "state", "in", new[] { "confirmed", "progress", "to_close" } }
												}
										},
										new Dictionary<string, object>
										{
												["fields"] = new[] { "id", "name", "product_id", "product_qty", "state" },
												["limit"] = 50
										}
						}
			}
		};

		var response = await client.PostAsJsonAsync($"{_baseUrl}/jsonrpc", payload, ct);
		response.EnsureSuccessStatusCode();

		var rpcResponse = await response.Content.ReadFromJsonAsync<OdooJsonRpcResponse<List<Dictionary<string, JsonElement>>>>(ct);
		if (rpcResponse?.Error is not null)
			throw new InvalidOperationException($"Odoo mrp.production okuma hatası: {rpcResponse.Error.Data?.Message ?? rpcResponse.Error.Message}");

		var orders = new List<OdooProductionOrder>();
		foreach (var row in rpcResponse?.Result ?? [])
		{
			var id = row.TryGetValue("id", out var idEl) ? idEl.GetInt32() : 0;
			var name = row.TryGetValue("name", out var nameEl) && nameEl.ValueKind == JsonValueKind.String ? nameEl.GetString()! : "-";
			var state = row.TryGetValue("state", out var stEl) && stEl.ValueKind == JsonValueKind.String ? stEl.GetString()! : "unknown";
			var qty = row.TryGetValue("product_qty", out var qtyEl) && qtyEl.TryGetDecimal(out var decQty) ? decQty : 0m;

			// product_id Odoo'da [id, "Display Name"] döner
			var productCode = "-";
			if (row.TryGetValue("product_id", out var prodEl) && prodEl.ValueKind == JsonValueKind.Array && prodEl.GetArrayLength() >= 2)
			{
				productCode = prodEl[1].GetString() ?? "-";
			}

			orders.Add(new OdooProductionOrder(id, name, productCode, qty, state));
		}

		return orders;
	}

	public async Task<decimal> GetProductAvailableQtyAsync(string defaultCode, CancellationToken ct = default)
	{
		var uid = await AuthenticateAsync(ct);
		var client = httpClientFactory.CreateClient();

		var payload = new OdooJsonRpcRequest
		{
			Params = new
			{
				service = "object",
				method = "execute_kw",
				args = new object[]
						{
										_db,
										uid,
										_password,
										"product.product",
										"search_read",
										new object[]
										{
												new object[]
												{
														new object[] { "default_code", "=", defaultCode }
												}
										},
										new Dictionary<string, object>
										{
												["fields"] = new[] { "id", "default_code", "qty_available" },
												["limit"] = 1
										}
						}
			}
		};

		var response = await client.PostAsJsonAsync($"{_baseUrl}/jsonrpc", payload, ct);
		response.EnsureSuccessStatusCode();

		var rpcResponse = await response.Content.ReadFromJsonAsync<OdooJsonRpcResponse<List<Dictionary<string, JsonElement>>>>(ct);
		var first = rpcResponse?.Result?.FirstOrDefault();
		if (first is not null && first.TryGetValue("qty_available", out var qtyEl) && qtyEl.TryGetDecimal(out var qty))
			return qty;

		logger.LogWarning("Odoo'da {DefaultCode} kodlu ürün bulunamadı, stok 0 kabul edildi.", defaultCode);
		return 0m;
	}

	public async Task<bool> UpdateProductionQtyAsync(int moId, decimal qtyProducing, CancellationToken ct = default)
	{
		var uid = await AuthenticateAsync(ct);
		var client = httpClientFactory.CreateClient();

		var payload = new OdooJsonRpcRequest
		{
			Params = new
			{
				service = "object",
				method = "execute_kw",
				args = new object[]
						{
										_db,
										uid,
										_password,
										"mrp.production",
										"write",
										new object[]
										{
												new[] { moId },
												new Dictionary<string, object>
												{
														["qty_producing"] = qtyProducing
												}
										}
						}
			}
		};

		var response = await client.PostAsJsonAsync($"{_baseUrl}/jsonrpc", payload, ct);
		response.EnsureSuccessStatusCode();

		var rpcResponse = await response.Content.ReadFromJsonAsync<OdooJsonRpcResponse<bool>>(ct);
		return rpcResponse?.Result ?? false;
	}
}