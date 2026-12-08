import type {
  CandidateScope,
  CityId,
  FairnessStrategy,
  MeetingCandidateResult,
  ParticipantInput,
} from '@lets-meet/shared';
import { calculateFairMeetingPoints, getCityDataset } from '../../lib/engine';
import { createRoom } from '../../services/api';
import {
  AVATAR_PALETTE,
  buildMapVisuals,
  type MapMarkerItem,
  type MapPolylineItem,
} from '../../utils/map';

interface IndexPageData {
  cityId: CityId;
  strategy: FairnessStrategy;
  scope: CandidateScope;
  careParticipantId: string;
  participants: ParticipantInput[];
  candidates: MeetingCandidateResult[];
  selectedIndex: number;
  computeTimeMs: number;
  mapLat: number;
  mapLng: number;
  markers: MapMarkerItem[];
  polyline: MapPolylineItem[];
  includePoints: Array<{ latitude: number; longitude: number }>;
  creatingRoom: boolean;
}

Page<IndexPageData, WechatMiniprogram.IAnyObject>({
  data: {
    cityId: 'beijing',
    strategy: 'fair',
    scope: 'hotspots',
    careParticipantId: '',
    participants: [],
    candidates: [],
    selectedIndex: 0,
    computeTimeMs: 0,
    mapLat: 39.9289,
    mapLng: 116.416,
    markers: [],
    polyline: [],
    includePoints: [],
    creatingRoom: false,
  },

  onLoad() {
    this.loadCityDemo('beijing');
  },

  loadCityDemo(cityId: CityId) {
    const dataset = getCityDataset(cityId);
    const participants = dataset.defaultParticipants.map((p) => ({ ...p }));
    this.setData(
      {
        cityId,
        participants,
        careParticipantId: participants[0]?.id ?? '',
        selectedIndex: 0,
        mapLat: dataset.center.lat,
        mapLng: dataset.center.lng,
      },
      () => this.recalculate(),
    );
  },

  recalculate() {
    const { cityId, participants, strategy, scope, careParticipantId } = this.data;
    if (participants.length === 0) {
      this.setData({ candidates: [], markers: [], polyline: [], includePoints: [] });
      return;
    }

    const dataset = getCityDataset(cityId);
    const res = calculateFairMeetingPoints(dataset, {
      cityId,
      participants,
      strategy,
      careParticipantId: strategy === 'care_someone' ? careParticipantId || participants[0].id : undefined,
      scope,
      topK: 5,
    });

    const selectedIndex = Math.min(this.data.selectedIndex, Math.max(0, res.candidates.length - 1));
    const selected = res.candidates[selectedIndex] ?? null;
    const visuals = buildMapVisuals(participants, selected);

    this.setData({
      candidates: res.candidates,
      selectedIndex,
      computeTimeMs: res.computeTimeMs,
      markers: visuals.markers,
      polyline: visuals.polyline,
      includePoints: visuals.includePoints,
    });
  },

  onSwitchCity(e: WechatMiniprogram.BaseEvent) {
    const cityId = e.currentTarget.dataset.city as CityId;
    if (cityId && cityId !== this.data.cityId) {
      this.loadCityDemo(cityId);
    }
  },

  onSelectStrategy(e: WechatMiniprogram.BaseEvent) {
    const strategy = e.currentTarget.dataset.strategy as FairnessStrategy;
    if (!strategy) return;
    const careId =
      strategy === 'care_someone' && !this.data.careParticipantId
        ? this.data.participants[0]?.id ?? ''
        : this.data.careParticipantId;
    this.setData({ strategy, careParticipantId: careId, selectedIndex: 0 }, () =>
      this.recalculate(),
    );
  },

  onToggleScope(e: WechatMiniprogram.BaseEvent) {
    const scope = e.currentTarget.dataset.scope as CandidateScope;
    if (scope && scope !== this.data.scope) {
      this.setData({ scope, selectedIndex: 0 }, () => this.recalculate());
    }
  },

  onTapParticipant(e: WechatMiniprogram.BaseEvent) {
    const id = e.currentTarget.dataset.id as string;
    if (!id) return;
    if (this.data.strategy === 'care_someone') {
      this.setData({ careParticipantId: id, selectedIndex: 0 }, () => this.recalculate());
      return;
    }
    wx.showActionSheet({
      itemList: ['设为「重点照顾」对象', '移除该出发地'],
      success: (res) => {
        if (res.tapIndex === 0) {
          this.setData({ strategy: 'care_someone', careParticipantId: id, selectedIndex: 0 }, () =>
            this.recalculate(),
          );
        } else if (res.tapIndex === 1) {
          if (this.data.participants.length <= 1) {
            wx.showToast({ title: '至少保留 1 个出发地', icon: 'none' });
            return;
          }
          const next = this.data.participants.filter((p) => p.id !== id);
          this.setData({ participants: next, selectedIndex: 0 }, () => this.recalculate());
        }
      },
    });
  },

  onAddParticipant() {
    const { cityId, participants } = this.data;
    const nextColor = AVATAR_PALETTE[participants.length % AVATAR_PALETTE.length];
    wx.navigateTo({
      url: `/pages/picker/picker?cityId=${cityId}&color=${encodeURIComponent(nextColor)}`,
      events: {
        onPicked: (participant: ParticipantInput) => {
          const next = [...this.data.participants, participant];
          this.setData({ participants: next, selectedIndex: 0 }, () => this.recalculate());
        },
      },
    });
  },

  onResetDemo() {
    this.loadCityDemo(this.data.cityId);
    wx.showToast({ title: '已恢复示例场景', icon: 'none' });
  },

  onSelectCandidate(e: WechatMiniprogram.BaseEvent) {
    const idx = Number(e.currentTarget.dataset.index);
    if (Number.isNaN(idx) || !this.data.candidates[idx]) return;
    const selected = this.data.candidates[idx];
    const visuals = buildMapVisuals(this.data.participants, selected);
    this.setData({
      selectedIndex: idx,
      markers: visuals.markers,
      polyline: visuals.polyline,
      includePoints: visuals.includePoints,
    });
  },

  onNavigateToCandidate(e: WechatMiniprogram.BaseEvent) {
    const idx = Number(e.currentTarget.dataset.index);
    const candidate = this.data.candidates[idx];
    if (!candidate) return;
    wx.openLocation({
      latitude: candidate.lat,
      longitude: candidate.lng,
      name: candidate.name,
      address: `${candidate.stationName}地铁站周边`,
      scale: 15,
    });
  },

  async onCreateGroupRoom() {
    if (this.data.creatingRoom) return;
    this.setData({ creatingRoom: true });
    try {
      const cityName = this.data.cityId === 'beijing' ? '北京' : '上海';
      const room = await createRoom({
        title: `${cityName} ${this.data.participants.length} 人约局`,
        cityId: this.data.cityId,
        strategy: this.data.strategy,
        careParticipantId:
          this.data.strategy === 'care_someone' ? this.data.careParticipantId : undefined,
        scope: this.data.scope,
        initialParticipants: this.data.participants,
      });
      wx.navigateTo({
        url: `/pages/room/room?code=${room.code}`,
      });
    } catch (err) {
      wx.showToast({ title: '创建房间失败，请检查网络', icon: 'none' });
      console.error(err);
    } finally {
      this.setData({ creatingRoom: false });
    }
  },

  onOpenAbout() {
    wx.navigateTo({ url: '/pages/about/about' });
  },
});
