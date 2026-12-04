import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dimensions, figures, getQuestions, questions, scoreQuiz } from '../src/quiz.ts';

const examples = {
  'xian-furen': 'babdabadbbadddacbabacdcb',
  'ban-zhao': 'dadbabdbddcdcbdadaacbaac',
  'li-qingzhao': 'cccbcbbbddabbaacabadcbca',
  'huang-daopo': 'aabccdcbddbcddcdbbdadaac',
  'li-bai': 'daccdabaccdbbcbbcaddadbd',
  'xie-daoyun': 'accadbcdbabadcbcabaddcbd',
  'su-shi': 'adcacccacaabaabdacabadda',
  'cai-lun': 'ababbbaccdcdddbddcdbdada',
  'du-fu': 'dddbcddcbdbcbbbcabdabacd',
  'shen-kuo': 'adcabcacdaccbcabcdbcbdaa',
  'wu-zetian': 'dcbdabacaabbacdccbdbabdb',
  'shangguan-waner': 'acdcabcdaadaccacdcadcbbd',
  'cai-wenji': 'cddadcdadddbcbcaaddcbbbd',
  'tao-yuanming': 'cbbbaadbbdababdcadacbadd',
  'sima-guang': 'dbbbacdcaabdbcabdaccbbcb',
  'xu-xiake': 'addaccbccdabadaccdbbabdd',
};

function answersFor(bank, choices) {
  assert.equal(choices.length, bank.length);
  return Object.fromEntries(bank.map((question, index) => [question.id, choices[index]]));
}

test('the current edition has unique questions and balanced primary dimensions', () => {
  assert.equal(questions.length, 24);
  assert.equal(new Set(questions.map(question => question.id)).size, 24);
  const choices = questions.flatMap(question => {
    assert.equal(question.choices.length, 4);
    assert.equal(new Set(question.choices.map(choice => choice.id)).size, 4);
    for (const choice of question.choices) assert.notEqual(choice.primary, choice.secondary);
    return question.choices;
  });
  for (const dimension of dimensions) {
    assert.equal(choices.filter(choice => choice.primary === dimension).length, 12, dimension);
  }
});

test('each figure is reachable and all explanations refer to actual selections', () => {
  assert.equal(figures.length, 16);
  assert.equal(new Set(figures.map(figure => figure.id)).size, 16);
  assert.equal(figures.filter(figure => figure.gender === 'female').length, 8);
  for (const figure of figures) {
    const answers = answersFor(questions, examples[figure.id]);
    const result = scoreQuiz(answers);
    assert.equal(result.figure.id, figure.id);
    assert.equal(scoreQuiz(answers, figure.gender).figure.id, figure.id);
    assert.deepEqual(scoreQuiz(answers, figure.gender).scores, result.scores);
    assert.equal(result.explanations.length, 3);
    for (const explanation of result.explanations) {
      const question = questions.find(item => item.scenario === explanation.scenario);
      const choice = question.choices.find(item => item.id === answers[question.id]);
      assert.equal(explanation.choice, choice.text);
      assert.equal(explanation.explanation, choice.evidence);
    }
  }
});

test('legacy sample reports use the original question bank and candidate pool', () => {
  const bank = getQuestions(1);
  const result = scoreQuiz(answersFor(bank, 'bccbddbc'), 'female', 1);
  assert.equal(bank.length, 8);
  assert.equal(result.figure.id, 'li-qingzhao');
  assert.deepEqual(Object.values(result.scores), [18, 67, 0, 17, 42, 8, 27, 25]);
});
