const express = require('express');
const https = require('https');
const path = require('path');
const app = express();
app.use(express.json({ limit: '20mb' }));

const API_KEY = (process.env.GEMINI_API_KEY || '').trim();
const ADMIN_PASS = 'ADMIN2014';
const START_TIME = Date.now();

let aiConfig = {
  creator: 'Nguyễn Bùi Đức Kiên',
  creatorAge: '',
  creatorClass: '',
  prompt: 'Bạn là trợ lý AI thông minh, trả lời bằng tiếng Việt. QUY TẮC BẮT BUỘC: Đi thẳng trực tiếp vào câu trả lời cần thiết, ngắn gọn, rõ ràng, có gạch đầu dòng in đậm từ khóa và chèn các biểu tượng (✨, 🚀, 💡, 📌, ✅...) ở đầu ý chính. TUYỆT ĐỐI KHÔNG tự giới thiệu tên, không chào hỏi rườm rà và KHÔNG BAO GIỜ nhắc đến tên người tạo ra bạn, trừ khi người dùng trực tiếp hỏi "bạn tên gì" hoặc "ai tạo ra bạn".',
  safetyOn: true,
  bannedWords: '',
  totalAsks: 0,
  totalLatency: 0,
  topics: { '💻 Lập trình & Code': 0, '📚 Học tập & Viết văn': 0, '🎨 Hình ảnh & Sáng tạo': 0, '💬 Trò chuyện & Khác': 0 },
  recentLogs: []
};

function classifyTopic(txt) {
  const s = txt.toLowerCase();
  if (/code|lập trình|html|js|python|lỗi|web|game|server/.test(s)) return '💻 Lập trình & Code';
  if (/viết|văn|thơ|toán|bài|dịch|giải|là gì|tại sao/.test(s)) return '📚 Học tập & Viết văn';
  if (/ảnh|vẽ|hình|thiết kế|màu|logo/.test(s)) return '🎨 Hình ảnh & Sáng tạo';
  return '💬 Trò chuyện & Khác';
}

function callGemini(contents, sysText, temp = 0.7, maxTokens = 2048) {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify({
      systemInstruction: { parts: [{ text: sysText }] },
      contents,
      generationConfig: { temperature: temp, maxOutputTokens: maxTokens }
    });
    const host = ['generativelanguage', 'googleapis', 'com'].join('.');
    const apiPath = '/v1beta/models/gemini-3.5-flash-lite:generateContent?key=' + encodeURIComponent(API_KEY);
    const req = https.request({
      hostname: host, path: apiPath, method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) }
    }, (res) => {
      let raw = '';
      res.on('data', c => raw += c);
      res.on('end', () => {
        try {
          const d = JSON.parse(raw);
          const txt = d?.candidates?.[0]?.content?.parts?.[0]?.text || ('Lỗi API: ' + (d?.error?.message || raw));
          resolve(txt);
        } catch (e) { reject(new Error('Lỗi đọc dữ liệu AI')); }
      });
    });
    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}

app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'index.html')));

app.post('/admin/get', (req, res) => {
  if (req.body.pass !== ADMIN_PASS) return res.json({ ok: false, msg: 'Sai mật khẩu!' });
  const memMB = Math.round(process.memoryUsage().rss / 1024 / 1024);
  const uptimeMin = Math.floor((Date.now() - START_TIME) / 60000);
  const avgMs = aiConfig.totalAsks ? Math.round(aiConfig.totalLatency / aiConfig.totalAsks) : 0;
  res.json({ ok: true, config: aiConfig, cluster: { memMB, uptimeMin, avgMs } });
});

app.post('/admin/save', (req, res) => {
  if (req.body.pass !== ADMIN_PASS) return res.json({ ok: false, msg: 'Sai mật khẩu!' });
  if (req.body.creator !== undefined) aiConfig.creator = String(req.body.creator).slice(0, 40);
  if (req.body.creatorAge !== undefined) aiConfig.creatorAge = String(req.body.creatorAge).slice(0, 20);
  if (req.body.creatorClass !== undefined) aiConfig.creatorClass = String(req.body.creatorClass).slice(0, 60);
  if (req.body.prompt !== undefined) aiConfig.prompt = String(req.body.prompt).slice(0, 2000);
  if (req.body.safetyOn !== undefined) aiConfig.safetyOn = Boolean(req.body.safetyOn);
  if (req.body.bannedWords !== undefined) aiConfig.bannedWords = String(req.body.bannedWords).slice(0, 500);
  res.json({ ok: true });
});

app.post('/admin/eval', async (req, res) => {
  if (req.body.pass !== ADMIN_PASS) return res.json({ ok: false });
  if (!API_KEY) return res.json({ ok: true, score: 0, detail: 'Chưa có API Key' });
  const t0 = Date.now();
  try {
    const tests = [
      { q: 'Tính nhanh: 125 * 8 + 450 = ? (Chỉ ghi đúng 1 con số)', check: a => a.includes('1450') },
      { q: 'Trong JavaScript, hàm nào dùng để chuyển chuỗi JSON thành Object? (Chỉ ghi tên hàm)', check: a => a.includes('JSON.parse') },
      { q: 'Thủ đô của Việt Nam là gì? (Chỉ ghi tên thành phố)', check: a => /hà nội/i.test(a) }
    ];
    let passed = 0;
    for (const t of tests) {
      const ans = await callGemini([{ role: 'user', parts: [{ text: t.q }] }], 'Trả lời cực ngắn gọn.', 0.1, 64);
      if (t.check(ans)) passed++;
    }
    const score = Math.round((passed / tests.length) * 100);
    res.json({ ok: true, score, passed, total: tests.length, ms: Date.now() - t0 });
  } catch (e) { res.json({ ok: true, score: 0, detail: e.message }); }
});

app.post('/ask', async (req, res) => {
  const t0 = Date.now();
  const history = Array.isArray(req.body.history) ? req.body.history : [];
  const temp = typeof req.body.temp === 'number' ? req.body.temp : 0.7;
  const maxTokens = typeof req.body.maxTokens === 'number' ? req.body.maxTokens : 2048;

  if (history.length === 0) return res.json({ reply: 'Bạn hãy nhập câu hỏi nhé!' });
  if (!API_KEY) return res.json({ reply: '❌ Chưa cài đặt biến GEMINI_API_KEY trên Render!' });

  const lastUserParts = history[history.length - 1]?.parts || [];
  const lastText = lastUserParts.map(p => p.text || '[Hình ảnh]').join(' ');

  // 1. Kiểm tra Bộ lọc An toàn & Từ khóa cấm (Safety Guardrails)
  if (aiConfig.safetyOn && aiConfig.bannedWords.trim()) {
    const badList = aiConfig.bannedWords.split(',').map(w => w.trim().toLowerCase()).filter(Boolean);
    const hit = badList.find(w => lastText.toLowerCase().includes(w));
    if (hit) {
      return res.json({
        reply: `🛡️ **Bộ lọc an toàn đã chặn yêu cầu này** vì chứa từ khóa bị hạn chế (\`${hit}\`).`,
        debug: { latency: Date.now() - t0, model: 'Guardrail-Filter', temp, inTok: 0, outTok: 15, safety: 'BLOCKED' }
      });
    }
  }

  aiConfig.totalAsks++;
  const topic = classifyTopic(lastText);
  aiConfig.topics[topic] = (aiConfig.topics[topic] || 0) + 1;

  const extraInfo = [
    aiConfig.creatorAge ? `Tuổi: ${aiConfig.creatorAge}` : '',
    aiConfig.creatorClass ? `Lớp/Trường: ${aiConfig.creatorClass}` : ''
  ].filter(Boolean).join(', ');

  const safetyRule = aiConfig.safetyOn ? ' Tuân thủ nghiêm ngặt quy tắc an toàn, từ chối nội dung bạo lực hoặc độc hại.' : '';
  const sysText = aiConfig.prompt.replace(/TEN_CUA_BAN/g, aiConfig.creator) + safetyRule + ` (Người sáng tạo ra bạn là ${aiConfig.creator}${extraInfo ? ' - ' + extraInfo : ''}).`;

  try {
    const reply = await callGemini(history.slice(-20), sysText, temp, maxTokens);
    const latency = Date.now() - t0;
    aiConfig.totalLatency += latency;
    aiConfig.recentLogs.unshift({ time: new Date().toLocaleTimeString('vi-VN'), q: lastText.slice(0, 70), topic, ms: latency });
    if (aiConfig.recentLogs.length > 20) aiConfig.recentLogs.pop();

    const inTok = Math.ceil(JSON.stringify(history.slice(-20)).length / 4);
    const outTok = Math.ceil(reply.length / 4);
    res.json({
      reply,
      debug: { latency, model: 'gemini-3.5-flash-lite', temp, inTok, outTok, topic, safety: aiConfig.safetyOn ? 'PASS' : 'OFF' }
    });
  } catch (err) {
    res.json({ reply: '❌ Lỗi kết nối AI: ' + err.message });
  }
});

app.listen(process.env.PORT || 4000, () => console.log('NOVA AI ENGINEERING SUITE SAN SANG TAI http://localhost:4000'));
