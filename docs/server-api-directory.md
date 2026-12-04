# VINote HTTP API 目录

部署前缀为 `/vinote-api`。[Swagger UI](https://supabase-vinote.orulink.ai/vinote-api/docs) 可按接口展开查看鉴权、参数、请求体和响应。[工作流指南](api/index.md) · [在线 OpenAPI](https://supabase-vinote.orulink.ai/vinote-api/openapi.json)

2026-12-04 核对，共 54 个 HTTP 操作。可用 GitHub 页面的目录按功能跳转，也可搜索路径。

## cloud-content

| 方法 | 路径 | 操作 |
| --- | --- | --- |
| GET | `/api/content-service/capabilities` | Capabilities |
| POST | `/api/content-service/video-source` | Video Source |
| POST | `/api/generate` | Generate |
| POST | `/api/generate_from_upload` | Upload |
| GET | `/api/source-requests/{operation_id}` | Receipt |
| GET | `/api/task/{task_id}` | Status |

## content-extraction

| 方法 | 路径 | 操作 |
| --- | --- | --- |
| POST | `/api/content-service/extract-file` | Extract File |
| POST | `/api/content-service/extract-url` | Extract Url |

## content-plugins

| 方法 | 路径 | 操作 |
| --- | --- | --- |
| GET | `/api/plugins` | Catalog |
| GET | `/api/plugins/runs` | Runs |
| POST | `/api/plugins/runs` | Start |
| GET | `/api/plugins/runs/{run_id}` | Get |
| POST | `/api/plugins/runs/{run_id}/retry` | Retry |
| POST | `/api/plugins/runs/{run_id}/save` | Save |
| PUT | `/api/plugins/{plugin_id}` | Setting |

## feishu

| 方法 | 路径 | 操作 |
| --- | --- | --- |
| DELETE | `/api/feishu/application` | Delete Application |
| GET | `/api/feishu/application` | Get Application |
| PUT | `/api/feishu/application` | Put Application |
| POST | `/api/feishu/authorize` | Authorize |
| GET | `/api/feishu/callback` | Callback |
| DELETE | `/api/feishu/connection` | Disconnect |
| GET | `/api/feishu/contacts` | Contacts |
| POST | `/api/feishu/deliveries` | Publish |
| GET | `/api/feishu/deliveries/by-id/{job_id}` | Delivery By Id |
| GET | `/api/feishu/deliveries/by-operation/{operation_id}` | Delivery By Operation |
| POST | `/api/feishu/deliveries/resume` | Resume Pending |
| POST | `/api/feishu/deliveries/{job_id}/document` | Recover Document |
| POST | `/api/feishu/deliveries/{job_id}/retry` | Retry |
| POST | `/api/feishu/deliveries/{job_id}/verify-permissions` | Verify Permissions |
| GET | `/api/feishu/deliveries/{note_key}` | Delivery |
| GET | `/api/feishu/destinations` | Destinations |
| POST | `/api/feishu/destinations/check` | Check Destination |
| GET | `/api/feishu/groups` | Groups |
| PUT | `/api/feishu/preferences` | Preferences |
| GET | `/api/feishu/status` | Status |

## first-party-translation

| 方法 | 路径 | 操作 |
| --- | --- | --- |
| POST | `/api/mcp-first-party/translation` | Protocol |
| GET | `/api/mcp-first-party/translation/receipts/{run_id}` | Receipt |

## health

| 方法 | 路径 | 操作 |
| --- | --- | --- |
| GET | `/healthz` | Healthz |

## mcp-connections

| 方法 | 路径 | 操作 |
| --- | --- | --- |
| GET | `/api/mcp-connections` | List Connections |
| POST | `/api/mcp-connections` | Create |
| GET | `/api/mcp-connections/capabilities` | Capabilities |
| POST | `/api/mcp-connections/first-party/translation` | Provision Translation |
| GET | `/api/mcp-connections/first-party/translation/models` | Translation Models |
| GET | `/api/mcp-connections/first-party/translation/receipts/{run_id}` | Translation Receipt |
| GET | `/api/mcp-connections/runs` | Runs |
| GET | `/api/mcp-connections/runs/by-request/{request_id}` | Get Run By Request |
| GET | `/api/mcp-connections/runs/{run_id}` | Get Run |
| POST | `/api/mcp-connections/runs/{run_id}/cancel` | Cancel |
| DELETE | `/api/mcp-connections/{connection_id}` | Delete |
| PATCH | `/api/mcp-connections/{connection_id}` | Patch |
| POST | `/api/mcp-connections/{connection_id}/discover` | Discover |
| POST | `/api/mcp-connections/{connection_id}/invoke` | Invoke |
| GET | `/api/mcp-connections/{connection_id}/tools` | Tools |
| PATCH | `/api/mcp-connections/{connection_id}/tools` | Patch Tool |
