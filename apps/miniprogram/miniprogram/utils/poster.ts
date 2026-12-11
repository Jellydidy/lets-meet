import type { CityId, FairnessStrategy, MeetingCandidateResult } from '@lets-meet/shared';
import { getCityDataset } from '../lib/engine';
import { AVATAR_PALETTE } from './map';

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
  fair: '公平折中',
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
  const height = 980;
  canvas.width = width * dpr;
  canvas.height = height * dpr;

  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);

  const dataset = getCityDataset(payload.cityId);
  const minT = Math.round(payload.candidate.minMinutes);
  const maxT = Math.round(payload.candidate.maxMinutes);

  // Clean cool alabaster background
  ctx.fillStyle = '#F4F5F6';
  ctx.fillRect(0, 0, width, height);

  // Pure white floating island card
  const cardX = 44;
  const cardY = 56;
  const cardW = width - 88;
  const cardH = 836;
  ctx.fillStyle = '#FFFFFF';
  drawRoundRect(ctx, cardX, cardY, cardW, cardH, 44);
  ctx.fill();

  // Top emerald dot + eyebrow
  ctx.fillStyle = '#10B981';
  ctx.beginPath();
  ctx.arc(96, 120, 7, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#71717A';
  ctx.font = 'bold 21px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(
    `好久不见 · ${dataset.cityName}碰头约定${payload.roomCode ? ` · #${payload.roomCode}` : ''}`,
    114,
    127,
  );

  ctx.fillStyle = '#111827';
  drawRoundRect(ctx, width - 208, 100, 120, 38, 19);
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 18px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(STRATEGY_LABELS[payload.strategy], width - 148, 125);

  // Big clean destination title
  ctx.fillStyle = '#111827';
  ctx.font = 'bold 52px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(payload.candidate.name, 88, 224, cardW - 88);

  ctx.fillStyle = '#71717A';
  ctx.font = '24px sans-serif';
  ctx.fillText(
    `${payload.candidate.stationName}站（${payload.candidate.lines.join('/')}号线）`,
    88,
    270,
  );

  // Natural human summary sentence
  ctx.fillStyle = '#059669';
  ctx.font = 'bold 24px sans-serif';
  ctx.fillText(`大家路上都在 ${minT}~${maxT} 分钟内，不用谁特意绕远`, 88, 326, cardW - 88);

  // Subtle divider
  ctx.fillStyle = '#F4F4F5';
  ctx.fillRect(88, 366, cardW - 88, 2);

  // Clean participant rows
  const legs = payload.candidate.legs.slice(0, 6);
  legs.forEach((leg, idx) => {
    const y = 432 + idx * 72;
    const color = AVATAR_PALETTE[idx % AVATAR_PALETTE.length];

    ctx.fillStyle = '#F8FAFC';
    drawRoundRect(ctx, 88, y - 38, cardW - 88, 58, 20);
    ctx.fill();

    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(118, y - 9, 8, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#111827';
    ctx.font = 'bold 24px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(leg.nickname, 142, y, 160);

    ctx.fillStyle = '#9CA3AF';
    ctx.font = '22px sans-serif';
    ctx.fillText(`${leg.originName.replace(/站$/, '')}出发`, 260, y, 180);

    ctx.fillStyle = '#111827';
    ctx.font = 'bold 25px sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(`约 ${Math.round(leg.totalMinutes)} 分钟`, width - 114, y);
  });

  // Footer
  ctx.fillStyle = '#9CA3AF';
  ctx.font = '20px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('微信搜「好久不见-聚会地点选取」· 约饭见面不绕远路', width / 2, 944);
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
    wx.showLoading({ title: '生成分享卡...' });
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
