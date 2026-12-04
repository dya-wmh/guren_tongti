import { expandedFigures } from './figures-expanded.ts';
import { expandedQuestions } from './questions-expanded.ts';

export const dimensions = ['谋划', '体察', '开拓', '求证', '表达', '协作', '自主', '坚守'] as const;

export type Dimension = (typeof dimensions)[number];
export type Scope = 'all' | 'female' | 'male';
export type Answers = Record<string, string>;
export type Scores = Record<Dimension, number>;
export type QuizVersion = 1 | 2;
export const currentQuizVersion: QuizVersion = 2;

export interface Choice {
  id: string;
  text: string;
  primary: Dimension;
  secondary: Dimension;
  evidence: string;
}

export interface Question {
  id: string;
  chapter: string;
  scenario: string;
  prompt: string;
  choices: readonly Choice[];
}

export interface Figure {
  id: string;
  name: string;
  dynasty: string;
  gender: Exclude<Scope, 'all'>;
  title: string;
  tagline: string;
  portrait: string;
  profile: Scores;
  storyTitle: string;
  story: string;
  source: { label: string; url: string };
  traits: readonly Dimension[];
}

export interface Explanation {
  scenario: string;
  choice: string;
  explanation: string;
}

export interface QuizResult {
  figure: Figure;
  runnerUp: Figure;
  scores: Scores;
  explanations: Explanation[];
}

const sampleQuestions: readonly Question[] = [
  {
    id: 'book-fair', chapter: '初入城中', scenario: '雨中的书市',
    prompt: '你和朋友张罗了一场书市。开场前忽然下雨，院子腾不出来，只有檐下一小块地方可用。你会怎么做？',
    choices: [
      { id: 'a', text: '把檐下改成说书角，边听故事边换书。', primary: '开拓', secondary: '表达', evidence: '场地缩小后，你用说书和换书重新安排了这场相聚。' },
      { id: 'b', text: '先问带书来的朋友最担心什么，再一起调整。', primary: '体察', secondary: '协作', evidence: '你先了解同行者的顾虑，再和他们商量下一步。' },
      { id: 'c', text: '看看雨势和积水的位置，划出还能用的区域。', primary: '求证', secondary: '谋划', evidence: '你先查看眼前的条件，再决定可以使用多少空间。' },
      { id: 'd', text: '留下照看大家留下的书，把换书改到约定的后日。', primary: '坚守', secondary: '自主', evidence: '你先守住保管书籍的承诺，也给活动留了明确的后续。' },
    ],
  },
  {
    id: 'ferry', chapter: '初入城中', scenario: '错过渡船',
    prompt: '过河访友时，你到渡口才知今日停船。等船的人里有赶路的客人，也有带着货筐的摊主。你准备做什么？',
    choices: [
      { id: 'a', text: '问谁愿意结伴走陆路，把大家的去处理一理。', primary: '协作', secondary: '谋划', evidence: '你把各人的行程放在一起看，试着找一个可同行的方案。' },
      { id: 'b', text: '沿河往上游走走，顺道找一条可走的路。', primary: '自主', secondary: '开拓', evidence: '你把决定握在自己手里，从熟悉的渡口走向一条新路。' },
      { id: 'c', text: '和歇脚的人聊聊沿途见闻，把有趣的事记下来。', primary: '表达', secondary: '体察', evidence: '你从他人的见闻里取材，把候船的片刻写成可以讲给别人听的故事。' },
      { id: 'd', text: '去问船家停航的缘故和复航时辰，给朋友捎信。', primary: '求证', secondary: '坚守', evidence: '你先找知情人确认消息，再为原来的约定作出交代。' },
    ],
  },
  {
    id: 'paper', chapter: '案头见闻', scenario: '纸坊的新样',
    prompt: '纸坊新做的一批纸，写字容易洇开。书院三日后就要来取货，坊里的人对缘由各有说法。你愿意先做哪件事？',
    choices: [
      { id: 'a', text: '拿几张纸试同一笔墨，逐次只换一个条件。', primary: '求证', secondary: '开拓', evidence: '你用可以比较的小试验，缩小问题可能出在哪里。' },
      { id: 'b', text: '按旧法补做一批保住交付，再排时间查新纸。', primary: '坚守', secondary: '谋划', evidence: '你优先兑现已约定的交付，再给查找问题留出时间。' },
      { id: 'c', text: '去问书院怎么用纸，把师生的需要讲给纸坊听。', primary: '体察', secondary: '表达', evidence: '你先了解收纸人的实际用途，再把他们的需要转述给制作者。' },
      { id: 'd', text: '挑几张带着去找相熟的画师，看看能否另作他用。', primary: '自主', secondary: '协作', evidence: '你自己带着样品找另一位使用者，寻找可以共同试用的方向。' },
    ],
  },
  {
    id: 'lantern', chapter: '案头见闻', scenario: '灯下旧物',
    prompt: '春社夜里，书院邀你从库房选一件旧物，在灯下讲给众人听。你会怎么准备？',
    choices: [
      { id: 'a', text: '选一件寻常器物，从它的口吻写一段小故事。', primary: '表达', secondary: '开拓', evidence: '你替一件旧物换了叙述者，让熟悉的东西有了新的讲法。' },
      { id: 'b', text: '找曾用过这件物品的人，把他们记得的细节留下。', primary: '体察', secondary: '坚守', evidence: '你从使用者的记忆入手，愿意留下容易被忽略的细节。' },
      { id: 'c', text: '请几位同窗各讲一段，一起排成轮流登场的故事。', primary: '协作', secondary: '表达', evidence: '你给每个人一段可讲的内容，再把各自的讲述接成一个故事。' },
      { id: 'd', text: '先按来历、用途、损痕列纲，再查相应的账册。', primary: '谋划', secondary: '求证', evidence: '你先搭出讲述的框架，再找记录为每一段内容作参照。' },
    ],
  },
  {
    id: 'waterway', chapter: '行路逢人', scenario: '老渠的分水',
    prompt: '村里的旧渠常在旱时断水，上下游对何时放水有不同想法。村民请你来帮忙，你会先从哪里着手？',
    choices: [
      { id: 'a', text: '拟一份轮流用水的时辰表，约好每旬回来看一次。', primary: '谋划', secondary: '坚守', evidence: '你把协商落成可遵循的安排，也留下了定期调整的机会。' },
      { id: 'b', text: '提议先用一小段渠试新法，再看水位和用水变化。', primary: '开拓', secondary: '求证', evidence: '你愿意试新办法，也限定了试验范围并准备观察结果。' },
      { id: 'c', text: '请上下游的人围坐，轮流说最不能耽误的用水时段。', primary: '协作', secondary: '体察', evidence: '你让受影响的各方都把难处说出来，再寻找可以协调的地方。' },
      { id: 'd', text: '自己画一张分水示意图，贴到井边供大家对照。', primary: '表达', secondary: '自主', evidence: '你主动把难用几句话说明的问题画出来，让大家能对着同一张图讨论。' },
    ],
  },
  {
    id: 'travel-notes', chapter: '行路逢人', scenario: '山路旧志',
    prompt: '你走过一处山村，发现旧志记的村名和石桥与当地所见不一致。同伴觉得天晚了，应该先回客栈。你怎么处理？',
    choices: [
      { id: 'a', text: '自己留下写一页见闻，把亲眼所见和旧志并列。', primary: '自主', secondary: '表达', evidence: '你自行选择了记录方式，并让两种记载在同一页上供读者比较。' },
      { id: 'b', text: '与同伴约好来日分工，一人问地名，一人查桥。', primary: '谋划', secondary: '协作', evidence: '你把眼下来不及完成的事拆成两项，给往后的行动排好顺序。' },
      { id: 'c', text: '先描下桥铭，等回客栈再逐字核对旧志。', primary: '求证', secondary: '自主', evidence: '你先留下可以复核的现场痕迹，再独立对勘两份材料。' },
      { id: 'd', text: '答应村人查清两处差异，再把核对后的记录送给他们。', primary: '坚守', secondary: '体察', evidence: '你把核对做成一项有回音的承诺，也想到村里的人需要拿到副本。' },
    ],
  },
  {
    id: 'manuscript', chapter: '灯火将阑', scenario: '书箱里的夹页',
    prompt: '一箱准备捐给书院的旧书里，夹着几张没有署名的家信。捐书人想整理成册，但对如何处置夹页拿不定主意。你会怎么做？',
    choices: [
      { id: 'a', text: '带捐书人单独读信，问问哪一部分适合留下。', primary: '体察', secondary: '自主', evidence: '你在公开之前留出私下商量的空间，让捐书人决定信件去留。' },
      { id: 'b', text: '自己对照信里的地名和用纸，为夹页写一份辨识记录。', primary: '自主', secondary: '求证', evidence: '你主动承担一项可独立完成的考辨，并把判断依据留在记录里。' },
      { id: 'c', text: '和书院商量设一个私存的册档，让信件家属决定是否公开。', primary: '开拓', secondary: '协作', evidence: '你和书院一起为私人材料找到了有别于公开捐赠的保存办法。' },
      { id: 'd', text: '按夹页原来的位置逐页登记，笔记里标明来处。', primary: '坚守', secondary: '表达', evidence: '你保留信件原有的线索，也把将来的人怎样找到它写清楚。' },
    ],
  },
  {
    id: 'farewell', chapter: '灯火将阑', scenario: '散场前的一刻',
    prompt: '节会快散了，众人想留下一样物件，好在来年重聚时想起今晚。只够用一刻钟，你想留下什么？',
    choices: [
      { id: 'a', text: '写一段短记，把刚才听见的笑声和小事写进去。', primary: '表达', secondary: '体察', evidence: '你把群体记忆落在可以重读的字句上，让普通的小事也被看见。' },
      { id: 'b', text: '找一张空纸做成折页，让各人留下一道不重样的折痕。', primary: '开拓', secondary: '自主', evidence: '你即兴做了一件带着每个人印记的小物，也自己确定了它的形式。' },
      { id: 'c', text: '画出活动路线和时辰表，在不确定的地方做标记。', primary: '谋划', secondary: '求证', evidence: '你把一晚上的经过按时间与地点串起来，也标明了还需要核实的部分。' },
      { id: 'd', text: '请大家各署一个名，一起把明年约定的日子写下。', primary: '协作', secondary: '坚守', evidence: '你邀请到场的人一起作记号，也用日期把相聚延续到来年。' },
    ],
  },
];

const sampleFigures: readonly Figure[] = [
  {
    id: 'su-shi', name: '苏轼', dynasty: '北宋', gender: 'male',
    title: '在寻常处另见天地', tagline: '平常的一幕，也值得换个角度细看。',
    portrait: '/portraits/su-shi.webp',
    profile: { 谋划: 10, 体察: 28, 开拓: 68, 求证: 8, 表达: 62, 协作: 16, 自主: 48, 坚守: 12 },
    traits: ['开拓', '表达', '自主'],
    storyTitle: '承天寺里的一夜月色',
    story: '苏轼在黄州写下《记承天寺夜游》。原本已打算就寝的他见月光入户，便去承天寺寻张怀民。两人走过庭院时，竹柏的影子在月光下像水中交错的藻荇。这篇短文记下了一场临时起意的散步，也写出熟悉景物怎样在新的目光下变得可观。',
    source: { label: '苏轼《记承天寺夜游》', url: 'https://zh.wikisource.org/zh-hans/記承天寺夜遊' },
  },
  {
    id: 'li-qingzhao', name: '李清照', dynasty: '宋', gender: 'female',
    title: '于细微处记下生活', tagline: '一页书、一盏茶，都可以藏着一段记忆。',
    portrait: '/portraits/li-qingzhao.webp',
    profile: { 谋划: 14, 体察: 72, 开拓: 8, 求证: 26, 表达: 68, 协作: 20, 自主: 27, 坚守: 27 },
    traits: ['体察', '表达', '坚守'],
    storyTitle: '归来堂里的猜书游戏',
    story: '李清照在《金石录后序》中回忆，她与赵明诚饭后在归来堂煮茶，指着堆叠的史书，猜一件事出自哪一卷、哪一页、哪一行，猜中便先喝茶。她把这个寻常游戏写进了藏书聚散的长篇回忆，借一盏茶留下了两人读书时的日常。',
    source: { label: '李清照《金石录后序》', url: 'https://zh.wikisource.org/zh-hant/金石錄後序_(李清照)' },
  },
  {
    id: 'shen-kuo', name: '沈括', dynasty: '北宋', gender: 'male',
    title: '对习以为常追问一步', tagline: '多试一次，常能看到前一回错过的细节。',
    portrait: '/portraits/shen-kuo.webp',
    profile: { 谋划: 42, 体察: 8, 开拓: 43, 求证: 86, 表达: 12, 协作: 12, 自主: 31, 坚守: 19 },
    traits: ['求证', '开拓', '谋划'],
    storyTitle: '一根磁针为何微微偏东',
    story: '沈括在《梦溪笔谈》中记录，磁石磨过的针通常指南，方向往往略偏东。他比较了将针浮在水面、搁在指甲或碗沿、用丝线悬挂等办法，还提到自己家中既有指南的针，也有指北的针。他把不同方法的差异和一时难以解释的现象都写了下来。',
    source: { label: '沈括《梦溪笔谈》卷二十四', url: 'https://zh.wikisource.org/zh-hans/夢溪筆談/卷24' },
  },
  {
    id: 'ban-zhao', name: '班昭', dynasty: '东汉', gender: 'female',
    title: '把尚未完成的事接下去', tagline: '把手里的那一页整理好，也给后来的人留一条路。',
    portrait: '/portraits/ban-zhao.webp',
    profile: { 谋划: 54, 体察: 25, 开拓: 12, 求证: 29, 表达: 10, 协作: 61, 自主: 12, 坚守: 72 },
    traits: ['坚守', '协作', '谋划'],
    storyTitle: '东观藏书阁里的续稿',
    story: '《后汉书》记载，班固去世时，《汉书》的八表和《天文志》还没有完成，汉和帝令班昭到东观藏书阁接续编纂。《汉书》初问世时，马融曾跟随班昭研读这部书，后来马续又接续她的工作。这段记载留下了几个人编写和传授同一部史书的过程。',
    source: { label: '《后汉书》卷八十四·班昭', url: 'https://zh.wikisource.org/zh-hans/後漢書/卷84#班昭' },
  },
];

function dimensionPoints(choice: Choice, dimension: Dimension): number {
  if (dimension === choice.primary) return 2;
  if (dimension === choice.secondary) return 1;
  return 0;
}

export const questions = [...sampleQuestions, ...expandedQuestions] as readonly Question[];
export const figures = [...sampleFigures, ...expandedFigures] as readonly Figure[];

function buildEdition(bank: readonly Question[], candidates: readonly Figure[]) {
  const maxima = dimensions.map(dimension => bank.reduce((total, { choices }) =>
    total + Math.max(...choices.map(choice => dimensionPoints(choice, dimension))), 0));
  return { bank, candidates, maxima };
}

const editions = {
  1: buildEdition(sampleQuestions, sampleFigures),
  2: buildEdition(questions, figures),
};

export function getQuestions(version: QuizVersion = currentQuizVersion): readonly Question[] {
  return editions[version].bank;
}

export function scoreQuiz(
  answers: Answers,
  scope: Scope = 'all',
  version: QuizVersion = currentQuizVersion,
): QuizResult {
  const edition = editions[version];
  const selected = edition.bank.flatMap((question) => {
    const choice = question.choices.find(({ id }) => id === answers[question.id]);
    return choice ? [{ question, choice }] : [];
  });

  const scores = Object.fromEntries(dimensions.map((dimension, index) => {
    const points = selected.reduce((total, { choice }) => total + dimensionPoints(choice, dimension), 0);
    return [dimension, Math.round((points / edition.maxima[index]) * 100)];
  })) as Scores;

  const candidates = edition.candidates.filter(({ gender }) => scope === 'all' || scope === gender);
  const ranked = candidates.map((figure) => ({
    figure,
    distance: dimensions.reduce((distance, dimension) => distance + (scores[dimension] - figure.profile[dimension]) ** 2, 0),
  })).sort((left, right) => left.distance - right.distance);

  const figure = ranked[0]!.figure;
  const runnerUp = ranked[1]!.figure;

  const explanations = selected.map(({ question, choice }) => ({
    scenario: question.scenario,
    choice: choice.text,
    explanation: choice.evidence,
    relevance: 2 * figure.profile[choice.primary] + figure.profile[choice.secondary],
  })).sort((left, right) => right.relevance - left.relevance)
    .slice(0, 3)
    .map(({ scenario, choice, explanation }) => ({ scenario, choice, explanation }));

  return { figure, runnerUp, scores, explanations };
}
