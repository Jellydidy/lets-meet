import type { CityId, LineInfo, ParticipantInput, Station, TravelMode } from '@lets-meet/shared';
import { getCityDataset, searchStations } from '../../lib/engine';
import { ICONS } from '../../utils/icons';
import { buildLineBadges, type LineBadgeItem } from '../../utils/map';

interface StationViewItem extends Station {
  lineBadges: LineBadgeItem[];
}

interface PickerPageData {
  icons: typeof ICONS;
  cityId: CityId;
  editId: string;
  nickname: string;
  initial: string;
  travelMode: TravelMode;
  query: string;
  activeFilter: string; // 'hotspots' | 'all' | lineId
  lines: LineInfo[];
  stations: StationViewItem[];
  avatarColor: string;
}

const RANDOM_NAMES = ['干饭搭子', '准点选手', '周五放飞', '快乐小狗', '微醺代表', '碰头委员'];

function lightHaptic() {
  wx.vibrateShort({ type: 'light' });
}

Page<PickerPageData, WechatMiniprogram.IAnyObject>({
  data: {
    icons: ICONS,
    cityId: 'beijing',
    editId: '',
    nickname: '',
    initial: '友',
    travelMode: 'transit',
    query: '',
    activeFilter: 'hotspots',
    lines: [],
    stations: [],
    avatarColor: '#FF5A36',
  },

  onLoad(options) {
    const cityId = (options.cityId === 'shanghai' ? 'shanghai' : 'beijing') as CityId;
    const avatarColor = options.color ? decodeURIComponent(options.color) : '#FF5A36';
    const editId = options.editId ? decodeURIComponent(options.editId) : '';
    const modeParam = options.mode as TravelMode | undefined;
    const travelMode: TravelMode =
      modeParam === 'taxi' || modeParam === 'cycling' ? modeParam : 'transit';
    const randomNick = RANDOM_NAMES[Math.floor(Math.random() * RANDOM_NAMES.length)];
    const nickname = options.nickname ? decodeURIComponent(options.nickname) : randomNick;
    const dataset = getCityDataset(cityId);

    wx.setNavigationBarTitle({
      title: editId ? '调整好友出发地' : `${dataset.cityName} · 选择出发地`,
    });

    this.setData(
      {
        cityId,
        editId,
        avatarColor,
        travelMode,
        nickname,
        initial: (nickname || '友').slice(0, 1),
        lines: dataset.lines,
        activeFilter: 'hotspots',
      },
      () => this.applyFilterAndSearch(),
    );
  },

  applyFilterAndSearch() {
    const { cityId, query, activeFilter } = this.data;
    const dataset = getCityDataset(cityId);
    const trimmed = query.trim();

    let rawList: Station[];
    if (trimmed) {
      rawList = searchStations(dataset, trimmed, { limit: 40 });
    } else if (activeFilter === 'hotspots') {
      rawList = searchStations(dataset, '', { limit: 30, hotspotsOnly: true });
    } else if (activeFilter === 'all') {
      rawList = searchStations(dataset, '', { limit: 60 });
    } else {
      rawList = dataset.stations.filter((s) => s.lines.includes(activeFilter));
    }

    const stations: StationViewItem[] = rawList.map((s) => ({
      ...s,
      lineBadges: buildLineBadges(dataset, s.lines),
    }));

    this.setData({ stations });
  },

  onNicknameInput(e: WechatMiniprogram.Input) {
    const nickname = e.detail.value;
    this.setData({
      nickname,
      initial: (nickname.trim() || '友').slice(0, 1),
    });
  },

  onSelectMode(e: WechatMiniprogram.BaseEvent) {
    const travelMode = e.currentTarget.dataset.mode as TravelMode;
    if (travelMode && travelMode !== this.data.travelMode) {
      lightHaptic();
      this.setData({ travelMode });
    }
  },

  onSelectFilter(e: WechatMiniprogram.BaseEvent) {
    const filter = e.currentTarget.dataset.filter as string;
    if (!filter) return;
    lightHaptic();
    this.setData({ activeFilter: filter, query: '' }, () => this.applyFilterAndSearch());
  },

  onSearchInput(e: WechatMiniprogram.Input) {
    this.setData({ query: e.detail.value }, () => this.applyFilterAndSearch());
  },

  onClearQuery() {
    this.setData({ query: '' }, () => this.applyFilterAndSearch());
  },

  onPickStation(e: WechatMiniprogram.BaseEvent) {
    const stationId = e.currentTarget.dataset.id as string;
    const station = this.data.stations.find((s) => s.id === stationId);
    if (!station) return;
    lightHaptic();

    const participant: ParticipantInput = {
      id: this.data.editId || `p_${Date.now().toString(36)}`,
      nickname: this.data.nickname.trim() || '同行好友',
      avatarColor: this.data.avatarColor,
      originType: 'station',
      stationId: station.id,
      originName: `${station.name}站`,
      point: { lat: station.lat, lng: station.lng },
      travelMode: this.data.travelMode,
      fuzzyPrivacy: true,
    };

    const channel = this.getOpenerEventChannel();
    if (channel && typeof channel.emit === 'function') {
      channel.emit('onPicked', participant);
    }
    wx.navigateBack();
  },

  onChooseMapLocation() {
    wx.chooseLocation({
      success: (res) => {
        const participant: ParticipantInput = {
          id: this.data.editId || `p_${Date.now().toString(36)}`,
          nickname: this.data.nickname.trim() || '同行好友',
          avatarColor: this.data.avatarColor,
          originType: 'point',
          originName: res.name || '地图选点',
          point: { lat: res.latitude, lng: res.longitude },
          travelMode: this.data.travelMode,
          fuzzyPrivacy: false,
        };
        const channel = this.getOpenerEventChannel();
        if (channel && typeof channel.emit === 'function') {
          channel.emit('onPicked', participant);
        }
        wx.navigateBack();
      },
      fail: () => {
        wx.showToast({ title: '可在下方直接点选附近地铁站', icon: 'none' });
      },
    });
  },
});
