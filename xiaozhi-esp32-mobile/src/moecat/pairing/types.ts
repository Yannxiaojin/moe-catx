/**
 * 配网运行时类型（moecat-pairing，20261202_ble-provisioning · data-model §2）。
 * 字段与 data-model.md §2 逐字一致；所有结构仅内存态、不持久化。
 * Wi-Fi 密码只在内存中经标准 BluFi 握手后的加密帧下发，不写日志/界面状态/状态中心。
 */

/** 配网会话阶段（data-model §2.1） */
export type ProvisionStage =
  | 'idle'
  | 'scanning'
  | 'deviceConnected'
  | 'configuring'
  | 'awaitingResult'
  | 'success'
  | 'failed';

/** 失败原因枚举（data-model §2.5） */
export type FailureReason =
  | 'noDevice'
  | 'permissionDenied'
  | 'authFail'
  | 'noAp'
  | 'timeout'
  | 'deviceDisconnected'
  | 'cancelled'
  | 'unknown';

/** 配网会话（内存态，Pair1 建立 → Pair4/取消结束） */
export interface ProvisionSession {
  stage: ProvisionStage;
  deviceId: string | null;
  failureReason: FailureReason | null;
  startedAt: number;
  /** 〔20261203_pair-align / DM-CHA-03〕Pair2 提交的 Wi-Fi 名称（Pair4 展示用，不含密码） */
  ssid: string | null;
}

/** 配网发现项（单次扫描，界面显示友好名、内部按广播名过滤） */
export interface BleDeviceItem {
  id: string;
  name: string;
  rssi: number;
  bound: boolean;
}

/** Wi-Fi 凭据（仅内存，下发后立即释放） */
export interface WifiCredential {
  ssid: string;
  password: string;
}

/** 〔20261209_wifi-scan-list / DM-CHA-04〕手机侧扫描项（data-model §2.5；全量含 5G，UI 层负责选中后提示阻断） */
export interface WifiScanItem {
  /** 扫描到的网络名称（非空；UI 列表展示与点选填入的值） */
  ssid: string;
  /** 频段：'5g' 项全量呈现、选中后提示不支持并阻断提交（AC-27），'unknown' 按启发式（U-1） */
  band: '2.4g' | '5g' | 'unknown';
  /** 信号强度（dBm）；UI 映射「强/弱」渲染（CHK-1），取不到显示「—」 */
  rssi: number | null;
  /** 是否加密；渲染加密锁标（CHK-1），不参与凭据下发语义 */
  secure: boolean | null;
}

/** 〔20261209_wifi-scan-list / DM-CHA-04〕手机侧扫描结果包（data-model §2.6；内存态、不落盘不上传） */
export interface WifiScanResult {
  /** 全量扫描候选（含 5GHz 项，按 SSID 去重取最强）；空数组＝无可见网络或能力不可用 */
  items: WifiScanItem[];
  /** 手机侧扫描能力是否可用；false 时 UI 走降级提示（AC-26） */
  available: boolean;
  /** 不可用原因：能力缺失 / 权限拒绝 / 扫描失败 / 位置服务关（AC-35 专文案）；available=true 时为 null */
  reason: 'unavailable' | 'permissionDenied' | 'failed' | 'locationOff' | null;
}

/** 标准 BluFi 阶段事件（data-model §2.4） */
export type ProvisionStageEventKind =
  | 'bleConnected'
  | 'credentialSent'
  | 'wifiConnecting'
  | 'wifiOk'
  | 'wifiFail'
  | 'bound';

/** 阶段事件（由标准 BluFi 上报转译，单帧） */
export interface ProvisionStageEvent {
  stage: ProvisionStageEventKind;
  detail: string | null;
}

/**  cancellable 订阅返回 */
export type Unsubscribe = () => void;
