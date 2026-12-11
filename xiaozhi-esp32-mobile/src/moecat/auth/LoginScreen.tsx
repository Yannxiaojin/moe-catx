/**
 * 登录界面（moecat-auth UI-C1；归 20261103_moecat-auth）。
 * 视觉真源 = 原型 Login.dc.html（像素级规格见 specs/specs/moecat-auth/specify/xiaozhi-esp32-mobile-ui.md §3.1.1）。
 * 强制口径：界面零用户可见文案字面量（只经 t()，AC-10/S-1）、零色值字面量（只取 tokens.login.*，S-2）、
 * 零网络直连（上行只经 signIn/sendCode → 统一请求封装，S-7）、登录按钮不置灰不禁用（提交被拒时就地提示，AC-2）。
 * 2026-11-06 纠偏采纳：协议名可点击（登录屏在导航容器外渲染，就近以 Modal 查看器承载协议正文——
 * 正文为占位、待 moecat-protocol 法务文本；未勾选提交勾选框抖动动画）。
 * 2026-11-07 用户裁定：发送验证码真调服务端预留接口（成功才起倒计时）。
 */
import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
import { tokens } from '../theme/tokens';
import { useText } from '../i18n/index';
import type { MoeCatTextKey } from '../i18n/schema';
import { sendCode, signIn } from './index';
import { authErrorTextKey } from './types';
import type { AuthResult } from './types';
import { store } from '../store/store';
import type { ServerConfigState } from '../comm/serverConfig';
import { parseProxyPort } from '../comm/serverConfig';

const COUNTDOWN_SECONDS = 60;

/** 协议正文类型（协议名点击 → 就近 Modal 查看器承载） */
type ProtocolDoc = 'service' | 'privacy';

/** 登录 Logo（92×92 圆角 26 发光描边，原型内嵌 App 图标为 blob 资产未随仓交付——SVG 猫形占位标记，真资产就绪后经资源登记表接入） */
function LoginLogo(): React.ReactElement {
  return (
    <View style={styles.logo}>
      <Svg width={88} height={88} viewBox="0 0 88 88" fill="none">
        <Path d="M24 34 L31 17 L41 28" stroke={tokens.login.checkbox} strokeWidth={4} strokeLinecap="round" strokeLinejoin="round" />
        <Path d="M64 34 L57 17 L47 28" stroke={tokens.login.checkbox} strokeWidth={4} strokeLinecap="round" strokeLinejoin="round" />
        <Circle cx={44} cy={49} r={21} stroke={tokens.login.checkbox} strokeWidth={4} />
        <Circle cx={37} cy={47} r={2.5} fill={tokens.login.checkbox} />
        <Circle cx={51} cy={47} r={2.5} fill={tokens.login.checkbox} />
        <Path d="M39 55 Q44 59 49 55" stroke={tokens.login.checkbox} strokeWidth={3} strokeLinecap="round" />
      </Svg>
    </View>
  );
}

/** 第三方入口图标（复刻原型内联 SVG：微信气泡 / Apple / 一键闪电，stroke 1.8、26×26） */
function WechatIcon(): React.ReactElement {
  return (
    <Svg width={26} height={26} viewBox="0 0 24 24" fill="none">
      <Path
        d="M4 6h16a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-9l-5 4v-4H4a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1z"
        stroke={tokens.login.iconWechat}
        strokeWidth={1.8}
        strokeLinejoin="round"
      />
      <Circle cx={9} cy={11.5} r={0.9} fill={tokens.login.iconWechat} />
      <Circle cx={15} cy={11.5} r={0.9} fill={tokens.login.iconWechat} />
    </Svg>
  );
}

function AppleIcon(): React.ReactElement {
  return (
    <Svg width={26} height={26} viewBox="0 0 24 24" fill="none">
      <Rect x={6} y={2.5} width={12} height={19} rx={2.5} stroke={tokens.login.iconApple} strokeWidth={1.8} strokeLinejoin="round" />
      <Path d="M10.5 18.5h3" stroke={tokens.login.iconApple} strokeWidth={1.8} strokeLinecap="round" />
    </Svg>
  );
}

function OnekeyIcon(): React.ReactElement {
  return (
    <Svg width={26} height={26} viewBox="0 0 24 24" fill="none">
      <Path d="M13 3L5 13h6l-1 8 9-11h-6z" stroke={tokens.login.iconOnekey} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

/** 第三方入口（56×56 圆钮；点击就地提示「暂未开放」，AC-9 零鉴权请求） */
function ThirdPartyButton({
  label,
  icon,
  onTap,
}: {
  label: string;
  icon: React.ReactElement;
  onTap: () => void;
}): React.ReactElement {
  return (
    <Pressable style={styles.thirdBtn} accessibilityLabel={label} onPress={onTap}>
      {icon}
    </Pressable>
  );
}

export function LoginScreen(): React.ReactElement {
  const t = useText();
  // 服务端地址与代理：初值取 server 分区；Web 端恒 /api 不展示设置入口。
  const [serverConfig, setServerConfig] = useState<ServerConfigState>(() => {
    try {
      return store.read<ServerConfigState>('server');
    } catch {
      return { baseUrl: '', proxyHost: '', proxyPort: 0, proxyUsername: '', proxyPassword: '' };
    }
  });
  // 设置入口两端都显示（Web 端后端 CORS 全开放，服务器地址可改绝对地址直连）。
  // 代理配置两端均可编辑/保存（UI 一致）；真正下发原生仅在原生端生效，
  // Web 端保存后静默降级（applyProxy 不存在原生模块时返回 false，不影响其它功能）。
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [countdown, setCountdown] = useState(0);
  const [errorKey, setErrorKey] = useState<MoeCatTextKey | null>(null);
  /** 错误详情（服务端错误码 / 通道层失败原因原文），与 errorKey 配套展示 */
  const [errorDetail, setErrorDetail] = useState('');
  const [thirdHint, setThirdHint] = useState(false);
  const [protocolViewer, setProtocolViewer] = useState<ProtocolDoc | null>(null);
  const submittingRef = useRef(false);
  const sendingRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const shakeX = useRef(new Animated.Value(0)).current;

  // 卸载清理倒计时定时器（不泄漏）
  useEffect(
    () => () => {
      if (timerRef.current) clearInterval(timerRef.current);
    },
    [],
  );

  const clearError = (): void => {
    setErrorKey(null);
    setErrorDetail('');
  };

  /** 失败结果 → 错误文案键 + 详情（细分错误原因，不再统一提示） */
  const showFailure = (result: Extract<AuthResult, { ok: false }>): void => {
    setErrorKey(authErrorTextKey(result.reason));
    setErrorDetail(result.detail ?? '');
  };

  const onSendCode = (): void => {
    if (countdown > 0 || sendingRef.current) return; // 倒计时内/请求中重复点：不重置不重发（AC-3）
    sendingRef.current = true;
    sendCode(phone) // 服务端预留接口（2026-11-07 用户裁定：真调后端）
      .then((result) => {
        if (!result.ok) {
          showFailure(result);
          return;
        }
        setCountdown(COUNTDOWN_SECONDS); // 受理成功才启动倒计时
        if (timerRef.current) clearInterval(timerRef.current);
        timerRef.current = setInterval(() => {
          setCountdown((prev) => {
            if (prev <= 1) {
              if (timerRef.current) clearInterval(timerRef.current);
              return 0; // 归零后按钮恢复可点、再次点击重新从 60 开始（AC-3）
            }
            return prev - 1;
          });
        }, 1000);
      })
      .finally(() => {
        sendingRef.current = false;
      });
  };

  /** 勾选框抖动（2026-11-06 纠偏②）：仅动画反馈，不自动勾选 */
  const runShake = (): void => {
    Animated.sequence([
      Animated.timing(shakeX, { toValue: 8, duration: 60, useNativeDriver: true }),
      Animated.timing(shakeX, { toValue: -8, duration: 60, useNativeDriver: true }),
      Animated.timing(shakeX, { toValue: 5, duration: 50, useNativeDriver: true }),
      Animated.timing(shakeX, { toValue: -5, duration: 50, useNativeDriver: true }),
      Animated.timing(shakeX, { toValue: 0, duration: 60, useNativeDriver: true }),
    ]).start();
  };

  const onSubmit = (): void => {
    if (submittingRef.current) return; // 请求中防重入（AC-4：不产生第二次请求）
    submittingRef.current = true;
    signIn({ phone, code, agreed })
      .then((result) => {
        if (!result.ok) {
          showFailure(result);
          if (result.reason === 'agreed') {
            runShake(); // 命中 agreed 未勾选：额外抖动勾选框（纠偏②）
          }
        }
        // 成功：不在此导航——会话写入后由守卫链重求值挂载主界面（moecat-app 协议，AC-8）
      })
      .finally(() => {
        submittingRef.current = false;
      });
  };

  const isIos = Platform.OS === 'ios';
  const login = tokens.login;
  // 就绪态 = 四类本地校验全过（纯视觉差异；按钮两态均可点，AC-2）
  const ready = isPhoneReady(phone) && /^\d{6}$/.test(code) && agreed;

  return (
    <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      {/* 背景：顶部中心径向渐变（原型 radial-gradient(90% 40% at 50% 0%)，viewBox 390×844 slice 铺满） */}
      <Svg style={styles.fill} pointerEvents="none" viewBox="0 0 390 844" preserveAspectRatio="xMidYMid slice">
        <Defs>
          <RadialGradient
            id="loginBgGrad"
            gradientUnits="userSpaceOnUse"
            cx={0}
            cy={0}
            r={351}
            gradientTransform="translate(195 0) scale(1 0.962)"
          >
            <Stop offset="0" stopColor={login.bgInner} />
            <Stop offset="0.7" stopColor={login.bgOuter} />
          </RadialGradient>
        </Defs>
        <Rect x={0} y={0} width={390} height={844} fill="url(#loginBgGrad)" />
      </Svg>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.topBlock}>
          <LoginLogo />
          <Text style={styles.title}>{t('auth.title')}</Text>
          <Text style={styles.subtitle}>{t('auth.subtitle')}</Text>
        </View>

        <View style={styles.formBlock}>
        <View style={styles.fieldGroup}>
          <Text style={styles.fieldLabel}>{t('auth.field.phone')}</Text>
          <View style={styles.fieldBox}>
            <Text style={styles.dialCode}>{t('auth.phone.dial_code')}</Text>
            <View style={styles.dialDivider} />
            <TextInput
              style={[styles.input, styles.inputPhone]}
              placeholder={t('auth.phone.placeholder')}
              placeholderTextColor={login.inputPlaceholder}
              keyboardType="number-pad"
              value={phone}
              onChangeText={(v) => {
                setPhone(v);
                clearError(); // 改手机号清上一次失败提示（AC-2）
              }}
            />
          </View>
        </View>

        <View style={styles.fieldGroup}>
          <Text style={styles.fieldLabel}>{t('auth.field.code')}</Text>
          <View style={[styles.fieldBox, styles.fieldBoxCode]}>
            <TextInput
              style={[styles.input, styles.inputCode]}
              placeholder={t('auth.code.placeholder')}
              placeholderTextColor={login.inputPlaceholder}
              keyboardType="number-pad"
              maxLength={6}
              value={code}
              onChangeText={(v) => {
                setCode(v);
                clearError();
              }}
            />
            <Pressable
              style={[styles.sendBtn, countdown > 0 ? styles.sendBtnCooldown : styles.sendBtnNormal]}
              onPress={onSendCode}
              disabled={countdown > 0}
              accessibilityLabel={t('auth.code.send')}
            >
              <Text style={[styles.sendText, ...(countdown > 0 ? [styles.sendTextCooldown] : [])]}>
                {countdown > 0 ? t('auth.code.countdown', { s: countdown }) : t('auth.code.send')}
              </Text>
            </Pressable>
          </View>
        </View>

        <View style={styles.agreeRow}>
          <Animated.View style={{ transform: [{ translateX: shakeX }] }}>
            <Pressable
              style={[styles.checkbox, agreed && styles.checkboxOn]}
              onPress={() => {
                setAgreed((v) => !v);
                clearError();
              }}
              accessibilityLabel={t('auth.agreement.prefix')}
            >
              {agreed ? <Text style={styles.checkboxTick}>{'✓'}</Text> : null}
            </Pressable>
          </Animated.View>
          <Text style={styles.agreeText}>
            {t('auth.agreement.prefix')}
            <Text
              style={styles.agreeLink}
              onPress={() => setProtocolViewer('service')}
              accessibilityLabel={t('auth.protocol.service')}
            >
              {t('auth.protocol.service')}
            </Text>
            {t('auth.agreement.mid')}
            <Text
              style={styles.agreeLink}
              onPress={() => setProtocolViewer('privacy')}
              accessibilityLabel={t('auth.protocol.privacy')}
            >
              {t('auth.protocol.privacy')}
            </Text>
            {t('auth.agreement.suffix')}
          </Text>
        </View>

        {/* 登录按钮：包裹层定高裁剪 + 内层按压面；就绪态渐变+阴影 / 未就绪底色 opacity 0.7——两态都不置灰不禁用（AC-2） */}
        <View style={[styles.submitWrap, ready ? styles.submitReady : styles.submitIdle]}>
          <Pressable style={styles.submitInner} onPress={onSubmit} accessibilityLabel={t('auth.submit')}>
            {ready ? (
              <Svg style={styles.fill} pointerEvents="none" viewBox="0 0 342 56" preserveAspectRatio="none">
                <Defs>
                  <LinearGradient id="loginBtnGrad" x1="0" y1="0" x2="1" y2="0">
                    <Stop offset="0" stopColor={login.submitGradient[0]} />
                    <Stop offset="0.6" stopColor={login.submitGradient[1]} />
                    <Stop offset="1" stopColor={login.submitGradient[2]} />
                  </LinearGradient>
                </Defs>
                <Rect x={0} y={0} width={342} height={56} rx={28} fill="url(#loginBtnGrad)" />
              </Svg>
            ) : null}
            <Text style={styles.submitText}>{t('auth.submit')}</Text>
          </Pressable>
        </View>
        <Text style={styles.hint}>{errorKey ? t(errorKey) : ''}</Text>
        {/* 错误详情：服务端错误码 / 通道层失败原因原文（细分错误原因的可查证据） */}
        <Text style={styles.errorDetail}>{errorDetail}</Text>
      </View>

      <View style={styles.bottomBlock}>
        <View style={styles.dividerRow}>
          <View style={styles.dividerLine} />
          <Text style={styles.otherText}>{t('auth.other')}</Text>
          <View style={styles.dividerLine} />
          {/* 设置入口：与其它登录方式同排（服务器地址与代理配置在此设置） */}
          <Pressable
            style={styles.settingsEntry}
            onPress={() => setSettingsOpen(true)}
            accessibilityLabel={t('auth.settings.entry')}
          >
            <Text style={styles.settingsEntryText}>{t('auth.settings.entry')}</Text>
          </Pressable>
        </View>
        <View style={styles.thirdRow}>
          <ThirdPartyButton label={t('auth.thirdparty.wechat')} icon={<WechatIcon />} onTap={() => setThirdHint(true)} />
          {isIos && <ThirdPartyButton label={t('auth.thirdparty.apple')} icon={<AppleIcon />} onTap={() => setThirdHint(true)} />}
          <ThirdPartyButton label={t('auth.thirdparty.onekey')} icon={<OnekeyIcon />} onTap={() => setThirdHint(true)} />
        </View>
        <View style={styles.labelRow}>
          <Text style={styles.thirdLabel}>{t('auth.thirdparty.wechat.label')}</Text>
          {isIos && <Text style={styles.thirdLabel}>{t('auth.thirdparty.apple.label')}</Text>}
          <Text style={styles.thirdLabel}>{t('auth.thirdparty.onekey.label')}</Text>
        </View>
        <Text style={styles.thirdHint}>{thirdHint ? t('auth.thirdparty.unavailable') : ''}</Text>
      </View>
      </ScrollView>

      {/* 设置面板（服务器地址 + 网络代理）——与「其它登录方式」同排的设置入口打开 */}
      <Modal
        visible={settingsOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setSettingsOpen(false)}
      >
        <View style={styles.settingsBackdrop}>
          <Pressable style={styles.settingsBackdropTap} onPress={() => setSettingsOpen(false)} />
          <View style={styles.settingsSheet}>
            <View style={styles.settingsHeader}>
              <Text style={styles.settingsTitle}>{t('auth.settings.title')}</Text>
              <Pressable
                style={styles.settingsClose}
                onPress={() => setSettingsOpen(false)}
                accessibilityLabel={t('auth.settings.close')}
              >
                <Text style={styles.settingsCloseText}>{'✕'}</Text>
              </Pressable>
            </View>
            <ScrollView style={styles.settingsBody} keyboardShouldPersistTaps="handled">
              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>{t('auth.field.server')}</Text>
                <View style={styles.fieldBox}>
                  <TextInput
                    style={[styles.input, styles.inputServer]}
                    placeholder={t('auth.server.placeholder')}
                    placeholderTextColor={login.inputPlaceholder}
                    keyboardType="url"
                    autoCapitalize="none"
                    autoCorrect={false}
                    value={serverConfig.baseUrl}
                    onChangeText={(v) => setServerConfig((prev) => ({ ...prev, baseUrl: v }))}
                  />
                </View>
                <Text style={styles.serverHint}>{t('auth.server.hint')}</Text>
              </View>

              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>{t('auth.field.proxy')}</Text>
                <View style={styles.fieldBox}>
                  <TextInput
                    style={[styles.input, styles.inputServer]}
                    placeholder={t('auth.proxy.host.placeholder')}
                    placeholderTextColor={login.inputPlaceholder}
                    autoCapitalize="none"
                    autoCorrect={false}
                    value={serverConfig.proxyHost}
                    onChangeText={(v) => setServerConfig((prev) => ({ ...prev, proxyHost: v }))}
                  />
                  <View style={styles.dialDivider} />
                  <TextInput
                    style={[styles.input, styles.inputServer, styles.proxyPortInput]}
                    placeholder={t('auth.proxy.port.placeholder')}
                    placeholderTextColor={login.inputPlaceholder}
                    keyboardType="number-pad"
                    maxLength={5}
                    value={serverConfig.proxyPort > 0 ? String(serverConfig.proxyPort) : ''}
                    onChangeText={(v) =>
                      setServerConfig((prev) => ({ ...prev, proxyPort: parseProxyPort(v) }))
                    }
                  />
                </View>
                <Text style={styles.serverHint}>{t('auth.proxy.hint')}</Text>
              </View>

              {/* 代理认证凭据（可选）：带认证的代理在 407 时动态附加 Basic 认证头 */}
              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>{t('auth.proxy.credential')}</Text>
                <View style={styles.fieldBox}>
                  <TextInput
                    style={[styles.input, styles.inputServer]}
                    placeholder={t('auth.proxy.username.placeholder')}
                    placeholderTextColor={login.inputPlaceholder}
                    autoCapitalize="none"
                    autoCorrect={false}
                    value={serverConfig.proxyUsername}
                    onChangeText={(v) => setServerConfig((prev) => ({ ...prev, proxyUsername: v }))}
                  />
                </View>
                <View style={[styles.fieldBox, styles.proxyPasswordBox]}>
                  <TextInput
                    style={[styles.input, styles.inputServer]}
                    placeholder={t('auth.proxy.password.placeholder')}
                    placeholderTextColor={login.inputPlaceholder}
                    autoCapitalize="none"
                    autoCorrect={false}
                    secureTextEntry
                    value={serverConfig.proxyPassword}
                    onChangeText={(v) => setServerConfig((prev) => ({ ...prev, proxyPassword: v }))}
                  />
                </View>
              </View>

              <Pressable
                style={styles.settingsSave}
                onPress={() => {
                  // 写 server 分区 → 写穿持久化 + 覆盖口更新 + 通道重装 + 代理/凭据下发原生
                  store.write('server', {
                    baseUrl: serverConfig.baseUrl,
                    proxyHost: serverConfig.proxyHost,
                    proxyPort: serverConfig.proxyPort,
                    proxyUsername: serverConfig.proxyUsername,
                    proxyPassword: serverConfig.proxyPassword,
                  });
                  setSettingsOpen(false);
                }}
                accessibilityLabel={t('auth.settings.save')}
              >
                <Text style={styles.settingsSaveText}>{t('auth.settings.save')}</Text>
              </Pressable>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* 协议正文查看器（2026-11-06 纠偏①：协议名可点击；登录屏在导航容器外，就近 Modal 承载；
          正文占位待 moecat-protocol 法务文本内置后替换） */}
      <Modal
        visible={protocolViewer !== null}
        transparent={false}
        animationType="slide"
        onRequestClose={() => setProtocolViewer(null)}
      >
        <View style={styles.viewerContainer}>
          <View style={styles.viewerHeader}>
            <Text style={styles.viewerTitle}>
              {protocolViewer === 'privacy' ? t('auth.protocol.privacy') : t('auth.protocol.service')}
            </Text>
            <Pressable
              style={styles.viewerClose}
              onPress={() => setProtocolViewer(null)}
              accessibilityLabel={t('auth.protocol.close')}
            >
              <Text style={styles.viewerCloseText}>{'✕'}</Text>
            </Pressable>
          </View>
          <ScrollView style={styles.viewerBody}>
            <Text style={styles.viewerText}>{t('auth.protocol.body.placeholder')}</Text>
          </ScrollView>
        </View>
      </Modal>
    </KeyboardAvoidingView>
  );
}

/** 手机号就绪：去空格/连字符分隔符后 11 位（规范 §3.1：允许分隔符） */
const isPhoneReady = (phone: string): boolean => /^1\d{10}$/.test(phone.replace(/[\s-]/g, ''));

const styles = StyleSheet.create({
  container: { flex: 1 },
  // 表单滚动容器：键盘弹起时可滚动到焦点输入框；contentContainer flexGrow 保持原先底部推靠布局
  scroll: { flex: 1 },
  scrollContent: { flexGrow: 1, paddingHorizontal: 24, paddingTop: 96, paddingBottom: 44 },
  // 绝对定位铺满（显式对象，配 pointerEvents=none：SVG 不参与布局与命中）
  fill: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  // 顶部：Logo + 标题 + 副标题（gap 12，居中）
  topBlock: { alignItems: 'center', gap: 12 },
  logo: {
    width: 92,
    height: 92,
    borderRadius: 26,
    borderWidth: 2,
    borderColor: tokens.login.logoBorder,
    backgroundColor: tokens.login.fieldBg,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    shadowColor: tokens.login.logoShadow,
    shadowOpacity: 1,
    shadowRadius: 17,
    shadowOffset: { width: 0, height: 0 },
    elevation: 8,
  },
  title: { fontSize: 24, fontWeight: '800', color: tokens.login.title },
  subtitle: { fontSize: 13, color: tokens.login.subtitle },
  // 表单区（原型 top:300：上块之后 marginTop 44；纵向 gap 12）
  formBlock: { marginTop: 44, gap: 12 },
  fieldGroup: { gap: 6 },
  fieldLabel: { fontSize: 13, fontWeight: '500', color: tokens.login.fieldLabel, paddingLeft: 4 },
  fieldBox: {
    height: 54,
    borderRadius: 16,
    backgroundColor: tokens.login.fieldBg,
    borderWidth: 1,
    borderColor: tokens.login.fieldBorder,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  fieldBoxCode: { paddingRight: 8 },
  dialCode: { fontFamily: tokens.fontDisplay, fontSize: 15, fontWeight: '600', color: tokens.login.dialCode },
  dialDivider: { width: 1, height: 18, backgroundColor: tokens.login.dialDivider },
  input: { flex: 1, fontSize: 16, color: tokens.login.title, paddingVertical: 0 },
  inputServer: { fontSize: 14 },
  serverHint: { fontSize: 11, lineHeight: 15, color: tokens.login.inputPlaceholder, paddingLeft: 4 },
  errorDetail: {
    fontSize: 11,
    lineHeight: 15,
    color: tokens.login.inputPlaceholder,
    paddingLeft: 4,
    marginTop: 2,
  },
  settingsEntry: { paddingHorizontal: 8, paddingVertical: 2 },
  settingsEntryText: { fontSize: 12, color: tokens.login.inputPlaceholder },
  settingsBackdrop: { flex: 1, backgroundColor: tokens.login.settingsScrim, justifyContent: 'flex-end' },
  settingsBackdropTap: { flex: 1 },
  settingsSheet: {
    backgroundColor: tokens.login.bgInner,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingHorizontal: 24,
    paddingTop: 16,
    paddingBottom: 32,
    maxHeight: '80%',
  },
  settingsHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  settingsTitle: { fontSize: 17, color: tokens.login.settingsSheetFg },
  settingsClose: { paddingHorizontal: 6, paddingVertical: 2 },
  settingsCloseText: { fontSize: 15, color: tokens.login.inputPlaceholder },
  settingsBody: { marginTop: 16 },
  proxyPortInput: { maxWidth: 80, textAlign: 'right' },
  // 代理密码框与账号框的行间距
  proxyPasswordBox: { marginTop: 10 },
  settingsSave: {
    marginTop: 28,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: tokens.login.submitGradient[1],
  },
  settingsSaveText: { fontSize: 15, color: tokens.login.settingsSheetFg },
  inputPhone: { letterSpacing: 1 },
  inputCode: { letterSpacing: 2 },
  // 发送按钮双态（原型 38 高 / 19 圆角 / 13px 600）
  sendBtn: { height: 38, borderRadius: 19, borderWidth: 1, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center' },
  sendBtnNormal: { backgroundColor: tokens.login.sendBg, borderColor: tokens.login.sendBorder },
  sendBtnCooldown: { borderColor: tokens.login.sendCooldownBorder },
  sendText: { fontSize: 13, fontWeight: '600', color: tokens.login.sendText },
  sendTextCooldown: { color: tokens.login.sendCooldownText },
  // 协议行（12px / 1.6 行高；勾选框 18×18）
  agreeRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingHorizontal: 4, paddingTop: 6 },
  checkbox: {
    width: 18,
    height: 18,
    marginTop: 2,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: tokens.login.inputPlaceholder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxOn: { borderColor: tokens.login.checkbox, backgroundColor: tokens.login.checkbox },
  checkboxTick: { fontSize: 12, lineHeight: 14, color: tokens.login.title },
  agreeText: { flex: 1, fontSize: 12, lineHeight: 19, color: tokens.login.agreeText },
  agreeLink: { color: tokens.login.checkbox, fontWeight: '600' },
  // 登录按钮（56 高 / 28 圆角 / 17px 700）：包裹层定高裁剪，内层为按压面
  submitWrap: {
    marginTop: 6,
    height: 56,
    borderRadius: 28,
    overflow: 'hidden',
  },
  submitInner: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  submitReady: {
    shadowColor: tokens.login.submitShadow,
    shadowOpacity: 1,
    shadowRadius: 15,
    shadowOffset: { width: 0, height: 10 },
    elevation: 12,
  },
  submitIdle: { backgroundColor: tokens.login.submitIdleBg, opacity: 0.7 },
  submitText: { fontSize: 17, fontWeight: '700', color: tokens.login.title },
  // 行内提示（居中，min-height 18）
  hint: { minHeight: 18, textAlign: 'center', fontSize: 12, color: tokens.login.hint },
  // 底部：分隔行 + 第三方入口 + 标签行
  bottomBlock: { marginTop: 'auto', alignItems: 'center', gap: 16 },
  dividerRow: { alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', gap: 12 },
  dividerLine: { flex: 1, height: 1, backgroundColor: tokens.login.divider },
  otherText: { fontSize: 12, color: tokens.login.otherText },
  thirdRow: { flexDirection: 'row', gap: 14 },
  thirdBtn: {
    width: 56,
    height: 56,
    borderRadius: 28,
    borderWidth: 1,
    borderColor: tokens.login.thirdBorder,
    backgroundColor: tokens.login.thirdBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  labelRow: { flexDirection: 'row', gap: 20 },
  thirdLabel: { fontSize: 12, color: tokens.login.otherText },
  thirdHint: { minHeight: 16, fontSize: 12, textAlign: 'center', color: tokens.login.otherText },
  // 协议正文查看器（Modal）
  viewerContainer: { flex: 1, backgroundColor: tokens.login.bgOuter, paddingTop: 64, paddingHorizontal: 24 },
  viewerHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 24 },
  viewerTitle: { fontSize: 19, fontWeight: '700', color: tokens.login.title },
  viewerClose: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: tokens.login.thirdBorder,
    backgroundColor: tokens.login.thirdBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  viewerCloseText: { fontSize: 16, color: tokens.login.title },
  viewerBody: { flex: 1 },
  viewerText: { fontSize: 14, lineHeight: 24, color: tokens.login.agreeText },
});
