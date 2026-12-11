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
  care_someone: '偏心照顾策略',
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

  // Warm cream editorial canvas
  ctx.fillStyle = '#F7F6F2';
  ctx.fillRect(0, 0, width, height);

  // Top coral-accent editorial hero card
  ctx.fillStyle = '#18181B';
  drawRoundRect(ctx, 28, 28, width - 56, 214, 28);
  ctx.fill();

  const cityName = payload.cityId === 'beijing' ? '北京' : '上海';
  ctx.fillStyle = '#FF8A70';
  ctx.font = 'bold 21px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(
    `好久不见 · ${cityName}聚会碰头${payload.roomCode ? ` · 房间 ${payload.roomCode}` : ''}`,
    56,
    78,
  );

  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 42px sans-serif';
  ctx.fillText(payload.candidate.name, 56, 138, 480);

  ctx.fillStyle = '#D4D4D8';
  ctx.font = '22px sans-serif';
  ctx.fillText(
    `${payload.candidate.stationName}站（${payload.candidate.lines.join('/')}号线） · ${STRATEGY_LABELS[payload.strategy]}`,
    56,
    180,
    490,
  );

  // Coral fairness badge
  ctx.fillStyle = '#FF5A36';
  drawRoundRect(ctx, 56, 196, 140, 32, 16);
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 18px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(`公平评级 ${payload.candidate.fairnessGrade}`, 126, 218);

  // KPI white card
  ctx.fillStyle = '#FFFFFF';
  drawRoundRect(ctx, 28, 262, width - 56, 146, 24);
  ctx.fill();

  const metrics = [
    { label: '人均路上', val: `${payload.candidate.avgMinutes} 分`, accent: false },
    { label: '最大耗时差', val: `${payload.candidate.spreadMinutes} 分`, accent: true },
    { label: '最久到达', val: `${payload.candidate.maxMinutes} 分`, accent: false },
  ];
  metrics.forEach((m, idx) => {
    const cx = 118 + idx * 182;
    ctx.fillStyle = m.accent ? '#FF5A36' : '#18181B';
    ctx.font = 'bold 34px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(m.val, cx, 322);

    ctx.fillStyle = '#71717A';
    ctx.font = '20px sans-serif';
    ctx.fillText(m.label, cx, 354);
  });

  ctx.fillStyle = '#52525B';
  ctx.font = '20px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(payload.candidate.reason, 56, 392, width - 112);

  // Participant time bars card
  ctx.fillStyle = '#FFFFFF';
  drawRoundRect(ctx, 28, 428, width - 56, 322, 24);
  ctx.fill();

  ctx.fillStyle = '#18181B';
  ctx.font = 'bold 24px sans-serif';
  ctx.fillText('全员路上耗时对比', 56, 472);

  const maxBarMin = Math.max(25, payload.candidate.maxMinutes);
  const barColors = ['#FF6B4A', '#3B82F6', '#10B981', '#8B5CF6', '#F59E0B'];
  const legs = payload.candidate.legs.slice(0, 5);

  legs.forEach((leg, idx) => {
    const y = 514 + idx * 46;
    ctx.fillStyle = '#27272A';
    ctx.font = '20px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`${leg.nickname}（${leg.originName}）`, 56, y, 224);

    ctx.fillStyle = '#F4F4F5';
    drawRoundRect(ctx, 294, y - 16, 186, 18, 9);
    ctx.fill();

    const fillW = Math.max(24, Math.round((leg.totalMinutes / maxBarMin) * 186));
    ctx.fillStyle = barColors[idx % barColors.length];
    drawRoundRect(ctx, 294, y - 16, fillW, 18, 9);
    ctx.fill();

    ctx.fillStyle = '#18181B';
    ctx.font = 'bold 20px sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(`${leg.totalMinutes}分`, width - 56, y);
  });

  // Footer
  ctx.fillStyle = '#71717A';
  ctx.font = '19px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('微信搜「好久不见-聚会地点选取」· 聚餐约会不再互相迁就', width / 2, 796);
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
