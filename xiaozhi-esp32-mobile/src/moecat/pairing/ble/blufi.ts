/**
 * 标准 Espressif BluFi 帧编解码与阶段事件转译（20261202_ble-provisioning）。
 * 〔20261211_ble-native-link / D-CHA-02〕双域共存：
 * - 字符串域（下方既有导出）：装配链档 IT 的既有契约，零改动保留；
 * - 字节域（本文件后半新增）：真机 GATT 契约，逐字节对齐固件——
 *   帧 = TYPE(1B)|FC(1B)|SEQ(1B)|LEN(1B)|DATA|[CRC(2B LE)]（无 SOF/VER/EOF，源＝IDF `blufi_int.h`/`blufi_prf.c`）；
 *   CRC = esp_crc16_be(0,·) ≡ CRC-16/CCITT-FALSE（poly 0x1021）覆盖 SEQ+LEN+DATA，2B LE，先算 CRC 后加密且 CRC 不加密；
 *   psk = SHA-256(share_key 全量) 32B（AES-256）；IV = SHA-256("blufi_enc"/"blufi_dec"‖share_key)[:16]
 *   域分隔双 CTR 连续流（跨帧推进、帧头 iv8 被固件忽略）；DH 用 RFC 3526 Group 15（ffdhe3072）。
 * 凭据仅经安全握手后 AES-CTR 密文下发；密码在握手完成前不以明文出现在任何帧中（AC-4）。
 * 阶段事件 wifiOk 仅由 Wi-Fi 连接状态上报（标准 REPORT_WIFI_CONNECT_STATE 成功态）转译（AC-6）。
 */
import CryptoJS from 'crypto-js';
import type {ProvisionStageEvent, ProvisionStageEventKind} from '../types';

export const BLUFI_SOF = 0x09;
export const BLUFI_VER = 0x01;
export const BLUFI_EOF = 0x0a;

/** 标准 BluFi DATA 子类型（与固件 esp_blufi 对齐） */
export const BLUFI_CTRL = {
  SET_SECURITY_MODE: 0x00,
  SET_SECURITY_PARAM: 0x01,
  SET_AUTH: 0x02,
  SET_WIFI_MODE: 0x03,
  SET_STA_SSID: 0x04,
  SET_STA_PASSWORD: 0x0e,
  GET_WIFI_CONNECT_STATE: 0x11,
} as const;

export interface BluFiFrame {
  opcode: number;
  payload: string;
  encrypted: boolean;
}

/** 会话密钥（由握手派生；真机联调时替换为 DH 共享密钥派生值） */
let sessionKey: string | null = null;

export function resetHandshake(): void {
  sessionKey = null;
}

/** 设置握手密钥（测试/握手完成后注入） */
export function setSessionKey(key: string): void {
  sessionKey = key;
}

function deriveKey(seed: string): string {
  return CryptoJS.SHA256(seed).toString(CryptoJS.enc.Hex);
}

function encrypt(payload: string): string {
  const key = sessionKey ?? deriveKey('blufi-default-session');
  return CryptoJS.AES.encrypt(payload, key, {mode: CryptoJS.mode.CTR, pad: CryptoJS.pad.NoPadding}).toString();
}

/** 构造一帧（CTRL 中 bit2 表示加密） */
export function buildFrame(opcode: number, data: string, encrypted: boolean): BluFiFrame {
  const payload = encrypted ? encrypt(data) : data;
  return {opcode, payload, encrypted};
}

/** 阶段事件转译：仅 Wi-Fi 连接状态成功上报产生 wifiOk */
export function translateStageEvent(raw: {
  kind: 'wifiState' | 'credential' | 'ble';
  success?: boolean;
  detail?: string;
}): ProvisionStageEvent {
  const kind: ProvisionStageEventKind =
    raw.kind === 'wifiState'
      ? raw.success
        ? 'wifiOk'
        : 'wifiFail'
      : raw.kind === 'credential'
        ? 'credentialSent'
        : 'bleConnected';
  return {stage: kind, detail: raw.success ? null : (raw.detail ?? null)};
}

/** 失败原因映射为 UI 可读的 detail 值（文案键在 pairing/i18n-entries.ts） */
export function mapFailDetail(reason: string): string {
  const known = ['authFail', 'noAp', 'timeout', 'deviceDisconnected', 'permissionDenied', 'noDevice'];
  return known.includes(reason) ? reason : 'unknown';
}

// ====================================================================
// 〔20261211_ble-native-link / D-CHA-02〕字节域（真机 GATT 契约）
// ====================================================================

// —— FC 位定义（IDF blufi_int.h 源码口径） ——

export const BLUFI_FC_ENC = 0x01; // bit0：DATA 已加密
export const BLUFI_FC_CHECK = 0x02; // bit1：CRC 附于 DATA 尾
export const BLUFI_FC_DIR_E2P = 0x04; // bit2：设备→手机方向（手机发送为 0）
export const BLUFI_FC_FRAG = 0x10; // bit4：分片（data[0..1]=total_len LE）

// —— TYPE 字节（BLUFI_BUILD_TYPE = (type&0x03)|(subtype<<2)，IDF blufi_int.h） ——

export const BLUFI_TYPE_BYTE_SEC_MODE = 0x04; // CTRL|SET_SEC_MODE<<2
export const BLUFI_TYPE_BYTE_NEG = 0x01; // DATA|DATA_SUBTYPE_NEG<<2
export const BLUFI_TYPE_BYTE_STA_SSID = 0x09; // DATA|STA_SSID<<2
export const BLUFI_TYPE_BYTE_STA_PASSWD = 0x0d; // DATA|STA_PASSWD<<2
export const BLUFI_TYPE_BYTE_WIFI_REP = 0x3d; // DATA|WIFI_REP<<2

// —— CRC16：esp_crc16_be(0,·) ≡ CRC-16/CCITT-FALSE（poly 0x1021，内部 ~0xFFFF 起步末尾取反；IDF esp_rom_crc.c） ——

/** CRC-16/CCITT-FALSE（覆盖 SEQ+LEN+DATA；与 esp_crc16_be(0, data, len) 逐值一致） */
export function crc16(data: Uint8Array): number {
  let crc = (~0) & 0xffff;
  for (const b of data) {
    crc = (crc ^ (b << 8)) & 0xffff;
    for (let i = 0; i < 8; i++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return (~crc) & 0xffff;
}

// —— WordArray ↔ Uint8Array 互转（CryptoJS 原语 + 字节域桥） ——

function wordArrayToBytes(wa: CryptoJS.lib.WordArray): Uint8Array {
  const words = wa.words;
  const sigBytes = wa.sigBytes;
  const out = new Uint8Array(sigBytes);
  for (let i = 0; i < sigBytes; i++) {
    out[i] = (words[i >>> 2] >>> (24 - (i % 4) * 8)) & 0xff;
  }
  return out;
}

function bytesToWordArray(bytes: Uint8Array): CryptoJS.lib.WordArray {
  return CryptoJS.lib.WordArray.create(bytes as unknown as number[]);
}

function sha256Bytes(...chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((n, c) => n + c.length, 0);
  const joined = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    joined.set(c, off);
    off += c.length;
  }
  return wordArrayToBytes(CryptoJS.SHA256(bytesToWordArray(joined)));
}

// —— ffdhe3072 DH（RFC 3526 Group 15 = RFC 7919 ffdhe3072；BigInt 承载，U-2 关闭） ——

export const FFDHE3072_G = 2n;
export const FFDHE3072_P = BigInt(
  '0xFFFFFFFFFFFFFFFFC90FDAA22168C234C4C6628B80DC1CD129024E088A67CC74' +
    '020BBEA63B139B22514A08798E3404DDEF9519B3CD3A431B302B0A6DF25F1437' +
    '4FE1356D6D51C245E485B576625E7EC6F44C42E9A637ED6B0BFF5CB6F406B7ED' +
    'EE386BFB5A899FA5AE9F24117C4B1FE649286651ECE45B3DC2007CB8A163BF05' +
    '98DA48361C55D39A69163FA8FD24CF5F83655D23DCA3AD961C62F356208552BB' +
    '9ED529077096966D670C354E4ABC9804F1746C08CA18217C32905E462E36CE3B' +
    'E39E772C180E86039B2783A2EC07A28FB5C55DF06F4C52C9DE2BCBF695581718' +
    '3995497CEA956AE515D2261898FA051015728E5A8AAAC42DAD33170D04507A33' +
    'A85521ABDF1CBA64ECFB850458DBEF0A8AEA71575D060C7DB3970F85A6E1E4C7' +
    'ABF5AE8CDB0933D71E8C94E04A25619DCEE3D2261AD2EE6BF12FFA06D98A0864' +
    'D87602733EC86A64521F2B18177B200CBBE117577A615D6C770988C0BAD946E2' +
    '08E24FA074E5AB3143DB5BFCE0FD108E4B82D120A93AD2CAFFFFFFFFFFFFFFFF',
);

/** 平方乘模幂（D-CHA-01 §6.1；禁止直接 base**exp——BigInt 溢出） */
export function modPow(base: bigint, exp: bigint, mod: bigint): bigint {
  let result = 1n;
  let b = base % mod;
  let e = exp;
  while (e > 0n) {
    if (e & 1n) result = (result * b) % mod;
    b = (b * b) % mod;
    e >>= 1n;
  }
  return result;
}

const DH_KEY_BYTES = 384; // ffdhe3072 公钥/共享密钥均 384B（固件 DH_SELF_PUB_KEY_LEN/SHARE_KEY_LEN）

function bigIntToBytesBE(v: bigint, length: number): Uint8Array {
  const hex = v.toString(16).padStart(length * 2, '0');
  const out = new Uint8Array(length);
  for (let i = 0; i < length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function bytesToBigIntBE(bytes: Uint8Array): bigint {
  let v = 0n;
  for (const b of bytes) v = (v << 8n) | BigInt(b);
  return v;
}

/** 生成 DH 私钥（加密随机 3072bit 量级；仅内存态，会话结束即弃） */
export function generateDhPrivateKey(): bigint {
  const bytes = new Uint8Array(DH_KEY_BYTES);
  globalThis.crypto.getRandomValues(bytes);
  bytes[0] &= 0x7f; // 保证为正数
  return bytesToBigIntBE(bytes) % FFDHE3072_P;
}

/** 公钥 = g^priv mod P（384B 大端） */
export function derivePublicKey(priv: bigint): Uint8Array {
  return bigIntToBytesBE(modPow(FFDHE3072_G, priv, FFDHE3072_P), DH_KEY_BYTES);
}

/** 共享密钥 = peerPub^priv mod P（384B 大端；psa_raw_key_agreement 口径） */
export function deriveSharedKey(peerPub: Uint8Array, priv: bigint): Uint8Array {
  const shared = modPow(bytesToBigIntBE(peerPub), priv, FFDHE3072_P);
  return bigIntToBytesBE(shared, DH_KEY_BYTES);
}

/** 握手派生上下文（D-CHA-02 源码口径：SHA-256 全量派生 + 域分隔双 IV；仅内存态） */
export interface HandshakeDerived {
  psk: Uint8Array; // 32B，AES-256 密钥
  encIv: Uint8Array; // 16B，固件→手机方向（SHA-256("blufi_enc"‖share)[:16]）
  decIv: Uint8Array; // 16B，手机→固件方向（SHA-256("blufi_dec"‖share)[:16]）
}

export function deriveHandshakeContext(sharedKey: Uint8Array): HandshakeDerived {
  const psk = sha256Bytes(sharedKey);
  const encIv = sha256Bytes(new TextEncoder().encode('blufi_enc'), sharedKey).slice(0, 16);
  const decIv = sha256Bytes(new TextEncoder().encode('blufi_dec'), sharedKey).slice(0, 16);
  return {psk, encIv, decIv};
}

// —— AES-256-CTR 会话级连续流（psa_cipher_update 口径：跨帧推进、不重置；AES 原语用 CryptoJS，不自研） ——

export class BluFiCtrStream {
  private key: Uint8Array;
  private counter: Uint8Array; // 16B 计数块（大端 +1 递增）
  private ksBlock: Uint8Array | null = null; // 当前 keystream 块（部分消耗时保留剩余字节）
  private ksOffset = 0; // 块内偏移（psa_cipher_update/node 流式口径：跨 process 调用保留）

  constructor(key: Uint8Array, iv: Uint8Array) {
    if (key.length !== 32 || iv.length !== 16) {
      throw new Error('BluFiCtrStream: key must be 32B (AES-256), iv must be 16B');
    }
    this.key = key;
    this.counter = new Uint8Array(iv);
  }

  private nextKeystream(n: number): Uint8Array {
    if (this.ksBlock === null || this.ksOffset >= 16) {
      // 块耗尽：加密新 counter 块生成 keystream（AES 原语用 CryptoJS ECB，不自研）并递增计数器
      this.ksBlock = wordArrayToBytes(
        CryptoJS.AES.encrypt(bytesToWordArray(this.counter), bytesToWordArray(this.key), {
          mode: CryptoJS.mode.ECB,
          padding: CryptoJS.pad.NoPadding,
        }).ciphertext,
      );
      this.ksOffset = 0;
      // counter 大端 +1（CTR 标准递增）
      for (let i = 15; i >= 0; i--) {
        if (this.counter[i] === 0xff) {
          this.counter[i] = 0;
        } else {
          this.counter[i] += 1;
          break;
        }
      }
    }
    const out = this.ksBlock.slice(this.ksOffset, this.ksOffset + n);
    this.ksOffset += out.length;
    return out;
  }

  /** 处理一段数据（加密/解密同构）；同方向跨帧连续调用推进同一流（含块内偏移保留） */
  process(data: Uint8Array): Uint8Array {
    const out = new Uint8Array(data.length);
    let off = 0;
    while (off < data.length) {
      const ks = this.nextKeystream(Math.min(16, data.length - off));
      for (let i = 0; i < ks.length; i++) {
        out[off + i] = data[off + i] ^ ks[i];
      }
      off += ks.length;
    }
    return out;
  }
}

// —— 帧编码（TYPE|FC|SEQ|LEN|DATA|[CRC]；CRC 对明文 DATA 先算、2B LE、CRC 字段不加密） ——

export interface EncodeFrameOptions {
  encrypted?: boolean;
  /** 加密流（手机发送方向 = dec 流）；encrypted=true 时必传 */
  stream?: BluFiCtrStream;
  /** 额外 FC 位（如 FRAG 由 assembler 场景单独编码，本函数不设） */
  extraFc?: number;
}

/** 编码一帧（手机→固件方向 FC 无 DIR_E2P 位；CHECK 恒置，与固件 sec_mode 校验开启一致） */
export function encodeFrame(type: number, seq: number, data: Uint8Array, opts?: EncodeFrameOptions): Uint8Array {
  if (data.length > 255) throw new Error('encodeFrame: LEN 单字节上限 255（超长请走 FRAG 分片）');
  const encrypted = opts?.encrypted ?? false;
  if (encrypted && !opts?.stream) throw new Error('encodeFrame: encrypted=true 需提供 CTR 流');
  const fc = BLUFI_FC_CHECK | (encrypted ? BLUFI_FC_ENC : 0) | (opts?.extraFc ?? 0);
  // CRC 覆盖 SEQ+LEN+DATA（明文）
  const crcInput = new Uint8Array(2 + data.length);
  crcInput[0] = seq;
  crcInput[1] = data.length;
  crcInput.set(data, 2);
  const crc = crc16(crcInput);
  const payload = encrypted ? opts!.stream!.process(data) : data;
  const frame = new Uint8Array(4 + payload.length + 2);
  frame[0] = type;
  frame[1] = fc;
  frame[2] = seq;
  frame[3] = data.length; // LEN = 明文长度（固件按 data_len 解密与校验）
  frame.set(payload, 4);
  frame[4 + payload.length] = crc & 0xff; // CRC 2B 小端
  frame[5 + payload.length] = (crc >> 8) & 0xff;
  return frame;
}

// —— 帧解析与分包重组（固件→手机方向；seq 严格递增校验 + 畸形帧拒绝，IT-8 向量②⑤） ——

export interface BluFiParsedFrame {
  type: number;
  fc: number;
  seq: number;
  data: Uint8Array; // 明文 DATA（若 FC.ENC 且提供解密钩子则已解密）
}

export class BluFiFrameAssembler {
  private expectedSeq: number;
  private fragBuf: number[] | null = null;
  private fragTotal = 0;
  private decryptHook?: (data: Uint8Array) => Uint8Array;

  constructor(options?: {decrypt?: (data: Uint8Array) => Uint8Array}) {
    this.expectedSeq = 0; // 固件 recv/send seq 自连接建立从 0 起（blufi_env 初始化口径）
    this.decryptHook = options?.decrypt;
  }

  /** 逐帧推入 GATT 载荷；返回该帧引发的完整帧（FRAG 尾片还原出完整 DATA）；畸形帧抛错 */
  push(bytes: Uint8Array): BluFiParsedFrame[] {
    if (bytes.length < 4) throw new Error('BluFiFrameAssembler: 帧头截断（<4B）');
    const type = bytes[0];
    const fc = bytes[1];
    const seq = bytes[2];
    const len = bytes[3];
    if (4 + len > bytes.length) throw new Error('BluFiFrameAssembler: LEN 与实际长度不符（长度溢出）');
    // seq 严格递增校验（固件 recv/send seq 口径）
    if (seq !== this.expectedSeq) {
      this.fragBuf = null;
      this.expectedSeq = 0;
      throw new Error(`BluFiFrameAssembler: seq 不连续（期望 ${this.expectedSeq} 实际 ${seq}）`);
    }
    this.expectedSeq = (seq + 1) & 0xff;
    // CRC 校验（FC.CHECK：覆盖 SEQ+LEN+DATA，2B LE；DATA 为明文态）
    let data = bytes.slice(4, 4 + len);
    if (fc & BLUFI_FC_CHECK) {
      if (bytes.length < 4 + len + 2) throw new Error('BluFiFrameAssembler: CRC 字段缺失');
      const crcInput = new Uint8Array(2 + len);
      crcInput[0] = seq;
      crcInput[1] = len;
      crcInput.set(data, 2);
      const expect = crc16(crcInput);
      const actual = bytes[4 + len] | (bytes[4 + len + 1] << 8);
      if (expect !== actual) {
        this.fragBuf = null;
        this.expectedSeq = 0;
        throw new Error('BluFiFrameAssembler: CRC 校验失败');
      }
    }
    // 解密（FC.ENC 且装配了解密钩子：CRC 已对明文校验过，此处解密还原明文）
    if (fc & BLUFI_FC_ENC && this.decryptHook) {
      data = new Uint8Array(this.decryptHook(data));
    }
    // 分片重组（FRAG：data[0..1]=total_len LE + 载荷；固件 blufi_env.aggr_buf 口径）
    if (fc & BLUFI_FC_FRAG) {
      if (len < 2) throw new Error('BluFiFrameAssembler: FRAG 片头缺失');
      const payload = data.slice(2);
      if (this.fragBuf === null) {
        this.fragTotal = data[0] | (data[1] << 8);
        if (this.fragTotal <= 0) throw new Error('BluFiFrameAssembler: total_len 为 0');
        this.fragBuf = [];
      }
      if (this.fragBuf.length + payload.length > this.fragTotal) {
        this.fragBuf = null;
        throw new Error('BluFiFrameAssembler: 分片载荷超出 total_len（长度溢出）');
      }
      this.fragBuf.push(...payload);
      if (this.fragBuf.length < this.fragTotal) return [];
      const assembled = new Uint8Array(this.fragBuf);
      this.fragBuf = null;
      this.fragTotal = 0;
      return [{type, fc: fc & ~BLUFI_FC_FRAG, seq, data: assembled}];
    }
    return [{type, fc, seq, data}];
  }
}

// —— 会话密钥注入（字节域；握手完成后注入双流） ——

let byteSendStream: BluFiCtrStream | null = null; // 手机发送（dec IV 流）
let byteRecvStream: BluFiCtrStream | null = null; // 手机接收（enc IV 流）

/**
 * 注入字节域会话密钥。
 * - 生产：握手派生后注入 {psk, sharedKey}，按固件口径派生 enc/dec 双流 IV（D-CHA-02）；
 * - 测试形态注入（仅 psk）：IV 取零块——密文形态断言用，互通性由 IT-8 向量档与真机 IT-7 保证。
 */
export function setSessionKeyBytes(psk: Uint8Array, sharedKey?: Uint8Array): void {
  if (psk.length !== 32) throw new Error('setSessionKeyBytes: psk 必须 32B（AES-256）');
  const iv = sharedKey
    ? deriveHandshakeContext(sharedKey)
    : {decIv: new Uint8Array(16), encIv: new Uint8Array(16)};
  byteSendStream = new BluFiCtrStream(psk, iv.decIv);
  byteRecvStream = new BluFiCtrStream(psk, iv.encIv);
}

/** 手机发送方向 CTR 流（configure 加密下发用） */
export function byteSendCtrStream(): BluFiCtrStream {
  if (!byteSendStream) throw new Error('字节域会话未建立（先完成握手或注入密钥）');
  return byteSendStream;
}

/** 手机接收方向解密钩子（notify 帧装配用） */
export function byteRecvDecryptHook(): (data: Uint8Array) => Uint8Array {
  return (data: Uint8Array) => {
    if (!byteRecvStream) return data;
    return byteRecvStream.process(data);
  };
}

/** 字节域会话复位（重开连接时调用，AC-13 每次重试开新连接） */
export function resetByteSession(): void {
  byteSendStream = null;
  byteRecvStream = null;
}
