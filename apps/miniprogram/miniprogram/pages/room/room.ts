import type {
  CandidateScope,
  EtaVerificationResult,
  FairnessStrategy,
  LineInfo,
  MeetingCandidateResult,
  ParticipantInput,
  ParticipantLegResult,
  RoomDetail,
  RoomParticipant,
  Station,
  TravelMode,
} from '@lets-meet/shared';
import { APP_CONFIG } from '../../config';
import { getCityDataset, searchStations } from '../../lib/engine';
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
  buildMapVisuals,
  fitMapToPoints,
  type MapMarkerItem,
  type MapPolylineItem,
} from '../../utils/map';
import { getNavMetrics } from '../../utils/nav';
import { exportPosterAndPreview } from '../../utils/poster';
import { saveRecentRoom } from '../../utils/storage';

interface LegDisplayItem extends ParticipantLegResult {
  avatarColor: string;
  shortOrigin: string;
  routeText: string;
}

interface CandidateViewItem extends MeetingCandidateResult {
  idxLabel: string;
  primaryLineColor: string;
  lineSummary: string;
  humanSummary: string;
  voteCount: number;
  votedByMe: boolean;
  legViews: LegDisplayItem[];
}

interface MemberViewItem extends RoomParticipant {
  initial: string;
  shortOrigin: string;
  modeLabel: string;
}

interface PickerStationItem extends Station {
  linesText: string;
  subtitle: string;
}

interface RoomPageData {
  icons: typeof ICONS;
  capsuleTop: number;
  capsuleHeight: number;
  capsuleRightInset: number;
  navBottom: number;
  code: string;
  loading: boolean;
  verifyingEta: boolean;
  lastVerify: EtaVerificationResult | null;
  room: RoomDetail | null;
  strategyLabel: string;
  memberViews: MemberViewItem[];
  candidateViews: CandidateViewItem[];
  selectedIndex: number;
  currentCandidate: CandidateViewItem | null;
  expandedLegs: boolean;
  mapLat: number;
  mapLng: number;
  markers: MapMarkerItem[];
  polyline: MapPolylineItem[];
  includePoints: Array<{ latitude: number; longitude: number }>;

  // Members management drawer
  showMembersSheet: boolean;

  // Strategy preferences drawer
  showPrefSheet: boolean;

  // In-page 75% half-sheet station picker
  showPickerSheet: boolean;
  pickerEditId: string;
  pickerNickname: string;
  pickerMode: TravelMode;
  pickerColor: string;
  pickerQuery: string;
  pickerFilter: string;
  cityLines: LineInfo[];
  pickerStations: PickerStationItem[];
}

const RANDOM_NICKS = ['干饭搭子', '准点选手', '周五放飞', '微醺代表', '碰头委员'];

function lightHaptic() {
  wx.vibrateShort({ type: 'light' });
}

function modeToLabel(mode: TravelMode): string {
  if (mode === 'taxi') return '打车';
  if (mode === 'cycling') return '骑行';
  return '地铁';
}

function buildStrategyLabel(
  strategy: FairnessStrategy,
  members: MemberViewItem[],
  careId?: string,
): string {
  if (strategy === 'min_total') return '总耗时最短';
  if (strategy === 'care_someone') {
    const cared = members.find((m) => m.id === careId);
    return cared ? `照顾${cared.nickname.slice(0, 4)}` : '偏心照顾';
  }
  return '最公平';
}

function buildHumanSentence(
  c: MeetingCandidateResult,
  strategy: FairnessStrategy,
  careNickname?: string,
): string {
  const minT = Math.round(c.minMinutes);
  const maxT = Math.round(c.maxMinutes);
  const spread = Math.round(c.spreadMinutes);
  if (strategy === 'care_someone' && careNickname) {
    const cared = c.legs.find((l) => l.nickname === careNickname);
    if (cared) {
      return `重点照顾「${careNickname}」约 ${Math.round(cared.totalMinutes)} 分钟，全员在 ${maxT} 分钟内`;
    }
  }
  if (spread <= 6) {
    return `大家路上都在 ${minT}~${maxT} 分钟左右，几乎同时到`;
  }
  return `大家都在 ${minT}~${maxT} 分钟内可达，不用谁特意绕远`;
}

Page<RoomPageData, WechatMiniprogram.IAnyObject>({
  pollTimer: null as number | null,
  touchStartX: 0,
  touchStartY: 0,

  data: {
    icons: ICONS,
    capsuleTop: 48,
    capsuleHeight: 32,
    capsuleRightInset: 104,
    navBottom: 90,
    code: '',
    loading: true,
    verifyingEta: false,
    lastVerify: null,
    room: null,
    strategyLabel: '最公平',
    memberViews: [],
    candidateViews: [],
    selectedIndex: 0,
    currentCandidate: null,
    expandedLegs: false,
    mapLat: 39.9289,
    mapLng: 116.416,
    markers: [],
    polyline: [],
    includePoints: [],

    showMembersSheet: false,
    showPrefSheet: false,

    showPickerSheet: false,
    pickerEditId: '',
    pickerNickname: '',
    pickerMode: 'transit',
    pickerColor: '#10B981',
    pickerQuery: '',
    pickerFilter: 'hotspots',
    cityLines: [],
    pickerStations: [],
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
    if (!silent) this.setData({ loading: true });
    try {
      const room = await getRoom(code);
      this.applyRoomState(room, !silent);
    } catch (err) {
      if (!silent) wx.showToast({ title: '加载房间失败', icon: 'none' });
      console.error(err);
    } finally {
      if (!silent) this.setData({ loading: false });
    }
  },

  applyRoomState(room: RoomDetail | null, shouldFitMap = true) {
    if (!room) {
      this.setData({
        room: null,
        memberViews: [],
        candidateViews: [],
        currentCandidate: null,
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
    const lineColorMap = new Map(dataset.lines.map((l) => [l.id, l.color]));
    const memberViews: MemberViewItem[] = room.participants.map((p, idx) => ({
      ...p,
      avatarColor: p.avatarColor || AVATAR_PALETTE[idx % AVATAR_PALETTE.length],
      initial: (p.nickname || '友').slice(0, 1),
      shortOrigin: p.originName.replace(/站$/, ''),
      modeLabel: modeToLabel(p.travelMode),
    }));

    const colorById = new Map(memberViews.map((m) => [m.id, m.avatarColor || '#10B981']));
    const myUid = getCurrentUserId();
    const voteMap = new Map(room.votes.map((v) => [v.stationId, v]));
    const careNick = memberViews.find((m) => m.id === room.careParticipantId)?.nickname;
    const rawCandidates = room.calculation?.candidates ?? [];

    const candidateViews: CandidateViewItem[] = rawCandidates.slice(0, 4).map((c, idx) => {
      const vote = voteMap.get(c.stationId);
      const legViews: LegDisplayItem[] = c.legs.map((leg, lIdx) => {
        const stopsCount =
          leg.pathStationNames && leg.pathStationNames.length > 1
            ? `${leg.pathStationNames.length - 1}站`
            : '';
        const modeDesc =
          leg.travelMode === 'transit'
            ? leg.transfers === 0
              ? `直达${stopsCount ? ' · ' + stopsCount : ''}`
              : `换乘${leg.transfers}次${stopsCount ? ' · ' + stopsCount : ''}`
            : leg.travelMode === 'taxi'
              ? '打车直达'
              : '骑行可达';

        return {
          ...leg,
          totalMinutes: Math.round(leg.totalMinutes),
          avatarColor:
            colorById.get(leg.participantId) || AVATAR_PALETTE[lIdx % AVATAR_PALETTE.length],
          shortOrigin: leg.originName.replace(/站$/, ''),
          routeText: modeDesc,
        };
      });

      const firstLine = c.lines[0];
      return {
        ...c,
        idxLabel: `0${idx + 1}`,
        primaryLineColor: (firstLine && lineColorMap.get(firstLine)) || '#10B981',
        lineSummary: `${c.lines.join('/')}号线`,
        humanSummary: buildHumanSentence(c, room.strategy, careNick),
        voteCount: vote?.count ?? 0,
        votedByMe: Boolean(vote?.voterIds.includes(myUid)),
        legViews,
      };
    });

    const idx = Math.min(this.data.selectedIndex, Math.max(0, candidateViews.length - 1));
    const current = candidateViews[idx] ?? null;
    const visuals = buildMapVisuals(room.participants, current, Boolean(current));

    this.setData(
      {
        room,
        cityLines: dataset.lines,
        strategyLabel: buildStrategyLabel(room.strategy, memberViews, room.careParticipantId),
        memberViews,
        candidateViews,
        selectedIndex: idx,
        currentCandidate: current,
        mapLat: current?.lat ?? dataset.center.lat,
        mapLng: current?.lng ?? dataset.center.lng,
        markers: visuals.markers,
        polyline: visuals.polyline,
        includePoints: visuals.includePoints,
      },
      () => {
        if (shouldFitMap) {
          setTimeout(
            () => fitMapToPoints('roomMap', visuals.includePoints, this.data.navBottom + 36, 340),
            100,
          );
        }
      },
    );
  },

  onRefitMap() {
    lightHaptic();
    fitMapToPoints('roomMap', this.data.includePoints, this.data.navBottom + 36, 340);
  },

  onCopyCode() {
    if (!this.data.code) return;
    lightHaptic();
    wx.setClipboardData({
      data: this.data.code,
      success: () => wx.showToast({ title: `房间码 ${this.data.code} 已复制`, icon: 'none' }),
    });
  },

  onSelectCandidateIdx(e: WechatMiniprogram.BaseEvent) {
    const idx = Number(e.currentTarget.dataset.index);
    const { room, candidateViews } = this.data;
    const target = candidateViews[idx];
    if (!room || Number.isNaN(idx) || !target || idx === this.data.selectedIndex) return;
    lightHaptic();
    const visuals = buildMapVisuals(room.participants, target, true);
    this.setData(
      {
        selectedIndex: idx,
        currentCandidate: target,
        lastVerify: null,
        markers: visuals.markers,
        polyline: visuals.polyline,
        includePoints: visuals.includePoints,
      },
      () => fitMapToPoints('roomMap', visuals.includePoints, this.data.navBottom + 36, 340),
    );
  },

  onToggleLegsExpand() {
    lightHaptic();
    this.setData({ expandedLegs: !this.data.expandedLegs });
  },

  onIslandTouchStart(e: WechatMiniprogram.TouchEvent) {
    const t = e.changedTouches?.[0];
    if (!t) return;
    this.touchStartX = t.clientX;
    this.touchStartY = t.clientY;
  },

  onIslandTouchEnd(e: WechatMiniprogram.TouchEvent) {
    const t = e.changedTouches?.[0];
    const { room, candidateViews, selectedIndex } = this.data;
    if (!t || !room || candidateViews.length <= 1) return;
    const dx = t.clientX - this.touchStartX;
    const dy = t.clientY - this.touchStartY;
    if (Math.abs(dx) < 44 || Math.abs(dy) > 48) return;
    const nextIdx =
      dx < 0
        ? Math.min(candidateViews.length - 1, selectedIndex + 1)
        : Math.max(0, selectedIndex - 1);
    if (nextIdx === selectedIndex) return;
    lightHaptic();
    const target = candidateViews[nextIdx];
    const visuals = buildMapVisuals(room.participants, target, true);
    this.setData(
      {
        selectedIndex: nextIdx,
        currentCandidate: target,
        lastVerify: null,
        markers: visuals.markers,
        polyline: visuals.polyline,
        includePoints: visuals.includePoints,
      },
      () => fitMapToPoints('roomMap', visuals.includePoints, this.data.navBottom + 36, 340),
    );
  },

  async onToggleVoteCurrent() {
    const { room, currentCandidate } = this.data;
    if (!room || !currentCandidate) return;
    lightHaptic();
    try {
      const updated = await toggleRoomVote(room.code, currentCandidate.stationId);
      this.applyRoomState(updated, false);
    } catch (err) {
      wx.showToast({ title: '投票失败', icon: 'none' });
      console.error(err);
    }
  },

  async onVerifyCurrentEta() {
    const { room, currentCandidate, verifyingEta } = this.data;
    if (!room || !currentCandidate || verifyingEta) return;
    lightHaptic();
    this.setData({ verifyingEta: true });
    try {
      const result = await verifyRoomCandidateEta(room.code, currentCandidate.stationId);
      this.setData({ lastVerify: result });
      wx.showToast({
        title: result.cacheHits > 0 ? `已命中缓存 ${result.cacheHits} 条` : '已完成耗时校验',
        icon: 'none',
      });
    } catch (err) {
      wx.showToast({ title: '校验失败', icon: 'none' });
      console.error(err);
    } finally {
      this.setData({ verifyingEta: false });
    }
  },

  onNavigateCurrent() {
    const c = this.data.currentCandidate;
    if (!c) return;
    wx.openLocation({
      latitude: c.lat,
      longitude: c.lng,
      name: c.name,
      address: `${c.stationName}地铁站周边`,
      scale: 15,
    });
  },

  async onGeneratePoster() {
    const { room, currentCandidate } = this.data;
    if (!room || !currentCandidate) return;
    lightHaptic();
    try {
      await exportPosterAndPreview(this, '#roomPosterCanvas', {
        cityId: room.cityId,
        strategy: room.strategy,
        roomCode: room.code,
        candidate: currentCandidate,
      });
    } catch (err) {
      wx.showToast({ title: '生成图片失败', icon: 'none' });
      console.error(err);
    }
  },

  // -------- Members & Picker Sheets --------

  onOpenMembersSheet() {
    lightHaptic();
    this.setData({ showMembersSheet: true });
  },

  onCloseMembersSheet() {
    this.setData({ showMembersSheet: false });
  },

  onOpenPickerForNew() {
    const { room } = this.data;
    if (!room) return;
    lightHaptic();
    const idx = room.participants.length;
    const randNick = RANDOM_NICKS[idx % RANDOM_NICKS.length];
    this.setData(
      {
        showMembersSheet: false,
        showPickerSheet: true,
        pickerEditId: '',
        pickerNickname: randNick,
        pickerMode: 'transit',
        pickerColor: AVATAR_PALETTE[idx % AVATAR_PALETTE.length],
        pickerQuery: '',
        pickerFilter: 'hotspots',
      },
      () => this.refreshPickerStations(),
    );
  },

  onOpenPickerForEdit(e: WechatMiniprogram.BaseEvent) {
    const id = e.currentTarget.dataset.id as string;
    const existing = this.data.memberViews.find((m) => m.id === id);
    if (!existing) return;
    lightHaptic();
    this.setData(
      {
        showMembersSheet: false,
        showPickerSheet: true,
        pickerEditId: existing.id,
        pickerNickname: existing.nickname,
        pickerMode: existing.travelMode,
        pickerColor: existing.avatarColor || AVATAR_PALETTE[0],
        pickerQuery: '',
        pickerFilter: 'hotspots',
      },
      () => this.refreshPickerStations(),
    );
  },

  onClosePickerSheet() {
    this.setData({ showPickerSheet: false });
  },

  refreshPickerStations() {
    const { room, pickerQuery, pickerFilter } = this.data;
    if (!room) return;
    const dataset = getCityDataset(room.cityId);
    const q = pickerQuery.trim();

    let raw: Station[];
    if (q) {
      raw = searchStations(dataset, q, { limit: 30 });
    } else if (pickerFilter === 'hotspots') {
      raw = searchStations(dataset, '', { limit: 24, hotspotsOnly: true });
    } else {
      raw = dataset.stations.filter((s) => s.lines.includes(pickerFilter));
    }

    const pickerStations: PickerStationItem[] = raw.map((s) => ({
      ...s,
      linesText: `${s.lines.join(' / ')}号线`,
      subtitle: s.hotspot ? s.hotspot.name : `${dataset.cityName}地铁站`,
    }));
    this.setData({ pickerStations });
  },

  onPickerNickInput(e: WechatMiniprogram.Input) {
    this.setData({ pickerNickname: e.detail.value });
  },

  async onPickerModeTap(e: WechatMiniprogram.BaseEvent) {
    const mode = e.currentTarget.dataset.mode as TravelMode;
    const { room, pickerEditId } = this.data;
    if (!mode) return;
    lightHaptic();
    this.setData({ pickerMode: mode });

    if (room && pickerEditId) {
      const existing = room.participants.find((p) => p.id === pickerEditId);
      if (existing) {
        try {
          const updated = await upsertRoomParticipant(room.code, {
            ...existing,
            nickname: this.data.pickerNickname.trim() || existing.nickname,
            travelMode: mode,
          });
          this.applyRoomState(updated, false);
        } catch {
          // ignore transient error
        }
      }
    }
  },

  onPickerQueryInput(e: WechatMiniprogram.Input) {
    this.setData({ pickerQuery: e.detail.value }, () => this.refreshPickerStations());
  },

  onPickerFilterTap(e: WechatMiniprogram.BaseEvent) {
    const filter = e.currentTarget.dataset.filter as string;
    if (!filter) return;
    lightHaptic();
    this.setData({ pickerFilter: filter, pickerQuery: '' }, () => this.refreshPickerStations());
  },

  async onPickStationRow(e: WechatMiniprogram.BaseEvent) {
    const stationId = e.currentTarget.dataset.id as string;
    const { room } = this.data;
    const st = this.data.pickerStations.find((s) => s.id === stationId);
    if (!room || !st) return;
    lightHaptic();

    const item: ParticipantInput = {
      id: this.data.pickerEditId || `p_${Date.now().toString(36)}`,
      nickname: this.data.pickerNickname.trim() || '群友',
      avatarColor: this.data.pickerColor,
      originType: 'station',
      stationId: st.id,
      originName: `${st.name}站`,
      point: { lat: st.lat, lng: st.lng },
      travelMode: this.data.pickerMode,
      fuzzyPrivacy: true,
    };
    await this.saveRoomMember(item);
  },

  onPickFromSystemMap() {
    const { room } = this.data;
    if (!room) return;
    wx.chooseLocation({
      success: async (res) => {
        const item: ParticipantInput = {
          id: this.data.pickerEditId || `p_${Date.now().toString(36)}`,
          nickname: this.data.pickerNickname.trim() || '群友',
          avatarColor: this.data.pickerColor,
          originType: 'point',
          originName: res.name || '地图选点',
          point: { lat: res.latitude, lng: res.longitude },
          travelMode: this.data.pickerMode,
          fuzzyPrivacy: false,
        };
        await this.saveRoomMember(item);
      },
      fail: () => wx.showToast({ title: '可直接点选下方附近地铁站', icon: 'none' }),
    });
  },

  async saveRoomMember(item: ParticipantInput) {
    const { room } = this.data;
    if (!room) return;
    try {
      const updated = await upsertRoomParticipant(room.code, item);
      this.setData({ showPickerSheet: false });
      this.applyRoomState(updated, true);
    } catch (err) {
      wx.showToast({ title: '保存失败', icon: 'none' });
      console.error(err);
    }
  },

  async onRemoveInPicker() {
    const { room, pickerEditId } = this.data;
    if (!room || !pickerEditId) return;
    lightHaptic();
    try {
      const updated = await removeRoomParticipant(room.code, pickerEditId);
      this.setData({ showPickerSheet: false });
      this.applyRoomState(updated, true);
    } catch (err) {
      wx.showToast({ title: '移除失败', icon: 'none' });
      console.error(err);
    }
  },

  // -------- Preferences Sheet --------

  onOpenPrefSheet() {
    lightHaptic();
    this.setData({ showPrefSheet: true });
  },

  onClosePrefSheet() {
    this.setData({ showPrefSheet: false });
  },

  async onChooseStrategy(e: WechatMiniprogram.BaseEvent) {
    const { room } = this.data;
    const strategy = e.currentTarget.dataset.strategy as FairnessStrategy;
    const careId =
      (e.currentTarget.dataset.careId as string) || room?.participants[0]?.id || null;
    if (!room || !strategy) return;
    lightHaptic();
    this.setData({ showPrefSheet: false });
    try {
      const updated = await updateRoomSettings(room.code, {
        strategy,
        careParticipantId: strategy === 'care_someone' ? careId : null,
      });
      this.applyRoomState(updated, true);
    } catch (err) {
      wx.showToast({ title: '切换失败', icon: 'none' });
      console.error(err);
    }
  },

  async onChooseScope(e: WechatMiniprogram.BaseEvent) {
    const { room } = this.data;
    const scope = e.currentTarget.dataset.scope as CandidateScope;
    if (!room || !scope) return;
    lightHaptic();
    this.setData({ showPrefSheet: false });
    try {
      const updated = await updateRoomSettings(room.code, { scope });
      this.applyRoomState(updated, true);
    } catch (err) {
      wx.showToast({ title: '切换失败', icon: 'none' });
      console.error(err);
    }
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
      ? `${cityName}${room.participants.length}人碰头：推荐「${top.name}」，快来填你的位置`
      : `${cityName}碰头局（房间 ${room.code}），快来填你的出发地`;

    return {
      title,
      path: `/pages/room/room?code=${room.code}`,
    };
  },
});
