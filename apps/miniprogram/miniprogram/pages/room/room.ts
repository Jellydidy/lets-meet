import type {
  CandidateScope,
  EtaVerificationResult,
  FairnessStrategy,
  MeetingCandidateResult,
  ParticipantInput,
  ParticipantLegResult,
  RoomDetail,
  RoomParticipant,
  TravelMode,
} from '@lets-meet/shared';
import { APP_CONFIG } from '../../config';
import { getCityDataset } from '../../lib/engine';
import {
  getCurrentUserId,
  getRoom,
  removeRoomParticipant,
  toggleRoomVote,
  updateRoomSettings,
  upsertRoomParticipant,
  verifyRoomCandidateEta,
} from '../../services/api';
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
import { saveRecentRoom } from '../../utils/storage';

interface LegViewItem extends ParticipantLegResult {
  avatarColor: string;
  barPercent: number;
  modeBadge: string;
}

interface CandidateViewItem extends MeetingCandidateResult {
  rankLabel: string;
  gradeText: string;
  lineBadges: LineBadgeItem[];
  voteCount: number;
  votedByMe: boolean;
  legViews: LegViewItem[];
}

interface MemberViewItem extends RoomParticipant {
  initial: string;
  shortOrigin: string;
  modeIcon: string;
}

interface RoomPageData {
  icons: typeof ICONS;
  capsuleTop: number;
  capsuleHeight: number;
  capsuleRightInset: number;
  navBottom: number;
  mapExpanded: boolean;
  code: string;
  loading: boolean;
  verifyingEta: boolean;
  lastVerify: EtaVerificationResult | null;
  room: RoomDetail | null;
  memberViews: MemberViewItem[];
  editingMember: MemberViewItem | null;
  candidateViews: CandidateViewItem[];
  selectedIndex: number;
  swiperHeightRpx: number;
  mapLat: number;
  mapLng: number;
  markers: MapMarkerItem[];
  polyline: MapPolylineItem[];
  includePoints: Array<{ latitude: number; longitude: number }>;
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

function calcSwiperHeightRpx(memberCount: number): number {
  const visibleRows = Math.max(1, Math.min(6, memberCount));
  return 456 + visibleRows * 96;
}

Page<RoomPageData, WechatMiniprogram.IAnyObject>({
  pollTimer: null as number | null,

  data: {
    icons: ICONS,
    capsuleTop: 48,
    capsuleHeight: 32,
    capsuleRightInset: 104,
    navBottom: 90,
    mapExpanded: false,
    code: '',
    loading: true,
    verifyingEta: false,
    lastVerify: null,
    room: null,
    memberViews: [],
    editingMember: null,
    candidateViews: [],
    selectedIndex: 0,
    swiperHeightRpx: 744,
    mapLat: 39.9289,
    mapLng: 116.416,
    markers: [],
    polyline: [],
    includePoints: [],
  },

  onLoad(options) {
    const nav = getNavMetrics();
    const code = (options.code || '').toUpperCase();
    this.setData({
      capsuleTop: nav.capsuleTop,
      capsuleHeight: nav.capsuleHeight,
      capsuleRightInset: nav.capsuleRightInset,
      navBottom: nav.navBottom,
      code,
    });
    if (code) {
      this.refreshRoom(false);
    } else {
      this.setData({ loading: false });
    }
  },

  onShow() {
    if (this.data.code && !this.data.loading) {
      this.refreshRoom(true);
    }
    this.startPolling();
  },

  onHide() {
    this.stopPolling();
  },

  onUnload() {
    this.stopPolling();
  },

  noop() {},

  onGoBack() {
    const pages = getCurrentPages();
    if (pages.length > 1) {
      wx.navigateBack();
    } else {
      wx.reLaunch({ url: '/pages/index/index' });
    }
  },

  startPolling() {
    this.stopPolling();
    if (APP_CONFIG.API_MODE === 'local' || !this.data.code) return;
    this.pollTimer = setInterval(() => {
      this.refreshRoom(true);
    }, 5000) as unknown as number;
  },

  stopPolling() {
    if (this.pollTimer !== null) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  },

  async refreshRoom(silent = false) {
    const { code } = this.data;
    if (!code) return;
    if (!silent) {
      this.setData({ loading: true });
    }
    try {
      const room = await getRoom(code);
      this.applyRoomState(room, !silent);
    } catch (err) {
      if (!silent) {
        wx.showToast({ title: '加载房间失败', icon: 'none' });
      }
      console.error(err);
    } finally {
      if (!silent) {
        this.setData({ loading: false });
      }
    }
  },

  applyRoomState(room: RoomDetail | null, shouldFitMap = true) {
    if (!room) {
      this.setData({
        room: null,
        memberViews: [],
        candidateViews: [],
        markers: [],
        polyline: [],
      });
      return;
    }

    saveRecentRoom({
      code: room.code,
      title: room.title,
      cityId: room.cityId,
      updatedAt: room.updatedAt,
    });

    const dataset = getCityDataset(room.cityId);
    const memberViews: MemberViewItem[] = room.participants.map((p, idx) => ({
      ...p,
      avatarColor: p.avatarColor || AVATAR_PALETTE[idx % AVATAR_PALETTE.length],
      initial: (p.nickname || '友').slice(0, 1),
      shortOrigin: p.originName.replace(/站$/, ''),
      modeIcon: resolveModeIcon(p.travelMode),
    }));

    const colorById = new Map(memberViews.map((m) => [m.id, m.avatarColor || '#2563EB']));
    const myUid = getCurrentUserId();
    const voteMap = new Map(room.votes.map((v) => [v.stationId, v]));
    const candidates = room.calculation?.candidates ?? [];

    const candidateViews: CandidateViewItem[] = candidates.map((c, idx) => {
      const vote = voteMap.get(c.stationId);
      const maxMin = Math.max(20, c.maxMinutes);
      const legViews: LegViewItem[] = c.legs.map((leg, legIdx) => ({
        ...leg,
        avatarColor:
          colorById.get(leg.participantId) || AVATAR_PALETTE[legIdx % AVATAR_PALETTE.length],
        barPercent: Math.max(16, Math.min(100, Math.round((leg.totalMinutes / maxMin) * 100))),
        modeBadge:
          leg.travelMode === 'transit'
            ? leg.transfers === 0
              ? '直达'
              : `换${leg.transfers}次`
            : leg.travelMode === 'taxi'
              ? '打车'
              : '骑行',
      }));

      return {
        ...c,
        rankLabel: idx === 0 ? 'NO.1 最佳碰头点' : `NO.${idx + 1} 顺路备选`,
        gradeText: GRADE_LABEL[c.fairnessGrade] || `公平 ${c.fairnessGrade}`,
        lineBadges: buildLineBadges(dataset, c.lines),
        voteCount: vote?.count ?? 0,
        votedByMe: Boolean(vote?.voterIds.includes(myUid)),
        legViews,
      };
    });

    const selectedIndex = Math.min(this.data.selectedIndex, Math.max(0, candidateViews.length - 1));
    const selected = candidateViews[selectedIndex] ?? null;
    const visuals = buildMapVisuals(room.participants, selected);

    this.setData(
      {
        room,
        memberViews,
        candidateViews,
        selectedIndex,
        swiperHeightRpx: calcSwiperHeightRpx(room.participants.length),
        mapLat: selected?.lat ?? dataset.center.lat,
        mapLng: selected?.lng ?? dataset.center.lng,
        markers: visuals.markers,
        polyline: visuals.polyline,
        includePoints: visuals.includePoints,
      },
      () => {
        if (shouldFitMap) {
          setTimeout(
            () => fitMapToPoints('roomMap', visuals.includePoints, this.data.navBottom + 34, 72),
            100,
          );
        }
      },
    );
  },

  onToggleMapExpand() {
    lightHaptic();
    this.setData({ mapExpanded: !this.data.mapExpanded }, () => {
      setTimeout(
        () => fitMapToPoints('roomMap', this.data.includePoints, this.data.navBottom + 34, 72),
        300,
      );
    });
  },

  onRefitMap() {
    lightHaptic();
    fitMapToPoints('roomMap', this.data.includePoints, this.data.navBottom + 34, 72);
  },

  onManualRefresh() {
    lightHaptic();
    this.refreshRoom(false);
  },

  onCopyCode() {
    if (!this.data.code) return;
    lightHaptic();
    wx.setClipboardData({
      data: this.data.code,
      success: () => wx.showToast({ title: `房间码 ${this.data.code} 已复制`, icon: 'none' }),
    });
  },

  onAddMyOrigin() {
    const { room } = this.data;
    if (!room) return;
    const nextColor = AVATAR_PALETTE[room.participants.length % AVATAR_PALETTE.length];
    wx.navigateTo({
      url: `/pages/picker/picker?cityId=${room.cityId}&color=${encodeURIComponent(nextColor)}`,
      events: {
        onPicked: async (participant: ParticipantInput) => {
          try {
            const updated = await upsertRoomParticipant(room.code, participant);
            this.applyRoomState(updated, true);
          } catch (err) {
            wx.showToast({ title: '保存出发地失败', icon: 'none' });
            console.error(err);
          }
        },
      },
    });
  },

  onTapMember(e: WechatMiniprogram.BaseEvent) {
    const id = e.currentTarget.dataset.id as string;
    const member = this.data.memberViews.find((p) => p.id === id);
    if (!member) return;
    lightHaptic();
    this.setData({ editingMember: member });
  },

  onCloseMemberDrawer() {
    this.setData({ editingMember: null });
  },

  async onQuickChangeMemberMode(e: WechatMiniprogram.BaseEvent) {
    const mode = e.currentTarget.dataset.mode as TravelMode;
    const { room, editingMember } = this.data;
    if (!room || !editingMember || !mode || editingMember.travelMode === mode) return;
    lightHaptic();
    try {
      const updated = await upsertRoomParticipant(room.code, {
        ...editingMember,
        travelMode: mode,
      });
      this.applyRoomState(updated, false);
      const refreshed = this.data.memberViews.find((m) => m.id === editingMember.id) || null;
      this.setData({ editingMember: refreshed });
    } catch (err) {
      wx.showToast({ title: '切换方式失败', icon: 'none' });
      console.error(err);
    }
  },

  onEditMemberOrigin() {
    const { room, editingMember } = this.data;
    if (!room || !editingMember) return;
    this.setData({ editingMember: null });
    const url =
      `/pages/picker/picker?cityId=${room.cityId}` +
      `&editId=${encodeURIComponent(editingMember.id)}` +
      `&nickname=${encodeURIComponent(editingMember.nickname)}` +
      `&mode=${editingMember.travelMode}` +
      `&color=${encodeURIComponent(editingMember.avatarColor || '#FF5A36')}`;

    wx.navigateTo({
      url,
      events: {
        onPicked: async (participant: ParticipantInput) => {
          try {
            const updated = await upsertRoomParticipant(room.code, participant);
            this.applyRoomState(updated, true);
          } catch (err) {
            wx.showToast({ title: '修改失败', icon: 'none' });
            console.error(err);
          }
        },
      },
    });
  },

  async onCareEditingMember() {
    const { room, editingMember } = this.data;
    if (!room || !editingMember) return;
    lightHaptic();
    const isAlreadyCared =
      room.strategy === 'care_someone' && room.careParticipantId === editingMember.id;
    this.setData({ editingMember: null });
    try {
      const updated = await updateRoomSettings(room.code, {
        strategy: isAlreadyCared ? 'fair' : 'care_someone',
        careParticipantId: isAlreadyCared ? null : editingMember.id,
      });
      this.applyRoomState(updated, true);
    } catch (err) {
      wx.showToast({ title: '设置失败', icon: 'none' });
      console.error(err);
    }
  },

  async onRemoveEditingMember() {
    const { room, editingMember } = this.data;
    if (!room || !editingMember) return;
    lightHaptic();
    this.setData({ editingMember: null });
    try {
      const updated = await removeRoomParticipant(room.code, editingMember.id);
      this.applyRoomState(updated, true);
    } catch (err) {
      wx.showToast({ title: '移除失败', icon: 'none' });
      console.error(err);
    }
  },

  async onChangeStrategy(e: WechatMiniprogram.BaseEvent) {
    const strategy = e.currentTarget.dataset.strategy as FairnessStrategy;
    const { room } = this.data;
    if (!room || !strategy || strategy === room.strategy) return;
    lightHaptic();
    try {
      const updated = await updateRoomSettings(room.code, {
        strategy,
        careParticipantId:
          strategy === 'care_someone'
            ? room.careParticipantId || room.participants[0]?.id || null
            : null,
      });
      this.applyRoomState(updated, true);
    } catch (err) {
      wx.showToast({ title: '切换策略失败', icon: 'none' });
      console.error(err);
    }
  },

  async onToggleScope() {
    const { room } = this.data;
    if (!room) return;
    lightHaptic();
    const nextScope: CandidateScope = room.scope === 'hotspots' ? 'all_stations' : 'hotspots';
    try {
      const updated = await updateRoomSettings(room.code, { scope: nextScope });
      this.applyRoomState(updated, true);
    } catch (err) {
      wx.showToast({ title: '切换范围失败', icon: 'none' });
      console.error(err);
    }
  },

  onSwiperChange(e: WechatMiniprogram.SwiperChange) {
    const idx = e.detail.current;
    const { room, candidateViews } = this.data;
    const selected = candidateViews[idx];
    if (!room || !selected || idx === this.data.selectedIndex) return;
    if (e.detail.source === 'touch') {
      lightHaptic();
    }
    const visuals = buildMapVisuals(room.participants, selected);
    this.setData(
      {
        selectedIndex: idx,
        lastVerify: null,
        markers: visuals.markers,
        polyline: visuals.polyline,
        includePoints: visuals.includePoints,
      },
      () => fitMapToPoints('roomMap', visuals.includePoints, this.data.navBottom + 34, 72),
    );
  },

  onTapDot(e: WechatMiniprogram.BaseEvent) {
    const idx = Number(e.currentTarget.dataset.index);
    const { room, candidateViews } = this.data;
    const selected = candidateViews[idx];
    if (!room || Number.isNaN(idx) || !selected || idx === this.data.selectedIndex) return;
    lightHaptic();
    const visuals = buildMapVisuals(room.participants, selected);
    this.setData(
      {
        selectedIndex: idx,
        lastVerify: null,
        markers: visuals.markers,
        polyline: visuals.polyline,
        includePoints: visuals.includePoints,
      },
      () => fitMapToPoints('roomMap', visuals.includePoints, this.data.navBottom + 34, 72),
    );
  },

  async onToggleVote(e: WechatMiniprogram.BaseEvent) {
    const stationId = e.currentTarget.dataset.stationId as string;
    const { room } = this.data;
    if (!room || !stationId) return;
    lightHaptic();
    try {
      const updated = await toggleRoomVote(room.code, stationId);
      this.applyRoomState(updated, false);
    } catch (err) {
      wx.showToast({ title: '投票失败', icon: 'none' });
      console.error(err);
    }
  },

  async onVerifyCandidateEta(e: WechatMiniprogram.BaseEvent) {
    const idx = Number(e.currentTarget.dataset.index);
    const { room, candidateViews, verifyingEta } = this.data;
    const candidate = candidateViews[idx] ?? candidateViews[this.data.selectedIndex];
    if (!room || !candidate || verifyingEta) return;
    lightHaptic();
    this.setData({ verifyingEta: true });
    try {
      const result = await verifyRoomCandidateEta(room.code, candidate.stationId);
      this.setData({ lastVerify: result });
      const sourceText =
        result.cacheHits > 0
          ? `命中缓存 ${result.cacheHits} 条`
          : result.externalCalls > 0
            ? '已完成地图精准耗时校准'
            : '已完成轨交图耗时校验';
      wx.showToast({ title: sourceText, icon: 'none' });
    } catch (err) {
      wx.showToast({ title: '耗时校验失败', icon: 'none' });
      console.error(err);
    } finally {
      this.setData({ verifyingEta: false });
    }
  },

  async onGeneratePoster(e: WechatMiniprogram.BaseEvent) {
    const idx = Number(e.currentTarget.dataset.index);
    const { room, candidateViews } = this.data;
    const candidate = candidateViews[idx] ?? candidateViews[this.data.selectedIndex];
    if (!room || !candidate) return;
    lightHaptic();
    try {
      await exportPosterAndPreview(this, '#roomPosterCanvas', {
        cityId: room.cityId,
        strategy: room.strategy,
        roomCode: room.code,
        candidate,
      });
    } catch (err) {
      wx.showToast({ title: '海报生成失败，请重试', icon: 'none' });
      console.error(err);
    }
  },

  onNavigateCandidate(e: WechatMiniprogram.BaseEvent) {
    const idx = Number(e.currentTarget.dataset.index);
    const candidate =
      this.data.candidateViews[idx] ?? this.data.candidateViews[this.data.selectedIndex];
    if (!candidate) return;
    wx.openLocation({
      latitude: candidate.lat,
      longitude: candidate.lng,
      name: candidate.name,
      address: `${candidate.stationName}地铁站周边`,
      scale: 15,
    });
  },

  onShareAppMessage() {
    const { room, candidateViews } = this.data;
    if (!room) {
      return {
        title: '好久不见 · 算算咱们去哪碰头最公平',
        path: '/pages/index/index',
      };
    }
    const cityName = room.cityId === 'beijing' ? '北京' : '上海';
    const top = candidateViews[0];
    const title = top
      ? `${cityName}${room.participants.length}人约局：去「${top.name}」最公平（耗时仅差${top.spreadMinutes}分）`
      : `${cityName}碰头局（房间 ${room.code}），快来填你的出发地`;

    return {
      title,
      path: `/pages/room/room?code=${room.code}`,
    };
  },
});
