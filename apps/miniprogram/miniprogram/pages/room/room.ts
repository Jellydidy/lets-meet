import type {
  CandidateScope,
  EtaVerificationResult,
  FairnessStrategy,
  MeetingCandidateResult,
  ParticipantInput,
  ParticipantLegResult,
  RoomDetail,
  RoomParticipant,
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
import {
  AVATAR_PALETTE,
  buildMapVisuals,
  fitMapToPoints,
  type MapMarkerItem,
  type MapPolylineItem,
} from '../../utils/map';
import { getNavMetrics } from '../../utils/nav';
import { exportPosterAndPreview } from '../../utils/poster';
import { saveRecentRoom } from '../../utils/storage';

interface LegViewItem extends ParticipantLegResult {
  avatarColor: string;
  barPercent: number;
  modeText: string;
  pathSummary: string;
}

interface CandidateViewItem extends MeetingCandidateResult {
  gradeText: string;
  voteCount: number;
  votedByMe: boolean;
  legViews: LegViewItem[];
}

interface MemberViewItem extends RoomParticipant {
  initial: string;
  shortOrigin: string;
}

interface RoomPageData {
  capsuleTop: number;
  capsuleHeight: number;
  navBottom: number;
  code: string;
  loading: boolean;
  verifyingEta: boolean;
  lastVerify: EtaVerificationResult | null;
  room: RoomDetail | null;
  memberViews: MemberViewItem[];
  candidateViews: CandidateViewItem[];
  selectedIndex: number;
  selectedCandidate: CandidateViewItem | null;
  mapLat: number;
  mapLng: number;
  markers: MapMarkerItem[];
  polyline: MapPolylineItem[];
  includePoints: Array<{ latitude: number; longitude: number }>;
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

Page<RoomPageData, WechatMiniprogram.IAnyObject>({
  pollTimer: null as number | null,

  data: {
    capsuleTop: 48,
    capsuleHeight: 32,
    navBottom: 90,
    code: '',
    loading: true,
    verifyingEta: false,
    lastVerify: null,
    room: null,
    memberViews: [],
    candidateViews: [],
    selectedIndex: 0,
    selectedCandidate: null,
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
        selectedCandidate: null,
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

    const memberViews: MemberViewItem[] = room.participants.map((p, idx) => ({
      ...p,
      avatarColor: p.avatarColor || AVATAR_PALETTE[idx % AVATAR_PALETTE.length],
      initial: (p.nickname || '友').slice(0, 1),
      shortOrigin: p.originName.replace(/站$/, ''),
    }));

    const colorById = new Map(memberViews.map((m) => [m.id, m.avatarColor || '#3B82F6']));
    const myUid = getCurrentUserId();
    const voteMap = new Map(room.votes.map((v) => [v.stationId, v]));
    const candidates = room.calculation?.candidates ?? [];

    const candidateViews: CandidateViewItem[] = candidates.map((c) => {
      const vote = voteMap.get(c.stationId);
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
        voteCount: vote?.count ?? 0,
        votedByMe: Boolean(vote?.voterIds.includes(myUid)),
        legViews,
      };
    });

    const selectedIndex = Math.min(this.data.selectedIndex, Math.max(0, candidateViews.length - 1));
    const selected = candidateViews[selectedIndex] ?? null;
    const visuals = buildMapVisuals(room.participants, selected);
    const dataset = getCityDataset(room.cityId);

    this.setData(
      {
        room,
        memberViews,
        candidateViews,
        selectedIndex,
        selectedCandidate: selected,
        mapLat: selected?.lat ?? dataset.center.lat,
        mapLng: selected?.lng ?? dataset.center.lng,
        markers: visuals.markers,
        polyline: visuals.polyline,
        includePoints: visuals.includePoints,
      },
      () => {
        if (shouldFitMap) {
          setTimeout(
            () => fitMapToPoints('roomMap', visuals.includePoints, this.data.navBottom + 36),
            120,
          );
        }
      },
    );
  },

  onRefitMap() {
    lightHaptic();
    fitMapToPoints('roomMap', this.data.includePoints, this.data.navBottom + 36);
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
    const { room } = this.data;
    const member = room?.participants.find((p) => p.id === id);
    if (!id || !room || !member) return;

    wx.showActionSheet({
      itemList: ['修改出发地 / 出行方式', '偏心照顾 TA（缩短 TA 的路程）', '移出该成员'],
      success: async (res) => {
        try {
          if (res.tapIndex === 0) {
            const url =
              `/pages/picker/picker?cityId=${room.cityId}` +
              `&editId=${encodeURIComponent(member.id)}` +
              `&nickname=${encodeURIComponent(member.nickname)}` +
              `&mode=${member.travelMode}` +
              `&color=${encodeURIComponent(member.avatarColor || '#FF6B4A')}`;
            wx.navigateTo({
              url,
              events: {
                onPicked: async (participant: ParticipantInput) => {
                  const updated = await upsertRoomParticipant(room.code, participant);
                  this.applyRoomState(updated, true);
                },
              },
            });
          } else if (res.tapIndex === 1) {
            const updated = await updateRoomSettings(room.code, {
              strategy: 'care_someone',
              careParticipantId: id,
            });
            this.applyRoomState(updated, true);
          } else if (res.tapIndex === 2) {
            const updated = await removeRoomParticipant(room.code, id);
            this.applyRoomState(updated, true);
          }
        } catch (err) {
          wx.showToast({ title: '操作失败', icon: 'none' });
          console.error(err);
        }
      },
    });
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

  onSelectCandidate(e: WechatMiniprogram.BaseEvent) {
    const idx = Number(e.currentTarget.dataset.index);
    const { room, candidateViews } = this.data;
    const selected = candidateViews[idx];
    if (!room || Number.isNaN(idx) || !selected) return;
    lightHaptic();
    const visuals = buildMapVisuals(room.participants, selected);
    this.setData(
      {
        selectedIndex: idx,
        selectedCandidate: selected,
        lastVerify: null,
        markers: visuals.markers,
        polyline: visuals.polyline,
        includePoints: visuals.includePoints,
      },
      () => fitMapToPoints('roomMap', visuals.includePoints, this.data.navBottom + 36),
    );
  },

  async onToggleVoteSelected() {
    const { room, selectedCandidate } = this.data;
    if (!room || !selectedCandidate) return;
    lightHaptic();
    try {
      const updated = await toggleRoomVote(room.code, selectedCandidate.stationId);
      this.applyRoomState(updated, false);
    } catch (err) {
      wx.showToast({ title: '投票失败', icon: 'none' });
      console.error(err);
    }
  },

  async onVerifySelectedEta() {
    const { room, selectedCandidate, verifyingEta } = this.data;
    if (!room || !selectedCandidate || verifyingEta) return;
    lightHaptic();
    this.setData({ verifyingEta: true });
    try {
      const result = await verifyRoomCandidateEta(room.code, selectedCandidate.stationId);
      this.setData({ lastVerify: result });
      const sourceText =
        result.cacheHits > 0
          ? `命中缓存 ${result.cacheHits} 条`
          : result.externalCalls > 0
            ? '已完成外部地图精准校验'
            : '已完成轨交图耗时校验';
      wx.showToast({ title: sourceText, icon: 'none' });
    } catch (err) {
      wx.showToast({ title: '耗时校验失败', icon: 'none' });
      console.error(err);
    } finally {
      this.setData({ verifyingEta: false });
    }
  },

  async onGeneratePoster() {
    const { room, selectedCandidate } = this.data;
    if (!room || !selectedCandidate) return;
    lightHaptic();
    try {
      await exportPosterAndPreview(this, '#roomPosterCanvas', {
        cityId: room.cityId,
        strategy: room.strategy,
        roomCode: room.code,
        candidate: selectedCandidate,
      });
    } catch (err) {
      wx.showToast({ title: '海报生成失败，请重试', icon: 'none' });
      console.error(err);
    }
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
      ? `${cityName}${room.participants.length}人约局：去「${top.name}」最公平（耗时差${top.spreadMinutes}分）`
      : `${cityName}约局（房间 ${room.code}），快来填你的出发地`;

    return {
      title,
      path: `/pages/room/room?code=${room.code}`,
    };
  },
});
