import { shuffleArray } from './practice-bank.service.js';

// Each template corresponds to existing course_practice_questions IDs in the two INF0983 banks.
// Return the correct option first. Shuffle only after all templates have run.
const fmt = n => String(Number(n.toFixed(2)));
const list = values => `[${values.join(', ')}]`;
const pandas = code => 'Đoạn mã sau in ra gì?\nimport pandas as pd\n' + code;

const templates = {
  quartiles({ int }) { // 1032, 1033, 2720
    let x = int(1, 10);
    const a = Array.from({ length: 11 }, () => x += int(1, 4));
    const triple = (i, j, k) => [a[i], a[j], a[k]].join(', ');
    return [`Cho dãy ${list(a)}. Bỏ trung vị chung khi chia dãy thành hai nửa. Q1, Q2, Q3 lần lượt bằng bao nhiêu?`,
      triple(2,5,8), triple(3,5,7), triple(2,6,8), triple(1,5,9)];
  },
  tukey({ int }) { // 1034, 1035, 2145
    const q = int(12, 30), d = 2 * int(2, 6), low = q - 1.5*d, high = q + 2.5*d;
    const x = high + int(-2, 3);
    const answer = (l, h) => `[${l}, ${h}], ${x > h ? 'có' : 'không'}`;
    return [`Q1 = ${q}, Q3 = ${q+d}. Theo Tukey (1.5 × IQR), khoảng không ngoại lai là gì và x = ${x} có phải ngoại lai không?`,
      answer(low,high), answer(q-d,q+2*d), answer(q,q+d), answer(q-3*d,q+4*d)];
  },
  zScore({ int, pick }) { // 1042, 2723
    const mu = int(40, 70), sigma = int(2, 7), z = pick([-3,-2.5,-2,2,2.5,3]);
    const answer = (v, outlier) => `z = ${v}, ${outlier ? 'ngoại lai' : 'không ngoại lai'}`;
    const out = Math.abs(z) > 2.5;
    return [`Với μ = ${mu}, σ = ${sigma}, hãy tính z-score và phân loại x = ${mu+z*sigma} theo ngưỡng |z| > 2.5.`,
      answer(z,out), answer(-z,out), answer(z,!out), answer(-z,!out)];
  },
  interpolation({ int }) { // 1021, 2736
    const t = int(6, 16), a = int(20, 29), b = a + int(3, 8);
    return [`Nhiệt độ lúc ${t}h là ${a}°C và lúc ${t+2}h là ${b}°C. Nội suy tuyến tính cho ${t+1}h được bao nhiêu °C?`,
      (a+b)/2, a, b, (a+b)/2+1];
  },
  scalingFormula({ pick }) { // 119, 1038, 2718
    return pick([
      ['Công thức Min-Max đồng biến đưa x từ [a, b] về [0, 1] với a < b là gì?', '(x − a)/(b − a)', '(x − b)/(b − a)', '(b − x)/(b − a)', 'x/(b − a)'],
      ['Công thức tính z-score với σ > 0 là gì?', '(x − μ)/σ', '(μ − x)/σ', '(x − μ)/σ²', 'x/σ'],
      ['Công thức tính IQR là gì?', 'Q3 − Q1', 'Q3 + Q1', 'Q2 − Q1', '(Q3 − Q1)/2']
    ]);
  },
  modelFormula({ pick }) { // 193, 197, 1079, 2786
    return pick([
      ['Với N là tổng số mẫu, Accuracy được tính thế nào?', '(TP + TN)/N', '(TP + FP)/N', '(FP + FN)/N', 'TP/(TP + FP)'],
      ['Với Precision P và Recall R dương, F1 bằng biểu thức nào?', '2PR/(P + R)', '(P + R)/2', 'PR/(P + R)', '2PR'],
      ['Công thức của hàm Sigmoid chuẩn là gì?', '1/(1 + exp(−z))', '1/(1 + exp(z))', 'max(0, z)', 'exp(−z)'],
      ['Trong ID3, với N mẫu trong đó có N_c mẫu lớp c, công thức MLE cho xác suất lớp c là gì?', 'N_c/N', 'N/N_c', '1 − N_c/N', 'N_c/(N + 1)']
    ]);
  },
  entropy({ int }) { // 2752
    const n = int(1, 9), p = n/10, q = (10-n)/10;
    const a = Math.log2(p), b = Math.log2(q), h = -p*a-q*b;
    return [`Nút có ${n} mẫu A và ${10-n} mẫu B. Entropy theo bit gần bằng bao nhiêu? Cho log₂(${p}) ≈ ${a.toFixed(4)}, log₂(${q}) ≈ ${b.toFixed(4)}.`,
      fmt(h), fmt(h/2), fmt(h+0.15), fmt(h-0.12)];
  },
  gain({ int }) { // 2777, 2778
    const n = int(2, 4), a = int(2, 4)/10, b = int(6, 8)/10, h = int(9, 10)/10;
    const pair = e => `${fmt(e)} và ${fmt(h-e)}`;
    return [`ID3 có E(S) ≈ ${h}. Chia theo X được hai nhóm chiếm ${n*10}% và ${100-n*10}% số mẫu, entropy lần lượt là ${a} và ${b}. Dùng các số đã cho, entropy có trọng số và IG lần lượt bằng bao nhiêu?`,
      pair((n*a+(10-n)*b)/10), pair((n*b+(10-n)*a)/10), pair((a+b)/2), pair(a)];
  },
  id3({ shuffle, int }) { // 1086, 2165
    const names = shuffle(['A','B','C','D']);
    const values = names.map((name,i) => `${name} = ${(int(10,24)+i*20)/100}`);
    return [`E(S) = 0.95. Entropy sau khi chia theo từng thuộc tính là ${shuffle(values).join(', ')}. ID3 chọn thuộc tính nào?`, ...names];
  },
  bayes({ int }) { // 2155, 2755
    const p = int(1, 4)/10, likelihood = int(5, 9)/10;
    const posterior = p*likelihood/0.5;
    return [`P(A) = ${p}, P(B) = 0.5, P(B|A) = ${likelihood}. Tính P(A|B).`,
      fmt(posterior), fmt(posterior/2), fmt(posterior+0.1), fmt(posterior+0.05)];
  },
  activation({ int }) { // 1081, 2769
    const x = int(1, 5), y = x+int(2, 6), z = x-y+1;
    return [`Nơ-ron có x = (${x}, ${y}), w = (1, −1), b = 1. Với z = w·x + b, đầu ra ReLU và Leaky ReLU (α = 0.1) lần lượt là gì?`,
      `0 và ${fmt(z/10)}`, `${z} và 0`, `0 và ${fmt(-z/10)}`, '0 và 0'];
  },
  reinforcement({ int }) { // 1097, 1098
    const q = int(1, 5), r = int(1, 4), next = int(1, 4), best = next+int(1, 4);
    const update = v => fmt(q+0.5*(r+0.5*v-q));
    const s = update(next), l = update(best);
    return [`Q(s,a) = ${q}, r = ${r}, α = γ = 0.5. Ở trạng thái tiếp theo chưa kết thúc, Q của hành động được chọn là ${next}, Q lớn nhất là ${best}. Sau một bước, SARSA và Q-Learning lần lượt cho Q mới bằng bao nhiêu?`,
      `${s} và ${l}`, `${l} và ${s}`, `${l} và ${l}`, `${s} và ${s}`];
  },
  pearson({ int, pick }) { // 2170, 2817
    const a = int(2, 7), b = 4*int(1, 3), r = pick([-0.75,-0.5,-0.25,0.25,0.5,0.75]);
    return [`Cov(X,Y) = ${r*a*b}, σX = ${a}, σY = ${b}. Hệ số tương quan Pearson r bằng bao nhiêu?`, r, -r, r/2, -r/2];
  },
  histogram({ int, shuffle }) { // 1118, 1147
    const counts = shuffle([int(1,5), int(6,10), int(11,15), int(16,20)]);
    const bins = ['[0, 2)', '[2, 4)', '[4, 6)', '[6, 8]'];
    const peak = bins.splice(counts.indexOf(Math.max(...counts)), 1)[0];
    return [`Histogram có các mốc 0, 2, 4, 6, 8 và tần số lần lượt ${list(counts)}. Đỉnh phân phối nằm ở khoảng nào?`, peak, ...bins];
  },
  pie({ int }) { // 1137, 2830, 2838
    const n = int(11, 19);
    const pair = p => `${p.toFixed(1)}% và ${fmt(p*3.6)}°`;
    return [`Với matplotlib.pyplot là plt, phần Đạt hiển thị tỷ lệ nào và có góc ở tâm bao nhiêu?\nplt.pie([${n*4}, ${(20-n)*4}], labels=['Đạt', 'Trượt'], autopct='%1.1f%%')`,
      pair(n*5), pair(100-n*5), pair(n*4), pair(100-n*4)];
  },
  duplicates({ int, shuffle }) { // 2142
    const age = int(18, 25), n = int(0, 3);
    const data = [['An',age], ['An',age+1], ['Bình',age]];
    for (let i = 0; i < 3; i++) data.push(i < n ? ['An',age] : ['Chi',age+i]);
    const mixed = shuffle(data);
    const names = list(mixed.map(([name]) => `'${name}'`));
    const ages = list(mixed.map(([,value]) => value));
    return [pandas(`df = pd.DataFrame({'ten': ${names}, 'tuoi': ${ages}})\nprint(df.duplicated().sum())`),
      n, ...[0,1,2,3].filter(x => x !== n)];
  },
  fill({ int, shuffle }) { // 2730
    const m = int(10, 40), d = int(1, 4);
    const values = shuffle([m-d, m-2*d, m+3*d, null, null]);
    const filled = v => list(values.map(x => (x ?? v).toFixed(1)));
    return [pandas(`s = pd.Series(${list(values.map(x => x ?? 'None'))})\nprint(s.fillna(s.mean()).tolist())`),
      filled(m), filled(0), filled(m-d), filled(m+3*d)];
  },
  missing({ int, shuffle }) { // 2731
    const [a,b] = shuffle([0,1,2,3]);
    const column = n => list(shuffle(Array.from({length:5}, (_,i) => i<n ? 'None' : int(1,9))));
    const dict = (x,y) => `{'a': ${x}, 'b': ${y}}`;
    return [pandas(`df = pd.DataFrame({'a': ${column(a)}, 'b': ${column(b)}})\nprint(df.isnull().sum().to_dict())`),
      dict(a,b), dict(b,a), dict(a+1,b), dict(a,b+1)];
  },
  filter({ int, shuffle }) { // 2740
    const low = int(0, 4), high = int(7, 10), n = int(2, 5);
    const values = shuffle([low, high, high+1, ...Array.from({length:3}, (_,i) => i < n-2 ? int(low+1,high-1) : low-i-1)]);
    return [pandas(`df = pd.DataFrame({'diem': ${list(values)}})\nx = df['diem']\nprint(len(df[(x >= ${low}) & (x <= ${high})]))`),
      n, n-1, n-2, n+1];
  },
  plot({ int, pick }) { // 1144, 1145, 2181
    const grid = pick(['True','False']), marker = pick([true,false]);
    const result = (points, lines) => `Biểu đồ đường ${points ? 'có' : 'không có'} dấu tròn, ${lines ? 'có' : 'không có'} lưới`;
    const show = grid === 'True';
    return [`Với cấu hình mặc định, đoạn mã tạo biểu đồ nào?\nimport matplotlib.pyplot as plt\nplt.plot([1, 2, 3], [${int(10,30)}, ${int(10,30)}, ${int(10,30)}]${marker ? ", marker='o'" : ''})\nplt.grid(${grid})\nplt.show()`,
      result(marker,show), result(!marker,show), result(marker,!show), result(!marker,!show)];
  }
};

export const EXERCISE_COUNT = Object.keys(templates).length;

export function buildExercises(rng = Math.random) {
  const int = (min, max) => min + Math.floor(rng() * (max-min+1));
  const pick = values => values[int(0, values.length-1)];
  const shuffle = values => shuffleArray(values, rng);
  const questions = Object.entries(templates).map(([topic, generate]) => {
    const [text, ...values] = generate({ int, pick, shuffle });
    const choices = values.map(String);
    if (choices.length !== 4 || new Set(choices).size !== 4) throw new Error(`Invalid exercise: ${topic}`);
    const keys = ['A', 'B', 'C', 'D'];
    const mixed = shuffle(choices);
    const options = Object.fromEntries(mixed.map((value,i) => [keys[i], value]));
    return { mode: 'exercises', topic, text, options, correctAnswer: keys[mixed.indexOf(choices[0])] };
  });
  return shuffle(questions);
}
