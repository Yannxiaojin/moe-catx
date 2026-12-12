// 数据类型：与 step03/rig.json、step02/visual_spec.json 以及 public/data/*.json 一一对应。

export type PixelFormat = 'RGB565' | 'RGB565A8' | 'A8';
export type Box = [number, number, number, number]; // x0, y0, x1, y1（360 坐标）

export interface SpriteDef {
  name: string;
  frames: number;
  w: number;
  h: number;
  format: PixelFormat;
  load: 'resident' | 'emotion' | 'event';
  emotions?: string[];
}

export interface RigModule {
  id: string;
  name: string;
  sublayer?: string;
  resource_prefix: string;
  parent: string;
  z: number;
  pivot: [number, number];
  region: Box;
  deform_region: Box;
  motion: Record<string, unknown>;
  timing: Record<string, unknown>;
  blend: string;
  sprites: SpriteDef[];
  update: string;
  notes?: string;
}

export interface Rig {
  rig: string;
  version: string;
  formats: Record<PixelFormat, number>;
  modules: RigModule[];
  fx_layer: { z: number; sprites: SpriteDef[] };
}

export interface VisualSpec {
  palette: Record<string, string>;
  fx_palette_allowed_in_emotions: Record<string, string>;
  anchors: Record<string, any>;
}

export type ChannelValue = number | string;
export type Pose = Record<string, ChannelValue>;

export interface EmotionDef {
  id: string;
  name: string;
  priority: number;
  interruptible: boolean;
  enter_ms: number;
  core_ms: number;
  loop: string;
  exit_ms: number;
  pose: Pose;
  status: string;
}

export interface EmotionsFile {
  neutral: Pose;
  emotions: EmotionDef[];
}

export type LifeActionKind = 'ear_twitch' | 'paw_fidget' | 'head_tilt' | 'look_around' | 'curious_tilt' | 'listen' | 'slow_blink' | 'knead' | 'settle';

export interface LifeConfig {
  seed: number | null;
  max_concurrent_secondary: number;
  energy: { change_ms: [number, number]; blend_ms: number; range: [number, number] };
  blink: { interval_ms: [number, number]; min_gap_ms: number; double_blink_chance: number; close_ms: number; hold_ms: number; open_ms: number; after_saccade_chance: number; slow: { close_ms: number; hold_ms: number; open_ms: number } };
  gaze: { saccade_interval_ms: [number, number]; range_px: { x: number; y: number }; saccade_ms: number; return_to_center_chance: number; micro_interval_ms: [number, number]; micro_px: number };
  head: { drift_interval_ms: [number, number]; range_px: { x: number; y: number }; drift_ms: [number, number]; tilt_deg: number; tilt_hold_ms: [number, number] };
  breath: { period_ms: number; amplitude_pct: number; jitter: number };
  ears: { twitch_deg: number; twitch_ms: number };
  paws: { fidget_px: number; fidget_ms: number };
  cheeks: { period_ms: number; amplitude: number };
  heart: { period_ms: number; min: number; max: number };
  whiskers: { period_ms: number; amplitude_deg: number };
  secondary: { interval_ms: [number, number]; actions: Record<LifeActionKind, { weight: number; cooldown_ms: number; energy?: 'high' | 'low' }> };
}

export type EventName =
  | 'TOUCH_LEFT' | 'TOUCH_RIGHT' | 'TOUCH_BACK' | 'PICK_UP' | 'SHAKE' | 'TILT'
  | 'VOICE_START' | 'VOICE_END' | 'AUDIO_PLAYBACK_START' | 'AUDIO_PLAYBACK_END'
  | 'BATTERY_LOW' | 'CHARGING' | 'CHARGING_END' | 'IDLE_TIMEOUT' | 'SLEEP_TIMEOUT';

export interface EventRule {
  emotion?: string | null;
  action?: string;
  fx?: string;
  blink?: boolean;
  /** 无视当前情绪的优先级强制切换（如插上充电器结束低电量）。 */
  force?: boolean;
  note?: string;
}

/** 每帧解算后的最终状态：渲染器只读这个。 */
export interface AvatarState {
  num: Record<string, number>;
  str: Record<string, string>;
  /** 当前要显示的情绪表情层及其权重（切换时上一个情绪淡出）。 */
  layers: { id: string; w: number }[];
}
