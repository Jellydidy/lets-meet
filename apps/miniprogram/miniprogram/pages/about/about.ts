import type { LineInfo } from '@lets-meet/shared';
import { APP_CONFIG } from '../../config';
import { calculateFairMeetingPoints, getCityDataset, getTransitGraph } from '../../lib/engine';

interface CityMetricCard {
  cityName: string;
  stationCount: number;
  stateNodeCount: number;
  edgeCount: number;
  hotspotCount: number;
  benchmarkMs: number;
  lines: LineInfo[];
}

interface AboutPageData {
  apiMode: string;
  metrics: CityMetricCard[];
}

Page<AboutPageData, WechatMiniprogram.IAnyObject>({
  data: {
    apiMode: APP_CONFIG.API_MODE,
    metrics: [],
  },

  onLoad() {
    const cityIds = ['beijing', 'shanghai'] as const;
    const metrics: CityMetricCard[] = cityIds.map((cityId) => {
      const dataset = getCityDataset(cityId);
      const graph = getTransitGraph(dataset);
      const res = calculateFairMeetingPoints(dataset, {
        cityId,
        participants: dataset.defaultParticipants,
        strategy: 'fair',
        scope: 'hotspots',
        topK: 5,
      });
      return {
        cityName: dataset.cityName,
        stationCount: graph.stats.stationCount,
        stateNodeCount: graph.stats.stateNodeCount,
        edgeCount: graph.stats.edgeCount,
        hotspotCount: graph.stats.hotspotCount,
        benchmarkMs: res.computeTimeMs,
        lines: dataset.lines,
      };
    });

    this.setData({ metrics });
  },

  onCopyRepo() {
    wx.setClipboardData({
      data: 'https://github.com/Jellydidy/lets-meet',
      success: () => wx.showToast({ title: 'GitHub 仓库链接已复制', icon: 'none' }),
    });
  },
});
