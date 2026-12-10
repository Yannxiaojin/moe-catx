/**
 * 开发者模式屏（owner 20261102_moecat-devmode · UI-C1）。
 * 开关 / 六预设 / 三字段 / 状态行 / 测试连接与保存；零色值与零文案字面量，
 * 全部经 tokens 与 t() 取用；所有请求只经 devmode/api.ts（统一请求封装）。
 */
import React, { useEffect, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useText } from '../i18n';
import { useDevices } from '../device/store';
import { tokens } from '../theme/tokens';
import { LLM_PRESETS } from './presets';
import type { DevModeTextKey } from './i18n-entries';
import { getLlmConfig, saveLlmConfig, testLlmConnection } from './api';

type Status = 'idle' | 'testing' | 'ok' | 'missing' | 'saved' | 'error';

function errorKeyOf(code?: string): DevModeTextKey {
  switch (code) {
    case 'INVALID_ADDRESS':
      return 'devmode.error.address';
    case 'AUTH_FAILED':
      return 'devmode.error.auth';
    case 'MODEL_NOT_FOUND':
      return 'devmode.error.model';
    case 'TIMEOUT':
      return 'devmode.error.timeout';
    default:
      return 'devmode.error.unreachable';
  }
}

export function DevModeScreen(): React.ReactElement {
  const t = useText();
  const devices = useDevices();
  const deviceId = devices.currentId ?? devices.list[0]?.id ?? '';

  const [enabled, setEnabled] = useState(true);
  const [preset, setPreset] = useState('deepseek');
  const [baseUrl, setBaseUrl] = useState('');
  const [model, setModel] = useState('');
  const [key, setKey] = useState('');
  const [keyMask, setKeyMask] = useState('');
  const [status, setStatus] = useState<Status>('idle');
  const [elapsed, setElapsed] = useState(0);
  const [errorKey, setErrorKey] = useState<DevModeTextKey | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    getLlmConfig(deviceId).then((res) => {
      if (!alive || !res.ok || !res.data) return;
      setEnabled(res.data.enabled);
      setBaseUrl(res.data.base_url ?? '');
      setModel(res.data.model ?? '');
      setKeyMask(res.data.key_mask ?? '');
    });
    return () => {
      alive = false;
    };
  }, [deviceId]);

  const statusText = (): string => {
    switch (status) {
      case 'testing':
        return t('devmode.status.testing');
      case 'ok':
        return t('devmode.status.ok', { ms: elapsed });
      case 'missing':
        return t('devmode.status.missing');
      case 'saved':
        return t('devmode.status.saved');
      case 'error':
        return t(errorKey ?? 'devmode.error.unreachable');
      default:
        return t('devmode.status.idle');
    }
  };

  const valid = (): boolean =>
    Boolean(baseUrl.trim()) && Boolean(model.trim()) && (Boolean(key.trim()) || Boolean(keyMask));

  const doSave = async (nextEnabled: boolean): Promise<void> => {
    if (busy) return;
    if (nextEnabled && !valid()) {
      setStatus('missing');
      return;
    }
    setBusy(true);
    const res = await saveLlmConfig({
      deviceId,
      enabled: nextEnabled,
      baseUrl: baseUrl.trim(),
      model: model.trim(),
      key: key.trim(),
    });
    setBusy(false);
    if (res.ok) {
      setStatus('saved');
      if (res.data?.key_mask) setKeyMask(res.data.key_mask);
    } else {
      setErrorKey('devmode.error.save');
      setStatus('error');
    }
  };

  const onTest = async (): Promise<void> => {
    if (busy) return;
    if (!valid()) {
      setStatus('missing');
      return;
    }
    setBusy(true);
    setStatus('testing');
    const res = await testLlmConnection({
      deviceId,
      baseUrl: baseUrl.trim(),
      model: model.trim(),
      key: key.trim(),
    });
    setBusy(false);
    if (res.ok) {
      setElapsed(res.data?.elapsed_ms ?? 0);
      setStatus('ok');
    } else {
      setErrorKey(errorKeyOf(res.code));
      setStatus('error');
    }
  };

  const onToggle = (value: boolean): void => {
    setEnabled(value);
    if (!value) void doSave(false);
  };

  const onPreset = (id: string): void => {
    const chosen = LLM_PRESETS.find((p) => p.id === id);
    setPreset(id);
    setBaseUrl(chosen?.baseUrl ?? '');
    setModel('');
    setKey('');
    setKeyMask('');
    setStatus('idle');
  };

  return (
    <View testID="devmode-screen" style={styles.container}>
      <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
        <View style={styles.card}>
          <Text style={styles.rowTitle}>{t('devmode.enable.title')}</Text>
          <Text style={styles.rowSub}>{t('devmode.enable.subtitle')}</Text>
          <Switch
            testID="devmode-switch"
            value={enabled}
            disabled={busy}
            onValueChange={onToggle}
            trackColor={{ false: tokens.hint, true: tokens.accent }}
          />
        </View>

        <Text style={styles.sectionTitle}>{t('devmode.presets.title')}</Text>
        <View style={styles.presetGrid}>
          {LLM_PRESETS.map((item) => (
            <Pressable
              key={item.id}
              testID={`devmode-preset-${item.id}`}
              disabled={busy || !enabled}
              onPress={() => onPreset(item.id)}
              style={[styles.preset, preset === item.id && styles.presetActive]}
            >
              <Text style={styles.presetLabel}>{t(item.labelKey)}</Text>
            </Pressable>
          ))}
        </View>

        <View style={styles.card}>
          <Text style={styles.fieldLabel}>{t('devmode.field.url')}</Text>
          <TextInput
            testID="devmode-url"
            style={styles.input}
            value={baseUrl}
            editable={enabled && !busy}
            autoCapitalize="none"
            placeholder={t('devmode.placeholder.url')}
            placeholderTextColor={tokens.hint}
            onChangeText={(value) => {
              setBaseUrl(value);
              setStatus('idle');
            }}
          />
          <Text style={styles.fieldLabel}>{t('devmode.field.key')}</Text>
          <TextInput
            testID="devmode-key"
            style={styles.input}
            value={key}
            editable={enabled && !busy}
            secureTextEntry
            autoCapitalize="none"
            placeholder={t('devmode.placeholder.key')}
            placeholderTextColor={tokens.hint}
            onChangeText={(value) => {
              setKey(value);
              setStatus('idle');
            }}
          />
          {keyMask ? (
            <Text testID="devmode-keymask" style={styles.rowSub}>
              {t('devmode.field.key')} {keyMask}
            </Text>
          ) : null}
          <Text style={styles.fieldLabel}>{t('devmode.field.model')}</Text>
          <TextInput
            testID="devmode-model"
            style={styles.input}
            value={model}
            editable={enabled && !busy}
            autoCapitalize="none"
            placeholder={t('devmode.placeholder.model')}
            placeholderTextColor={tokens.hint}
            onChangeText={(value) => {
              setModel(value);
              setStatus('idle');
            }}
          />
        </View>

        <View style={styles.card}>
          <Text style={styles.rowTitle}>{t('devmode.cloud.title')}</Text>
          <Text style={styles.rowSub}>{t('devmode.cloud.desc')}</Text>
        </View>

        <View style={styles.statusRow}>
          <Text testID="devmode-status" style={styles.statusText}>
            {statusText()}
          </Text>
        </View>
        <Pressable
          testID="devmode-test"
          disabled={busy || !enabled}
          onPress={() => void onTest()}
          style={styles.secondaryButton}
        >
          <Text style={styles.secondaryLabel}>{t('devmode.action.test')}</Text>
        </Pressable>
        <Pressable
          testID="devmode-save"
          disabled={busy || !enabled}
          onPress={() => void doSave(enabled)}
          style={styles.primaryButton}
        >
          <Text style={styles.primaryLabel}>{t('devmode.action.save')}</Text>
        </Pressable>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  // 滚动容器显式高度约束：缺省时高度由 Yoga 推导，Android 上会按内容撑开并被父容器裁剪 → 拉不动
  scroll: { flex: 1 },
  container: { flex: 1, backgroundColor: tokens.bg },
  content: { padding: tokens.space.lg, gap: tokens.space.md },
  card: {
    backgroundColor: tokens.card,
    borderRadius: tokens.radius.lg,
    borderColor: tokens.line,
    borderWidth: 1,
    padding: tokens.space.lg,
    gap: tokens.space.sm,
  },
  sectionTitle: { color: tokens.subText, fontSize: tokens.fontSize.label },
  rowTitle: { color: tokens.text, fontSize: tokens.fontSize.body },
  rowSub: { color: tokens.hint, fontSize: tokens.fontSize.caption },
  fieldLabel: { color: tokens.subText, fontSize: tokens.fontSize.label },
  input: {
    color: tokens.text,
    backgroundColor: tokens.panel,
    borderRadius: tokens.radius.md,
    borderColor: tokens.line,
    borderWidth: 1,
    padding: tokens.space.md,
    fontSize: tokens.fontSize.body,
  },
  presetGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: tokens.space.sm },
  preset: {
    backgroundColor: tokens.card,
    borderRadius: tokens.radius.md,
    borderColor: tokens.line,
    borderWidth: 1,
    paddingVertical: tokens.space.sm,
    paddingHorizontal: tokens.space.md,
  },
  presetActive: { borderColor: tokens.accent },
  presetLabel: { color: tokens.text, fontSize: tokens.fontSize.label },
  statusRow: { alignItems: 'center', paddingVertical: tokens.space.sm },
  statusText: { color: tokens.hint, fontSize: tokens.fontSize.caption },
  secondaryButton: {
    backgroundColor: tokens.panel,
    borderRadius: tokens.radius.pill,
    borderColor: tokens.line,
    borderWidth: 1,
    paddingVertical: tokens.space.md,
    alignItems: 'center',
  },
  secondaryLabel: { color: tokens.text, fontSize: tokens.fontSize.body },
  primaryButton: {
    backgroundColor: tokens.accent,
    borderRadius: tokens.radius.pill,
    paddingVertical: tokens.space.md,
    alignItems: 'center',
  },
  primaryLabel: { color: tokens.bg, fontSize: tokens.fontSize.body },
});
