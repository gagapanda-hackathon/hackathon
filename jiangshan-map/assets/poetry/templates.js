(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'));
  else root.AtlasPoetryTemplates = factory(root.AtlasPoetryCore);
})(globalThis, function (Core) {
  'use strict';

  const dufuSource = 'https://zh.wikisource.org/zh-hant/聞官軍收河南河北';
  const sushiSource = 'https://zh.wikisource.org/wiki/念奴嬌_(蘇軾)';
  const point = (line, quote, text) => ({ line, quote, text });
  const reading = (line, quote, meaning, note) => ({ line, quote, meaning, note });
  const landmark = (line, quote, name, place, year, kind, detail) => ({
    line, quote, name, place, year, kind, detail, status: 'record'
  });

  const dufu = Core.lesson({
    title: '闻官军收河南河北', author: '杜甫', era: '唐', year: 763, source: dufuSource,
    text: '剑外忽传收蓟北，初闻涕泪满衣裳。\n却看妻子愁何在，漫卷诗书喜欲狂。\n白日放歌须纵酒，青春作伴好还乡。\n即从巴峡穿巫峡，便下襄阳向洛阳。'
  }, {
    summary: '捷报打破久积的忧愁。诗先写落泪，再写家人、诗书和放歌，最后把急于还乡的喜悦化为一连串地名。',
    reading: [
      reading(1, '忽传', '在剑外忽然传来收复蓟北的消息，刚听到时泪水沾满衣裳。', '「忽」写消息来得突然。'),
      reading(2, '喜欲狂', '回头看妻子和儿女，愁云已散，自己胡乱卷起诗书，高兴得几乎发狂。', '「妻子」在这里指妻子和儿女。'),
      reading(3, '好还乡', '趁这晴朗的日子放歌畅饮，正好伴着明丽春光回乡。', '「青春」在这里指春光。'),
      reading(4, '便下襄阳向洛阳', '仿佛立刻从巴峡穿过巫峡，再顺势去往襄阳，奔向洛阳。', '「即」「便」加快节奏，地名把还乡愿望写得可见。')
    ],
    imagery: [point(3, '青春', '明丽春光映衬闻捷报后的喜悦。'), point(4, '即从巴峡穿巫峡', '连续动作和地名让设想中的归途在读者眼前迅速展开。')],
    background: [point(1, '收蓟北', '诗通常系于 763 年，所闻捷报与安史之乱平定有关。')],
    landmarks: [
      landmark(4, '巴峡', '巴峡', '巴峡', 763, '想象路线', '第一站，诗句用「从」交代出发方向。'),
      landmark(4, '巫峡', '巫峡', '巫峡', 763, '想象路线', '第二站，诗句用「穿」写过峡。'),
      landmark(4, '襄阳', '襄阳', '襄阳', 763, '想象路线', '第三站，承接「便下」。'),
      landmark(4, '洛阳', '洛阳', '洛阳', 763, '想象路线', '末站，诗人用「向」写奔向的目标。')
    ],
    route: true,
    questions: [
      { ...point(4, '即从巴峡穿巫峡，便下襄阳向洛阳', ''), kind: 'order', prompt: '按诗句中的先后顺序排列四个地点。',
        choices: ['襄阳', '洛阳', '巫峡', '巴峡'], answer: [3, 2, 0, 1], hint: '依次读「从」「穿」「下」「向」前后的地名。',
        explanation: '巴峡 → 巫峡 → 襄阳 → 洛阳。四个动词把诗句读成了一条路线。' },
      { ...point(3, '好还乡', ''), kind: 'choice', prompt: '尾联的四站关系应怎样标在地图上？',
        choices: ['已经完成的实地行程', '听到捷报后设想的归程', '军队平叛的行军路线'], answer: 1,
        hint: '把「好还乡」和「即」「便」连起来读。', explanation: '「好还乡」承接捷报后的喜悦，「即」「便」把急切的归心写成设想的归程。' }
    ],
    sources: [{ label: '杜甫《闻官军收河南河北》原文', url: dufuSource }]
  }, 'template');

  const sushi = Core.lesson({
    title: '念奴娇·赤壁怀古', author: '苏轼', era: '北宋', year: 1082, source: sushiSource,
    text: '大江东去，浪淘尽，千古风流人物。\n故垒西边，人道是，三国周郎赤壁。\n乱石穿空，惊涛拍岸，卷起千堆雪。\n江山如画，一时多少豪杰。\n遥想公瑾当年，小乔初嫁了，雄姿英发。\n羽扇纶巾，谈笑间，樯橹灰飞烟灭。\n故国神游，多情应笑我，早生华发。\n人生如梦，一尊还酹江月。'
  }, {
    summary: '从黄州江景写到周瑜和三国往事，再由英雄功业转到自身感慨。「人道是」把眼前故垒与相传的古战场联系起来。',
    reading: [
      reading(1, '浪淘尽', '江水滔滔向东，仿佛将千古杰出人物都卷入历史。', '江流连起眼前景象与久远时间。'),
      reading(2, '人道是', '旧营垒西边，人们说那就是三国周郎的赤壁。', '「人道是」交代这是一种相传的说法。'),
      reading(3, '千堆雪', '陡峭乱石直插云天，惊涛拍岸，飞沫好像成堆的雪。', '用夸张和比喻写江涛。'),
      reading(4, '江山如画', '眼前江山壮美如画，当时有多少豪杰。', '由景转向历史人物。'),
      reading(5, '遥想公瑾当年', '想当年周瑜年轻俊朗，小乔刚嫁给他。', '「遥想」点出由眼前转到想象。'),
      reading(6, '樯橹灰飞烟灭', '从容谈笑之间，敌方战船就覆灭了。', '「樯橹」在这个版本中代指战船。'),
      reading(7, '早生华发', '神游旧地，回想人物，不免自笑多感而早生白发。', '由周瑜转向自身。'),
      reading(8, '还酹江月', '感叹人生如梦，姑且把这一杯酒酹向江上明月。', '「酹」指将酒洒地或洒水以致祭。')
    ],
    imagery: [point(1, '大江东去', '滚滚江流让时间流逝获得了可见的形象。'), point(3, '千堆雪', '以雪比浪花，使江景更壮阔。'), point(8, '江月', '景物从江涛回到江月，收束怀古和人生感慨。')],
    background: [point(2, '三国周郎赤壁', '词通常系于 1082 年黄州时期。《三国志·周瑜传》记孙曹两军遇于赤壁，地图点位为教学参考。')],
    landmarks: [
      landmark(2, '故垒西边', '黄州赤鼻矶', '赤鼻矶', 1082, '地点对照', '苏轼黄州临江怀古的文学情境。'),
      landmark(2, '三国周郎赤壁', '赤壁之战参考点', '赤壁', 208, '用典', '用于对照 208 年赤壁之战，点位采用地图资料。')
    ],
    questions: [
      { line: 2, quote: '人道是', kind: 'choice', prompt: '哪三个字交代了古战场身份的说法来源？',
        choices: ['大江东', '人道是', '遥想公'], answer: 1, hint: '留意词人如何引出「周郎赤壁」。',
        explanation: '「人道是」是“人们这样说”。它引出怀古联想，和直接断定地理位置有区别。' }
    ],
    sources: [{ label: '苏轼《念奴娇·赤壁怀古》原文与异本', url: sushiSource },
      { label: '《三国志》卷五十四·周瑜传', url: 'https://zh.wikisource.org/wiki/三國志/卷54' }]
  }, 'template');

  return { dufu, sushi };
});
