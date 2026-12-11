/**
 * Pair2 连接 Wi-Fi 屏（moecat-pairing，20261202_ble-provisioning · F-1 / AC-1/3；
 * 〔20261203_pair-align / AC-18〕按原型 Pair2.dc.html 对齐：Wi-Fi 发光图标盘 + 主/副标题 +
 * SSID 选择按钮形态 + 密码眼睛 SVG 显隐 + 完整双频告警条容器 + 渐变下一步。
 * 〔20261209_wifi-scan-list / AC-24~AC-27〕手机侧 Wi-Fi 自动扫描列表：
 * - 进屏自动扫描一次（真实链路经 api.scanWifi → wifi/scanner 适配层，幂等）；
 * - 列表全量呈现（含 5GHz 项），每行 SSID + 信号强/弱 + 加密锁标（CHK-1），同名去重（CHK-3）；
 * - 点选即锁定（CHK-5）：面板收起、无直接手填框；改值只能点列表末尾「添加其它网络」展开手填；
 * - 选 5GHz 项提示「不支持 5GHz，仅支持 2.4GHz」并阻断提交（CHK-4）；手填 5G 关键词沿用启发式（AC-18/U-1）；
 * - 扫描中/空结果/能力不可用（Web/iOS）/权限拒绝/失败各有降级提示，「添加其它网络」与提交不被扫描失败阻断（AC-26）；
 * - 「重新扫描」扫描中禁用防重。
 * 无「记住网络」选项（2026-12-02 用户裁定豁免不变）；凭据经 api.configure 加密下发（INV-3）。
 * 零色值/零文案字面量。
 */
import React, {useEffect, useState} from 'react';
import {Pressable, ScrollView, StyleSheet, Text, TextInput, View} from 'react-native';
import Svg, {Circle, Defs, G, LinearGradient, Path, Rect, Stop} from 'react-native-svg';
import {tokens} from '../theme/tokens';
import {useText} from '../i18n/index';
import {navigateTo} from '../nav/index';
import {configure, scanWifi} from './api';
import type {WifiScanResult} from './types';
import {StepIndicator} from './StepIndicator';

/** Wi-Fi 弧线图标（SVG 复刻原型发光圆盘） */
function WifiIcon({size = 22, color = tokens.accent}: {size?: number; color?: string}): React.ReactElement {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M2 8.5a15 15 0 0 1 20 0M5 12a10.5 10.5 0 0 1 14 0M8.2 15.5a6 6 0 0 1 7.6 0" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" />
      <Circle cx={12} cy={19} r={1.6} fill={color} />
    </Svg>
  );
}

/** 加密锁标（CHK-1：secure 为 true 的网络行渲染；开放网络不渲染） */
function LockIcon(): React.ReactElement {
  return (
    <Svg width={14} height={14} viewBox="0 0 24 24" testID="lock-icon">
      <G>
        <Rect x={5} y={10} width={14} height={10} rx={2} fill={tokens.subText} />
        <Path d="M8 10V7a4 4 0 0 1 8 0v3" fill="none" stroke={tokens.subText} strokeWidth={2} />
      </G>
    </Svg>
  );
}

/** 信号强/弱映射（与 Pair1 设备卡同口径：rssi ≥ -60 → 强）；取不到显示「—」占位不伪造 */
function signalLabel(rssi: number | null, t: (k: 'pair.wifi.signal_strong' | 'pair.wifi.signal_weak') => string): string {
  if (rssi === null || rssi === undefined) return '—';
  return rssi >= -60 ? t('pair.wifi.signal_strong') : t('pair.wifi.signal_weak');
}

/** 降级/异常提示文案键（AC-26：reason → 明确提示，不静默无响应；AC-35 位置服务关专文案） */
function degradedKey(reason: NonNullable<WifiScanResult['reason']>): 'pair.wifi.scan_unavailable' | 'pair.wifi.scan_permission' | 'pair.wifi.scan_failed' | 'pair.wifi.location_off' {
  switch (reason) {
    case 'unavailable':
      return 'pair.wifi.scan_unavailable';
    case 'permissionDenied':
      return 'pair.wifi.scan_permission';
    case 'locationOff':
      return 'pair.wifi.location_off'; // AC-35：位置服务关（区别于权限拒绝文案）
    default:
      return 'pair.wifi.scan_failed';
  }
}

export function Pair2Screen(): React.ReactElement {
  const t = useText();
  const [ssid, setSsid] = useState('');
  const [password, setPassword] = useState('');
  const [secure, setSecure] = useState(true);
  const [busy, setBusy] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const [customOpen, setCustomOpen] = useState(false); // 「添加其它网络」展开的手填框（CHK-5）
  const [scan, setScan] = useState<WifiScanResult | null>(null); // null = 尚无结果（含扫描中）
  const [scanning, setScanning] = useState(false);
  const [selectedBand, setSelectedBand] = useState<'2.4g' | '5g' | 'unknown' | null>(null); // 点选来源的频段

  // 进屏自动扫描一次（AC-24；卸载置标志防泄漏；幂等由适配层在途复用兜底）
  useEffect(() => {
    let alive = true;
    setScanning(true);
    void scanWifi().then((result) => {
      if (alive) {
        setScan(result);
        setScanning(false);
      }
    });
    return () => {
      alive = false;
    };
  }, []);

  const triggerScan = (): void => {
    if (scanning) return; // 扫描中禁用防重（AC-24 幂等）
    setScanning(true);
    void scanWifi().then((result) => {
      setScan(result);
      setScanning(false);
    });
  };

  // 仅 2.4GHz 校验（AC-27 / AC-18 / U-1）：频段字段（点选 5G）与名称启发式（手填 5G 关键词）两道并存
  const fiveGKeyword = /5\s*G/i.test(ssid);
  const fiveGBand = selectedBand === '5g';
  const valid = ssid.trim().length > 0 && password.length > 0 && !fiveGKeyword && !fiveGBand;

  const onNext = async () => {
    if (!valid || busy) return;
    setBusy(true);
    await configure(ssid.trim(), password);
    setBusy(false);
    navigateTo('Pair3');
  };

  // 点选列表项（AC-25 / CHK-5）：填入并锁定——面板收起、无手填框；5G 项选中后提示阻断（AC-27 / CHK-4）
  const pickItem = (item: {ssid: string; band: '2.4g' | '5g' | 'unknown'}): void => {
    setSsid(item.ssid);
    setSelectedBand(item.band);
    setPanelOpen(false);
    setCustomOpen(false);
  };

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content} testID="pair2-screen">
      <StepIndicator step={2} />
      {/* Wi-Fi 图标发光圆盘 + 主/副标题（AC-18） */}
      <View style={styles.heroWrap}>
        <View style={styles.heroDisc}>
          <WifiIcon size={30} />
        </View>
      </View>
      <Text style={styles.title} testID="pair2-title">{t('pair.wifi.title')}</Text>
      <Text style={styles.subtitle}>{t('pair.wifi.subtitle')}</Text>
      {/* SSID 选择按钮形态（AC-18）：图标 + 值 + 2.4GHz 绿徽章 + 箭头，点按展开/收起列表 */}
      <Pressable style={styles.ssidRow} onPress={() => setPanelOpen((v) => !v)} testID="pair2-ssid-row" accessibilityRole="button">
        <WifiIcon size={18} />
        <Text style={[styles.ssidValue, !ssid && styles.ssidPlaceholder]}>
          {ssid || t('pair.wifi.ssid')}
        </Text>
        <View style={styles.badge}>
          <Text style={styles.badgeText}>{t('pair.wifi.badge_24g')}</Text>
        </View>
        <Text style={styles.arrow}>{panelOpen ? '▾' : '›'}</Text>
      </Pressable>
      {/* 扫描状态常驻区（AC-24/AC-26：扫描中/降级/空态就地可见，不藏在面板内） */}
      {scanning ? (
        <Text style={styles.scanNote} testID="pair2-scanning">{t('pair.wifi.scanning')}</Text>
      ) : null}
      {!scanning && scan && !scan.available ? (
        <Text style={styles.scanNoteWarn} testID="pair2-scan-degraded">{t(degradedKey(scan.reason ?? 'unavailable'))}</Text>
      ) : null}
      {!scanning && scan && scan.available && scan.items.length === 0 ? (
        <Text style={styles.scanNote} testID="pair2-scan-empty">{t('pair.wifi.scan_empty')}</Text>
      ) : null}
      {/* 重新扫描：扫描中禁用防重（AC-24/AC-26） */}
      <Pressable
        style={[styles.rescanBtn, scanning && styles.rescanDisabled]}
        onPress={triggerScan}
        disabled={scanning}
        testID="pair2-rescan"
        accessibilityRole="button">
        <Text style={styles.rescanText}>{t('pair.wifi.rescan')}</Text>
      </Pressable>
      {/* 扫描列表面板（AC-24：全量含 5G；CHK-5：末尾「添加其它网络」） */}
      {panelOpen ? (
        <View style={styles.ssidPanel} testID="pair2-ssid-panel">
          {/* 扫描候选列表：每行 SSID + 信号强/弱 + 加密锁标（CHK-1）；5G 项可见可点选（CHK-4） */}
          {!scanning && scan?.available
            ? scan.items.map((w) => (
                <Pressable key={w.ssid} style={styles.wifiItem} onPress={() => pickItem(w)} testID={`pair2-wifi-${w.ssid}`}>
                  <WifiIcon size={16} color={tokens.subText} />
                  <Text style={styles.wifiItemText}>{w.ssid}</Text>
                  {w.secure ? <View testID={`pair2-wifi-lock-${w.ssid}`}><LockIcon /></View> : null}
                  <Text style={styles.wifiSignal}>{signalLabel(w.rssi, t)}</Text>
                </Pressable>
              ))
            : null}
          {/* 「添加其它网络」：列表末尾常驻链接（CHK-5），点击展开手填框——改值的唯一通路 */}
          <Pressable style={styles.addOtherRow} onPress={() => setCustomOpen(true)} testID="pair2-add-other" accessibilityRole="button">
            <Text style={styles.addOtherText}>{t('pair.wifi.add_other')}</Text>
          </Pressable>
          {/* 手填框（仅经「添加其它网络」展开后出现；custom_hint 提示） */}
          {customOpen ? (
            <TextInput
              style={styles.input}
              value={ssid}
              onChangeText={(v) => {
                setSsid(v);
                setSelectedBand('unknown'); // 手填来源：频段未知 → 走启发式（U-1）
              }}
              testID="pair2-ssid"
              placeholder={t('pair.wifi.custom_hint')}
              placeholderTextColor={tokens.hint}
            />
          ) : null}
        </View>
      ) : null}
      {/* 密码 + 眼睛 SVG 显隐（显隐不改写实际值） */}
      <View style={styles.pwdRow}>
        <TextInput
          style={styles.input}
          value={password}
          onChangeText={setPassword}
          secureTextEntry={secure}
          testID="pair2-pwd"
          placeholder={t('pair.wifi.password_placeholder')}
          placeholderTextColor={tokens.hint}
        />
        <Pressable onPress={() => setSecure((v) => !v)} accessibilityLabel={t('pair.wifi.eye')} testID="pair2-eye">
          <Svg width={20} height={20} viewBox="0 0 24 24">
            <Path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6z" fill="none" stroke={tokens.accent} strokeWidth={2} />
            <Circle cx={12} cy={12} r={2.6} fill={secure ? 'none' : tokens.accent} stroke={tokens.accent} strokeWidth={2} />
          </Svg>
        </Pressable>
      </View>
      {/* 完整双频告警条（AC-18：warn 底描边容器 + 含双频合一后半句完整文案） */}
      <View style={styles.bandBox} testID="pair2-band">
        <Text style={styles.bandText}>{t('pair.wifi.band_hint_full')}</Text>
      </View>
      {/* 渐变下一步（三色渐变复刻；5G（频段/启发式）或字段空时禁用） */}
      <Pressable style={[styles.btn, (!valid || busy) && styles.btnDisabled]} disabled={!valid || busy} onPress={onNext} testID="pair2-next">
        <Svg style={StyleSheet.absoluteFill} width="100%" height="100%">
          <Defs>
            <LinearGradient id="pair2-btn-grad" x1="0" y1="0" x2="1" y2="0">
              <Stop offset="0" stopColor={tokens.accent} />
              <Stop offset="1" stopColor={tokens.ok} />
            </LinearGradient>
          </Defs>
          <Rect x="0" y="0" width="100%" height="100%" fill="url(#pair2-btn-grad)" rx={20} />
        </Svg>
        <Text style={styles.btnText}>{t('pair.wifi.next')}</Text>
      </Pressable>
      {/* 5G 提示两道并存（AC-27/CHK-4：点选 5G 项 → band_5g_unsupported；手填含 5G 关键词 → AC-18 原提示） */}
      {fiveGBand ? <Text style={styles.fiveGTip} testID="pair2-5g-tip">{t('pair.wifi.band_5g_unsupported')}</Text> : null}
      {fiveGKeyword ? <Text style={styles.fiveGTip} testID="pair2-5g-keyword-tip">{t('pair.wifi.band_hint')}</Text> : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: {flex: 1, backgroundColor: tokens.bg},
  content: {padding: tokens.space.lg},
  heroWrap: {alignItems: 'center', marginTop: tokens.space.md},
  heroDisc: {width: 72, height: 72, borderRadius: 36, backgroundColor: tokens.card, borderColor: tokens.accent, borderWidth: 1, alignItems: 'center', justifyContent: 'center'},
  title: {color: tokens.text, fontSize: tokens.fontSize.header, fontWeight: '700', textAlign: 'center', marginTop: tokens.space.md},
  subtitle: {color: tokens.subText, fontSize: tokens.fontSize.caption, textAlign: 'center', marginTop: tokens.space.xs, marginBottom: tokens.space.lg},
  ssidRow: {backgroundColor: tokens.card, borderRadius: tokens.radius.sm, padding: tokens.space.sm, flexDirection: 'row', alignItems: 'center', gap: tokens.space.sm},
  ssidValue: {flex: 1, color: tokens.text, fontSize: tokens.fontSize.body, fontWeight: '700'},
  ssidPlaceholder: {color: tokens.hint, fontWeight: '400'},
  badge: {backgroundColor: tokens.panel, borderRadius: tokens.radius.pill, paddingHorizontal: tokens.space.xs, paddingVertical: 2},
  badgeText: {color: tokens.ok, fontSize: tokens.fontSize.caption},
  arrow: {color: tokens.subText, fontSize: tokens.fontSize.body},
  ssidPanel: {backgroundColor: tokens.card, borderRadius: tokens.radius.sm, marginTop: tokens.space.xs, padding: tokens.space.sm, gap: tokens.space.xs},
  input: {backgroundColor: tokens.bg, borderRadius: tokens.radius.sm, color: tokens.text, padding: tokens.space.sm, borderWidth: 1, borderColor: tokens.line},
  wifiItem: {flexDirection: 'row', alignItems: 'center', gap: tokens.space.xs, paddingVertical: tokens.space.xs},
  wifiItemText: {flex: 1, color: tokens.text, fontSize: tokens.fontSize.caption},
  wifiSignal: {color: tokens.subText, fontSize: tokens.fontSize.caption},
  scanNote: {color: tokens.subText, fontSize: tokens.fontSize.caption, paddingVertical: tokens.space.xs},
  scanNoteWarn: {color: tokens.warn, fontSize: tokens.fontSize.caption, paddingVertical: tokens.space.xs},
  addOtherRow: {paddingVertical: tokens.space.xs, borderTopWidth: 1, borderTopColor: tokens.line, marginTop: tokens.space.xs},
  addOtherText: {color: tokens.accent, fontSize: tokens.fontSize.caption, fontWeight: '700'},
  rescanBtn: {alignSelf: 'flex-end', paddingVertical: 4, paddingHorizontal: tokens.space.sm, borderRadius: tokens.radius.pill, borderWidth: 1, borderColor: tokens.line},
  rescanDisabled: {opacity: 0.5},
  rescanText: {color: tokens.subText, fontSize: tokens.fontSize.caption},
  pwdRow: {marginTop: tokens.space.md, flexDirection: 'row', alignItems: 'center', gap: tokens.space.sm},
  bandBox: {backgroundColor: tokens.panel, borderColor: tokens.warn, borderWidth: 1, borderRadius: tokens.radius.sm, padding: tokens.space.sm, marginTop: tokens.space.md},
  bandText: {color: tokens.warn, fontSize: tokens.fontSize.caption},
  btn: {borderRadius: tokens.radius.pill, padding: tokens.space.sm, alignItems: 'center', marginTop: tokens.space.lg, overflow: 'hidden'},
  btnDisabled: {backgroundColor: tokens.line},
  btnText: {color: tokens.bg, fontSize: tokens.fontSize.body, fontWeight: '700'},
  fiveGTip: {color: tokens.warn, fontSize: tokens.fontSize.caption, textAlign: 'center', marginTop: tokens.space.xs},
});
