/**
 * devmode 文案键登记处（owner 20261102_moecat-devmode, T13）。
 * 单源：xiaozhi-esp32-mobile-ui.md 文案/资源键集对账表（G1~G3=0）。
 * 本文件零文案字面量；取值只在 i18n/locales/{zh,en}.ts。
 */
export const DEVMODE_TEXT_KEYS = [
  'devmode.back',
  'devmode.enable.title',
  'devmode.enable.subtitle',
  'devmode.presets.title',
  'devmode.preset.openai',
  'devmode.preset.deepseek',
  'devmode.preset.qwen',
  'devmode.preset.doubao',
  'devmode.preset.kimi',
  'devmode.preset.custom',
  'devmode.field.url',
  'devmode.field.key',
  'devmode.field.model',
  'devmode.placeholder.url',
  'devmode.placeholder.key',
  'devmode.placeholder.model',
  'devmode.cloud.title',
  'devmode.cloud.desc',
  'devmode.status.idle',
  'devmode.status.testing',
  'devmode.status.ok',
  'devmode.status.missing',
  'devmode.status.saved',
  'devmode.error.address',
  'devmode.error.unreachable',
  'devmode.error.auth',
  'devmode.error.model',
  'devmode.error.timeout',
  'devmode.error.save',
  'devmode.action.test',
  'devmode.action.save',
] as const;

export type DevModeTextKey = (typeof DEVMODE_TEXT_KEYS)[number];
