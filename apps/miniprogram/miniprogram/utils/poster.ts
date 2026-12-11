import type { CityId, FairnessStrategy, MeetingCandidateResult } from '@lets-meet/shared';
import { getCityDataset } from '../lib/engine';
import { AVATAR_PALETTE, buildLineBadges } from './map';

export interface PosterPayload {
  cityId: CityId;
  strategy: FairnessStrategy;
  roomCode?: string;
  candidate: MeetingCandidateResult;
}

interface Canvas2DNode {
  width: number;
  height: number;
  getContext(type: '2d'): Canvas2DContext;
}

interface Canvas2DContext {
  fillStyle: string;
  strokeStyle: string;
  lineWidth: number;
  font: string;
  textAlign: 'left' | 'center' | 'right';
  setLineDash(segments: number[]): void;
  scale(x: number, y: number): void;
  fillRect(x: number, y: number, w: number, h: number): void;
  beginPath(): void;
  arc(x: number, y: number, r: number, sAngle: number, eAngle: number): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  quadraticCurveTo(cpx: number, cpy: number, x: number, y: number): void;
  closePath(): void;
  fill(): void;
  stroke(): void;
  fillText(text: string, x: number, y: number, maxWidth?: number): void;
}

const STRATEGY_LABELS: Record<FairnessStrategy, string> = {
  fair: '最公平折中',
  min_total: '总耗时最短',
  care_someone: '偏心照顾',
};

function drawRoundRect(
  ctx: Canvas2DContext,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function drawDecisionPoster(canvas: Canvas2DNode, dpr: number, payload: PosterPayload): void {
  const width = 720;
  const height = 1040;
  canvas.width = width * dpr;
  canvas.height = height * dpr;

  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);

  const dataset = getCityDataset(payload.cityId);
  const lineBadges = buildLineBadges(dataset, payload.candidate.lines);

  // 1. Warm ivory gallery background
  ctx.fillStyle = '#F6F5F0';
  ctx.fillRect(0, 0, width, height);

  // Top editorial brand eyebrow
  ctx.fillStyle = '#EA3E1E';
  ctx.font = 'bold 22px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(
    `LETS MEET · ${dataset.cityName}聚会碰头票${payload.roomCode ? `  #${payload.roomCode}` : ''}`,
    48,
    66,
  );

  ctx.fillStyle = '#71717A';
  ctx.font = '20px sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(STRATEGY_LABELS[payload.strategy], width - 48, 66);

  // 2. Main boarding-pass white ticket card
  const cardX = 40;
  const cardY = 92;
  const cardW = width - 80;
  const cardH = 856;

  ctx.fillStyle = '#FFFFFF';
  drawRoundRect(ctx, cardX, cardY, cardW, cardH, 36);
  ctx.fill();

  // Top coral rank pill & fairness seal
  ctx.fillStyle = '#FF5A36';
  drawRoundRect(ctx, 76, 132, 168, 38, 19);
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 20px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('最佳碰头推荐', 160, 158);

  ctx.fillStyle = '#18181B';
  drawRoundRect(ctx, width - 216, 132, 140, 38, 19);
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText(`公平 ${payload.candidate.fairnessGrade} 级`, width - 146, 158);

  // Hero destination title
  ctx.fillStyle = '#18181B';
  ctx.font = 'bold 48px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(payload.candidate.name, 76, 232, cardW - 72);

  // Station + official subway colored pills
  ctx.fillStyle = '#52525B';
  ctx.font = 'bold 24px sans-serif';
  ctx.fillText(`${payload.candidate.stationName}地铁站`, 76, 276);

  let pillX = 76 + (payload.candidate.stationName.length + 3) * 24 + 8;
  lineBadges.slice(0, 4).forEach((lb) => {
    const pillW = lb.label.length * 18 + 24;
    ctx.fillStyle = lb.color;
    drawRoundRect(ctx, pillX, 252, pillW, 32, 16);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 18px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(lb.label, pillX + pillW / 2, 274);
    pillX += pillW + 10;
  });

  // Ticket perforation dashed line + left/right semicircular cutouts
  const perfY = 324;
  ctx.strokeStyle = '#E4E4E7';
  ctx.lineWidth = 2;
  ctx.setLineDash([8, 8]);
  ctx.beginPath();
  ctx.moveTo(cardX + 24, perfY);
  ctx.lineTo(cardX + cardW - 24, perfY);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.fillStyle = '#F6F5F0';
  ctx.beginPath();
  ctx.arc(cardX, perfY, 18, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cardX + cardW, perfY, 18, 0, Math.PI * 2);
  ctx.fill();

  // 3 Bento KPI stats
  ctx.fillStyle = '#FAF9F5';
  drawRoundRect(ctx, 76, 356, cardW - 72, 132, 24);
  ctx.fill();

  const kpis = [
    { label: '人均路上', val: `${payload.candidate.avgMinutes}分`, accent: false },
    { label: '最大仅差', val: `${payload.candidate.spreadMinutes}分`, accent: true },
    { label: '最久到达', val: `${payload.candidate.maxMinutes}分`, accent: false },
  ];
  kpis.forEach((k, idx) => {
    const cx = 172 + idx * 188;
    ctx.fillStyle = k.accent ? '#EA3E1E' : '#18181B';
    ctx.font = 'bold 38px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(k.val, cx, 416);

    ctx.fillStyle = '#71717A';
    ctx.font = '20px sans-serif';
    ctx.fillText(k.label, cx, 452);
  });

  // Participant travel bars
  ctx.fillStyle = '#18181B';
  ctx.font = 'bold 26px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('同行好友路上耗时', 76, 542);

  const maxBarMin = Math.max(25, payload.candidate.maxMinutes);
  const legs = payload.candidate.legs.slice(0, 5);

  legs.forEach((leg, idx) => {
    const rowY = 594 + idx * 62;
    const color = AVATAR_PALETTE[idx % AVATAR_PALETTE.length];

    // Colored dot
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(86, rowY - 8, 7, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#18181B';
    ctx.font = 'bold 22px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`${leg.nickname} · ${leg.originName}`, 104, rowY, 240);

    // Track
    ctx.fillStyle = '#F1F0EB';
    drawRoundRect(ctx, 356, rowY - 17, 196, 16, 8);
    ctx.fill();

    // Fill
    const fillW = Math.max(26, Math.round((leg.totalMinutes / maxBarMin) * 196));
    ctx.fillStyle = color;
    drawRoundRect(ctx, 356, rowY - 17, fillW, 16, 8);
    ctx.fill();

    ctx.fillStyle = '#18181B';
    ctx.font = 'bold 23px sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(`${leg.totalMinutes}分`, width - 76, rowY);
  });

  // Vibe tags
  let tagX = 76;
  payload.candidate.hotspotTags.slice(0, 3).forEach((tag) => {
    const label = `# ${tag}`;
    const tagW = label.length * 20 + 28;
    ctx.fillStyle = '#F6F5F0';
    drawRoundRect(ctx, tagX, 886, tagW, 38, 19);
    ctx.fill();
    ctx.fillStyle = '#52525B';
    ctx.font = 'bold 19px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(label, tagX + tagW / 2, 912);
    tagX += tagW + 12;
  });

  // Bottom signature
  ctx.fillStyle = '#71717A';
  ctx.font = '21px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('微信搜「好久不见-聚会地点选取」· 约饭见面，谁也不绕远路', width / 2, 998);
}

export function exportPosterAndPreview(
  pageContext: WechatMiniprogram.Page.Instance<
    WechatMiniprogram.IAnyObject,
    WechatMiniprogram.IAnyObject
  >,
  canvasSelector: string,
  payload: PosterPayload,
): Promise<string> {
  return new Promise((resolve, reject) => {
    wx.showLoading({ title: '绘制碰头票根...' });
    const query = wx.createSelectorQuery().in(pageContext);
    query
      .select(canvasSelector)
      .fields({ node: true, size: true })
      .exec((res) => {
        const node = res?.[0]?.node as Canvas2DNode | undefined;
        if (!node) {
          wx.hideLoading();
          reject(new Error('Poster canvas node not found'));
          return;
        }
        try {
          const dpr = wx.getWindowInfo ? wx.getWindowInfo().pixelRatio : 2;
          drawDecisionPoster(node, Math.min(2, dpr || 2), payload);
          wx.canvasToTempFilePath({
            canvas: node as unknown as WechatMiniprogram.Canvas,
            fileType: 'png',
            quality: 1,
            success: (fileRes) => {
              wx.hideLoading();
              wx.previewImage({
                urls: [fileRes.tempFilePath],
                current: fileRes.tempFilePath,
              });
              resolve(fileRes.tempFilePath);
            },
            fail: (err) => {
              wx.hideLoading();
              reject(err);
            },
          });
        } catch (err) {
          wx.hideLoading();
          reject(err);
        }
      });
  });
}
