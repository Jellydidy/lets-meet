import { describe, expect, it } from 'vitest';
import { BEIJING_DATASET, SHANGHAI_DATASET } from '@lets-meet/city-data';
import { calculateFairMeetingPoints, searchStations } from '../index.js';

describe('@lets-meet/core engine', () => {
  it('computes fair meeting points for Beijing default demo (望京 + 中关村 + 国贸) within 50ms', () => {
    const res = calculateFairMeetingPoints(BEIJING_DATASET, {
      cityId: 'beijing',
      participants: BEIJING_DATASET.defaultParticipants,
      strategy: 'fair',
      scope: 'hotspots',
      topK: 5,
    });

    expect(res.candidates).toHaveLength(5);
    expect(res.computeTimeMs).toBeLessThan(50);
    expect(res.graphStats.stationCount).toBe(BEIJING_DATASET.stations.length);
    expect(res.graphStats.hotspotCount).toBeGreaterThanOrEqual(16);

    const topNames = res.candidates.slice(0, 3).map((c) => c.stationName);
    // Reasonable northeast/central hubs between Wangjing, Zhongguancun, and Guomao
    const expectedCorridor = ['太阳宫', '三元桥', '东直门', '亮马桥', '团结湖', '朝阳门', '鼓楼大街', '南锣鼓巷'];
    expect(topNames.some((n) => expectedCorridor.includes(n))).toBe(true);
    expect(res.candidates[0].legs).toHaveLength(3);
  });

  it('computes fair meeting points for Shanghai default demo (张江高科 + 漕河泾 + 五角场) within 50ms', () => {
    const res = calculateFairMeetingPoints(SHANGHAI_DATASET, {
      cityId: 'shanghai',
      participants: SHANGHAI_DATASET.defaultParticipants,
      strategy: 'fair',
      scope: 'hotspots',
      topK: 5,
    });

    expect(res.candidates).toHaveLength(5);
    expect(res.computeTimeMs).toBeLessThan(50);

    const topNames = res.candidates.slice(0, 3).map((c) => c.stationName);
    const expectedCorridor = [
      '人民广场',
      '南京东路',
      '陆家嘴',
      '世纪大道',
      '一大会址·新天地',
      '豫园',
      '静安寺',
      '南京西路',
      '提篮桥',
    ];
    expect(topNames.some((n) => expectedCorridor.includes(n))).toBe(true);
  });

  it('shifts recommendations toward the cared participant in care_someone strategy', () => {
    const fairRes = calculateFairMeetingPoints(BEIJING_DATASET, {
      cityId: 'beijing',
      participants: BEIJING_DATASET.defaultParticipants,
      strategy: 'fair',
      scope: 'hotspots',
      topK: 5,
    });

    const careZgcRes = calculateFairMeetingPoints(BEIJING_DATASET, {
      cityId: 'beijing',
      participants: BEIJING_DATASET.defaultParticipants,
      strategy: 'care_someone',
      careParticipantId: 'demo-bj-2', // 中关村
      scope: 'hotspots',
      topK: 5,
    });

    const zgcFairLeg = fairRes.candidates[0].legs.find((l) => l.participantId === 'demo-bj-2')!;
    const zgcCareLeg = careZgcRes.candidates[0].legs.find((l) => l.participantId === 'demo-bj-2')!;
    expect(zgcCareLeg.totalMinutes).toBeLessThanOrEqual(zgcFairLeg.totalMinutes);
    expect(careZgcRes.candidates[0].reason).toContain('照顾');
  });

  it('supports mixed travel modes (transit + taxi + cycling) and arbitrary coordinate origins', () => {
    const res = calculateFairMeetingPoints(SHANGHAI_DATASET, {
      cityId: 'shanghai',
      participants: [
        {
          id: 'p1',
          nickname: '地铁党',
          originType: 'point',
          originName: '浦东世纪公园附近',
          point: { lat: 31.215, lng: 121.552 },
          travelMode: 'transit',
        },
        {
          id: 'p2',
          nickname: '打车党',
          originType: 'point',
          originName: '徐汇滨江',
          point: { lat: 31.178, lng: 121.458 },
          travelMode: 'taxi',
        },
        {
          id: 'p3',
          nickname: '骑行党',
          originType: 'station',
          stationId: 'sh-jingansi',
          originName: '静安寺站',
          point: { lat: 31.2236, lng: 121.4461 },
          travelMode: 'cycling',
        },
      ],
      strategy: 'min_total',
      scope: 'all_stations',
      topK: 5,
    });

    expect(res.candidates).toHaveLength(5);
    const first = res.candidates[0];
    expect(first.legs[0].accessMinutes).toBeGreaterThanOrEqual(0);
    expect(first.legs[0].entryStationName).toBeDefined();
    expect(first.legs[1].travelMode).toBe('taxi');
    expect(first.legs[2].travelMode).toBe('cycling');
  });

  it('searches stations by Chinese name, hotspot name, pinyin, and aliases', () => {
    expect(searchStations(BEIJING_DATASET, 'sanlitun')[0]?.id).toBe('bj-tuanjiehu');
    expect(searchStations(BEIJING_DATASET, '三里屯')[0]?.id).toBe('bj-tuanjiehu');
    expect(searchStations(BEIJING_DATASET, 'heshenghui')[0]?.id).toBe('bj-jiulongshan');
    expect(searchStations(BEIJING_DATASET, 'cbd')[0]?.id).toBe('bj-guomao');
    expect(searchStations(SHANGHAI_DATASET, '静安')[0]?.id).toBe('sh-jingansi');
    expect(searchStations(SHANGHAI_DATASET, 'iapm')[0]?.id).toBe('sh-shanxinanlu');
    expect(searchStations(SHANGHAI_DATASET, 'wukanglu')[0]?.id).toBe('sh-jiaotongdaxue');
  });

  it('reconstructs transit station path names for participants', () => {
    const res = calculateFairMeetingPoints(BEIJING_DATASET, {
      cityId: 'beijing',
      participants: BEIJING_DATASET.defaultParticipants,
      strategy: 'fair',
      scope: 'hotspots',
      topK: 3,
    });

    const firstLeg = res.candidates[0].legs[0];
    expect(firstLeg.pathStationNames).toBeDefined();
    expect(firstLeg.pathStationNames!.length).toBeGreaterThanOrEqual(2);
    expect(firstLeg.pathStationNames![0]).toBe('望京');
    expect(firstLeg.pathStationNames![firstLeg.pathStationNames!.length - 1]).toBe(
      res.candidates[0].stationName,
    );
  });
});
