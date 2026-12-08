/**
 * devmode request layer (owner 20261102_moecat-devmode, tasks T12).
 * AC-5: three endpoints hit the frozen server-api.md method/path/body shapes,
 * consume MoeCatResponse uniformly, and never reject (mechanism AC-41).
 */
import { installChannel, __resetCommForTest } from '../../src/moecat/comm/comm';
import { registerSimResponder, createSimChannel } from '../../src/moecat/comm/channel/sim';
import type { CommChannel, MoeCatResponse } from '../../src/moecat/comm/types';
import {
  DEVMODE_API_PATHS,
  getLlmConfig,
  saveLlmConfig,
  testLlmConnection,
} from '../../src/moecat/devmode/api';

interface CapturedSpec {
  method: string;
  path: string;
  query?: Record<string, string | number | boolean>;
  body?: unknown;
}

let captured: CapturedSpec[] = [];
let nextResponse: MoeCatResponse = { ok: true, data: {} };

beforeEach(() => {
  __resetCommForTest();
  captured = [];
  nextResponse = { ok: true, data: {} };
  registerSimResponder((spec) => {
    captured.push({ method: spec.method, path: spec.path, query: spec.query, body: spec.body });
    return nextResponse;
  });
  installChannel(createSimChannel({}) as CommChannel);
});

afterEach(() => {
  registerSimResponder(null);
  __resetCommForTest();
});

describe('20261102_moecat-devmode api (T12 / AC-5)', () => {
  test('AC-5 three requests hit method/path/body shapes', async () => {
    await getLlmConfig('dev-A');
    expect(captured[0]).toEqual({
      method: 'GET', path: DEVMODE_API_PATHS.config, query: { device_id: 'dev-A' }, body: undefined,
    });

    await saveLlmConfig({
      deviceId: 'dev-A', enabled: true,
      baseUrl: 'https://api.example.com/v1', model: 'gpt-4o-mini', key: 'sk-1234567890abcd',
    });
    expect(captured[1]).toEqual({
      method: 'POST', path: DEVMODE_API_PATHS.config, query: undefined,
      body: {
        device_id: 'dev-A', enabled: true, base_url: 'https://api.example.com/v1',
        model: 'gpt-4o-mini', key: 'sk-1234567890abcd',
      },
    });

    await testLlmConnection({
      deviceId: 'dev-A', baseUrl: 'https://api.example.com/v1',
      model: 'gpt-4o-mini', key: 'sk-1234567890abcd',
    });
    expect(captured[2].method).toBe('POST');
    expect(captured[2].path).toBe(DEVMODE_API_PATHS.test);
    expect((captured[2].body as Record<string, unknown>).device_id).toBe('dev-A');
  });

  test('AC-5 failure-shaped response is returned, not thrown', async () => {
    nextResponse = { ok: false, code: 'INVALID_FIELD', message: '缺字段' };
    const result = await saveLlmConfig({
      deviceId: 'dev-A', enabled: true, baseUrl: '', model: '', key: '',
    });
    expect(result.ok).toBe(false);
    expect(result.code).toBe('INVALID_FIELD');
  });
});
