/**
 * devmode request layer（owner 20261102_moecat-devmode, T13）。
 * 三端点只经统一请求封装；路径常量只在本文件；响应永不 reject（mechanism AC-41）。
 */
import { comm } from '../comm/comm';
import type { MoeCatResponse } from '../comm/types';

export const DEVMODE_API_PATHS = {
  config: '/xiaozhi/device/llm-config',
  test: '/xiaozhi/device/llm-config/test',
} as const;

export interface LlmConfigView {
  enabled: boolean;
  base_url: string;
  model: string;
  key_mask: string;
}

export interface LlmSaveInput {
  deviceId: string;
  enabled: boolean;
  baseUrl: string;
  model: string;
  key: string;
}

export interface LlmTestInput {
  deviceId: string;
  baseUrl: string;
  model: string;
  key: string;
}

export interface LlmTestResult {
  reachable: boolean;
  elapsed_ms?: number;
  reason?: string;
}

export function getLlmConfig(deviceId: string): Promise<MoeCatResponse<LlmConfigView>> {
  return comm.request<LlmConfigView>({
    method: 'GET',
    path: DEVMODE_API_PATHS.config,
    query: { device_id: deviceId },
  });
}

export function saveLlmConfig(input: LlmSaveInput): Promise<MoeCatResponse<LlmConfigView>> {
  return comm.request<LlmConfigView>({
    method: 'POST',
    path: DEVMODE_API_PATHS.config,
    body: {
      device_id: input.deviceId,
      enabled: input.enabled,
      base_url: input.baseUrl,
      model: input.model,
      key: input.key,
    },
  });
}

export function testLlmConnection(input: LlmTestInput): Promise<MoeCatResponse<LlmTestResult>> {
  return comm.request<LlmTestResult>({
    method: 'POST',
    path: DEVMODE_API_PATHS.test,
    body: {
      device_id: input.deviceId,
      base_url: input.baseUrl,
      model: input.model,
      key: input.key,
    },
  });
}
