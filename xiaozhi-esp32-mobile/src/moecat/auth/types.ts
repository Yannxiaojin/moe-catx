/**
 * moecat-auth 类型（moecat-auth data-model.md §2；会话分区形状归 moecat-app data-model §9.1——本组件只消费）。
 */
import type { MoeCatTextKey } from '../i18n/schema';

/** 会话分区值（形状单源 = moecat-app data-model §9.1，含第 13 轮新增的 token 字段；此处仅类型引用） */
export interface MoeCatSession {
  signedIn: boolean;
  /** 服务端签发的 JWT（moecat-app API-13：登录后凭据协议；signOut 清为 null） */
  token: string | null;
  phoneMasked?: string;
  signedInAt?: number;
  registered: boolean;
}

/**
 * 登录/验证码请求失败原因（细分口径：本地四类 + 服务端业务码 + 通道层失败码 + 兜底）。
 * 不再把服务端失败与网络失败笼统归为「登录失败/网络异常」——每类对应具体可执行的排查方向。
 */
export type AuthFailureReason =
  /** 未填手机号或验证码（本地） */
  | 'empty'
  /** 未勾选协议（本地） */
  | 'agreed'
  /** 手机号格式非法（本地） */
  | 'phone'
  /** 验证码格式非法（本地） */
  | 'code'
  /** 服务端判定参数非法（INVALID_PARAM） */
  | 'invalid_param'
  /** 服务端鉴权失败：验证码不匹配或账号不存在（UNAUTHORIZED） */
  | 'unauthorized'
  /** 账号已被禁用（UNAUTHORIZED + 禁用语义） */
  | 'disabled'
  /** 服务端内部异常（SERVER_ERROR） */
  | 'server_error'
  /** 响应体无法解析或不是统一响应体（多为地址填错、服务端非本应用） */
  | 'invalid_response'
  /** 响应成功但未签发 token */
  | 'invalid_token'
  /** 请求超时 */
  | 'timeout'
  /** 网络不可达：地址不可达 / 明文被系统拦截 / 代理不可用 */
  | 'unreachable'
  /** 未识别的失败码（兜底，透出原始 code） */
  | 'unknown';

/** 登录校验/鉴权结果（失败携带细分原因 + 可选原始详情） */
export type AuthResult =
  | { ok: true }
  | { ok: false; reason: AuthFailureReason; detail?: string };

/** 失败原因 → 文案键（界面就地提示；i18n-entries 登记清单） */
const REASON_TEXT_KEYS: Record<AuthFailureReason, MoeCatTextKey> = {
  empty: 'auth.error.empty',
  agreed: 'auth.error.agreed',
  phone: 'auth.error.phone',
  code: 'auth.error.code',
  invalid_param: 'auth.error.invalid_param',
  unauthorized: 'auth.error.unauthorized',
  disabled: 'auth.error.disabled',
  server_error: 'auth.error.server_error',
  invalid_response: 'auth.error.invalid_response',
  invalid_token: 'auth.error.invalid_token',
  timeout: 'auth.error.timeout',
  unreachable: 'auth.error.unreachable',
  unknown: 'auth.error.unknown',
};

/** 失败原因 → 文案键（界面就地提示；i18n-entries 登记清单） */
export function authErrorTextKey(reason: AuthFailureReason): MoeCatTextKey {
  return REASON_TEXT_KEYS[reason];
}

/**
 * 通道层/服务端失败码 → 失败原因。
 * - UNAUTHORIZED：服务端 message 含「禁用」时判为 disabled（账号状态语义），否则为验证码/账号不匹配；
 * - TIMEOUT / NETWORK_ERROR：通道层细分码（请求层已归一）；
 * - 其它非空 code：unknown（兜底，界面透出原始 code 便于排查）。
 */
export function authReasonFromCode(code: string | undefined, message?: string): AuthFailureReason {
  switch (code) {
    case 'INVALID_PARAM':
      return 'invalid_param';
    case 'UNAUTHORIZED':
      return message && message.includes('禁用') ? 'disabled' : 'unauthorized';
    case 'SERVER_ERROR':
      return 'server_error';
    case 'TIMEOUT':
      return 'timeout';
    case 'NETWORK_ERROR':
      return 'unreachable';
    case 'INVALID_RESPONSE':
      return 'invalid_response';
    default:
      return 'unknown';
  }
}
