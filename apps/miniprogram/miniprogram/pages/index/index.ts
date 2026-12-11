import type {
  CandidateScope,
  CityId,
  FairnessStrategy,
  MeetingCandidateResult,
  ParticipantInput,
  ParticipantLegResult,
  TravelMode,
} from '@lets-meet/shared';
import { calculateFairMeetingPoints, getCityDataset } from '../../lib/engine';
import { createRoom } from '../../services/api';
import { ICONS } from '../../utils/icons';
import {
  AVATAR_PALETTE,
  buildLineBadges,
  buildMapVisuals,
  fitMapToPoints,
  type LineBadgeItem,
  type MapMarkerItem,
  type MapPolylineItem,
} from '../../utils/map';
import { getNavMetrics } from '../../utils/nav';
import { exportPosterAndPreview } from '../../utils/poster';
import { getRecentRooms, type RecentRoomItem } from '../../utils/storage';

interface LegViewItem extends ParticipantLegResult {
  avatarColor: string;
  barPercent: number;
  modeBadge: string;
  routeHint: string;
}

interface CandidateDisplayItem extends MeetingCandidateResult {
  rankLabel: string;
  gradeText: string;
  humanSummary: string;
  stationMetaText: string;
  lineBadges: LineBadgeItem[];
  legViews: LegViewItem[];
}

interface ParticipantViewItem extends ParticipantInput {
  initial: string;
  shortOrigin: string;
  modeIcon: string;
}

interface IndexPageData {
  icons: typeof ICONS;
  capsuleTop: number;
  capsuleHeight: number;
  capsuleRightInset: number;
  navBottom: number;
  mapExpanded: boolean;
  cityId: CityId;
  strategy: FairnessStrategy;
  scope: CandidateScope;
  careParticipantId: string;
  participants: ParticipantViewItem[];
  candidates: CandidateDisplayItem[];
  selectedIndex: number;
  swiperHeightRpx: number;
  computeTimeMs: number;
  mapLat: number;
  mapLng: number;
  markers: MapMarkerItem[];
  polyline: MapPolylineItem[];
  includePoints: Array<{ latitude: number; longitude: number }>;
  creatingRoom: boolean;
  editingParticipant: ParticipantViewItem | null;
  showJoinModal: boolean;
  roomCodeInput: string;
  recentRooms: RecentRoomItem[];
}

const GRADE_LABEL: Record<string, string> = {
  S: 'S级 · 极公平',
  A: 'A级 · 很公平',
  B: 'B级 · 较均衡',
  C: 'C级 · 有温差',
};

function lightHaptic() {
  wx.vibrateShort({ type: 'light' });
}

function resolveModeIcon(mode: TravelMode): string {
  if (mode === 'taxi') return ICONS.car;
  if (mode === 'cycling') return ICONS.bike;
  return ICONS.subway;
}

function toParticipantViews(list: ParticipantInput[]): ParticipantViewItem[] {
  return list.map((p, idx) => ({
    ...p,
    avatarColor: p.avatarColor || AVATAR_PALETTE[idx % AVATAR_PALETTE.length],
    initial: (p.nickname || '友').slice(0, 1),
    shortOrigin: p.originName.replace(/站$/, ''),
    modeIcon: resolveModeIcon(p.travelMode),
  }));
}

function buildHumanSummary(
  c: MeetingCandidateResult,
  strategy: FairnessStrategy,
  careNickname?: string,
): string {
  if (strategy === 'care_someone' && careNickname) {
    const cared = c.legs.find((l) => l.nickname === careNickname);
    if (cared) {
      return `重点照顾「${careNickname}」仅需 ${cared.totalMinutes} 分钟，其余人最久 ${c.maxMinutes} 分钟`;
    }
  }
  if (c.spreadMinutes <= 6) {
    return `全员耗时几乎一致（仅差 ${c.spreadMinutes} 分钟），谁都不委屈`;
  }
  if (c.maxMinutes <= 35) {
    return `所有人都在 ${c.maxMinutes} 分钟舒适圈内，碰头轻松不折腾`;
  }
  return `人均 ${c.avgMinutes} 分钟折中可达，耗时差控制在 ${c.spreadMinutes} 分钟`;
}

function toCandidateDisplay(
  cityId: CityId,
  candidates: MeetingCandidateResult[],
  participants: ParticipantViewItem[],
  strategy: FairnessStrategy,
  careParticipantId: string,
): CandidateDisplayItem[] {
  const dataset = getCityDataset(cityId);
  const colorById = new Map(participants.map((p) => [p.id, p.avatarColor || '#2563EB']));
  const careNick = participants.find((p) => p.id === careParticipantId)?.nickname;

  return candidates.map((c, idx) => {
    const maxMin = Math.max(20, c.maxMinutes);
    const legViews: LegViewItem[] = c.legs.map((leg, legIdx) => {
      const modeBadge =
        leg.travelMode === 'transit'
          ? leg.transfers === 0
            ? '直达'
            : `换${leg.transfers}次`
          : leg.travelMode === 'taxi'
            ? '打车'
            : '骑行';

      const routeHint =
        leg.pathStationNames && leg.pathStationNames.length > 1
          ? `${leg.pathStationNames[0]} → ${leg.pathStationNames[leg.pathStationNames.length - 1]}（${leg.pathStationNames.length - 1}站）`
          : '';

      return {
        ...leg,
        avatarColor:
          colorById.get(leg.participantId) || AVATAR_PALETTE[legIdx % AVATAR_PALETTE.length],
        barPercent: Math.max(16, Math.min(100, Math.round((leg.totalMinutes / maxMin) * 100))),
        modeBadge,
        routeHint,
      };
    });

    return {
      ...c,
      rankLabel: idx === 0 ? 'NO.1 最佳碰头点' : `NO.${idx + 1} 顺路备选`,
      gradeText: GRADE_LABEL[c.fairnessGrade] || `公平 ${c.fairnessGrade}`,
      humanSummary: buildHumanSummary(c, strategy, careNick),
      stationMetaText: `${c.stationName}站`,
      lineBadges: buildLineBadges(dataset, c.lines),
      legViews,
    };
  });
}

function calcSwiperHeightRpx(participantCount: number): number {
  const visibleRows = Math.max(1, Math.min(6, participantCount));
  return 436 + visibleRows * 96;
}

Page<IndexPageData, WechatMiniprogram.IAnyObject>({
  data: {
    icons: ICONS,
    capsuleTop: 48,
    capsuleHeight: 32,
    capsuleRightInset: 104,
    navBottom: 90,
    mapExpanded: false,
    cityId: 'beijing',
    strategy: 'fair',
    scope: 'hotspots',
    careParticipantId: '',
    participants: [],
    candidates: [],
    selectedIndex: 0,
    swiperHeightRpx: 724,
    computeTimeMs: 1,
    mapLat: 39.9289,
    mapLng: 116.416,
    markers: [],
    polyline: [],
    includePoints: [],
    creatingRoom: false,
    editingParticipant: null,
    showJoinModal: false,
    roomCodeInput: '',
    recentRooms: [],
  },

  onLoad() {
    const nav = getNavMetrics();
    this.setData({
      capsuleTop: nav.capsuleTop,
      capsuleHeight: nav.capsuleHeight,
      capsuleRightInset: nav.capsuleRightInset,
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
        editingParticipant: null,
        mapLat: dataset.center.lat,
        mapLng: dataset.center.lng,
      },
      () => this.recalculate(true),
    );
  },

  recalculate(resetSelection = false) {
    const { cityId, participants, strategy, scope, careParticipantId, navBottom } = this.data;
    if (participants.length === 0) {
      this.setData({
        candidates: [],
        markers: [],
        polyline: [],
        includePoints: [],
      });
      return;
    }

    const dataset = getCityDataset(cityId);
    const effectiveCareId =
      strategy === 'care_someone' ? careParticipantId || participants[0].id : '';

    const res = calculateFairMeetingPoints(dataset, {
      cityId,
      participants,
      strategy,
      careParticipantId: effectiveCareId || undefined,
      scope,
      topK: 5,
    });

    const displayList = toCandidateDisplay(
      cityId,
      res.candidates,
      participants,
      strategy,
      effectiveCareId,
    );
    const nextIdx = resetSelection
      ? 0
      : Math.min(this.data.selectedIndex, Math.max(0, displayList.length - 1));
    const selected = displayList[nextIdx] ?? null;
    const visuals = buildMapVisuals(participants, selected);

    this.setData(
      {
        candidates: displayList,
        selectedIndex: nextIdx,
        swiperHeightRpx: calcSwiperHeightRpx(participants.length),
        computeTimeMs: res.computeTimeMs,
        markers: visuals.markers,
        polyline: visuals.polyline,
        includePoints: visuals.includePoints,
      },
      () => {
        setTimeout(() => fitMapToPoints('mainMap', visuals.includePoints, navBottom + 34, 72), 100);
      },
    );
  },

  onToggleMapExpand() {
    lightHaptic();
    this.setData({ mapExpanded: !this.data.mapExpanded }, () => {
      setTimeout(
        () => fitMapToPoints('mainMap', this.data.includePoints, this.data.navBottom + 34, 72),
        300,
      );
    });
  },

  onRefitMap() {
    lightHaptic();
    fitMapToPoints('mainMap', this.data.includePoints, this.data.navBottom + 34, 72);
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
    if (!strategy || strategy === this.data.strategy) return;
    lightHaptic();
    const careId =
      strategy === 'care_someone' && !this.data.careParticipantId
        ? this.data.participants[0]?.id ?? ''
        : this.data.careParticipantId;
    this.setData({ strategy, careParticipantId: careId }, () => this.recalculate(true));
  },

  onToggleScope() {
    lightHaptic();
    const nextScope: CandidateScope =
      this.data.scope === 'hotspots' ? 'all_stations' : 'hotspots';
    this.setData({ scope: nextScope }, () => this.recalculate(true));
  },

  onSwiperChange(e: WechatMiniprogram.SwiperChange) {
    const idx = e.detail.current;
    const selected = this.data.candidates[idx];
    if (!selected || idx === this.data.selectedIndex) return;
    if (e.detail.source === 'touch') {
      lightHaptic();
    }
    const visuals = buildMapVisuals(this.data.participants, selected);
    this.setData(
      {
        selectedIndex: idx,
        markers: visuals.markers,
        polyline: visuals.polyline,
        includePoints: visuals.includePoints,
      },
      () => fitMapToPoints('mainMap', visuals.includePoints, this.data.navBottom + 34, 72),
    );
  },

  onTapDot(e: WechatMiniprogram.BaseEvent) {
    const idx = Number(e.currentTarget.dataset.index);
    const selected = this.data.candidates[idx];
    if (Number.isNaN(idx) || !selected || idx === this.data.selectedIndex) return;
    lightHaptic();
    const visuals = buildMapVisuals(this.data.participants, selected);
    this.setData(
      {
        selectedIndex: idx,
        markers: visuals.markers,
        polyline: visuals.polyline,
        includePoints: visuals.includePoints,
      },
      () => fitMapToPoints('mainMap', visuals.includePoints, this.data.navBottom + 34, 72),
    );
  },

  onTapParticipant(e: WechatMiniprogram.BaseEvent) {
    const id = e.currentTarget.dataset.id as string;
    const target = this.data.participants.find((p) => p.id === id);
    if (!target) return;
    lightHaptic();
    this.setData({ editingParticipant: target });
  },

  onCloseFriendDrawer() {
    this.setData({ editingParticipant: null });
  },

  onQuickChangeFriendMode(e: WechatMiniprogram.BaseEvent) {
    const mode = e.currentTarget.dataset.mode as TravelMode;
    const target = this.data.editingParticipant;
    if (!target || !mode || target.travelMode === mode) return;
    lightHaptic();

    const updatedList = toParticipantViews(
      this.data.participants.map((p) => (p.id === target.id ? { ...p, travelMode: mode } : p)),
    );
    const updatedTarget = updatedList.find((p) => p.id === target.id) || null;
    this.setData({ participants: updatedList, editingParticipant: updatedTarget }, () =>
      this.recalculate(false),
    );
  },

  onQuickCareFriend() {
    const target = this.data.editingParticipant;
    if (!target) return;
    lightHaptic();
    const isAlreadyCared =
      this.data.strategy === 'care_someone' && this.data.careParticipantId === target.id;

    this.setData(
      {
        strategy: isAlreadyCared ? 'fair' : 'care_someone',
        careParticipantId: isAlreadyCared ? '' : target.id,
        editingParticipant: null,
      },
      () => this.recalculate(true),
    );
  },

  onChangeFriendOrigin() {
    const target = this.data.editingParticipant;
    if (!target) return;
    this.setData({ editingParticipant: null });
    const { cityId } = this.data;
    const url =
      `/pages/picker/picker?cityId=${cityId}` +
      `&editId=${encodeURIComponent(target.id)}` +
      `&nickname=${encodeURIComponent(target.nickname)}` +
      `&mode=${target.travelMode}` +
      `&color=${encodeURIComponent(target.avatarColor || '#FF5A36')}`;

    wx.navigateTo({
      url,
      events: {
        onPicked: (updated: ParticipantInput) => {
          const next = toParticipantViews(
            this.data.participants.map((p) => (p.id === updated.id ? updated : p)),
          );
          this.setData({ participants: next }, () => this.recalculate(true));
        },
      },
    });
  },

  onRemoveEditingFriend() {
    const target = this.data.editingParticipant;
    if (!target) return;
    if (this.data.participants.length <= 1) {
      wx.showToast({ title: '至少保留 1 位同行人', icon: 'none' });
      return;
    }
    lightHaptic();
    const next = this.data.participants.filter((p) => p.id !== target.id);
    this.setData({ participants: next, editingParticipant: null }, () => this.recalculate(true));
  },

  onAddParticipant() {
    const { cityId, participants } = this.data;
    const nextColor = AVATAR_PALETTE[participants.length % AVATAR_PALETTE.length];
    wx.navigateTo({
      url: `/pages/picker/picker?cityId=${cityId}&color=${encodeURIComponent(nextColor)}`,
      events: {
        onPicked: (participant: ParticipantInput) => {
          const next = toParticipantViews([...this.data.participants, participant]);
          this.setData({ participants: next }, () => this.recalculate(true));
        },
      },
    });
  },

  onResetDemo() {
    lightHaptic();
    this.loadCityDemo(this.data.cityId);
    wx.showToast({ title: '已重置示例好友', icon: 'none' });
  },

  onNavigateCandidate(e: WechatMiniprogram.BaseEvent) {
    const idx = Number(e.currentTarget.dataset.index);
    const candidate = this.data.candidates[idx] ?? this.data.candidates[this.data.selectedIndex];
    if (!candidate) return;
    wx.openLocation({
      latitude: candidate.lat,
      longitude: candidate.lng,
      name: candidate.name,
      address: `${candidate.stationName}地铁站周边`,
      scale: 15,
    });
  },

  async onGeneratePoster(e: WechatMiniprogram.BaseEvent) {
    const idx = Number(e.currentTarget.dataset.index);
    const candidate = this.data.candidates[idx] ?? this.data.candidates[this.data.selectedIndex];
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

  noop() {},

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
