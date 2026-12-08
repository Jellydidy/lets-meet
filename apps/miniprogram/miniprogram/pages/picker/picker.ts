import type { CityId, ParticipantInput, Station, TravelMode } from '@lets-meet/shared';
import { getCityDataset, searchStations } from '../../lib/engine';

interface PickerPageData {
  cityId: CityId;
  nickname: string;
  travelMode: TravelMode;
  query: string;
  stations: Station[];
  avatarColor: string;
}

const RANDOM_NAMES = ['地铁达人', '准点赴约', '干饭先锋', '周五放飞', '碰头小队长'];

Page<PickerPageData, WechatMiniprogram.IAnyObject>({
  data: {
    cityId: 'beijing',
    nickname: '',
    travelMode: 'transit',
    query: '',
    stations: [],
    avatarColor: '#10B981',
  },

  onLoad(options) {
    const cityId = (options.cityId === 'shanghai' ? 'shanghai' : 'beijing') as CityId;
    const avatarColor = options.color ? decodeURIComponent(options.color) : '#10B981';
    const randomNick = RANDOM_NAMES[Math.floor(Math.random() * RANDOM_NAMES.length)];
    const dataset = getCityDataset(cityId);
    const stations = searchStations(dataset, '', { limit: 24 });

    this.setData({
      cityId,
      avatarColor,
      nickname: options.nickname ? decodeURIComponent(options.nickname) : randomNick,
      stations,
    });
  },

  onNicknameInput(e: WechatMiniprogram.Input) {
    this.setData({ nickname: e.detail.value });
  },

  onSelectMode(e: WechatMiniprogram.BaseEvent) {
    const travelMode = e.currentTarget.dataset.mode as TravelMode;
    if (travelMode) {
      this.setData({ travelMode });
    }
  },

  onSearchInput(e: WechatMiniprogram.Input) {
    const query = e.detail.value;
    const dataset = getCityDataset(this.data.cityId);
    const stations = searchStations(dataset, query, { limit: 24 });
    this.setData({ query, stations });
  },

  onPickStation(e: WechatMiniprogram.BaseEvent) {
    const stationId = e.currentTarget.dataset.id as string;
    const station = this.data.stations.find((s) => s.id === stationId);
    if (!station) return;

    const participant: ParticipantInput = {
      id: `p_${Date.now().toString(36)}`,
      nickname: this.data.nickname.trim() || '神秘好友',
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
          id: `p_${Date.now().toString(36)}`,
          nickname: this.data.nickname.trim() || '神秘好友',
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
        wx.showToast({ title: '可在下方直接选附近地铁站', icon: 'none' });
      },
    });
  },
});
