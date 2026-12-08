/**
 * 六个服务商静态预设（owner 20261102_moecat-devmode, T13 / AC-3）。
 * 只回填接口地址，不落服务端字典；文案只给键、取值在 locales。
 */
import type { DevModeTextKey } from './i18n-entries';

export interface LlmPreset {
  id: 'openai' | 'deepseek' | 'qwen' | 'doubao' | 'kimi' | 'custom';
  labelKey: DevModeTextKey;
  baseUrl: string;
}

export const LLM_PRESETS: readonly LlmPreset[] = [
  { id: 'openai', labelKey: 'devmode.preset.openai', baseUrl: 'https://api.openai.com/v1' },
  { id: 'deepseek', labelKey: 'devmode.preset.deepseek', baseUrl: 'https://api.deepseek.com/v1' },
  {
    id: 'qwen',
    labelKey: 'devmode.preset.qwen',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
  },
  {
    id: 'doubao',
    labelKey: 'devmode.preset.doubao',
    baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
  },
  { id: 'kimi', labelKey: 'devmode.preset.kimi', baseUrl: 'https://api.moonshot.cn/v1' },
  { id: 'custom', labelKey: 'devmode.preset.custom', baseUrl: '' },
] as const;
