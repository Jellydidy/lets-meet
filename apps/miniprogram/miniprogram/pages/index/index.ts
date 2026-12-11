import type {
  CandidateScope,
  CityId,
  FairnessStrategy,
  MeetingCandidateResult,
  ParticipantInput,
  ParticipantLegResult,
} from '@lets-meet/shared';
import { calculateFairMeetingPoints, getCityDataset } from '../../lib/engine';
import { createRoom } from '../../services/api';
import {
  AVATAR_PALETTE,
  buildMapVisuals,
  fitMapToPoints,
  type MapMarkerItem,
  type MapPolylineItem,
} from '../../utils/map';
import { getNavMetrics } from '../../utils/nav';
import { exportPosterAndPreview } from '../../utils/poster';
import { getRecentRooms, type RecentRoomItem } from '../../utils/storage';

interface LegViewItem extends ParticipantLegResult {
  avatarColor: string;
  barPercent: number;
  modeText: string;
  pathSummary: string;
}

interface CandidateDisplayItem extends MeetingCandidateResult {
  gradeText: string;
  legViews: LegViewItem[];
}

interface ParticipantViewItem extends ParticipantInput {
  initial: string;
  shortOrigin: string;
}

interface IndexPageData {
  capsuleTop: number;
  capsuleHeight: number;
  navBottom: number;
  cityId: CityId;
  strategy: FairnessStrategy;
  scope: CandidateScope;
  careParticipantId: string;
  participants: ParticipantViewItem[];
  candidates: CandidateDisplayItem[];
  selectedIndex: number;
  selectedCandidate: CandidateDisplayItem | null;
  mapLat: number;
  mapLng: number;
  markers: MapMarkerItem[];
  polyline: MapPolylineItem[];
  includePoints: Array<{ latitude: number; longitude: number }>;
  creatingRoom: boolean;
  showJoinModal: boolean;
  roomCodeInput: string;
  recentRooms: RecentRoomItem[];
}

const GRADE_LABEL: Record<string, string> = {
  S: '极公平 S',
  A: '很公平 A',
  B: '较公平 B',
  C: '有差距 C',
};

function lightHaptic() {
  wx.vibrateShort({ type: 'light' });
}

function toParticipantViews(list: ParticipantInput[]): ParticipantViewItem[] {
  return list.map((p, idx) => ({
    ...p,
    avatarColor: p.avatarColor || AVATAR_PALETTE[idx % AVATAR_PALETTE.length],
    initial: (p.nickname || '友').slice(0, 1),
    shortOrigin: p.originName.replace(/站$/, ''),
  }));
}

function toCandidateDisplay(
  candidates: MeetingCandidateResult[],
  participants: ParticipantViewItem[],
): CandidateDisplayItem[] {
  const colorById = new Map(participants.map((p) => [p.id, p.avatarColor || '#3B82F6']));

  return candidates.map((c) => {
    const maxMin = Math.max(20, c.maxMinutes);
    const legViews: LegViewItem[] = c.legs.map((leg, idx) => {
      const modeText =
        leg.travelMode === 'transit'
          ? leg.transfers === 0
            ? '地铁直达'
            : `换乘${leg.transfers}次`
          : leg.travelMode === 'taxi'
            ? '打车'
            : '骑行';

      const pathSummary =
        leg.pathStationNames && leg.pathStationNames.length > 1
          ? `${leg.pathStationNames[0]} → ${leg.pathStationNames[leg.pathStationNames.length - 1]} · ${leg.pathStationNames.length - 1}站`
          : '';

      return {
        ...leg,
        avatarColor: colorById.get(leg.participantId) || AVATAR_PALETTE[idx % AVATAR_PALETTE.length],
        barPercent: Math.max(18, Math.min(100, Math.round((leg.totalMinutes / maxMin) * 100))),
        modeText,
        pathSummary,
      };
    });

    return {
      ...c,
      gradeText: GRADE_LABEL[c.fairnessGrade] || `公平 ${c.fairnessGrade}`,
      legViews,
    };
  });
}

Page<IndexPageData, WechatMiniprogram.IAnyObject>({
  data: {
    capsuleTop: 48,
    capsuleHeight: 32,
    navBottom: 90,
    cityId: 'beijing',
    strategy: 'fair',
    scope: 'hotspots',
    careParticipantId: '',
    participants: [],
    candidates: [],
    selectedIndex: 0,
    selectedCandidate: null,
    mapLat: 39.9289,
    mapLng: 116.416,
    markers: [],
    polyline: [],
    includePoints: [],
    creatingRoom: false,
    showJoinModal: false,
    roomCodeInput: '',
    recentRooms: [],
  },

  onLoad() {
    const nav = getNavMetrics();
    this.setData({
      capsuleTop: nav.capsuleTop,
      capsuleHeight: nav.capsuleHeight,
      navBottom: nav.navBottom,
    });
    this.loadCityDemo('beijing');
  },

  onShow() {
    this.setData({ recentRooms: getRecentRooms() });
  },

  loadCityDemo(cityId: CityId) {
    const dataset = getCityDataset(cityId);
    const participants = toParticipantViews(dataset.defaultParticipants.map((p) => ({ ...p })));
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
    const { cityId, participants, strategy, scope, careParticipantId, navBottom } = this.data;
    if (participants.length === 0) {
      this.setData({
        candidates: [],
        selectedCandidate: null,
        markers: [],
        polyline: [],
        includePoints: [],
      });
      return;
    }

    const dataset = getCityDataset(cityId);
    const res = calculateFairMeetingPoints(dataset, {
      cityId,
      participants,
      strategy,
      careParticipantId:
        strategy === 'care_someone' ? careParticipantId || participants[0].id : undefined,
      scope,
      topK: 5,
    });

    const displayList = toCandidateDisplay(res.candidates, participants);
    const selectedIndex = Math.min(this.data.selectedIndex, Math.max(0, displayList.length - 1));
    const selected = displayList[selectedIndex] ?? null;
    const visuals = buildMapVisuals(participants, selected);

    this.setData(
      {
        candidates: displayList,
        selectedIndex,
        selectedCandidate: selected,
        markers: visuals.markers,
        polyline: visuals.polyline,
        includePoints: visuals.includePoints,
      },
      () => {
        setTimeout(() => fitMapToPoints('mainMap', visuals.includePoints, navBottom + 36), 120);
      },
    );
  },

  onRefitMap() {
    lightHaptic();
    fitMapToPoints('mainMap', this.data.includePoints, this.data.navBottom + 36);
  },

  onSwitchCity(e: WechatMiniprogram.BaseEvent) {
    const cityId = e.currentTarget.dataset.city as CityId;
    if (cityId && cityId !== this.data.cityId) {
      lightHaptic();
      this.loadCityDemo(cityId);
    }
  },

  onSelectStrategy(e: WechatMiniprogram.BaseEvent) {
    const strategy = e.currentTarget.dataset.strategy as FairnessStrategy;
    if (!strategy) return;
    lightHaptic();
    const careId =
      strategy === 'care_someone' && !this.data.careParticipantId
        ? this.data.participants[0]?.id ?? ''
        : this.data.careParticipantId;
    this.setData({ strategy, careParticipantId: careId, selectedIndex: 0 }, () =>
      this.recalculate(),
    );
  },

  onToggleScope() {
    lightHaptic();
    const nextScope: CandidateScope =
      this.data.scope === 'hotspots' ? 'all_stations' : 'hotspots';
    this.setData({ scope: nextScope, selectedIndex: 0 }, () => this.recalculate());
  },

  onTapParticipant(e: WechatMiniprogram.BaseEvent) {
    const id = e.currentTarget.dataset.id as string;
    const target = this.data.participants.find((p) => p.id === id);
    if (!id || !target) return;

    if (this.data.strategy === 'care_someone' && this.data.careParticipantId !== id) {
      lightHaptic();
      this.setData({ careParticipantId: id, selectedIndex: 0 }, () => this.recalculate());
      return;
    }

    wx.showActionSheet({
      itemList: ['修改出发地 / 出行方式', '偏心照顾 TA（缩短 TA 的路程）', '移除该成员'],
      success: (res) => {
        if (res.tapIndex === 0) {
          this.openPickerForEdit(target);
        } else if (res.tapIndex === 1) {
          this.setData({ strategy: 'care_someone', careParticipantId: id, selectedIndex: 0 }, () =>
            this.recalculate(),
          );
        } else if (res.tapIndex === 2) {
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

  openPickerForEdit(target: ParticipantInput) {
    const { cityId } = this.data;
    const url =
      `/pages/picker/picker?cityId=${cityId}` +
      `&editId=${encodeURIComponent(target.id)}` +
      `&nickname=${encodeURIComponent(target.nickname)}` +
      `&mode=${target.travelMode}` +
      `&color=${encodeURIComponent(target.avatarColor || '#FF6B4A')}`;

    wx.navigateTo({
      url,
      events: {
        onPicked: (updated: ParticipantInput) => {
          const next = toParticipantViews(
            this.data.participants.map((p) => (p.id === updated.id ? updated : p)),
          );
          this.setData({ participants: next, selectedIndex: 0 }, () => this.recalculate());
        },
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
          const next = toParticipantViews([...this.data.participants, participant]);
          this.setData({ participants: next, selectedIndex: 0 }, () => this.recalculate());
        },
      },
    });
  },

  onResetDemo() {
    lightHaptic();
    this.loadCityDemo(this.data.cityId);
    wx.showToast({ title: '已恢复示例', icon: 'none' });
  },

  onSelectCandidate(e: WechatMiniprogram.BaseEvent) {
    const idx = Number(e.currentTarget.dataset.index);
    const selected = this.data.candidates[idx];
    if (Number.isNaN(idx) || !selected) return;
    lightHaptic();
    const visuals = buildMapVisuals(this.data.participants, selected);
    this.setData(
      {
        selectedIndex: idx,
        selectedCandidate: selected,
        markers: visuals.markers,
        polyline: visuals.polyline,
        includePoints: visuals.includePoints,
      },
      () => fitMapToPoints('mainMap', visuals.includePoints, this.data.navBottom + 36),
    );
  },

  onNavigateSelected() {
    const candidate = this.data.selectedCandidate;
    if (!candidate) return;
    wx.openLocation({
      latitude: candidate.lat,
      longitude: candidate.lng,
      name: candidate.name,
      address: `${candidate.stationName}地铁站周边`,
      scale: 15,
    });
  },

  async onGeneratePoster() {
    const candidate = this.data.selectedCandidate;
    if (!candidate) return;
    lightHaptic();
    try {
      await exportPosterAndPreview(this, '#posterCanvas', {
        cityId: this.data.cityId,
        strategy: this.data.strategy,
        candidate,
      });
    } catch (err) {
      wx.showToast({ title: '海报生成失败，请重试', icon: 'none' });
      console.error(err);
    }
  },

  onOpenJoinModal() {
    lightHaptic();
    this.setData({ showJoinModal: true, recentRooms: getRecentRooms() });
  },

  onCloseJoinModal() {
    this.setData({ showJoinModal: false });
  },

  noop() {
    // prevent modal inner tap from closing mask
  },

  onRoomCodeInput(e: WechatMiniprogram.Input) {
    this.setData({ roomCodeInput: e.detail.value.toUpperCase() });
  },

  onJoinRoomByCode() {
    const code = this.data.roomCodeInput.trim().toUpperCase();
    if (code.length < 4) {
      wx.showToast({ title: '请输入 6 位房间码', icon: 'none' });
      return;
    }
    this.setData({ roomCodeInput: '', showJoinModal: false });
    wx.navigateTo({ url: `/pages/room/room?code=${encodeURIComponent(code)}` });
  },

  onOpenRecentRoom(e: WechatMiniprogram.BaseEvent) {
    const code = e.currentTarget.dataset.code as string;
    if (code) {
      this.setData({ showJoinModal: false });
      wx.navigateTo({ url: `/pages/room/room?code=${encodeURIComponent(code)}` });
    }
  },

  async onCreateGroupRoom() {
    if (this.data.creatingRoom) return;
    lightHaptic();
    this.setData({ creatingRoom: true });
    try {
      const cityName = this.data.cityId === 'beijing' ? '北京' : '上海';
      const room = await createRoom({
        title: `${cityName} ${this.data.participants.length} 人碰头局`,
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
