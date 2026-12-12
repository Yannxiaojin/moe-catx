/**
 * Pair1 搜索设备屏（moecat-pairing，20261202_ble-provisioning · F-1 / AC-1/2/9/10；
 * 〔20261203_pair-align / AC-17〕按原型 Pair1.dc.html 全量对齐：三态状态标题 + 副文案 +
 * 「发现 N 台设备」分区标题 + 描边重新搜索小按钮（扫描期禁用防重）+ help 按钮 +
 * Animated 双环脉冲 + 实拍设备图（pair.device）+ 设备卡（友好名 / rssi→信号强·弱 / 未绑定 / 独立渐变「连接」按钮）。
 * 〔20261207_pair1-visual-align / AC-23〕按 Pair1.dc.html 四项视觉复刻：实拍设备图+双环+虚线圈、
 * 三条编号渐变步骤卡片、布局顺序（图→状态→卡片→搜索行→help）、重搜与 foundHeader 同行（空态 count=0 常驻）。
 * 协议按标准（内部 Xiaozhi-Blufi 过滤、界面 Moe-Cat X 友好名，CHK-4 豁免不变）。
 * 零色值字面量（tokens）、零文案字面量（useText）、上行只经 pairing/api.ts。
 */
import React, {useEffect, useRef, useState} from 'react';
import {Animated, AppState, Easing, Image, Pressable, ScrollView, StyleSheet, Text, View} from 'react-native';
import Svg, {Circle, Path} from 'react-native-svg';
import {tokens} from '../theme/tokens';
import {asset} from '../assets/registry';
import {useText} from '../i18n/index';
import {navigateTo} from '../nav/index';
import {connect, scan} from './api';
import {diagnoseBleCapability, openBleSettings, type BleCapabilityDiagnosis} from './ble/native';
import {refreshBleCapability} from './ble/scanner';
import {StepIndicator} from './StepIndicator';
import type {BleDeviceItem} from './types';

/** rssi → 信号强/弱映射（-60 以上视为强，U-2 启发式口径） */
function signalKey(rssi: number): 'pair.search.signal_strong' | 'pair.search.signal_weak' {
  return rssi >= -60 ? 'pair.search.signal_strong' : 'pair.search.signal_weak';
}

/** 双环脉冲动画（原型搜索态视觉复刻） */
function PulseRings(): React.ReactElement {
  const a1 = useRef(new Animated.Value(0)).current;
  const a2 = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const mk = (v: Animated.Value, delay: number) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(delay),
          Animated.timing(v, {toValue: 1, duration: 1600, easing: Easing.out(Easing.ease), useNativeDriver: false}),
        ]),
      );
    const s1 = mk(a1, 0);
    const s2 = mk(a2, 800);
    s1.start();
    s2.start();
    return () => {
      s1.stop();
      s2.stop();
    };
  }, [a1, a2]);
  const ring = (v: Animated.Value) => ({
    opacity: v.interpolate({inputRange: [0, 1], outputRange: [0.6, 0]}),
    transform: [{scale: v.interpolate({inputRange: [0, 1], outputRange: [1, 2.2]})}],
  });
  return (
    <View style={styles.pulseWrap} testID="pair1-pulse">
      <Animated.View style={[styles.ring, ring(a1)]} />
      <Animated.View style={[styles.ring, ring(a2)]} />
      {/* 静态虚线圈（原型 260 容器中的 dashed circle） */}
      <View style={styles.dashedCircle} testID="pair-device-dashed" />
      {/* 中央实拍设备图（原型 150×150、cover / 50% 55%，AC-23①） */}
      <Image source={asset('pair.device')} style={styles.deviceImage} testID="pair-device-image" resizeMode="cover" />
    </View>
  );
}

export function Pair1Screen(): React.ReactElement {
  const t = useText();
  const [devices, setDevices] = useState<BleDeviceItem[]>([]);
  const [scanning, setScanning] = useState(true);
  const [connecting, setConnecting] = useState(false);
  const [diagnosis, setDiagnosis] = useState<BleCapabilityDiagnosis | null>(null);

  // 进屏能力门检测（AC-36）：蓝牙适配器关 → 引导块就地呈现、不发扫描、不静默空列表；
  // 返回 App（设置页开启蓝牙后）自动重查并恢复既有搜索形态
  useEffect(() => {
    let alive = true;
    const runDiagnosis = () => {
      void diagnoseBleCapability().then((d) => {
        if (alive) setDiagnosis(d);
      });
    };
    runDiagnosis();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') runDiagnosis();
    });
    return () => {
      alive = false;
      sub.remove();
    };
  }, []);

  useEffect(() => {
    if (diagnosis === 'adapterOff') {
      setScanning(false); // 不发扫描：引导块形态（AC-36）
      setDevices([]);
      return;
    }
    let alive = true;
    (async () => {
      // 真机链路上线（bug 修复）：进屏刷新能力门三与并写 bleAvailable 缓存，
      // 否则 scan() 读到的缓存恒 false、直接返回空列表（BLE 扫描根本不会发起）
      await refreshBleCapability();
      const found = await scan();
      if (alive) {
        setDevices(found);
        setScanning(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [diagnosis]);

  // 「重新搜索」：先置扫描态（可见反馈），并发跑 scan 与最小 300ms 反馈窗，
  // 两者都完成才落结果态——避免 Web 无 BLE 时 scan 立即返回、true/false 被批处理合并导致「点了没反应」。
  const onRescan = async () => {
    if (scanning) return;
    setScanning(true);
    setDevices([]);
    const [found] = await Promise.all([
      scan(),
      new Promise<void>((resolve) => setTimeout(resolve, 300)),
    ]);
    setDevices(found);
    setScanning(false);
  };

  const onConnect = async (id: string) => {
    if (connecting) return; // 重复点按只产生一次连接（AC-2）
    setConnecting(true);
    try {
      await connect(id);
      navigateTo('Pair2');
    } finally {
      setConnecting(false);
    }
  };

  // 状态标题三态（AC-17）：扫描中 / 发现设备 / 空结果
  const statusText = scanning ? t('pair.search.scanning') : devices.length > 0 ? t('pair.search.found_title') : t('pair.search.empty');

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content} testID="pair1-screen">
      <StepIndicator step={1} />
      <PulseRings />
      <Text style={styles.status} testID="pair1-status">{statusText}</Text>
      <Text style={styles.subtitle}>{t('pair.search.subtitle')}</Text>
      {/* AC-23② 三条编号渐变步骤卡片（原型 top:466；文案 pair.search.hint1/2/3，序号 UI 层渲染） */}
      <View style={styles.steps}>
        {[t('pair.search.hint1'), t('pair.search.hint2'), t('pair.search.hint3')].map((text, i) => (
          <View key={i} style={styles.stepCard} testID={`pair-step-card-${i + 1}`}>
            <View style={styles.stepNum}><Text style={styles.stepNumText}>{i + 1}</Text></View>
            <Text style={styles.stepText}>{text}</Text>
          </View>
        ))}
      </View>
      {/* AC-36 蓝牙未开引导块（ui.md §7.1）：搜索区上方就地插入，不弹窗、不静默空列表 */}
      {diagnosis === 'adapterOff' ? (
        <View style={styles.bleGuide} testID="pair-ble-guide">
          <Text style={styles.bleGuideText}>{t('pair.ble.disabled_hint')}</Text>
          <Pressable
            style={styles.bleGuideBtn}
            onPress={() => {
              openBleSettings();
            }}
            testID="pair-ble-enable"
            accessibilityRole="button"
          >
            <Text style={styles.bleGuideBtnText}>{t('pair.ble.open_setting')}</Text>
          </Pressable>
        </View>
      ) : null}
      {/* AC-23④ 搜索标题行：foundHeader 常驻（空态 count=0）+ 重新搜索同行右侧（扫描期禁用防重） */}
      <View style={styles.foundRow} testID="pair-found-row">
        <Text style={styles.foundHeader}>{t('pair.search.found_header', {count: devices.length})}</Text>
        <Pressable
          style={[styles.rescanBtn, scanning && styles.rescanDisabled]}
          onPress={onRescan}
          disabled={scanning}
          testID="pair1-rescan"
        >
          <Text style={styles.rescanText}>{t('pair.search.rescan')}</Text>
        </Pressable>
      </View>
      {devices.length > 0 ? (
        <>
          {devices.map((d) => (
            <View key={d.id} style={styles.card}>
              <Svg width={40} height={40} viewBox="0 0 40 40">
                <Circle cx={20} cy={20} r={19} fill={tokens.panel} />
                <Path d="M16 13 L26 21 L21 25 L21 15 L26 19 L16 27" fill="none" stroke={tokens.accent} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
              </Svg>
              <View style={styles.cardMeta}>
                <Text style={styles.cardName}>{d.name}</Text>
                <Text style={styles.cardSub}>
                  {`${t('pair.search.card_bluetooth')} · ${t(signalKey(d.rssi))} · ${d.bound ? '' : t('pair.search.not_bound')}`}
                </Text>
              </View>
              {/* 独立渐变「连接」按钮（整卡不可点，AC-17） */}
              <Pressable
                style={[styles.connectBtn, connecting && styles.rescanDisabled]}
                onPress={() => {
                  void onConnect(d.id);
                }}
                disabled={connecting}
                testID="pair1-connect"
                accessibilityRole="button"
              >
                <Text style={styles.connectText}>{t('pair.search.connect')}</Text>
              </Pressable>
            </View>
          ))}
        </>
      ) : null}
      {/* 底部 help 文字按钮（键已登记、AC-17 要求实际渲染） */}
      <Pressable style={styles.help} testID="pair1-help">
        <Text style={styles.helpText}>{t('pair.search.help')}</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: {flex: 1, backgroundColor: tokens.bg},
  content: {padding: tokens.space.lg},
  pulseWrap: {alignItems: 'center', justifyContent: 'center', marginVertical: tokens.space.md, width: 260, height: 260, alignSelf: 'center'},
  ring: {position: 'absolute', width: 150, height: 150, borderRadius: 75, borderWidth: 2, borderColor: tokens.accent},
  dashedCircle: {position: 'absolute', width: 200, height: 200, borderRadius: 100, borderWidth: 1, borderColor: tokens.line, borderStyle: 'dashed'},
  deviceImage: {width: 150, height: 150, borderRadius: 75, backgroundColor: tokens.card},
  // 原型 Pair1.dc.html top:466：整块渐变圆角容器（radius.lg + line 描边）包三条无边框行
  steps: {marginTop: tokens.space.md, gap: tokens.space.sm, borderRadius: tokens.radius.lg, borderWidth: 1, borderColor: tokens.line, padding: tokens.space.md, backgroundColor: tokens.panel},
  stepCard: {flexDirection: 'row', alignItems: 'center', gap: tokens.space.sm},
  stepNum: {width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: tokens.line},
  stepNumText: {color: tokens.text, fontSize: tokens.fontSize.label, fontWeight: '700'},
  stepText: {color: tokens.text, fontSize: tokens.fontSize.body, flex: 1},
  status: {color: tokens.text, fontSize: tokens.fontSize.header, fontWeight: '700', textAlign: 'center'},
  subtitle: {color: tokens.subText, fontSize: tokens.fontSize.caption, textAlign: 'center', marginTop: tokens.space.xs},
  foundRow: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: tokens.space.lg},
  // AC-36 引导块：搜索区上方就地插入（零色值字面量，tokens 取值）
  bleGuide: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: tokens.space.lg, padding: tokens.space.md, borderRadius: tokens.radius.md, borderWidth: 1, borderColor: tokens.accent, backgroundColor: tokens.panel, gap: tokens.space.sm},
  bleGuideText: {color: tokens.text, fontSize: tokens.fontSize.caption, flex: 1},
  bleGuideBtn: {borderColor: tokens.accent, borderWidth: 1, borderRadius: tokens.radius.sm, paddingVertical: tokens.space.xs, paddingHorizontal: tokens.space.sm},
  bleGuideBtnText: {color: tokens.accent, fontSize: tokens.fontSize.caption, fontWeight: '700'},
  foundHeader: {color: tokens.text, fontSize: tokens.fontSize.body, fontWeight: '700'},
  rescanBtn: {borderColor: tokens.line, borderWidth: 1, borderRadius: tokens.radius.sm, paddingVertical: tokens.space.xs, paddingHorizontal: tokens.space.sm},
  rescanDisabled: {opacity: 0.4},
  rescanText: {color: tokens.accent, fontSize: tokens.fontSize.caption},
  card: {backgroundColor: tokens.card, borderRadius: tokens.radius.md, padding: tokens.space.md, marginTop: tokens.space.sm, flexDirection: 'row', alignItems: 'center', gap: tokens.space.sm},
  cardMeta: {flex: 1},
  cardName: {color: tokens.text, fontSize: tokens.fontSize.body, fontWeight: '700'},
  cardSub: {color: tokens.subText, fontSize: tokens.fontSize.caption, marginTop: 2},
  connectBtn: {backgroundColor: tokens.accent, borderRadius: tokens.radius.pill, paddingVertical: tokens.space.xs, paddingHorizontal: tokens.space.md},
  connectText: {color: tokens.bg, fontSize: tokens.fontSize.caption, fontWeight: '700'},
  help: {marginTop: tokens.space.lg, alignItems: 'center', padding: tokens.space.sm},
  helpText: {color: tokens.accent, fontSize: tokens.fontSize.caption},
});
