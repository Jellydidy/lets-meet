import type {
  CandidateScope,
  CityId,
  FairnessStrategy,
  LineInfo,
  MeetingCandidateResult,
  ParticipantInput,
  ParticipantLegResult,
  Station,
  TravelMode,
} from '@lets-meet/shared';
import { calculateFairMeetingPoints, getCityDataset, searchStations } from '../../lib/engine';
import { createRoom } from '../../services/api';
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
import { getRecentRooms, type RecentRoomItem } from '../../utils/storage';

type HomeStage = 'entry' | 'result';

interface LegDisplayItem extends ParticipantLegResult {
  avatarColor: string;
  shortOrigin: string;
  routeText: string;
}

interface CandidateDisplayItem extends MeetingCandidateResult {
  idxLabel: string;
  vibeHighlight: string;
  primaryLineColor: string;
  lineSummary: string;
  humanSummary: string;
  legViews: LegDisplayItem[];
}

interface ParticipantViewItem extends ParticipantInput {
  initial: string;
  shortOrigin: string;
  modeLabel: string;
}

interface PickerStationItem extends Station {
  linesText: string;
  subtitle: string;
}

interface IndexPageData {
  icons: typeof ICONS;
  capsuleTop: number;
  capsuleHeight: number;
  capsuleRightInset: number;
  navBottom: number;
  stage: HomeStage;
  cityId: CityId;
  cityName: string;
  strategy: FairnessStrategy;
  strategyLabel: string;
  scope: CandidateScope;
  careParticipantId: string;
  participants: ParticipantViewItem[];
  candidates: CandidateDisplayItem[];
  selectedIndex: number;
  currentCandidate: CandidateDisplayItem | null;
  expandedLegs: boolean;
  computeTimeMs: number;
  mapLat: number;
  mapLng: number;
  markers: MapMarkerItem[];
  polyline: MapPolylineItem[];
  includePoints: Array<{ latitude: number; longitude: number }>;
  creatingRoom: boolean;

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

  // Strategy & preferences drawer
  showPrefSheet: boolean;

  // Room code join drawer
  showJoinSheet: boolean;
  roomCodeInput: string;
  recentRooms: RecentRoomItem[];
}

const DEFAULT_NICKS = ['我', '阿泽', '林林', '小鹿', '大白', '阿K'];

function lightHaptic() {
  wx.vibrateShort({ type: 'light' });
}

function modeToLabel(mode: TravelMode): string {
  if (mode === 'taxi') return '打车';
  if (mode === 'cycling') return '骑行';
  return '地铁';
}

function toParticipantViews(list: ParticipantInput[]): ParticipantViewItem[] {
  return list.map((p, idx) => ({
    ...p,
    avatarColor: p.avatarColor || AVATAR_PALETTE[idx % AVATAR_PALETTE.length],
    initial: (p.nickname || DEFAULT_NICKS[idx] || '友').slice(0, 1),
    shortOrigin: p.originName.replace(/站$/, ''),
    modeLabel: modeToLabel(p.travelMode),
  }));
}

function buildStrategyLabel(
  strategy: FairnessStrategy,
  participants: ParticipantViewItem[],
  careId: string,
): string {
  if (strategy === 'min_total') return '总耗时最短';
  if (strategy === 'care_someone') {
    const cared = participants.find((p) => p.id === careId);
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
      return `重点照顾「${careNickname}」约 ${Math.round(cared.totalMinutes)} 分钟，大家都在 ${maxT} 分钟内`;
    }
  }
  if (spread <= 6) {
    return `大家路上都在 ${minT}~${maxT} 分钟左右，几乎同时到`;
  }
  return `大家都在 ${minT}~${maxT} 分钟内可达，不用谁特意绕远`;
}

function toCandidateDisplay(
  cityId: CityId,
  candidates: MeetingCandidateResult[],
  participants: ParticipantViewItem[],
  strategy: FairnessStrategy,
  careId: string,
): CandidateDisplayItem[] {
  const dataset = getCityDataset(cityId);
  const lineColorMap = new Map(dataset.lines.map((l) => [l.id, l.color]));
  const colorById = new Map(participants.map((p) => [p.id, p.avatarColor || '#10B981']));
  const careNick = participants.find((p) => p.id === careId)?.nickname;

  return candidates.map((c, idx) => {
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
      vibeHighlight: c.hotspotTags[0] || '地铁枢纽',
      primaryLineColor: (firstLine && lineColorMap.get(firstLine)) || '#10B981',
      lineSummary: `${c.lines.join('/')}号线`,
      humanSummary: buildHumanSentence(c, strategy, careNick),
      legViews,
    };
  });
}

Page<IndexPageData, WechatMiniprogram.IAnyObject>({
  touchStartX: 0,
  touchStartY: 0,

  data: {
    icons: ICONS,
    capsuleTop: 48,
    capsuleHeight: 32,
    capsuleRightInset: 104,
    navBottom: 90,
    stage: 'entry',
    cityId: 'beijing',
    cityName: '北京',
    strategy: 'fair',
    strategyLabel: '最公平',
    scope: 'hotspots',
    careParticipantId: '',
    participants: [],
    candidates: [],
    selectedIndex: 0,
    currentCandidate: null,
    expandedLegs: false,
    computeTimeMs: 1,
    mapLat: 39.9289,
    mapLng: 116.416,
    markers: [],
    polyline: [],
    includePoints: [],
    creatingRoom: false,

    showPickerSheet: false,
    pickerEditId: '',
    pickerNickname: '',
    pickerMode: 'transit',
    pickerColor: '#10B981',
    pickerQuery: '',
    pickerFilter: 'hotspots',
    cityLines: [],
    pickerStations: [],

    showPrefSheet: false,
    showJoinSheet: false,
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
    this.initCityEntry('beijing');
  },

  onShow() {
    this.setData({ recentRooms: getRecentRooms() });
  },

  noop() {},

  /**
   * Stage 1 setup: seed 2 clean initial slots so the user can edit in 1 tap or hit Calculate immediately.
   */
  initCityEntry(cityId: CityId) {
    const dataset = getCityDataset(cityId);
    const twoStarter = dataset.defaultParticipants.slice(0, 2).map((p, idx) => ({
      ...p,
      nickname: idx === 0 ? '我' : '好友',
      avatarColor: AVATAR_PALETTE[idx],
    }));
    const participants = toParticipantViews(twoStarter);
    const visuals = buildMapVisuals(participants, null, false);

    this.setData(
      {
        stage: 'entry',
        cityId,
        cityName: dataset.cityName,
        cityLines: dataset.lines,
        participants,
        strategy: 'fair',
        strategyLabel: '最公平',
        careParticipantId: participants[0]?.id ?? '',
        selectedIndex: 0,
        expandedLegs: false,
        mapLat: dataset.center.lat,
        mapLng: dataset.center.lng,
        markers: visuals.markers,
        polyline: [],
        includePoints: visuals.includePoints,
      },
      () => {
        setTimeout(
          () => fitMapToPoints('mainMap', visuals.includePoints, this.data.navBottom + 36, 360),
          120,
        );
      },
    );
  },

  onToggleCity() {
    lightHaptic();
    const nextCity: CityId = this.data.cityId === 'beijing' ? 'shanghai' : 'beijing';
    this.initCityEntry(nextCity);
  },

  /**
   * "试试示例 ›": load 3 classic friends across the city and glide straight into Stage 2 Result Island.
   */
  onTryPresetDemo() {
    lightHaptic();
    const dataset = getCityDataset(this.data.cityId);
    const presetThree = dataset.defaultParticipants.map((p, idx) => ({
      ...p,
      nickname: DEFAULT_NICKS[idx] || p.nickname,
      avatarColor: AVATAR_PALETTE[idx % AVATAR_PALETTE.length],
    }));
    const participants = toParticipantViews(presetThree);
    this.setData(
      {
        participants,
        careParticipantId: participants[0]?.id ?? '',
        expandedLegs: false,
      },
      () => this.computeAndEnterResult(true),
    );
  },

  onStartCalculate() {
    if (this.data.participants.length === 0) {
      wx.showToast({ title: '请先添加至少 1 个位置', icon: 'none' });
      return;
    }
    lightHaptic();
    this.computeAndEnterResult(true);
  },

  onBackToEntry() {
    lightHaptic();
    const visuals = buildMapVisuals(this.data.participants, null, false);
    this.setData(
      {
        stage: 'entry',
        markers: visuals.markers,
        polyline: [],
        includePoints: visuals.includePoints,
      },
      () => fitMapToPoints('mainMap', visuals.includePoints, this.data.navBottom + 36, 360),
    );
  },

  computeAndEnterResult(resetIdx = false) {
    const { cityId, participants, strategy, scope, careParticipantId, navBottom } = this.data;
    if (participants.length === 0) return;

    const dataset = getCityDataset(cityId);
    const effectiveCare =
      strategy === 'care_someone' ? careParticipantId || participants[0].id : '';

    const res = calculateFairMeetingPoints(dataset, {
      cityId,
      participants,
      strategy,
      careParticipantId: effectiveCare || undefined,
      scope,
      topK: 4,
    });

    const list = toCandidateDisplay(cityId, res.candidates, participants, strategy, effectiveCare);
    const idx = resetIdx ? 0 : Math.min(this.data.selectedIndex, Math.max(0, list.length - 1));
    const current = list[idx] ?? null;
    const visuals = buildMapVisuals(participants, current, true);

    this.setData(
      {
        stage: 'result',
        candidates: list,
        selectedIndex: idx,
        currentCandidate: current,
        strategyLabel: buildStrategyLabel(strategy, participants, effectiveCare),
        computeTimeMs: res.computeTimeMs,
        markers: visuals.markers,
        polyline: visuals.polyline,
        includePoints: visuals.includePoints,
      },
      () => {
        setTimeout(() => fitMapToPoints('mainMap', visuals.includePoints, navBottom + 36, 330), 100);
      },
    );
  },

  onSelectCandidateIdx(e: WechatMiniprogram.BaseEvent) {
    const idx = Number(e.currentTarget.dataset.index);
    const target = this.data.candidates[idx];
    if (Number.isNaN(idx) || !target || idx === this.data.selectedIndex) return;
    lightHaptic();
    const visuals = buildMapVisuals(this.data.participants, target, true);
    this.setData(
      {
        selectedIndex: idx,
        currentCandidate: target,
        markers: visuals.markers,
        polyline: visuals.polyline,
        includePoints: visuals.includePoints,
      },
      () => fitMapToPoints('mainMap', visuals.includePoints, this.data.navBottom + 36, 330),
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
    if (!t || this.data.candidates.length <= 1) return;
    const dx = t.clientX - this.touchStartX;
    const dy = t.clientY - this.touchStartY;
    if (Math.abs(dx) < 44 || Math.abs(dy) > 48) return;
    const nextIdx =
      dx < 0
        ? Math.min(this.data.candidates.length - 1, this.data.selectedIndex + 1)
        : Math.max(0, this.data.selectedIndex - 1);
    if (nextIdx === this.data.selectedIndex) return;
    lightHaptic();
    const target = this.data.candidates[nextIdx];
    const visuals = buildMapVisuals(this.data.participants, target, true);
    this.setData(
      {
        selectedIndex: nextIdx,
        currentCandidate: target,
        markers: visuals.markers,
        polyline: visuals.polyline,
        includePoints: visuals.includePoints,
      },
      () => fitMapToPoints('mainMap', visuals.includePoints, this.data.navBottom + 36, 330),
    );
  },

  onRefitMap() {
    lightHaptic();
    const bottomPad = this.data.stage === 'result' ? 330 : 360;
    fitMapToPoints('mainMap', this.data.includePoints, this.data.navBottom + 36, bottomPad);
  },

  // -------- In-page 75% Half-Sheet Station & Mode Picker --------

  onOpenSlotPicker(e: WechatMiniprogram.BaseEvent) {
    const id = e.currentTarget.dataset.id as string;
    const existing = this.data.participants.find((p) => p.id === id);
    lightHaptic();

    if (existing) {
      this.setData(
        {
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
    } else {
      const idx = this.data.participants.length;
      this.setData(
        {
          showPickerSheet: true,
          pickerEditId: '',
          pickerNickname: DEFAULT_NICKS[idx] || `好友${idx + 1}`,
          pickerMode: 'transit',
          pickerColor: AVATAR_PALETTE[idx % AVATAR_PALETTE.length],
          pickerQuery: '',
          pickerFilter: 'hotspots',
        },
        () => this.refreshPickerStations(),
      );
    }
  },

  onClosePickerSheet() {
    this.setData({ showPickerSheet: false });
  },

  refreshPickerStations() {
    const { cityId, pickerQuery, pickerFilter } = this.data;
    const dataset = getCityDataset(cityId);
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

  onPickerModeTap(e: WechatMiniprogram.BaseEvent) {
    const mode = e.currentTarget.dataset.mode as TravelMode;
    if (!mode) return;
    lightHaptic();
    this.setData({ pickerMode: mode });

    // If editing an existing participant, also update mode immediately
    if (this.data.pickerEditId) {
      const next = toParticipantViews(
        this.data.participants.map((p) =>
          p.id === this.data.pickerEditId
            ? {
                ...p,
                nickname: this.data.pickerNickname.trim() || p.nickname,
                travelMode: mode,
              }
            : p,
        ),
      );
      this.setData({ participants: next }, () => {
        if (this.data.stage === 'result') this.computeAndEnterResult(false);
      });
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

  onPickStationRow(e: WechatMiniprogram.BaseEvent) {
    const stationId = e.currentTarget.dataset.id as string;
    const st = this.data.pickerStations.find((s) => s.id === stationId);
    if (!st) return;
    lightHaptic();

    const item: ParticipantInput = {
      id: this.data.pickerEditId || `p_${Date.now().toString(36)}`,
      nickname: this.data.pickerNickname.trim() || '好友',
      avatarColor: this.data.pickerColor,
      originType: 'station',
      stationId: st.id,
      originName: `${st.name}站`,
      point: { lat: st.lat, lng: st.lng },
      travelMode: this.data.pickerMode,
      fuzzyPrivacy: true,
    };

    this.applyPickedParticipant(item);
  },

  onPickFromSystemMap() {
    wx.chooseLocation({
      success: (res) => {
        const item: ParticipantInput = {
          id: this.data.pickerEditId || `p_${Date.now().toString(36)}`,
          nickname: this.data.pickerNickname.trim() || '好友',
          avatarColor: this.data.pickerColor,
          originType: 'point',
          originName: res.name || '地图选点',
          point: { lat: res.latitude, lng: res.longitude },
          travelMode: this.data.pickerMode,
          fuzzyPrivacy: false,
        };
        this.applyPickedParticipant(item);
      },
      fail: () => {
        wx.showToast({ title: '可直接点选下方附近地铁站', icon: 'none' });
      },
    });
  },

  applyPickedParticipant(item: ParticipantInput) {
    const exists = this.data.participants.some((p) => p.id === item.id);
    const rawNext = exists
      ? this.data.participants.map((p) => (p.id === item.id ? item : p))
      : [...this.data.participants, item];
    const participants = toParticipantViews(rawNext);

    this.setData({ participants, showPickerSheet: false }, () => {
      if (this.data.stage === 'result') {
        this.computeAndEnterResult(true);
      } else {
        const visuals = buildMapVisuals(participants, null, false);
        this.setData({
          markers: visuals.markers,
          polyline: [],
          includePoints: visuals.includePoints,
        });
        fitMapToPoints('mainMap', visuals.includePoints, this.data.navBottom + 36, 360);
      }
    });
  },

  onRemoveInPicker() {
    const editId = this.data.pickerEditId;
    if (!editId) return;
    if (this.data.participants.length <= 1) {
      wx.showToast({ title: '至少保留 1 人', icon: 'none' });
      return;
    }
    lightHaptic();
    const participants = this.data.participants.filter((p) => p.id !== editId);
    this.setData({ participants, showPickerSheet: false }, () => {
      if (this.data.stage === 'result') {
        this.computeAndEnterResult(true);
      } else {
        const visuals = buildMapVisuals(participants, null, false);
        this.setData({ markers: visuals.markers, includePoints: visuals.includePoints });
      }
    });
  },

  // -------- Preferences / Strategy Sheet --------

  onOpenPrefSheet() {
    lightHaptic();
    this.setData({ showPrefSheet: true });
  },

  onClosePrefSheet() {
    this.setData({ showPrefSheet: false });
  },

  onChooseStrategy(e: WechatMiniprogram.BaseEvent) {
    const strategy = e.currentTarget.dataset.strategy as FairnessStrategy;
    const careId =
      (e.currentTarget.dataset.careId as string) || this.data.participants[0]?.id || '';
    if (!strategy) return;
    lightHaptic();
    this.setData(
      {
        strategy,
        careParticipantId: strategy === 'care_someone' ? careId : '',
        showPrefSheet: false,
      },
      () => this.computeAndEnterResult(true),
    );
  },

  onChooseScope(e: WechatMiniprogram.BaseEvent) {
    const scope = e.currentTarget.dataset.scope as CandidateScope;
    if (!scope) return;
    lightHaptic();
    this.setData({ scope, showPrefSheet: false }, () => this.computeAndEnterResult(true));
  },

  // -------- Navigation, Poster, Room Join & Create --------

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
    const c = this.data.currentCandidate;
    if (!c) return;
    lightHaptic();
    try {
      await exportPosterAndPreview(this, '#posterCanvas', {
        cityId: this.data.cityId,
        strategy: this.data.strategy,
        candidate: c,
      });
    } catch (err) {
      wx.showToast({ title: '生成图片失败', icon: 'none' });
      console.error(err);
    }
  },

  onOpenJoinSheet() {
    lightHaptic();
    this.setData({ showJoinSheet: true, recentRooms: getRecentRooms() });
  },

  onCloseJoinSheet() {
    this.setData({ showJoinSheet: false });
  },

  onRoomCodeInput(e: WechatMiniprogram.Input) {
    this.setData({ roomCodeInput: e.detail.value.toUpperCase() });
  },

  onJoinByCode() {
    const code = this.data.roomCodeInput.trim().toUpperCase();
    if (code.length < 4) {
      wx.showToast({ title: '请输入 6 位房间码', icon: 'none' });
      return;
    }
    this.setData({ roomCodeInput: '', showJoinSheet: false });
    wx.navigateTo({ url: `/pages/room/room?code=${encodeURIComponent(code)}` });
  },

  onTapRecentRoom(e: WechatMiniprogram.BaseEvent) {
    const code = e.currentTarget.dataset.code as string;
    if (code) {
      this.setData({ showJoinSheet: false });
      wx.navigateTo({ url: `/pages/room/room?code=${encodeURIComponent(code)}` });
    }
  },

  async onCreateGroupRoom() {
    if (this.data.creatingRoom) return;
    lightHaptic();
    this.setData({ creatingRoom: true });
    wx.showLoading({ title: '创建房间...' });
    try {
      const room = await createRoom({
        title: `${this.data.cityName} ${this.data.participants.length} 人碰头局`,
        cityId: this.data.cityId,
        strategy: this.data.strategy,
        careParticipantId:
          this.data.strategy === 'care_someone' ? this.data.careParticipantId : undefined,
        scope: this.data.scope,
        initialParticipants: this.data.participants,
      });
      wx.hideLoading();
      wx.navigateTo({ url: `/pages/room/room?code=${room.code}` });
    } catch (err) {
      wx.hideLoading();
      wx.showToast({ title: '创建失败，请检查网络', icon: 'none' });
      console.error(err);
    } finally {
      this.setData({ creatingRoom: false });
    }
  },

  onOpenAbout() {
    this.setData({ showPrefSheet: false });
    wx.navigateTo({ url: '/pages/about/about' });
  },
});
