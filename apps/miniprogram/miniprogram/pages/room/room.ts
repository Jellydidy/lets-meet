import type {
  CandidateScope,
  EtaVerificationResult,
  FairnessStrategy,
  MeetingCandidateResult,
  ParticipantInput,
  RoomDetail,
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
  type MapMarkerItem,
  type MapPolylineItem,
} from '../../utils/map';
import { exportPosterAndPreview } from '../../utils/poster';
import { saveRecentRoom } from '../../utils/storage';

interface CandidateViewItem extends MeetingCandidateResult {
  voteCount: number;
  votedByMe: boolean;
}

interface RoomPageData {
  code: string;
  loading: boolean;
  verifyingEta: boolean;
  lastVerify: EtaVerificationResult | null;
  room: RoomDetail | null;
  candidateViews: CandidateViewItem[];
  selectedIndex: number;
  mapLat: number;
  mapLng: number;
  markers: MapMarkerItem[];
  polyline: MapPolylineItem[];
  includePoints: Array<{ latitude: number; longitude: number }>;
}

function lightHaptic() {
  wx.vibrateShort({ type: 'light' });
}

Page<RoomPageData, WechatMiniprogram.IAnyObject>({
  pollTimer: null as number | null,

  data: {
    code: '',
    loading: true,
    verifyingEta: false,
    lastVerify: null,
    room: null,
    candidateViews: [],
    selectedIndex: 0,
    mapLat: 39.9289,
    mapLng: 116.416,
    markers: [],
    polyline: [],
    includePoints: [],
  },

  onLoad(options) {
    const code = (options.code || '').toUpperCase();
    this.setData({ code });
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
      this.applyRoomState(room);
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

  applyRoomState(room: RoomDetail | null) {
    if (!room) {
      this.setData({ room: null, candidateViews: [], markers: [], polyline: [] });
      return;
    }

    saveRecentRoom({
      code: room.code,
      title: room.title,
      cityId: room.cityId,
      updatedAt: room.updatedAt,
    });

    const myUid = getCurrentUserId();
    const voteMap = new Map(room.votes.map((v) => [v.stationId, v]));
    const candidates = room.calculation?.candidates ?? [];

    const candidateViews: CandidateViewItem[] = candidates.map((c) => {
      const vote = voteMap.get(c.stationId);
      return {
        ...c,
        voteCount: vote?.count ?? 0,
        votedByMe: Boolean(vote?.voterIds.includes(myUid)),
      };
    });

    const selectedIndex = Math.min(this.data.selectedIndex, Math.max(0, candidateViews.length - 1));
    const selected = candidateViews[selectedIndex] ?? null;
    const visuals = buildMapVisuals(room.participants, selected);
    const dataset = getCityDataset(room.cityId);

    this.setData({
      room,
      candidateViews,
      selectedIndex,
      mapLat: selected?.lat ?? dataset.center.lat,
      mapLng: selected?.lng ?? dataset.center.lng,
      markers: visuals.markers,
      polyline: visuals.polyline,
      includePoints: visuals.includePoints,
    });
  },

  onCopyCode() {
    if (!this.data.code) return;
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
            this.applyRoomState(updated);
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
      itemList: ['修改出发地 / 出行方式', '设为「重点照顾」对象', '移出该成员'],
      success: async (res) => {
        try {
          if (res.tapIndex === 0) {
            const url =
              `/pages/picker/picker?cityId=${room.cityId}` +
              `&editId=${encodeURIComponent(member.id)}` +
              `&nickname=${encodeURIComponent(member.nickname)}` +
              `&mode=${member.travelMode}` +
              `&color=${encodeURIComponent(member.avatarColor || '#10B981')}`;
            wx.navigateTo({
              url,
              events: {
                onPicked: async (participant: ParticipantInput) => {
                  const updated = await upsertRoomParticipant(room.code, participant);
                  this.applyRoomState(updated);
                },
              },
            });
          } else if (res.tapIndex === 1) {
            const updated = await updateRoomSettings(room.code, {
              strategy: 'care_someone',
              careParticipantId: id,
            });
            this.applyRoomState(updated);
          } else if (res.tapIndex === 2) {
            const updated = await removeRoomParticipant(room.code, id);
            this.applyRoomState(updated);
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
      this.applyRoomState(updated);
    } catch (err) {
      wx.showToast({ title: '切换策略失败', icon: 'none' });
      console.error(err);
    }
  },

  async onChangeScope(e: WechatMiniprogram.BaseEvent) {
    const scope = e.currentTarget.dataset.scope as CandidateScope;
    const { room } = this.data;
    if (!room || !scope || scope === room.scope) return;
    lightHaptic();
    try {
      const updated = await updateRoomSettings(room.code, { scope });
      this.applyRoomState(updated);
    } catch (err) {
      wx.showToast({ title: '切换范围失败', icon: 'none' });
      console.error(err);
    }
  },

  onSelectCandidate(e: WechatMiniprogram.BaseEvent) {
    const idx = Number(e.currentTarget.dataset.index);
    const { room, candidateViews } = this.data;
    if (!room || Number.isNaN(idx) || !candidateViews[idx]) return;
    lightHaptic();
    const selected = candidateViews[idx];
    const visuals = buildMapVisuals(room.participants, selected);
    this.setData({
      selectedIndex: idx,
      lastVerify: null,
      markers: visuals.markers,
      polyline: visuals.polyline,
      includePoints: visuals.includePoints,
    });
  },

  async onToggleVote(e: WechatMiniprogram.BaseEvent) {
    const stationId = e.currentTarget.dataset.stationId as string;
    const { room } = this.data;
    if (!room || !stationId) return;
    lightHaptic();
    try {
      const updated = await toggleRoomVote(room.code, stationId);
      this.applyRoomState(updated);
    } catch (err) {
      wx.showToast({ title: '投票失败', icon: 'none' });
      console.error(err);
    }
  },

  async onVerifySelectedEta() {
    const { room, candidateViews, selectedIndex, verifyingEta } = this.data;
    const candidate = candidateViews[selectedIndex];
    if (!room || !candidate || verifyingEta) return;
    this.setData({ verifyingEta: true });
    try {
      const result = await verifyRoomCandidateEta(room.code, candidate.stationId);
      this.setData({ lastVerify: result });
      const sourceText =
        result.cacheHits > 0
          ? `命中缓存 ${result.cacheHits} 条`
          : result.externalCalls > 0
            ? '已完成外部地图精准校验'
            : '已完成本地轨交图校验';
      wx.showToast({ title: sourceText, icon: 'none' });
    } catch (err) {
      wx.showToast({ title: '耗时校验失败', icon: 'none' });
      console.error(err);
    } finally {
      this.setData({ verifyingEta: false });
    }
  },

  async onGeneratePoster() {
    const { room, candidateViews, selectedIndex } = this.data;
    const candidate = candidateViews[selectedIndex];
    if (!room || !candidate) return;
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

  onNavigateToCandidate(e: WechatMiniprogram.BaseEvent) {
    const idx = Number(e.currentTarget.dataset.index);
    const candidate = this.data.candidateViews[idx];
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
        title: 'Lets Meet · 算算咱们去哪碰头最公平',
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
