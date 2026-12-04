export interface ReportImageData {
  personName: string;
  dynasty: string;
  title: string;
  portraitUrl: string;
  tags: readonly string[];
  summary: string;
  scores: readonly { label: string; value: number }[];
  evidence: readonly { scenario: string; choice: string; explanation: string }[];
  storyTitle: string;
  story: string;
  sourceLabel: string;
}

export type ReportImageKind = 'share' | 'full';

const width = 1080;
const shareHeight = 1440;
const margin = 84;
const right = width - margin;
const contentWidth = right - margin;
const ink = '#252019';
const red = '#9f3a2c';
const muted = '#685b4b';
const rule = '#d7c7ad';
const paper = '#f7f0e3';
const serif = '"Noto Serif SC Variable", "Noto Serif SC", "Songti SC", SimSun, serif';
const sans = '"Noto Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif';

function font(size: number, weight = 400, family = sans) {
  return `${weight} ${size}px ${family}`;
}

const type = {
  name: font(108, 700, serif),
  title: font(40, 600, serif),
  heading: font(43, 700, serif),
  brand: font(43, 700, serif),
  choice: font(36, 600, serif),
  text: font(34),
  opening: font(33, 500, serif),
  note: font(27),
  label: font(24, 600),
  stamp: font(38, 700, serif),
};

function drawText(
  ctx: CanvasRenderingContext2D, text: string, x: number, y: number,
  face: string, color = ink, align: CanvasTextAlign = 'left', maxWidth?: number,
) {
  ctx.font = face;
  ctx.textAlign = align;
  ctx.textBaseline = 'top';
  ctx.fillStyle = color;
  if (maxWidth === undefined) {
    ctx.fillText(text, x, y);
  } else {
    ctx.fillText(text, x, y, maxWidth);
  }
}

const closingPunctuation = /^[，。！？：；、）》】」』”’…]$/u;

function wrapText(ctx: CanvasRenderingContext2D, text: string, face: string, available: number) {
  ctx.font = face;
  const lines: string[] = [];
  for (const paragraph of text.trim().split(/\r?\n/u)) {
    const paragraphLines: string[] = [];
    const tokens = paragraph.match(/[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*|./gu) ?? [];
    let current = '';
    for (const token of tokens.flatMap((part) => ctx.measureText(part).width > available ? Array.from(part) : [part])) {
      if (ctx.measureText(current + token).width <= available) {
        if (current || token.trim()) current += token;
        continue;
      }
      if (closingPunctuation.test(token) && Array.from(current).length > 1) {
        const characters = Array.from(current.trimEnd());
        let ending = token;
        while (characters.length > 1 && closingPunctuation.test(characters[characters.length - 1])) {
          ending = characters.pop() + ending;
        }
        ending = characters.pop() + ending;
        if (characters.length) paragraphLines.push(characters.join(''));
        current = ending;
        continue;
      }
      paragraphLines.push(current.trimEnd());
      current = token.trimStart();
    }

    current = current.trimEnd();
    const previous = paragraphLines[paragraphLines.length - 1];
    const tail = previous?.match(/\p{Script=Han}{3}$/u)?.[0];
    if (tail && Array.from(current).length < 4 && ctx.measureText(tail + current).width <= available) {
      paragraphLines[paragraphLines.length - 1] = previous.slice(0, -tail.length);
      current = tail + current;
    }
    lines.push(...paragraphLines, current);
  }
  return lines;
}

function limitLines(
  ctx: CanvasRenderingContext2D, lines: string[], count: number, face: string, available: number,
) {
  if (lines.length <= count) return lines;
  ctx.font = face;
  const visible = lines.slice(0, count);
  const last = Array.from(visible[count - 1] ?? '');
  while (last.length && ctx.measureText(last.join('') + '…').width > available) last.pop();
  visible[count - 1] = last.join('').replace(/[，。！？：；、]+$/u, '') + '…';
  return visible;
}

function drawLines(
  ctx: CanvasRenderingContext2D, lines: readonly string[], x: number, y: number,
  step: number, face: string, color = ink,
) {
  lines.forEach((line, index) => drawText(ctx, line, x, y + index * step, face, color));
}

function drawRule(ctx: CanvasRenderingContext2D, y: number, start = margin, end = right) {
  ctx.fillStyle = rule;
  ctx.fillRect(start, y, end - start, 2);
}

function drawPaper(ctx: CanvasRenderingContext2D, height: number, label: string) {
  const shade = ctx.createLinearGradient(0, 0, width, height);
  shade.addColorStop(0, '#fffaed');
  shade.addColorStop(0.62, paper);
  shade.addColorStop(1, '#efe2cc');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = rule;
  ctx.lineWidth = 2;
  ctx.strokeRect(34, 34, width - 68, height - 68);

  ctx.fillStyle = red;
  ctx.fillRect(margin, 78, 54, 54);
  ctx.strokeStyle = '#efd4b2';
  ctx.lineWidth = 1;
  ctx.strokeRect(margin + 4, 82, 46, 46);
  drawText(ctx, '古', margin + 27, 83, type.stamp, '#fff5dd', 'center');
  drawText(ctx, '古人同题', margin + 72, 81, type.brand);
  drawText(ctx, label, right, 94, type.label, muted, 'right');
  drawRule(ctx, 157);
}

function drawFooter(ctx: CanvasRenderingContext2D, y: number) {
  drawRule(ctx, y);
  drawText(ctx, '古代情境性格测试', margin, y + 26, type.label, muted);
  drawText(ctx, '结果仅作趣味参考', right, y + 26, type.label, muted, 'right');
}

async function loadPortrait(src: string) {
  if (!src) return null;
  const url = new URL(src, window.location.href);
  if (url.origin !== window.location.origin) return null;

  const image = new Image();
  image.crossOrigin = 'anonymous';
  image.src = url.href;
  try {
    await image.decode();
    return image;
  } catch {
    return null;
  }
}

function drawPortrait(ctx: CanvasRenderingContext2D, image: HTMLImageElement | null, x: number, y: number) {
  const portraitWidth = 428;
  const portraitHeight = 598;
  ctx.fillStyle = '#e7dac0';
  ctx.fillRect(x, y, portraitWidth, portraitHeight);
  if (image) {
    const scale = Math.max(portraitWidth / image.naturalWidth, portraitHeight / image.naturalHeight);
    const sourceWidth = portraitWidth / scale;
    const sourceHeight = portraitHeight / scale;
    const sourceX = (image.naturalWidth - sourceWidth) / 2;
    const sourceY = (image.naturalHeight - sourceHeight) * 0.42;
    ctx.drawImage(image, sourceX, sourceY, sourceWidth, sourceHeight, x, y, portraitWidth, portraitHeight);
  } else {
    const centerX = x + portraitWidth / 2;
    const centerY = y + portraitHeight / 2;
    ctx.strokeStyle = rule;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(centerX, centerY, 122, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeRect(centerX - 68, centerY - 88, 136, 176);
    drawText(ctx, '人', centerX, centerY - 56, font(86, 600, serif), red, 'center');
  }
  ctx.strokeStyle = '#bba384';
  ctx.lineWidth = 2;
  ctx.strokeRect(x, y, portraitWidth, portraitHeight);
}

function drawHero(
  ctx: CanvasRenderingContext2D, data: ReportImageData, image: HTMLImageElement | null,
  title: readonly string[], summary: readonly string[],
) {
  const textWidth = 440;
  const portraitX = right - 428;
  drawPortrait(ctx, image, portraitX, 222);
  drawText(ctx, `与你相近的人物 · ${data.dynasty}`, margin, 239, type.label, red);
  drawText(ctx, data.personName, margin - 8, 296, type.name, ink, 'left', textWidth);
  drawLines(ctx, title, margin, 440, 47, type.title);
  const tagY = 440 + title.length * 47 + 29;
  const tags = data.tags.join('  ·  ');
  drawText(ctx, tags, margin, tagY, type.label, red, 'left', textWidth);
  drawRule(ctx, tagY + 54, margin, margin + 76);
  drawLines(ctx, summary, margin, tagY + 85, 49, type.opening, muted);
}

function drawScoreRows(
  ctx: CanvasRenderingContext2D, scores: ReportImageData['scores'], y: number,
) {
  const gap = 56;
  const columnWidth = (contentWidth - gap) / 2;
  const barWidth = columnWidth - 125;
  const rows = Math.ceil(scores.length / 2);
  scores.forEach(({ label, value }, index) => {
    const column = Math.floor(index / rows);
    const row = index % rows;
    const x = margin + column * (columnWidth + gap);
    const rowY = y + row * 52;
    const amount = Math.max(0, Math.min(100, value));
    drawText(ctx, label, x, rowY, type.note, ink, 'left', 84);
    ctx.fillStyle = '#e7dac5';
    ctx.fillRect(x + 94, rowY + 15, barWidth, 7);
    ctx.fillStyle = red;
    ctx.fillRect(x + 94, rowY + 15, (barWidth * amount) / 100, 7);
  });
}

function prepareEvidence(ctx: CanvasRenderingContext2D, entry: ReportImageData['evidence'][number]) {
  const innerWidth = contentWidth - 64;
  const choice = wrapText(ctx, `「${entry.choice}」`, type.choice, innerWidth);
  const explanation = wrapText(ctx, entry.explanation, type.text, innerWidth);
  return { scenario: entry.scenario, choice, explanation, height: 104 + choice.length * 52 + explanation.length * 49 };
}

function drawEvidence(
  ctx: CanvasRenderingContext2D, evidence: ReturnType<typeof prepareEvidence>, y: number,
) {
  const innerX = margin + 32;
  ctx.fillStyle = '#f2e6d2';
  ctx.fillRect(margin, y, contentWidth, evidence.height);
  ctx.fillStyle = red;
  ctx.fillRect(margin, y, 4, evidence.height);
  drawText(ctx, evidence.scenario, innerX, y + 24, type.label, red, 'left', contentWidth - 64);
  drawLines(ctx, evidence.choice, innerX, y + 60, 52, type.choice);
  drawLines(ctx, evidence.explanation, innerX, y + 75 + evidence.choice.length * 52, 49, type.text, muted);
}

export async function createReportImage(data: ReportImageData, kind: ReportImageKind): Promise<Blob> {
  const serifText = [
    '古人同题我的一个选择我的选择倾向为什么是这位人物人物小传',
    data.personName, data.title, data.summary, data.storyTitle,
    ...data.evidence.map(({ choice }) => choice),
  ].join('');
  const [portrait] = await Promise.all([
    loadPortrait(data.portraitUrl),
    document.fonts.load(type.title, serifText).catch(() => []),
  ]);
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('当前浏览器无法生成图片');

  const heading = wrapText(ctx, data.title, type.title, 440);
  const title = kind === 'share' ? limitLines(ctx, heading, 2, type.title, 440) : heading;
  const opening = wrapText(ctx, data.summary, type.opening, 440);
  const summary = kind === 'share' ? limitLines(ctx, opening, 4, type.opening, 440) : opening;

  if (kind === 'share') {
    const evidence = data.evidence[0] && prepareEvidence(ctx, data.evidence[0]);
    canvas.width = width;
    canvas.height = shareHeight;
    drawPaper(ctx, shareHeight, '人物分享卡');
    drawHero(ctx, data, portrait, title, summary);
    drawRule(ctx, 887);
    drawText(ctx, '我的一个选择', margin, 932, type.heading);
    if (evidence) {
      const innerWidth = contentWidth - 64;
      evidence.choice = limitLines(ctx, evidence.choice, 2, type.choice, innerWidth);
      evidence.explanation = limitLines(ctx, evidence.explanation, 2, type.text, innerWidth);
      evidence.height = 92 + evidence.choice.length * 52 + evidence.explanation.length * 49;
      drawEvidence(ctx, evidence, 1008);
    }
    drawFooter(ctx, 1342);
  } else {
    const evidence = data.evidence.map((entry) => prepareEvidence(ctx, entry));
    const storyTitle = wrapText(ctx, data.storyTitle, type.title, contentWidth);
    const story = wrapText(ctx, data.story, type.text, contentWidth);
    const source = wrapText(ctx, `出处  ${data.sourceLabel}`, type.note, contentWidth);
    const scoreY = Math.max(890, 626 + title.length * 47 + summary.length * 49);
    const evidenceY = scoreY + 159 + Math.ceil(data.scores.length / 2) * 52;
    const storyY = evidenceY + 98 + evidence.reduce((total, item) => total + item.height + 22, 0);
    const storyBodyY = storyY + 136 + storyTitle.length * 53;
    const sourceY = storyBodyY + story.length * 54 + 21;
    const footerY = sourceY + source.length * 43 + 54;
    const height = footerY + 98;

    canvas.width = width;
    canvas.height = height;
    drawPaper(ctx, height, '完整人物报告');
    drawHero(ctx, data, portrait, title, summary);
    drawRule(ctx, scoreY);
    drawText(ctx, '我的选择倾向', margin, scoreY + 36, type.heading);
    drawText(ctx, '依据这次作答整理', right, scoreY + 49, type.label, muted, 'right');
    drawScoreRows(ctx, data.scores, scoreY + 112);

    drawRule(ctx, evidenceY);
    drawText(ctx, '为什么是这位人物', margin, evidenceY + 35, type.heading);
    let itemY = evidenceY + 108;
    for (const item of evidence) {
      drawEvidence(ctx, item, itemY);
      itemY += item.height + 22;
    }

    drawRule(ctx, storyY + 26);
    drawText(ctx, '人物小传', margin, storyY + 64, type.heading);
    drawLines(ctx, storyTitle, margin, storyY + 122, 53, type.title, red);
    drawLines(ctx, story, margin, storyBodyY, 54, type.text);
    drawLines(ctx, source, margin, sourceY, 43, type.note, muted);
    drawFooter(ctx, footerY);
  }

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((image) => {
      if (image) resolve(image);
      else reject(new Error('生成图片失败，请重试'));
    }, 'image/png');
  });
}
