import type { LaneKind } from '@/types';

export interface LaneState {
  muted: boolean;
  solo: boolean;
  volume: number;
}

export type PlaybackSource = 'original' | 'stems';

const STEM_LANES: LaneKind[] = ['vocals', 'drums', 'bass', 'other'];

/** Une piste est-elle audible compte tenu des mute/solo et de la source de lecture ? */
export function isLaneAudible(lanes: Record<LaneKind, LaneState>, lane: LaneKind, source: PlaybackSource): boolean {
  const group: LaneKind[] = source === 'original' ? ['original'] : STEM_LANES;
  if (!group.includes(lane)) return false;
  const anySolo = group.some((k) => lanes[k].solo);
  return anySolo ? lanes[lane].solo : !lanes[lane].muted;
}
