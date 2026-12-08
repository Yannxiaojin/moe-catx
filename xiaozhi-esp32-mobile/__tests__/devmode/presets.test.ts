/**
 * devmode preset table (owner 20261102_moecat-devmode, tasks T12).
 * AC-3: six static presets with the exact ids and the custom blank template.
 */
import { LLM_PRESETS } from '../../src/moecat/devmode/presets';

describe('20261102_moecat-devmode presets (T12 / AC-3)', () => {
  test('AC-3 six presets with exact ids and non-empty service urls', () => {
    expect(LLM_PRESETS).toHaveLength(6);
    expect(LLM_PRESETS.map((p) => p.id)).toEqual([
      'openai', 'deepseek', 'qwen', 'doubao', 'kimi', 'custom',
    ]);
    const filled = LLM_PRESETS.filter((p) => p.id !== 'custom');
    expect(filled.every((p) => p.baseUrl.length > 0)).toBe(true);
    expect(filled.find((p) => p.id === 'openai')?.baseUrl).toContain('openai.com');
  });

  test('AC-3 custom preset clears the address template', () => {
    const custom = LLM_PRESETS.find((p) => p.id === 'custom');
    expect(custom).toBeDefined();
    expect(custom?.baseUrl).toBe('');
  });
});
