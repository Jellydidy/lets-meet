import type { CityId, FairnessStrategy, MeetingCandidateResult } from '@lets-meet/shared';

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
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  quadraticCurveTo(cpx: number, cpy: number, x: number, y: number): void;
  closePath(): void;
  fill(): void;
  stroke(): void;
  fillText(text: string, x: number, y: number, maxWidth?: number): void;
}

const STRATEGY_LABELS: Record<FairnessStrategy, string> = {
  fair: '最公平策略',
  min_total: '总耗时最短',
  care_someone: '照顾某人策略',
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
  const width = 600;
  const height = 840;
  canvas.width = width * dpr;
  canvas.height = height * dpr;

  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);

  // Canvas background
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(0, 0, width, height);

  // Top dark hero header
  ctx.fillStyle = '#0F172A';
  drawRoundRect(ctx, 28, 28, width - 56, 200, 24);
  ctx.fill();

  const cityName = payload.cityId === 'beijing' ? '北京' : '上海';
  ctx.fillStyle = '#6EE7B7';
  ctx.font = 'bold 22px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(
    `LETS MEET · ${cityName}公平中间点${payload.roomCode ? ` · 房间 ${payload.roomCode}` : ''}`,
    56,
    76,
  );

  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 40px sans-serif';
  ctx.fillText(payload.candidate.name, 56, 134, 460);

  ctx.fillStyle = '#CBD5E1';
  ctx.font = '22px sans-serif';
  ctx.fillText(
    `${payload.candidate.stationName}站（${payload.candidate.lines.join('/')}号线） · ${STRATEGY_LABELS[payload.strategy]}`,
    56,
    176,
    490,
  );

  // Grade pill
  ctx.fillStyle = '#10B981';
  drawRoundRect(ctx, 56, 192, 136, 30, 15);
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 18px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(`公平评级 ${payload.candidate.fairnessGrade}`, 124, 213);

  // Summary metrics card
  ctx.fillStyle = '#FFFFFF';
  drawRoundRect(ctx, 28, 250, width - 56, 146, 20);
  ctx.fill();

  const metrics = [
    { label: '人均耗时', val: `${payload.candidate.avgMinutes} 分钟` },
    { label: '最大耗时差', val: `${payload.candidate.spreadMinutes} 分钟` },
    { label: '最久到达', val: `${payload.candidate.maxMinutes} 分钟` },
  ];
  metrics.forEach((m, idx) => {
    const cx = 118 + idx * 182;
    ctx.fillStyle = '#0F172A';
    ctx.font = 'bold 32px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(m.val, cx, 310);

    ctx.fillStyle = '#64748B';
    ctx.font = '20px sans-serif';
    ctx.fillText(m.label, cx, 344);
  });

  ctx.fillStyle = '#475569';
  ctx.font = '20px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(payload.candidate.reason, 56, 382, width - 112);

  // Participant breakdown card
  ctx.fillStyle = '#FFFFFF';
  drawRoundRect(ctx, 28, 418, width - 56, 332, 20);
  ctx.fill();

  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 24px sans-serif';
  ctx.fillText('全员到达耗时对比', 56, 462);

  const maxBarMin = Math.max(30, payload.candidate.maxMinutes);
  const barColors = ['#10B981', '#4F46E5', '#F59E0B', '#EC4899', '#0EA5E9'];
  const legs = payload.candidate.legs.slice(0, 5);

  legs.forEach((leg, idx) => {
    const y = 502 + idx * 48;
    ctx.fillStyle = '#334155';
    ctx.font = '20px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`${leg.nickname}（${leg.originName}）`, 56, y, 220);

    // Background track
    ctx.fillStyle = '#F1F5F9';
    drawRoundRect(ctx, 290, y - 16, 190, 18, 9);
    ctx.fill();

    // Filled bar
    const fillW = Math.max(24, Math.round((leg.totalMinutes / maxBarMin) * 190));
    ctx.fillStyle = barColors[idx % barColors.length];
    drawRoundRect(ctx, 290, y - 16, fillW, 18, 9);
    ctx.fill();

    ctx.fillStyle = '#0F172A';
    ctx.font = 'bold 20px sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(`${leg.totalMinutes}分`, width - 56, y);
  });

  // Footer
  ctx.fillStyle = '#64748B';
  ctx.font = '19px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('微信搜「Lets Meet 公平中间点」· 聚餐约会不再互相迁就', width / 2, 796);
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
    wx.showLoading({ title: '生成海报中...' });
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
