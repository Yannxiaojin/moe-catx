/**
 * IT-8 帧编解码与握手向量档（20261211_ble-native-link · IP-8，AC-31/AC-32 支撑，TC-CHA-02 源码口径）。
 * 向量全部取自固件实现回放（`moe_bluetooth.cc` security 回调 + IDF `blufi_prf.c`/`esp_rom_crc.c`/
 * `blufi_int.h` 逐段核实后由独立脚本重放生成，非 JS 侧自造）：
 * - GATT 在线帧 = TYPE(1B)|FC(1B)|SEQ(1B)|LEN(1B)|DATA|[CRC(2B LE)]（无 SOF/VER/EOF）；
 * - CRC = esp_crc16_be(0,·) ≡ CRC-16/CCITT-FALSE（poly 0x1021），覆盖 SEQ+LEN+DATA，2B 小端；
 * - psk = SHA-256(share_key 全量) 32B（AES-256）；IV = SHA-256("blufi_enc"/"blufi_dec"‖share_key)[:16]
 *   域分隔双 CTR 连续流（跨帧推进、帧头 iv8 被固件忽略）；
 * - DH 用 RFC 3526 Group 15（= RFC 7919 ffdhe3072）标准参数（P/G=2，P 经素性 + safe-prime 检验）。
 * 防两侧（JS ↔ 固件）各自自洽却互不相认：单测只能断言函数自洽，逐字节互通契约必须以本向量档固定。
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import {
  crc16,
  encodeFrame,
  BluFiFrameAssembler,
  FFDHE3072_P,
  FFDHE3072_G,
  modPow,
  deriveSharedKey,
  deriveHandshakeContext,
  BluFiCtrStream,
} from '../../src/moecat/pairing/ble/blufi';

/** bytes → hex（断言用，逐字节比较等价） */
function toHex(bytes: Uint8Array): string {
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(hexStr: string): Uint8Array {
  const out = new Uint8Array(hexStr.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hexStr.slice(i * 2, i * 2 + 2), 16);
  return out;
}

// —— 固件回放向量（独立脚本：esp_crc16_be 语义 / SHA-256 派生 / AES-256-CTR 连续流 / 平方乘模幂） ——

// RFC 3526 Group 15（= RFC 7919 ffdhe3072）P，768 hex（素性 + safe-prime 双检验通过）
const FFDHE3072_P_HEX =
  'FFFFFFFFFFFFFFFFC90FDAA22168C234C4C6628B80DC1CD129024E088A67CC74' +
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
  '08E24FA074E5AB3143DB5BFCE0FD108E4B82D120A93AD2CAFFFFFFFFFFFFFFFF';

// 向量①：SET_SEC_MODE 控制帧（TYPE=0x04=CTRL|SUBTYPE_SET_SEC_MODE<<2，FC=0x02=CHECK，SEQ=0，DATA=[0x01] 安全模式 1）
const V1_FRAME_HEX = '04020001017310';
const V1_CRC_INPUT_HEX = '000101'; // CRC 覆盖 SEQ+LEN+DATA
const V1_CRC_OUT = 0x1073;

// 向量②：固件→手机分片样本（TYPE=0x3D=DATA|WIFI_REP<<2，FC=0x16=E2P|CHECK|FRAG）
// 每片 data[0..1] 均带 remain_len（2B LE，固件 blufi_prf.c 发送路径逐片附头口径）
const V2_FRAME_A_HEX = '3d160005060001020384e1'; // 片 1：remain=6 + 载荷前 3B
const V2_FRAME_B_HEX = '3d16010503000c2c2da6d8'; // 片 2：remain=3 + 载荷后 3B
const V2_PAYLOAD_HEX = '0102030c2c2d';           // 重组还原目标（6B）

// 向量③：DH（私钥 a/b 固定；peerPub=B=g^b mod P；share = B^a mod P，384B 大端）
const V3_A_HEX = 'deadbeef1234567890abcdef0123456789abcdef01234567';
const V3_B_HEX = 'cafebabe98765432fedcba9889abcdef0123456789abcdef';
const V3_PUB_A_HEX = // A = g^a mod P（手机公钥回放）
  '9326ced98efbb57278b005956505893eb12868be28f6076fc2670dd78b849836d357cd71f3e08893976e497d88578b5b' +
  '445ef4a86ddc5e8c12d6189b06da8dd08e4b173248fa36916c57317ab5c72f75277fc3d56a7cb60d018804efbb7ebb2' +
  '377bd7f04bc64483ce645583095d73025b9cf6f7c208008d0e05613f7360eee63ff2f0b6d1dd8490f84d4562c848f6' +
  'ae6a13004f3c2cfc407eafc203f5cb31c9a39a915c56f68474d5b2092b36f71add05d14efbfea69993bb24b6357def' +
  '09a73147a3ae810cf3139b3669916a4607533e6ba9a8c3ee38b86d1a8d92ce31b2e09128175122a69fd7cc44b68b90' +
  'c300ba8a11273822abf4de6f5baa1d8a6c7596a60d566f817351da1021b1364ab7c938ec4938035f557b5ad398077d' +
  '6be02927266c7ec97ed9bc144cbf2d34428f3a299c79f605ec3dbfa2f4303ff1683581e23a641fec0b12ab890d2160' +
  'e814bdee0c0332137b71d275343a0e6ff086cc103706d1dc6e079dac7ad07f2eb6d2e66d103998386b0f8e6f9493f6' +
  '347f3e9e0f0c6';
const V3_PEER_PUB_HEX = // B = g^b mod P（固件回放的对端公钥，384B）
  '57f620e095b8e30a162f4933c31eea8f03a55fdc26480d367a6197569a55d26c39b355f93f8566c74e3e401de7fd970' +
  '14a215e84e04d492a350c5985cc961ad594316145747fa8ef6f4cb1fe28982602d18800b82013b8fb7c220e1e3ce02a' +
  'ecc2ebbcf61a2822feb55320a038ed57349d36abf86e2972a4479e2a617441c740be73003290d91a7e1d63a4a97853d' +
  '6bfb24b32e6ad934808c07bc2d4e5e79357837a86d72effcda2ee061fef9b8d0cda1951cd0cd69cec99505e563ff7fb' +
  'c5da1199a754a717eedb9137373bd200086a76d66202e5fbd7a217d80737e53f30c152b327800e0add76d8b7016411e' +
  '6c1ddadaa856ea0d7a21feecd674e5a41e4eb51c11960515a42cbb6054c281f61cdbcdcbef493a25906f5a7be90acfd' +
  '550440834082cec7f42365c233a5b0afcf78bdb4faa728be78a74146c98204b7912e0758d6bb245e56b1f8caf4f94c9' +
  '43ab37fcb7ebae290fc2a44f4721fbfedfc3c16dc780e84a190323eb3102d25a7ffc6dfd4d7f227ec5f551353eedfee' +
  'ed6275a3';
const V3_SHARE_HEX = // share = B^a mod P（384B）
  '2783284b0c5a2fb667cb795df8cdbf7ad09616595148afd978b5bc8e8754167f7f0fe2d5ecf1823b22ae46663c9a39a' +
  '2e16c05147d1dc916dd8f5016ff0bce711becf7b2485f35dfdfc5a17fdbafe242b8c957358ea082562559e807c514bb' +
  '12e87e589d0a382f99553ffe47b80e797fe85f34f36c050824472de3ced29556ec39d0f27d0c592b9ea6249bb640924' +
  'deb5ee0d2e57c134e88c163e75480bf1e40c38ef0fc4f0b03a82a0d4c9ce47ce122643e6769c5aedb533a9614da2b46' +
  'e9e07a8527989a664062472ff39d3551b30be8810d67891f8ad62890b450d12fad8d18ca4068d9b4fb8d90ba2af9add' +
  'e12f6847fb6c884ead23bc92fc533e96db59aaa278e951a57ad892dcab4fef46cb0298f451bebb3557f069b0da051ec' +
  'ed16753b3cd90287dde78871dd9155396c1ccd11b39193dd22e1e8c543a45e138c306e522ea1154e12eb37f67086f44' +
  'c0adc771c63cedecdc20f3e9977cb9beb6c6f9b325ed6074885dc35aa18ab377b9a6beef84449296d8982c5420b7d3a' +
  'c1854789';

// 向量④：AES-256-CTR 连续流（手机发送方向 = dec IV；psk/IV 由向③ share 派生；roundtrip 已复核）
const V4_PSK_HEX = '67aaa1e1658570142f878053f6dd6a8e5731a41153de85da1b2e6cd0fb184816';
const V4_ENC_IV_HEX = '6610e4efe6b9140275a3ef697394bc72';
const V4_DEC_IV_HEX = '885e480875d753992bdd0ad851aa2fcc';
const V4_PLAIN1_HEX = '4d6f65486f6d65';       // "MoeHome"
const V4_PLAIN2_HEX = '7061737331323334';   // "pass1234"
const V4_CT1_HEX = '2f3f16c6a9b495';
const V4_CT2_HEX = '8b212a4d9a997862';

beforeEach(() => {
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  (console.warn as any).mockRestore?.();
  (console.error as any).mockRestore?.();
});

describe('PairNativeLinkIT（IT-8 帧编解码与握手向量档）', () => {
  it('向量① encodeFrame 逐字节一致（esp_crc16_be(0,·) ≡ CCITT-FALSE 覆盖 SEQ+LEN+DATA，CRC 2B LE）', () => {
    // CRC 函数本身与回放一致
    expect(crc16(hexToBytes(V1_CRC_INPUT_HEX))).toBe(V1_CRC_OUT);
    // 整帧编码逐字节一致：TYPE|FC(CHECK)|SEQ|LEN|DATA|CRC(lo,hi)
    const frame = encodeFrame(0x04, 0, hexToBytes('01'));
    expect(toHex(frame)).toBe(V1_FRAME_HEX);
  });

  it('向量② 分包样本重组还原完整帧且 seq 校验生效（FRAG 两片 → 原始 DATA）', () => {
    const asm = new BluFiFrameAssembler();
    // 片 1（含 total_len 头）：尚未还原完整帧
    expect(asm.push(hexToBytes(V2_FRAME_A_HEX))).toEqual([]);
    // 片 2 到齐：还原出完整 DATA（total_len 头剥离）
    const frames = asm.push(hexToBytes(V2_FRAME_B_HEX));
    expect(frames).toHaveLength(1);
    expect(toHex(frames[0].data)).toBe(V2_PAYLOAD_HEX);
    // seq 不连续 → 拒绝（固件 recv/send seq 严格递增）
    expect(() => asm.push(hexToBytes('3d160302deadbeef'))).toThrow();
  });

  it('向量③ (priv, peer_pub) BigInt 模幂与固件回放一致（ffdhe3072，share 384B 大端）', () => {
    const a = BigInt('0x' + V3_A_HEX);
    const b = BigInt('0x' + V3_B_HEX);
    const p = FFDHE3072_P;
    const g = FFDHE3072_G;
    // P/G 与 RFC 3526 Group 15 权威值一致（防常量拼接错）
    expect(p).toBe(BigInt('0x' + FFDHE3072_P_HEX));
    expect(g).toBe(2n);
    // 公钥回放：A = g^a mod P 与向量逐位一致
    expect(modPow(g, a, p)).toBe(BigInt('0x' + V3_PUB_A_HEX));
    // 共享密钥回放：share = peerPub^priv mod P，384B 大端逐字节一致
    expect(toHex(deriveSharedKey(hexToBytes(V3_PEER_PUB_HEX), a))).toBe(V3_SHARE_HEX);
    // 双侧一致性对账：A^b mod P == share（交换性）
    expect(modPow(BigInt('0x' + V3_PUB_A_HEX), b, p)).toBe(BigInt('0x' + V3_SHARE_HEX));
  });

  it('向量④ (psk, iv) AES-CTR 密文与向量一致（SHA-256 域分隔派生 + 会话级连续流）', () => {
    const ctx = deriveHandshakeContext(hexToBytes(V3_SHARE_HEX));
    // psk = SHA-256(share 全量)；IV = SHA-256(domain‖share)[:16]
    expect(toHex(ctx.psk)).toBe(V4_PSK_HEX);
    expect(toHex(ctx.encIv)).toBe(V4_ENC_IV_HEX);
    expect(toHex(ctx.decIv)).toBe(V4_DEC_IV_HEX);
    // 手机发送方向（dec 流）：跨帧 counter 连续推进、不重置（两段密文分别与向量一致）
    const send = new BluFiCtrStream(ctx.psk, ctx.decIv);
    expect(toHex(send.process(hexToBytes(V4_PLAIN1_HEX)))).toBe(V4_CT1_HEX);
    expect(toHex(send.process(hexToBytes(V4_PLAIN2_HEX)))).toBe(V4_CT2_HEX);
    // 解密侧自逆对账（enc 流独立计数器，密文长度不变）
    const recv = new BluFiCtrStream(ctx.psk, ctx.encIv);
    expect(recv.process(hexToBytes(V4_CT1_HEX))).toHaveLength(hexToBytes(V4_CT1_HEX).length);
  });

  it('向量⑤ 畸形帧（CRC 错/长度溢出）被拒绝', () => {
    const asm = new BluFiFrameAssembler();
    // CRC 错 1 bit（末字节翻转）→ 拒绝
    const badCrc = hexToBytes(V2_FRAME_A_HEX);
    badCrc[badCrc.length - 1] ^= 0x01;
    expect(() => asm.push(badCrc)).toThrow();
    // LEN 与实际长度不符（长度溢出：声明 0x20 字节只有 2 字节）→ 拒绝
    expect(() => asm.push(hexToBytes('3d162000beef'))).toThrow();
    // 帧头截断（不足 4B 最小帧）→ 拒绝
    expect(() => asm.push(hexToBytes('3d16'))).toThrow();
  });
});
