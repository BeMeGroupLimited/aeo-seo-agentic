/**
 * Model router module. Public interface:
 *   createModelRouter({ db, port, clock, config }).call({ siteId, runId, agent, system, messages, schema?, tools?, maxTokens? })
 *   untrusted(source, text) + UNTRUSTED_DATA_RULE for third-party text
 *   ports: createAnthropicPort() (prod), createScriptedModel() (tests)
 * Inside a job, use `ctx.model.call(...)`, which is already bound to the site and run.
 */
export { createAnthropicPort } from "./anthropic.ts";
export type { ContentBlock, Effort, MessageParam, ModelPort, ModelRequest, ModelResponse, ToolDefinition } from "./port.ts";
export { costMicros, MODEL_PRICES, WEB_SEARCH_USD, type TokenUsage } from "./pricing.ts";
export { createModelRouter, DEFAULT_MODEL, type ModelCall, type ModelResult, type ModelRouter, type ModelRouterConfig } from "./router.ts";
export { createScriptedModel, DEFAULT_SCRIPTED_USAGE, type ScriptedModel, type ScriptedReply } from "./scripted.ts";
export { findSecret, untrusted, UNTRUSTED_DATA_RULE } from "./untrusted.ts";
